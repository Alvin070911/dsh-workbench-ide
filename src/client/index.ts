import{PLUGIN_ID,PROTOCOL_VERSION,RPC_CHANNEL}from'../shared/protocol.js';
import{TYPERT_REMOTE}from'dsh-workbench-ide/remote';
import{SaveCoordinator}from'./save.js';
import{LayoutStateMachine}from'./state/layout.js';
import{ApprovalQueue}from'./approval.js';
import{appendPage,childPath,sortWorkspaceEntries,unwrapRemote,sameWorkspaceRoot,workspaceRelativePath,type WorkspaceEntry,type WorkspaceListing,type WorkspacePage}from'./workspace.js';
import workbenchCss from'./styles/workbench.css';

export const name=PLUGIN_ID;
export const inject=['remote','sessions','slots','remote:workspaceFiles'];

export async function apply(ctx:any):Promise<()=>Promise<void>>{
 const unmountMountedRemote=await ctx.remote.$mount(TYPERT_REMOTE);
 let remoteMounted=true;
 const unmountSaveRemote=async()=>{if(!remoteMounted)return;remoteMounted=false;await unmountMountedRemote();};
 ctx.effect?.(()=>unmountSaveRemote);
 const state=new LayoutStateMachine();
 let approvalPanel:HTMLElement|undefined;
 const queue=new ApprovalQueue(()=>renderApprovals());
 const ensureApprovalPanel=(parent?:HTMLElement)=>{if(approvalPanel||typeof document==='undefined')return;if(!document.getElementById('dsh-workbench-ide-style')){const style=document.createElement('style');style.id='dsh-workbench-ide-style';style.textContent=workbenchCss;document.head.append(style);}const panel=document.createElement('section');panel.className='dsh-wb-approvals';panel.setAttribute('aria-live','polite');panel.setAttribute('aria-label','Pending approvals');panel.hidden=true;(document.body??parent)?.append(panel);approvalPanel=panel;};
 const renderApprovals=()=>{
  if(!approvalPanel)return;
  approvalPanel.replaceChildren();
  const pending=queue.pending;
  if(!pending.length){approvalPanel.hidden=true;return;}
  approvalPanel.hidden=false;
  const heading=document.createElement('h3');heading.textContent='Approval required';approvalPanel.append(heading);
  for(const item of pending){
   const card=document.createElement('article');card.className='dsh-wb-approval-card';
   const title=document.createElement('strong');title.textContent=item.toolName||'Tool action';card.append(title);
   const session=document.createElement('small');session.textContent='Session: '+item.sessionId;card.append(session);
   if(item.callId){const call=document.createElement('small');call.textContent='Call: '+item.callId;card.append(call);}
   if(item.reason){const detail=document.createElement('p');detail.textContent=item.reason;card.append(detail);}
   const actions=document.createElement('div');actions.className='dsh-wb-approval-actions';
   const allow=document.createElement('button');allow.type='button';allow.textContent='Allow once';allow.addEventListener('click',()=>queue.decide(item.id,'allowed-once'));
   const reject=document.createElement('button');reject.type='button';reject.textContent='Reject';reject.addEventListener('click',()=>queue.decide(item.id,'rejected'));
   actions.append(allow,reject);card.append(actions);approvalPanel.append(card);
  }
 };
 if(typeof document!=='undefined')ensureApprovalPanel();
 const stopApproval=ctx.remote?.$on?.('approval/request',function(this:unknown,request:any,next:()=>Promise<'allowed-once'|'rejected'|'cancelled'>){
  const sessionId=ctx.sessions?.scopeOf?.(this);
  if(typeof sessionId!=='string')return next();
  return queue.ask(request,sessionId);
 });
 ctx.effect?.(()=>{queue.dispose();if(typeof stopApproval==='function')stopApproval();approvalPanel?.remove();approvalPanel=undefined;});

 const mount=(root:HTMLElement)=>{
  if(!document.getElementById('dsh-workbench-ide-style')){const style=document.createElement('style');style.id='dsh-workbench-ide-style';style.textContent=workbenchCss;document.head.append(style);}
  root.innerHTML=`<section class="dsh-wb" data-mode="ide"><header><strong>DSH Workbench IDE</strong><nav><button data-mode="agent">Agent</button><button data-mode="ide">IDE</button></nav></header><div class="dsh-wb-body"><aside class="dsh-wb-explorer"><div class="dsh-wb-explorer-head"><strong>Explorer</strong><select aria-label="Session"></select></div><div class="dsh-wb-tree-status" aria-live="polite">Choose a session.</div><div class="dsh-wb-tree" role="tree"></div></aside><main><div class="dsh-wb-tabs">Welcome</div><div class="dsh-wb-file-toolbar"><span class="dsh-wb-file-path">Select a file</span><button class="dsh-wb-save" type="button" disabled>Save</button><span class="dsh-wb-save-state">Open a file to edit</span></div><div class="dsh-wb-editor"><textarea class="dsh-wb-file-content" aria-label="File editor" spellcheck="false" readonly>Select a file from the workspace.</textarea></div></main><aside class="dsh-wb-chat">Chat</aside></div><footer><button>Terminal</button><button>Problems</button><span class="dsh-wb-status">Connecting…</span></footer></section>`;
  ensureApprovalPanel(root);renderApprovals();
  root.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach(b=>b.addEventListener('click',()=>{const mode=b.dataset.mode as 'agent'|'ide';state.switch(mode,{mode:state.currentMode,explorerWidth:240,chatWidth:320,bottomHeight:180,openTabs:[],activeFile:null,explorerExpanded:true,bottomPanel:null,timestamp:Date.now()});const app=root.querySelector<HTMLElement>('.dsh-wb');if(app)app.dataset.mode=mode;}));
  const status=root.querySelector<HTMLElement>('.dsh-wb-status');
  const request={pluginId:PLUGIN_ID,protocolVersion:PROTOCOL_VERSION,clientBuild:'0.1.0-alpha.1'};
  fetch(RPC_CHANNEL,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(request)}).then(async response=>{if(!response.ok)throw new Error('handshake HTTP '+response.status);return response.json();}).then((r:any)=>{if(status)status.textContent=r?.compatible?'Connected':'Protocol mismatch — native view available';}).catch(()=>{if(status)status.textContent='Host unavailable — read-only fallback';});

  const sessionSelect=root.querySelector<HTMLSelectElement>('.dsh-wb-explorer-head select')!;
  const tree=root.querySelector<HTMLElement>('.dsh-wb-tree')!;
  const treeStatus=root.querySelector<HTMLElement>('.dsh-wb-tree-status')!;
  const filePath=root.querySelector<HTMLElement>('.dsh-wb-file-path')!;
  const editor=root.querySelector<HTMLElement>('.dsh-wb-editor')!;
  const saveButton=root.querySelector<HTMLButtonElement>('.dsh-wb-save')!;
  const saveState=root.querySelector<HTMLElement>('.dsh-wb-save-state')!;
  const saveCoordinator=new SaveCoordinator({save:async(request,signal)=>unwrapRemote(await ctx.remote.workspaceSave.save(request.sessionId,{workspaceRoot:request.workspaceRoot,path:request.path,content:request.content,expectedVersion:request.expectedVersion},signal))},state=>{
   saveButton.disabled=state.status!=='dirty'&&state.status!=='error';
   saveState.textContent=state.status==='empty'?'Open a file to edit':state.status==='clean'?'Saved':state.status==='dirty'?'Unsaved changes':state.status==='saving'?'Saving…':state.status==='conflict'?'Conflict · reload before saving':'Save failed: '+state.message;
  });
  ctx.effect?.(()=>()=>saveCoordinator.dispose());
  saveButton.addEventListener('click',()=>void saveCoordinator.save());
  root.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();void saveCoordinator.save();}});
  let activeSessionId:string|undefined;
  let workspaceRoot:string|undefined;
  let selectedFile:string|undefined;
  let loadedText='';
  let loadedVersion:string|undefined;
  let nextOffset=0;
  let atEof=true;
  let generation=0;
  const expanded=new Set<string>();
  const listings=new Map<string,{loading:boolean;value?:WorkspaceListing;error?:string}>();
  const requests=new Set<AbortController>();
  let readController:AbortController|undefined;
  const abortRequests=()=>{for(const controller of requests)controller.abort();requests.clear();readController?.abort();readController=undefined;};
  const track=()=>{const controller=new AbortController();requests.add(controller);return controller;};
  const showError=(message:string)=>{treeStatus.textContent=message;};
  const loadDirectory=async(path:string,sessionId:string,token:number)=>{
   const current=listings.get(path);if(current?.loading||current?.value)return;
   listings.set(path,{loading:true});renderTree();
   const controller=track();
   try{
    const value=unwrapRemote<WorkspaceListing>(await ctx.remote.workspaceFiles.list(sessionId,{path},controller.signal));
    if(controller.signal.aborted||token!==generation)return;
    listings.set(path,{loading:false,value});renderTree();
   }catch(error){if(controller.signal.aborted||token!==generation)return;listings.set(path,{loading:false,error:error instanceof Error?error.message:String(error)});renderTree();}
   finally{requests.delete(controller);}
  };
  const hasUnsaved=()=>['dirty','saving','conflict','error'].includes(saveCoordinator.state.status);
  const mayLeaveFile=()=>!hasUnsaved()||window.confirm('Discard the unsaved changes in the current file?');
  const openFile=async(path:string,append=false)=>{
   if(!activeSessionId)return;
   if(!append&&hasUnsaved()&&!mayLeaveFile())return;
   if(!append){saveCoordinator.clear();saveButton.disabled=true;saveState.textContent='Loading file…';loadedVersion=undefined;}
   readController?.abort();
   const controller=track();readController=controller;
   const sessionId=activeSessionId;const token=generation;
   if(!append){selectedFile=path;loadedText='';nextOffset=0;atEof=false;filePath.textContent=path;}
   const pre=editor.querySelector<HTMLTextAreaElement>('.dsh-wb-file-content')!;
   pre.value=append?loadedText:'Loading file…';pre.readOnly=true;
   try{
    const page=unwrapRemote<WorkspacePage>(await ctx.remote.workspaceFiles.read(sessionId,{path},{offset:nextOffset,limit:200},controller.signal));
    if(controller.signal.aborted||token!==generation||selectedFile!==path)return;
    if(typeof page.version!=='string'||!page.version){atEof=true;saveState.textContent='File version unavailable · editing disabled';saveButton.disabled=true;pre.value='This DSH file provider did not return a version token. The file remains read-only.';return;}
    if(append&&loadedVersion!==page.version){atEof=true;loadedVersion=undefined;saveState.textContent='File changed while loading · reopen to edit';saveButton.disabled=true;pre.value='The file changed while it was being read. Reopen it before editing.';return;}
    if(!append)loadedVersion=page.version;
    loadedText=appendPage(loadedText,page);nextOffset=page.offset+page.lines;atEof=page.eof;
    renderFileContent();
    if(atEof&&loadedVersion&&workspaceRoot){
     const editorInput=editor.querySelector<HTMLTextAreaElement>('.dsh-wb-file-content');
     try{
      const capability=unwrapRemote<{enabled:boolean;reason?:string;workspaceRoot?:string}>(await ctx.remote.workspaceSave.probe(sessionId,controller.signal));
      if(controller.signal.aborted||token!==generation||selectedFile!==path)return;
      if(!capability.enabled||!capability.workspaceRoot||!sameWorkspaceRoot(capability.workspaceRoot,workspaceRoot)){saveButton.disabled=true;saveState.textContent=!capability.enabled?(capability.reason??'Safe editing is unavailable for this Session.'):'The Session workspace changed; reopen the file before editing.';if(editorInput)editorInput.readOnly=true;return;}
      saveCoordinator.load({sessionId,workspaceRoot:capability.workspaceRoot,path:workspaceRelativePath(workspaceRoot,path),content:loadedText,version:loadedVersion});
      if(editorInput)editorInput.readOnly=false;
     }catch(capabilityError){
      if(controller.signal.aborted||token!==generation)return;
      saveButton.disabled=true;saveState.textContent='Safe editing unavailable: '+(capabilityError instanceof Error?capabilityError.message:String(capabilityError));if(editorInput)editorInput.readOnly=true;
     }
    }
   }catch(error){if(controller.signal.aborted||token!==generation)return;pre.value=(append?loadedText+'\n\n':'')+'Read failed: '+(error instanceof Error?error.message:String(error));}
   finally{requests.delete(controller);if(readController===controller)readController=undefined;}
  };
  const renderFileContent=()=>{
   editor.replaceChildren();
   const pre=document.createElement('textarea');pre.className='dsh-wb-file-content';pre.setAttribute('aria-label','File editor');pre.spellcheck=false;pre.value=loadedText;pre.readOnly=true;pre.addEventListener('input',()=>saveCoordinator.edit(pre.value));editor.append(pre);
   if(!atEof&&selectedFile){const more=document.createElement('button');more.type='button';more.textContent='Load next 200 lines';more.addEventListener('click',()=>void openFile(selectedFile!,true));editor.append(more);}
  };
  const renderTree=()=>{
   tree.replaceChildren();
   if(!workspaceRoot)return;
   const draw=(path:string,depth:number)=>{
    const state=listings.get(path);
    if(!state){return;}
    if(state.loading){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent='Loading…';line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);return;}
    if(state.error){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent='Unable to list: '+state.error;line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);return;}
    const entries=sortWorkspaceEntries(state.value?.entries??[]);
    if(entries.length===0){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent='Empty directory';line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);}
    for(const entry of entries){
     const child=childPath(path,entry.name);
     if(entry.type==='other'){const line=document.createElement('span');line.className='dsh-wb-tree-other';line.textContent=entry.name+' (unsupported)';line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);continue;}
     const button=document.createElement('button');button.type='button';button.className='dsh-wb-tree-entry';button.style.paddingLeft=(depth*14+8)+'px';
     if(entry.type==='directory'){
      const isOpen=expanded.has(child);button.setAttribute('aria-expanded',String(isOpen));button.textContent=(isOpen?'▾ ':'▸ ')+entry.name;
      button.addEventListener('click',()=>{if(isOpen)expanded.delete(child);else{expanded.add(child);void loadDirectory(child,activeSessionId!,generation);}renderTree();});
     }else{button.textContent='▧ '+entry.name;button.addEventListener('click',()=>void openFile(child));}
     tree.append(button);
     if(entry.type==='directory'&&expanded.has(child))draw(child,depth+1);
    }
    if(state.value?.truncated){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent='Directory listing truncated by Host limit.';line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);}
   };
   draw(workspaceRoot,0);
  };
  const activateSession=(id:string|undefined)=>{
   if(id!==activeSessionId&&!mayLeaveFile()){sessionSelect.value=activeSessionId??'';return;}
   saveCoordinator.clear();
   generation++;abortRequests();activeSessionId=id;selectedFile=undefined;loadedText='';expanded.clear();listings.clear();tree.replaceChildren();filePath.textContent='Select a file';
   const row=id?ctx.sessions.list.getSnapshot().byId[id]:undefined;
   workspaceRoot=typeof row?.cwd==='string'&&row.cwd.length?row.cwd:undefined;
   if(!id){showError('No sessions available.');return;}
   if(!workspaceRoot){showError('This session has no working directory.');return;}
   showError(workspaceRoot);void loadDirectory(workspaceRoot,id,generation);
   editor.innerHTML='<textarea class="dsh-wb-file-content" aria-label="File editor" spellcheck="false" readonly>Select a file from the workspace.</textarea>';saveButton.disabled=true;saveState.textContent='Open a file to edit';
  };
  const renderSessions=()=>{
   const snapshot=ctx.sessions.list.getSnapshot();
   const previous=activeSessionId;
   sessionSelect.replaceChildren();
   for(const id of snapshot.ids){const row=snapshot.byId[id];if(!row)continue;const option=document.createElement('option');option.value=id;option.textContent=row.displayTitle||id;sessionSelect.append(option);}
   const next=previous&&snapshot.byId[previous]?previous:snapshot.ids[0];
   sessionSelect.value=next??'';
   if(next!==activeSessionId)activateSession(next);
   if(!next){activeSessionId=undefined;workspaceRoot=undefined;showError(snapshot.phase==='loading'?'Loading sessions…':'No sessions available.');}
  };
  sessionSelect.addEventListener('change',()=>activateSession(sessionSelect.value||undefined));
  renderSessions();
  const stopSessions=ctx.sessions.list.subscribe(renderSessions);
  ctx.effect?.(()=>()=>{stopSessions();abortRequests();});
  saveState.title='Guarded writes use the Host-resolved DSH Session, sandbox policy, and optimistic filesystem version.';
 };
 const slots=ctx.slots;
 if(slots?.register){const dispose=slots.register('workbench.main',mount);if(typeof dispose==='function')ctx.effect?.(()=>{dispose();});}
 else if(typeof document!=='undefined'){const root=document.createElement('div');root.id='dsh-workbench-ide-root';document.body.append(root);mount(root);ctx.effect?.(()=>()=>{root.remove();});}
 return unmountSaveRemote;
}
export default apply;
