# dsh-delete-session · local DSH 0.3 adaptation

English | [简体中文](README.zh-CN.md)

**Permanently delete unwanted sessions from a session row's `…` menu, with a configurable confirmation mode.**

This local build is **1.3.0-local.1**, adapted from Kagurazakayashi's `@kagurazakayashi/dsh-delete-session@1.2.2` (MIT) and tested with **DeepSeek Harness 0.3.0-rc.4**.

![Delete session in its armed warning state, from an isolated test profile](docs/delete-menu-armed.png)

> **Why the upstream package is skipped on DSH 0.3.** Upstream pins every DSH peer dependency to `<0.3.0-0`, so DSH 0.3 marks it incompatible / not running. This build raises those declarations to `>=0.3.0-rc.4 <0.4.0-0`, declares `engines.dsh`, and adapts the host integration to the 0.3 session APIs.

## Features

- **Session menu item** contributed through the official `sidebar.workspaces.session.menu.item` slot: id `delete-session`, order `450`, with the original multilingual labels.
- **Three confirmation modes**, chosen on the plugin's own detail page:
  - `click-again` (default): the first click turns the item red and changes its label to “Click again to delete”; a second click within 8 seconds performs the deletion.
  - `dialog`: closes the menu and opens a confirmation dialog whose initial focus is Cancel.
  - `instant`: deletes on the first click with no second confirmation (dangerous).
- **Real deletion**: the host exposes `POST /delete-session/delete`. It archives the session first so the sidebar hides it, then recursively removes that session's own directory (log and any other files inside it).
- **Running-work protection**: an agent whose status is not `idle` is refused with HTTP 409. Under DSH 0.3, if `workspace/session-activity` reports other active work, the archive refusal is also returned as 409 and no file is removed.
- **Actionable errors**: running, missing, network and delete errors are shown in the UI.
- **Persistent settings**: the config card uses official `configForms` for namespace `delete-session`; saving writes the `config.confirmMode` entry of the `id: delete-session` row in the profile's `cordis.patch.yml`. “Reset to default” clears the override.
- **Safety checks**: the directory's basename must exactly equal the session id before recursive removal; request bodies are capped at 16 KB; only POST is accepted; the route uses DSH Web's default authentication.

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

1. **Compatibility metadata**: version `1.3.0-local.1`; DSH peers moved from `>=0.2.0-rc.1 <0.3.0-0` to `>=0.3.0-rc.4 <0.4.0-0`; explicit `engines.dsh`.
2. **Use the 0.3 public log location first**: `locateLogPath` now reads `snapshot.location.path` from `sessionPersistence.list()` when available, then falls back to `resolveCurrentLog(id)` and the backend's `locate(header)` for compatibility with compressed/current and historical logs.
3. **Stronger active-work guard**: if `workspaceRegistry.archiveSession` rejects with `WorkspaceActiveSessionError`, the route returns `409 LIVE_SESSION` instead of swallowing the archive error and removing files.
4. **Docs and localization metadata**: updated Chinese/English detail documents, preserved the existing settings namespace, route, slot, icon and confirmation behaviors.

The existing host and browser seams were checked against DSH 0.3.0-rc.4: `webServer.register({ kind: 'exact', path, handler })`; injected `sessions` / `agents` / `sessionPersistence` / `workspaceRegistry`; `agents.get(id).status !== 'idle'`; `SessionPersistenceSnapshot.header.id` and `location`; compressed `session.v4.jsonl.zstd` inside the directory named by session id; and client `slots.inject/register`, `locale.register`, `configForms.whileServed/get/set/unset`. The only visible difference is menu order, as explained above.

## Verified

In an isolated DSH Web 0.3.0-rc.4 profile (separate `DSH_HOME`, no real user data touched):

- The plugin lists as **Delete session / 删除会话**, version 1.3.0-local.1, enabled, with no incompatibility or “not running” warning and zero browser console/page errors.
- A real non-empty test session's `…` menu shows 删除会话. First click keeps the menu open and changes it to the red “再次点击删除”; the directory remains. Second click returns `200 {"ok":true}`, removes the row from the sidebar, and deletes the session directory including `session.v4.jsonl.zstd`.
- The settings card expands with all three choices; saving `dialog` writes `confirmMode: dialog` into the test profile's `cordis.patch.yml`; resetting removes the override.

## Files and installation

GitHub repository (local adaptation fork): <https://github.com/1953056507/dsh-delete-session-dsh03>

On the DSH Plugins page choose **Add plugin** and enter the repository URL:

```text
https://github.com/1953056507/dsh-delete-session-dsh03
```

Or install it with the DSH CLI:

```powershell
dsh plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

A developer can also install from a local checkout with a `link:` dependency, so an npm update cannot overwrite this adaptation; conversely, upstream releases are not picked up automatically. If `dsh` is not on PATH, use `resources\runtime\cli\bin\dsh.cmd` from the DSH installation and set `DSH_HOME` when needed. Restart DSH or follow its hot-reload notice after installation.

The repository contains `index.js`, `client.js`, `cordis.patch.yml`, `package.json`, `icon.svg`, `locale/`, `LICENSE`, and the Chinese/English adaptation notes.

## Limits

- Targets DSH **0.3.x** (tested on 0.3.0-rc.4). Users still on 0.2.x can continue with upstream npm 1.2.2.
- On 0.3 the legacy session-menu item renders before built-in Archive. Preserving the inline, menu-stays-open two-step state would need a future port to the structured `contextMenus` API.
- Deletion is permanent and does not use the trash. `instant` has no second confirmation.
- This is a local fork; a later DSH release may change persistence or menu APIs again.

## License and credit

Upstream `dsh-delete-session` by Kagurazakayashi, MIT License (see [LICENSE](LICENSE)). This directory contains the DSH 0.3 compatibility adaptation and updated documentation.
