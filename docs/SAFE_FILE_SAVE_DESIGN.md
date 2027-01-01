# Guarded Workspace Save Design and Implementation

## Status

P0 guarded-save implementation is present in `main`. The TypeScript contract, Typert generation, build, unit tests, and package whitelist pass in CI.

**Not yet accepted as DSH runtime integration:** this repository's CI does not launch a complete DeepSeek Harness Host + Client profile. The first real DSH install must still verify Host Typert loading, Client Remote mounting, Session lookup resolution, and the active `dsh-fs-sandbox` backend.

The implementation is pinned to DSH source tag `dsh-v0.4.0-rc.2`; do not widen the declared compatibility range without testing each DSH API revision.

## Architecture

- Read path: Client uses the official read-only `remote:workspaceFiles` API.
- Write path: a generated Typert Remote namespace named `workspaceSave`.
- Host service: `WorkspaceSaveService`, registered through Cordis and described by generated `./typert`. The Host plugin injects `fs` and `sandboxPolicy` explicitly; `dsh-fs-sandbox` itself declares `static inject = ['sandboxPolicy']` in the pinned source.
- Client contribution: generated `./remote`, mounted through `ctx.remote.$mount(TYPERT_REMOTE)`.
- Public Remote payload types live at the package's non-root `./types` type subpath.
- Session identity: the Remote method accepts DSH `Session` as a Typert lookup. The Gateway resolves the actual Session on Host. Client also sends the workspace root from its read snapshot as an expected-root assertion only; Host compares it with the current policy root and never uses the Client value to resolve a filesystem path.

## Generator pipeline

`scripts/generate-typert.mjs`:

1. Clones only the pinned DSH source tag with sparse checkout.
2. Loads the upstream TypeScript generator source through `tsx`.
3. Creates a temporary workspace with the plugin package, DSH Typert protocol shim, and Session lookup type shim.
4. Runs `WorkspaceTypertGenerator` and emits Host `./typert` and Client `./remote` artifacts into `dist`.
5. Removes the temporary workspace.

The protocol and Session shims are compile-time generator inputs only. Runtime code imports the real DSH packages. The Session lookup shim exposes `SessionId` from the public `@deepseek-ai/dsh-session/types` subpath, matching the DSH public type boundary.

## Capability probe and fail-closed behavior

Before enabling the editor, Client calls `workspaceSave.probe(sessionId, signal)`. Host checks:

- the Host plugin has injected the `fs` and `sandboxPolicy` services; `ctx.fs` exists and reports one of the documented DSH sandbox modes.
- `ctx.sandboxPolicy` is available.
- The Session identity was resolved by the Host lookup.
- The current Session policy is valid and is not `read-only`.
- The policy has an absolute workspace root.

If any check fails, the Client leaves the textarea read-only and disables Save. This is a capability check, not a permanent authorization: every actual save resolves the current Session policy again.

The Host requires the sandbox-enforcing filesystem backend. Plain `dsh-fs-local` does not enforce the per-call sandbox policy and must not be treated as safe for writes. Missing or unknown backend mode fails closed.

## Save transaction

1. Client reads a complete file through `workspaceFiles.read()`, retaining the returned opaque version token.
2. Client converts the selected absolute path into a workspace-relative POSIX path.
3. Client edits a local buffer. The `SaveCoordinator` serializes saves, snapshots the submitted content, and keeps newer edits dirty while a prior snapshot is in flight.
4. Client sends Session ID, relative path, content, and expected version through the generated Remote.
5. Host re-resolves the Session policy, verifies the Client's expected workspace root still matches, and validates the request.
6. Host rejects stale/different workspace roots, absolute paths, NUL bytes, backslash ambiguity, empty/dot/traversal segments, final and intermediate symlinks, non-directory parent segments, non-regular files, and targets outside the canonical Session workspace.
7. Host checks current file state and calls DSH `ctx.fs.writeText()`:
   - missing file + null expected version: `createIfAbsent`;
   - existing file + matching opaque version: `replaceIfVersion`.
