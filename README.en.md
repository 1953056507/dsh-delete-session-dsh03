# dsh-delete-session · local DSH 0.3 adaptation

English | [简体中文](README.md)

**Permanently delete unwanted sessions from a session row's `…` menu, with a configurable confirmation mode.**

This local build is **1.4.0-local.1**, adapted from Kagurazakayashi's `@kagurazakayashi/dsh-delete-session@1.2.2` (MIT) and tested with **DeepSeek Harness 0.3.0-rc.4**.

![Delete session in its armed warning state, from an isolated test profile](docs/delete-menu-armed.png)

## Installation (start here)

GitHub repository (DSH 0.3 adaptation fork): <https://github.com/1953056507/dsh-delete-session-dsh03>

### Requirements

- DeepSeek Harness Desktop **0.3.x** (tested with 0.3.0-rc.4); DSH 0.2.x is not supported by this build.
- Access to GitHub. DSH's bundled pnpm/Node installs and hot-loads the plugin; a separate `npm install` is unnecessary.
- This repository keeps the upstream package name `@kagurazakayashi/dsh-delete-session` so the existing route, settings namespace and configuration stay compatible. A single DSH profile therefore cannot keep both the npm upstream build and this adapted build installed at the same time.

### Remove the old package first (machines that already have upstream 1.2.2)

If **Plugins → Installed** already lists `@kagurazakayashi/dsh-delete-session` (usually shown as Not running / incompatible, version 1.2.2):

1. Open the official **Plugins → Installed** page, select the old **Delete session** entry and choose **Uninstall**; or
2. Install Plugin Butler from <https://github.com/1953056507/dsh-plugin-butler>, open its **Butler / 插件管家** tab, locate `@kagurazakayashi/dsh-delete-session` and choose **Delete → Confirm delete**;
3. Confirm the old package is gone from Installed before installing this adaptation.

> Uninstalling the old plugin does not delete any sessions. Do not force-install another package with the same name while the old build is still present.

### Option A — install from the DSH Plugins page (recommended)

1. Open DeepSeek Harness → **Plugins** in the sidebar.
2. Select **Add plugin** at the top right.
3. Paste the repository URL and select **Install**:

   ```text
   https://github.com/1953056507/dsh-delete-session-dsh03
   ```

4. Wait for **Installed**, then select **Enable now**.
5. If the list does not update, press `F5`. **Plugins → Installed** should now list **Delete session** version **1.4.0-local.1**, enabled and without an incompatible / not-running warning.
6. Hover a non-empty session row, open its `…` button, and confirm **Delete session / 删除会话** appears.

### Option B — install with the DSH CLI

```powershell
dsh plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

If `dsh` is not on `PATH`, call the CLI under your DSH installation directly (replace `<DSH_INSTALL_DIR>`):

```powershell
& "<DSH_INSTALL_DIR>\resources\runtime\cli\bin\dsh.cmd" plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

If upstream 1.2.2 is still present, remove it through the official UI or CLI before installing this build. Restart DSH after installation, or let a hot-reload-capable profile apply it, and confirm the plugin is enabled.

### Verify

- **Plugins → Installed** lists **Delete session / 删除会话** `v1.4.0-local.1` without the red incompatible / not-running state.
- A non-empty session's `…` menu contains **Delete session / 删除会话**.
- The plugin detail page shows the Chinese/English adaptation notes and an expandable **Delete session / 删除会话** settings card with three modes: **Click again**, **Confirm in a dialog**, and **Delete immediately (dangerous)**.

> The first click in the default mode only arms the red **Click again to delete** state; it does not delete. A second click (or the dialog confirmation in `dialog` mode) performs the permanent deletion. Do not use a session you still need as a test.

### Disable and uninstall

Open the official **Plugins → Installed → Delete session** detail page and choose **Uninstall**. Plugin Butler can remove it as well. A local `link:` install keeps its source folder after uninstalling, and uninstalling the plugin does not delete existing sessions.

