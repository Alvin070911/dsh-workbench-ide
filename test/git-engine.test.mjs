import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkspaceGitController} from '../dist/host/git-engine.js';

const OLD_HEAD='a'.repeat(40);
const NEW_HEAD='c'.repeat(40);
const TREE='d'.repeat(40);
const stagedDiff='diff --git a/src/a.ts b/src/a.ts\nindex 1111111..2222222 100644\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n';

function createHarness(options={}) {
  const state={
    branch:'main',
    head:options.head??OLD_HEAD,
    status:options.status??'## main\n M src/a.ts\n?? notes.txt',
    diff:options.diff??'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n-old\n+new\n',
    stagedDiff:options.stagedDiff??'',
    gitDir:options.gitDir??'/workspace/.git',
    filters:options.filters??'',
    worktreeFilters:options.worktreeFilters??'',
  };
  const calls=[];
  const confined=[];
  const approvalCalls=[];
  const agent={session:{id:'session-1'}};
  let configMode=options.mode??'workspace-write';
  let enforcement=options.enforcement??'full';
  const getCommand=(argv)=>{
    const supported=['--version','rev-parse','status','symbolic-ref','diff','config','add','check-ref-format','write-tree','commit-tree','update-ref'];
    const index=argv.findIndex((part,i)=>i>0&&supported.includes(part));
    return index<0?[]:argv.slice(index);
  };
  const context={
    subprocess:{
      async resolveExecutable(){return '/usr/bin/git';},
      spawn(spec){
        calls.push(spec);
        const args=getCommand(spec.argv);
        const command=args[0];
        let exitCode=0,stdout='',stderr='';
        if(command==='--version')stdout='git version 2.44.0\n';
        else if(command==='rev-parse'&&args.includes('--show-toplevel'))stdout='/workspace\n'+state.gitDir+'\n';
        else if(command==='rev-parse'&&args.includes('--verify')){stdout=state.head?state.head+'\n':'';if(!state.head)exitCode=128;}
        else if(command==='status')stdout=state.status;
        else if(command==='symbolic-ref')stdout=state.branch?state.branch+'\n':'';
        else if(command==='diff')stdout=args.includes('--cached')?state.stagedDiff:state.diff;
        else if(command==='config')stdout=args.includes('--worktree')?state.worktreeFilters:state.filters;
        else if(command==='add'){
          state.status='## '+state.branch+'\nM  src/a.ts\nA  notes.txt';
          state.diff='';
          state.stagedDiff=stagedDiff;
        }else if(command==='check-ref-format')exitCode=0;
        else if(command==='write-tree')stdout=TREE+'\n';
        else if(command==='commit-tree'){
          assert.equal(spec.stdio.stdin?.data, 'Test commit\n');
          assert.equal(spec.env.GIT_AUTHOR_NAME,'Example Author');
          assert.equal(spec.env.GIT_AUTHOR_EMAIL,'author@example.com');
          stdout=NEW_HEAD+'\n';
        }else if(command==='update-ref'){
          assert.equal(args[1],'refs/heads/main');
          assert.equal(args[2],NEW_HEAD);
          assert.equal(args[3],state.head||'0'.repeat(TREE.length));
          state.head=NEW_HEAD;
          state.status='## '+state.branch;
          state.diff='';
          state.stagedDiff='';
        }else{
          exitCode=1;stderr='unexpected git command: '+args.join(' ');
        }
        return{
          done:Promise.resolve({exitCode}),
          collected:{
            stdout:{readFrom(){return{text:stdout,lossy:false};}},
            stderr:{readFrom(){return{text:stderr,lossy:false};}},
          },
        };
      },
    },
    sandbox:{
      async confine(argv,policy){
        confined.push({argv:[...argv],policy});
        return{argv:[...argv],enforcement};
      },
    },
    fs:{
      async resolve(path){return path;},
      contains(parent,child){return child===parent||child.startsWith(parent.endsWith('/')?parent:parent+'/');},
    },
    sandboxPolicy:{
      resolve({session}){return{mode:configMode,workspaceRoot:'/workspace',sessionId:session.id};},
    },
    approval:options.noApproval?undefined:{async request(request){approvalCalls.push(request);if(options.approvalError)throw options.approvalError;return options.approvalOutcome??'allowed-once';}},
    agents:options.noAgents?undefined:{list(){return options.noAgent?[]:[agent];}},
  };
  return{
    controller:new WorkspaceGitController(context),
    state,calls,confined,approvalCalls,
    setMode(value){configMode=value;},
    setEnforcement(value){enforcement=value;},
  };
}

