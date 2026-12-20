// dsh-delete-session（host 端）
//
// 提供 POST /delete-session/delete：永久刪除一個「非執行中」會話的
// 磁碟目錄（含其 JSONL 日誌與目錄內檔案）。只有「正在執行任務」的
// 會話（agent 狀態非 idle）會被拒絕，避免刪除正在寫入的日誌；僅被打開
// 過、之後切換走而仍駐留記憶體的空閒（idle）會話可以刪除。
//
// 破壞性刪除前會先呼叫 workspaceRegistry.archiveSession，讓側欄經由
// host/archived-sessions-changed 廣播即時隱藏該會話（同時優雅處理
// 「當前會話」：客戶端會自動清空選擇），避免刪除後仍殘留於清單。
//
// DSH 的「歸檔」不是「刪除」：它會保留 archivedSessionIds、pinnedSessionIds
// 與工作區原始 sessionIds，讓會話仍可取消歸檔。因此本外掛在目錄確實刪除後
// 還會清理這些持久化引用；冷會話立即清理，仍駐留記憶體的閒置會話先以歸檔
// 墓碑隱藏，待 DSH 下次啟動、記憶體釋放後由孤兒引用自癒清掉。投影快取是
// 可丟棄的衍生資料，亦會一併移除，避免為已刪會話留下可被誤認為可恢復的摘要。
//
// 持久化 API 說明：
//   - sessionPersistence.list() 現在回傳 SessionPersistenceSnapshot，
//     會話 id 位於 snapshot.header.id（舊版的頂層 id 已移除）。
//   - 舊版的 supportsRawArtifacts 旗標已被移除；公開的替代品是 JSONL 後端
//     的非同步 resolveCurrentLog(id)，但它只對「檔名已帶當前格式版本標記」
//     的日誌回報路徑（本機實測 89 個既有會話中僅 4 個如此），因此另以
//     後端執行期仍提供的 locate(header) 作為舊格式會話的回退。
//
// 使用者設定：dsh 0.2.0 起設定命名空間就是 profile 入口 id（本外掛
// cordis.patch.yml 宣告的 id：delete-session），schema 由本外掛匯出的
// Config 宣告，值持久化在 profile 的 cordis.patch.yml。設定頁卡片由
// client.js 以 plugins.bundle.config 註冊，並以同一命名空間讀寫 Config 的
// volatile 欄位 confirmMode；主機端不讀取該值，刪除確認完全在瀏覽器端執行。

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import Schema from "@deepseek-ai/schemastery";

// 穩定的 Cordis 外掛名稱與所需的 host 服務。
export const name = "delete-session";
export const inject = ["sessions", "sessionPersistence", "workspaceRegistry", "agents", "webServer"];

const ROUTE = "/delete-session/delete";
const MAX_BODY_BYTES = 16 * 1024;
const WORKSPACE_DOMAIN = "workspace";
const PROJECTION_CACHE_DOMAIN = "session_projcache";
const PRUNE_PROBE_ID = "__delete_session_prune_probe__";

// ---------- 使用者設定（刪除確認方式） ----------

/** 本外掛的設定命名空間＝profile 入口 id（cordis.patch.yml 宣告的 id）。 */
export const SETTINGS_NAMESPACE = "delete-session";
/** 設定中承載「刪除確認方式」的欄位名稱。 */
export const CONFIRM_MODE_FIELD = "confirmMode";
/**
 * 支援的刪除確認方式：
 *   - click-again：第一次點擊進入警示狀態，第二次點擊才刪除（預設）。
 *   - dialog：點擊後彈出確認對話框，按下確認才刪除。
 *   - instant：點擊後立即刪除（危險，沒有任何二次確認）。
 */
export const CONFIRM_MODES = ["click-again", "dialog", "instant"];
/** 預設刪除確認方式（與外掛既有行為一致）。 */
export const DEFAULT_CONFIRM_MODE = "click-again";
/**
 * 本外掛的設定 schema。
 *
 * dsh 0.2.0 起不再有 settings.installSection / settings.register：設定
 * 命名空間就是 profile 入口 id，schema 由外掛自己匯出的 Config 宣告，有效值
 * 由「schema 預設 → 組合層（bundle／profile patch 的 config）→ 使用者層」
 * 合成。
 *
 * 只有標記 .volatile() 的欄位會出現在設定界面且可寫。volatile 欄位在執行期
 * 是穩定參考（讀取端以 .get() 取值）：Loader 熱更新時就地替換其值而不重掛
 * 外掛，因此使用者存檔後刪除行為立即改變。
 */
export const Config = Schema.object({
  [CONFIRM_MODE_FIELD]: Schema.union([...CONFIRM_MODES]).default(DEFAULT_CONFIRM_MODE).volatile()
});
/**
 * 目前權威的設定來源。apply() 之後指向 Config 的 volatile 參考；尚未取得
 * Config（例如不經 Loader 直接以 ctx.plugin 掛載）時回退為預設值。
 *
 * 主機端目前不使用此值：刪除確認方式完全由瀏覽器端在觸發刪除時決定。保留
 * 這個讀取點是為了讓設定來源有單一權威出口，未來若主機端需要依設定改變
 * 行為（例如拒絕 instant 模式），可直接呼叫 currentSettings()。
 */
