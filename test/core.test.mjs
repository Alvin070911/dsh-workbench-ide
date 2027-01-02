import test from'node:test';import assert from'node:assert/strict';import{evaluateApproval,isHardGuardCommand,resolveApprovalMode}from'../dist/shared/approval-rules.js';import{LayoutStateMachine}from'../dist/client/state/layout.js';import{handshake,resolveConfig}from'../dist/host/index.js';import{PLUGIN_ID}from'../dist/shared/protocol.js';import{ApprovalAdapter}from'../dist/host/approval.js';import{probeCapabilities}from'../dist/host/adapter.js';import{ApprovalQueue}from'../dist/client/client/approval.js';const caps={connection:true,webServer:true,workspace:true,tools:true,approval:true,shell:true,terminalMode:'managed-shell',diagnosticsMode:'static',editor:'codemirror'};test('hard guard requires human review',()=>{assert.ok(isHardGuardCommand('sudo rm -rf /tmp'));assert.equal(evaluateApproval({kind:'command',target:'shell',command:'sudo rm -rf /'},'bypass').requiresHuman,true)});test('bypass is fail-closed even when explicitly configured until DSH exposes a supported bypass API',()=>{assert.equal(resolveApprovalMode({approvalMode:'bypass',allowBypass:false},true).mode,'manual');assert.equal(resolveApprovalMode({approvalMode:'bypass',allowBypass:true},true).mode,'manual');assert.equal(evaluateApproval({kind:'file-write',target:'workspace'},'bypass').allowed,false)});test('capability probe uses documented DSH workspace and terminal services',()=>{const p=probeCapabilities({connection:{},webServer:{register(){}},workspace:{list(){}},shell:{execute(){}},workspaceFiles:{scopeOf(){},list(){},read(){},stat(){}},terminalController:{environment(){},shells(){},list(){},create(){},watch(){},retain(){},attach(){},close(){}},tools:{guard(){}},approval:{setPolicy(){}},lsp:{query(){}}});assert.equal(p.workspace,true);assert.equal(p.shell,true);assert.equal(p.diagnosticsMode,'lsp');assert.equal(probeCapabilities({workspace:{list(){}},shell:{execute(){}}}).workspace,false);assert.equal(probeCapabilities({workspace:{list(){}},shell:{execute(){}}}).shell,false)});test('native approval adapter only applies DSH ask policy and never grants',()=>{const seen=[];const a=new ApprovalAdapter({setPolicy:(agent,policy)=>seen.push([agent,policy])},{approvalMode:'auto-policy'});const agent={id:'session-1'};assert.equal(a.applyToAgent(agent),true);assert.deepEqual(seen,[[agent,'ask']]);assert.equal(new ApprovalAdapter(undefined,{}).applyToAgent(agent),false);let durable=[];const init=new ApprovalAdapter({setPolicy(){throw Error('must not be used for initialization')}},{});assert.equal(init.initializeAgent({session:{append:(type,data)=>durable.push([type,data])}}),true);assert.deepEqual(durable,[['approval/policy',{policy:'ask'}]])});test('approval missing fails closed',()=>assert.equal(resolveApprovalMode({},false).mode,'manual'));test('layout snapshot restores',()=>{const s=new LayoutStateMachine();const v={mode:'ide',explorerWidth:200,chatWidth:300,bottomHeight:100,openTabs:['a'],activeFile:'a',explorerExpanded:true,bottomPanel:'terminal',timestamp:1};s.save(v);assert.deepEqual(s.restore('ide'),v)});test('handshake mismatch warns',()=>{const c=resolveConfig({},true,caps).config;const h=handshake({pluginId:PLUGIN_ID,protocolVersion:'9',clientBuild:'x'},c,caps);assert.equal(h.compatible,false);assert.ok(h.warnings.length)});
test('approval queue only resolves after an explicit one-shot decision',async()=>{const q=new ApprovalQueue();const result=q.ask({toolName:'filesystem.write',reason:'Save a file'},'session-a');assert.equal(q.pending.length,1);assert.equal(q.pending[0].sessionId,'session-a');assert.equal(q.decide(q.pending[0].id,'allowed-once'),true);assert.equal(await result,'allowed-once');assert.equal(q.pending.length,0);assert.equal(q.decide(1,'allowed-once'),false)});
test('approval queue abort and disposal fail closed',async()=>{const q=new ApprovalQueue();const controller=new AbortController();const aborted=q.ask({toolName:'shell.exec',signal:controller.signal},'session-b');controller.abort();assert.equal(await aborted,'cancelled');const pending=q.ask({toolName:'fs.write'},'session-c');q.dispose();assert.equal(await pending,'cancelled');assert.equal(q.pending.length,0)});
test('already-aborted approval never enters the pending queue',async()=>{const q=new ApprovalQueue();const controller=new AbortController();controller.abort();assert.equal(await q.ask({toolName:'tool',signal:controller.signal},'session-d'),'cancelled');assert.equal(q.pending.length,0)});

