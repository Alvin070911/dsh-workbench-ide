# DSH 0.4.0-rc.2 运行时集成与验收清单

本文件区分仓库 CI、上游 API 契约检查和真实 DSH Host/Client 实机验收。前两项不能代替最后一项。

## 终端

- Client 依赖并注入 `@deepseek-ai/dsh-api-terminal-controller`，通过官方 `ctx.webTerminals` / `TerminalView` 使用 Session 终端；不自行启动 shell。
- xterm.js 6 负责 ANSI/VT 序列解析、光标、滚动缓冲区和键盘输入。
- 每个 Session 维护稳定的终端视图标识；新建/关闭后轮换标识，避免 DSH Client 返回已关闭的旧 TerminalView。
- 关闭流程先等待 Host `TerminalView.close()` 成功，再调用 `webTerminals.close(sessionId, key, contentId, terminalId)`，让 DSH 清理内部 view 映射、本地 content binding 和关闭重试记录。
- 窗口尺寸按 `TerminalEnvironment.maxCols/maxRows` 夹限；只读/Agent 控制状态会禁用 xterm stdin，并在只读状态下对齐 Host 终端尺寸。快照渲染先按 DSH `frame.info` 恢复列/行，再解析屏幕文本并确认帧。
- FitAddon + ResizeObserver 将可见终端容器的列/行数回传到 `TerminalView.resize()`。
- IME 组合输入补偿仅在 xterm 未发送已提交文本时转发，避免重复输入；终端的 `typed` 标记用于保留 DSH 对 Agent 终端控制权的语义。
- 终端只在 DSH terminal-controller Client 服务可用时启动；服务缺失时显示不可用，不回退到任意 shell 执行。

实机必须检查：ANSI 颜色/光标/清屏、长输出和滚动、窗口拖动缩放、终端切换与恢复、中文/日文输入法组合提交不丢字不重复、Ctrl+C/方向键/Tab/粘贴、只读 Agent 终端及用户接管、Session 切换后旧终端不串线。

## Problems / 语言诊断

Problems 现在收集 CodeMirror 当前语言解析器的 error 节点，并在 JS/TS/JSX/TSX、JSON/JSONC、HTML/XML、CSS、Markdown、Python、Java、Go、Rust、PHP、SQL、YAML 等已配置语言模式中显示语法错误。每条解析错误提供行号/列号和精确光标跳转；保存冲突/错误仍作为工作区问题显示。

这不是编译器或类型检查器：不会报告 TypeScript 类型错误、未定义符号、lint 规则、构建错误，也不会伪造 LSP diagnostics。需要这些语义诊断时，必须有提供相应诊断能力的编译器/LSP 服务；DSH 0.4.0-rc.2 的 `ctx.lsp` seam 目前只定义 Definition、References、Implementation、Hover 四种只读查询，没有 Diagnostics 操作。

## LSP Provider 配置

DSH 的 LSP seam 与 Provider 是独立插件。工作台只通过 `ctx.lsp.query()` 调用已注册 Provider，不会擅自安装或启动服务器。可在 DSH Host profile 的 Cordis 配置中启用官方 stdio Provider，例如：

```yaml
- name: '@deepseek-ai/dsh-lsp'
- name: '@deepseek-ai/dsh-lsp-stdio'
  config:
    servers:
      typescript:
        command: typescript-language-server
        args: ['--stdio']
        extensionToLanguage:
          '.ts': typescript
          '.tsx': typescriptreact
      python:
        command: pyright-langserver
        args: ['--stdio']
        extensionToLanguage:
          '.py': python
```

前提：
- 同一执行环境中已安装 `typescript-language-server`、`pyright-langserver` 及其语言服务依赖。
- DSH `dsh-fs` 与 `dsh-subprocess` Provider 已在同一执行世界挂载；官方 stdio Provider 通过它们读取工作区和启动语言服务器。
- Provider 的扩展名映射不冲突，文件扩展名必须被某个 Provider 注册。
- Provider 只提供四种语义导航；它不会自动提供 Problems diagnostics。
- 服务器命令由部署方配置并具有对应执行环境权限；DSH 官方文档明确指出 stdio Provider 本身不额外提供沙箱隔离，因此不要把不可信服务器命令加入配置。

