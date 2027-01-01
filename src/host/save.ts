import { isAbsolute } from 'node:path';

export type GuardedSaveCode =
  | 'FS_SANDBOX_UNAVAILABLE'
  | 'FS_SANDBOX_DENIED'
  | 'FS_INVALID_PATH'
  | 'FS_NOT_REGULAR_FILE'
  | 'FS_STALE_VERSION'
  | 'FS_WRITE_FAILED';

export class GuardedSaveError extends Error {
  constructor(readonly code: GuardedSaveCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GuardedSaveError';
  }
}

export interface GuardedSaveRequest {
  /** Workspace-relative POSIX path; absolute paths and traversal are never accepted. */
  path: string;
  content: string;
  /** Opaque version from the last authoritative read; null means create-only. */
  expectedVersion: string | null;
}

export interface GuardedSaveResult {
  operation: 'create' | 'update';
  version: string;
}

interface FsTarget {
  displayPath: string;
  targetKey: unknown;
}

interface FsInfo {
  version: string;
  type: 'file' | 'directory' | 'other';
}

interface FsPathInfo {
  type: 'file' | 'directory' | 'symlink' | 'other';
}

interface SandboxPolicy {
  mode: 'read-only' | 'workspace-write' | 'danger-full-access';
  workspaceRoot: string;
  [key: string]: unknown;
}

interface GuardedFileSystem {
  /** Undefined is the documented capability fact for a non-sandboxing backend. */
  readonly sandboxMode?: string;
  resolve(path: string, options?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget>;
  contains(parent: FsTarget, child: FsTarget): boolean;
  lstat(path: string, options?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined>;
  stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined>;
  writeText(
    target: FsTarget,
    content: string,
    expected: { kind: 'createIfAbsent' } | { kind: 'replaceIfVersion'; version: string },
    signal?: AbortSignal,
    sandboxPolicy?: SandboxPolicy,
  ): Promise<{ version: string }>;
}

export interface GuardedSaveContext {
  fs?: GuardedFileSystem;
  sandboxPolicy?: { resolve(options: { session: object }): SandboxPolicy };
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

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Save through DSH's sandbox-enforcing filesystem only. The Session object must
 * come from Typert's Host lookup resolver, never from a client-supplied root.
 */
export async function saveWorkspaceFile(
  ctx: GuardedSaveContext,
  session: object,
  request: GuardedSaveRequest,
  signal?: AbortSignal,
): Promise<GuardedSaveResult> {
  signal?.throwIfAborted();
  const fs = ctx.fs;
  const sandboxPolicy = ctx.sandboxPolicy;
  if (!fs || !['read-only', 'workspace-write', 'danger-full-access'].includes(fs.sandboxMode ?? '') || !sandboxPolicy) {
    return fail('FS_SANDBOX_UNAVAILABLE', 'The DSH sandbox-enforcing filesystem is unavailable.');
  }

  if (!session || typeof (session as { id?: unknown }).id !== 'string' || !(session as { id: string }).id) {
    return fail('FS_SANDBOX_DENIED', 'A Host-resolved Session identity is required.');
  }
  if (!request || typeof request !== 'object') {
    return fail('FS_INVALID_PATH', 'The save request is malformed.');
  }

  const policy = sandboxPolicy.resolve({ session });
  if (!policy || !['read-only', 'workspace-write', 'danger-full-access'].includes(policy.mode)) {
    return fail('FS_SANDBOX_DENIED', 'The DSH sandbox policy could not be verified.');
  }
  if (policy.mode === 'read-only') {
    return fail('FS_SANDBOX_DENIED', 'The current DSH Session policy is read-only.');
  }
  if (!policy.workspaceRoot || !isAbsolute(policy.workspaceRoot) || policy.workspaceRoot.includes('\0')) {
    return fail('FS_SANDBOX_DENIED', 'The Session workspace root is invalid.');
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

    const target = await fs.resolve(relativePath, signal ? { cwd: policy.workspaceRoot, signal } : { cwd: policy.workspaceRoot });
    if (!fs.contains(root, target)) {
      return fail('FS_SANDBOX_DENIED', 'The target resolves outside the Session workspace.');
    }

    const current = await fs.stat(target, signal);
    if (current && current.type !== 'file') {
      return fail('FS_NOT_REGULAR_FILE', 'Only regular files can be saved.');
    }

    let expected: { kind: 'createIfAbsent' } | { kind: 'replaceIfVersion'; version: string };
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
      expected = { kind: 'replaceIfVersion', version: request.expectedVersion };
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
    if (code === 'FS_STALE_VERSION' || code === 'FS_NOT_OBSERVED') {
      throw new GuardedSaveError('FS_STALE_VERSION', 'The file changed before the save could be published.', { cause: error });
    }
    if (code === 'FS_SANDBOX_DENIED') {
      throw new GuardedSaveError('FS_SANDBOX_DENIED', 'The DSH sandbox refused this write.', { cause: error });
    }
    if (signal?.aborted) throw error;
    throw new GuardedSaveError('FS_WRITE_FAILED', 'The guarded file write failed.', { cause: error });
  }
}
