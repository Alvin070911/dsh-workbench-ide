import {createHash,randomUUID} from 'node:crypto';
import {devNull} from 'node:os';
import type {Session} from '@deepseek-ai/dsh-session';
import type {SandboxPolicy} from '@deepseek-ai/dsh-sandbox';
import type {WorkspaceGitSnapshot,WorkspaceGitProposal,WorkspaceGitStageResult,WorkspaceGitCommitRequest,WorkspaceGitCommitResult} from './types.js';

interface SubprocessLike{
 resolveExecutable(command:string,env?:Record<string,string>,signal?:AbortSignal):Promise<string>;
 spawn(spec:{argv:string[];cwd:string;stdio:{stdin:'ignore'|{data:string};stdout:{maxBytes:number};stderr:{maxBytes:number};};graceMs:number;signal:AbortSignal;env:Record<string,string|undefined>}):{
  done:Promise<{exitCode:number|null}>;
  collected:{stdout?:{readFrom(offset:number):{text:string;lossy:boolean}};stderr?:{readFrom(offset:number):{text:string;lossy?:boolean}}};
 };
}
interface SandboxLike{
 confine(argv:readonly string[],policy:SandboxPolicy,signal?:AbortSignal):Promise<{argv:string[];enforcement:'full'|'partial'}>;
}
interface ApprovalAgentLike{session:Session}
interface AgentRegistryLike{list():ApprovalAgentLike[]}
interface ApprovalLike{
 request(request:{agent:ApprovalAgentLike;toolName:string;reason:string;signal?:AbortSignal}):Promise<'allowed-once'|'rejected'|'cancelled'|'unavailable'>;
}
interface FileSystemLike{
 resolve(path:string,options?:{cwd?:string;signal?:AbortSignal}):Promise<any>;
 contains(parent:any,child:any):boolean;
}
interface PolicyLike{
 resolve(request:{session:Session}):{mode:'read-only'|'workspace-write'|'danger-full-access';workspaceRoot:string;sessionId?:string;additionalWritableRoots?:readonly string[]};
}
export interface GitEngineContext{
 subprocess:SubprocessLike;
 sandbox?:SandboxLike;
 approval?:ApprovalLike;
 agents?:AgentRegistryLike;
 fs:FileSystemLike;
 sandboxPolicy:PolicyLike;
}
interface GitCommandResult{exitCode:number|null;stdout:string;stderr:string;truncated:boolean}
interface GitCommandOptions{maxBytes?:number;timeoutMs?:number;write?:boolean;stdin?:string;extraEnv?:Record<string,string|undefined>}
interface GitAccess{
 sessionId:string;
 cwd:string;
 rootPolicy:{mode:'read-only'|'workspace-write'|'danger-full-access';workspaceRoot:string;sessionId?:string;additionalWritableRoots?:readonly string[]};
 run(args:string[],options?:GitCommandOptions):Promise<GitCommandResult>;
}
interface GitState extends WorkspaceGitSnapshot{
 root:string;
 gitDir:string;
 head:string;
 branchRef:string;
 fingerprint:string;
 changedCount:number;
}
interface PendingProposal{
 token:string;
 sessionId:string;
 workspaceRoot:string;
 action:'stage-tracked'|'commit-staged';
 approved:boolean;
 fingerprint:string;
 branchRef:string;
 head:string;
 expiresAt:number;
 message?:string;
 authorName?:string;
 authorEmail?:string;
}
const PROPOSAL_TTL_MS=120_000;
const MAX_PROPOSALS=128;
const OUTPUT_CAP=512*1024;
const COMMIT_PREVIEW_CAP=384*1024;