### Local development installs

Developers can install a local checkout with a `link:` dependency so an npm update cannot overwrite this adaptation. Upstream releases are not picked up automatically. If `dsh` is not on PATH, use `resources\runtime\cli\bin\dsh.cmd` from the DSH installation and set `DSH_HOME` when needed.

> **Why the upstream package is skipped on DSH 0.3.** Upstream pins every DSH peer dependency to `<0.3.0-0`, so DSH 0.3 marks it incompatible / not running. This build raises those declarations to `>=0.3.0-rc.4 <0.4.0-0`, declares `engines.dsh`, and adapts the host integration to the 0.3 session APIs.

## Features

- **Session menu item** contributed through the official `sidebar.workspaces.session.menu.item` slot: id `delete-session`, order `450`, with the original multilingual labels.
- **Three confirmation modes**, chosen on the plugin's own detail page:
  - `click-again` (default): the first click turns the item red and changes its label to “Click again to delete”; a second click within 8 seconds performs the deletion.
  - `dialog`: closes the menu and opens a confirmation dialog whose initial focus is Cancel.
  - `instant`: deletes on the first click with no second confirmation (dangerous).
- **Real deletion**: the host exposes `POST /delete-session/delete`. It archives the session first so the sidebar hides it, recursively removes that session's own directory (log and any other files inside it), then clears the durable archive, pin, raw workspace membership and projection-cache references.
- **Durable reference cleanup**: a cold session is fully cleaned immediately; an opened idle session that still resides in host memory keeps a temporary archive tombstone to prevent a ghost row and is finalized automatically on the next startup (see below).
- **Running-work protection**: an agent whose status is not `idle` is refused with HTTP 409. Under DSH 0.3, if `workspace/session-activity` reports other active work, the archive refusal is also returned as 409 and no file is removed.
- **Actionable errors**: running, missing, network and delete errors are shown in the UI.
- **Persistent settings**: the config card uses official `configForms` for namespace `delete-session`; saving writes the `config.confirmMode` entry of the `id: delete-session` row in the profile's `cordis.patch.yml`. “Reset to default” clears the override.
- **Safety checks**: the directory's basename must exactly equal the session id before recursive removal; request bodies are capped at 16 KB; only POST is accepted; the route uses DSH Web's default authentication.

## 1.4.0: no more workspace ghosts after deletion

In DSH, **Archive** is not **Delete**: archiving intentionally retains the global `archivedSessionIds`, `pinnedSessionIds` and raw workspace `sessionIds` so a session can later be unarchived. The old plugin only archived and removed the directory, which left IDs of nonexistent sessions in `workspace.json`.

Version 1.4.0 treats file removal and reference cleanup as one finalization transaction:

- **Cold session not opened in this host process**: after its directory is gone, the plugin removes it from the global archive/pin sets through `WorkspaceRegistry`, detaches it from every workspace's raw account, and deletes its projection snapshot. The response reports `cleanup.complete: true` with per-kind removal counts; a reloaded page cannot show the session again.
- **Opened idle session still resident in memory**: DSH 0.3 exposes no public `evict agent` operation. Dropping its archive entry immediately would let the sidebar project that log-less in-memory object as a ghost. This build keeps the **temporary archive tombstone** until DSH restarts and writes a small pending-finalization marker containing only the ID under `DSH_HOME/.delete-session-pending/`. On the next start the file and in-memory object are gone; startup self-healing removes the tombstone, raw workspace membership, leftover pin and projection snapshot, then removes the marker.
- **Startup self-healing**: on every host start (and on a hot plugin reload), it compares the durable workspace references with “live sessions + persisted snapshots + directory names still present under `sessions/`”. It removes only archived IDs, pinned IDs and raw workspace members that are definitely absent from all three. This automatically clears dangling records left by older plugin versions, such as the 69 stale archive IDs seen in the real workspace, while preserving every session that still has a valid log, parseable snapshot or directory.
- **Recovery-evidence protection**: a projection snapshot can outlive its log. The plugin deletes a snapshot only for a cold session it has explicitly deleted itself, or for a target carrying its own pending marker. Routine startup self-healing removes ID references only: it **never treats a cache-only session as garbage**. If a marker exists but the session directory is still present (for example, a previous deletion failed before `rm`), the session and cache are preserved and only the stale marker is dropped.
- **Running-work guard unchanged**: a non-idle agent, or any remaining task reported by DSH's `workspace/session-activity`, still yields `409 LIVE_SESSION`; no directory, reference or pending marker is touched.

