import test from'node:test';import assert from'node:assert/strict';import{evaluateApproval,isHardGuardCommand,resolveApprovalMode}from'../dist/shared/approval-rules.js';import{LayoutStateMachine}from'../dist/client/state/layout.js';import{handshake,resolveConfig}from'../dist/host/index.js';import{PLUGIN_ID}from'../dist/shared/protocol.js';import{ApprovalAdapter}from'../dist/host/approval.js';import{probeCapabilities}from'../dist/host/adapter.js';import{ApprovalQueue}from'../dist/client/client/approval.js';const caps={connection:true,webServer:true,workspace:true,tools:true,approval:true,shell:true,terminalMode:'managed-shell',diagnosticsMode:'static',editor:'codemirror'};test('hard guard requires human review',()=>{assert.ok(isHardGuardCommand('sudo rm -rf /tmp'));assert.equal(evaluateApproval({kind:'command',target:'shell',command:'sudo rm -rf /'},'bypass').requiresHuman,true)});test('bypass is fail-closed even when explicitly configured until DSH exposes a supported bypass API',()=>{assert.equal(resolveApprovalMode({approvalMode:'bypass',allowBypass:false},true).mode,'manual');assert.equal(resolveApprovalMode({approvalMode:'bypass',allowBypass:true},true).mode,'manual');assert.equal(evaluateApproval({kind:'file-write',target:'workspace'},'bypass').allowed,false)});test('capability probe uses documented DSH workspace and terminal services',()=>{const p=probeCapabilities({connection:{},webServer:{register(){}},workspace:{list(){}},shell:{execute(){}},workspaceFiles:{scopeOf(){},list(){},read(){},stat(){}},terminalController:{openForAgent(){},readScreen(){},attach(){},close(){}},tools:{guard(){}},approval:{setPolicy(){}},lsp:{query(){}}});assert.equal(p.workspace,true);assert.equal(p.shell,true);assert.equal(p.diagnosticsMode,'lsp');assert.equal(probeCapabilities({workspace:{list(){}},shell:{execute(){}}}).workspace,false);assert.equal(probeCapabilities({workspace:{list(){}},shell:{execute(){}}}).shell,false)});test('native approval adapter only applies DSH ask policy and never grants',()=>{const seen=[];const a=new ApprovalAdapter({setPolicy:(agent,policy)=>seen.push([agent,policy])},{approvalMode:'auto-policy'});const agent={id:'session-1'};assert.equal(a.applyToAgent(agent),true);assert.deepEqual(seen,[[agent,'ask']]);assert.equal(new ApprovalAdapter(undefined,{}).applyToAgent(agent),false);let durable=[];const init=new ApprovalAdapter({setPolicy(){throw Error('must not be used for initialization')}},{});assert.equal(init.initializeAgent({session:{append:(type,data)=>durable.push([type,data])}}),true);assert.deepEqual(durable,[['approval/policy',{policy:'ask'}]])});test('approval missing fails closed',()=>assert.equal(resolveApprovalMode({},false).mode,'manual'));test('layout snapshot restores',()=>{const s=new LayoutStateMachine();const v={mode:'ide',explorerWidth:200,chatWidth:300,bottomHeight:100,openTabs:['a'],activeFile:'a',explorerExpanded:true,bottomPanel:'terminal',timestamp:1};s.save(v);assert.deepEqual(s.restore('ide'),v)});test('handshake mismatch warns',()=>{const c=resolveConfig({},true,caps).config;const h=handshake({pluginId:PLUGIN_ID,protocolVersion:'9',clientBuild:'x'},c,caps);assert.equal(h.compatible,false);assert.ok(h.warnings.length)});
test('approval queue only resolves after an explicit one-shot decision',async()=>{const q=new ApprovalQueue();const result=q.ask({toolName:'filesystem.write',reason:'Save a file'},'session-a');assert.equal(q.pending.length,1);assert.equal(q.pending[0].sessionId,'session-a');assert.equal(q.decide(q.pending[0].id,'allowed-once'),true);assert.equal(await result,'allowed-once');assert.equal(q.pending.length,0);assert.equal(q.decide(1,'allowed-once'),false)});
test('approval queue abort and disposal fail closed',async()=>{const q=new ApprovalQueue();const controller=new AbortController();const aborted=q.ask({toolName:'shell.exec',signal:controller.signal},'session-b');controller.abort();assert.equal(await aborted,'cancelled');const pending=q.ask({toolName:'fs.write'},'session-c');q.dispose();assert.equal(await pending,'cancelled');assert.equal(q.pending.length,0)});
test('already-aborted approval never enters the pending queue',async()=>{const q=new ApprovalQueue();const controller=new AbortController();controller.abort();assert.equal(await q.ask({toolName:'tool',signal:controller.signal},'session-d'),'cancelled');assert.equal(q.pending.length,0)});

