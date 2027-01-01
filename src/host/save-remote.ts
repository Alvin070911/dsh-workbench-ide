import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { saveWorkspaceFile, type GuardedSaveContext, type GuardedSaveRequest, type GuardedSaveResult } from './save.js';

/**
 * Session-scoped guarded file mutation exposed only through the generated Typert Remote.
 * The Session parameter is a DSH lookup: the wire carries a SessionId, while the Host
 * receives the authoritative Session object resolved by DSH's Session Controller.
 */
export class WorkspaceSaveService extends TypertRemoteService {
  constructor(ctx: Context) {
    super(ctx, 'workspaceSave');
  }

  @Remote('save')
  async save(
    session: Session,
    request: GuardedSaveRequest,
    signal: AbortSignal,
  ): Promise<GuardedSaveResult> {
    return saveWorkspaceFile(this.ctx as unknown as GuardedSaveContext, session, request, signal);
  }
}
