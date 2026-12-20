# dsh-delete-session · DSH 0.3 本地适配版

[English](README.en.md) | 简体中文

**在会话行的 `…` 菜单中永久删除不需要的会话。确认方式可配置，支持两段式确认、对话框确认或直接删除。**

当前版本为 **1.4.0-local.1**，基于原作者 Kagurazakayashi 的 `@kagurazakayashi/dsh-delete-session@1.2.2`（MIT）适配，已实测兼容 **DeepSeek Harness 0.3.0-rc.4**。

![删除会话 · 隔离环境中的红色警告态](docs/delete-menu-armed.png)

> **为什么原版在 0.3 里不能用？**  
> 原版 `package.json` 的 DSH peerDependencies 都限定在 `<0.3.0-0`，DSH 0.3 启动时会直接把它标为“不兼容 / 未运行”。本适配版将声明更新到 `>=0.3.0-rc.4 <0.4.0-0`，并针对 0.3 的会话持久化与活动检查做了兼容处理。

## 安装教程（先看这里）

GitHub 仓库（DSH 0.3 适配 fork）：<https://github.com/1953056507/dsh-delete-session-dsh03>

### 环境要求

- DeepSeek Harness Desktop **0.3.x**（已在 0.3.0-rc.4 实测）；不支持 0.2.x。
- 能访问 GitHub。依赖安装和热加载由 DSH 自带 pnpm／Node 完成，不需要单独执行 `npm install`。
- 本仓库沿用原包名 `@kagurazakayashi/dsh-delete-session` 以便保留路由、设置命名空间和配置兼容性。因此同一个 DSH profile 不能同时安装 npm 旧版和本适配版。

### 先处理旧版（只装过 npm 旧版的机器）

如果 **插件 → 已安装** 中已经有 `@kagurazakayashi/dsh-delete-session` 旧版（通常显示“未运行 / 不兼容”，版本 1.2.2）：

1. 打开官方 **插件 → 已安装**，点击旧版「删除会话」进入详情页，点 **卸载**；
2. 或先安装下面的「插件管家」，在 **插件管家** 标签里找到旧版 `@kagurazakayashi/dsh-delete-session`，点 **删除 → 确认删除**；
3. 确认旧版已从已安装列表消失，再继续安装适配版。

> 卸载旧版不会删除已有会话。升级替换时不要在旧版仍存在的情况下强行安装同名包。

### 方法一：在 DSH 插件页安装（推荐）

1. 打开 DeepSeek Harness → 左侧栏 **插件**。
2. 点击右上角 **添加插件**。
3. 粘贴本仓库地址，然后点 **安装**：

   ```text
   https://github.com/1953056507/dsh-delete-session-dsh03
   ```

4. 等待界面显示 **已安装**，再点 **立即启用**。
5. 若列表没有更新，按 `F5` 刷新。**插件 → 已安装** 中应出现「删除会话」**1.4.0-local.1**，状态为启用，且没有“不兼容 / 未运行”警告。
6. 将鼠标悬停在任意非空会话行上，点该行的 **…** 按钮，菜单中应出现 **删除会话**。

### 方法二：用 DSH CLI 安装

在终端执行：

```powershell
dsh plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

如果提示找不到 `dsh` 命令，在 Windows 上可直接调用 DSH 安装目录里的 CLI：

```powershell
& "<DSH安装目录>\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

例如安装目录是 `D:\Program Files\DeepSeek Harness` 时，把 `<DSH安装目录>` 换成该路径即可。若旧版仍安装在 profile 中，先用官方界面或 CLI 卸载旧版，再安装本适配版。安装后重启 DSH，或在支持热重载的 profile 中等待其生效，并确认插件处于启用状态。

### 验证安装成功

- **插件 → 已安装** 显示「删除会话」`v1.4.0-local.1`，无“不兼容 / 未运行”红字。
- 非空会话行的 `…` 菜单出现「删除会话」。
- 打开插件详情页，中文说明与 **删除会话** 设置卡片正常显示，卡片展开有「再次点击删除 / 弹出对话框删除 / 直接删除（危险）」三种选项。

> 首次点击「删除会话」只会进入红色「再次点击删除」警示态，不会立即删除。真正永久删除需要第二次点击（默认模式），或确认对话框（`dialog` 模式）。请勿拿仍在使用的会话测试。

