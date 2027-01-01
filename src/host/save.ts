import { isAbsolute } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-fs';
import type {} from '@deepseek-ai/dsh-sandbox-policy';
import type { GuardedSaveCapability, GuardedSaveCode, GuardedSaveRequest, GuardedSaveResult } from './types.js';
export type { GuardedSaveCode, GuardedSaveRequest, GuardedSaveResult } from './types.js';

export class GuardedSaveError extends Error {
  constructor(readonly code: GuardedSaveCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GuardedSaveError';
  }
}

type FsWriteIntent = NonNullable<Parameters<Context['fs']['writeText']>[2]>;
type FsVersion = Extract<FsWriteIntent, { kind: 'replaceIfVersion' }>['version'];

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
  if (typeof request.content !== 'string' || typeof request.expectedVersion !== 'string' && request.expectedVersion !== null) {
    return fail('FS_INVALID_PATH', 'The save request is malformed.');
  }

  try {
    signal?.throwIfAborted();
    const root = await fs.resolve(policy.workspaceRoot, signal ? { signal } : {});
    const pathEntry = await fs.lstat(relativePath, { cwd: policy.workspaceRoot }, signal);
    if (pathEntry?.type === 'symlink') {
      return fail('FS_SANDBOX_DENIED', 'Saving through a symbolic link is not permitted.');
    }
    if (pathEntry && pathEntry.type !== 'file') {
      return fail('FS_NOT_REGULAR_FILE', 'Only regular files can be saved.');
    }

    const target = await fs.resolve(relativePath, signal
      ? { cwd: policy.workspaceRoot, signal }
      : { cwd: policy.workspaceRoot });
    if (!fs.contains(root, target)) {
      return fail('FS_SANDBOX_DENIED', 'The target resolves outside the Session workspace.');
    }

    const current = await fs.stat(target, signal);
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
    if (code === 'FS_ABORTED' || signal?.aborted) throw error;
    throw new GuardedSaveError('FS_WRITE_FAILED', 'The guarded file write failed.', { cause: error });
  }
}