import{appendPage,childPath,sortWorkspaceEntries,unwrapRemote,workspaceRelativePath,sameWorkspaceRoot,searchWorkspaceContent}from'../dist/client/client/workspace.js';
test('workspace child paths preserve POSIX and Windows roots and reject traversal-like names',()=>{assert.equal(childPath('/work/app','src'),'/work/app/src');assert.equal(childPath('C:\\work\\app','src'),'C:\\work\\app\\src');assert.throws(()=>childPath('/work','..'));assert.throws(()=>childPath('/work','a/b'));});
test('workspace save paths are relative and cannot escape the Session root',()=>{assert.equal(workspaceRelativePath('/work/app','/work/app/src/a.ts'),'src/a.ts');assert.equal(workspaceRelativePath(['C:', 'work', 'app'].join(String.fromCharCode(92)),['C:', 'work', 'app', 'src', 'a.ts'].join(String.fromCharCode(92))),'src/a.ts');assert.throws(()=>workspaceRelativePath('/work/app','/work/other/a.ts'));});
test('workspace root comparison is platform-aware and exact', () => {
  assert.equal(sameWorkspaceRoot('/work/app/', '/work/app'), true);
  const winRoot = ['C:', 'Work', 'App'].join(String.fromCharCode(92));
  const winOtherCase = ['c:', 'work', 'app'].join(String.fromCharCode(92)) + String.fromCharCode(92);
  assert.equal(sameWorkspaceRoot(winRoot, winOtherCase), true);
  assert.equal(sameWorkspaceRoot('/work/app', '/work/app-other'), false);
  assert.equal(sameWorkspaceRoot('/work/app', winRoot), false);
});

test('workspace entries sort directories before files with natural case-insensitive order',()=>{const entries=[{name:'file10',type:'file'},{name:'z',type:'directory'},{name:'file2',type:'file'},{name:'A',type:'directory'},{name:'link',type:'other'}];assert.deepEqual(sortWorkspaceEntries(entries).map(x=>x.name),['A','z','file2','file10','link']);});
test('workspace Remote results unwrap values and surface failures',()=>{assert.deepEqual(unwrapRemote({ok:true,value:{entries:[]}}),{entries:[]});assert.throws(()=>unwrapRemote({ok:false,error:{code:'workspace-file/outside-workspace',message:'outside'}}),/outside/);});
test('paged workspace text appends without losing page boundaries',()=>{assert.equal(appendPage('',{offset:1,text:'one',lines:1,eof:false}),'one');assert.equal(appendPage('one',{offset:2,text:'two',lines:1,eof:true}),'one\ntwo');});

import { SaveCoordinator } from '../dist/client/client/save.js';
test('save coordinator uses optimistic versions and marks a successful save clean', async () => {
  const requests = [];
  const coordinator = new SaveCoordinator({ save: async (request) => { requests.push(request); return { operation: 'update', version: 'v2' }; } });
  coordinator.load({ sessionId: 's1', workspaceRoot: '/work', path: '/work/a.ts', content: 'before', version: 'v1' });
  coordinator.edit('after');
  assert.equal(coordinator.state.status, 'dirty');
  assert.equal(await coordinator.save(), true);
  assert.deepEqual(requests[0], { sessionId: 's1', workspaceRoot: '/work', path: '/work/a.ts', content: 'after', expectedVersion: 'v1' });
  assert.equal(coordinator.state.status, 'clean');
  assert.equal(coordinator.state.document.version, 'v2');
});

test('save coordinator clears a confirmed-discard buffer and aborts pending work', async () => {
  const coordinator = new SaveCoordinator({ save: async () => ({ operation: 'update', version: 'v2' }) });
  coordinator.load({ sessionId: 's1', workspaceRoot: '/work', path: 'src/a.ts', content: 'base', version: 'v1' });
  coordinator.edit('unsaved');
  coordinator.clear();
  assert.equal(coordinator.state.status, 'empty');
  assert.equal(await coordinator.save(), false);
});

