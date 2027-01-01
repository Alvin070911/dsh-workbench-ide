import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { probeWorkspaceSave, saveWorkspaceFile } from './save.js';
import type { GuardedSaveCapability, GuardedSaveRequest, GuardedSaveResult } from 'dsh-workbench-ide/types';

/**
 * Session-scoped guarded file mutation exposed only through the generated Typert Remote.
 * The Session parameter is a DSH lookup: the wire carries a SessionId, while the Host
 * receives the authoritative Session object resolved by DSH's Session Controller.
 */
export class WorkspaceSaveService extends TypertRemoteService {
  static inject = ['typert', 'fs', 'sandboxPolicy'];

  constructor(ctx: Context) {
    super(ctx, 'workspaceSave');
  }

  @Remote('probe')
  async probe(session: Session, signal?: AbortSignal): Promise<GuardedSaveCapability> {
    signal?.throwIfAborted();
    return probeWorkspaceSave(this.ctx, session);
  }

  @Remote('save')
  async save(
    session: Session,
    request: GuardedSaveRequest,
    signal?: AbortSignal,
  ): Promise<GuardedSaveResult> {
    return saveWorkspaceFile(this.ctx, session, request, signal);
  }
}
