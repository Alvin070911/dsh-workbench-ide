export type GuardedSaveCode =
  | 'FS_SANDBOX_UNAVAILABLE'
  | 'FS_SANDBOX_DENIED'
  | 'FS_INVALID_PATH'
  | 'FS_NOT_REGULAR_FILE'
  | 'FS_STALE_VERSION'
  | 'FS_WRITE_FAILED'
  | 'FS_NOT_DIRECTORY'
  | 'FS_FILE_TOO_LARGE'
  | 'FS_INVALID_TEXT';

export interface GuardedSaveRequest {
  /** Expected absolute Session workspace root from the authoritative file read; Host only compares it. */
  workspaceRoot: string;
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
  /** Host-resolved workspace root; Client must match its read snapshot before editing. */
  workspaceRoot?: string;
}