test('save coordinator preserves dirty content on stale-version conflict', async () => {
  const coordinator = new SaveCoordinator({ save: async () => { throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' }); } });
  coordinator.load({ sessionId: 's1', workspaceRoot: '/work', path: '/work/a.ts', content: 'base', version: 'v1' });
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
  coordinator.load({ sessionId: 's1', workspaceRoot: '/work', path: '/work/a.ts', content: 'base', version: 'v1' });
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
  coordinator.load({ sessionId: 's1', workspaceRoot: '/work', path: '/work/a.ts', content: 'base', version: 'v1' });
  coordinator.edit('pending');
  const pending = coordinator.save();
  coordinator.load({ sessionId: 's2', workspaceRoot: '/other', path: '/other/b.ts', content: 'other', version: 'v9' });
  assert.equal(observedSignal.aborted, true);
  assert.equal(await pending, false);
  assert.equal(coordinator.state.status, 'clean');
  assert.equal(coordinator.state.document.sessionId, 's2');
  assert.equal(coordinator.state.document.content, 'other');
});


import { saveWorkspaceFile, renameWorkspaceFile, deleteWorkspaceFile, probeWorkspaceSave, GuardedSaveError } from '../dist/host/save.js';

function saveContext({ sandboxMode = 'workspace-write', mode = 'workspace-write', root = '/workspace', files = new Map(), failWrite, failPolicy } = {}) {
  const writes = [];
  const fs = {
    sandboxMode,
    async resolve(path, options = {}) {
      const full = path.startsWith('/') ? path : (options.cwd.endsWith('/') ? options.cwd.slice(0, -1) : options.cwd) + '/' + path;
      return { displayPath: full, targetKey: full };
    },
    contains(parent, child) { return child.displayPath === parent.displayPath || child.displayPath.startsWith((parent.displayPath.endsWith('/') ? parent.displayPath.slice(0, -1) : parent.displayPath) + '/'); },
    async lstat(path, options = {}) {
      const full = (options.cwd.endsWith('/') ? options.cwd.slice(0, -1) : options.cwd) + '/' + path;
      return files.has(full) ? { type: files.get(full).type ?? 'file' } : undefined;
    },
    async stat(target) { return files.get(target.displayPath); },
    async writeText(target, content, expected, signal, policy) {
      writes.push({ target: target.displayPath, content, expected, policy });
      if (failWrite) throw failWrite;
      if (signal?.aborted) throw signal.reason;
      const version = 'v' + (writes.length + 1);
      files.set(target.displayPath, { type: 'file', version });
      return { version };
    },
    async deleteFile(target, expected, signal) {
      if (signal?.aborted) throw signal.reason;
      const current = files.get(target.displayPath);
      if (!current || current.version !== expected?.version) throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' });
      files.delete(target.displayPath);
      return { before: null };
    },
    async moveFile(source, destination, options, signal) {
      if (signal?.aborted) throw signal.reason;
      const current = files.get(source.displayPath);
      if (!current || current.version !== options.expectedSource?.version) throw Object.assign(new Error('stale source'), { code: 'FS_STALE_VERSION' });
      if (files.has(destination.displayPath) || options.expectedDestination?.kind !== 'createIfAbsent') {
        throw Object.assign(new Error('destination exists or has no create guard'), { code: 'FS_NOT_OBSERVED' });
      }
      const version = 'moved-' + (writes.length + 1);
      files.set(destination.displayPath, { type: 'file', version });
      files.delete(source.displayPath);
      return { sourceBefore: null, destination: { operation: 'create', version }, sourceDeleted: true };
    },
  };
  const ctx = {
    fs,
    sandboxPolicy: { resolve: ({ session }) => {
      assert.equal(session.id, 'session-1');
      if (failPolicy) throw failPolicy;
      return { mode, workspaceRoot: root };
    } },
  };
  return { ctx, writes, files };
}

test('save capability probe enables only verified writable Session sandboxes', () => {
  const valid = saveContext();
  assert.deepEqual(probeWorkspaceSave(valid.ctx, { id: 'session-1' }), { enabled: true, mode: 'workspace-write', workspaceRoot: '/workspace' });

  const noBackend = saveContext({ sandboxMode: '' });
  assert.equal(probeWorkspaceSave(noBackend.ctx, { id: 'session-1' }).enabled, false);

  const unknownBackend = saveContext({ sandboxMode: 'unconfined' });
  assert.equal(probeWorkspaceSave(unknownBackend.ctx, { id: 'session-1' }).enabled, false);

  const readOnly = saveContext({ mode: 'read-only' });
  const denied = probeWorkspaceSave(readOnly.ctx, { id: 'session-1' });
  assert.equal(denied.enabled, false);
  assert.equal(denied.code, 'FS_SANDBOX_DENIED');

  assert.equal(probeWorkspaceSave(valid.ctx, {}).enabled, false);
});

test('guarded save denies when the Session sandbox policy resolver fails', async () => {
  const failing = saveContext({ failPolicy: new Error('policy unavailable') });
  assert.equal(probeWorkspaceSave(failing.ctx, { id: 'session-1' }).enabled, false);
  await assert.rejects(
    saveWorkspaceFile(failing.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
});

test('guarded save requires a sandbox-enforcing filesystem backend', async () => {
  const { ctx } = saveContext({ sandboxMode: '' });
  await assert.rejects(saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error instanceof GuardedSaveError && error.code === 'FS_SANDBOX_UNAVAILABLE');
});

test('guarded save refuses read-only policy without touching the filesystem', async () => {
  const { ctx, writes } = saveContext({ mode: 'read-only' });
  await assert.rejects(saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED');
  assert.equal(writes.length, 0);
});

test('guarded save rejects traversal, absolute paths and backslash ambiguity', async () => {
  const { ctx } = saveContext();
  for (const path of ['../secret', '/etc/passwd', 'C:/secret', 'folder\\\\secret', 'a//b', './a']) {
    await assert.rejects(saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path, content: 'x', expectedVersion: null }),
      error => error.code === 'FS_INVALID_PATH');
  }
});

test('guarded save rejects final symlinks and targets resolving outside workspace', async () => {
  const linked = saveContext({ files: new Map([['/workspace/link', { type: 'symlink', version: 'v1' }]]) });
  await assert.rejects(saveWorkspaceFile(linked.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'link', content: 'x', expectedVersion: 'v1' }),
    error => error.code === 'FS_SANDBOX_DENIED');

  const outside = saveContext();
  outside.ctx.fs.resolve = async (path, options = {}) => ({ displayPath: path === '/workspace' ? path : '/outside/secret', targetKey: '/outside/secret' });
  await assert.rejects(saveWorkspaceFile(outside.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'secret', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED');
});

test('guarded save creates only when absent and passes the exact Session policy', async () => {
  const { ctx, writes } = saveContext();
  const result = await saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'src/a.ts', content: 'new', expectedVersion: null });
  assert.deepEqual(result, { operation: 'create', version: 'v2' });
  assert.deepEqual(writes[0].expected, { kind: 'createIfAbsent' });
  assert.equal(writes[0].policy.mode, 'workspace-write');
});

test('guarded save maps DSH create races and permission failures', async () => {
  const race = saveContext({ failWrite: Object.assign(new Error('already exists'), { code: 'FS_ALREADY_EXISTS' }) });
  await assert.rejects(
    saveWorkspaceFile(race.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_STALE_VERSION',
  );

  const denied = saveContext({ failWrite: Object.assign(new Error('permission denied'), { code: 'FS_PERMISSION_DENIED' }) });
  await assert.rejects(
    saveWorkspaceFile(denied.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
});

test('guarded save rejects a workspace root that differs from the current Host policy', async () => {
  const { ctx } = saveContext();
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/other-workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_STALE_VERSION',
  );
});

test('guarded save replaces only the observed version and rejects stale versions', async () => {
  const files = new Map([['/workspace/a.ts', { type: 'file', version: 'v1' }]]);
  const { ctx, writes } = saveContext({ files });
  const result = await saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'updated', expectedVersion: 'v1' });
  assert.deepEqual(result, { operation: 'update', version: 'v2' });
  assert.deepEqual(writes[0].expected, { kind: 'replaceIfVersion', version: 'v1' });

  await assert.rejects(saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'stale', expectedVersion: 'v1' }),
    error => error.code === 'FS_STALE_VERSION');
});

test('guarded save preserves DSH stale-version and sandbox errors', async () => {
  const stale = saveContext({ failWrite: Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' }) });
  await assert.rejects(saveWorkspaceFile(stale.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_STALE_VERSION');
  const denied = saveContext({ failWrite: Object.assign(new Error('denied'), { code: 'FS_SANDBOX_DENIED' }) });
  await assert.rejects(saveWorkspaceFile(denied.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED');
});

test('guarded save propagates cancellation before publication', async () => {
  const { ctx, writes } = saveContext();
  const controller = new AbortController();
  controller.abort(new Error('cancelled'));
  await assert.rejects(saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.ts', content: 'x', expectedVersion: null }, controller.signal));
  assert.equal(writes.length, 0);
});

test('guarded save rejects an unverified sandbox backend mode and missing Session identity', async () => {
  const unknown = saveContext({ sandboxMode: 'unconfined' });
  await assert.rejects(saveWorkspaceFile(unknown.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_UNAVAILABLE');

  const valid = saveContext();
  await assert.rejects(saveWorkspaceFile(valid.ctx, {}, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED');
});

test('guarded save rejects intermediate symlinks and non-directory parents before writing', async () => {
  const linked = saveContext({ files: new Map([['/workspace/link', { type: 'symlink' }]]) });
  await assert.rejects(
    saveWorkspaceFile(linked.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'link/secret.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
  assert.equal(linked.writes.length, 0);

  const notDirectory = saveContext({ files: new Map([['/workspace/file', { type: 'file', version: 'v1' }]]) });
  await assert.rejects(
    saveWorkspaceFile(notDirectory.ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'file/child.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_NOT_DIRECTORY',
  );
  assert.equal(notDirectory.writes.length, 0);
});

test('guarded save re-resolves policy immediately before publication', async () => {
  const { ctx, writes } = saveContext();
  let resolves = 0;
  ctx.sandboxPolicy.resolve = () => {
    resolves++;
    return resolves === 1
      ? { mode: 'workspace-write', workspaceRoot: '/workspace' }
      : { mode: 'read-only', workspaceRoot: '/workspace' };
  };
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
  assert.equal(resolves, 2);
  assert.equal(writes.length, 0);
});

test('guarded save rejects a workspace-root policy change during preflight', async () => {
  const { ctx, writes } = saveContext();
  let resolves = 0;
  ctx.sandboxPolicy.resolve = () => {
    resolves++;
    return { mode: 'workspace-write', workspaceRoot: resolves === 1 ? '/workspace' : '/workspace-moved' };
  };
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_STALE_VERSION',
  );
  assert.equal(writes.length, 0);
});

test('guarded save rejects binary content and malformed Unicode', async () => {
  const { ctx, writes } = saveContext();
  for (const content of ['nul' + String.fromCharCode(0) + 'byte', String.fromCharCode(0xd800), String.fromCharCode(0xdc00)]) {
    await assert.rejects(
      saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content, expectedVersion: null }),
      error => error.code === 'FS_INVALID_TEXT',
    );
  }
  assert.equal(writes.length, 0);
});

test('guarded save enforces the UTF-8 byte limit rather than JavaScript character count', async () => {
  const { ctx, writes } = saveContext();
  const overLimit = '界'.repeat(Math.floor(2 * 1024 * 1024 / 3) + 1);
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'large.txt', content: overLimit, expectedVersion: null }),
    error => error.code === 'FS_FILE_TOO_LARGE',
  );
  assert.equal(writes.length, 0);
});

test('guarded save detects a file deleted between read and publication', async () => {
  const files = new Map([['/workspace/a.txt', { type: 'file', version: 'v1' }]]);
  const { ctx, writes } = saveContext({ files });
  ctx.fs.stat = async () => undefined;
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'updated', expectedVersion: 'v1' }),
    error => error.code === 'FS_STALE_VERSION',
  );
  assert.equal(writes.length, 0);
});

test('concurrent create-only saves of the same path publish at most once', async () => {
  const { ctx, files, writes } = saveContext();
  const write = ctx.fs.writeText;
  ctx.fs.writeText = async (target, content, expected, signal, policy) => {
    await new Promise(resolve => setTimeout(resolve, 0));
    if (expected?.kind === 'createIfAbsent' && files.has(target.displayPath)) {
      throw Object.assign(new Error('already exists'), { code: 'FS_ALREADY_EXISTS' });
    }
    return write(target, content, expected, signal, policy);
  };
  const request = { workspaceRoot: '/workspace', path: 'created.txt', content: 'x', expectedVersion: null };
  const results = await Promise.allSettled([
    saveWorkspaceFile(ctx, { id: 'session-1' }, request),
    saveWorkspaceFile(ctx, { id: 'session-1' }, request),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'FS_STALE_VERSION').length, 1);
  assert.equal(writes.length, 1);
});

test('guarded save maps a file disappearing inside the filesystem write to a conflict', async () => {
  const { ctx } = saveContext({ failWrite: Object.assign(new Error('not found'), { code: 'FS_NOT_FOUND' }) });
  const files = new Map([['/workspace/a.txt', { type: 'file', version: 'v1' }]]);
  ctx.fs.stat = async target => files.get(target.displayPath);
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'updated', expectedVersion: 'v1' }),
    error => error.code === 'FS_STALE_VERSION',
  );
});



import { diffLines } from '../dist/client/client/editor/diff.js';
test('CodeMirror diff marks additions and deletions while preserving common lines', () => {
  const before = ['one', 'two', 'three'].join(String.fromCharCode(10));
  const after = ['one', 'TWO', 'three'].join(String.fromCharCode(10));
  assert.deepEqual(diffLines(before, after), [
    { kind: 'same', text: 'one' },
    { kind: 'removed', text: 'two' },
    { kind: 'added', text: 'TWO' },
    { kind: 'same', text: 'three' },
  ]);
});
test('large diffs use a bounded prefix/suffix fallback', () => {
  const before = ['head', 'old', 'tail'].join(String.fromCharCode(10));
  const after = ['head', 'new', 'tail'].join(String.fromCharCode(10));
  assert.deepEqual(diffLines(before, after, 1), [
    { kind: 'same', text: 'head' },
    { kind: 'removed', text: 'old' },
    { kind: 'added', text: 'new' },
    { kind: 'same', text: 'tail' },
  ]);
});

test('sandbox backend remains the final fence for a symlink swapped in after Host preflight', async () => {
  const { ctx, writes } = saveContext();
  ctx.fs.writeText = async () => {
    throw Object.assign(new Error('canonical target escaped after preflight'), { code: 'FS_SANDBOX_DENIED' });
  };
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'folder/file.txt', content: 'x', expectedVersion: null }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
  assert.equal(writes.length, 0);
});

test('concurrent clients updating the same opaque version cannot both publish', async () => {
  const files = new Map([['/workspace/shared.txt', { type: 'file', version: 'v1' }]]);
  const { ctx } = saveContext({ files });
  let latestVersion = 'v1';
  ctx.fs.stat = async target => {
    const current = files.get(target.displayPath);
    return current ? { ...current, version: latestVersion } : undefined;
  };
  ctx.fs.writeText = async (target, content, expected) => {
    await new Promise(resolve => setTimeout(resolve, 0));
    if (expected?.kind !== 'replaceIfVersion' || expected.version !== latestVersion) {
      throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' });
    }
    latestVersion = 'v2';
    files.set(target.displayPath, { type: 'file', version: latestVersion });
    return { version: latestVersion };
  };
  const request = { workspaceRoot: '/workspace', path: 'shared.txt', content: 'client', expectedVersion: 'v1' };
  const results = await Promise.allSettled([
    saveWorkspaceFile(ctx, { id: 'session-1' }, request),
    saveWorkspaceFile(ctx, { id: 'session-1' }, request),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'FS_STALE_VERSION').length, 1);
});

test('guarded save honors cancellation after filesystem inspection but before write', async () => {
  const controller = new AbortController();
  const { ctx, writes } = saveContext();
  ctx.fs.stat = async () => {
    controller.abort(new Error('cancel after stat'));
    return undefined;
  };
  await assert.rejects(
    saveWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', content: 'x', expectedVersion: null }, controller.signal),
  );
  assert.equal(writes.length, 0);
});

test('guarded rename uses source version and destination create-only guard', async () => {
  const files = new Map([['/workspace/old.txt', { type: 'file', version: 'v1' }]]);
  const { ctx } = saveContext({ files });
  const result = await renameWorkspaceFile(ctx, { id: 'session-1' }, {
    workspaceRoot: '/workspace', path: 'old.txt', destinationPath: 'new.txt', expectedVersion: 'v1',
  });
  assert.deepEqual(result, { version: 'moved-1', sourceDeleted: true });
  assert.equal(files.has('/workspace/old.txt'), false);
  assert.equal(files.get('/workspace/new.txt').version, 'moved-1');
  await assert.rejects(
    renameWorkspaceFile(ctx, { id: 'session-1' }, {
      workspaceRoot: '/workspace', path: 'new.txt', destinationPath: 'older.txt', expectedVersion: 'v1',
    }),
    error => error.code === 'FS_STALE_VERSION',
  );
});

test('guarded rename rejects traversal, symlink parents and existing destinations', async () => {
  const linked = saveContext({ files: new Map([
    ['/workspace/link', { type: 'symlink' }],
    ['/workspace/a.txt', { type: 'file', version: 'v1' }],
  ]) });
  await assert.rejects(
    renameWorkspaceFile(linked.ctx, { id: 'session-1' }, {
      workspaceRoot: '/workspace', path: 'a.txt', destinationPath: 'link/new.txt', expectedVersion: 'v1',
    }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );

  const existing = saveContext({ files: new Map([
    ['/workspace/a.txt', { type: 'file', version: 'v1' }],
    ['/workspace/b.txt', { type: 'file', version: 'v2' }],
  ]) });
  await assert.rejects(
    renameWorkspaceFile(existing.ctx, { id: 'session-1' }, {
      workspaceRoot: '/workspace', path: 'a.txt', destinationPath: 'b.txt', expectedVersion: 'v1',
    }),
    error => error.code === 'FS_STALE_VERSION',
  );
  await assert.rejects(
    renameWorkspaceFile(existing.ctx, { id: 'session-1' }, {
      workspaceRoot: '/workspace', path: 'a.txt', destinationPath: '../outside.txt', expectedVersion: 'v1',
    }),
    error => error.code === 'FS_INVALID_PATH',
  );
});

test('guarded delete requires the observed version and rechecks the Session policy', async () => {
  const files = new Map([['/workspace/a.txt', { type: 'file', version: 'v1' }]]);
  const { ctx } = saveContext({ files });
  await assert.rejects(
    deleteWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', expectedVersion: 'stale' }),
    error => error.code === 'FS_STALE_VERSION',
  );
  assert.equal(files.has('/workspace/a.txt'), true);

  const result = await deleteWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'a.txt', expectedVersion: 'v1' });
  assert.deepEqual(result, { deleted: true });
  assert.equal(files.has('/workspace/a.txt'), false);
});

test('guarded delete does not follow a symbolic link', async () => {
  const { ctx } = saveContext({ files: new Map([['/workspace/link', { type: 'symlink', version: 'v1' }]]) });
  await assert.rejects(
    deleteWorkspaceFile(ctx, { id: 'session-1' }, { workspaceRoot: '/workspace', path: 'link', expectedVersion: 'v1' }),
    error => error.code === 'FS_SANDBOX_DENIED',
  );
});



import { localDraftKey } from '../dist/client/client/editor/drafts.js';
test('local draft identity is isolated by Session, workspace and path', () => {
  const first = localDraftKey('session-a', '/workspace', 'src/app.ts');
  assert.equal(first, localDraftKey('session-a', '/workspace', 'src/app.ts'));
  assert.notEqual(first, localDraftKey('session-b', '/workspace', 'src/app.ts'));
  assert.notEqual(first, localDraftKey('session-a', '/workspace-other', 'src/app.ts'));
  assert.notEqual(first, localDraftKey('session-a', '/workspace', 'src/other.ts'));
});

for (const nextPolicy of [
  { mode: 'future-mode', workspaceRoot: '/workspace' },
  { mode: 'read-only', workspaceRoot: '/workspace' },
  { mode: 'workspace-write', workspaceRoot: '/other-workspace' },
]) {
  test('guarded rename fails closed when the Session policy changes before move', async () => {
    const files = new Map([['/workspace/a.txt', { type: 'file', version: 'v1' }]]);
    const { ctx } = saveContext({ files });
    let calls = 0;
    ctx.sandboxPolicy.resolve = ({ session }) => {
      assert.equal(session.id, 'session-1');
      calls++;
      return calls === 1 ? { mode: 'workspace-write', workspaceRoot: '/workspace' } : nextPolicy;
    };
    await assert.rejects(
      renameWorkspaceFile(ctx, { id: 'session-1' }, {
        workspaceRoot: '/workspace', path: 'a.txt', destinationPath: 'b.txt', expectedVersion: 'v1',
      }),
      error => error.code === (nextPolicy.mode === 'workspace-write' ? 'FS_STALE_VERSION' : 'FS_SANDBOX_DENIED'),
    );
    assert.equal(files.has('/workspace/a.txt'), true);
    assert.equal(files.has('/workspace/b.txt'), false);
    assert.equal(calls, 2);
  });

  test('guarded delete fails closed when the Session policy changes before unlink', async () => {
    const files = new Map([['/workspace/a.txt', { type: 'file', version: 'v1' }]]);
    const { ctx } = saveContext({ files });
    let calls = 0;
    ctx.sandboxPolicy.resolve = ({ session }) => {
      assert.equal(session.id, 'session-1');
      calls++;
      return calls === 1 ? { mode: 'workspace-write', workspaceRoot: '/workspace' } : nextPolicy;
    };
    await assert.rejects(
      deleteWorkspaceFile(ctx, { id: 'session-1' }, {
        workspaceRoot: '/workspace', path: 'a.txt', expectedVersion: 'v1',
      }),
      error => error.code === (nextPolicy.mode === 'workspace-write' ? 'FS_STALE_VERSION' : 'FS_SANDBOX_DENIED'),
    );
    assert.equal(files.has('/workspace/a.txt'), true);
    assert.equal(calls, 2);
  });
}


test('bounded workspace content search finds nested text matches with line numbers', async () => {
  const tree = new Map([
    ['/work', { entries: [{ name: 'src', type: 'directory' }, { name: 'README.md', type: 'file', size: 18 }], truncated: false }],
    ['/work/src', { entries: [{ name: 'app.ts', type: 'file', size: 24 }], truncated: false }],
  ]);
  const content = new Map([
    ['/work/README.md', 'Welcome\nNo match\n'],
    ['/work/src/app.ts', 'const value = 1;\nneedle();\n'],
  ]);
  const result = await searchWorkspaceContent('/work', 'NEEDLE',
    async path => tree.get(path),
    async (path, offset, limit) => {
      const lines = content.get(path).split('\n');
      const text = lines.slice(offset, offset + limit).join('\n') + (offset + limit >= lines.length ? '' : '\n');
      return { version: 'v1', offset, text, lines: Math.max(0, Math.min(limit, lines.length - offset)), eof: offset + limit >= lines.length };
    });
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].relativePath, 'src/app.ts');
  assert.equal(result.matches[0].line, 2);
  assert.equal(result.matches[0].preview, 'needle();');
  assert.equal(result.truncated, false);
});

