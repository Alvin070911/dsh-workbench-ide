# DSH Workbench IDE 插件

这是安装在 DeepSeek Harness 内部的 Cordis 双端插件（Host + Client），不是 VS Code 扩展、独立程序或 DSH 核心补丁。不修改任何 `@deepseek-ai/*` 核心源码。

## 兼容性

- DSH 兼容范围收窄为 `>=0.4.0-rc.2 <0.4.1-0`；当前生成器、Remote 和文件系统 API 均按上游 `dsh-v0.4.0-rc.2` 源码实现。
- **尚未在真实 DSH 安装中完成端到端实机验收。** CI 类型检查、构建和单元测试通过，不等于 DSH Host/Client 运行时验收通过。
- Node engines：`^24.22.3 || >=26.13.1`。
- Client 入口采用 `dsh.client.platform: web` + `exports["./client"]`，输出 DSH lazy-CJS factory。

## 当前功能

- Agent / IDE 模式状态机、布局状态和 Host/Client 协议握手。
- Host 能力探测、原生审批策略桥接、Client 一次性审批卡片。
- Session 工作区文件树、分页读取、当前目录筛选、刷新、目录展开状态及递归工作区名称搜索与内容搜索。内容搜索只通过官方 `workspaceFiles.read()` 分页读取文本，跳过已知超大文件和 NUL 二进制内容；限制最多 200 个目录、5,000 个条目、16 层深度、100 个文件、单文件 1 MiB、总读取 5 MiB 和 200 条匹配，并支持取消。
- CodeMirror 6 编辑器，按文件扩展名加载 JavaScript/TypeScript、JSON、HTML、CSS、Markdown、Python 语法；多标签分别保留未保存缓冲区。
- Diff 审阅、撤销/重做、行号、行换行切换和字号调节；本机 IndexedDB 草稿备份默认关闭，用户启用后才在本地持久化，并按基础文件版本自动恢复或提示冲突恢复。
- 工作区偏好按 Session ID + workspace root 隔离保存；支持恢复打开标签、活动文件、展开目录、编辑器字号/换行，以及 Explorer/Chat/底部面板尺寸。新增独立设置中心，集中管理主题、语言、面板尺寸、字号、自动换行和本地草稿。提供 System/Light/Dark 主题与 English/简体中文主要控件及常用状态消息。偏好不保存文件内容或凭据。
- 保存仅通过生成式 Typert Remote；Host 使用 DSH Session lookup、`ctx.sandboxPolicy` 和 sandbox-enforcing `ctx.fs`。
- 保存按钮只有在 Host 确认沙箱后端存在、Session 策略允许写入且文件版本可用时才会启用。否则文件保持只读。
- 现有文件使用读取时获得的 opaque version 做乐观并发保护；Host 对新文件使用 `createIfAbsent`，对已有文件使用 `replaceIfVersion`。UI 通过 Host Remote 提供带版本守卫的新建文件、重命名和删除操作；目前不提供新建目录（锁定的 DSH FileSystem API 没有目录创建原语）。
- Host 会检查中间路径段符号链接、写入前重新解析 Session 策略，并限制编辑器文本保存为最大 2 MiB 的合法 UTF-8（拒绝 NUL/非法 surrogate）；二进制文件不开放文本保存。保存、重命名和删除在真正调用文件系统前均会重新验证 Session 策略，未知/只读策略及 workspace root 漂移一律拒绝。
- Explorer 名称/内容搜索结果支持清除、数量摘要和点击跳转；内容匹配会打开文件并定位到匹配行。
- Terminal 面板接入 DSH `webTerminals` Client 服务和 `TerminalView`，使用 xterm.js 6 + FitAddon 解析 ANSI/VT 输出、处理键盘输入、按 DSH 最大列/行限制同步尺寸，并增加中文/日文 IME 组合提交补偿。终端按 Session 保存独立视图身份，关闭时调用 DSH 官方 `webTerminals.close()` 清理视图绑定；Session 切换期间的异步关闭不会误清理新终端。IME 补偿、TUI 和不同浏览器输入法仍需真实 DSH 实机验收。
- Git 面板通过 Session-scoped Host Remote 执行固定参数的只读 Git 命令，工作目录从 Host 当前 Session 的 `sandboxPolicy.resolve({ session }).workspaceRoot` 获取，展示分支、工作区状态、unstaged diff 和 staged diff。不会修改索引、工作树或 refs；Stage/Commit 暂未开放，因为普通 subprocess 未证明受 DSH per-call 文件沙箱约束。
- Problems 面板从 CodeMirror 语言解析树提取语法错误，覆盖 JS/TS/JSX/TSX、JSON/JSONC、HTML/XML、CSS、Markdown、Python、Java、Go、Rust、PHP、SQL、YAML；错误项显示行号/列号并跳转到对应位置，另显示保存冲突/保存错误。它不是编译器、类型检查器或 Lint，尚无语义诊断。
- LSP 面板通过 Session-scoped Host Remote 调用 DSH `ctx.lsp.query()`，并从 Host 当前 Session 沙箱策略取得 workspace root，支持 Definition、References、Implementation 和 Hover。可按 [DSH 运行时集成指南](docs/DSH_RUNTIME_ACCEPTANCE.md#lsp-provider-配置) 安装并配置官方 `dsh-lsp-stdio` Provider；语言服务器仍由部署方安装/配置。DSH 0.4.0-rc.2 LSP seam 没有 Diagnostics 操作，因此 Problems 不会伪造 LSP 诊断。
- 仍未完成：目录创建（固定 DSH FileSystem API 无 mkdir 原语）、经过沙箱和审批的 Git Stage/Commit、编译器/类型检查/Lint 级 Problems 诊断、LSP Diagnostics（上游 seam 不支持）、Provider 自动安装/语言服务器安装、Trajectory、完整动态状态消息本地化，以及真实 DSH Host/Client 实机验收。

## 安全保存链路

1. Client 通过官方 `workspaceFiles.read()` 读取文件内容和版本令牌。
2. Client 将 DSH Session ID 作为 Typert lookup 参数发送；Host 收到的是 Session Controller 解析出的真实 Session。Client 会附带读取时的 workspace root 作为快照断言；Host 只比较它与当前策略根目录，实际解析始终使用 Host 的策略根目录。
3. Host 先通过 capability probe 检查 DSH sandbox 文件系统、Session 策略、只读状态和 workspace root。检查失败时 Client 不开放编辑。
4. 保存时 Host 再次解析 Session 策略，确认工作区根目录未变化，并拒绝路径穿越、绝对路径、反斜杠歧义、最终符号链接、特殊文件和工作区外目标。
5. Host 使用 DSH `ctx.fs.writeText()`，始终传入 `createIfAbsent` 或 `replaceIfVersion`，并传入本次 Session 的 sandbox policy。冲突不会覆盖新版本，Client 保留用户缓冲区。

**重要：** `dsh-fs-local` 不执行 per-call sandbox policy。若 DSH 没有加载 `dsh-fs-sandbox` 或 sandbox policy 服务，Host 会 fail-closed，Client 保持只读。不要通过 Node `fs`、裸 HTTP 写入端点或无 expected version 的写入绕过此限制。

## 审批策略

默认 `approvalMode: auto-policy`、`approvalUnavailableFallback: manual`、`allowBypass: false`。Host 使用 DSH 原生审批策略；Client 只处理归属于自身 Agent/Session 的审批请求。Abort、插件卸载均取消，不会默认允许。当前 `auto-policy` 风险分级仍保守映射为原生 `ask`；没有经过验证的 bypass 授权 API，因此 bypass 始终降级为 manual。

## 构建与验证

```bash
npm install
npm run typecheck
npm run build
npm test
npm run pack:check
```

Typert 生成脚本从固定的 DSH 源码 tag `dsh-v0.4.0-rc.2` 读取生成器，并在临时 workspace 中生成 Host `./typert` 与 Client `./remote`。协议与 Session lookup shim 只用于生成器分析；实际 Host/Client 运行时仍导入版本固定的 DSH 包。

GitHub Actions 对 `main` 运行 Typecheck、Build、单元测试和 Package whitelist。请以本页 Actions 链接中与当前 `main` SHA 对应的最新完整成功运行作为验收证据；这些 CI 步骤不启动真实 DSH Host/Client profile。

[查看 GitHub Actions](https://github.com/Alvin070911/dsh-workbench-ide/actions)

[DSH 0.4.0-rc.2 运行时集成与实机验收清单](docs/DSH_RUNTIME_ACCEPTANCE.md)

## 实机验收仍需完成

需要在真实 DSH `0.4.0-rc.2` 运行环境确认：

- Host Typert loader 正确加载 `./typert`，Client `$mount(TYPERT_REMOTE)` 成功。
- Session lookup 只允许目标 Session 的合法调用。
- `dsh-fs-sandbox` 与 `sandboxPolicy` 在目标 profile 中确实启用。
- 创建、版本更新、stale conflict、只读策略、沙箱缺失、符号链接逃逸和取消操作均符合预期。

因此当前状态是 **P0 代码链路已实现并通过 CI，真实 DSH 运行时验收尚未完成**；不能将其描述为已经在用户的 DSH 环境中验证可用。

## License

MIT，发布前由仓库所有者最终确认；若需私有未授权分发，将 package license 与 LICENSE 同步设为 UNLICENSED。
