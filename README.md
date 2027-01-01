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
- Session 工作区文件树、分页读取、当前目录筛选、刷新和目录展开状态。
- CodeMirror 6 编辑器，按文件扩展名加载 JavaScript/TypeScript、JSON、HTML、CSS、Markdown、Python 语法；多标签分别保留未保存缓冲区。
- Diff 审阅、撤销/重做、行号、行换行切换和字号调节；本机 IndexedDB 草稿备份默认关闭，用户启用后才在本地持久化，并按基础文件版本自动恢复或提示冲突恢复。
- 保存仅通过生成式 Typert Remote；Host 使用 DSH Session lookup、`ctx.sandboxPolicy` 和 sandbox-enforcing `ctx.fs`。
- 保存按钮只有在 Host 确认沙箱后端存在、Session 策略允许写入且文件版本可用时才会启用。否则文件保持只读。
- 现有文件使用读取时获得的 opaque version 做乐观并发保护；Host 对新文件使用 `createIfAbsent`，对已有文件使用 `replaceIfVersion`。UI 通过 Host Remote 提供带版本守卫的新建文件、重命名和删除操作；目前不提供新建目录（锁定的 DSH FileSystem API 没有目录创建原语）。
- Host 会检查中间路径段符号链接、写入前重新解析 Session 策略，并限制编辑器文本保存为最大 2 MiB 的合法 UTF-8（拒绝 NUL/非法 surrogate）；二进制文件不开放文本保存。
- 仍未完成：Git 面板、完整交互式终端、Problems 面板、LSP 服务、Trajectory、目录创建、项目级全局搜索、布局持久化及完整 i18n/主题设置。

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

已验证的最近一次完整 CI（提交 `42fb747`）：Typecheck、Build、51/51 tests、Package whitelist 均通过。新增 IndexedDB 草稿和最终 UI 更新的最新提交仍需其对应 Actions 完整通过后才能作为最终 CI 证据。

[查看 GitHub Actions](https://github.com/Alvin070911/dsh-workbench-ide/actions)

## 实机验收仍需完成

需要在真实 DSH `0.4.0-rc.2` 运行环境确认：

- Host Typert loader 正确加载 `./typert`，Client `$mount(TYPERT_REMOTE)` 成功。
- Session lookup 只允许目标 Session 的合法调用。
- `dsh-fs-sandbox` 与 `sandboxPolicy` 在目标 profile 中确实启用。
- 创建、版本更新、stale conflict、只读策略、沙箱缺失、符号链接逃逸和取消操作均符合预期。

因此当前状态是 **P0 代码链路已实现并通过 CI，真实 DSH 运行时验收尚未完成**；不能将其描述为已经在用户的 DSH 环境中验证可用。

## License

MIT，发布前由仓库所有者最终确认；若需私有未授权分发，将 package license 与 LICENSE 同步设为 UNLICENSED。