test('workspace content search skips known oversized files and reports truncation', async () => {
  let reads = 0;
  const result = await searchWorkspaceContent('/work', 'x',
    async () => ({ entries: [{ name: 'large.txt', type: 'file', size: 2 * 1024 * 1024 }], truncated: false }),
    async () => { reads++; throw new Error('oversized file must not be read'); });
  assert.equal(reads, 0);
  assert.equal(result.filesRead, 0);
  assert.equal(result.truncated, true);
});

test('workspace content search enforces file and total byte limits', async () => {
  let reads = 0;
  const result = await searchWorkspaceContent('/work', 'absent',
    async () => ({ entries: [{ name: 'a.txt', type: 'file' }, { name: 'b.txt', type: 'file' }], truncated: false }),
    async (path, offset) => {
      reads++;
      return { version: 'v1', offset, text: 'x'.repeat(700000), lines: 1, eof: true };
    }, undefined, { maxFileBytes: 800000, maxTotalBytes: 1000000 });
  assert.equal(result.bytesRead, 700000);
  assert.equal(result.truncated, true);
  assert.ok(reads <= 2);
});

test('workspace content search rejects non-progressing pages instead of looping', async () => {
  const result = await searchWorkspaceContent('/work', 'needle',
    async () => ({ entries: [{ name: 'a.txt', type: 'file' }], truncated: false }),
    async (_path, offset) => ({ version: 'v1', offset, text: '', lines: 0, eof: false }));
  assert.equal(result.matches.length, 0);
  assert.equal(result.truncated, true);
});

