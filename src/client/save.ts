export interface SaveDocument {
  sessionId: string;
  workspaceRoot: string;
  path: string;
  content: string;
  version: string | null;
}

export interface SaveRequest {
  sessionId: string;
  workspaceRoot: string;
  path: string;
  content: string;
  expectedVersion: string | null;
}

export interface SaveResponse {
  operation: 'create' | 'update';
  version: string;
}

export interface SaveTransport {
  save(request: SaveRequest, signal: AbortSignal): Promise<SaveResponse>;
}

export type SaveState =
  | { status: 'empty' }
  | { status: 'clean'; document: SaveDocument }
  | { status: 'dirty'; document: SaveDocument; message?: string }
  | { status: 'saving'; document: SaveDocument }
  | { status: 'conflict'; document: SaveDocument; message: string }
  | { status: 'error'; document: SaveDocument; message: string };

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = error as { code?: unknown; error?: { code?: unknown } };
  if (typeof value.code === 'string') return value.code;
  return typeof value.error?.code === 'string' ? value.error.code : undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Client-side save transaction state. It never writes files itself: the injected
 * transport must be a guarded Host Remote that enforces DSH sandbox policy.
 */
export class SaveCoordinator {
  private stateValue: SaveState = { status: 'empty' };
  private baseline = '';
  private generation = 0;
  private controller?: AbortController;

  constructor(
    private readonly transport: SaveTransport,
    private readonly changed: (state: SaveState) => void = () => undefined,
  ) {}

  get state(): SaveState {
    return this.stateValue;
  }

  clear(): void {
    this.cancel();
    this.generation++;
    this.baseline = '';
    this.setState({ status: 'empty' });
  }

  load(document: SaveDocument): void {
    this.cancel();
    this.generation++;
    this.baseline = document.content;
    this.setState({ status: 'clean', document: { ...document } });
  }

  edit(content: string): void {
    const document = this.document();
    if (!document || this.stateValue.status === 'saving') {
      if (document && this.stateValue.status === 'saving') {
        this.setState({ status: 'saving', document: { ...document, content } });
      }
      return;
    }
    const next = { ...document, content };
    this.setState(content === this.baseline
      ? { status: 'clean', document: next }
      : { status: 'dirty', document: next });
  }

  async save(): Promise<boolean> {
    const current = this.document();
    if (!current || this.stateValue.status === 'saving' || this.stateValue.status === 'clean') return false;
    const token = this.generation;
    const submittedContent = current.content;
    const controller = new AbortController();
    this.controller = controller;
    this.setState({ status: 'saving', document: current });

    try {
      const result = await this.transport.save({
        sessionId: current.sessionId,
        workspaceRoot: current.workspaceRoot,
        path: current.path,
        content: submittedContent,
        expectedVersion: current.version,
      }, controller.signal);
      if (controller.signal.aborted || token !== this.generation) return false;
      this.baseline = submittedContent;
      const latest = this.document() ?? current;
      const updated = { ...latest, version: result.version };
      this.setState(latest.content === submittedContent
        ? { status: 'clean', document: updated }
        : { status: 'dirty', document: updated });
      return true;
    } catch (error) {
      if (controller.signal.aborted || token !== this.generation) return false;
      const latest = this.document() ?? current;
      const code = errorCode(error);
      if (code === 'FS_STALE_VERSION' || code === 'FS_NOT_OBSERVED') {
        this.setState({ status: 'conflict', document: latest, message: errorMessage(error) });
      } else {
        this.setState({ status: 'error', document: latest, message: errorMessage(error) });
      }
      return false;
    } finally {
      if (this.controller === controller) this.controller = undefined;
    }
  }

  cancel(): void {
    this.controller?.abort();
    this.controller = undefined;
    if (this.stateValue.status === 'saving') {
      const document = this.stateValue.document;
      this.setState({ status: 'dirty', document });
    }
  }

  dispose(): void {
    this.cancel();
    this.generation++;
  }

  private document(): SaveDocument | undefined {
    const state = this.stateValue;
    return state.status === 'empty' ? undefined : state.document;
  }

  private setState(state: SaveState): void {
    this.stateValue = state;
    this.changed(state);
  }
}
