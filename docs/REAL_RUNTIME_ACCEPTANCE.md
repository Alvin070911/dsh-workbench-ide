# DSH Runtime Acceptance Runbook

## Scope and evidence boundary

Target profile: DeepSeek Harness `0.4.0-rc.2`, source pin `29eacede0b60be1d4943f53ab40854d55a207ffd`.

**Current status: NOT RUN against a real DSH Host + Client profile.** Repository CI currently proves generation/typecheck/build/unit tests/package whitelist. The unit tests use fake filesystem and policy objects; they do not prove that an installed DSH profile loaded the plugin or activated the sandbox provider.

Do not mark P0/P1 runtime acceptance complete based only on CI.

## P0 — real Host / Client / sandbox acceptance

Run these checks in the actual DSH profile that will host the plugin, with `dsh-fs-sandbox` and `sandboxPolicy` enabled.

| ID | Check | Required evidence |
|---|---|---|
| P0-01 | Host Typert loader loads the package `./typert` contribution | Host startup log showing the generated `workspaceSave` service registered without loader errors |
| P0-02 | Client lazy-CJS factory loads and `$mount(TYPERT_REMOTE)` resolves | Browser console/network log showing the Client mounted and Remote handshake completed |
| P0-03 | Session lookup is authoritative | Probe/save request for Session A resolves to Host Session A; an invocation scoped to Session B cannot mutate A |
| P0-04 | Sandbox provider is active | Runtime inspection confirms `ctx.fs.sandboxMode` is the sandbox-enforcing provider, and `ctx.sandboxPolicy.resolve({session})` returns the Session policy |
| P0-05 | Create and update | Create a new file, update it, reopen it and verify content/version are returned through the guarded Remote |
| P0-06 | Version conflict | Have two Clients read the same version; let one save, then verify the other receives a stale conflict and its editor buffer remains intact |
| P0-07 | Read-only / backend missing | Change Session to read-only or remove sandbox provider; New/Rename/Delete/Save must fail closed without changing files |
| P0-08 | Path and symlink defenses | Attempt traversal, absolute paths, final symlink, intermediate symlink and workspace-root escape; no outside target may change |
| P0-09 | Abort and lifecycle | Cancel during preflight, switch Session, disconnect/reconnect Client and restart Host; stale work must not publish into another Session |

## P1 — real filesystem and lifecycle hardening

| ID | Check | Required evidence |
|---|---|---|
| P1-01 | Symlink TOCTOU race | Swap a parent/leaf to a symlink between Host preflight and publication; sandbox backend rejects the operation |
| P1-02 | Multi-process concurrency | Two independent Client/Host requests with the same observed version: at most one publication succeeds |
| P1-03 | Dynamic policy revocation | Flip the active Session policy to read-only/unknown or change its root between inspection and mutation; save/rename/delete all reject |
| P1-04 | Crash during save/rename | Kill/restart Host around publication and inspect target/source/destination state for atomicity or reported partial success |
| P1-05 | Network retry | Disconnect after request dispatch and reconnect; verify an ambiguous retry cannot overwrite a newer version |
| P1-06 | Delete/rename partial success | Force source cleanup failure during rename and confirm the UI reports the destination plus retained source accurately |
| P1-07 | Long-running/offline | Repeat offline, multi-round reconnect and large-file editing; verify no stale Session state or draft leakage |

## P2 — browser UI acceptance

- Switch between two Sessions sharing a browser; confirm tabs, expanded directories and preferences remain isolated by Session + workspace root.
- Reload the browser; confirm open tabs and active file restore, and dirty content is restored only through the opt-in local-draft feature.
- Change Explorer/Chat widths, editor font size, line wrapping, theme and locale; reload and confirm preferences persist.
- Search a nested file/folder name; verify search-limit notices are shown when a cap is reached. The search indexes names only and does not read file contents.
- Verify mobile/narrow layout and the normal Agent/IDE mode toggle.

## Result report template

Record the following for every row: `PASS` / `FAIL` / `BLOCKED`, exact DSH version, timestamp, Session setup, relevant Host log, browser console output and a small reproduction description. Redact tokens, user data and absolute secrets before sharing logs.

P0 and real-runtime P1 remain **BLOCKED** until run against the target DSH profile and evidence is attached to the release record.