test('workspace content search aborts between directory and file operations', async () => {
  const controller = new AbortController();
  await assert.rejects(searchWorkspaceContent('/work', 'needle',
    async () => ({ entries: [{ name: 'a.txt', type: 'file' }], truncated: false }),
    async () => { controller.abort(); throw new Error('aborted'); }, controller.signal));
});


test('workspace content search skips NUL-marked binary files without reporting a false truncation', async () => {
  const result = await searchWorkspaceContent('/work', 'needle',
    async () => ({ entries: [{ name: 'image.bin', type: 'file' }], truncated: false }),
    async (_path, offset) => ({ version: 'v1', offset, text: 'binary' + String.fromCharCode(0) + 'data', lines: 1, eof: true }));
  assert.equal(result.matches.length, 0);
  assert.equal(result.truncated, false);
});

test('workspace content search detects a file version change between pages', async () => {
  const result = await searchWorkspaceContent('/work', 'needle',
    async () => ({ entries: [{ name: 'changing.txt', type: 'file' }], truncated: false }),
    async (_path, offset) => offset === 0
      ? { version: 'v1', offset, text: 'first\\n', lines: 1, eof: false }
      : { version: 'v2', offset, text: 'needle', lines: 1, eof: true });
  assert.equal(result.matches.length, 0);
  assert.equal(result.truncated, true);
});

