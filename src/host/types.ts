export type GuardedSaveCode =
  | 'FS_SANDBOX_UNAVAILABLE'
  | 'FS_SANDBOX_DENIED'
  | 'FS_INVALID_PATH'
  | 'FS_NOT_REGULAR_FILE'
  | 'FS_STALE_VERSION'
  | 'FS_WRITE_FAILED';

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

export interface GuardedSaveCapability {
  enabled: boolean;
  code?: GuardedSaveCode;
  reason?: string;
  mode?: 'read-only' | 'workspace-write' | 'danger-full-access';
}