### 卸载

在官方 **插件 → 已安装 → 删除会话** 详情页点 **卸载**，安装插件管家后也可以在管家中删除。若以本地 `link:` 方式安装，卸载不会删除源码目录；已有会话也不会因此被删除。

### 开发安装说明

开发机也可以用本地 `link:` 方式安装源码目录，这样不会被 npm 上的旧版本覆盖；代价是上游发布新版时不会自动更新。若 `dsh` 不在 PATH，可使用桌面安装目录下的 `resources\runtime\cli\bin\dsh.cmd`，并在需要时设置 `DSH_HOME`。

## 功能

- **会话菜单项**：通过官方 `sidebar.workspaces.session.menu.item` 槽位贡献「删除会话」，注册 id `delete-session`，order `450`，使用原插件的中英日等多语言文案。
- **三种确认方式**（在插件详情页的设置卡片里选择）：
  - `click-again`（默认）：第一次点击进入红色警示态「再次点击删除」，8 秒内第二次点击才执行；
  - `dialog`：关闭菜单并弹出确认对话框，初始焦点在取消；
  - `instant`：第一次点击即执行（危险，请谨慎选择）。
- **真正删除**：Host 端提供 `POST /delete-session/delete`；先将目标会话从侧栏归档隐藏，再递归删除该会话自己的磁盘目录（含日志与其他会话内文件），随后清理归档、置顶、工作区原始成员与投影快照等持久化引用。
- **持久化引用清理**：冷会话在目录删除后立即清理；曾打开而仍驻留内存的空闲会话先保留临时归档墓碑，避免侧栏出现幽灵条目，待下次启动自动收尾（详见下节）。
- **运行中保护**：agent 正在执行任务时拒绝删除（HTTP 409）；DSH 0.3 的 `workspace/session-activity` 若报告其他活动，也返回 409，不删除文件。
- **错误反馈**：运行中、会话不存在、网络错误等会在界面给出原因。
- **设置持久化**：设置卡片通过官方 `configForms` 读写命名空间 `delete-session`，保存到当前 profile 的 `cordis.patch.yml`，重启后仍保留；支持「恢复默认」。
- **安全校验**：会话目录名必须与会话 id 完全一致，避免任何情况下递归删到项目根目录；请求体限制 16 KB，只接受 POST；路由走 DSH Web 默认认证。

## 1.4.0：删除后不再留下“工作区幽灵记录”

DSH 的「归档会话」与「删除会话」不是一回事：归档会故意保留全局 `archivedSessionIds`、`pinnedSessionIds` 和工作区原始 `sessionIds`，以便日后取消归档。旧版外挂只归档并删目录，因此 `workspace.json` 会一直留下已不存在会话的 ID。

1.4.0 的删除流程把「删文件」和「清引用」作为同一笔收尾交易：

- **未被当前进程打开的冷会话**：目录删除成功后，依次从全局归档／置顶集合移除，并对所有工作区调用 `detachSession` 删除原始成员，再删除该会话的投影快照。接口返回 `cleanup.complete: true` 与各项移除计数，刷新页面也不会再出现该会话。
- **仍驻留内存的已打开空闲会话**：DSH 0.3 没有公开的 `evict agent` 接口；此时若立刻撤掉归档，侧栏会重新投影这个已无日志的内存对象。本版保留它的**临时归档墓碑**直到 DSH 正常重启，并在 `DSH_HOME/.delete-session-pending/` 写入只含该 ID 的待收尾标记。重启后文件与内存对象都已消失，启动自愈会移除墓碑、工作区原始成员、残余置顶与投影快照，并删除标记。
- **启动自愈**：每次 host 启动（或外挂热重载）后，对比「live 会话 + 持久化快照 + `sessions/` 下仍存在的目录名」与工作区持久化引用；只移除确认已无任何日志／内存对象的归档 ID、置顶 ID 和工作区原始成员。旧版外挂遗留的 69 个归档 ID 一类悬空数据会被自动清掉，**不会删除任何仍有日志、仍能解析或目录仍存在的会话**。
- **恢复线索保护**：投影快照可能比日志活得更久。仅清除本外挂明确删除的冷会话，或带有本外挂待收尾标记的目标；普通启动自愈只清 ID 引用，**不会因为某个会话只有缓存就把它当垃圾删掉**。若标记存在但目录仍在（例如上次删除在 `rm` 前中止），则保留会话与缓存，只丢弃过期标记。
- **运行中保护不变**：agent 非 `idle`，或 DSH `workspace/session-activity` 报告仍有任务时，仍返回 `409 LIVE_SESSION`，不删目录、不改引用、不写待收尾标记。