function fail(message:string):never{throw new Error(message);}
function ensureString(value:unknown,label:string):string{
 if(typeof value!=='string'||!value.trim())return fail(label+' is required.');
 return value;
}
function countChanged(status:string):number{
 return status.split(/\r?\n/u).filter(line=>line.length>2&&!line.startsWith('##')&&!line.startsWith('??')).length;
}
function fingerprint(values:readonly string[]):string{
 return createHash('sha256').update(values.join('\0'),'utf8').digest('hex');
}
function validateCommit(request:WorkspaceGitCommitRequest):{message:string;authorName:string;authorEmail:string}{
 if(!request||typeof request!=='object')return fail('The commit request is malformed.');
 const message=ensureString(request.message,'Commit message').trim();
 const authorName=ensureString(request.authorName,'Author name').trim();
 const authorEmail=ensureString(request.authorEmail,'Author email').trim();
 if(new TextEncoder().encode(message).byteLength>8*1024||message.includes('\0'))return fail('Commit message must be valid UTF-8 text under 8 KiB.');
 if(authorName.length>120||/[\r\n\0<>]/u.test(authorName))return fail('Author name is invalid or too long.');
 if(authorEmail.length>254||/[\s\r\n\0<>]/u.test(authorEmail)||!/^[^@]+@[^@]+\.[^@]+$/u.test(authorEmail))return fail('Author email must be a valid email address.');
 return{message,authorName,authorEmail};
}
function validateBranchRef(ref:string):string{
 if(!ref.startsWith('refs/heads/')||ref.length>1024||/[\0\r\n\s]/u.test(ref)||ref.includes('..')||ref.includes('@{')||ref.endsWith('/')||ref.endsWith('.')||ref.endsWith('.lock')||ref.includes('//'))return fail('Only a valid local branch reference can be committed.');
 return ref;
}

/** Safe, Session-scoped Git operations with single-use approval proposals. */
export class WorkspaceGitController{
 private readonly proposals=new Map<string,PendingProposal>();
 private sandbox:SandboxLike|undefined;
 private approval:ApprovalLike|undefined;
 private agents:AgentRegistryLike|undefined;
 constructor(private readonly ctx:GitEngineContext){this.sandbox=ctx.sandbox;this.approval=ctx.approval;this.agents=ctx.agents;}
 setSandbox(sandbox:SandboxLike|undefined):void{this.sandbox=sandbox;}
 setApproval(approval:ApprovalLike|undefined,agents:AgentRegistryLike|undefined):void{this.approval=approval;this.agents=agents;}

 async inspect(session:Session,signal?:AbortSignal):Promise<WorkspaceGitSnapshot>{
  const access=await this.openAccess(session,signal);
  const state=await this.capture(access,signal);
  return this.publicSnapshot(state);
 }

 async prepareStage(session:Session,signal?:AbortSignal):Promise<WorkspaceGitProposal>{
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  await this.assertNoConfiguredFilters(access,signal);
  const state=await this.capture(access,signal);
  this.assertCompletePreview(state);
  if(!state.isRepository)return fail('The Session working directory is not a Git repository.');
  if(state.changedCount===0)return fail('There are no tracked changes to stage; untracked files are intentionally left unstaged.');
  if(this.hasBinaryDiff(state.diff))return fail('Binary file changes cannot be staged from this preview because their contents are not human-readable here.');
  const proposal=this.createProposal(access,session,'stage-tracked',state);
  return{
   token:proposal.token,expiresAt:proposal.expiresAt,action:'stage-tracked',branch:state.branch,
   changedCount:state.changedCount,status:state.status,diff:state.diff,stagedDiff:state.stagedDiff,
  };
 }

 async approveStage(session:Session,token:string,signal?:AbortSignal):Promise<{approved:true}>{
  const proposal=this.getProposal(session,token,'stage-tracked');
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  if(access.cwd!==proposal.workspaceRoot)return fail('The Session workspace changed after preview; prepare Stage again.');
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  await this.assertNoConfiguredFilters(access,signal);
  const state=await this.capture(access,signal);
  this.assertCompletePreview(state);
  if(this.hasBinaryDiff(state.diff))return fail('Binary file changes cannot be staged from this preview.');
  if(state.fingerprint!==proposal.fingerprint)return fail('Git status or diff changed after preview; review and prepare Stage again.');
  await this.requestHumanApproval(session,'workspaceGit.stage',this.approvalReason('Stage tracked changes',access,state),signal);
  proposal.approved=true;
  return{approved:true};
 }

