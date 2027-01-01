# Guarded workspace save design / 安全文件保存设计

Status: audited design; implementation intentionally gated on the generated Typert Remote toolchain and target DSH compatibility verification.

## Decision

The existing `workspaceFiles` API remains read-only. The editor must not call it for mutation, and the Host must not write with Node `fs`, a raw HTTP endpoint, or an unguarded `ctx.fs.writeText`.

The intended route is a generated Host-to-Client Typert Remote owned by this plugin. DSH's Remote cookbook requires a Host Cordis service extending `TypertRemoteService`, `@Remote` methods, generated Host `./typert` and Client `./remote` artifacts, and a Client namespace injection. The current standalone esbuild pipeline does not generate those artifacts, and the current manifest does not declare the Typert protocol/toolchain. Do not fake this with a hand-written `ctx.remote` namespace or a second custom HTTP endpoint.

## Required Host-side transaction

1. Resolve the requested Session through the DSH Session lookup binding. Never trust a caller-supplied cwd, workspace root, or host path.
2. Resolve the path against that Session's current workspace root, and reject paths outside the Explorer workspace. Inspect the final path with `ctx.fs.lstat` before resolving so a final symlink cannot silently redirect an editor save.
3. Require the DSH sandbox-enforcing filesystem capability. A plain `fs-local` provider ignores the per-call sandbox policy; the presence of `ctx.fs.writeText` alone is not proof of confinement.
4. Resolve the per-call policy with `ctx.sandboxPolicy.resolve({ session })`. Pass that exact policy to the filesystem mutation. A `read-only` policy must fail; `workspace-write` must remain constrained to the Session root; any wider mode must come only from DSH's own session policy.
5. Use an optimistic version guard. For an existing file, require the version captured by the Client and call `writeText` with `{ kind: 'replaceIfVersion', version }`. For a new file, use `{ kind: 'createIfAbsent' }`. Never omit `expected`, because omission is an unconditional create-or-overwrite.
6. Let the provider perform atomic publication and the sandbox check. Return the new opaque version to the Client. A stale version must be reported as a conflict and must not be retried as an unconditional overwrite.
7. If the observation-policy plugin is present, integrate with its `fs/write-intent` / `fs/observed` contract without assuming it is installed: upstream documents it as optional and disabled in the shipped base composition. A missing policy listener must never downgrade a guarded write into an unguarded write.

## Client behavior

- Keep unsaved text in the editor and show a clear dirty/saving/saved/conflict/error state.
- Send only Session identity, workspace-relative path, text and the opaque version returned by the read/stat API. Never send a client-selected absolute root or sandbox mode.
- On `FS_STALE_VERSION`, preserve the user's buffer and offer reload/compare; do not overwrite the newer file.
- On `FS_SANDBOX_DENIED`, show the active DSH mode and keep the buffer dirty.
- Abort on Session switch or editor disposal. Cancellation before atomic publication must not publish; after a successful publication, refresh the file version before another save.

## Compatibility and release gates

- Verify that the target DSH 0.4.x range actually ships the Typert protocol, gateway assembly, Session lookup and sandbox-policy contracts. Current upstream docs describe the intended API, but do not prove every declared 0.4.x version implements it.
- Add the generated Host `./typert` and Client `./remote` artifacts to package exports and wire the official build generation order. The current `npm run build` does not do this.
- Add Host transaction tests for create-only, versioned replace, stale conflict, path traversal, final symlink, cross-Session access, read-only denial, workspace boundary denial, cancellation and policy-plugin-absent behavior.
- Add Client tests for dirty-buffer preservation, conflict UX, Session switching and cancellation.
- Run typecheck, build, tests and pack whitelist in CI, then validate the Remote and filesystem behavior in a real DSH 0.4.x installation.

Until all gates pass, saving remains disabled and the Explorer remains explicitly read-only.