接口仍为 `POST /delete-session/delete`，请求体仍只有 `{ sessionId }`；新增的 `cleanup` 字段仅供诊断：

```json
{
  "ok": true,
  "cleanup": {
    "complete": true,
    "removed": { "archived": true, "pinned": false, "workspaceMemberships": 1, "projectionCache": true }
  }
}
```

驻留会话返回 `cleanup: { complete: false, deferred: true, reason: "RESIDENT_UNTIL_RESTART" }`。文件已经删除即返回 `200 ok: true`；若清引用时发生磁盘写入故障，`cleanup.complete` 为 `false` 并在下次启动自动重试，不会再把已删目录误报为未删除。

## 在 DSH 0.3 中的位置与设置

1. 侧栏打开 **插件** → **已安装** → 点 **删除会话** 条目进入详情页；
2. 页面下方有「**删除会话** · 选择在会话菜单中删除会话时的确认方式」卡片，点标题展开；
3. 选择确认方式 → **保存**；写入后立即影响下一次删除。选择只是草稿，保存前不生效。

保存后的 profile 配置形如：

```yaml
- id: delete-session
  name: "@kagurazakayashi/dsh-delete-session"
  config:
    confirmMode: dialog
```

使用时，悬停或定位到一条非空会话行 → 点该行的 **…** 按钮（`会话“标题”的操作`）→ 菜单中出现「**删除会话**」。

> **0.3 的菜单顺序变化**：上游 0.2 文档称删除项位于「归档会话」下方。DSH 0.3 将 `sidebar.workspaces.session.menu.item` 这一兼容槽位统一渲染在内建菜单项之前，因此本适配版保留原槽位与两段式交互后，删除项出现在内建「归档会话」**之前**（其他外部菜单项之后）。功能、确认流程和设置卡片均已实测正常。

## 本适配版相对上游 1.2.2 的改动

1. **版本声明**：版本号为 `1.4.0-local.1`；DSH peerDependencies 从 `>=0.2.0-rc.1 <0.3.0-0` 更新为 `>=0.3.0-rc.4 <0.4.0-0`，并显式声明 `engines.dsh`。
2. **优先使用 0.3 公开接口定位会话日志**：`locateLogPath` 首先读取 `sessionPersistence.list()` 快照的公开 `snapshot.location.path`；否则依次回退到 `resolveCurrentLog(id)` 与后端 `locate(header)`，兼顾当前格式、压缩日志与历史格式。
3. **活动检查加强**：归档前若 `workspaceRegistry.archiveSession` 以 `WorkspaceActiveSessionError` 拒绝，直接返回 `409 LIVE_SESSION`，不再像上游那样吞掉归档错误后继续删盘。
4. **文档与本地化元数据**：新增中英文适配说明、中文详情与截图；保留原有设置命名空间、路由、槽位、图标和全部确认交互。
5. **删除后清理持久化引用**：经 `WorkspaceRegistry.unarchiveSession` / `unpinSession` / `WorkspaceEntity.detachSession` 移除归档、置顶和全部工作区原始成员，避免把 DSH 的“归档保留”误当成删除完成。
6. **驻留墓碑与崩溃安全收尾**：无法即时驱逐的内存空闲会话延迟到下次启动自动收尾；待收尾日志先于 `rm` 落盘，仅在确认会话目录消失后清理对应投影快照，不触碰其他疑似孤儿缓存。

Host 与 Browser 两端代码已逐行核对 DSH 0.3.0-rc.4 的对应接口：