import {EditorState} from '@codemirror/state';
import {javascript} from '@codemirror/lang-javascript';
import {json} from '@codemirror/lang-json';
import {java} from '@codemirror/lang-java';
import {go} from '@codemirror/lang-go';
import {rust} from '@codemirror/lang-rust';
import {yaml} from '@codemirror/lang-yaml';
import {collectSyntaxDiagnostics} from '../dist/client/client/editor/diagnostics.js';
test('Problems extracts JavaScript and TypeScript parser error nodes with source locations',()=>{
  const state=EditorState.create({doc:'const = ;',extensions:[javascript({typescript:true})]});
  const diagnostics=collectSyntaxDiagnostics(state);
  assert.ok(diagnostics.length>0);
  assert.equal(diagnostics[0].line,1);
  assert.ok(diagnostics[0].column>0);
});
test('Problems extracts JSON parser error nodes',()=>{
  const state=EditorState.create({doc:'{"value":}',extensions:[json()]});
  const diagnostics=collectSyntaxDiagnostics(state);
  assert.ok(diagnostics.length>0);
  assert.equal(diagnostics[0].line,1);
});

import {SessionTerminalRegistry} from '../dist/client/client/terminal-instance.js';
test('terminal identity remains stable per Session and changes only after rotation',()=>{
  let sequence=0;
  const registry=new SessionTerminalRegistry(()=> 'terminal-'+(++sequence));
  const a=registry.current('session-a');
  assert.equal(registry.current('session-a'),a);
  assert.equal(registry.current('session-b'),'terminal-2');
  const next=registry.rotate('session-a');
  assert.equal(next,'terminal-3');
  assert.notEqual(next,a);
  assert.equal(registry.current('session-a'),next);
  assert.equal(registry.current('session-b'),'terminal-2');
});

test('Problems extracts Java, Go, Rust and YAML parser errors',()=>{
  const samples=[
    {source:'class Main { void run( { } }',extension:java()},
    {source:'package main\\nfunc main( {\\n}',extension:go()},
    {source:'fn main( { }',extension:rust()},
    {source:'items: [one, two',extension:yaml()},
  ];
  for(const sample of samples){
    const diagnostics=collectSyntaxDiagnostics(EditorState.create({doc:sample.source,extensions:[sample.extension]}));
    assert.ok(diagnostics.length>0,'expected parser errors for source: '+sample.source);
    assert.ok(diagnostics[0].line>=1);
    assert.ok(diagnostics[0].column>=1);
  }
});
