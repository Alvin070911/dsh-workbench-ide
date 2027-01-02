import type {Context} from '@deepseek-ai/cordis';
import type {Session} from '@deepseek-ai/dsh-session';
import {Remote,TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol';
import {WorkspaceGitController,type GitEngineContext} from './git-engine.js';
import type {WorkspaceGitSnapshot,WorkspaceGitProposal,WorkspaceGitStageResult,WorkspaceGitCommitRequest,WorkspaceGitCommitResult} from './types.js';

/** Session-scoped Git inspection and approval-gated, fully sandboxed mutations. */
export class WorkspaceGitService extends TypertRemoteService{
 static inject=['typert','subprocess','sandboxPolicy','fs'];
 private readonly controller:WorkspaceGitController;
 constructor(ctx:Context){
  super(ctx,'workspaceGit');
  this.controller=new WorkspaceGitController(ctx as unknown as GitEngineContext);
  ctx.inject(['sandbox'],scope=>{
   this.controller.setSandbox(scope.sandbox as unknown as GitEngineContext['sandbox']);
   scope.effect(()=>()=>this.controller.setSandbox(undefined),'workspace-git.sandbox-capability');
  });
  ctx.inject(['approval','agents'],scope=>{
   this.controller.setApproval(scope.approval as unknown as GitEngineContext['approval'],scope.agents as unknown as GitEngineContext['agents']);
   scope.effect(()=>()=>this.controller.setApproval(undefined,undefined),'workspace-git.approval-capability');
  });
 }
 @Remote('inspect')
 async inspect(session:Session,signal?:AbortSignal):Promise<WorkspaceGitSnapshot>{
  return this.controller.inspect(session,signal);
 }
 @Remote('prepareStage')
 async prepareStage(session:Session,signal?:AbortSignal):Promise<WorkspaceGitProposal>{
  return this.controller.prepareStage(session,signal);
 }
 @Remote('approveStage')
 async approveStage(session:Session,token:string,signal?:AbortSignal):Promise<{approved:true}>{
  return this.controller.approveStage(session,token,signal);
 }
 @Remote('stage')
 async stage(session:Session,token:string,signal?:AbortSignal):Promise<WorkspaceGitStageResult>{
  return this.controller.stage(session,token,signal);
 }
 @Remote('prepareCommit')
 async prepareCommit(session:Session,request:WorkspaceGitCommitRequest,signal?:AbortSignal):Promise<WorkspaceGitProposal>{
  return this.controller.prepareCommit(session,request,signal);
 }
 @Remote('approveCommit')
 async approveCommit(session:Session,token:string,signal?:AbortSignal):Promise<{approved:true}>{
  return this.controller.approveCommit(session,token,signal);
 }
 @Remote('commit')
 async commit(session:Session,token:string,signal?:AbortSignal):Promise<WorkspaceGitCommitResult>{
  return this.controller.commit(session,token,signal);
 }
}
