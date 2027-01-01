export type WorkbenchTheme = 'system' | 'light' | 'dark';
export type WorkbenchLocale = 'en' | 'zh-CN';
export type WorkbenchModePreference = 'agent' | 'ide';

export interface WorkspacePreferences {
  openTabs: string[];
  activeFile: string | null;
  expandedDirectories: string[];
  fontSize: number;
  lineWrap: boolean;
  theme: WorkbenchTheme;
  locale: WorkbenchLocale;
  mode: WorkbenchModePreference;
  explorerWidth: number;
  chatWidth: number;
  bottomHeight: number;
}

interface StoredPreferences {
  schema: 1;
  value: WorkspacePreferences;
}

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function defaultWorkspacePreferences(): WorkspacePreferences {
  return {
    openTabs: [],
    activeFile: null,
    expandedDirectories: [],
    fontSize: 13,
    lineWrap: false,
    theme: 'system',
    locale: 'en',
    mode: 'ide',
    explorerWidth: 260,
    chatWidth: 220,
    bottomHeight: 120,
  };
}

function boundedPaths(value: unknown, maximum: number): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string' || !item || item.length > 2048 || item.includes('\0')) continue;
    unique.add(item);
    if (unique.size >= maximum) break;
  }
  return [...unique];
}

function boundedNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, Math.round(value)))
    : fallback;
}

export function normalizeWorkspacePreferences(value: unknown): WorkspacePreferences {
  const defaults = defaultWorkspacePreferences();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const input = value as Partial<WorkspacePreferences>;
  const openTabs = boundedPaths(input.openTabs, 40);
  const expandedDirectories = boundedPaths(input.expandedDirectories, 500);
  const activeFile = typeof input.activeFile === 'string' && input.activeFile.length <= 2048
    && openTabs.includes(input.activeFile) ? input.activeFile : openTabs[0] ?? null;
  return {
    openTabs,
    activeFile,
    expandedDirectories,
    fontSize: boundedNumber(input.fontSize, defaults.fontSize, 10, 24),
    lineWrap: typeof input.lineWrap === 'boolean' ? input.lineWrap : defaults.lineWrap,
    theme: input.theme === 'light' || input.theme === 'dark' ? input.theme : 'system',
    locale: input.locale === 'zh-CN' ? 'zh-CN' : 'en',
    mode: input.mode === 'agent' ? 'agent' : 'ide',
    explorerWidth: boundedNumber(input.explorerWidth, defaults.explorerWidth, 180, 520),
    chatWidth: boundedNumber(input.chatWidth, defaults.chatWidth, 180, 520),
    bottomHeight: boundedNumber(input.bottomHeight, defaults.bottomHeight, 80, 480),
  };
}

/**
 * Workspace UI preferences are browser-local and scoped to both Session and
 * workspace root. They never contain file contents, credentials, or drafts.
 */
export class WorkspacePreferenceStore {
  constructor(private readonly storage?: PreferenceStorage) {}

  private key(sessionId: string, workspaceRoot: string): string {
    return 'dsh-workbench-ide:workspace:v1:' + encodeURIComponent(sessionId) + ':' + encodeURIComponent(workspaceRoot);
  }

  load(sessionId: string, workspaceRoot: string): WorkspacePreferences {
    if (!sessionId || !workspaceRoot || !this.storage) return defaultWorkspacePreferences();
    try {
      const raw = this.storage.getItem(this.key(sessionId, workspaceRoot));
      if (!raw) return defaultWorkspacePreferences();
      const parsed = JSON.parse(raw) as Partial<StoredPreferences>;
      if (parsed.schema !== 1) return defaultWorkspacePreferences();
      return normalizeWorkspacePreferences(parsed.value);
    } catch {
      return defaultWorkspacePreferences();
    }
  }

  save(sessionId: string, workspaceRoot: string, value: unknown): boolean {
    if (!sessionId || !workspaceRoot || !this.storage) return false;
    try {
      const normalized = normalizeWorkspacePreferences(value);
      const payload: StoredPreferences = { schema: 1, value: normalized };
      this.storage.setItem(this.key(sessionId, workspaceRoot), JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  clear(sessionId: string, workspaceRoot: string): boolean {
    if (!sessionId || !workspaceRoot || !this.storage) return false;
    try {
      this.storage.removeItem(this.key(sessionId, workspaceRoot));
      return true;
    } catch {
      return false;
    }
  }
}