let settingsSource = () => ({ [CONFIRM_MODE_FIELD]: DEFAULT_CONFIRM_MODE });

/**
 * 回傳一份 JSON 回應，並設定內容型別與內容長度標頭。
 *
 * 回應本文僅序列化 `body` 物件，不會洩漏任何絕對路徑。
 *
 * @param {object} res Node.js 的 HTTP 回應物件（ServerResponse）。
 * @param {number} status 欲回傳的 HTTP 狀態碼。
 * @param {object} body 欲序列化為 JSON 的回應內容。
 * @param {object} [extraHeaders] 額外的回應標頭（例如 allow）。
 * @returns {void}
 */
function sendJson(res, status, body, extraHeaders = {}) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(json),
    ...extraHeaders
  });
  res.end(json);
}

/**
 * 判斷指定會話是否正在執行任務。
 *
 * 以對應 agent 的狀態為準：agent 不存在（未載入）或狀態為 idle 皆視為
 * 非執行中；只有狀態非 idle（例如 busy、thinking 等）才視為執行中。
 *
 * @param {object} ctx 外掛執行期上下文（提供 agents 服務）。
 * @param {string} sessionId 會話唯一識別碼。
 * @returns {boolean} 會話正在執行任務時回傳 true，否則回傳 false。
 */
function isSessionRunning(ctx, sessionId) {
  const agent = ctx.agents?.get(sessionId);
  return agent !== undefined && agent.status !== "idle";
}

/**
 * 解析某個會話在磁碟上的日誌檔絕對路徑。
 *
 * 依序嘗試三個來源；它們回報的檔案都位於同一個「會話目錄」內，因此呼叫端
 * 只需取其 dirname：
 *
 *   0. `snapshot.location.path`：DSH 0.3 的公開快照欄位，回報目前已物化
 *      的當前格式日誌位置，優先使用它，避免依賴私有實作。
 *   1. `sessionPersistence.resolveCurrentLog(id)`：JSONL
 *      後端（`@deepseek-ai/dsh-session-persistence-jsonl`）的公開 API，
 *      非同步回報「當前格式世代」日誌檔的絕對路徑。對尚未遷移的舊格式
 *      會話（檔名不帶 `vN` 標記）會回傳 undefined，對更新的未知格式則
 *      拋出帶有 `kind` / `path` 診斷資訊的錯誤。
 *   2. `sessionPersistence.locate(header)`：後端內部（TypeScript 標記為
 *      private）但執行期存在的方法，回傳 `{ kind, path }`；其 path 是
 *      「當前世代的目標檔名」，不檢查檔案是否存在，因此對舊格式會話也
 *      能給出正確的會話目錄。舊版外掛即以此定位（當時旗標為
 *      supportsRawArtifacts + locate）。
 *
 * 只有兩個來源都無法給出可用路徑時才回報失敗，藉此同時涵蓋新舊格式會話，
 * 且不因任一私有成員被移除而完全失效。
 *
 * @param {object} ctx 外掛執行期上下文（提供 sessionPersistence 服務）。
 * @param {string} sessionId 會話唯一識別碼。
 * @param {object} snapshot sessionPersistence.list() 回傳的持久化快照。
 * @returns {Promise<{path: string}|{path: null, code: string, message: string}>}
 *   解析結果；失敗時 path 為 null，並附上錯誤碼與訊息。
 */
async function locateLogPath(ctx, sessionId, snapshot) {
  const backend = ctx.sessionPersistence;
  // DSH 0.3 exposes SessionPersistenceSnapshot.location; prefer that public
  // value before using the backend methods kept as compatibility fallbacks.
  if (snapshot !== null && typeof snapshot === "object"
      && snapshot.location !== null && typeof snapshot.location === "object"
      && typeof snapshot.location.path === "string" && snapshot.location.path.length > 0) {
    return { path: snapshot.location.path };
  }
  const canResolve = typeof backend.resolveCurrentLog === "function";
  const canLocate = typeof backend.locate === "function";
  if (!canResolve && !canLocate) {
    return { path: null, code: "NO_RAW_ARTIFACTS", message: "session persistence backend does not expose raw artifact locations" };
  }
  if (canResolve) {
    try {
      const resolved = await backend.resolveCurrentLog(sessionId);
      if (typeof resolved === "string" && resolved.length > 0) return { path: resolved };
    } catch (error) {
      // 失敗仍可能附帶 kind/path 診斷（例如日誌屬於更新的未知格式）；
      // 該路徑本身依然可安全刪除，故直接沿用。
      if (error !== null && typeof error === "object" && error.kind === "jsonl" && typeof error.path === "string" && error.path.length > 0) {
        return { path: error.path };
      }
    }
  }
  if (canLocate) {
    try {
      const location = backend.locate(snapshot.header);
      if (location !== null && typeof location === "object" && typeof location.path === "string" && location.path.length > 0) {
        return { path: location.path };
      }
    } catch {
      // 落到下方的統一失敗回應。
    }
  }
  return { path: null, code: "NO_JSONL_LOCATION", message: "session persistence backend has no jsonl artifact location" };
}