 async stage(session:Session,token:string,signal?:AbortSignal):Promise<WorkspaceGitStageResult>{
  const proposal=this.consumeProposal(session,token,'stage-tracked');
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  if(access.cwd!==proposal.workspaceRoot)return fail('The Session workspace changed after approval; prepare Stage again.');
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  await this.assertNoConfiguredFilters(access,signal);
  const current=await this.capture(access,signal);
  this.assertCompletePreview(current);
  if(!proposal.approved)return fail('Stage requires a completed DSH user-approval request.');
  if(current.fingerprint!==proposal.fingerprint)return fail('Git status or diff changed after approval; review the latest changes and prepare Stage again.');
  if(this.hasBinaryDiff(current.diff))return fail('Binary file changes cannot be staged from this preview.');
  const result=await access.run(['add','--update','--','.'],{write:true,timeoutMs:15_000,maxBytes:128*1024});
  if(result.exitCode!==0)return fail('git add failed: '+result.stderr.trim());
  const after=await this.capture(access,signal);
  if(after.branchRef!==proposal.branchRef||after.head!==proposal.head)return fail('The current branch or HEAD changed while Stage was running; refresh and review the index before continuing.');
  return{operation:'stage-all',stagedCount:countChanged(after.status),snapshot:this.publicSnapshot(after)};
 }

 async prepareCommit(session:Session,request:WorkspaceGitCommitRequest,signal?:AbortSignal):Promise<WorkspaceGitProposal>{
  const identity=validateCommit(request);
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  const state=await this.capture(access,signal);
  this.assertCompletePreview(state);
  if(!state.isRepository)return fail('The Session working directory is not a Git repository.');
  if(!state.branchRef)return fail('Commit is unavailable from a detached HEAD; switch to a local branch first.');
  if(!state.stagedDiff.trim())return fail('There are no staged changes to commit.');
  if(this.hasBinaryDiff(state.stagedDiff))return fail('Binary staged changes cannot be committed from this preview because their contents are not human-readable here.');
  if(new TextEncoder().encode(state.stagedDiff).byteLength>COMMIT_PREVIEW_CAP)return fail('The staged diff is too large to approve safely in the current UI; reduce the staged changes first.');
  const proposal=this.createProposal(access,session,'commit-staged',state,identity);
  return{
   token:proposal.token,expiresAt:proposal.expiresAt,action:'commit-staged',branch:state.branch,
   changedCount:countChanged(state.stagedDiff),status:state.status,diff:state.diff,stagedDiff:state.stagedDiff,
  };
 }

 async approveCommit(session:Session,token:string,signal?:AbortSignal):Promise<{approved:true}>{
  const proposal=this.getProposal(session,token,'commit-staged');
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  if(access.cwd!==proposal.workspaceRoot)return fail('The Session workspace changed after preview; prepare Commit again.');
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  const state=await this.capture(access,signal);
  this.assertCompletePreview(state);
  if(this.hasBinaryDiff(state.stagedDiff))return fail('Binary staged changes cannot be committed from this preview.');
  if(state.fingerprint!==proposal.fingerprint)return fail('The staged index or branch changed after preview; review and prepare Commit again.');
  await this.requestHumanApproval(session,'workspaceGit.commit',this.approvalReason('Commit staged changes',access,state,proposal.message),signal);
  proposal.approved=true;
  return{approved:true};
 }

