# Self-audit / 自检报告

## Latest status — 2027-01-01: P0 guarded-save implementation

**P0 code path is implemented on `main`. Real DSH Host + Client runtime acceptance is still pending.** Do not interpret CI success as proof that the target user's DSH profile has loaded every required provider.

| P0 | Implementation status | Evidence / behavior |
|---|---|---|
| P0-1 Typert generation | Complete | Pinned `dsh-v0.4.0-rc.2` source generator; temporary workspace emits Host `./typert` and Client `./remote`. |
| P0-2 Host Remote | Complete in code | `WorkspaceSaveService` exposes `probe` and `save`, registered through Cordis. |
| P0-3 Session identity | Complete in code | Remote uses DSH `Session` lookup; Host resolves identity instead of trusting Client cwd/root. |
| P0-4 Path protection | Complete in code | Relative-path validation, expected workspace-root binding, canonical containment, symlink and special-file rejection. |
| P0-5 Sandbox verification | Complete in code; runtime pending | Host checks documented sandbox mode and policy; Client capability probe keeps editor read-only if unavailable. |
| P0-6 Safe filesystem write | Complete in code | Official DSH `Context` / `FileSystem` types, opaque `FsVersion`, `createIfAbsent` / `replaceIfVersion`, per-call policy. |
| P0-7 Permission checks | Complete in code | Session policy is re-resolved for probe and every write; read-only is denied. |
| P0-8 Client Remote | Complete in code | Client loads API Remotes, mounts generated `TYPERT_REMOTE`, and connects `SaveCoordinator`. |
| P0-9 Save UI | Complete in code | Versioned textarea, Save button, Ctrl/Cmd+S, dirty/saving/conflict/error handling and navigation confirmation. |

### Latest CI evidence