8. Host passes the resolved per-call sandbox policy to `writeText`. The sandbox backend revalidates the target before publishing.
9. Client stores the new version and becomes clean only if the buffer still matches the submitted snapshot. Stale-version conflicts preserve the user's text.

## Client behavior

- Save button and Ctrl/Cmd+S shortcut.
- Save enabled only after a complete read and successful Host capability probe.
- States: empty, clean, dirty, saving, conflict, error.
- Session/file navigation asks before discarding dirty, saving, conflicted, or failed buffers.
- Cancel/navigation invalidates stale responses; the save coordinator does not apply old Session results to the new document.
- Current editor is CodeMirror 6 with one coordinator per open tab, file-type language extensions, line numbers, undo/redo, wrapping, font-size controls and read-only Diff view.
- Local IndexedDB draft backup is opt-in and disabled by default. When enabled it stores content only on this browser, automatically restores drafts based on the same file version, and asks before restoring stale-base content. Disabling the option clears the draft store.

## Guarded mutations

- Create file: `writeText(..., { kind: 'createIfAbsent' }, ..., sessionPolicy)`; existing paths are never overwritten.
- Rename file: `moveFile()` requires the source's observed version and uses `createIfAbsent` for the destination. If destination publication succeeds but source cleanup fails, the Remote reports the partial result and the UI does not pretend the source vanished.
- Delete file: `deleteFile()` requires the observed source version and the per-call Session sandbox policy.
- All mutation paths are workspace-relative, reject traversal and symlinks, verify parent directories and canonical containment, and re-resolve Session policy before mutation.
- Directory creation is intentionally unavailable: the pinned `0.4.0-rc.2` FileSystem surface does not define a directory-creation operation.

## Tests in CI

Current automated coverage includes:

- sandbox backend missing/unknown mode fails closed;
- read-only Session policy denied;
- invalid Session identity denied;
- workspace-relative path conversion, including Windows separators, plus case-aware Client/Host workspace-root binding;
- absolute/traversal/NUL/backslash path rejection;
- final and intermediate symlink rejection, non-directory parent rejection, and reliance on the sandbox backend as the final TOCTOU fence;
- Session policy re-resolution immediately before write and workspace-root change rejection;
- well-formed UTF-8 text validation, binary NUL rejection and a 2 MiB encoded-byte limit;
- create/update contention, simultaneous same-name create, deletion after read, post-preflight sandbox denial and cancellation after filesystem inspection;
- canonical workspace containment;
- create-only and replace-if-version semantics;
- version-guarded rename, destination collision/traversal/symlink denial, and version-guarded delete;
- stale version conflict;
- cancellation and dirty-buffer preservation;
- editing while a save is in flight;
- clearing/discarding a buffer on navigation;
- stale Session response isolation.

These are deterministic unit tests with fake DSH context/filesystem adapters. They do not replace a real DSH profile integration test.

## Required real-runtime acceptance

Run against a DSH `0.4.0-rc.2` profile with API Gateway, API Remotes, Typert loader, Session Controller, Client UI Session/Slots, `dsh-fs-sandbox`, and sandbox policy enabled:

1. Confirm Host loads generated `./typert` and Client mounts generated `./remote`.
2. Confirm the Session lookup resolves the actual Session and rejects an unrelated Session.
3. Save an existing file and confirm the version advances.
4. Attempt a second write with the stale version and confirm it is rejected without losing Client text.
5. Confirm read-only policy and missing sandbox backend keep the editor read-only.
6. Test path traversal, final and intermediate symlinks, and workspace escape.
7. Cancel an in-flight save and switch Sessions; confirm no stale UI update.
8. Confirm process restart and reconnect behavior.

Do not enable broader compatibility or remove fail-closed checks until these tests pass on the target DSH runtime.
