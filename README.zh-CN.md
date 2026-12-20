# dsh-delete-session · DSH 0.3 本地适配版

[English](README.md) | 简体中文

**在会话行的 `…` 菜单中永久删除不需要的会话。确认方式可配置，支持两段式确认、对话框确认或直接删除。**

当前本地版本为 **1.3.0-local.1**，基于原作者 Kagurazakayashi 的 `@kagurazakayashi/dsh-delete-session@1.2.2`（MIT）适配，已实测兼容 **DeepSeek Harness 0.3.0-rc.4**。

![删除会话 · 隔离环境中的红色警告态](docs/delete-menu-armed.png)

> **为什么原版在 0.3 里不能用？**  
> 原版 `package.json` 的 DSH peerDependencies 都限定在 `<0.3.0-0`，DSH 0.3 启动时会直接把它标为“不兼容 / 未运行”。本适配版将声明更新到 `>=0.3.0-rc.4 <0.4.0-0`，并针对 0.3 的会话持久化与活动检查做了兼容处理。

## 功能

- **会话菜单项**：通过官方 `sidebar.workspaces.session.menu.item` 槽位贡献「删除会话」，注册 id `delete-session`，order `450`，使用原插件的中英日等多语言文案。
- **三种确认方式**（在插件详情页的设置卡片里选择）：
  - `click-again`（默认）：第一次点击进入红色警示态「再次点击删除」，8 秒内第二次点击才执行；
  - `dialog`：关闭菜单并弹出确认对话框，初始焦点在取消；
  - `instant`：第一次点击即执行（危险，请谨慎选择）。
- **真正删除**：Host 端提供 `POST /delete-session/delete`；将目标会话从侧栏归档隐藏，然后递归删除该会话自己的磁盘目录（含日志与其他会话内文件）。
- **运行中保护**：agent 正在执行任务时拒绝删除（HTTP 409）；DSH 0.3 的 `workspace/session-activity` 若报告其他活动，也返回 409，不删除文件。
- **错误反馈**：运行中、会话不存在、网络错误等会在界面给出原因。
- **设置持久化**：设置卡片通过官方 `configForms` 读写命名空间 `delete-session`，保存到当前 profile 的 `cordis.patch.yml`，重启后仍保留；支持「恢复默认」。
- **安全校验**：会话目录名必须与会话 id 完全一致，避免任何情况下递归删到项目根目录；请求体限制 16 KB，只接受 POST；路由走 DSH Web 默认认证。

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

使用时，悬停或定位到一条会话行 → 点该行的 **…** 按钮（`会话“标题”的操作`）→ 菜单中出现「**删除会话**」。

> **0.3 的菜单顺序变化**：上游 0.2 文档称删除项位于「归档会话」下方。DSH 0.3 将 `sidebar.workspaces.session.menu.item` 这一兼容槽位统一渲染在内建菜单项之前，因此本适配版保留原槽位与两段式交互后，删除项出现在内建「归档会话」**之前**（其他外部菜单项之后）。功能、确认流程和设置卡片均已实测正常。

## 本适配版相对上游 1.2.2 的改动

1. **版本声明**：版本号改为 `1.3.0-local.1`；DSH peerDependencies 从 `>=0.2.0-rc.1 <0.3.0-0` 更新为 `>=0.3.0-rc.4 <0.4.0-0`，并显式声明 `engines.dsh`。
2. **优先使用 0.3 公开接口定位会话日志**：`locateLogPath` 首先读取 `sessionPersistence.list()` 快照的公开 `snapshot.location.path`；否则依次回退到 `resolveCurrentLog(id)` 与后端 `locate(header)`，兼顾当前格式、压缩日志与历史格式。
3. **活动检查加强**：归档前若 `workspaceRegistry.archiveSession` 以 `WorkspaceActiveSessionError` 拒绝，直接返回 `409 LIVE_SESSION`，不再像上游那样吞掉归档错误后继续删盘。
4. **文档与本地化元数据**：新增中文详情、更新适配说明；保留原有设置命名空间、路由、槽位、图标和全部确认交互。

Host 与 Browser 两端代码已逐行核对 DSH 0.3.0-rc.4 的对应接口：

- `webServer.register({ kind: 'exact', path, handler })` 仍可用，返回 disposer；
- `sessions` / `agents` / `sessionPersistence` / `workspaceRegistry` 注入仍存在，`agents.get(id).status !== 'idle'` 仍表示运行中；
- 当前 JSONL 后端 `SessionPersistenceSnapshot` 仍包含 `header.id` 与 `location`，压缩格式为 `session.v4.jsonl.zstd`，其路径仍在以会话 id 命名的目录下；
- 客户端 `slots.inject/register`、`locale.register`、`configForms.whileServed/get/set/unset` 与 `ctx.remote` 无需改写；仅菜单顺序受 0.3 兼容槽位渲染规则影响。

## 已验证（隔离 DSH Web 0.3.0-rc.4）

- 插件在 **已安装** 列表中显示为「删除会话」且为 **已启用**，无“未运行/不兼容”警告，浏览器 console/page error 为 0。
- 真实打开非空测试会话的 `…` 菜单，看到「删除会话」；第一次点击菜单保持打开并变红显示「再次点击删除」，磁盘目录仍在；第二次点击返回 `200 {"ok":true}`，会话从侧栏消失，对应会话目录（含 `session.v4.jsonl.zstd`）被递归删除。
- 详情页设置卡片可展开，三个选项齐全；把确认方式保存为 `dialog` 后，profile `cordis.patch.yml` 出现 `confirmMode: dialog`，随后「恢复默认」正确清除。
- 所有删除测试只使用隔离 `DSH_HOME` 中的测试会话，没有触碰真实用户会话。

## 文件与安装

GitHub 仓库（本地适配 fork）：<https://github.com/1953056507/dsh-delete-session-dsh03>

在 DSH 插件页点 **添加插件**，输入 GitHub 仓库地址：

```text
https://github.com/1953056507/dsh-delete-session-dsh03
```

或在终端用 DSH CLI 安装：

```powershell
dsh plugin --profile desktop add "https://github.com/1953056507/dsh-delete-session-dsh03"
```

开发机也可以用本地 `link:` 方式安装源码目录，这样不会被 npm 上的旧版本覆盖；代价是上游发布新版时不会自动更新。若 `dsh` 不在 PATH，可使用桌面安装目录下的 `resources\runtime\cli\bin\dsh.cmd`，并在需要时设置 `DSH_HOME`。安装后需重启 DSH 或按其 HMR 提示重新加载。

仓库包含：`index.js`、`client.js`、`cordis.patch.yml`、`package.json`、`icon.svg`、`locale/`、`LICENSE` 以及中英文适配说明。

## 已知边界

- 仅支持 DSH **0.3.x**（本地实测 0.3.0-rc.4）；上游 0.2.x 用户请继续使用 npm 1.2.2。
- DSH 0.3 的会话菜单位置在内建归档项之前（原因见上）；若未来改用新的结构化 `contextMenus` API，可重新实现点击后不关闭的原地两段式状态。
- 删除是永久操作，不进入回收站；`instant` 模式没有二次确认。请只在确认不再需要该会话时使用。
- 本适配版是本地 fork；如 DSH 后续版本再更改持久化或菜单 API，可能需要继续适配。

## 许可与致谢

原项目：`dsh-delete-session`，作者 Kagurazakayashi，MIT License（见 [LICENSE](LICENSE)）。本目录仅做 DSH 0.3 兼容适配与文档更新。
*** End Patch
