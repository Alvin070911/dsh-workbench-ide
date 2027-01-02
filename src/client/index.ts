import{PLUGIN_ID,PROTOCOL_VERSION,RPC_CHANNEL}from'../shared/protocol.js';
import{TYPERT_REMOTE}from'dsh-workbench-ide/remote';
import{SaveCoordinator,type SaveState}from'./save.js';
import{createEditor}from'./editor/adapter.js';
import{diffLines}from'./editor/diff.js';
import{LocalDraftStore,localDraftKey,type LocalDraft}from'./editor/drafts.js';
import{LayoutStateMachine}from'./state/layout.js';
import{WorkspacePreferenceStore,defaultWorkspacePreferences}from'./state/preferences.js';
import{translate,type Locale}from'../shared/i18n/index.js';
import{ApprovalQueue}from'./approval.js';
import{appendPage,childPath,sortWorkspaceEntries,unwrapRemote,sameWorkspaceRoot,workspaceRelativePath,searchWorkspaceNames as findWorkspaceNames,searchWorkspaceContent as findWorkspaceContent,type WorkspaceEntry,type WorkspaceListing,type WorkspacePage}from'./workspace.js';
import workbenchCss from'./styles/workbench.css';
import {Terminal} from'@xterm/xterm';
import {FitAddon} from'@xterm/addon-fit';
import xtermCss from'@xterm/xterm/css/xterm.css';
import {observeImeCommits} from'./terminal-ime.js';
import {SessionTerminalRegistry} from'./terminal-instance.js';

export const name=PLUGIN_ID;
export const inject=['remote','sessions','slots','remote:workspaceFiles','webTerminals'];