/**
 * 記錄非致命的自癒清理警告，不讓輔助清理掩蓋已完成的刪除。
 */
function logWarning(ctx, message, error) {
  const detail = error === undefined ? "" : `: ${error instanceof Error ? error.message : String(error)}`;
  try {
    if (typeof ctx.logger?.warn === "function") ctx.logger.warn(`[delete-session] ${message}${detail}`);
    else console.warn(`[delete-session] ${message}${detail}`);
  } catch {
    // 記錄失敗不能反向阻斷刪除或清理。
  }
}

/**
 * 從 storageDomain 取得已開啟的原始 domain。
 *
 * workspace 與 session_projcache 都由 host 核心開啟，本外掛只借用它們的
 * 唯讀視圖／可丟棄快取表；workspace 的寫入仍一律走 WorkspaceRegistry 的
 * 公開方法，確保 registry 的記憶體狀態、耐久化與變更事件保持一致。
 */
function getOpenDomain(ctx, name) {
  try {
    const facility = typeof ctx.get === "function" ? ctx.get("storageDomain") : ctx.storageDomain;
    return typeof facility?.get === "function" ? facility.get(name) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 唯讀的 workspace 原始表。
 *
 * WorkspaceRegistry.list()／entity.sessionIds 會把 journal 中已不存在或
 * cwd 已失效的候選過濾掉，因此只看公開投影永遠找不到「只剩 ID 的舊記錄」。
 * DSH 0.3 的 storageDomain 提供原始表；若部署未注入 storageDomain，再回退
 * 到 registry 執行期仍保留的 `table`。只讀不寫。
 */
function getRawWorkspaceTable(ctx) {
  const domain = getOpenDomain(ctx, WORKSPACE_DOMAIN);
  if (typeof domain?.table === "function") return domain.table("workspaces");
  const privateTable = ctx.workspaceRegistry?.table;
  return privateTable !== undefined
    && typeof privateTable.get === "function"
    && typeof privateTable.entries === "function"
    ? privateTable
    : undefined;
}

/**
 * 投影快取的表。它沒有公開的單筆刪除 API，但 domain table 是核心公開的
 * KV 介面；此快取本身宣告為可丟棄的衍生資料，刪除指定已刪目標不會影響日誌。
 * 優先用 storageDomain；若尚未開放該 domain，回退到 service 執行期的 table。
 */
function getProjectionCacheTable(ctx) {
  const domain = getOpenDomain(ctx, PROJECTION_CACHE_DOMAIN);
  if (typeof domain?.table === "function") return domain.table("sessions");
  try {
    const service = typeof ctx.get === "function" ? ctx.get("sessionProjectionCache") : ctx.sessionProjectionCache;
    const table = service?.table;
    return table !== undefined
      && typeof table.keys === "function"
      && typeof table.deleteMany === "function"
      ? table
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 讀取持久化引用的原始快照，包含被公開投影隱藏的懸空成員。
 *
 * @returns {{
 *   archived: Set<string>,
 *   pinned: Set<string>,
 *   memberships: Map<string, string[]>,
 *   rawWorkspaceAvailable: boolean
 * }}
 */
function readSessionReferenceSnapshot(ctx) {
  const registry = ctx.workspaceRegistry;
  const archived = new Set(Array.isArray(registry.archivedSessionIds) ? registry.archivedSessionIds : []);
  const pinned = new Set(Array.isArray(registry.pinnedSessionIds) ? registry.pinnedSessionIds : []);
  const memberships = new Map();
  const table = getRawWorkspaceTable(ctx);
  if (table !== undefined) {
    for (const workspace of registry.list()) {
      const record = table.get(workspace.id);
      if (record === undefined || !Array.isArray(record.sessionIds)) continue;
      memberships.set(workspace.id, record.sessionIds.filter((id) => typeof id === "string"));
    }
  }
  return { archived, pinned, memberships, rawWorkspaceAvailable: table !== undefined };
}

/** 計算一次引用快照中的記錄總數，供自癒報告實際減少的條目。 */
function countSessionReferences(snapshot) {
  let memberships = 0;
  for (const ids of snapshot.memberships.values()) memberships += ids.length;
  return snapshot.archived.size + snapshot.pinned.size + memberships;
}

/**
 * 判斷會話是否仍駐留於 host 記憶體。
 *
 * `agents.get()` 涵蓋已 resume 的 agent；`sessions.get()` 也涵蓋只附加、
 * 尚無 agent 的 session。兩者都必須為空，才能確定目前沒有任何元件還會
 * 把該 ID 重新投影到列表或回寫延遲快取。
 */
function isSessionResident(ctx, sessionId) {
  return ctx.agents?.get(sessionId) !== undefined || ctx.sessions?.get(sessionId) !== undefined;
}

/**
 * 移除投影快取中指定會話的單筆衍生記錄。
 *
 * @returns {Promise<boolean>} 確實刪到一筆時為 true；不存在或服務未掛載為 false。
 */
async function removeProjectionCacheEntry(ctx, sessionId) {
  const table = getProjectionCacheTable(ctx);
  if (table === undefined || table.get(sessionId) === undefined) return false;
  return (await table.delete(sessionId)) !== false;
}

/**
 * 清除「目錄已確實刪除」的單一會話所有持久化引用。
 *
 * 先移除全域歸檔與置頂，再從每個 workspace 的原始帳本 detach，最後刪除
 * 投影快取。每一步都是冪等的，部分失敗可由啟動自癒重試；不會碰任何其他
 * 會話的日誌或有效成員。
 *
 * @returns {Promise<{archived: boolean, pinned: boolean, workspaceMemberships: number, projectionCache: boolean}>}
 */
export async function purgeDeletedSessionReferences(ctx, sessionId, { projectionCache = true } = {}) {
  const registry = ctx.workspaceRegistry;
  const removed = {
    archived: false,
    pinned: false,
    workspaceMemberships: 0,
    projectionCache: false
  };

  // 歸檔與置頂是獨立的 registry-global 集合；公開 getter 同步自權威狀態。
  if (registry.archivedSessionIds.includes(sessionId)) {
    await registry.unarchiveSession(sessionId);
    removed.archived = true;
  }
  if (registry.pinnedSessionIds.includes(sessionId)) {
    await registry.unpinSession(sessionId);
    removed.pinned = true;
  }

  const table = getRawWorkspaceTable(ctx);
  for (const workspace of registry.list()) {
    let hadMembership = table === undefined;
    if (table !== undefined) {
      const record = table.get(workspace.id);
      // WorkspaceEntity.detachSession 以原始帳本判斷是否有該 ID，即使它已被
      // sessionIds 投影濾掉也刪得掉；這裡先讀原始帳本避免無謂的寫入。
      hadMembership = Array.isArray(record?.sessionIds) && record.sessionIds.includes(sessionId);
    }
    if (!hadMembership) continue;
    await workspace.detachSession(sessionId);
    removed.workspaceMemberships += 1;
  }

  // 只有外掛確認由本次刪除交易產生的墓碑（或已同步刪完的冷會話）才可移除
  // 投影快取；啟動時清理一般懸空引用不得順手刪除「日誌已丟、快取仍在」的
  // 唯一恢復線索。
  if (projectionCache) removed.projectionCache = await removeProjectionCacheEntry(ctx, sessionId);
  return removed;
}

/**
 * 從持久化後端找出 session 根目錄，用於保守辨識「目錄還在、但 header
 * 暫時無法解析」的會話。這些目錄可能仍保有唯一可恢復的資料，不可清理。
 */
function resolveSessionRoot(ctx, snapshots) {
  const backend = ctx.sessionPersistence;
  for (const candidate of [backend?.root, backend?.config?.root]) {
    if (typeof candidate === "string" && candidate.length > 0) return resolve(candidate);
  }
  // 快照位置為 <root>/<project>/<sessionId>/<log>；由此回推根目錄。
  for (const snapshot of snapshots) {
    const path = snapshot?.location?.path;
    if (typeof path === "string" && path.length > 0) return dirname(dirname(dirname(path)));
  }
  return undefined;
}

/**
 * 本外掛自己的「待收尾刪除」日誌目錄，位於 DSH_HOME 下（session 根目錄的
 * 同級），不寫入原始碼倉庫或 profile 設定。每個目標一檔，檔名取 ID 的
 * SHA-256，因此任意字元的 ID 都不會成為路徑遍歷；重試為冪等操作。
 *
 * 這份小日誌只用來證明「投影快取可刪」：一般懸空引用可由持久化清單判定，
 * 但快取可能是日誌遭意外刪除後唯一的恢復資料，不能僅憑「找不到日誌」就清。
 */
const PENDING_CLEANUP_DIRNAME = ".delete-session-pending";

function getPendingCleanupDir(ctx) {
  const root = resolveSessionRoot(ctx, []);
  return root === undefined ? undefined : join(dirname(root), PENDING_CLEANUP_DIRNAME);
}

function getPendingCleanupMarker(ctx, sessionId) {
  const dir = getPendingCleanupDir(ctx);
  if (dir === undefined) return undefined;
  return join(dir, `${createHash("sha256").update(sessionId, "utf8").digest("hex")}.json`);
}

/** 在遞迴刪除前落下一筆小標記；崩潰或閒置會話駐留時，下次啟動據此完成快取收尾。 */
async function markPendingCleanup(ctx, sessionId) {
  const marker = getPendingCleanupMarker(ctx, sessionId);
  if (marker === undefined) return false;
  await mkdir(dirname(marker), { recursive: true });
  await writeFile(marker, JSON.stringify({ sessionId, createdAt: new Date().toISOString() }), "utf8");
  return true;
}

/** 成功清理或確認刪除並未完成時移除單筆標記；只刪自己命名的雜湊檔。 */
async function clearPendingCleanup(ctx, sessionId) {
  const marker = getPendingCleanupMarker(ctx, sessionId);
  if (marker === undefined) return;
  await rm(marker, { force: true });
  try {
    // 只在整齊空掉時移除目錄；併發刪除尚有其他標記時 rmdir 會失敗，忽略即可。
    await rmdir(dirname(marker));
  } catch {
    // 目錄不存在或仍有其他待收尾項目。
  }
}

/** 讀出外掛先前留下的待收尾 ID；壞掉或不含合法 sessionId 的檔案略過。 */
async function readPendingCleanupIds(ctx) {
  const dir = getPendingCleanupDir(ctx);
  if (dir === undefined) return new Set();
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return new Set();
    logWarning(ctx, "could not read the pending-cleanup journal", error);
    return new Set();
  }
  const ids = new Set();
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
    try {
      const parsed = JSON.parse(await readFile(join(dir, entry.name), "utf8"));
      if (typeof parsed?.sessionId !== "string" || parsed.sessionId.length === 0) continue;
      const expectedName = `${createHash("sha256").update(parsed.sessionId, "utf8").digest("hex")}.json`;
      // 只信任內容與雜湊檔名相符的本外掛標記，避免壞檔／人工誤放指向別的會話。
      if (entry.name === expectedName) ids.add(parsed.sessionId);
      else logWarning(ctx, `ignored a pending-cleanup marker whose filename does not match its session id (${entry.name})`);
    } catch (error) {
      logWarning(ctx, `ignored an unreadable pending-cleanup marker (${entry.name})`, error);
    }
  }
  return ids;
}

/**
 * 掃描 session 根目錄下所有以會話 ID 命名的目錄。
 *
 * @returns {Promise<Set<string>|null>} 掃描失敗（非 ENOENT）時為 null，
 *   呼叫端據此跳過快取清理，避免把暫時讀不到的會話誤判為已刪除。
 */
async function scanPersistedSessionDirectories(ctx, snapshots) {
  const root = resolveSessionRoot(ctx, snapshots);
  if (root === undefined) return null;
  try {
    const ids = new Set();
    const projects = await readdir(root, { withFileTypes: true });
    for (const project of projects) {
      if (!project.isDirectory()) continue;
      const sessions = await readdir(join(root, project.name), { withFileTypes: true });
      for (const session of sessions) if (session.isDirectory()) ids.add(session.name);
    }
    return ids;
  } catch (error) {
    if (error?.code === "ENOENT") return new Set();
    logWarning(ctx, "skipped projection-cache pruning because the session root could not be scanned", error);
    return null;
  }
}

/**
 * 啟動時清理「已無任何有效日誌、也無 live 物件」的持久化引用，並收尾外掛
 * 自己留下的待刪快取標記。
 *
 * 這是刪除交易的耐久收尾：仍在 host 記憶體中的節流會話，其日誌已於本次
 * 執行期刪除，必須保留歸檔墓碑直到程序退出；下次啟動時才由這裡移除墓碑、
 * 原始 workspace 成員、殘餘置頂與投影快取。舊版外掛或 DSH 本身留下的同類
 * 懸空資料也會一併自癒，毋須逐筆手動修 JSON。
 *
 * 已知會話 = live sessions + 持久化後端可解析的快照 + session 根目錄中仍存在
 * 的目錄名。第三項是刻意保守：即使日誌損壞，也不會被當成孤兒清掉；一般
 * 懸空引用不刪快取，只有帶本外掛標記的已刪目標才收尾快取。
 *
 * @returns {Promise<{scanned: number, removed: {...}, remainingFailures: string[], projectionCacheSkipped: boolean}>}
 */
export async function pruneOrphanedSessionReferences(ctx) {
  const registry = ctx.workspaceRegistry;
  const snapshots = await ctx.sessionPersistence.list();
  const known = new Set();
  for (const session of ctx.sessions?.list?.() ?? []) if (typeof session?.id === "string") known.add(session.id);
  for (const snapshot of snapshots) {
    const id = snapshot?.header?.id;
    if (typeof id === "string" && id.length > 0) known.add(id);
  }
  const diskIds = await scanPersistedSessionDirectories(ctx, snapshots);
  if (diskIds !== null) for (const id of diskIds) known.add(id);

  const before = readSessionReferenceSnapshot(ctx);
  const candidates = [];
  const seen = new Set();
  const consider = (id) => {
    if (typeof id !== "string" || id.length === 0 || known.has(id) || seen.has(id)) return;
    seen.add(id);
    candidates.push(id);
  };
  for (const id of before.archived) consider(id);
  for (const id of before.pinned) consider(id);
  for (const ids of before.memberships.values()) for (const id of ids) consider(id);

  const failures = [];
  const failedIds = new Set();
  for (const id of candidates) {
    // 快照後若恰好有會話被恢復，保留它；已駐留的會話由啟動後正常使用。
    if (isSessionResident(ctx, id)) continue;
    try {
      await purgeDeletedSessionReferences(ctx, id, { projectionCache: false });
    } catch (error) {
      failures.push(id);
      failedIds.add(id);
      logWarning(ctx, `failed to clean orphaned references for ${id}; it will be retried on the next start`, error);
    }
  }

  // 若沒有 storageDomain 可讀原始表，仍用一次無害的 detach 觸發實體自身的
  // 過濾候選清除（不存在的 probe 不會被寫入）；正常 DSH host 不會走此回退。
  if (!before.rawWorkspaceAvailable) {
    for (const workspace of registry.list()) {
      try {
        await workspace.detachSession(PRUNE_PROBE_ID);
      } catch (error) {
        logWarning(ctx, "failed to trigger workspace candidate pruning", error);
      }
    }
  }

  // 投影快取只對本外掛留下的待收尾標記動手，不遍歷刪除所有「無日誌」快取：
  // 日誌若因插件以外的原因遺失，該快取可能是唯一尚可恢復的摘要。
  let projectionCacheEntries = 0;
  let projectionCacheSkipped = false;
  const pendingCleanupIds = await readPendingCleanupIds(ctx);
  const cacheTable = getProjectionCacheTable(ctx);
  for (const id of pendingCleanupIds) {
    // 極少數情況：熱重載時會話仍駐留，保留標記到真正重啟。
    if (isSessionResident(ctx, id)) continue;
    // 日誌或目錄還在 ⇒ 上次刪除在 rm 前中止／失敗，不動任何內容，只清本外掛
    // 的過期標記；快取與會話保留給使用者。
    if (known.has(id)) {
      try {
        await clearPendingCleanup(ctx, id);
      } catch (error) {
        logWarning(ctx, `could not clear a stale pending-cleanup marker for ${id}`, error);
      }
      continue;
    }
    // 掃描失敗時無法證明目錄真的不存在，亦不刪快取。
    if (diskIds === null || failedIds.has(id)) {
      projectionCacheSkipped = true;
      continue;
    }
    if (cacheTable === undefined) {
      projectionCacheSkipped = true;
      continue;
    }
    try {
      if (await removeProjectionCacheEntry(ctx, id)) projectionCacheEntries += 1;
      await clearPendingCleanup(ctx, id);
    } catch (error) {
      projectionCacheSkipped = true;
      logWarning(ctx, `could not finish projection-cache cleanup for ${id}; it will be retried on the next start`, error);
    }
  }

  const after = readSessionReferenceSnapshot(ctx);
  let membershipDelta = 0;
  for (const ids of before.memberships.values()) membershipDelta += ids.length;
  for (const ids of after.memberships.values()) membershipDelta -= ids.length;
  const removed = {
    archived: Math.max(0, before.archived.size - after.archived.size),
    pinned: Math.max(0, before.pinned.size - after.pinned.size),
    workspaceMemberships: Math.max(0, membershipDelta),
    projectionCacheEntries
  };
  return {
    scanned: countSessionReferences(before),
    removed,
    remainingFailures: failures,
    projectionCacheSkipped
  };
}

/**
 * 以 UTF-8 編碼讀取 HTTP 請求本文。
 *
 * 讀取過程中若累計位元組數超過 `cap` 上限，即拋出帶有
 * `code === "BODY_TOO_LARGE"` 的錯誤，避免超大請求拖垮主機。
 *
 * @param {object} req Node.js 的 HTTP 請求物件（可疊代的讀取串流）。
 * @param {number} cap 允許的最大請求本文位元組數。
 * @returns {Promise<string>} 解析完成的 UTF-8 字串。
 */
async function readBody(req, cap) {
  const chunks = [];
  let received = 0;
  for await (const chunk of req) {
    received += chunk.length;
    if (received > cap) {
      const error = new Error("request body too large");
      error.code = "BODY_TOO_LARGE";
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * 處理 POST /delete-session/delete 的刪除請求。
 *
 * 完整流程：校驗方法與請求本文 → 解析 JSON → 校驗 sessionId →
 * 執行中會話守衛（前後各一次）→ 查詢持久化中繼資料 → 以
 * resolveCurrentLog 定位會話目錄 → 歸檔（盡力而為）→ 遞迴刪除磁碟
 * 目錄。每一步失敗都會回傳對應的錯誤碼與 HTTP 狀態碼。
 *
 * @param {object} ctx 外掛執行期上下文（提供 sessions、agents、
 *   sessionPersistence、workspaceRegistry 等服務）。
 * @param {object} req Node.js 的 HTTP 請求物件。
 * @param {object} res Node.js 的 HTTP 回應物件。
 * @returns {Promise<void>}
 */
async function handleDelete(ctx, req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, code: "METHOD_NOT_ALLOWED", error: "method not allowed" }, { allow: "POST" });
  }

  let text;
  try {
    text = await readBody(req, MAX_BODY_BYTES);
  } catch (error) {
    if (error?.code === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { ok: false, code: "BODY_TOO_LARGE", error: "request body too large" });
    }
    return sendJson(res, 400, { ok: false, code: "BAD_BODY", error: "failed to read request body" });
  }

  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return sendJson(res, 400, { ok: false, code: "BAD_JSON", error: "invalid JSON body" });
  }

  const sessionId = payload !== null && typeof payload === "object" ? payload.sessionId : undefined;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return sendJson(res, 400, { ok: false, code: "BAD_SESSION_ID", error: "sessionId must be a non-empty string" });
  }

  // 執行中會話守衛：只拒絕「正在執行任務」的會話（在持久化查詢前先做一次）。
  // 先前「ctx.sessions.get(id) !== undefined」會把所有曾被 resume（打開）過、
  // 之後切換走仍駐留記憶體的空閒會話一併拒絕，導致切換會話後無法刪除。
  if (isSessionRunning(ctx, sessionId)) {
    return sendJson(res, 409, { ok: false, code: "LIVE_SESSION", error: "cannot delete a running session" });
  }

  // 查詢持久化中繼資料，確認該會話確實存在於磁碟上。
  // 現行 core 的 list() 回傳 SessionPersistenceSnapshot，會話 id 位於
  // snapshot.header.id（舊版的頂層 id 欄位已移除）。
  let snapshot;
  try {
    const listed = await ctx.sessionPersistence.list();
    snapshot = listed.find((candidate) => candidate?.header?.id === sessionId);
  } catch {
    return sendJson(res, 500, { ok: false, code: "LIST_FAILED", error: "failed to list persisted sessions" });
  }
  if (snapshot === undefined) {
    return sendJson(res, 404, { ok: false, code: "NOT_FOUND", error: "no persisted session with that id" });
  }

  // 定位該會話在磁碟上的日誌檔路徑，再取其父目錄作為「會話目錄」。
  const located = await locateLogPath(ctx, sessionId, snapshot);
  if (located.path === null) {
    return sendJson(res, 501, { ok: false, code: located.code, error: located.message });
  }

  // 縱深防禦：會話目錄名稱必須正好等於會話 id。後端以 encodeSegment(id) 為
  // 目錄命名，而會話 id 僅含 [A-Za-z0-9._-]（UUID 或 session-<UUID>），
  // 故兩者相同；不符時拒絕刪除，避免任何情況下遞迴刪除到整個 project
  // 目錄（災難性誤刪）。
  const sessionDir = dirname(located.path);
  if (basename(sessionDir) !== sessionId) {
    return sendJson(res, 501, { ok: false, code: "UNEXPECTED_LAYOUT", error: "resolved artifact is not inside a session directory" });
  }

  // 破壞性刪除前的最後一次執行中檢查（與上方守衛之間的短暫窗口內，
  // 會話若開始執行任務則拒絕）。
  if (isSessionRunning(ctx, sessionId)) {
    return sendJson(res, 409, { ok: false, code: "LIVE_SESSION", error: "cannot delete a running session" });
  }

  // 先歸檔：讓側欄經由 host/archived-sessions-changed 廣播即時隱藏該會話，
  // 避免 rm 後仍殘留於清單（也會讓「當前會話」被客戶端自動清空選擇）。
  // DSH 0.3 的歸檔會再問一次 workspace/session-activity：若仍有其他進行中
  // 活動，必須停下（409），不可只吞掉錯誤後刪除檔案。其餘歸檔錯誤（例如
  // 純持久化狀態不一致）沿用盡力而為策略，不阻斷已確認的磁碟刪除。
  try {
    await ctx.workspaceRegistry.archiveSession(sessionId);
  } catch (error) {
    if (error !== null && typeof error === "object" && error.name === "WorkspaceActiveSessionError") {
      return sendJson(res, 409, { ok: false, code: "LIVE_SESSION", error: "cannot delete a session with active work" });
    }
  }

  // 先落「本次刪除待收尾」標記再 rm：若程序在 rm 後、引用清理前退出，
  // 下次啟動能只對這個已確認刪除的目標移除投影快取，而不誤傷其他孤兒快取。
  try {
    if (!(await markPendingCleanup(ctx, sessionId))) {
      logWarning(ctx, "pending-cleanup journal is unavailable; deletion continues without durable cache cleanup");
    }
  } catch (error) {
    logWarning(ctx, "could not write the pending-cleanup marker; deletion continues with best-effort cleanup", error);
  }

  try {
    await rm(sessionDir, { recursive: true, force: false });
  } catch {
    // 目錄仍在，刪除沒有完成；清掉剛寫的標記，不動會話或快取。
    try {
      await clearPendingCleanup(ctx, sessionId);
    } catch (error) {
      logWarning(ctx, `could not clear the pending-cleanup marker after a failed delete for ${sessionId}`, error);
    }
    return sendJson(res, 500, { ok: false, code: "DELETE_FAILED", error: "failed to delete the session directory" });
  }

  // 目錄已不可逆地刪除。冷會話不再有任何可投影或寫入快取的 live 物件，
  // 立即清掉歸檔／置頂／工作區成員／投影快取；仍駐留記憶體的閒置會話則
  // 保留歸檔墓碑，避免在 host 重啟前以幽靈會話回到側欄，並由啟動自癒收尾。
  // 清理失敗不回報刪除失敗（檔案已不在），由下次啟動的孤兒清理重試。
  if (isSessionResident(ctx, sessionId)) {
    return sendJson(res, 200, {
      ok: true,
      cleanup: { complete: false, deferred: true, reason: "RESIDENT_UNTIL_RESTART" }
    });
  }

  try {
    const removed = await purgeDeletedSessionReferences(ctx, sessionId);
    try {
      await clearPendingCleanup(ctx, sessionId);
    } catch (error) {
      logWarning(ctx, "references were removed, but the completed pending-cleanup marker could not be cleared", error);
    }
    return sendJson(res, 200, {
      ok: true,
      cleanup: { complete: true, removed }
    });
  } catch (error) {
    logWarning(ctx, `session directory was deleted, but reference cleanup for ${sessionId} is pending`, error);
    return sendJson(res, 200, {
      ok: true,
      cleanup: { complete: false, deferred: true, reason: "PENDING_ORPHAN_PRUNE" }
    });
  }
}