 async commit(session:Session,token:string,signal?:AbortSignal):Promise<WorkspaceGitCommitResult>{
  const proposal=this.consumeProposal(session,token,'commit-staged');
  const access=await this.openAccess(session,signal);
  this.assertWorkspaceWritable(access);
  if(access.cwd!==proposal.workspaceRoot)return fail('The Session workspace changed after approval; prepare Commit again.');
  await this.verifyFullSandbox(access,signal);
  await this.assertRepositoryBoundary(access,signal);
  const current=await this.capture(access,signal);
  this.assertCompletePreview(current);
  if(!proposal.approved)return fail('Commit requires a completed DSH user-approval request.');
  if(current.fingerprint!==proposal.fingerprint)return fail('The branch, HEAD, staged index, or working tree changed after approval; review and prepare Commit again.');
  if(this.hasBinaryDiff(current.stagedDiff))return fail('Binary staged changes cannot be committed from this preview.');
  if(!current.stagedDiff.trim())return fail('The staged index is empty; nothing can be committed.');
  const branchRef=validateBranchRef(current.branchRef);
  const checked=await access.run(['check-ref-format',branchRef],{maxBytes:16*1024});
  if(checked.exitCode!==0)return fail('The current branch reference is not safe to update.');
  const tree=await access.run(['write-tree'],{write:true,timeoutMs:10_000,maxBytes:16*1024});
  if(tree.exitCode!==0||tree.truncated)return fail('Unable to create the staged Git tree: '+tree.stderr.trim());
  const treeId=tree.stdout.trim();
  if(!/^[0-9a-f]{40,64}$/iu.test(treeId))return fail('Git returned an invalid tree object id.');
  const afterTree=await this.capture(access,signal);
  this.assertCompletePreview(afterTree);
  if(afterTree.fingerprint!==proposal.fingerprint)return fail('The staged index changed while the Git tree was prepared; no Commit was created. Review and prepare Commit again.');
  const identity={message:proposal.message!,authorName:proposal.authorName!,authorEmail:proposal.authorEmail!};
  const env={
   GIT_AUTHOR_NAME:identity.authorName,GIT_AUTHOR_EMAIL:identity.authorEmail,
   GIT_COMMITTER_NAME:identity.authorName,GIT_COMMITTER_EMAIL:identity.authorEmail,
  };
  const commitTreeArgs=['-c','commit.gpgSign=false','commit-tree',treeId];
  if(current.head)commitTreeArgs.push('-p',current.head);
  commitTreeArgs.push('-F','-');
  const commitObject=await access.run(commitTreeArgs,{
   write:true,stdin:identity.message+'\n',extraEnv:env,timeoutMs:10_000,maxBytes:16*1024,
  });
  if(commitObject.exitCode!==0||commitObject.truncated)return fail('git commit-tree failed: '+commitObject.stderr.trim());
  const commitId=commitObject.stdout.trim();
  if(!/^[0-9a-f]{40,64}$/iu.test(commitId))return fail('Git returned an invalid commit object id.');
  const expectedOld=current.head||'0'.repeat(treeId.length);
  const updated=await access.run(['update-ref',branchRef,commitId,expectedOld],{write:true,timeoutMs:10_000,maxBytes:16*1024});
  if(updated.exitCode!==0)return fail('The branch moved before Commit could update it; no reference was changed. '+updated.stderr.trim());
  const after=await this.capture(access,signal);
  return{commit:commitId,branch:after.branch,snapshot:this.publicSnapshot(after)};
 }