const session={id:'session-1'};

test('Stage requires native DSH approval and fully confined tracked-file staging',async()=>{
  const h=createHarness();
  const proposal=await h.controller.prepareStage(session);
  assert.equal(proposal.action,'stage-tracked');
  assert.equal(proposal.changedCount,1);
  assert.match(proposal.status,/\\?\\? notes.txt/);
  await assert.rejects(h.controller.stage(session,proposal.token),/not been approved/);
  assert.equal(h.calls.some(call=>call.argv.includes('add')),false);
  await h.controller.approveStage(session,proposal.token);
  assert.equal(h.approvalCalls.length,1);
  assert.equal(h.approvalCalls[0].toolName,'workspaceGit.stage');
  assert.match(h.approvalCalls[0].reason,/State fingerprint/);
  const result=await h.controller.stage(session,proposal.token);
  assert.equal(result.operation,'stage-all');
  assert.equal(result.snapshot.stagedDiff,stagedDiff);
  const add=h.calls.find(call=>call.argv.includes('add'));
  assert.ok(add,'expected git add to run');
  assert.ok(add.argv.includes('--update'),'Stage must not add untracked files without a content preview');
  assert.ok(!add.argv.includes('--all'));
  assert.ok(h.confined.length>=3,'preflight, approval preflight and mutation are all confined');
  assert.ok(h.confined.every(x=>x.policy.mode==='workspace-write'));
  assert.ok(h.confined.every(x=>x.policy.workspaceRoot==='/workspace'));
  assert.ok(h.confined.every(x=>!('additionalWritableRoots'in x.policy)));
  assert.equal(add.env.GIT_OPTIONAL_LOCKS,undefined);
  await assert.rejects(h.controller.stage(session,proposal.token),/expired or has already been used/);
});

test('Stage approval is Session-bound, revalidates content and cannot be replayed',async()=>{
  const h=createHarness();
  const proposal=await h.controller.prepareStage(session);
  await assert.rejects(h.controller.approveStage({id:'session-2'},proposal.token),/does not match this Session/);
  h.state.diff+='changed after preview';
  await assert.rejects(h.controller.approveStage(session,proposal.token),/changed after preview/);
  assert.equal(h.calls.some(call=>call.argv.includes('add')),false);
  h.state.diff=h.state.diff.replace('changed after preview','');
  const another=await h.controller.prepareStage(session);
  await h.controller.approveStage(session,another.token);
  const valid=await h.controller.stage(session,another.token);
  assert.equal(valid.operation,'stage-all');
  await assert.rejects(h.controller.stage(session,another.token),/expired or has already been used/);
});

test('Stage denies partial sandbox enforcement and read-only Session policy',async()=>{
  const partial=createHarness({enforcement:'partial'});
  await assert.rejects(partial.controller.prepareStage(session),/full enforcement/);
  assert.equal(partial.calls.some(call=>call.argv.includes('add')),false);
  const readOnly=createHarness({mode:'read-only'});
  await assert.rejects(readOnly.controller.prepareStage(session),/read-only/);
  assert.equal(readOnly.calls.length,0);
});

test('Stage denies Git metadata outside the Session workspace and configured clean filters',async()=>{
  const external=createHarness({gitDir:'/outside/repository/.git'});
  await assert.rejects(external.controller.prepareStage(session),/metadata is outside/);
  assert.equal(external.calls.some(call=>call.argv.includes('add')),false);
  const filtered=createHarness({filters:'filter.lfs.clean\nfilter.lfs.smudge\n'});
  await assert.rejects(filtered.controller.prepareStage(session),/filters are not allowed/);
  assert.equal(filtered.calls.some(call=>call.argv.includes('add')),false);
});

test('Commit revalidates staged content, creates a commit object and compare-and-swaps the local branch',async()=>{
  const h=createHarness({status:'## main\nM  src/a.ts',diff:'',stagedDiff});
  const proposal=await h.controller.prepareCommit(session,{
    message:'Test commit',authorName:'Example Author',authorEmail:'author@example.com',
  });
  assert.equal(proposal.action,'commit-staged');
  await assert.rejects(h.controller.commit(session,proposal.token),/not been approved/);
  await h.controller.approveCommit(session,proposal.token);
  assert.equal(h.approvalCalls[0].toolName,'workspaceGit.commit');
  const result=await h.controller.commit(session,proposal.token);
  assert.equal(result.commit,NEW_HEAD);
  assert.equal(result.branch,'main');
  const commitObject=h.calls.find(call=>call.argv.includes('commit-tree'));
  const updateRef=h.calls.find(call=>call.argv.includes('update-ref'));
  assert.ok(commitObject,'expected commit-tree instead of invoking user hooks');
  assert.ok(updateRef,'expected atomic ref compare-and-swap');
  assert.ok(h.confined.filter(x=>x.argv.includes('write-tree')||x.argv.includes('commit-tree')||x.argv.includes('update-ref')).length===3);
});