/**
 * 讀取目前權威的使用者設定（來自 Config 的 volatile 參考）。
 *
 * 主機端目前不使用這個值：刪除確認方式完全由瀏覽器端在觸發刪除時決定。
 *
 * @returns {{confirmMode: string}} 目前的設定值。
 */
export function currentSettings() {
  return settingsSource();
}

/**
 * Cordis 外掛入口：向 webServer 註冊精確匹配的刪除路由，並宣告本外掛自帶
 * 設定頁（不從 schema 自動生成）。
 *
 * @param {object} ctx Cordis 外掛執行期上下文（提供 webServer 服務）。
 * @param {object} config 由本外掛 Config 驗證後的設定；volatile 欄位為
 *   穩定參考（以 .get() 取值）。
 * @returns {void}
 */
export function apply(ctx, config) {
  // 以 Config 的 volatile 參考為權威設定來源。每次讀取都取最新值，因此
  // Loader 就地提交的熱更新立即生效。
  const confirmModeRef = config !== null && typeof config === "object" ? config[CONFIRM_MODE_FIELD] : undefined;
  const readConfirmMode = () => {
    const value = confirmModeRef !== null && typeof confirmModeRef === "object" && typeof confirmModeRef.get === "function"
      ? confirmModeRef.get()
      : confirmModeRef;
    return CONFIRM_MODES.includes(value) ? value : DEFAULT_CONFIRM_MODE;
  };
  settingsSource = () => ({ [CONFIRM_MODE_FIELD]: readConfirmMode() });

  // 路由處理函式：直接委派給 handleDelete，並夾帶執行期上下文。
  const handler = (req, res) => handleDelete(ctx, req, res);
  ctx.effect(() => ctx.webServer.register({
    kind: "exact",
    path: ROUTE,
    handler
  }), "delete-session: delete route");

  // 啟動自癒：補清舊版外掛留下的歸檔／成員 ID，以及已刪除、仍駐留過的
  // 會話在 host 退出後留下的墓碑、孤立置頂與投影快取。等投影快取服務完成
  // 初始化再排入下一個 event-loop turn，不阻塞外掛掛載與 UI 啟動。
  ctx.inject(["sessionProjectionCache"], () => {
    setImmediate(() => {
      void pruneOrphanedSessionReferences(ctx).then((report) => {
        const total = report.removed.archived + report.removed.pinned
          + report.removed.workspaceMemberships + report.removed.projectionCacheEntries;
        if (total === 0 && report.remainingFailures.length === 0) return;
        const message = `[delete-session] orphan-reference cleanup: archived=${report.removed.archived}, `
          + `pinned=${report.removed.pinned}, workspaceMemberships=${report.removed.workspaceMemberships}, `
          + `projectionCacheEntries=${report.removed.projectionCacheEntries}, `
          + `remainingFailures=${report.remainingFailures.length}`;
        if (typeof ctx.logger?.info === "function") ctx.logger.info(message);
        else console.info(message);
      }).catch((error) => {
        logWarning(ctx, "orphan-reference cleanup failed; it will be retried on the next start", error);
      });
    });
  });

  // 設定頁政策：本外掛自帶設定卡片（client.js 註冊 plugins.bundle.config），
  // 因此宣告不從 schema 自動生成頁面。0.2.0 的這個政策只是一個描述位，
  // 不會移除配置的讀寫能力。
  //
  // 以 ctx.inject（而非外掛層級的 inject）等待服務：未掛載 settings provider
  // 的部署照常使用刪除功能，只是設定頁不會出現本卡片。
  ctx.inject(["settings"], (settingsCtx) => {
    try {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber), "delete-session: settings presentation");
    } catch (error) {
      // 政策註冊失敗（例如同一 fiber 已註冊過）只影響設定頁的自動生成提示；
      // 刪除路由與設定讀寫必須照常運作，因此記錄後繼續，不讓例外往上冒。
      console.warn("[delete-session] failed to register the settings presentation:", error);
    }
  });
}