 private async openAccess(session:Session,signal?:AbortSignal):Promise<GitAccess>{
  signal?.throwIfAborted();
  if(!session||typeof session.id!=='string'||!session.id)return fail('A Host-resolved Session is required.');
  const rootPolicy=this.ctx.sandboxPolicy.resolve({session});
  const cwd=rootPolicy?.workspaceRoot;
  if(typeof cwd!=='string'||!cwd)return fail('The active Session has no sandbox workspace root.');
  const executable=await this.ctx.subprocess.resolveExecutable('git',undefined,signal);
  signal?.throwIfAborted();
  const env:Record<string,string|undefined>={
   GIT_CONFIG:undefined,GIT_CONFIG_PARAMETERS:undefined,GIT_CONFIG_COUNT:'0',
   GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_SYSTEM:devNull,GIT_CONFIG_GLOBAL:devNull,
   GIT_DIR:undefined,GIT_WORK_TREE:undefined,GIT_INDEX_FILE:undefined,GIT_COMMON_DIR:undefined,
   GIT_OBJECT_DIRECTORY:undefined,GIT_ALTERNATE_OBJECT_DIRECTORIES:undefined,GIT_PREFIX:undefined,
   GIT_CEILING_DIRECTORIES:undefined,GIT_TERMINAL_PROMPT:'0',GIT_PAGER:'cat',
   GIT_EXTERNAL_DIFF:undefined,GIT_TRACE:undefined,GIT_TRACE_SETUP:undefined,LC_ALL:'C',
  };
  const run=async(args:string[],options:GitCommandOptions={}):Promise<GitCommandResult>=>{
   signal?.throwIfAborted();
   const timeout=AbortSignal.timeout(options.timeoutMs??5000);
   const commandSignal=signal?AbortSignal.any([signal,timeout]):timeout;
   const prefix=[executable,'--no-pager','-c','core.hooksPath='+devNull,'-c','core.fsmonitor=false','-c','core.attributesFile='+devNull,'-c','diff.external=','-c','core.pager=cat'];
   let argv=[...prefix,...args];
   if(options.write){
    const sandbox=this.sandbox;
    if(!sandbox||typeof sandbox.confine!=='function')return fail('DSH process sandbox capability is unavailable; Git writes are disabled.');
    const sandboxPolicy:SandboxPolicy={mode:'workspace-write',workspaceRoot:cwd,sessionId:session.id};
    const confined=await sandbox.confine(argv,sandboxPolicy,commandSignal);
    if(confined.enforcement!=='full')return fail('The selected DSH sandbox backend does not provide full enforcement; Git writes are disabled.');
    if(!Array.isArray(confined.argv)||confined.argv.length===0||confined.argv.some(part=>typeof part!=='string'))return fail('DSH returned an invalid confined Git command.');
    argv=confined.argv;
   }
   const handle=this.ctx.subprocess.spawn({
    argv,cwd,stdio:{stdin:options.stdin===undefined?'ignore':{data:options.stdin},stdout:{maxBytes:options.maxBytes??OUTPUT_CAP},stderr:{maxBytes:16*1024}},
    graceMs:1000,signal:commandSignal,
    env:{...env,GIT_OPTIONAL_LOCKS:options.write?undefined:'0',...options.extraEnv},
   });
   const outcome=await handle.done;
   if(commandSignal.aborted)throw commandSignal.reason??new Error('Git command was cancelled or timed out.');
   const stdout=handle.collected.stdout?.readFrom(0)??{text:'',lossy:false};
   const stderr=handle.collected.stderr?.readFrom(0).text??'';
   return{exitCode:outcome.exitCode,stdout:stdout.text,stderr,truncated:stdout.lossy};
  };
  return{sessionId:session.id,cwd,rootPolicy,run};
 }