test('Commit token is invalidated when the staged index or branch changes after approval',async()=>{
  const h=createHarness({status:'## main\nM  src/a.ts',diff:'',stagedDiff});
  const proposal=await h.controller.prepareCommit(session,{
    message:'Test commit',authorName:'Example Author',authorEmail:'author@example.com',
  });
  await h.controller.approveCommit(session,proposal.token);
  h.state.head='b'.repeat(40);
  await assert.rejects(h.controller.commit(session,proposal.token),/changed after approval/);
  assert.equal(h.calls.some(call=>call.argv.includes('commit-tree')),false);
  assert.equal(h.calls.some(call=>call.argv.includes('update-ref')),false);
});

test('Stage denies worktree-specific Git clean filters when extensions.worktreeConfig is enabled',async()=>{
  const h=createHarness({filters:'extensions.worktreeConfig\n',worktreeFilters:'filter.custom.clean\nfilter.custom.smudge\n'});
  await assert.rejects(h.controller.prepareStage(session),/Worktree-specific Git filters are not allowed/);
  assert.equal(h.calls.some(call=>call.argv.includes('add')),false);
});

test('Commit supports an unborn named branch without inventing a parent commit',async()=>{
  const h=createHarness({head:'',status:'## main\nA  src/first.ts',diff:'',stagedDiff});
  const proposal=await h.controller.prepareCommit(session,{
    message:'Test commit',authorName:'Example Author',authorEmail:'author@example.com',
  });
  await h.controller.approveCommit(session,proposal.token);
  const result=await h.controller.commit(session,proposal.token);
  assert.equal(result.commit,NEW_HEAD);
  const commitObject=h.calls.find(call=>call.argv.includes('commit-tree'));
  const updateRef=h.calls.find(call=>call.argv.includes('update-ref'));
  assert.ok(commitObject);
  assert.equal(commitObject.argv.includes('-p'),false);
  assert.ok(updateRef);
  assert.equal(updateRef.argv[updateRef.argv.indexOf('update-ref')+3],'0'.repeat(TREE.length));
});

test('Git mutations fail closed when DSH approval, Agent, or an answerer is unavailable',async()=>{
  const noApproval=createHarness({noApproval:true});
  const p1=await noApproval.controller.prepareStage(session);
  await assert.rejects(noApproval.controller.approveStage(session,p1.token),/approval service and Agent Registry are unavailable/);
  assert.equal(noApproval.calls.some(call=>call.argv.includes('add')),false);
  const noAgent=createHarness({noAgent:true});
  const p2=await noAgent.controller.prepareStage(session);
  await assert.rejects(noAgent.controller.approveStage(session,p2.token),/No Agent is attached/);
  const rejected=createHarness({approvalOutcome:'rejected'});
  const p3=await rejected.controller.prepareStage(session);
  await assert.rejects(rejected.controller.approveStage(session,p3.token),/rejected/);
  const unavailable=createHarness({approvalOutcome:'unavailable'});
  const p4=await unavailable.controller.prepareStage(session);
  await assert.rejects(unavailable.controller.approveStage(session,p4.token),/No DSH approval answerer/);
});

test('Stage leaves untracked-only files untouched and rejects binary changes without approval',async()=>{
  const untracked=createHarness({status:'## main\\n?? new.txt',diff:''});
  await assert.rejects(untracked.controller.prepareStage(session),/no tracked changes/);
  const binary=createHarness({diff:'Binary files a/archive.bin and b/archive.bin differ\\n'});
  await assert.rejects(binary.controller.prepareStage(session),/Binary file changes cannot be staged/);
  assert.equal(binary.approvalCalls.length,0);
  assert.equal(binary.calls.some(call=>call.argv.includes('add')),false);
});

test('Commit refuses binary staged content before requesting native approval',async()=>{
  const h=createHarness({status:'## main\\nM  archive.bin',diff:'',stagedDiff:'Binary files a/archive.bin and b/archive.bin differ\\n'});
  await assert.rejects(h.controller.prepareCommit(session,{message:'Test commit',authorName:'Example Author',authorEmail:'author@example.com'}),/Binary staged changes cannot be committed/);
  assert.equal(h.approvalCalls.length,0);
});
