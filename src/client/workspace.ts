/** Pure helpers shared by the workspace explorer and its tests. */
export interface WorkspaceEntry {
  name: string;
  type: 'file' | 'directory' | 'other';
  size?: number;
}
export interface WorkspaceListing {
  entries: readonly WorkspaceEntry[];
  truncated: boolean;
}
export interface WorkspacePage {
  /** Opaque DSH filesystem version captured by the page read. */
  version?: string;
  offset: number;
  text: string;
  lines: number;
  eof: boolean;
}
export interface RemoteFailureLike { message?: string; code?: string }
export type RemoteResultLike<T> = { ok: true; value: T } | { ok: false; error: RemoteFailureLike };

export function childPath(parent: string, name: string): string {
  if (!name || name === '.' || name === '..' || /[\\/\0]/u.test(name)) {
    throw new Error('Invalid workspace entry name');
  }
  const windows = /^[A-Za-z]:[\\/]/u.test(parent) || parent.startsWith('\\\\');
  const separator = windows ? '\\' : '/';
  return parent.replace(/[\\/]+$/u, '') + separator + name;
}

export function sortWorkspaceEntries<T extends WorkspaceEntry>(entries: readonly T[]): T[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...entries].sort((a, b) => {
    const rank = (entry: WorkspaceEntry) => entry.type === 'directory' ? 0 : entry.type === 'file' ? 1 : 2;
    return rank(a) - rank(b) || collator.compare(a.name, b.name);
  });
}

export function unwrapRemote<T>(result: RemoteResultLike<T>): T {
  if (!result.ok) {
    const error = new Error(result.error.message || result.error.code || 'Remote request failed') as Error & { code?: string };
    if (result.error.code) error.code = result.error.code;
    throw error;
  }
  return result.value;
}

/** Convert a Host-provided absolute file path to a workspace-relative wire path. */
export function workspaceRelativePath(root: string, absolutePath: string): string {
  const windows = /^[A-Za-z]:[\\/]/u.test(root) || root.startsWith('\\\\');
  const separator = windows ? '\\' : '/';
  const base = root.replace(/[\\\\/]+$/u, '');
  const candidate = absolutePath.replace(/[\\\\/]+$/u, '');
  const prefix = base + separator;
  const matches = windows
    ? candidate.toLowerCase().startsWith(prefix.toLowerCase())
    : candidate.startsWith(prefix);
  if (!matches) throw new Error('The selected file is outside the Session workspace.');
  const relative = candidate.slice(prefix.length).replace(/\\/gu, '/');
  if (!relative || relative.split('/').some(part => !part || part === '.' || part === '..')) {
    throw new Error('The selected file path is invalid.');
  }
  return relative;
}

/** Compare absolute workspace roots using platform-appropriate case rules. */
export function sameWorkspaceRoot(left: string, right: string): boolean {
  const isWindows = (value: string) => /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith('\\\\');
  const leftWindows = isWindows(left);
  const rightWindows = isWindows(right);
  if (leftWindows !== rightWindows || !left || !right) return false;
  const normalize = (value: string) => value.replace(/\\/gu, '/').replace(/[\\/]+$/u, '');
  const a = normalize(left);
  const b = normalize(right);
  return leftWindows ? a.toLowerCase() === b.toLowerCase() : a === b;
}

export function appendPage(previous: string, page: WorkspacePage): string {
  if (!previous) return page.text;
  if (!page.text) return previous;
  return previous + '\n' + page.text;
}
