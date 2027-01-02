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

export interface GuardedRenameRequest {
  /** Expected absolute Session workspace root; Host only compares it with policy. */
  workspaceRoot: string;
  /** Source and destination are both workspace-relative POSIX paths. */
  path: string;
  destinationPath: string;
  /** Version returned by the authoritative read of the source file. */
  expectedVersion: string;
}
export interface GuardedRenameResult {
  version: string;
  sourceDeleted: boolean;
  /** Set when the destination was published but source cleanup failed. */
  partialReason?: string;
}
export interface GuardedDeleteRequest {
  workspaceRoot: string;
  path: string;
  /** Version returned by the authoritative read of the file. */
  expectedVersion: string;
}
export interface GuardedDeleteResult { deleted: true }


export type LspOperation = 'goToDefinition' | 'findReferences' | 'goToImplementation' | 'hover';
export interface LspPosition { line: number; character: number }
export interface WorkspaceLspQueryRequest {
  workspaceRoot: string;
  filePath: string;
  operation: LspOperation;
  position: LspPosition;
}
export type WorkspaceLspQueryResult =
  | { kind: 'locations'; locations: readonly { uri: string; range: { start: LspPosition; end: LspPosition } }[]; resolvedWorkspaceUri: string }
  | { kind: 'hover'; hover: { contents: string; range?: { start: LspPosition; end: LspPosition } } | null };


export interface WorkspaceGitSnapshot {
  available: boolean;
  isRepository: boolean;
  branch: string;
  status: string;
  diff: string;
  stagedDiff: string;
  truncated: boolean;
}


export interface WorkspaceGitProposal {
  token:string;
  expiresAt:number;
  action:'stage-tracked'|'commit-staged';
  branch:string;
  changedCount:number;
  status:string;
  diff:string;
  stagedDiff:string;
}
export interface WorkspaceGitStageResult {
  operation:'stage-all';
  stagedCount:number;
  snapshot:WorkspaceGitSnapshot;
}
export interface WorkspaceGitCommitRequest {
  message:string;
  authorName:string;
  authorEmail:string;
}
export interface WorkspaceGitCommitResult {
  commit:string;
  branch:string;
  snapshot:WorkspaceGitSnapshot;
}
