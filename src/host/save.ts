import { isAbsolute } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-fs';
import type {} from '@deepseek-ai/dsh-sandbox-policy';
import type { GuardedSaveCapability, GuardedSaveCode, GuardedSaveRequest, GuardedSaveResult } from './types.js';
export type { GuardedSaveCode, GuardedSaveRequest, GuardedSaveResult, GuardedRenameRequest, GuardedRenameResult, GuardedDeleteRequest, GuardedDeleteResult } from './types.js';
import type { GuardedRenameRequest, GuardedRenameResult, GuardedDeleteRequest, GuardedDeleteResult } from './types.js';

export class GuardedSaveError extends Error {
  constructor(readonly code: GuardedSaveCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GuardedSaveError';
  }
}

type FsWriteIntent = NonNullable<Parameters<Context['fs']['writeText']>[2]>;
type FsVersion = Extract<FsWriteIntent, { kind: 'replaceIfVersion' }>['version'];

/** Text editor saves are intentionally bounded; binary files need a byte-oriented API. */
export const MAX_GUARDED_SAVE_BYTES = 2 * 1024 * 1024;

function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function fail(code: GuardedSaveCode, message: string): never {
  throw new GuardedSaveError(code, message);
}

function validateRelativePath(value: string): string {
  if (!value || value.includes('\0') || value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    return fail('FS_INVALID_PATH', 'A workspace-relative POSIX path is required.');
  }
  const parts = value.split('/');
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    return fail('FS_INVALID_PATH', 'The path contains an empty or traversal segment.');
  }
  return parts.join('/');
}

