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
  if (!result.ok) throw new Error(result.error.message || result.error.code || 'Remote request failed');
  return result.value;
}

export function appendPage(previous: string, page: WorkspacePage): string {
  if (!previous) return page.text;
  if (!page.text) return previous;
  return previous + '\\n' + page.text;
}