## Git Stage / Commit 安全门

当前 Git Remote 只允许固定参数的只读 status / branch / diff 命令。Stage/Commit 暂不开放。

不能把“用户点击确认”当成沙箱：Git index 和 Git metadata 可能位于工作区外（例如 worktree 的外置 gitdir），而普通 subprocess 并不自动继承 `ctx.fs` 的 per-call workspace sandbox policy。若没有 DSH 官方、可验证的 Git 写入审批能力或真正约束 gitdir/index/worktree 的沙箱能力，调用 `git add`、`git commit` 会越过当前文件系统安全边界。

开放前必须具备：
1. Host 端校验真实 Session、workspace root 和当前写入策略，不能信任 Client 传来的路径或权限。
2. 对 Stage/Commit 显示完整目标范围、变更摘要和提交信息，并由用户进行一次性明确授权。
3. 授权令牌由 Host 生成、短时有效、绑定 Session + workspace + 操作 + 文件集合，并防重放。
4. Git executable、参数、环境变量、gitdir、index、worktree 和 hooks 全部受控；禁止 shell 拼接，禁用 hooks/外部 diff/filter 等可执行扩展。
5. 对 Stage 使用隔离 index 或 DSH 原生安全 API；对 Commit 还要限制 identity、签名、hooks、签名配置及 ref 更新范围。
6. 操作后重新读取状态和 diff，并记录可审计结果；取消、超时、Session 变化时 fail-closed。

## 实机验收步骤

在真实 DSH `0.4.0-rc.2` Host + Web Client profile 中执行，并记录 DSH 构建号、插件版本、OS、执行环境、Session ID（脱敏）和每项结果。

| 项目 | 验收操作 | 预期 |
|---|---|---|
| 插件加载 | 安装并启动 Host + Client profile | Host Remotes 加载；Client Remote mount 成功 |
| 文件沙箱 | 在 read-only 与 workspace-write 策略间切换 | 写入权限随 Host 策略变化，Client 不能提升权限 |
| 终端启动 | 新建、重连、关闭、重开 Session | 终端只属于当前 Session，生命周期符合 DSH Controller |
| ANSI | 运行彩色输出、光标移动、清屏、全屏 TUI | xterm 显示与 shell 输出一致 |
| 尺寸 | 拖动面板及浏览器窗口 | 列/行正确同步，程序收到 resize |
| IME | 中文、日文输入法连续组合、候选选择、回车提交 | 不丢字、不重复、不把未提交候选提前发送 |
| 输入控制 | 方向键、Tab、Ctrl+C、粘贴 | 行为与正常终端一致 |
| Problems | 在 JS/TS、JSON、Java、Go、Rust、YAML 等文件中制造语法错误并修复 | 错误出现、定位正确、修复后消失 |
| LSP | 对 TS/Python 文件运行 Definition/References/Implementation/Hover | 命中正确 Provider，路径/行号跳转正确；无 Provider 时显示明确错误 |
| Git 只读 | 检查普通仓库、无仓库、worktree、超大 diff | 只读展示；无仓库不误报；输出有上限 |
| Git 写入门禁 | 检查 UI 与 Remote | Stage/Commit 不可调用，不存在绕过入口 |
| Session 隔离 | 两个 Session 同时打开终端/文件/Git/LSP | 视图、命令和结果不串线 |
| 故障恢复 | 断开连接、重连、关闭标签、卸载插件 | 无悬挂终端、重复输入或跨 Session 资源泄漏 |

## 当前验证状态

- GitHub Actions：以对应当前 main SHA 的 Typecheck、Build、Tests、Package whitelist 全部成功为代码级证据。
- 上游契约：按 DSH `dsh-v0.4.0-rc.2` 源码核对 TerminalView、TerminalView.resize/write/acknowledge、LSP Provider/Query 契约。
- 真实 Host/Client 实机验收：**待在目标 DSH 安装环境执行**。仓库 CI 没有启动真实用户 profile，不能据此标记通过。