- `webServer.register({ kind: 'exact', path, handler })` 仍可用，返回 disposer；
- `sessions` / `agents` / `sessionPersistence` / `workspaceRegistry` 注入仍存在，`agents.get(id).status !== 'idle'` 仍表示运行中；
- 当前 JSONL 后端 `SessionPersistenceSnapshot` 仍包含 `header.id` 与 `location`，压缩格式为 `session.v4.jsonl.zstd`，其路径仍在以会话 id 命名的目录下；
- 工作区原始表可经 `storageDomain.get('workspace')` 只读检查；写操作只走 `WorkspaceRegistry` 的公开方法，以保持内存状态、持久化和事件一致；
- 投影快照由可丢弃的 `session_projcache` domain 管理，本版只按目标 ID 删除，不读取或改写快照内容；
- 客户端 `slots.inject/register`、`locale.register`、`configForms.whileServed/get/set/unset` 与 `ctx.remote` 无需改写；仅菜单顺序受 0.3 兼容槽位渲染规则影响。

## 已验证（隔离 DSH Web 0.3.0-rc.4）

### 1.4.0 持久化清理回归

- 合成 DSH v4 会话夹具包含 70 个悬空 `archivedSessionIds`、1 个悬空置顶 ID、2 个只剩 ID 的工作区旧成员和 1 个无日志的投影缓存。启动后 70 个归档、1 个置顶、2 个旧成员全部从 `workspace.json` 原始记录移除；仍在磁盘上的 3 个会话及其成员关系、缓存完整保留，无日志缓存也保留（恢复线索保护）。
- **冷删除**：从未打开的会话经 `POST /delete-session/delete` 删除，返回 `200`、`cleanup.complete: true`；目录与缓存立即消失，归档／置顶／工作区原始成员均无该 ID，其他会话未受影响；页面重载后该行消失，console/page error 为 0。
- **驻留空闲删除**：先在浏览器打开会话使其驻留内存，再删除；目录立刻消失，侧栏立刻隐藏该行；归档墓碑与待收尾标记存在，接口返回 `RESIDENT_UNTIL_RESTART`。重启同一隔离 `DSH_HOME` 后，墓碑、工作区原始成员和**该目标的**缓存被清除，标记目录消失；无日志但无删除标记的缓存、保留会话的目录和缓存仍在，界面无幽灵行。
- **中止保护**：预置一份指向仍存在会话的待收尾标记后重启，会话目录、缓存、工作区成员和置顶引用全部保留，只清除过期标记。
- `GET /delete-session/delete` 返回 405，不存在的 ID 返回 404 且不改动存储。

### 1.3.0 基础交互回归（继承，界面代码未改）

- 插件在 **已安装** 列表中显示为「删除会话」且为 **已启用**，无“未运行/不兼容”警告，浏览器 console/page error 为 0。
- 真实打开非空测试会话的 `…` 菜单，看到「删除会话」；第一次点击菜单保持打开并变红显示「再次点击删除」，磁盘目录仍在；第二次点击返回 `200 {"ok":true}`，会话从侧栏消失，对应会话目录（含 `session.v4.jsonl.zstd`）被递归删除。
- 详情页设置卡片可展开，三个选项齐全；把确认方式保存为 `dialog` 后，profile `cordis.patch.yml` 出现 `confirmMode: dialog`，随后「恢复默认」正确清除。
- 所有删除测试只使用隔离 `DSH_HOME` 中的测试会话，没有触碰真实用户会话。

## 仓库文件

- `index.js`、`client.js`：Host 与浏览器端源码。
- `cordis.patch.yml`、`package.json`：bundle 声明、兼容范围与 package 元数据。
- `icon.svg`、`locale/`、`docs/`：图标、语言元数据与界面截图。
- `README.md` / `README.zh-CN.md`：中文说明与安装教程。
- `README.en.md`：English README and installation guide.
- `LICENSE`：上游 MIT 许可证及署名。

## 已知边界

- 仅支持 DSH **0.3.x**（本地实测 0.3.0-rc.4）；上游 0.2.x 用户请继续使用 npm 1.2.2。
- DSH 0.3 的会话菜单位置在内建归档项之前（原因见上）；若未来改用新的结构化 `contextMenus` API，可重新实现点击后不关闭的原地两段式状态。
- 删除是永久操作，不进入回收站；`instant` 模式没有二次确认。请只在确认不再需要该会话时使用。
- 本适配版是本地 fork；如 DSH 后续版本再更改持久化或菜单 API，可能需要继续适配。

## 许可与致谢

原项目：`dsh-delete-session`，作者 Kagurazakayashi，MIT License（见 [LICENSE](LICENSE)）。本项目仅做 DSH 0.3 兼容适配与文档更新。