export async function apply(ctx:any):Promise<()=>Promise<void>>{
 const unmountMountedRemote=await ctx.remote.$mount(TYPERT_REMOTE);
 let remoteMounted=true;
 const unmountSaveRemote=async()=>{if(!remoteMounted)return;remoteMounted=false;await unmountMountedRemote();};
 ctx.effect?.(()=>unmountSaveRemote);
 const state=new LayoutStateMachine();
 let approvalPanel:HTMLElement|undefined;
 let currentLocale:Locale='en';
 const queue=new ApprovalQueue(()=>renderApprovals());
 const ensureApprovalPanel=(parent?:HTMLElement)=>{if(approvalPanel||typeof document==='undefined')return;if(!document.getElementById('dsh-workbench-ide-style')){const style=document.createElement('style');style.id='dsh-workbench-ide-style';style.textContent=workbenchCss;document.head.append(style);}const panel=document.createElement('section');panel.className='dsh-wb-approvals';panel.setAttribute('aria-live','polite');panel.setAttribute('aria-label','Pending approvals');panel.hidden=true;(document.body??parent)?.append(panel);approvalPanel=panel;};
 const renderApprovals=()=>{
  if(!approvalPanel)return;
  approvalPanel.replaceChildren();
  const pending=queue.pending;
  if(!pending.length){approvalPanel.hidden=true;return;}
  approvalPanel.hidden=false;
  const heading=document.createElement('h3');heading.textContent=translate(currentLocale,'approvalRequired');approvalPanel.append(heading);
  for(const item of pending){
   const card=document.createElement('article');card.className='dsh-wb-approval-card';
   const title=document.createElement('strong');title.textContent=item.toolName||'Tool action';card.append(title);
   const session=document.createElement('small');session.textContent=translate(currentLocale,'pendingSession')+item.sessionId;card.append(session);
   if(item.callId){const call=document.createElement('small');call.textContent=translate(currentLocale,'pendingCall')+item.callId;card.append(call);}
   if(item.reason){const detail=document.createElement('p');detail.textContent=item.reason;card.append(detail);}
   const actions=document.createElement('div');actions.className='dsh-wb-approval-actions';
   const allow=document.createElement('button');allow.type='button';allow.textContent=translate(currentLocale,'allowOnce');allow.addEventListener('click',()=>queue.decide(item.id,'allowed-once'));
   const reject=document.createElement('button');reject.type='button';reject.textContent=translate(currentLocale,'reject');reject.addEventListener('click',()=>queue.decide(item.id,'rejected'));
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
  root.innerHTML=`<section class="dsh-wb" data-mode="ide"><header><strong class="dsh-wb-title">DSH Workbench IDE</strong><nav><button data-mode="agent" class="dsh-wb-mode-agent">Agent</button><button data-mode="ide" class="dsh-wb-mode-ide">IDE</button><button type="button" class="dsh-wb-open-settings">Settings</button></nav></header><dialog class="dsh-wb-settings-dialog" aria-labelledby="dsh-wb-settings-title"><form method="dialog"><div class="dsh-wb-settings-head"><strong id="dsh-wb-settings-title">Workbench settings</strong><button type="submit" aria-label="Close settings">×</button></div><div class="dsh-wb-settings-grid"><label class="dsh-wb-setting">Theme<select class="dsh-wb-theme" aria-label="Theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label class="dsh-wb-setting">Language<select class="dsh-wb-locale" aria-label="Language"><option value="en">English</option><option value="zh-CN">简体中文</option></select></label><label class="dsh-wb-setting">Explorer width<input class="dsh-wb-explorer-width" type="range" min="180" max="520" value="260" aria-label="Explorer width"></label><label class="dsh-wb-setting">Chat width<input class="dsh-wb-chat-width" type="range" min="180" max="520" value="220" aria-label="Chat width"></label><label class="dsh-wb-setting">Bottom panel height<input class="dsh-wb-bottom-height" type="range" min="80" max="480" value="120" aria-label="Bottom panel height"></label><label class="dsh-wb-setting">Editor font size<input class="dsh-wb-font-size" type="range" min="10" max="24" value="13" aria-label="Editor font size"></label><label class="dsh-wb-setting dsh-wb-setting-check"><input class="dsh-wb-line-wrap" type="checkbox"><span>Wrap lines</span></label><label class="dsh-wb-setting dsh-wb-setting-check"><input class="dsh-wb-drafts-enabled" type="checkbox"><span>Local drafts</span></label></div></form></dialog><div class="dsh-wb-body"><aside class="dsh-wb-explorer"><div class="dsh-wb-explorer-head"><strong class="dsh-wb-explorer-label">Explorer</strong><select aria-label="Session"></select><button class="dsh-wb-refresh" type="button" title="Refresh workspace">↻</button></div><div class="dsh-wb-search-row"><select class="dsh-wb-search-mode" aria-label="Workspace search mode"><option value="name">Names</option><option value="content">Content</option></select><input class="dsh-wb-tree-search" type="search" aria-label="Filter current directory" placeholder="Filter current directory…"><button class="dsh-wb-workspace-search" type="button">Search workspace</button></div><div class="dsh-wb-tree-status" aria-live="polite">Choose a session.</div><div class="dsh-wb-tree" role="tree"></div></aside><main><div class="dsh-wb-tabs" role="tablist" aria-label="Open files"></div><div class="dsh-wb-file-toolbar"><span class="dsh-wb-file-path">Select a file</span><div class="dsh-wb-editor-actions"><button type="button" data-editor-action="restore-draft" hidden>Restore draft</button><button type="button" data-editor-action="new-file" title="Create a guarded workspace file">New</button><button type="button" data-editor-action="rename" title="Rename the clean active file">Rename</button><button type="button" data-editor-action="delete" title="Delete the clean active file">Delete</button><button type="button" data-editor-action="undo" title="Undo">Undo</button><button type="button" data-editor-action="redo" title="Redo">Redo</button><button type="button" data-editor-action="wrap" title="Toggle line wrapping">Wrap</button><button type="button" data-editor-action="font-down" title="Decrease font size">A−</button><button type="button" data-editor-action="font-up" title="Increase font size">A+</button><button type="button" data-editor-action="diff" title="Show text diff">Diff</button><button class="dsh-wb-save" type="button" disabled>Save</button></div><span class="dsh-wb-save-state">Open a file to edit</span></div><div class="dsh-wb-editor"><div class="dsh-wb-editor-placeholder">Select a file from the workspace.</div></div></main><aside class="dsh-wb-chat">Chat</aside></div><section class="dsh-wb-bottom-panel" hidden><div class="dsh-wb-bottom-tabs"><button type="button" data-bottom-tab="terminal">Terminal</button><button type="button" data-bottom-tab="problems">Problems</button><button type="button" data-bottom-tab="lsp">LSP</button><button type="button" data-bottom-tab="git">Git</button><button type="button" class="dsh-wb-bottom-close" aria-label="Close panel">×</button></div><div class="dsh-wb-terminal-panel" hidden><div class="dsh-wb-terminal-toolbar"><span class="dsh-wb-terminal-state">Terminal not started</span><button type="button" class="dsh-wb-terminal-new">New terminal</button><button type="button" class="dsh-wb-terminal-close">Close terminal</button></div><div class="dsh-wb-terminal-screen" role="application" aria-label="Interactive terminal"></div><form class="dsh-wb-terminal-input"><input type="text" autocomplete="off" spellcheck="false" placeholder="Enter a command"><button type="submit">Send</button></form></div><div class="dsh-wb-problems-panel" hidden></div><div class="dsh-wb-lsp-panel" hidden><div class="dsh-wb-lsp-actions"><button type="button" data-lsp-operation="goToDefinition">Definition</button><button type="button" data-lsp-operation="findReferences">References</button><button type="button" data-lsp-operation="goToImplementation">Implementation</button><button type="button" data-lsp-operation="hover">Hover</button></div><div class="dsh-wb-lsp-results" aria-live="polite"></div></div><div class="dsh-wb-git-panel" hidden><div class="dsh-wb-git-toolbar"><strong class="dsh-wb-git-branch">Git status not loaded</strong><button type="button" class="dsh-wb-git-refresh">Refresh</button></div><div class="dsh-wb-git-tabs"><button type="button" data-git-view="status" aria-pressed="true">Changes</button><button type="button" data-git-view="diff">Working diff</button><button type="button" data-git-view="staged">Staged diff</button></div><pre class="dsh-wb-git-output"></pre><div class="dsh-wb-git-write-actions"><button type="button" class="dsh-wb-git-stage"></button><div class="dsh-wb-git-commit-form"><input type="text" class="dsh-wb-git-message" maxlength="8192"><input type="text" class="dsh-wb-git-author" maxlength="120"><input type="email" class="dsh-wb-git-email" maxlength="254"><button type="button" class="dsh-wb-git-commit"></button></div><p class="dsh-wb-git-write-state" role="status" aria-live="polite"></p><p class="dsh-wb-git-limitation"></p></div></div></section><footer><button class="dsh-wb-terminal">Terminal</button><button class="dsh-wb-problems">Problems</button><button class="dsh-wb-lsp">LSP</button><span class="dsh-wb-status">Connecting…</span></footer></section>`;
  ensureApprovalPanel(root);renderApprovals();
  root.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach(button=>button.addEventListener('click',()=>{const mode=button.dataset.mode as 'agent'|'ide';state.switch(mode,{mode:state.currentMode,explorerWidth:preferences.explorerWidth,chatWidth:preferences.chatWidth,bottomHeight:preferences.bottomHeight,openTabs:tabPaths,activeFile:selectedFile??null,explorerExpanded:true,bottomPanel:null,timestamp:Date.now()});const app=root.querySelector<HTMLElement>('.dsh-wb');if(app)app.dataset.mode=mode;saveWorkspacePreferences();}));

  const bottomPanel=root.querySelector<HTMLElement>('.dsh-wb-bottom-panel')!;
  const terminalPanel=root.querySelector<HTMLElement>('.dsh-wb-terminal-panel')!;
  const problemsPanel=root.querySelector<HTMLElement>('.dsh-wb-problems-panel')!;
  const lspPanel=root.querySelector<HTMLElement>('.dsh-wb-lsp-panel')!;
  const lspResults=root.querySelector<HTMLElement>('.dsh-wb-lsp-results')!;
  const gitPanel=root.querySelector<HTMLElement>('.dsh-wb-git-panel')!;
  const gitBranch=root.querySelector<HTMLElement>('.dsh-wb-git-branch')!;
  const gitOutput=root.querySelector<HTMLElement>('.dsh-wb-git-output')!;
  const gitStageButton=root.querySelector<HTMLButtonElement>('.dsh-wb-git-stage')!;
  const gitCommitButton=root.querySelector<HTMLButtonElement>('.dsh-wb-git-commit')!;
  const gitCommitMessage=root.querySelector<HTMLInputElement>('.dsh-wb-git-message')!;
  const gitAuthorName=root.querySelector<HTMLInputElement>('.dsh-wb-git-author')!;
  const gitAuthorEmail=root.querySelector<HTMLInputElement>('.dsh-wb-git-email')!;
  const gitWriteState=root.querySelector<HTMLElement>('.dsh-wb-git-write-state')!;
  const gitWriteNote=root.querySelector<HTMLElement>('.dsh-wb-git-limitation')!;
  gitStageButton.textContent=translate(currentLocale,'gitStageAll');gitCommitButton.textContent=translate(currentLocale,'gitCommitStaged');
  gitCommitMessage.placeholder=translate(currentLocale,'gitCommitMessage');gitAuthorName.placeholder=translate(currentLocale,'gitAuthorName');gitAuthorEmail.placeholder=translate(currentLocale,'gitAuthorEmail');
  gitWriteNote.textContent=translate(currentLocale,'gitSandboxNote');
  gitStageButton.disabled=true;gitCommitButton.disabled=true;
  let gitSnapshot:any;
  let gitView:'status'|'diff'|'staged'='status';
  let gitWriteBusy=false;
  const terminalScreen=root.querySelector<HTMLElement>('.dsh-wb-terminal-screen')!;
  const terminalState=root.querySelector<HTMLElement>('.dsh-wb-terminal-state')!;
  const terminalInput=root.querySelector<HTMLFormElement>('.dsh-wb-terminal-input')!;
  let terminalView:any;
  let terminalSessionId:string|undefined;
  let terminalViewKey:string|undefined;
  let terminalContentId:string|undefined;
  let terminalDetach:(()=>void)|undefined;
  let terminalUnsubscribe:(()=>void)|undefined;
  let terminalRevision=0;
  let terminalEmulator:Terminal|undefined;
  let terminalFit:FitAddon|undefined;
  let terminalResizeObserver:ResizeObserver|undefined;
  let terminalDataSubscription:{dispose():void}|undefined;
  let terminalImeSubscription:{dispose():void}|undefined;
  let terminalGestureAt=Number.NEGATIVE_INFINITY;
  let terminalGestureAbort:AbortController|undefined;
  let terminalEpoch=0;
  const terminalInstances=new SessionTerminalRegistry();
  const showBottomPanel=(tab:'terminal'|'problems'|'lsp'|'git')=>{
   bottomPanel.hidden=false;terminalPanel.hidden=tab!=='terminal';problemsPanel.hidden=tab!=='problems';lspPanel.hidden=tab!=='lsp';gitPanel.hidden=tab!=='git';
   root.querySelectorAll<HTMLButtonElement>('[data-bottom-tab]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.bottomTab===tab)));
   if(tab==='problems')renderProblems();if(tab==='git')void refreshGit();
   if(tab==='terminal'&&!terminalView)startTerminal();
  };
  const stopTerminalView=()=>{
   terminalEpoch++;
   terminalUnsubscribe?.();terminalUnsubscribe=undefined;terminalDetach?.();terminalDetach=undefined;terminalResizeObserver?.disconnect();terminalResizeObserver=undefined;terminalDataSubscription?.dispose();terminalDataSubscription=undefined;terminalImeSubscription?.dispose();terminalImeSubscription=undefined;terminalGestureAbort?.abort();terminalGestureAbort=undefined;terminalFit?.dispose();terminalFit=undefined;terminalEmulator?.dispose();terminalEmulator=undefined;terminalView=undefined;terminalSessionId=undefined;terminalViewKey=undefined;terminalContentId=undefined;terminalRevision=0;
  };
  const fitTerminal=(view:any)=>{
   if(!terminalEmulator||!terminalFit||terminalView!==view)return;
   const state=view.state.getSnapshot();
   if(!state.writable){if(state.info)terminalEmulator.resize(state.info.cols,state.info.rows);return;}
   const environment=state.environment;
   if(!environment||terminalScreen.clientWidth===0||terminalScreen.clientHeight===0)return;
   const dimensions=terminalFit.proposeDimensions();
   if(!dimensions)return;
   const cols=Math.min(dimensions.cols,environment.maxCols);
   const rows=Math.min(dimensions.rows,environment.maxRows);
   if(cols<2||rows<1)return;
   terminalEmulator.resize(cols,rows);
   view.resize(cols,rows);
  };
  const renderTerminal=(view:any)=>{
   if(!view||terminalView!==view)return;
   const state=view.state.getSnapshot();
   terminalState.textContent=state.phase+(state.error?': '+state.error:'');
   if(terminalEmulator){
    terminalEmulator.options.disableStdin=!state.writable;
    if(!state.writable&&state.info)terminalEmulator.resize(state.info.cols,state.info.rows);
    else if(state.writable)fitTerminal(view);
   }
   const render=state.render;
   if(render&&render.revision!==terminalRevision){
    terminalRevision=render.revision;
    if(!terminalEmulator){view.acknowledge(render.revision);return;}
    const frame=render.frame;
    if(frame.type==='snapshot'){
     terminalEmulator.reset();
     terminalEmulator.resize(frame.info.cols,frame.info.rows);
     terminalEmulator.write(frame.screen,()=>{view.acknowledge(render.revision);if(view.state.getSnapshot().writable)fitTerminal(view);});
    }else terminalEmulator.write(frame.data,()=>view.acknowledge(render.revision));
   }
  };
  const startTerminal=()=>{
   if(terminalView||!activeSessionId)return;
   const terminals=ctx.webTerminals;
   if(!terminals||typeof terminals.view!=='function'){
    terminalState.textContent=translate(currentLocale,'terminalUnavailable');return;
   }
   try{
    if(!document.getElementById('dsh-wb-xterm-style')){const style=document.createElement('style');style.id='dsh-wb-xterm-style';style.textContent=xtermCss;document.head.append(style);}
    const instanceId=terminalInstances.current(activeSessionId);
    const terminalKey='dsh-workbench-ide-terminal-'+instanceId;
    const contentId='workbench-terminal-'+activeSessionId+'-'+instanceId;
    const view=terminals.view(activeSessionId,terminalKey,contentId);
    terminalView=view;terminalSessionId=activeSessionId;terminalViewKey=terminalKey;terminalContentId=contentId;
    const emulator=new Terminal({cursorBlink:true,convertEol:false,scrollback:5000,fontSize:13,fontFamily:'ui-monospace, SFMono-Regular, Consolas, monospace',theme:{background:'#0d1117',foreground:'#e6edf3',cursor:'#e6edf3',selectionBackground:'#264f78'}});
    const fit=new FitAddon();emulator.loadAddon(fit);terminalScreen.replaceChildren();emulator.open(terminalScreen);terminalEmulator=emulator;terminalFit=fit;
    const markGesture=()=>{terminalGestureAt=performance.now();};
    terminalGestureAbort=new AbortController();
    for(const type of ['keydown','beforeinput','paste','compositionend','drop','mousedown','touchstart'])terminalScreen.addEventListener(type,markGesture,{capture:true,passive:true,signal:terminalGestureAbort.signal});
    terminalDataSubscription=emulator.onData(data=>{const typed=performance.now()-terminalGestureAt<250&&!['\\x1b[I','\\x1b[O'].includes(data);view.write(data,typed);});
    terminalImeSubscription=observeImeCommits(emulator,terminalScreen);
    const resize=()=>{if(terminalView!==view)return;try{fitTerminal(view);}catch{/* The panel may be between hidden and visible layout states. */}};
    terminalResizeObserver=new ResizeObserver(resize);terminalResizeObserver.observe(terminalScreen);requestAnimationFrame(resize);
    terminalUnsubscribe=view.state.subscribe(()=>renderTerminal(view));
    terminalDetach=view.mount();
    renderTerminal(view);
   }catch(error){terminalState.textContent=translate(currentLocale,'terminalStartFailed')+(error instanceof Error?error.message:String(error));}
  };
  const renderProblems=()=>{
   problemsPanel.replaceChildren();
   const problems:Array<{message:string;line?:number;column?:number;severity:'error'|'warning'|'info'}>=[];
   if(selectedFile&&editorAdapter){
    for(const diagnostic of editorAdapter.getSyntaxDiagnostics().slice(0,200))problems.push({message:diagnostic.message,line:diagnostic.line,column:diagnostic.column,severity:'error'});
   }
   const save=activeCoordinator()?.state;
   if(save?.status==='conflict')problems.push({message:'File changed on disk; reload before saving.',severity:'warning'});
   if(save?.status==='error')problems.push({message:save.message,severity:'error'});
   if(!problems.length){const empty=document.createElement('p');empty.className='dsh-wb-tree-message';empty.textContent=translate(currentLocale,'noDiagnostics');problemsPanel.append(empty);return;}
   for(const problem of problems){
    const button=document.createElement('button');button.type='button';button.className='dsh-wb-problem-row';button.textContent=(problem.severity==='error'?'● ':problem.severity==='warning'?'▲ ':'ℹ ')+(problem.line?'Line '+problem.line+(problem.column?':'+problem.column:'')+': ':'')+problem.message;
    if(problem.line)button.addEventListener('click',()=>{if(problem.column)editorAdapter?.selectPosition(problem.line!,problem.column);else editorAdapter?.selectLine(problem.line!);editorAdapter?.focus();});
    problemsPanel.append(button);
   }
  };
  root.querySelectorAll<HTMLButtonElement>('[data-bottom-tab]').forEach(button=>button.addEventListener('click',()=>showBottomPanel(button.dataset.bottomTab as 'terminal'|'problems'|'lsp'|'git')));
  root.querySelector<HTMLButtonElement>('.dsh-wb-bottom-close')!.addEventListener('click',()=>{bottomPanel.hidden=true;});
  root.querySelector<HTMLButtonElement>('.dsh-wb-terminal')!.addEventListener('click',()=>showBottomPanel('terminal'));
  root.querySelector<HTMLButtonElement>('.dsh-wb-problems')!.addEventListener('click',()=>showBottomPanel('problems'));
  root.querySelector<HTMLButtonElement>('.dsh-wb-lsp')!.addEventListener('click',()=>showBottomPanel('lsp'));
  const newTerminalButton=root.querySelector<HTMLButtonElement>('.dsh-wb-terminal-new')!;
  const closeTerminalButton=root.querySelector<HTMLButtonElement>('.dsh-wb-terminal-close')!;
  const closeActiveTerminal=async(createNext:boolean)=>{
   const sessionId=terminalSessionId;
   const closingView=terminalView;
   const closingKey=terminalViewKey;
   const closingContentId=terminalContentId;
   const terminals=ctx.webTerminals;
   const epoch=terminalEpoch;
   if(!sessionId||!closingView||!closingKey||!closingContentId||!terminals||typeof terminals.close!=='function')return;
   newTerminalButton.disabled=true;closeTerminalButton.disabled=true;
   try{await closingView.close();}
   catch(error){
    if(activeSessionId===sessionId&&terminalEpoch===epoch&&terminalView===closingView)terminalState.textContent=translate(currentLocale,'terminalStartFailed')+(error instanceof Error?error.message:String(error));
    newTerminalButton.disabled=false;closeTerminalButton.disabled=false;return;
   }
   if(activeSessionId!==sessionId||terminalEpoch!==epoch||terminalView!==closingView){newTerminalButton.disabled=false;closeTerminalButton.disabled=false;return;}
   terminals.close(sessionId,closingKey,closingContentId,closingView.id);
   stopTerminalView();
   terminalInstances.rotate(sessionId);
   terminalScreen.replaceChildren();
   if(createNext)startTerminal();
   else terminalState.textContent=translate(currentLocale,'terminalClosed');
   newTerminalButton.disabled=false;closeTerminalButton.disabled=false;
  };
  newTerminalButton.addEventListener('click',()=>void closeActiveTerminal(true));
  closeTerminalButton.addEventListener('click',()=>void closeActiveTerminal(false));
  terminalInput.addEventListener('submit',event=>{event.preventDefault();const input=terminalInput.querySelector<HTMLInputElement>('input')!;if(!terminalView||!input.value)return;terminalView.write(input.value+'\r',true);input.value='';});
  root.querySelectorAll<HTMLButtonElement>('[data-git-command]').forEach(button=>button.addEventListener('click',()=>{showBottomPanel('terminal');startTerminal();const command=button.dataset.gitCommand==='status'?'git status --short --branch':button.dataset.gitCommand==='branch'?'git branch --show-current':'git diff --stat';terminalView?.write(command+'\r',true);}));

  const status=root.querySelector<HTMLElement>('.dsh-wb-status')!;
  const request={pluginId:PLUGIN_ID,protocolVersion:PROTOCOL_VERSION,clientBuild:'0.1.0-alpha.1'};
  fetch(RPC_CHANNEL,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(request)}).then(async response=>{if(!response.ok)throw new Error('handshake HTTP '+response.status);return response.json();}).then((result:any)=>{status.textContent=translate(localeSelect.value as Locale,result?.compatible?'connected':'protocolMismatch');}).catch(()=>{status.textContent=translate(localeSelect.value as Locale,'hostUnavailable');});

  const sessionSelect=root.querySelector<HTMLSelectElement>('.dsh-wb-explorer-head select')!;
  const themeSelect=root.querySelector<HTMLSelectElement>('.dsh-wb-theme')!;
  const localeSelect=root.querySelector<HTMLSelectElement>('.dsh-wb-locale')!;
  const workspaceSearchButton=root.querySelector<HTMLButtonElement>('.dsh-wb-workspace-search')!;
  const workspaceSearchMode=root.querySelector<HTMLSelectElement>('.dsh-wb-search-mode')!;
  const explorerWidthSelect=root.querySelector<HTMLInputElement>('.dsh-wb-explorer-width')!;
  const chatWidthSelect=root.querySelector<HTMLInputElement>('.dsh-wb-chat-width')!;
  const bottomHeightSelect=root.querySelector<HTMLInputElement>('.dsh-wb-bottom-height')!;
  const fontSizeSelect=root.querySelector<HTMLInputElement>('.dsh-wb-font-size')!;
  const lineWrapSelect=root.querySelector<HTMLInputElement>('.dsh-wb-line-wrap')!;
  const settingsDialog=root.querySelector<HTMLDialogElement>('.dsh-wb-settings-dialog')!;
  const refreshButton=root.querySelector<HTMLButtonElement>('.dsh-wb-refresh')!;
  const treeSearch=root.querySelector<HTMLInputElement>('.dsh-wb-tree-search')!;
  const tree=root.querySelector<HTMLElement>('.dsh-wb-tree')!;
  const treeStatus=root.querySelector<HTMLElement>('.dsh-wb-tree-status')!;
  const tabsElement=root.querySelector<HTMLElement>('.dsh-wb-tabs')!;
  const filePath=root.querySelector<HTMLElement>('.dsh-wb-file-path')!;
  const editor=root.querySelector<HTMLElement>('.dsh-wb-editor')!;
  const saveButton=root.querySelector<HTMLButtonElement>('.dsh-wb-save')!;
  const saveState=root.querySelector<HTMLElement>('.dsh-wb-save-state')!;
  const editorAction=(name:string)=>root.querySelector<HTMLButtonElement>(`[data-editor-action="${name}"]`)!;
  const draftToggle=root.querySelector<HTMLInputElement>('.dsh-wb-drafts-enabled')!;
  const restoreDraftButton=editorAction('restore-draft');
  const absoluteFromRelative=(relative:string)=>relative.split('/').reduce((base,part)=>childPath(base,part),workspaceRoot!);
  const refreshWorkspace=()=>{if(!activeSessionId||!workspaceRoot)return;listings.clear();void loadDirectory(workspaceRoot,activeSessionId,generation);for(const path of expanded)void loadDirectory(path,activeSessionId,generation);};
  const requests=new Set<AbortController>();
  const expanded=new Set<string>();
  const listings=new Map<string,{loading:boolean;value?:WorkspaceListing;error?:string}>();
  const coordinators=new Map<string,SaveCoordinator>();
  const draftStore=new LocalDraftStore();
  let preferenceStore:WorkspacePreferenceStore;
  try{preferenceStore=new WorkspacePreferenceStore(typeof localStorage==='undefined'?undefined:localStorage);}catch{preferenceStore=new WorkspacePreferenceStore();}
  let preferences=defaultWorkspacePreferences();
  let workspaceSearchController:AbortController|undefined;
  let workspaceSearchGeneration=0;
  const hydratingDraftKeys=new Set<string>();
  const staleDrafts=new Map<string,LocalDraft>();
  let draftsEnabled=false;
  try{draftsEnabled=localStorage.getItem('dsh-workbench-ide:local-drafts')==='enabled';}catch{}
  draftToggle.checked=draftsEnabled;
  const originalContent=new Map<string,string>();
  const tabPaths:string[]=[];
  let activeSessionId:string|undefined;
  let workspaceRoot:string|undefined;
  let selectedFile:string|undefined;
  let activeKey:string|undefined;
  let loadedText='';
  let loadedVersion:string|null|undefined;
  let nextOffset=0;
  let atEof=true;
  let generation=0;
  let readGeneration=0;
  let editorGeneration=0;
  let readController:AbortController|undefined;
  let editorAdapter:Awaited<ReturnType<typeof createEditor>>|undefined;
  let canEdit=false;
  let lineWrap=false;
  let fontSize=13;
  let diffVisible=false;
  const tabKey=(sessionId:string,path:string)=>JSON.stringify([sessionId,path]);
  const saveWorkspacePreferences=()=>{if(!activeSessionId||!workspaceRoot)return;preferences={...preferences,openTabs:[...tabPaths],activeFile:selectedFile??null,expandedDirectories:[...expanded],fontSize,lineWrap,bottomHeight:Number(bottomHeightSelect.value),theme:themeSelect.value as 'system'|'light'|'dark',locale:localeSelect.value as Locale,mode:state.currentMode,explorerWidth:Number(explorerWidthSelect.value),chatWidth:Number(chatWidthSelect.value)};preferenceStore.save(activeSessionId,workspaceRoot,preferences);};
  const applyTheme=()=>{const app=root.querySelector<HTMLElement>('.dsh-wb');if(app)app.dataset.theme=themeSelect.value;};
  const applyLayout=()=>{const body=root.querySelector<HTMLElement>('.dsh-wb-body');if(body){body.style.setProperty('--dsh-wb-explorer-width',preferences.explorerWidth+'px');body.style.setProperty('--dsh-wb-chat-width',preferences.chatWidth+'px');body.style.setProperty('--dsh-wb-bottom-height',preferences.bottomHeight+'px');}};
  const applyLocale=()=>{
   const locale=localeSelect.value as Locale;currentLocale=locale;
   const set=(selector:string,key:Parameters<typeof translate>[1])=>{const element=root.querySelector<HTMLElement>(selector);if(element)element.textContent=translate(locale,key);};
   set('.dsh-wb-explorer-label','explorer');set('.dsh-wb-mode-agent','agent');set('.dsh-wb-mode-ide','ide');
   set('.dsh-wb-save','save');set('.dsh-wb-workspace-search','searchWorkspace');set('.dsh-wb-terminal','terminal');set('.dsh-wb-problems','problems');
   set('.dsh-wb-open-settings','settings');set('#dsh-wb-settings-title','settingsTitle');
   const labels=root.querySelectorAll<HTMLElement>('.dsh-wb-settings-grid .dsh-wb-setting');
   const keys:Parameters<typeof translate>[1][]=['theme','language','explorerWidth','chatWidth','bottomHeight','fontSize','wrapLines','localDrafts'];
   labels.forEach((label,index)=>{const key=keys[index];const text=label.querySelector('span')??label.firstChild;if(key&&text&&text.nodeType===Node.TEXT_NODE)text.textContent=translate(locale,key);else if(key&&text&&text instanceof HTMLElement)text.textContent=translate(locale,key);});
   for(const [name,key] of [['new-file','newFile'],['rename','rename'],['delete','delete'],['undo','undo'],['redo','redo'],['wrap','wrap'],['diff','diff'],['restore-draft','restoreDraft']] as const){const element=root.querySelector<HTMLButtonElement>(`[data-editor-action="${name}"]`);if(element)element.textContent=translate(locale,key);}
   const chat=root.querySelector<HTMLElement>('.dsh-wb-chat');if(chat)chat.textContent=translate(locale,'chat');
   treeSearch.placeholder=translate(locale,'filterDirectory');treeSearch.setAttribute('aria-label',translate(locale,'filterDirectory'));
   const options=[themeSelect.options.item(0),themeSelect.options.item(1),themeSelect.options.item(2)];const themeKeys=['system','light','dark'] as const;options.forEach((option,index)=>{if(option)option.textContent=translate(locale,themeKeys[index]!);});
   const searchOptions=[workspaceSearchMode.options.item(0),workspaceSearchMode.options.item(1)];const searchKeys=['nameSearch','contentSearch'] as const;searchOptions.forEach((option,index)=>{if(option)option.textContent=translate(locale,searchKeys[index]!);});
   const close=root.querySelector<HTMLButtonElement>('.dsh-wb-settings-head button');if(close)close.setAttribute('aria-label',translate(locale,'close'));renderApprovals();
  };
  let openFile:(path:string,append?:boolean)=>Promise<void>=async()=>undefined;
  const activeCoordinator=()=>activeKey?coordinators.get(activeKey):undefined;
  const updateRestoreDraftButton=()=>{const draft=activeKey?staleDrafts.get(activeKey):undefined;restoreDraftButton.hidden=!draft;restoreDraftButton.disabled=!draft;};
  const updateSaveState=(value:SaveState)=>{
   saveButton.disabled=value.status!=='dirty'&&value.status!=='error';
   saveState.textContent=value.status==='empty'?translate(currentLocale,'openFileToEdit'):value.status==='clean'?translate(currentLocale,'saved'):value.status==='dirty'?translate(currentLocale,'unsavedChanges'):value.status==='saving'?translate(currentLocale,'saving'):value.status==='conflict'?translate(currentLocale,'saveConflict'):translate(currentLocale,'saveFailed')+value.message;
   if(value.status!=='empty')saveState.title=value.status==='conflict'?value.message:'Guarded save uses the Host Session policy and filesystem version.';
  };
  const makeCoordinator=(key:string)=>{
   const coordinator=new SaveCoordinator({save:async(saveRequest,signal)=>unwrapRemote(await ctx.remote.workspaceSave.save(saveRequest.sessionId,{workspaceRoot:saveRequest.workspaceRoot,path:saveRequest.path,content:saveRequest.content,expectedVersion:saveRequest.expectedVersion},signal))},value=>{
    if(value.status!=='empty'){
     const document=value.document;
     if(value.status==='clean'){
      originalContent.set(key,document.content);
      if(draftsEnabled&&!hydratingDraftKeys.has(key))void draftStore.delete(localDraftKey(document.sessionId,document.workspaceRoot,document.path)).catch(()=>undefined);
     }else if(draftsEnabled){
      void draftStore.put({key:localDraftKey(document.sessionId,document.workspaceRoot,document.path),sessionId:document.sessionId,workspaceRoot:document.workspaceRoot,path:document.path,content:document.content,version:document.version,updatedAt:Date.now()}).catch(error=>{if(activeKey===key)saveState.textContent=translate(currentLocale,'draftBackupFailed')+(error instanceof Error?error.message:String(error));});
     }
    }
    if(activeKey===key){updateSaveState(value);updateRestoreDraftButton();}
    renderTabs();
   });
   coordinators.set(key,coordinator);
   return coordinator;
  };
  const renderTabs=()=>{
   tabsElement.replaceChildren();
   for(const path of tabPaths){
    if(!activeSessionId)continue;
    const key=tabKey(activeSessionId,path);
    const coordinator=coordinators.get(key);
    const stateValue=coordinator?.state;
    const tab=document.createElement('div');tab.className='dsh-wb-tab';tab.setAttribute('role','presentation');
    const select=document.createElement('button');select.type='button';select.className='dsh-wb-tab-select';select.setAttribute('role','tab');select.setAttribute('aria-selected',String(key===activeKey));
    const dirty=stateValue?.status==='dirty'||stateValue?.status==='saving'||stateValue?.status==='error'||stateValue?.status==='conflict';
    select.textContent=(dirty?'● ':'')+path.split(/[\\/]/u).pop();
    select.title=path;select.addEventListener('click',()=>void openFile(path));
    const close=document.createElement('button');close.type='button';close.className='dsh-wb-tab-close';close.textContent='×';close.title='Close '+path;close.setAttribute('aria-label','Close '+path);
    close.addEventListener('click',event=>{event.stopPropagation();closeTab(path);});
    tab.append(select,close);tabsElement.append(tab);
   }
  };
  const closeTab=(path:string)=>{
   if(!activeSessionId)return;
   const key=tabKey(activeSessionId,path);
   const coordinator=coordinators.get(key);
   if(coordinator&&['dirty','saving','conflict','error'].includes(coordinator.state.status)&&!window.confirm('Discard unsaved changes in '+path+'?'))return;
   coordinator?.dispose();coordinators.delete(key);originalContent.delete(key);staleDrafts.delete(key);
   if(coordinator&&coordinator.state.status!=='empty')void draftStore.delete(localDraftKey(coordinator.state.document.sessionId,coordinator.state.document.workspaceRoot,coordinator.state.document.path)).catch(()=>undefined);
   const index=tabPaths.indexOf(path);if(index>=0)tabPaths.splice(index,1);
   if(activeKey===key){
    activeKey=undefined;selectedFile=undefined;loadedText='';loadedVersion=undefined;canEdit=false;diffVisible=false;updateRestoreDraftButton();
    const next=tabPaths[Math.max(0,index-1)]??tabPaths[0];
    if(next)void openFile(next);else{editorAdapter?.destroy();editorAdapter=undefined;editor.replaceChildren();const message=document.createElement('div');message.className='dsh-wb-editor-placeholder';message.textContent='Select a file from the workspace.';editor.append(message);filePath.textContent='Select a file';updateSaveState({status:'empty'});}
   }
   renderTabs();saveWorkspacePreferences();
  };
  const hasUnsaved=()=>[...coordinators.values()].some(coordinator=>['dirty','saving','conflict','error'].includes(coordinator.state.status));
  const abortRequests=()=>{for(const controller of requests)controller.abort();requests.clear();readController?.abort();readController=undefined;workspaceSearchController?.abort();workspaceSearchController=undefined;workspaceSearchGeneration++;tree.removeAttribute('aria-busy');workspaceSearchButton.disabled=false;};
  const track=()=>{const controller=new AbortController();requests.add(controller);return controller;};
  const showError=(message:string)=>{treeStatus.textContent=message;};
  const renderDiff=()=>{
   const key=activeKey;
   const coordinator=activeCoordinator();
   const current=coordinator&&coordinator.state.status!=='empty'?coordinator.state.document.content:loadedText;
   const before=key?originalContent.get(key)??loadedText:loadedText;
   const diff=diffLines(before,current);
   editor.replaceChildren();
   const panel=document.createElement('div');panel.className='dsh-wb-diff';panel.setAttribute('aria-label','Text diff');
   const heading=document.createElement('div');heading.className='dsh-wb-diff-heading';heading.textContent=translate(currentLocale,'originalCurrent');panel.append(heading);
   const pre=document.createElement('pre');
   for(const line of diff){const span=document.createElement('span');span.className='dsh-wb-diff-'+line.kind;span.textContent=(line.kind==='added'?'+ ':line.kind==='removed'?'- ':'  ')+line.text+'\\n';pre.append(span);}
   panel.append(pre);editor.append(panel);
  };
  const renderEditor=async()=>{
   const ticket=++editorGeneration;
   const path=selectedFile??'';
   const key=activeKey;
   const coordinator=activeCoordinator();
   const value=coordinator&&coordinator.state.status!=='empty'?coordinator.state.document.content:loadedText;
   editorAdapter?.destroy();editorAdapter=undefined;editor.replaceChildren();
   if(diffVisible){renderDiff();return;}
   const host=document.createElement('div');host.className='dsh-wb-code-editor';host.style.fontSize=fontSize+'px';editor.append(host);
   try{
    const mounted=await createEditor(host,value,next=>{if(key){coordinators.get(key)?.edit(next);}if(!problemsPanel.hidden)renderProblems();},path,false);
    if(ticket!==editorGeneration||path!==selectedFile||!host.isConnected){mounted.destroy();return;}
    editorAdapter=mounted;mounted.setEditable(canEdit&&atEof);mounted.setLineWrapping(lineWrap);
   }catch(error){
    if(ticket!==editorGeneration||path!==selectedFile)return;
    const fallback=document.createElement('textarea');fallback.className='dsh-wb-file-content';fallback.setAttribute('aria-label',translate(currentLocale,'fileEditor'));fallback.spellcheck=false;fallback.value=value;fallback.readOnly=!canEdit||!atEof;fallback.addEventListener('input',()=>{if(key)coordinators.get(key)?.edit(fallback.value);});editor.replaceChildren(fallback);
    const hint=document.createElement('div');hint.className='dsh-wb-editor-hint';hint.textContent=translate(currentLocale,'fallbackEditor')+' '+(error instanceof Error?error.message:String(error));editor.append(hint);
   }
   if(!atEof&&selectedFile){const more=document.createElement('button');more.type='button';more.className='dsh-wb-load-more';more.textContent=translate(currentLocale,'loadMore');more.addEventListener('click',()=>{if(selectedFile)void openFile(selectedFile,true);});editor.append(more);}
  };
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
  const renderTree=()=>{
   tree.replaceChildren();
   if(!workspaceRoot)return;
   const query=treeSearch.value.trim().toLocaleLowerCase();
   const draw=(path:string,depth:number)=>{
    const itemState=listings.get(path);
    if(!itemState)return;
    if(itemState.loading){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent=translate(currentLocale,'loading');line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);return;}
    if(itemState.error){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent=translate(currentLocale,'unableList')+itemState.error;line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);return;}
    let entries=sortWorkspaceEntries(itemState.value?.entries??[]);
    if(query)entries=entries.filter(entry=>entry.name.toLocaleLowerCase().includes(query));
    if(entries.length===0){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent=query?translate(currentLocale,'noMatchingEntries'):translate(currentLocale,'emptyDirectory');line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);}
    for(const entry of entries){
     const child=childPath(path,entry.name);
     if(entry.type==='other'){const line=document.createElement('span');line.className='dsh-wb-tree-other';line.textContent='◇ '+entry.name+' ('+translate(currentLocale,'unsupported')+')';line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);continue;}
     const button=document.createElement('button');button.type='button';button.className='dsh-wb-tree-entry';button.style.paddingLeft=(depth*14+8)+'px';
     if(entry.type==='directory'){
      const isOpen=expanded.has(child);button.setAttribute('aria-expanded',String(isOpen));button.textContent=(isOpen?'▾ 📂 ':'▸ 📁 ')+entry.name;
      button.addEventListener('click',()=>{if(isOpen)expanded.delete(child);else{expanded.add(child);void loadDirectory(child,activeSessionId!,generation);}renderTree();saveWorkspacePreferences();});
     }else{button.textContent='📄 '+entry.name;button.addEventListener('click',()=>void openFile(child));}
     tree.append(button);
     if(entry.type==='directory'&&expanded.has(child))draw(child,depth+1);
    }
    if(itemState.value?.truncated){const line=document.createElement('div');line.className='dsh-wb-tree-message';line.textContent=translate(currentLocale,'directoryListingTruncated');line.style.paddingLeft=(depth*14+8)+'px';tree.append(line);}
   };
   draw(workspaceRoot,0);
  };
  const renderGit=()=>{
   if(!gitSnapshot)return;
   gitBranch.textContent=gitSnapshot.isRepository?translate(currentLocale,'branchLabel')+(gitSnapshot.branch||translate(currentLocale,'detachedHead')):translate(currentLocale,'notRepository');
   gitOutput.textContent=!gitSnapshot.isRepository?'The Session working directory is not inside a Git repository.':gitView==='status'?gitSnapshot.status||translate(currentLocale,'workingTreeClean'):gitView==='diff'?gitSnapshot.diff||translate(currentLocale,'noUnstaged'):gitSnapshot.stagedDiff||translate(currentLocale,'noStaged');
   if(gitSnapshot.truncated)gitOutput.textContent+='\n\n['+translate(currentLocale,'outputTruncated')+']';
   const hasChanges=String(gitSnapshot.status??'').split(/\r?\n/u).some((line:string)=>line.length>2&&!line.startsWith('##')&&!line.startsWith('??'));
   gitStageButton.disabled=gitWriteBusy||!gitSnapshot.isRepository||gitSnapshot.truncated||!hasChanges;
   gitCommitButton.disabled=gitWriteBusy||!gitSnapshot.isRepository||gitSnapshot.truncated||!String(gitSnapshot.stagedDiff??'').trim();
  };
  const refreshGit=async()=>{
   if(!activeSessionId){gitOutput.textContent=translate(currentLocale,'selectSession');return;}
   const remote=ctx.remote?.workspaceGit;
   if(!remote||typeof remote.inspect!=='function'){gitOutput.textContent=translate(currentLocale,'gitRemoteUnavailable');return;}
   const controller=track();gitOutput.textContent=translate(currentLocale,'gitInspecting');
   try{gitSnapshot=unwrapRemote<any>(await remote.inspect(activeSessionId,controller.signal));renderGit();}
   catch(error){if(!controller.signal.aborted)gitOutput.textContent=translate(currentLocale,'gitInspectFailed')+(error instanceof Error?error.message:String(error));}
   finally{requests.delete(controller);}
  };
  root.querySelector<HTMLButtonElement>('.dsh-wb-git-refresh')!.addEventListener('click',()=>void refreshGit());
  root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(button=>button.addEventListener('click',()=>{gitView=button.dataset.gitView as 'status'|'diff'|'staged';root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));renderGit();}));
  const setGitWriteBusy=(busy:boolean)=>{gitWriteBusy=busy;const status=String(gitSnapshot?.status??'');const hasTracked=status.split(/\r?\n/u).some((line:string)=>line.length>2&&!line.startsWith('##')&&!line.startsWith('??'));gitStageButton.disabled=busy||!gitSnapshot?.isRepository||gitSnapshot.truncated||!hasTracked;gitCommitButton.disabled=busy||!gitSnapshot?.isRepository||gitSnapshot.truncated||!String(gitSnapshot?.stagedDiff??'').trim();};
  const prepareAndStage=async()=>{
   const sessionId=activeSessionId;
   const remote=ctx.remote?.workspaceGit;
   if(!sessionId){gitWriteState.textContent=translate(currentLocale,'selectSession');return;}
   if(!remote||typeof remote.prepareStage!=='function'||typeof remote.approveStage!=='function'||typeof remote.stage!=='function'){gitWriteState.textContent=translate(currentLocale,'gitRemoteUnavailable');return;}
   const controller=track();setGitWriteBusy(true);gitWriteState.textContent=translate(currentLocale,'gitPreparingStage');
   try{
    const proposal=unwrapRemote<any>(await remote.prepareStage(sessionId,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    gitSnapshot={...(gitSnapshot??{}),available:true,isRepository:true,branch:proposal.branch,status:proposal.status,diff:proposal.diff,stagedDiff:proposal.stagedDiff,truncated:false};
    gitView='diff';root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.gitView===gitView)));renderGit();
    const detail=translate(currentLocale,'gitStageConfirm')+proposal.branch+'\n'+proposal.changedCount+' tracked changes will be staged; untracked files remain unstaged.\n\n'+String(proposal.status??'')+'\n'+String(proposal.diff??'').slice(0,2500);
    if(!window.confirm(detail)){gitWriteState.textContent='';return;}
    gitWriteState.textContent=translate(currentLocale,'gitPreparingStage');
    unwrapRemote<any>(await remote.approveStage(sessionId,proposal.token,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    const result=unwrapRemote<any>(await remote.stage(sessionId,proposal.token,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    gitSnapshot=result.snapshot;gitView='status';root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.gitView===gitView)));renderGit();
    gitWriteState.textContent=translate(currentLocale,'gitStaged');
   }catch(error){if(!controller.signal.aborted){gitWriteState.textContent=translate(currentLocale,'gitStageFailed')+(error instanceof Error?error.message:String(error));if(activeSessionId===sessionId)await refreshGit();}}
   finally{requests.delete(controller);setGitWriteBusy(false);if(gitSnapshot)renderGit();}
  };
  const prepareAndCommit=async()=>{
   const sessionId=activeSessionId;
   const remote=ctx.remote?.workspaceGit;
   if(!sessionId){gitWriteState.textContent=translate(currentLocale,'selectSession');return;}
   if(!remote||typeof remote.prepareCommit!=='function'||typeof remote.approveCommit!=='function'||typeof remote.commit!=='function'){gitWriteState.textContent=translate(currentLocale,'gitRemoteUnavailable');return;}
   const request={message:gitCommitMessage.value,authorName:gitAuthorName.value,authorEmail:gitAuthorEmail.value};
   const controller=track();setGitWriteBusy(true);gitWriteState.textContent=translate(currentLocale,'gitPreparingCommit');
   try{
    const proposal=unwrapRemote<any>(await remote.prepareCommit(sessionId,request,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    gitSnapshot={...(gitSnapshot??{}),available:true,isRepository:true,branch:proposal.branch,status:proposal.status,diff:proposal.diff,stagedDiff:proposal.stagedDiff,truncated:false};
    gitView='staged';root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.gitView===gitView)));renderGit();
    const detail=translate(currentLocale,'gitCommitConfirm')+proposal.branch+'\n'+proposal.changedCount+' staged status entries.\n\n'+String(proposal.stagedDiff??'').slice(0,2500);
    if(!window.confirm(detail)){gitWriteState.textContent='';return;}
    gitWriteState.textContent=translate(currentLocale,'gitPreparingCommit');
    unwrapRemote<any>(await remote.approveCommit(sessionId,proposal.token,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    const result=unwrapRemote<any>(await remote.commit(sessionId,proposal.token,controller.signal));
    if(controller.signal.aborted||activeSessionId!==sessionId)return;
    gitSnapshot=result.snapshot;gitView='status';root.querySelectorAll<HTMLButtonElement>('[data-git-view]').forEach(item=>item.setAttribute('aria-pressed',String(item.dataset.gitView===gitView)));renderGit();
    gitCommitMessage.value='';
    gitWriteState.textContent=translate(currentLocale,'gitCommitted')+String(result.commit??'');
   }catch(error){if(!controller.signal.aborted){gitWriteState.textContent=translate(currentLocale,'gitCommitFailed')+(error instanceof Error?error.message:String(error));if(activeSessionId===sessionId)await refreshGit();}}
   finally{requests.delete(controller);setGitWriteBusy(false);if(gitSnapshot)renderGit();}
  };
  gitStageButton.addEventListener('click',()=>void prepareAndStage());
  gitCommitButton.addEventListener('click',()=>void prepareAndCommit());
  const runLsp=async(operation:'goToDefinition'|'findReferences'|'goToImplementation'|'hover')=>{
   lspResults.replaceChildren();
   if(!activeSessionId||!workspaceRoot||!selectedFile){lspResults.textContent=translate(currentLocale,'lspOpenFile');return;}
   const remote=ctx.remote?.workspaceLsp;
   if(!remote||typeof remote.query!=='function'){lspResults.textContent=translate(currentLocale,'lspRemoteUnavailable');return;}
   const position=editorAdapter?.getCursorPosition()??{line:0,character:0};
   const controller=track();
   const pending=document.createElement('p');pending.textContent=translate(currentLocale,'lspQuerying');lspResults.append(pending);
   try{
    const result=unwrapRemote<any>(await remote.query(activeSessionId,{workspaceRoot,filePath:selectedFile,operation,position},controller.signal));
    if(controller.signal.aborted||activeSessionId===undefined)return;
    lspResults.replaceChildren();
    if(result.kind==='hover'){
     const content=document.createElement('pre');content.className='dsh-wb-lsp-hover';content.textContent=result.hover?.contents??'No hover information.';lspResults.append(content);return;
    }
    const locations=Array.isArray(result.locations)?result.locations.slice(0,100):[];
    if(!locations.length){lspResults.textContent=translate(currentLocale,'lspNoLocations');return;}
    for(const location of locations){
     const url=new URL(location.uri);
     let path=decodeURIComponent(url.pathname);
     if(/^\/[A-Za-z]:\//u.test(path))path=path.slice(1);
     const line=(location.range?.start?.line??0)+1;
     const button=document.createElement('button');button.type='button';button.className='dsh-wb-lsp-location';button.textContent=path+':'+line;
     button.addEventListener('click',()=>{try{workspaceRelativePath(workspaceRoot!,path);void openFile(path).then(()=>{editorAdapter?.selectLine(line);editorAdapter?.focus();});}catch{button.disabled=true;button.title=translate(currentLocale,'outsideWorkspace');}});
     lspResults.append(button);
    }
   }catch(error){if(!controller.signal.aborted)lspResults.textContent=translate(currentLocale,'lspQueryFailed')+(error instanceof Error?error.message:String(error));}
   finally{requests.delete(controller);}
  };
  root.querySelectorAll<HTMLButtonElement>('[data-lsp-operation]').forEach(button=>button.addEventListener('click',()=>void runLsp(button.dataset.lspOperation as 'goToDefinition'|'findReferences'|'goToImplementation'|'hover')));
  const appendSearchSummary=(count:number,truncated:boolean)=>{
   const summary=document.createElement('div');summary.className='dsh-wb-search-summary';
   const text=document.createElement('span');text.textContent=(localeSelect.value==='zh-CN'?'找到 ':'Found ')+count+(localeSelect.value==='zh-CN'?' 条结果':' results')+(truncated?(localeSelect.value==='zh-CN'?' · 已达到上限':' · limit reached'):'');
   const clear=document.createElement('button');clear.type='button';clear.className='dsh-wb-search-clear';clear.textContent=localeSelect.value==='zh-CN'?'清除':'Clear';clear.addEventListener('click',()=>{workspaceSearchController?.abort();treeSearch.value='';renderTree();showError('');treeSearch.focus();});
   summary.append(text,clear);tree.append(summary);
  };
  const openSearchMatch=async(path:string,line:number)=>{
   await openFile(path);
   if(line>0){editorAdapter?.selectLine(line);editorAdapter?.focus();}
  };
  const searchWorkspaceNames=async()=>{
   const query=treeSearch.value.trim();
   if(!query||!activeSessionId||!workspaceRoot){showError(translate(localeSelect.value as Locale,'enterSearch'));return;}
   workspaceSearchController?.abort();
   const controller=new AbortController();workspaceSearchController=controller;
   const token=++workspaceSearchGeneration;const sessionId=activeSessionId;const rootPath=workspaceRoot;
   tree.replaceChildren();tree.setAttribute('aria-busy','true');workspaceSearchButton.disabled=true;showError(translate(localeSelect.value as Locale,workspaceSearchMode.value==='content'?'searchingContent':'searchingNames'));
   try{
    if(workspaceSearchMode.value==='content'){
     const result=await findWorkspaceContent(rootPath,query,
      async(path,signal)=>unwrapRemote<WorkspaceListing>(await ctx.remote.workspaceFiles.list(sessionId,{path},signal)),
      async(path,offset,limit,signal)=>unwrapRemote<WorkspacePage>(await ctx.remote.workspaceFiles.read(sessionId,{path},{offset,limit},signal)),
      controller.signal);
     if(controller.signal.aborted||token!==workspaceSearchGeneration||sessionId!==activeSessionId)return;
     tree.replaceChildren();appendSearchSummary(result.matches.length,result.truncated);
     for(const match of result.matches){const button=document.createElement('button');button.type='button';button.className='dsh-wb-tree-entry dsh-wb-search-result';button.textContent=match.relativePath+':'+match.line+'  '+match.preview;button.title=match.path+':'+match.line;button.setAttribute('aria-label',match.relativePath+', line '+match.line+', '+match.preview);button.addEventListener('click',()=>void openSearchMatch(match.path,match.line));tree.append(button);}
     showError('Found '+result.matches.length+' content matches in '+result.filesRead+' files ('+result.bytesRead+' bytes read)'+(result.truncated?' · search limit reached; results may be incomplete.':'.'));
     if(!result.matches.length){const empty=document.createElement('div');empty.className='dsh-wb-tree-message';empty.textContent=translate(localeSelect.value as Locale,'noContentMatches');tree.append(empty);}
     return;
    }
    const result=await findWorkspaceNames(rootPath,query,async(path,signal)=>unwrapRemote<WorkspaceListing>(await ctx.remote.workspaceFiles.list(sessionId,{path},signal)),controller.signal);
    if(controller.signal.aborted||token!==workspaceSearchGeneration||sessionId!==activeSessionId)return;
    tree.replaceChildren();appendSearchSummary(result.matches.length,result.truncated);
    for(const match of result.matches){const button=document.createElement('button');button.type='button';button.className='dsh-wb-tree-entry dsh-wb-search-result';button.textContent=(match.type==='directory'?'📁 ':'📄 ')+match.relativePath;button.setAttribute('aria-label',(match.type==='directory'?'Directory ':'File ')+match.relativePath);button.title=match.path;if(match.type==='file')button.addEventListener('click',()=>void openFile(match.path));else button.addEventListener('click',()=>{expanded.add(match.path);void loadDirectory(match.path,sessionId,generation);renderTree();saveWorkspacePreferences();});tree.append(button);}
    showError('Found '+result.matches.length+' name matches'+(result.truncated?' (search limit reached; results may be incomplete).':'.'));
    if(!result.matches.length){const empty=document.createElement('div');empty.className='dsh-wb-tree-message';empty.textContent=translate(localeSelect.value as Locale,'noNameMatches');tree.append(empty);}
   }catch(error){if(!controller.signal.aborted&&token===workspaceSearchGeneration)showError(translate(localeSelect.value as Locale,'searchFailed')+(error instanceof Error?error.message:String(error)));}
   finally{if(workspaceSearchController===controller){workspaceSearchController=undefined;tree.removeAttribute('aria-busy');workspaceSearchButton.disabled=false;}}
  };
  const showActiveTab=()=>{
   const coordinator=activeCoordinator();
   if(coordinator&&coordinator.state.status!=='empty'){
    loadedText=coordinator.state.document.content;loadedVersion=coordinator.state.document.version;canEdit=true;atEof=true;
    updateSaveState(coordinator.state);void renderEditor();
   }
   renderTabs();updateRestoreDraftButton();
  };
  openFile=async(path:string,append=false)=>{
   if(!activeSessionId)return;
   const sessionId=activeSessionId;
   const key=tabKey(sessionId,path);
   if(!append){
    const existing=coordinators.get(key);
    if(existing&&existing.state.status!=='empty'){
     readController?.abort();selectedFile=path;activeKey=key;filePath.textContent=path;diffVisible=false;showActiveTab();saveWorkspacePreferences();return;
    }
    if(!tabPaths.includes(path))tabPaths.push(path);
    activeKey=key;selectedFile=path;loadedText='';loadedVersion=undefined;nextOffset=0;atEof=false;canEdit=false;diffVisible=false;filePath.textContent=path;updateSaveState({status:'empty'});renderTabs();saveWorkspacePreferences();
   }
   readController?.abort();
   const controller=track();readController=controller;
   const token=++readGeneration;
   const workspaceForRead=workspaceRoot;
   if(!append){loadedText='';nextOffset=0;atEof=false;void renderEditor();}
   try{
    const page=unwrapRemote<WorkspacePage>(await ctx.remote.workspaceFiles.read(sessionId,{path},{offset:nextOffset,limit:200},controller.signal));
    if(controller.signal.aborted||token!==readGeneration||selectedFile!==path||activeKey!==key)return;
    if(typeof page.version!=='string'||!page.version){
     atEof=true;canEdit=false;saveState.textContent=translate(currentLocale,'fileVersionUnavailable');saveButton.disabled=true;loadedText='This DSH file provider did not return a version token. The file remains read-only.';void renderEditor();return;
    }
    if(append&&loadedVersion!==page.version){
     atEof=true;loadedVersion=undefined;canEdit=false;saveState.textContent=translate(currentLocale,'fileChanged');saveButton.disabled=true;loadedText='The file changed while it was being read. Reopen it before editing.';void renderEditor();return;
    }
    if(!append)loadedVersion=page.version;
    loadedText=appendPage(loadedText,page);nextOffset=page.offset+page.lines;atEof=page.eof;
    void renderEditor();
    if(atEof&&loadedVersion&&workspaceForRead){
     try{
      const capability=unwrapRemote<{enabled:boolean;reason?:string;workspaceRoot?:string}>(await ctx.remote.workspaceSave.probe(sessionId,controller.signal));
      if(controller.signal.aborted||token!==readGeneration||selectedFile!==path||activeKey!==key)return;
      if(!capability.enabled||!capability.workspaceRoot||!sameWorkspaceRoot(capability.workspaceRoot,workspaceForRead)){
       canEdit=false;saveButton.disabled=true;saveState.textContent=!capability.enabled?(capability.reason??'Safe editing is unavailable for this Session.'):'The Session workspace changed; reopen the file before editing.';void renderEditor();return;
      }
      const relativePath=workspaceRelativePath(workspaceForRead,path);
      const coordinator=coordinators.get(key)??makeCoordinator(key);
      const draftId=localDraftKey(sessionId,capability.workspaceRoot,relativePath);
      let draft:LocalDraft|undefined;
      if(draftsEnabled){
       try{draft=await draftStore.get(draftId);}catch(draftError){saveState.textContent=translate(currentLocale,'draftStorageUnavailable')+(draftError instanceof Error?draftError.message:String(draftError));}
      }
      if(draft)hydratingDraftKeys.add(key);
      coordinator.load({sessionId,workspaceRoot:capability.workspaceRoot,path:relativePath,content:loadedText,version:loadedVersion});
      if(draft){
       if(draft.version===loadedVersion){
        if(draft.content!==loadedText)coordinator.edit(draft.content);
        else void draftStore.delete(draftId).catch(()=>undefined);
       }else{
        staleDrafts.set(key,draft);
       }
       hydratingDraftKeys.delete(key);
      }
      canEdit=true;updateSaveState(coordinator.state);updateRestoreDraftButton();void renderEditor();
     }catch(capabilityError){
      if(controller.signal.aborted||token!==readGeneration)return;
      canEdit=false;saveButton.disabled=true;saveState.textContent=translate(currentLocale,'safeEditingUnavailable')+(capabilityError instanceof Error?capabilityError.message:String(capabilityError));void renderEditor();
     }
    }
   }catch(error){if(controller.signal.aborted||token!==readGeneration)return;canEdit=false;loadedText=translate(currentLocale,'fileReadFailed')+(error instanceof Error?error.message:String(error));saveButton.disabled=true;saveState.textContent=translate(currentLocale,'readFailed');void renderEditor();}
   finally{requests.delete(controller);if(readController===controller)readController=undefined;}
  };
  const activateSession=(id:string|undefined)=>{
   if(id!==activeSessionId&&activeSessionId&&workspaceRoot)saveWorkspacePreferences();
   if(id!==activeSessionId&&hasUnsaved()&&!window.confirm(translate(currentLocale,'discardSessionChanges'))){sessionSelect.value=activeSessionId??'';return;}
   if(id!==activeSessionId){
    stopTerminalView();newTerminalButton.disabled=false;closeTerminalButton.disabled=false;terminalScreen.replaceChildren();gitSnapshot=undefined;gitStageButton.disabled=true;gitCommitButton.disabled=true;gitWriteState.textContent='';
    for(const coordinator of coordinators.values())coordinator.dispose();
    coordinators.clear();originalContent.clear();tabPaths.splice(0);activeKey=undefined;
   }
   generation++;readGeneration++;abortRequests();activeSessionId=id;selectedFile=undefined;loadedText='';loadedVersion=undefined;canEdit=false;diffVisible=false;expanded.clear();listings.clear();tabPaths.splice(0);activeKey=undefined;tree.replaceChildren();renderTabs();filePath.textContent='Select a file';
   const row=id?ctx.sessions.list.getSnapshot().byId[id]:undefined;
   workspaceRoot=typeof row?.cwd==='string'&&row.cwd.length?row.cwd:undefined;
   if(!id){showError(translate(localeSelect.value as Locale,'noSessions'));return;}
   if(!workspaceRoot){showError(translate(localeSelect.value as Locale,'noWorkingDirectory'));return;}
   preferences=preferenceStore.load(id,workspaceRoot);
   const withinRoot=(path:string)=>{try{workspaceRelativePath(workspaceRoot!,path);return true;}catch{return false;}};
   for(const path of preferences.openTabs)if(withinRoot(path))tabPaths.push(path);
   for(const path of preferences.expandedDirectories)if(withinRoot(path))expanded.add(path);
   lineWrap=preferences.lineWrap;fontSize=preferences.fontSize;
   themeSelect.value=preferences.theme;localeSelect.value=preferences.locale;explorerWidthSelect.value=String(preferences.explorerWidth);chatWidthSelect.value=String(preferences.chatWidth);bottomHeightSelect.value=String(preferences.bottomHeight);fontSizeSelect.value=String(preferences.fontSize);lineWrapSelect.checked=preferences.lineWrap;applyTheme();applyLayout();applyLocale();
   if(state.currentMode!==preferences.mode)state.switch(preferences.mode,{mode:state.currentMode,explorerWidth:preferences.explorerWidth,chatWidth:preferences.chatWidth,bottomHeight:preferences.bottomHeight,openTabs:tabPaths,activeFile:preferences.activeFile,explorerExpanded:true,bottomPanel:null,timestamp:Date.now()});
   const workbench=root.querySelector<HTMLElement>('.dsh-wb');if(workbench)workbench.dataset.mode=preferences.mode;
   editorAction('wrap').setAttribute('aria-pressed',String(lineWrap));
   showError(workspaceRoot);void loadDirectory(workspaceRoot,id,generation);if(!gitPanel.hidden)void refreshGit();
   for(const path of expanded)void loadDirectory(path,id,generation);
   const restoredFile=preferences.activeFile&&tabPaths.includes(preferences.activeFile)?preferences.activeFile:tabPaths[0];
   if(restoredFile)void openFile(restoredFile);
   editorAdapter?.destroy();editorAdapter=undefined;editor.replaceChildren();const placeholder=document.createElement('div');placeholder.className='dsh-wb-editor-placeholder';placeholder.textContent='Select a file from the workspace.';editor.append(placeholder);
   saveButton.disabled=true;saveState.textContent='Open a file to edit';
  };
  const renderSessions=()=>{
   const snapshot=ctx.sessions.list.getSnapshot();
   const previous=activeSessionId;
   sessionSelect.replaceChildren();
   for(const id of snapshot.ids){const row=snapshot.byId[id];if(!row)continue;const option=document.createElement('option');option.value=id;option.textContent=row.displayTitle||id;sessionSelect.append(option);}
   const next=previous&&snapshot.byId[previous]?previous:snapshot.ids[0];
   sessionSelect.value=next??'';
   if(next!==activeSessionId)activateSession(next);
   if(!next){activeSessionId=undefined;workspaceRoot=undefined;gitSnapshot=undefined;gitStageButton.disabled=true;gitCommitButton.disabled=true;gitWriteState.textContent='';showError(snapshot.phase==='loading'?'Loading sessions…':'No sessions available.');}
  };
  const createFile=async()=>{
   if(!activeSessionId||!workspaceRoot)return;
   const parent=selectedFile?workspaceRelativePath(workspaceRoot,selectedFile).split('/').slice(0,-1).join('/'):'';
   const proposed=(parent?parent+'/':'')+'untitled.txt';
   const entered=window.prompt('New workspace-relative file path (use / separators)',proposed);
   if(!entered)return;
   try{
    const absolute=absoluteFromRelative(entered);
    const relative=workspaceRelativePath(workspaceRoot,absolute);
    await unwrapRemote(ctx.remote.workspaceSave.save(activeSessionId,{workspaceRoot,path:relative,content:'',expectedVersion:null},undefined));
    refreshWorkspace();
    await openFile(absolute);
   }catch(error){saveState.textContent=translate(currentLocale,'createFailed')+(error instanceof Error?error.message:String(error));}
  };
  const renameFile=async()=>{
   if(!activeSessionId||!workspaceRoot||!selectedFile||!loadedVersion)return;
   const coordinator=activeCoordinator();
   if(!coordinator||coordinator.state.status!=='clean'){saveState.textContent=translate(currentLocale,'saveBeforeRename');return;}
   const oldRelative=workspaceRelativePath(workspaceRoot,selectedFile);
   const parts=oldRelative.split('/');
   const proposed=parts.slice(0,-1).concat('renamed-'+parts[parts.length-1]).filter(Boolean).join('/');
   const entered=window.prompt('New workspace-relative file path (use / separators)',proposed);
   if(!entered)return;
   try{
    const destination=absoluteFromRelative(entered);
    const destinationRelative=workspaceRelativePath(workspaceRoot,destination);
    const result=unwrapRemote<{version:string;sourceDeleted:boolean;partialReason?:string}>(await ctx.remote.workspaceSave.rename(activeSessionId,{workspaceRoot,path:oldRelative,destinationPath:destinationRelative,expectedVersion:loadedVersion},undefined));
    refreshWorkspace();
    if(!result.sourceDeleted){
     saveState.textContent=translate(currentLocale,'destinationPartial')+(result.partialReason??'source cleanup failed');
     await openFile(destination);
     return;
    }
    coordinator.dispose();coordinators.delete(activeKey!);originalContent.delete(activeKey!);staleDrafts.delete(activeKey!);void draftStore.delete(localDraftKey(activeSessionId,workspaceRoot,oldRelative)).catch(()=>undefined);
    const index=tabPaths.indexOf(selectedFile);if(index>=0)tabPaths.splice(index,1);
    activeKey=undefined;selectedFile=undefined;
    renderTabs();
    await openFile(destination);
   }catch(error){saveState.textContent=translate(currentLocale,'renameFailed')+(error instanceof Error?error.message:String(error));}
  };
  const deleteFile=async()=>{
   if(!activeSessionId||!workspaceRoot||!selectedFile||!loadedVersion)return;
   const coordinator=activeCoordinator();
   if(!coordinator||coordinator.state.status!=='clean'){saveState.textContent=translate(currentLocale,'saveBeforeDelete');return;}
   if(!window.confirm(translate(currentLocale,'deleteConfirm')+' '+selectedFile+'? '+(currentLocale==='zh-CN'?'此操作无法撤销。':'This cannot be undone.')))return;
   try{
    const relative=workspaceRelativePath(workspaceRoot,selectedFile);
    unwrapRemote(await ctx.remote.workspaceSave.delete(activeSessionId,{workspaceRoot,path:relative,expectedVersion:loadedVersion},undefined));
    const removedPath=selectedFile;
    closeTab(removedPath);
    refreshWorkspace();
    saveState.textContent=translate(currentLocale,'fileDeleted');
   }catch(error){saveState.textContent=translate(currentLocale,'deleteFailed')+(error instanceof Error?error.message:String(error));}
  };
  saveButton.addEventListener('click',()=>void activeCoordinator()?.save());
  root.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();void activeCoordinator()?.save();}});
  draftToggle.addEventListener('change',()=>{
   draftsEnabled=draftToggle.checked;
   try{if(draftsEnabled)localStorage.setItem('dsh-workbench-ide:local-drafts','enabled');else localStorage.removeItem('dsh-workbench-ide:local-drafts');}catch{}
   if(!draftsEnabled){staleDrafts.clear();updateRestoreDraftButton();void draftStore.clear().catch(error=>{saveState.textContent=translate(currentLocale,'clearDraftsFailed')+(error instanceof Error?error.message:String(error));});}
   else{
    for(const coordinator of coordinators.values()){
     const value=coordinator.state;
     if(value.status==='dirty'||value.status==='saving'||value.status==='conflict'||value.status==='error'){
      const doc=value.document;
      void draftStore.put({key:localDraftKey(doc.sessionId,doc.workspaceRoot,doc.path),sessionId:doc.sessionId,workspaceRoot:doc.workspaceRoot,path:doc.path,content:doc.content,version:doc.version,updatedAt:Date.now()}).catch(error=>{saveState.textContent=translate(currentLocale,'draftBackupFailed')+(error instanceof Error?error.message:String(error));});
     }
    }
   }
  });
  restoreDraftButton.addEventListener('click',()=>{
   if(!activeKey)return;
   const draft=staleDrafts.get(activeKey);
   const coordinator=activeCoordinator();
   if(!draft||!coordinator||coordinator.state.status!=='clean')return;
   if(!window.confirm('This draft was based on an older file version. Restore it on top of the current file buffer? The next save will use the current version guard.'))return;
   coordinator.edit(draft.content);
   staleDrafts.delete(activeKey);
   updateRestoreDraftButton();
  });
  editorAction('new-file').addEventListener('click',()=>void createFile());
  editorAction('rename').addEventListener('click',()=>void renameFile());
  editorAction('delete').addEventListener('click',()=>void deleteFile());
  editorAction('undo').addEventListener('click',()=>editorAdapter?.undo());
  editorAction('redo').addEventListener('click',()=>editorAdapter?.redo());
  editorAction('wrap').addEventListener('click',()=>{lineWrap=!lineWrap;editorAdapter?.setLineWrapping(lineWrap);editorAction('wrap').setAttribute('aria-pressed',String(lineWrap));saveWorkspacePreferences();});
  editorAction('font-down').addEventListener('click',()=>{fontSize=Math.max(10,fontSize-1);const host=editor.querySelector<HTMLElement>('.dsh-wb-code-editor');if(host)host.style.fontSize=fontSize+'px';saveWorkspacePreferences();});
  editorAction('font-up').addEventListener('click',()=>{fontSize=Math.min(24,fontSize+1);const host=editor.querySelector<HTMLElement>('.dsh-wb-code-editor');if(host)host.style.fontSize=fontSize+'px';saveWorkspacePreferences();});
  editorAction('diff').addEventListener('click',()=>{diffVisible=!diffVisible;editorAction('diff').setAttribute('aria-pressed',String(diffVisible));if(diffVisible)renderDiff();else void renderEditor();});
  treeSearch.addEventListener('input',renderTree);
  root.querySelector<HTMLButtonElement>('.dsh-wb-open-settings')!.addEventListener('click',()=>settingsDialog.showModal());
  bottomHeightSelect.addEventListener('input',()=>{preferences={...preferences,bottomHeight:Number(bottomHeightSelect.value)};applyLayout();saveWorkspacePreferences();});
  fontSizeSelect.addEventListener('input',()=>{fontSize=Number(fontSizeSelect.value);const host=editor.querySelector<HTMLElement>('.dsh-wb-code-editor');if(host)host.style.fontSize=fontSize+'px';saveWorkspacePreferences();});
  lineWrapSelect.addEventListener('change',()=>{lineWrap=lineWrapSelect.checked;editorAdapter?.setLineWrapping(lineWrap);editorAction('wrap').setAttribute('aria-pressed',String(lineWrap));saveWorkspacePreferences();});
  themeSelect.addEventListener('change',()=>{applyTheme();saveWorkspacePreferences();});
  localeSelect.addEventListener('change',()=>{applyLocale();saveWorkspacePreferences();});
  explorerWidthSelect.addEventListener('input',()=>{preferences={...preferences,explorerWidth:Number(explorerWidthSelect.value)};applyLayout();saveWorkspacePreferences();});
  chatWidthSelect.addEventListener('input',()=>{preferences={...preferences,chatWidth:Number(chatWidthSelect.value)};applyLayout();saveWorkspacePreferences();});
  workspaceSearchButton.addEventListener('click',()=>void searchWorkspaceNames());
  treeSearch.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void searchWorkspaceNames();}});
  refreshButton.addEventListener('click',()=>{if(!activeSessionId||!workspaceRoot)return;listings.clear();void loadDirectory(workspaceRoot,activeSessionId,generation);for(const path of expanded)void loadDirectory(path,activeSessionId,generation);});
  sessionSelect.addEventListener('change',()=>activateSession(sessionSelect.value||undefined));
  updateRestoreDraftButton();
  renderSessions();
  const stopSessions=ctx.sessions.list.subscribe(renderSessions);
  ctx.effect?.(()=>()=>{stopSessions();abortRequests();editorAdapter?.destroy();for(const coordinator of coordinators.values())coordinator.dispose();coordinators.clear();});
  saveState.title=translate(currentLocale,'guardedWriteHint');
 };
 const slots=ctx.slots;
 if(slots?.register){const dispose=slots.register('workbench.main',mount);if(typeof dispose==='function')ctx.effect?.(()=>{dispose();});}
 else if(typeof document!=='undefined'){const root=document.createElement('div');root.id='dsh-workbench-ide-root';document.body.append(root);mount(root);ctx.effect?.(()=>()=>{root.remove();});}
 return unmountSaveRemote;
}
export default apply;