import{appendPage,childPath,sortWorkspaceEntries,unwrapRemote}from'../dist/client/client/workspace.js';
test('workspace child paths preserve POSIX and Windows roots and reject traversal-like names',()=>{assert.equal(childPath('/work/app','src'),'/work/app/src');assert.equal(childPath('C:\\work\\app','src'),'C:\\work\\app\\src');assert.throws(()=>childPath('/work','..'));assert.throws(()=>childPath('/work','a/b'));});
test('workspace entries sort directories before files with natural case-insensitive order',()=>{const entries=[{name:'file10',type:'file'},{name:'z',type:'directory'},{name:'file2',type:'file'},{name:'A',type:'directory'},{name:'link',type:'other'}];assert.deepEqual(sortWorkspaceEntries(entries).map(x=>x.name),['A','z','file2','file10','link']);});
test('workspace Remote results unwrap values and surface failures',()=>{assert.deepEqual(unwrapRemote({ok:true,value:{entries:[]}}),{entries:[]});assert.throws(()=>unwrapRemote({ok:false,error:{code:'workspace-file/outside-workspace',message:'outside'}}),/outside/);});
test('paged workspace text appends without losing page boundaries',()=>{assert.equal(appendPage('',{offset:1,text:'one',lines:1,eof:false}),'one');assert.equal(appendPage('one',{offset:2,text:'two',lines:1,eof:true}),'one\\ntwo');});

import { SaveCoordinator } from '../dist/client/client/save.js';
test('save coordinator uses optimistic versions and marks a successful save clean', async () => {
  const requests = [];
  const coordinator = new SaveCoordinator({ save: async (request) => { requests.push(request); return { operation: 'update', version: 'v2' }; } });
  coordinator.load({ sessionId: 's1', path: '/work/a.ts', content: 'before', version: 'v1' });
  coordinator.edit('after');
  assert.equal(coordinator.state.status, 'dirty');
  assert.equal(await coordinator.save(), true);
  assert.deepEqual(requests[0], { sessionId: 's1', path: '/work/a.ts', content: 'after', expectedVersion: 'v1' });
  assert.equal(coordinator.state.status, 'clean');
  assert.equal(coordinator.state.document.version, 'v2');
});

test('save coordinator preserves dirty content on stale-version conflict', async () => {
  const coordinator = new SaveCoordinator({ save: async () => { throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' }); } });
  coordinator.load({ sessionId: 's1', path: '/work/a.ts', content: 'base', version: 'v1' });
  coordinator.edit('user edits');
  assert.equal(await coordinator.save(), false);
  assert.equal(coordinator.state.status, 'conflict');
  assert.equal(coordinator.state.document.content, 'user edits');
  assert.equal(coordinator.state.document.version, 'v1');
});

test('edits during save are serialized and remain dirty against the returned version', async () => {
  let resolveSave;
  const requests = [];
  const coordinator = new SaveCoordinator({ save: (request) => { requests.push(request); return new Promise(resolve => { resolveSave = resolve; }); } });
  coordinator.load({ sessionId: 's1', path: '/work/a.ts', content: 'base', version: 'v1' });
  coordinator.edit('submitted');
  const pending = coordinator.save();
  coordinator.edit('typed while saving');
  assert.equal(coordinator.state.status, 'saving');
  assert.equal(await coordinator.save(), false);
  resolveSave({ operation: 'update', version: 'v2' });
  assert.equal(await pending, true);
  assert.equal(coordinator.state.status, 'dirty');
  assert.equal(coordinator.state.document.content, 'typed while saving');
  assert.equal(coordinator.state.document.version, 'v2');
  assert.equal(requests.length, 1);
});

test('loading another session aborts an in-flight save without changing the new document', async () => {
  let observedSignal;
  const coordinator = new SaveCoordinator({ save: (_request, signal) => { observedSignal = signal; return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })); } });
  coordinator.load({ sessionId: 's1', path: '/work/a.ts', content: 'base', version: 'v1' });
  coordinator.edit('pending');
  const pending = coordinator.save();
  coordinator.load({ sessionId: 's2', path: '/other/b.ts', content: 'other', version: 'v9' });
  assert.equal(observedSignal.aborted, true);
  assert.equal(await pending, false);
  assert.equal(coordinator.state.status, 'clean');
  assert.equal(coordinator.state.document.sessionId, 's2');
  assert.equal(coordinator.state.document.content, 'other');
});