 private async verifyFullSandbox(access:GitAccess,signal?:AbortSignal):Promise<void>{
  const probe=await access.run(['--version'],{write:true,timeoutMs:5000,maxBytes:16*1024});
  signal?.throwIfAborted();
  if(probe.exitCode!==0||probe.truncated)return fail('The DSH sandbox could not run a bounded Git preflight; Git writes are disabled.');
 }
 private assertWorkspaceWritable(access:GitAccess):void{
  if(access.rootPolicy.mode==='read-only')return fail('The active DSH Session sandbox is read-only; Git writes are not permitted.');
  if(typeof this.sandbox?.confine!=='function')return fail('The DSH process sandbox capability is unavailable; Git writes are disabled.');
 }
 private async assertRepositoryBoundary(access:GitAccess,signal?:AbortSignal):Promise<{gitDir:string;root:string}>{
  const result=await access.run(['rev-parse','--show-toplevel','--absolute-git-dir'],{maxBytes:16*1024});
  if(result.exitCode!==0||result.truncated)return fail('The Session directory is not a supported Git working tree.');
  const [repoRootText,gitDirText]=result.stdout.trim().split(/\r?\n/u);
  if(!repoRootText||!gitDirText)return fail('Git did not return both the working tree and metadata directory.');
  const fs=this.ctx.fs;
  const sessionRoot=await fs.resolve(access.cwd,signal?{signal}:{});
  const repoRoot=await fs.resolve(repoRootText,signal?{signal}:{});
  const gitDir=await fs.resolve(gitDirText,signal?{signal}:{});
  signal?.throwIfAborted();
  if(!fs.contains(sessionRoot,repoRoot)||!fs.contains(repoRoot,sessionRoot))return fail('The Git repository root must exactly match the active Session workspace.');
  if(!fs.contains(sessionRoot,gitDir))return fail('Git metadata is outside the active Session workspace (external gitdirs and worktrees are not writable).');
  return{root:repoRootText,gitDir:gitDirText};
 }
 private async assertNoConfiguredFilters(access:GitAccess,signal?:AbortSignal):Promise<void>{
  const config=await access.run(['config','--local','--includes','--name-only','--list'],{maxBytes:128*1024});
  signal?.throwIfAborted();
  if(config.exitCode!==0||config.truncated)return fail('Unable to verify repository Git filters; Stage is disabled.');
  const keys=config.stdout.split(/\r?\n/u).map(key=>key.toLowerCase());
  if(keys.some(key=>key.startsWith('filter.')))return fail('Repository-defined Git clean/smudge filters are not allowed for guarded Stage.');
  if(keys.includes('extensions.worktreeconfig')){
   const worktree=await access.run(['config','--worktree','--includes','--name-only','--list'],{maxBytes:128*1024});
   signal?.throwIfAborted();
   if(worktree.exitCode!==0||worktree.truncated)return fail('Unable to verify worktree-specific Git filters; Stage is disabled.');
   if(worktree.stdout.split(/\r?\n/u).some(key=>key.toLowerCase().startsWith('filter.')))return fail('Worktree-specific Git filters are not allowed for guarded Stage.');
  }
 }
 private async capture(access:GitAccess,signal?:AbortSignal):Promise<GitState>{
  const [boundary,status,branch,head,diff,stagedDiff]=await Promise.all([
   access.run(['rev-parse','--show-toplevel','--absolute-git-dir'],{maxBytes:16*1024}),
   access.run(['status','--porcelain=v1','--branch','-uall'],{maxBytes:128*1024}),
   access.run(['symbolic-ref','--quiet','--short','HEAD'],{maxBytes:16*1024}),
   access.run(['rev-parse','--verify','HEAD'],{maxBytes:16*1024}),
   access.run(['diff','--no-ext-diff','--no-color','--unified=3'],{maxBytes:OUTPUT_CAP}),
   access.run(['diff','--cached','--no-ext-diff','--no-color','--unified=3'],{maxBytes:OUTPUT_CAP}),
  ]);
  signal?.throwIfAborted();
  if(status.exitCode!==0){
   if(/not a git repository/i.test(status.stderr))return{available:true,isRepository:false,branch:'',branchRef:'',head:'',root:'',gitDir:'',status:'',diff:'',stagedDiff:'',truncated:false,fingerprint:'',changedCount:0};
   return fail('git status failed: '+status.stderr.trim());
  }
  if(boundary.exitCode!==0||boundary.truncated)return fail('Unable to resolve the Git working tree and metadata paths.');
  for(const [name,result]of [['diff',diff],['staged diff',stagedDiff]]as const)if(result.exitCode!==0)return fail('git '+name+' failed: '+result.stderr.trim());
  if(branch.exitCode!==0&&branch.exitCode!==128)return fail('Unable to resolve the current local Git branch.');
  const [root,gitDir]=boundary.stdout.trim().split(/\r?\n/u);
  const branchName=branch.exitCode===0?branch.stdout.trim():'';
  const branchRef=branchName?'refs/heads/'+branchName:'';
  const headId=head.exitCode===0?head.stdout.trim():'';
  const truncated=status.truncated||diff.truncated||stagedDiff.truncated||branch.truncated||head.truncated;
  const statusText=status.stdout;
  const diffText=diff.stdout;
  const stagedText=stagedDiff.stdout;
  return{
   available:true,isRepository:true,branch:branchName,branchRef,head:headId,root:root??'',gitDir:gitDir??'',
   status:statusText,diff:diffText,stagedDiff:stagedText,truncated,
   fingerprint:fingerprint([branchName,headId,statusText,diffText,stagedText]),changedCount:countChanged(statusText),
  };
 }
 private assertCompletePreview(state:GitState):void{
  if(state.truncated)return fail('Git output exceeded the safe preview limit; reduce the change set before continuing.');
 }
 private createProposal(access:GitAccess,session:Session,action:PendingProposal['action'],state:GitState,commit?:{message:string;authorName:string;authorEmail:string}):PendingProposal{
  this.expireProposals();
  if(this.proposals.size>=MAX_PROPOSALS)return fail('Too many pending Git approvals; retry after earlier proposals expire.');
  const proposal:PendingProposal={
   token:randomUUID(),sessionId:session.id,workspaceRoot:access.cwd,action,approved:false,fingerprint:state.fingerprint,branchRef:state.branchRef,head:state.head,
   expiresAt:Date.now()+PROPOSAL_TTL_MS,...commit,
  };
  this.proposals.set(proposal.token,proposal);
  return proposal;
 }
 private getProposal(session:Session,token:string,action:PendingProposal['action']):PendingProposal{
  if(typeof token!=='string'||!token)return fail('A one-time Git approval token is required.');
  const proposal=this.proposals.get(token);
  if(!proposal)return fail('The Git approval expired or has already been used; prepare the operation again.');
  if(proposal.expiresAt<Date.now()){this.proposals.delete(token);return fail('The Git approval expired; prepare the operation again.');}
  if(proposal.sessionId!==session.id||proposal.action!==action)return fail('The Git approval does not match this Session or operation.');
  return proposal;
 }
 private consumeProposal(session:Session,token:string,action:PendingProposal['action']):PendingProposal{
  const proposal=this.getProposal(session,token,action);
  if(!proposal.approved)return fail('The operation has not been approved by the DSH user-approval service.');
  this.proposals.delete(token);
  return proposal;
 }
 private async requestHumanApproval(session:Session,toolName:string,reason:string,signal?:AbortSignal):Promise<void>{
  signal?.throwIfAborted();
  if(!this.approval||!this.agents)return fail('The DSH user-approval service and Agent Registry are unavailable; Git writes are disabled.');
  const agent=this.agents.list().find(candidate=>candidate.session?.id===session.id);
  if(!agent)return fail('No Agent is attached to this Session; request Git approval from an active Agent turn.');
  let outcome:'allowed-once'|'rejected'|'cancelled'|'unavailable';
  try{outcome=await this.approval.request({agent,toolName,reason,signal});}
  catch(error){throw new Error('DSH user approval could not be requested (an active Agent turn is required): '+(error instanceof Error?error.message:String(error)));}
  signal?.throwIfAborted();
  if(outcome!=='allowed-once')return fail(outcome==='rejected'?'The user rejected the Git operation.':outcome==='cancelled'?'The Git approval request was cancelled.':'No DSH approval answerer is available; Git writes are disabled.');
 }
 private approvalReason(operation:string,access:GitAccess,state:GitState,message?:string):string{
  const summary=[operation,'Session '+access.sessionId,'Workspace '+access.cwd,'Branch '+(state.branch||'(detached)'),'Tracked change entries '+state.changedCount,'State fingerprint '+state.fingerprint.slice(0,16)];
  if(message)summary.push('Commit message: '+message);
  summary.push('The full diff was shown in the Workbench Git panel before this native DSH approval request.');
  if(state.status)summary.push('Status:\n'+state.status.slice(0,8*1024));
  return summary.join('\n');
 }
 private hasBinaryDiff(diff:string):boolean{
  return /^Binary files .* differ$/mu.test(diff)||/^GIT binary patch$/mu.test(diff);
 }
 private expireProposals():void{
  const now=Date.now();
  for(const [token,proposal]of this.proposals)if(proposal.expiresAt<now)this.proposals.delete(token);
 }
 private publicSnapshot(state:GitState):WorkspaceGitSnapshot{
  return{available:state.available,isRepository:state.isRepository,branch:state.branch,status:state.status,diff:state.diff,stagedDiff:state.stagedDiff,truncated:state.truncated};
 }
}
