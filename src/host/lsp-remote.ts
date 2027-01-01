import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import type { WorkspaceLspQueryRequest, WorkspaceLspQueryResult } from './types.js';

interface LspQueryServiceLike {
  query(request: WorkspaceLspQueryRequest, signal?: AbortSignal): Promise<WorkspaceLspQueryResult>;
}

/** Session-bound, read-only proxy to DSH's optional LSP capability. */
export class WorkspaceLspService extends TypertRemoteService {
  static inject = ['typert', 'fs', 'lsp', 'sandboxPolicy'];

  constructor(ctx: Context) {
    super(ctx, 'workspaceLsp');
  }

  @Remote('query')
  async query(session: Session, request: WorkspaceLspQueryRequest, signal?: AbortSignal): Promise<WorkspaceLspQueryResult> {
    signal?.throwIfAborted();
    const ctx = this.ctx as Context & { lsp?: LspQueryServiceLike };
    if (!request || typeof request !== 'object'
      || typeof request.filePath !== 'string' || !request.filePath
      || !Number.isSafeInteger(request.position?.line) || request.position.line < 0
      || !Number.isSafeInteger(request.position?.character) || request.position.character < 0
      || !['goToDefinition', 'findReferences', 'goToImplementation', 'hover'].includes(request.operation)) {
      throw new Error('The LSP query is malformed.');
    }
    const policy = ctx.sandboxPolicy.resolve({ session });
    const rootPath = policy?.workspaceRoot;
    if (typeof rootPath !== 'string' || !rootPath || request.workspaceRoot !== rootPath) {
      throw new Error('The LSP request does not match the active Session sandbox workspace.');
    }
    if (!ctx.lsp || typeof ctx.lsp.query !== 'function') {
      throw new Error('The DSH LSP capability is unavailable.');
    }
    const fs = ctx.fs;
    const root = await fs.resolve(rootPath, signal ? { signal } : {});
    signal?.throwIfAborted();
    const target = await fs.resolve(request.filePath, signal ? { cwd: rootPath, signal } : { cwd: rootPath });
    signal?.throwIfAborted();
    if (!fs.contains(root, target)) throw new Error('The LSP source file is outside the active Session workspace.');
    const filePath = fs.processPath(target);
    return ctx.lsp.query({ ...request, filePath }, signal);
  }
}
