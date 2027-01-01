import{PLUGIN_ID,PROTOCOL_VERSION,RPC_CHANNEL}from'../shared/protocol.js';
import{LayoutStateMachine}from'./state/layout.js';
import{createEditor}from'./editor/adapter.js';
import{ApprovalQueue}from'./approval.js';
import workbenchCss from'./styles/workbench.css';

export const name=PLUGIN_ID;
export const inject=['remote','sessions','slots'];

export function apply(ctx:any):void{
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
   const reason=item.reason;
   if(reason){const detail=document.createElement('p');detail.textContent=reason;card.append(detail);}
   const actions=document.createElement('div');actions.className='dsh-wb-approval-actions';
   const allow=document.createElement('button');allow.type='button';allow.textContent='Allow once';allow.addEventListener('click',()=>queue.decide(item.id,'allowed-once'));
   const reject=document.createElement('button');reject.type='button';reject.textContent='Reject';reject.addEventListener('click',()=>queue.decide(item.id,'rejected'));
   actions.append(allow,reject);card.append(actions);approvalPanel.append(card);
  }
 };
 if(typeof document!=='undefined')ensureApprovalPanel();
 const remote=ctx.remote;
 const stopApproval=remote?.$on?.('approval/request',function(this:unknown,request:any,next:()=>Promise<'allowed-once'|'rejected'|'cancelled'>){
  const sessionId=ctx.sessions?.scopeOf?.(this);
  // Do not claim requests outside a session owned by this Client scope.
  if(typeof sessionId!=='string')return next();
  return queue.ask(request,sessionId);
 });
 ctx.effect?.(()=>{queue.dispose();if(typeof stopApproval==='function')stopApproval();approvalPanel?.remove();approvalPanel=undefined;});
 const mount=(root:HTMLElement)=>{
  if(!document.getElementById('dsh-workbench-ide-style')){const style=document.createElement('style');style.id='dsh-workbench-ide-style';style.textContent=workbenchCss;document.head.append(style);}
  root.innerHTML=`<section class="dsh-wb" data-mode="ide"><header><strong>DSH Workbench IDE</strong><nav><button data-mode="agent">Agent</button><button data-mode="ide">IDE</button></nav></header><div class="dsh-wb-body"><aside>Explorer</aside><main><div class="dsh-wb-tabs">Welcome</div><div class="dsh-wb-editor">Select a file from the workspace.</div></main><aside>Chat</aside></div><footer><button>Terminal</button><button>Problems</button><span class="dsh-wb-status">Connecting…</span></footer></section>`;
  ensureApprovalPanel(root);renderApprovals();
  root.querySelectorAll<HTMLButtonElement>('button[data-mode]').forEach(b=>b.addEventListener('click',()=>{const mode=b.dataset.mode as 'agent'|'ide';state.switch(mode,{mode:state.currentMode,explorerWidth:240,chatWidth:320,bottomHeight:180,openTabs:[],activeFile:null,explorerExpanded:true,bottomPanel:null,timestamp:Date.now()});const app=root.querySelector<HTMLElement>('.dsh-wb');if(app)app.dataset.mode=mode;}));
  const status=root.querySelector<HTMLElement>('.dsh-wb-status');
  const request={pluginId:PLUGIN_ID,protocolVersion:PROTOCOL_VERSION,clientBuild:'0.1.0-alpha.1'};
  fetch(RPC_CHANNEL,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(request)}).then(async response=>{if(!response.ok)throw new Error('handshake HTTP '+response.status);return response.json();}).then((r:any)=>{if(status)status.textContent=r?.compatible?'Connected':'Protocol mismatch — native view available';}).catch(()=>{if(status)status.textContent='Host unavailable — read-only fallback';});
  const editor=root.querySelector<HTMLElement>('.dsh-wb-editor');if(editor)void createEditor(editor,editor.textContent??'',()=>{}).catch(()=>{if(editor)editor.contentEditable='false';});
 };
 const slots=ctx.slots;
 if(slots?.register){const dispose=slots.register('workbench.main',mount);if(typeof dispose==='function')ctx.effect?.(()=>{dispose();});}
 else if(typeof document!=='undefined'){const root=document.createElement('div');root.id='dsh-workbench-ide-root';document.body.append(root);mount(root);ctx.effect?.(()=>()=>{root.remove();});}
}
export default apply;