function sameWorkspaceRoot(left: string, right: string): boolean {
  const isWindows = (value: string) => /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith('\\\\');
  const leftWindows = isWindows(left);
  const rightWindows = isWindows(right);
  if (leftWindows !== rightWindows || !left || !right) return false;
  const normalize = (value: string) => value.replace(/\\/gu, '/').replace(/[\\/]+$/u, '');
  const a = normalize(left);
  const b = normalize(right);
  return leftWindows ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Read-only capability probe used by the Client before it enables editing.
 * The save operation independently resolves and enforces the policy again.
 */
export function probeWorkspaceSave(ctx: Context, session: Session): GuardedSaveCapability {
  let fs: Context['fs'] | undefined;
  let sandboxPolicy: Context['sandboxPolicy'] | undefined;
  let sandboxMode: string | undefined;
  try {
    fs = ctx.fs;
    sandboxPolicy = ctx.sandboxPolicy;
    sandboxMode = fs?.sandboxMode;
  } catch {
    return { enabled: false, code: 'FS_SANDBOX_UNAVAILABLE', reason: 'The DSH sandbox-enforcing filesystem is unavailable.' };
  }
  if (!fs || !sandboxMode || !['read-only', 'workspace-write', 'danger-full-access'].includes(sandboxMode) || !sandboxPolicy) {
    return { enabled: false, code: 'FS_SANDBOX_UNAVAILABLE', reason: 'The DSH sandbox-enforcing filesystem is unavailable.' };
  }
  if (!session || typeof session.id !== 'string' || !session.id) {
    return { enabled: false, code: 'FS_SANDBOX_DENIED', reason: 'A Host-resolved Session identity is required.' };
  }
  try {
    const policy = sandboxPolicy.resolve({ session });
    if (!policy || !['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)) {
      return { enabled: false, code: 'FS_SANDBOX_DENIED', reason: 'The DSH sandbox policy could not be verified.' };
    }
    if (policy.mode === 'read-only') {
      return { enabled: false, code: 'FS_SANDBOX_DENIED', mode: policy.mode, reason: 'The current DSH Session policy is read-only.' };
    }
    if (!policy.workspaceRoot || !isAbsolute(policy.workspaceRoot) || policy.workspaceRoot.includes(String.fromCharCode(0))) {
      return { enabled: false, code: 'FS_SANDBOX_DENIED', mode: policy.mode, reason: 'The Session workspace root is invalid.' };
    }
    return { enabled: true, mode: policy.mode, workspaceRoot: policy.workspaceRoot };
  } catch {
    return { enabled: false, code: 'FS_SANDBOX_DENIED', reason: 'The DSH sandbox policy could not be resolved for this Session.' };
  }
}

/**
 * Save through DSH's real FileSystem and SandboxPolicy contracts. The Session
 * parameter is resolved by Typert's Host lookup; no client-supplied root is trusted.
 */
export async function saveWorkspaceFile(
  ctx: Context,
  session: Session,
  request: GuardedSaveRequest,
  signal?: AbortSignal,
): Promise<GuardedSaveResult> {
  signal?.throwIfAborted();

  let fs: Context['fs'] | undefined;
  let sandboxPolicy: Context['sandboxPolicy'] | undefined;
  let sandboxMode: string | undefined;
  try {
    fs = ctx.fs;
    sandboxPolicy = ctx.sandboxPolicy;
    sandboxMode = fs?.sandboxMode;
  } catch {
    return fail('FS_SANDBOX_UNAVAILABLE', 'The DSH sandbox-enforcing filesystem is unavailable.');
  }
  if (!fs || !sandboxMode || !['read-only', 'workspace-write', 'danger-full-access'].includes(sandboxMode) || !sandboxPolicy) {
    return fail('FS_SANDBOX_UNAVAILABLE', 'The DSH sandbox-enforcing filesystem is unavailable.');
  }

  if (!session || typeof session.id !== 'string' || !session.id) {
    return fail('FS_SANDBOX_DENIED', 'A Host-resolved Session identity is required.');
  }
  if (!request || typeof request !== 'object') {
    return fail('FS_INVALID_PATH', 'The save request is malformed.');
  }

  let policy: ReturnType<Context['sandboxPolicy']['resolve']>;
  try {
    policy = sandboxPolicy.resolve({ session });
  } catch {
    return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be resolved for this Session.');
  }
  if (!policy || !['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)) {
    return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be verified.');
  }
  if (policy.mode === 'read-only') {
    return fail('FS_SANDBOX_DENIED', 'The current DSH Session policy is read-only.');
  }
  if (!policy.workspaceRoot || !isAbsolute(policy.workspaceRoot) || policy.workspaceRoot.includes('\0')) {
    return fail('FS_SANDBOX_DENIED', 'The Session workspace root is invalid.');
  }

  if (typeof request.workspaceRoot !== 'string' || !sameWorkspaceRoot(request.workspaceRoot, policy.workspaceRoot)) {
    return fail('FS_STALE_VERSION', 'The Session workspace changed since this file was loaded; reopen the file before saving.');
  }

  const relativePath = validateRelativePath(request.path);
  const pathParts = relativePath.split('/');
  if (typeof request.content !== 'string' || typeof request.expectedVersion !== 'string' && request.expectedVersion !== null) {
    return fail('FS_INVALID_PATH', 'The save request is malformed.');
  }
  if (!isWellFormedUnicode(request.content) || request.content.includes(String.fromCharCode(0))) {
    return fail('FS_INVALID_TEXT', 'The editor accepts well-formed UTF-8 text files only; binary content is not supported.');
  }
  if (new TextEncoder().encode(request.content).byteLength > MAX_GUARDED_SAVE_BYTES) {
    return fail('FS_FILE_TOO_LARGE', `Text files larger than ${MAX_GUARDED_SAVE_BYTES} bytes cannot be saved by the editor.`);
  }

  try {
    signal?.throwIfAborted();
    const root = await fs.resolve(policy.workspaceRoot, signal ? { signal } : {});
    signal?.throwIfAborted();
    // Inspect every existing parent entry: lstat on the leaf alone does not detect
    // an intermediate symlink. The sandbox backend still re-canonicalizes at write.
    for (let index = 1; index < pathParts.length; index++) {
      const parentPath = pathParts.slice(0, index).join('/');
      const parentEntry = await fs.lstat(parentPath, { cwd: policy.workspaceRoot }, signal);
      signal?.throwIfAborted();
      if (parentEntry?.type === 'symlink') {
        return fail('FS_SANDBOX_DENIED', 'Saving through an intermediate symbolic link is not permitted.');
      }
      if (parentEntry && parentEntry.type !== 'directory') {
        return fail('FS_NOT_DIRECTORY', 'Every parent path segment must be a directory.');
      }
    }
    const pathEntry = await fs.lstat(relativePath, { cwd: policy.workspaceRoot }, signal);
    signal?.throwIfAborted();
    if (pathEntry?.type === 'symlink') {
      return fail('FS_SANDBOX_DENIED', 'Saving through a symbolic link is not permitted.');
    }
    if (pathEntry && pathEntry.type !== 'file') {
      return fail('FS_NOT_REGULAR_FILE', 'Only regular files can be saved.');
    }

    const target = await fs.resolve(relativePath, signal
      ? { cwd: policy.workspaceRoot, signal }
      : { cwd: policy.workspaceRoot });
    signal?.throwIfAborted();
    if (!fs.contains(root, target)) {
      return fail('FS_SANDBOX_DENIED', 'The target resolves outside the Session workspace.');
    }

    const current = await fs.stat(target, signal);
    signal?.throwIfAborted();
    if (current && current.type !== 'file') {
      return fail('FS_NOT_REGULAR_FILE', 'Only regular files can be saved.');
    }

    let expected: FsWriteIntent;
    let operation: 'create' | 'update';
    if (current === undefined) {
      if (request.expectedVersion !== null) {
        return fail('FS_STALE_VERSION', 'The file no longer exists; reload before saving.');
      }
      expected = { kind: 'createIfAbsent' };
      operation = 'create';
    } else {
      if (!request.expectedVersion || request.expectedVersion !== current.version) {
        return fail('FS_STALE_VERSION', 'The file changed since it was loaded; reload or compare before saving.');
      }
      expected = { kind: 'replaceIfVersion', version: request.expectedVersion as FsVersion };
      operation = 'update';
    }

    // Resolve again immediately before publication so a policy change during path
    // inspection cannot reuse the earlier writable decision. The sandbox backend
    // remains the final enforcement point for the exact write operation.
    let currentPolicy: ReturnType<Context['sandboxPolicy']['resolve']>;
    try {
      currentPolicy = sandboxPolicy.resolve({ session });
    } catch {
      return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy changed or became unavailable before saving.');
    }
    if (!currentPolicy || !['read-only', 'workspace-write', 'danger-full-access'].includes(currentPolicy.mode)) {
      return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be verified immediately before saving.');
    }
    if (currentPolicy.mode === 'read-only') {
      return fail('FS_SANDBOX_DENIED', 'The Session became read-only before the save could be published.');
    }
    if (!currentPolicy.workspaceRoot || !sameWorkspaceRoot(currentPolicy.workspaceRoot, policy.workspaceRoot)) {
      return fail('FS_STALE_VERSION', 'The Session workspace policy changed during the save; reopen the file.');
    }
    policy = currentPolicy;
    signal?.throwIfAborted();
    const result = await fs.writeText(target, request.content, expected, signal, policy);
    if (!result || typeof result.version !== 'string' || result.version.length === 0) {
      return fail('FS_WRITE_FAILED', 'The filesystem did not return a new version token.');
    }
    return { operation, version: result.version };
  } catch (error) {
    if (error instanceof GuardedSaveError) throw error;
    const code = errorCode(error);
    if (code === 'FS_STALE_VERSION' || code === 'FS_NOT_OBSERVED' || code === 'FS_ALREADY_EXISTS' || (code === 'FS_NOT_FOUND' && request.expectedVersion !== null)) {
      throw new GuardedSaveError('FS_STALE_VERSION', 'The file changed before the save could be published.', { cause: error });
    }
    if (code === 'FS_SANDBOX_DENIED' || code === 'FS_PERMISSION_DENIED') {
      throw new GuardedSaveError('FS_SANDBOX_DENIED', 'The DSH sandbox refused this write.', { cause: error });
    }
    if (code === 'FS_NOT_REGULAR_FILE') throw new GuardedSaveError('FS_NOT_REGULAR_FILE', 'The target is no longer a regular file.', { cause: error });
    if (code === 'FS_NOT_DIRECTORY') throw new GuardedSaveError('FS_NOT_DIRECTORY', 'A parent path is no longer a directory.', { cause: error });
    if (code === 'FS_INVALID_PATH') throw new GuardedSaveError('FS_INVALID_PATH', 'The filesystem rejected the workspace path.', { cause: error });
    if (code === 'FS_ABORTED' || signal?.aborted) throw error;
    throw new GuardedSaveError('FS_WRITE_FAILED', 'The guarded file write failed.', { cause: error });
  }
}

function resolveMutationPolicy(ctx: Context, session: Session, expectedRoot: string) {
  const fs = ctx.fs;
  const sandboxPolicy = ctx.sandboxPolicy;
  const mode = fs.sandboxMode;
  if (!mode || !['read-only', 'workspace-write', 'danger-full-access'].includes(mode)) {
    return fail('FS_SANDBOX_UNAVAILABLE', 'The DSH sandbox-enforcing filesystem is unavailable.');
  }
  const policy = sandboxPolicy.resolve({ session });
  if (!policy || !['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode) || policy.mode === 'read-only') {
    return fail('FS_SANDBOX_DENIED', 'The current DSH Session policy does not permit file mutations.');
  }
  if (!policy.workspaceRoot || !isAbsolute(policy.workspaceRoot) || !sameWorkspaceRoot(expectedRoot, policy.workspaceRoot)) {
    return fail('FS_STALE_VERSION', 'The Session workspace changed; reopen the file before mutating it.');
  }
  return { fs, sandboxPolicy, policy };
}

function resolveFreshMutationPolicy(
  sandboxPolicy: Context['sandboxPolicy'],
  session: Session,
  initialPolicy: ReturnType<Context['sandboxPolicy']['resolve']>,
) {
  let current: ReturnType<Context['sandboxPolicy']['resolve']>;
  try {
    current = sandboxPolicy.resolve({ session });
  } catch {
    return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy changed or became unavailable before mutation.');
  }
  if (!current || !['read-only', 'workspace-write', 'danger-full-access'].includes(current.mode)) {
    return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy is no longer verifiable before mutation.');
  }
  if (current.mode === 'read-only') {
    return fail('FS_SANDBOX_DENIED', 'The Session became read-only before mutation.');
  }
  if (!current.workspaceRoot || !isAbsolute(current.workspaceRoot) || !sameWorkspaceRoot(current.workspaceRoot, initialPolicy.workspaceRoot)) {
    return fail('FS_STALE_VERSION', 'The Session workspace changed before mutation.');
  }
  return current;
}

async function inspectMutationTarget(
  fs: Context['fs'],
  workspaceRoot: string,
  relativePath: string,
  signal: AbortSignal | undefined,
  leaf: 'file' | 'absent',
) {
  const parts = relativePath.split('/');
  for (let index = 1; index < parts.length; index++) {
    const entry = await fs.lstat(parts.slice(0, index).join('/'), { cwd: workspaceRoot }, signal);
    signal?.throwIfAborted();
    if (entry?.type === 'symlink') return fail('FS_SANDBOX_DENIED', 'Mutation through an intermediate symbolic link is not permitted.');
    if (entry && entry.type !== 'directory') return fail('FS_NOT_DIRECTORY', 'Every parent path segment must be a directory.');
    if (!entry) return fail('FS_NOT_DIRECTORY', 'The parent directory does not exist.');
  }
  const entry = await fs.lstat(relativePath, { cwd: workspaceRoot }, signal);
  signal?.throwIfAborted();
  if (entry?.type === 'symlink') return fail('FS_SANDBOX_DENIED', 'Mutation through a symbolic link is not permitted.');
  if (leaf === 'file' && entry?.type !== 'file') return fail('FS_STALE_VERSION', 'The source file no longer exists; refresh before continuing.');
  if (leaf === 'absent' && entry !== undefined) return fail('FS_STALE_VERSION', 'The destination already exists; choose another path.');
  return entry;
}

async function resolveContainedMutationTarget(
  fs: Context['fs'],
  root: Awaited<ReturnType<Context['fs']['resolve']>>,
  workspaceRoot: string,
  relativePath: string,
  signal?: AbortSignal,
) {
  const target = await fs.resolve(relativePath, signal ? { cwd: workspaceRoot, signal } : { cwd: workspaceRoot });
  signal?.throwIfAborted();
  if (!fs.contains(root, target)) return fail('FS_SANDBOX_DENIED', 'The target resolves outside the Session workspace.');
  return target;
}

/** Rename one regular file inside the current Session workspace with source/destination guards. */
export async function renameWorkspaceFile(
  ctx: Context,
  session: Session,
  request: GuardedRenameRequest,
  signal?: AbortSignal,
): Promise<GuardedRenameResult> {
  signal?.throwIfAborted();
  const sourcePath = validateRelativePath(request.path);
  const destinationPath = validateRelativePath(request.destinationPath);
  if (sourcePath === destinationPath || !request.expectedVersion) return fail('FS_INVALID_PATH', 'A distinct destination and source version are required.');
  let initial: ReturnType<typeof resolveMutationPolicy>;
  try { initial = resolveMutationPolicy(ctx, session, request.workspaceRoot); }
  catch (error) { if (error instanceof GuardedSaveError) throw error; return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be resolved.'); }

  try {
    const root = await initial.fs.resolve(initial.policy.workspaceRoot, signal ? { signal } : {});
    await inspectMutationTarget(initial.fs, initial.policy.workspaceRoot, sourcePath, signal, 'file');
    await inspectMutationTarget(initial.fs, initial.policy.workspaceRoot, destinationPath, signal, 'absent');
    const source = await resolveContainedMutationTarget(initial.fs, root, initial.policy.workspaceRoot, sourcePath, signal);
    const destination = await resolveContainedMutationTarget(initial.fs, root, initial.policy.workspaceRoot, destinationPath, signal);
    if (source.targetKey === destination.targetKey) return fail('FS_INVALID_PATH', 'Source and destination resolve to the same filesystem target.');
    const sourceInfo = await initial.fs.stat(source, signal);
    signal?.throwIfAborted();
    if (!sourceInfo || sourceInfo.type !== 'file' || sourceInfo.version !== request.expectedVersion) {
      return fail('FS_STALE_VERSION', 'The source file changed; reopen it before renaming.');
    }

    const current = resolveFreshMutationPolicy(initial.sandboxPolicy, session, initial.policy);
    signal?.throwIfAborted();
    const outcome = await initial.fs.moveFile(
      source,
      destination,
      { expectedSource: { version: request.expectedVersion as FsVersion }, expectedDestination: { kind: 'createIfAbsent' } },
      signal,
      current,
    );
    return {
      version: outcome.destination.version,
      sourceDeleted: outcome.sourceDeleted,
      ...(!outcome.sourceDeleted ? { partialReason: outcome.sourceFailure.message } : {}),
    };
  } catch (error) {
    if (error instanceof GuardedSaveError) throw error;
    const code = errorCode(error);
    if (code === 'FS_STALE_VERSION' || code === 'FS_NOT_OBSERVED' || code === 'FS_ALREADY_EXISTS' || code === 'FS_NOT_FOUND') {
      throw new GuardedSaveError('FS_STALE_VERSION', 'The source or destination changed before rename.', { cause: error });
    }
    if (code === 'FS_SANDBOX_DENIED' || code === 'FS_PERMISSION_DENIED') {
      throw new GuardedSaveError('FS_SANDBOX_DENIED', 'The DSH sandbox refused this rename.', { cause: error });
    }
    if (code === 'FS_NOT_REGULAR_FILE') throw new GuardedSaveError('FS_NOT_REGULAR_FILE', 'Only regular files can be renamed.', { cause: error });
    if (code === 'FS_NOT_DIRECTORY') throw new GuardedSaveError('FS_NOT_DIRECTORY', 'A parent path is no longer a directory.', { cause: error });
    if (code === 'FS_ABORTED' || signal?.aborted) throw error;
    throw new GuardedSaveError('FS_WRITE_FAILED', 'The guarded rename failed.', { cause: error });
  }
}

/** Delete one regular file only when the caller presents its last observed version. */
export async function deleteWorkspaceFile(
  ctx: Context,
  session: Session,
  request: GuardedDeleteRequest,
  signal?: AbortSignal,
): Promise<GuardedDeleteResult> {
  signal?.throwIfAborted();
  const relativePath = validateRelativePath(request.path);
  if (!request.expectedVersion) return fail('FS_INVALID_PATH', 'An observed file version is required before deletion.');
  let initial: ReturnType<typeof resolveMutationPolicy>;
  try { initial = resolveMutationPolicy(ctx, session, request.workspaceRoot); }
  catch (error) { if (error instanceof GuardedSaveError) throw error; return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be resolved.'); }

  try {
    const root = await initial.fs.resolve(initial.policy.workspaceRoot, signal ? { signal } : {});
    await inspectMutationTarget(initial.fs, initial.policy.workspaceRoot, relativePath, signal, 'file');
    const target = await resolveContainedMutationTarget(initial.fs, root, initial.policy.workspaceRoot, relativePath, signal);
    const currentInfo = await initial.fs.stat(target, signal);
    if (!currentInfo || currentInfo.type !== 'file' || currentInfo.version !== request.expectedVersion) {
      return fail('FS_STALE_VERSION', 'The file changed; refresh before deleting it.');
    }
    const current = resolveFreshMutationPolicy(initial.sandboxPolicy, session, initial.policy);
    signal?.throwIfAborted();
    await initial.fs.deleteFile(target, { version: request.expectedVersion as FsVersion }, signal, current);
    return { deleted: true };
  } catch (error) {
    if (error instanceof GuardedSaveError) throw error;
    const code = errorCode(error);
    if (code === 'FS_STALE_VERSION' || code === 'FS_NOT_OBSERVED' || code === 'FS_NOT_FOUND') {
      throw new GuardedSaveError('FS_STALE_VERSION', 'The file changed before deletion.', { cause: error });
    }
    if (code === 'FS_SANDBOX_DENIED' || code === 'FS_PERMISSION_DENIED') {
      throw new GuardedSaveError('FS_SANDBOX_DENIED', 'The DSH sandbox refused this deletion.', { cause: error });
    }
    if (code === 'FS_NOT_REGULAR_FILE') throw new GuardedSaveError('FS_NOT_REGULAR_FILE', 'Only regular files can be deleted.', { cause: error });
    if (code === 'FS_ABORTED' || signal?.aborted) throw error;
    throw new GuardedSaveError('FS_WRITE_FAILED', 'The guarded deletion failed.', { cause: error });
  }
}