The endpoint remains `POST /delete-session/delete` with `{ sessionId }`; the new `cleanup` field is diagnostic:

```json
{
  "ok": true,
  "cleanup": {
    "complete": true,
    "removed": { "archived": true, "pinned": false, "workspaceMemberships": 1, "projectionCache": true }
  }
}
```

A resident session returns `cleanup: { complete: false, deferred: true, reason: "RESIDENT_UNTIL_RESTART" }`. Once the directory is really gone the route returns `200 ok: true`; if a durable reference write fails, `cleanup.complete` is `false` and startup retries it instead of reporting a completed file deletion as failed.

## Finding the settings card on DSH 0.3

1. Open **Plugins → Installed** in the sidebar and click the **Delete session / 删除会话** entry.
2. On the detail page, find the collapsible card titled **删除会话** (“选择在会话菜单中删除会话时的确认方式”) near the bottom, below the README document.
3. Expand it, choose a mode, and click **保存**. The draft has no effect until saved; the saved value controls the next deletion immediately.

Saved profile entry example:

```yaml
- id: delete-session
  name: "@kagurazakayashi/dsh-delete-session"
  config:
    confirmMode: dialog
```

To use it, reveal a non-empty session row's `…` button (`会话“标题”的操作`), open the menu, and choose **删除会话**.

> **Menu position on 0.3.** Upstream's 0.2 README said the item appeared below built-in Archive. DSH 0.3 renders the legacy `sidebar.workspaces.session.menu.item` slot before built-in actions, so after preserving the upstream slot and its inline two-step interaction, Delete session appears **before** built-in Archive session. Deletion, confirmation, settings and persistence were verified end to end.

## Changes from upstream 1.2.2

1. **Compatibility metadata**: version `1.4.0-local.1`; DSH peers moved from `>=0.2.0-rc.1 <0.3.0-0` to `>=0.3.0-rc.4 <0.4.0-0`; explicit `engines.dsh`.
2. **Use the 0.3 public log location first**: `locateLogPath` now reads `snapshot.location.path` from `sessionPersistence.list()` when available, then falls back to `resolveCurrentLog(id)` and the backend's `locate(header)` for compatibility with compressed/current and historical logs.
3. **Stronger active-work guard**: if `workspaceRegistry.archiveSession` rejects with `WorkspaceActiveSessionError`, the route returns `409 LIVE_SESSION` instead of swallowing the archive error and removing files.
4. **Docs and localization metadata**: updated Chinese/English detail documents, preserved the existing settings namespace, route, slot, icon and confirmation behaviors.
5. **Post-delete reference cleanup**: uses `WorkspaceRegistry.unarchiveSession` / `unpinSession` / `WorkspaceEntity.detachSession` to remove archive, pin and every raw workspace membership, instead of mistaking DSH's intentionally retained Archive state for finished deletion.
6. **Resident tombstone and crash-safe finalization**: idle sessions that cannot be evicted immediately are finalized on the next start. The pending marker is written before `rm`; the matching projection snapshot is removed only after the session directory is confirmed gone, and unrelated orphan caches are left alone.

The existing host and browser seams were checked against DSH 0.3.0-rc.4: `webServer.register({ kind: 'exact', path, handler })`; injected `sessions` / `agents` / `sessionPersistence` / `workspaceRegistry`; `agents.get(id).status !== 'idle'`; `SessionPersistenceSnapshot.header.id` and `location`; compressed `session.v4.jsonl.zstd` inside the directory named by session id; and client `slots.inject/register`, `locale.register`, `configForms.whileServed/get/set/unset`. The only visible difference is menu order, as explained above.