- Typecheck: pass
- Build: pass
- Tests: **34/34 pass**
- Package whitelist: pass
- Workflow: [GitHub Actions run #53145614772](https://github.com/Alvin070911/dsh-workbench-ide/actions/runs/53145614772)

Unit tests use deterministic fake DSH context/filesystem adapters. They do not constitute a real DSH runtime test.

### Remaining P0 acceptance gate

Run the plugin in a real DSH `0.4.0-rc.2` profile with API Gateway, API Remotes, Client UI Session/Slots, Typert loader, Session Controller, `dsh-fs-sandbox`, and sandbox policy; verify:
1. Host Typert loader reads `./typert`; Client `ctx.remote.$mount(TYPERT_REMOTE)` succeeds.
2. Session Controller resolves the actual Session and rejects cross-Session access; expected workspace-root assertions prevent a stale cwd from redirecting a save.
3. `dsh-fs-sandbox` and `sandboxPolicy` are active in that profile.
4. Existing-file save advances the opaque version; stale writes are rejected without losing the Client buffer.
5. Read-only policy and missing sandbox backend keep the editor read-only.
6. Traversal, final/intermediate symlink, workspace escape, cancellation, Session switch and reconnect behave correctly.

The compatibility declaration is therefore intentionally limited to `>=0.4.0-rc.2 <0.4.1-0`. No full DSH runtime version is yet claimed as tested.

> Historical notes below describe earlier checkpoints. Where they conflict with this latest status, this section and `docs/SAFE_FILE_SAVE_DESIGN.md` are authoritative.


## Repository state
- Target branch: `main` (all implementation commits are directly on main).
- Package: `dsh-workbench-ide@0.1.0-alpha.1`.
- DSH compatible range: `>=0.4.0-rc.2 <0.4.1-0`; the pinned API contracts are typechecked, but no full DSH runtime version is claimed as tested.
- Tested DSH versions: none yet. Node engine declaration is copied from the upstream target baseline and must be checked on the installation machine.

## Historical scaffold notes (superseded by latest P0 status above)
- Cordis Host entry with `apply(ctx, config)`, lifecycle-bound cleanup through `ctx.effect`.
- Client manifest via `dsh.client.platform=web` and `exports["./client"]`.
- Fixed protocol constants and handshake response containing the resolved configuration, capabilities, compatibility boolean and warnings.
- Authenticated exact WebServer route at `/dsh-workbench-ide/v1`; Client uses same-origin POST.
- Client bundle build emits the DSH lazy-CJS factory registration shape `window.__ModuleLoader__.load({id, factory})`, with CodeMirror dependencies bundled.
- Capability probing now checks the documented DSH service contracts: `workspaceFiles.scopeOf/list/read/stat`, `terminalController.openForAgent/readScreen/attach/close`, `approval.setPolicy`, `tools.guard`, and `lsp.query`; terminal and diagnostics downgrade when those exact methods are absent.
- `ctx.tools.guard()` monotonic final guard screens command-like arguments against hardGuardCommands and denies matching tool dispatches. It cannot grant permission or bypass the DSH sandbox.
- Native DSH approval policy bridge: the Host calls `ctx.approval.setPolicy(agent, 'ask')` for already-live agents, and appends the official `approval/policy` session event (the same initialization path as DSH's exported `setApprovalPolicy`) for `agent/created` before the first prompt, including startup/resume sources. `manual` and `auto-policy` conservatively map to native `ask`; dynamic risk-based `auto-policy` is not implemented. `bypass` is always forced to `manual`, even when `allowBypass=true`, because the documented DSH policy API only exposes `ask`/`never` and no supported bypass grant API. No answerer is fabricated; without a real answerer, DSH returns `unavailable` and denies.

## Important incomplete integrations
- Client approval answerer is implemented over the official forwarded Remote waterfall: `ctx.remote.$on('approval/request', function (request, next) { ... })`. It resolves ownership through `ctx.sessions.scopeOf(this)`, delegates out-of-scope requests via `next()`, and presents only tool name, session, call id and reason. Explicit Allow once returns `allowed-once`; Reject returns `rejected`; abort and plugin disposal return `cancelled`. The Host deliberately does not register a competing `approval/request` listener, preserving DSH's shipped Remote forwarder. The approval card is mounted independently of the Workbench slot and has an abort-aware queue. Real DSH 0.4.x transport, scope routing and UI lifecycle still require integration testing.
- `auto-policy` currently maps conservatively to native `ask`; no risk-classification/Auto-review provider mapping exists yet.
- The Client now has a working approval decision queue/card surface, but remains a workbench shell rather than the full Explorer/multi-tab save/rename/Diff/Git/terminal/Problems/session/Trajectory product.
- Workspace adapter uses the documented session-scoped `workspaceFiles` read/list/stat API. It intentionally exposes no direct write: edits must traverse `ctx.fs` policy events and the DSH sandbox. Terminal adapter uses `terminalController.openForAgent` (not unrestricted user-shell `create`), `readScreen`, `attach`, and `close`. The exact Remote routing/request payloads and 0.4.x runtime permissions remain unverified.
- No actual LSP server is started. Diagnostics are a pluggable seam with static/disabled fallback.

## Test evidence
- GitHub Actions verification run **53121425460**: PASS on Node 24.22.3. All steps completed successfully: dependency installation, `npm run typecheck`, `npm run build`, `npm test`, and `npm run pack:check`.
- Validated commit: `1e73eac64980646765c77875686cc7772cd4fa154132b003a95088edb8d20cf2` (includes the Remote approval answerer, scoped session ownership check, one-shot UI decisions, abort/disposal cancellation, and queue tests).
- The first run after adding the Remote listener caught a strict TypeScript error for an untyped `this` context. The listener now declares `this: unknown`; the latest full CI run passed after that fix.
- Earlier local targeted Host/shared/layout checks also passed; the GitHub Actions run is the authoritative full verification for the tested commit.
- Initial CI attempts failed before code execution because this repository uses SHA-256 Git object IDs while the runner initialized SHA-1. The workflow now configures `init.defaultObjectFormat=sha256` before checkout; the successful run confirms this fix.
- Real DSH 0.4.x runtime integration remains unverified. Passing build/tests do not establish Host loading, Client mounting, actual workspace permission enforcement, PTY operation, or the interactive approval answerer.

## DSH schema evidence
- Client entry: upstream Client Modules documentation states that a browser package declares `dsh.client.platform: "web"` and exports `"./client"`; the bundle is registered as a lazy CJS factory using `window.__ModuleLoader__.load({id, factory})`.
- Approval: upstream DSH approval reference documents `ctx.approval.request()`, closed outcomes and the `approval/request` waterfall. The shipped DSH `ui-approval` Client consumes it through `ctx.remote.$on('approval/request', ...)`; out-of-tree clients should not register a competing Host waterfall listener, or they may swallow the shipped Remote forwarder. Tools reference documents `ctx.tools.guard()` as a monotonic final pre-dispatch denial.
- Web route: upstream WebServer reference documents exact route registration via `ctx.webServer.register({kind:"exact", path, handler})`, with the authenticated Peer passed to the handler.
- Sources: https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/client-modules ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/approval ; https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-approval/src/client/index.ts ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/tools ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/web-server ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/workspace ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/filesystem ; https://deepseek-harness.github.io/deepseek-harness/reference/subsystems/lsp

## Release gate
Do not describe this initial scaffold as production-ready until a real DSH 0.4.x installation validates Host loading, Client lazy-CJS materialization, route trust, approval answerer integration, and all four npm commands.

## Workspace Explorer / Remote read integration (2027-01-01)
- Client injects the official `remote:workspaceFiles` namespace and reads the Session catalog through `ctx.sessions.list`.
- The Explorer roots each selected catalog Session at its Host-reported `cwd`; it lists directories lazily with `workspaceFiles.list(sessionId, { path }, signal)`, sorts directories before files using natural case-insensitive order, and displays unsupported entry kinds as non-actionable.
- Text files are read through bounded 200-line pages with `workspaceFiles.read(sessionId, { path }, { offset, limit }, signal)`. Session switches and superseded reads abort in-flight requests; stale completions are ignored.
- Host adapter signatures now use DSH `WorkspaceLocation` objects rather than a guessed string path argument.
- DSH's official workspace-files package explicitly states that it never mutates files. Save/edit is intentionally not implemented; adding a direct `ctx.fs.writeText` call or a guessed Remote would bypass the required DSH policy/sandbox path. A dedicated guarded Host Remote and end-to-end approval validation remain release blockers.
- Added unit coverage for POSIX/Windows child paths, unsafe entry names, natural ordering, Remote result failures, and paged text concatenation.
- Follow-up CI run **53121905031**: PASS on Node 24.22.3 for commit `1da7ed79d7ac74ad36f8c44cfd6f202856dbc4641d88b6c3ae850282d651ea40`. Dependency installation, typecheck, build, all 14 tests, and package whitelist passed. The preceding run exposed only a malformed Windows-path test fixture (the fixture contained doubled separators); the fixture was corrected and the complete workflow rerun successfully.


## Guarded file-save audit (2027-01-01)
- Confirmed from current upstream DSH filesystem docs: `workspaceFiles` is read-only; mutations belong to `ctx.fs`. `writeText` is atomic, but omitting its optional `expected` argument means unconditional create-or-overwrite. Existing-file saves therefore require `replaceIfVersion`; new-file saves require `createIfAbsent`.
- Confirmed the filesystem API accepts the per-call `SandboxExecutionPolicy` as the final `writeText` argument. The policy must be resolved from the exact Session via `ctx.sandboxPolicy.resolve({ session })`; the sandbox backend fences mutations according to `read-only`, `workspace-write`, or `danger-full-access`.
- A plain `fs-local` provider ignores that policy. The implementation must prove the sandbox-enforcing backend is active rather than treating the existence of `ctx.fs.writeText` as a security guarantee.
- Confirmed the upstream observation-policy plugin is optional and disabled in the shipped base composition. A missing `fs/write-intent` listener cannot be allowed to turn a save into an unconditional write.
- Confirmed official Client-to-Host APIs are generated Typert Remotes: Host `TypertRemoteService` + `@Remote`, generated `./typert` and `./remote` exports, and Client namespace injection. The current package only builds ordinary ESM and the lazy browser bundle; it has no Typert generation step or Typert protocol dependency.
- No save endpoint or write code was added in this pass: the repository's declared DSH range has not been verified against the current upstream Typert/sandbox APIs, and implementing a guessed Remote would create a false sense of safe saving. The explicit design and release gates are in `docs/SAFE_FILE_SAVE_DESIGN.md`.
- Latest main CI before this documentation-only audit: run **53121961686** completed successfully. The preceding feature-code run **53121905031** passed install, typecheck, build, 14 tests and pack whitelist on Node 24.22.3.


## Client guarded-save transaction model (2027-01-01)
- Added `src/client/save.ts`, a transport-independent Client transaction state machine. It sends session identity, workspace-relative path, content and the opaque expected version; the transport must be the future guarded Typert Remote and is not implemented by this module.
- Successful writes update the opaque version. `FS_STALE_VERSION` and `FS_NOT_OBSERVED` enter conflict without discarding the user's buffer. Other failures remain visible as errors and retain dirty content.
- Concurrent saves are serialized. Edits made during an in-flight save remain dirty after the submitted snapshot succeeds, using the returned version for the next save. Session reload aborts stale in-flight work and cannot mutate the new document state.
- Added four deterministic tests for optimistic version use, conflict preservation, edit-during-save behavior, and Session-switch cancellation. The UI still intentionally advertises read-only until the Host Remote, sandbox backend proof and target-version integration gates are completed.


## Follow-up DSH 0.4 API source audit (2027-01-01)
- Checked the exact upstream source tag `dsh-v0.4.0-rc.2` through GitHub: it contains `@deepseek-ai/dsh-typert-protocol`, `@deepseek-ai/dsh-api-gateway`, `@deepseek-ai/dsh-api-remotes`, the Typert registry/loader and `dsh-fs-sandbox`. This establishes source presence at that tag only; no DSH runtime was available for an integration test.
- The official API Gateway uses the shared Connection `/api` RPC carrier and generated Typert contributions. The Client contribution is mounted with `ctx.remote.$mount()`; the Gateway validates generated invocation descriptors and resolves Host lookup identities. A hand-written HTTP save route is not an acceptable substitute.
- The exact `dsh-v0.4.0-rc.2` `ctx.fs.writeText` signature accepts `FsWriteIntent` as an optional third argument and `SandboxExecutionPolicy` as the final argument. The save adapter must nevertheless always pass `{ kind: 'createIfAbsent' }` for a new file or `{ kind: 'replaceIfVersion', version }` for an existing file; omission is unconditional create-or-overwrite.
- `dsh-fs-sandbox` is a separate backend from `dsh-fs-local`; it re-canonicalizes the target immediately before mutation and checks the supplied per-call policy. The base filesystem provider does not enforce this policy. The composition must load the sandbox backend together with `ctx.sandboxPolicy`.
- DSH `v0.4.1-alpha.1` release notes announce another `writeText` / `writeBytes` API change requiring explicit `FsWriteOptions`. Therefore the repo's broad `>=0.4.0-alpha.0 <0.5.0` compatibility declaration cannot be treated as one stable write contract.
- The official Typert generator's `WorkspaceTypertGenerator` is workspace-oriented: it discovers packages through a workspace root containing `tsconfig.host.json` and a `packages/` directory, and emits the Host `./typert` and Client `./remote` artifacts from that graph. This standalone repository currently has neither the DSH monorepo's package layout nor a generated artifact pipeline. Do not replace the missing generator output with a guessed Remote or permissive source-mode fallback.
- No Host save endpoint, Session lookup resolver, generated Typert contribution, or real sandbox write has been added in this audit. The Client's four save-transaction tests continue to validate only the transport-independent state machine. Save remains disabled in the UI.
- Required next gate: establish a supported standalone Typert artifact-generation workflow (or move the package into a DSH workspace build), then implement the Session-owned Host Remote and run it against an actual DSH `0.4.0-rc.2` composition with `dsh-fs-sandbox`. Only after this should the UI be wired to Save.


## P0 guarded save implementation checkpoint (2027-01-01)
- Added `src/host/save.ts` with a fail-closed Host save core. It requires a recognized DSH sandbox backend `sandboxMode`, a Host-resolved Session identity, a verified per-Session policy, non-read-only mode, a workspace-relative path, final-symlink rejection, canonical workspace containment, regular-file checks, and explicit create/versioned-replace intents. The exact policy is passed to `ctx.fs.writeText`; stale and sandbox errors are preserved.
- Added unit tests with an injected fake filesystem for backend absence/unknown mode, missing Session identity, traversal/absolute/backslash paths, final symlink, resolved target outside workspace, read-only policy, create-only, versioned replacement, stale conflict, cancellation and DSH error propagation.
- These are isolated service-core tests, not a real DSH integration test. The function is not yet registered as a Typert Remote and is not called by the Client. Save remains disabled.
- Blocking upstream packaging fact: the DSH source tag `dsh-v0.4.0-rc.2` has a workspace Typert generator source package, but the public npm page currently exposes `@deepseek-ai/dsh-typert-generator` as `0.0.1-rc.1`, not `0.4.0-rc.2`. The published package documentation describes an earlier artifact contract. Do not add it as if it were the matching generator without verifying its output against the rc.2 Host Gateway/Loader and Client Remote runtime.
- Remaining P0: establish a supported standalone generator/package layout; implement and load Host `./typert` and Client `./remote`; bind Session lookup and Remote namespace; wire `SaveCoordinator` and editor Save UI; run actual DSH rc.2 integration tests for cross-session, sandbox enforcement, and create/update/conflict/cancel. No P0 completion claim is justified yet.
