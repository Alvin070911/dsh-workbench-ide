# DSH Workbench IDE 插件 / DSH Workbench IDE

这是安装在 DeepSeek Harness 内部的 Cordis 双端插件（Host + Client），不是 VS Code 扩展、独立程序或 DSH 核心补丁。不修改任何 `@deepseek-ai/*` 核心源码。

## 兼容性 / Compatibility

- **compatible range:** `>=0.4.0-alpha.0 <0.5.0`；目标范围不代表全部版本已验证。
- **tested versions:** 尚未在真实 DSH 环境实测；开发参考 `v0.4.1-alpha.1` / `0.4.0-rc.1`。
- Node engines `^24.22.3 || >=26.13.1` 参考上游声明，发布前按本机版本核对。
- Client 入口采用 `dsh.client.platform: web` + `exports["./client"]`。官方 Client Modules 文档说明此声明和导出约定，Client 模块由宿主加载器扫描；仍须对目标 0.4.x 实机验证 lazy-CJS 产物格式。

## 功能与边界

当前工程实现 Agent/IDE 模式状态机、布局快照、CodeMirror 6 构建配置、Host 能力探测、原生审批策略桥接与 Client 审批卡片、工作区文件树、分页只读文件预览、终端/诊断适配器及协议握手。多会话完整工作流、Trajectory、Git/Diff、LSP Provider 启动和完整终端 UI 仍为后续集成项。Inline Completion 默认关闭；Monaco 不打包。\n\n工作区 Explorer 从 DSH Session 列表读取 `cwd`，经 `ctx.remote.workspaceFiles.list(sessionId, { path }, signal)` 懒加载目录，并通过 `read(sessionId, { path }, { offset, limit }, signal)` 分页读取文本。官方 `workspaceFiles` Remote 明确是只读服务，不提供写入；因此当前没有保存按钮/伪造写入接口。文件保存必须等待 DSH 提供可安全调用的 guarded filesystem Remote，或实现并验证基于 `ctx.fs` policy events 与 sandbox 的 Host 端 Remote。终端适配 DSH `ctx.terminalController` 的 `openForAgent/readScreen/attach/close`，不使用不受 Agent 沙箱约束的用户 shell `create`。这些服务的实机 Remote 路由与请求结构仍待目标 DSH 0.4.x 验证。

## 安全审批

默认 `approvalMode: auto-policy`、`approvalUnavailableFallback: manual`、`allowBypass: false`。Host 对已有 Agent 使用 `ctx.approval.setPolicy(agent, 'ask')`，对 `agent/created` 中尚未开始首轮的 Agent 直接写入官方 `approval/policy` session event（等价于 DSH 导出的 `setApprovalPolicy` 初始化路径），避免产生虚假的用户消息；`manual` 与 `auto-policy` 当前均保守映射为原生 `ask`。`auto-policy` 的风险分级规则尚未实现。审批服务不可用或策略写入失败时不会授权；没有 answerer 时 DSH 原生结果为 `unavailable` 并拒绝操作。hard guard 仅初筛，命中由最终 guard 拒绝工具分发。当前文档化 DSH 策略只有 `ask`/`never`，没有可验证的 bypass 授权 API，因此即使 `allowBypass: true`，`bypass` 也强制降级为 `manual`。

**审批交互：** Client 注入 DSH `remote` 与 `sessions`，通过官方 `ctx.remote.$on('approval/request', listener)` 接收 Remote 转发的 Agent-scoped waterfall。仅处理 `ctx.sessions.scopeOf(this)` 能确认归属的 Session；其他请求调用 `next()` 委托，不抢占 Host 已安装的 Remote forwarder。工作台展示工具名、Session、调用 ID 和原因，不重复展示工具参数；用户只能选择一次性允许或拒绝。Abort、插件卸载均返回 `cancelled`，不会默认允许。该路径参照 DSH 官方 `ui-approval` Client 实现，但仍需在真实 DSH 0.4.x 环境验证 Remote 传输、作用域与 UI 生命周期。

## 开发与校验

```bash
npm install
npm run typecheck
npm run build
npm test
npm run pack:check
```

CLI 示例以本机 `dsh plugin --help`、`dsh web --help` 为准。可用 `dsh --profile web --dump-config` 检查实际配置树。

## 协议

固定 RPC 通道 `/dsh-workbench-ide/v1`，协议版本 `1.0.0`。Host 是配置单一真源，握手返回完整 resolvedConfig；版本不兼容时返回 `compatible: false` 和 warnings。

## 自检报告

已实现：协议、配置解析、bypass 降级、审批不可用 fail-closed、hard guard、能力探测、终端/诊断降级、布局状态机、CodeMirror 依赖及 bundle 构建、npm pack 白名单脚本。

尚未验证：真实 DSH 0.4.x 加载、connection RPC 签名、正式审批 hook、Workbench Slot 名称、workspaceFiles/terminalController Remote 路由与请求结构、受管终端实机运行、LSP Provider 启动、完整多会话/Trajectory/Git/Diff UI。所有 npm 命令必须在目标 Node/npm 环境运行后才能标记通过。

Client 入口依据：官方 Client Modules 文档要求 `dsh.client`（`platform: web`）与 `exports["./client"]`；没有增加未经证实的入口字段。

## License

MIT，发布前由仓库所有者最终确认；若需私有未授权分发，将 package license 与 LICENSE 同步设为 UNLICENSED。


## 文件保存安全边界

当前 Explorer 仍为只读。DSH 的 `workspaceFiles` Remote 不提供写入；安全保存必须使用生成式 Typert Host Remote，并在 Host 端按 Session 解析 `ctx.sandboxPolicy`，通过 DSH 沙箱文件系统执行带版本保护的原子写入。不能用 Node `fs`、自定义裸 HTTP 写入端点或不带 `expected` 的 `ctx.fs.writeText` 代替。当前构建尚未接入 Typert Remote 生成流程，因此保存功能不会伪装成已实现。设计与验收门槛见 [`docs/SAFE_FILE_SAVE_DESIGN.md`](docs/SAFE_FILE_SAVE_DESIGN.md)。


### Guarded save transaction model

The Client now includes a tested save-state coordinator for dirty/saving/saved/conflict/error transitions. It sends an opaque expected version to an injected transport, serializes concurrent saves, preserves edits made while a save is in flight, and aborts stale work when the Session changes. This is deliberately not wired to a write endpoint yet: only a generated Typert Remote backed by DSH's sandbox-enforcing filesystem may be supplied as its transport.


## Guarded workspace save status

The Host now contains a fail-closed save core in `src/host/save.ts`. It requires a recognized sandbox-enforcing DSH filesystem backend, a Host-resolved Session identity, a writable per-Session policy, a workspace-relative path that resolves inside the Session workspace, and an explicit create-only or versioned-replace intent.

**Saving is not enabled yet.** The Host save core is not yet registered through a generated Typert Remote, the Client editor is not connected to it, and the UI remains read-only. Unit tests use an injected filesystem double; they do not replace validation in a real DSH runtime. Do not treat CI success as proof of end-to-end DSH save support.