## Verified

In an isolated DSH Web 0.3.0-rc.4 profile (separate `DSH_HOME`, no real user data touched):

**1.4.0 cleanup regression**

- A synthetic DSH v4 fixture starts with 70 dangling `archivedSessionIds`, one dangling pinned ID, two raw workspace members that exist only as IDs, and one cache-only session with no log. Startup removes all 70 archive IDs, the stale pin and both stale members from the raw `workspace.json` records. It preserves the three on-disk sessions, their membership and caches, and also preserves the cache-only session (recovery-evidence protection).
- **Cold deletion**: deleting a never-opened session through `POST /delete-session/delete` returns `200` with `cleanup.complete: true`; its directory and cache disappear immediately and its archive, pin and raw workspace entries are all absent, while sibling sessions remain untouched. After a page reload its row is gone and browser console/page errors are zero.
- **Resident idle deletion**: first opening the session in the browser makes it resident; deleting it removes the directory immediately and hides the row without a ghost. The tombstone and pending marker remain and the API returns `RESIDENT_UNTIL_RESTART`. Restarting the same isolated `DSH_HOME` removes the tombstone, raw member and **that target's** cache, and empties the marker directory. The cache-only session without a deletion marker and the retained session's directory/cache survive; the UI shows no ghost row.
- **Aborted-deletion protection**: pre-seeding a pending marker for a still-existing session and restarting preserves its directory, cache, workspace membership and pin, while dropping only the stale marker.
- `GET /delete-session/delete` returns 405; an unknown ID returns 404 without changing storage.

**1.3.0 interaction baseline (inherited; client code unchanged)**

- At the 1.3.0 baseline the plugin listed as **Delete session / 删除会话**, version 1.3.0-local.1, enabled, with no incompatibility or “not running” warning and zero browser console/page errors.
- A real non-empty test session's `…` menu shows 删除会话. First click keeps the menu open and changes it to the red “再次点击删除”; the directory remains. Second click returns `200 {"ok":true}`, removes the row from the sidebar, and deletes the session directory including `session.v4.jsonl.zstd`.
- The settings card expands with all three choices; saving `dialog` writes `confirmMode: dialog` into the test profile's `cordis.patch.yml`; resetting removes the override.

## Repository files

- `index.js`, `client.js`: host and browser source.
- `cordis.patch.yml`, `package.json`: bundle declaration, compatibility range and package metadata.
- `icon.svg`, `locale/`, `docs/`: icon, locale metadata and UI screenshot.
- `README.md` / `README.zh-CN.md`: Chinese guide and installation tutorial.
- `README.en.md`: this English guide.
- `LICENSE`: upstream MIT license and attribution.

## Limits

- Targets DSH **0.3.x** (tested on 0.3.0-rc.4). Users still on 0.2.x can continue with upstream npm 1.2.2.
- On 0.3 the legacy session-menu item renders before built-in Archive. Preserving the inline, menu-stays-open two-step state would need a future port to the structured `contextMenus` API.
- Deletion is permanent and does not use the trash. `instant` has no second confirmation.
- For an opened idle session still resident in memory, its archive tombstone, raw workspace entry and projection cache stay on disk until the next DSH start; removing them while the host still projects that object would create a ghost row. Startup finalizes them automatically, including after upgrading a host that already has old dangling records.
- Startup cleanup relies on DSH 0.3's workspace storage and projection-cache domain shapes. It only removes references and derivative cache entries; it cannot restore lost conversation logs.
- This is a local fork; a later DSH release may change persistence or menu APIs again.

## License and credit

Upstream `dsh-delete-session` by Kagurazakayashi, MIT License (see [LICENSE](LICENSE)). This directory contains the DSH 0.3 compatibility adaptation and updated documentation.
