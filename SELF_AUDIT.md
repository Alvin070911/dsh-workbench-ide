# Self-audit / 自检报告

## Repository state
- Target branch: `main` (all implementation commits are directly on main).
- Package: `dsh-workbench-ide@0.1.0-alpha.1`.
- DSH compatible range: `>=0.4.0-alpha.0 <0.5.0`; no 0.4.x version is claimed as tested.
- Tested DSH versions: none yet. Node engine declaration is copied from the upstream target baseline and must be checked on the installation machine.

## Implemented in this initial scaffold
- Cordis Host entry with `apply(ctx, config)`, lifecycle-bound cleanup through `ctx.effect`.
- Client manifest via `dsh.client.platform=web` and `exports["./client"]`.
- Fixed protocol constants and handshake response containing the resolved configuration, capabilities, compatibility boolean and warnings.
- Authenticated exact WebServer route at `/dsh-workbench-ide/v1`; Client uses same-origin POST.
- Client bundle build emits the DSH lazy-CJS factory registration shape `window.__ModuleLoader__.load({id, factory})`, with CodeMirror dependencies bundled.
- Capability probing now checks the documented DSH service contracts: `workspaceFiles.scopeOf/list/read/stat`, `terminalController.openForAgent/readScreen/attach/close`, `approval.setPolicy`, `tools.guard`, and `lsp.query`; terminal and diagnostics downgrade when those exact methods are absent.
- `ctx.tools.guard()` monotonic final guard screens command-like arguments against hardGuardCommands and denies matching tool dispatches. It cannot grant permission or bypass the DSH sandbox.
- Native DSH approval policy bridge: the Host calls `ctx.approval.setPolicy(agent, 'ask')` for currently listed agents and on the official `agent/created` serial lifecycle event (including startup/resume sources). `manual` and `auto-policy` conservatively map to native `ask`; dynamic risk-based `auto-policy` is not implemented. `bypass` is always forced to `manual`, even when `allowBypass=true`, because the documented DSH policy API only exposes `ask`/`never` and no supported bypass grant API. No answerer is fabricated; without a real answerer, DSH returns `unavailable` and denies.

## Important incomplete integrations
- The actual DSH `approval/request` waterfall is not yet paired with a Workbench human-answerer UI. The Host now sets native per-agent policy to `ask`, but until a trusted human answerer is implemented, DSH's missing-answerer result remains `unavailable` and denies. This is safe but not a complete interactive approval feature.
- `auto-policy` currently maps conservatively to native `ask`; no risk-classification/Auto-review provider mapping exists yet.
- The Client is currently a workbench shell, not the full Explorer/multi-tab save/rename/Diff/Git/terminal/Problems/session/Trajectory product.
- Workspace adapter uses the documented session-scoped `workspaceFiles` read/list/stat API. It intentionally exposes no direct write: edits must traverse `ctx.fs` policy events and the DSH sandbox. Terminal adapter uses `terminalController.openForAgent` (not unrestricted user-shell `create`), `readScreen`, `attach`, and `close`. The exact Remote routing/request payloads and 0.4.x runtime permissions remain unverified.
- No actual LSP server is started. Diagnostics are a pluggable seam with static/disabled fallback.

## Test evidence
- Earlier local targeted TypeScript compilation of Host/shared/layout modules: PASS (before the latest native service-adapter changes).
- Earlier targeted approval, hard-guard, bypass downgrade, unavailable-approval fallback, layout snapshot and handshake-version assertions: PASS. New native policy and exact capability-probe tests are committed but awaiting CI execution.
- Full `npm install`: NOT completed in the execution environment (network/dependency installation timed out).
- Full `npm run typecheck`: BLOCKED because CodeMirror packages were not installed; after adding explicit listener typing, remaining diagnostics were unresolved CodeMirror module imports.
- `npm run build`, `npm test`, `npm run pack:check`: NOT VERIFIED; build dependencies were not installed and the current runtime is Node 22.16.0, below the declared Node engine range.
- GitHub Actions: initial runs failed during `actions/checkout` because queued jobs attempted to fetch intermediate commit SHAs after `main` had advanced; no code tests ran in those attempts. CI was changed to serialize the main workflow and explicitly check out current `main`. Verification run `53120748995` is currently in progress; no passing result is claimed.

## DSH schema evidence
- Client entry: upstream Client Modules documentation states that a browser package declares `dsh.client.platform: "web"` and exports `"./client"`; the bundle is registered as a lazy CJS factory using `window.__ModuleLoader__.load({id, factory})`.
- Approval: upstream DSH approval reference documents `ctx.approval.request()`, closed outcomes and `approval/request` waterfall; tools reference documents `ctx.tools.guard()` as a monotonic final pre-dispatch denial.
- Web route: upstream WebServer reference documents exact route registration via `ctx.webServer.register({kind:"exact", path, handler})`, with the authenticated Peer passed to the handler.
- Sources: https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/client-modules ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/approval ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/tools ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/web-server ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/workspace ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/filesystem ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/lsp

## Release gate
Do not describe this initial scaffold as production-ready until a real DSH 0.4.x installation validates Host loading, Client lazy-CJS materialization, route trust, approval answerer integration, and all four npm commands.
