import type {HandshakeRequest,HandshakeResponse,ResolvedConfig} from '../shared/protocol.js';
import {PLUGIN_ID,PROTOCOL_VERSION,RPC_CHANNEL} from '../shared/protocol.js';
import type {WorkbenchConfig} from '../shared/types.js';
import {isHardGuardCommand,resolveApprovalMode} from '../shared/approval-rules.js';
import {applyCapabilityDowngrades,probeCapabilities,type HostContextLike} from './adapter.js';
import {ApprovalAdapter} from './approval.js';
import {WorkspaceSaveService} from './save-remote.js';
import {WorkspaceLspService} from './lsp-remote.js';\nimport {WorkspaceGitService} from './git-remote.js';
export{PLUGIN_ID,RPC_CHANNEL,PROTOCOL_VERSION};export const name=PLUGIN_ID;export const inject=['connection','webServer','fs','sandboxPolicy'];
const defaults:ResolvedConfig={defaultMode:'ide',restoreLayoutSnapshot:true,approvalMode:'auto-policy',approvalUnavailableFallback:'manual',allowBypass:false,editorEngine:'auto',inlineCompletionEnabled:false,terminal:{enabled:true,mode:'managed-shell',effectiveMode:'readonly-log'},diagnostics:{enabled:true,preferLsp:true,effectiveMode:'static'},locale:'auto',showNativeViewFallback:true};
export function resolveConfig(input:WorkbenchConfig,approvalAvailable:boolean,caps:ReturnType<typeof probeCapabilities>){const r=resolveApprovalMode(input,approvalAvailable);const config:ResolvedConfig={...defaults,...input,approvalMode:r.mode,approvalUnavailableFallback:'manual',allowBypass:input.allowBypass===true,terminal:{...defaults.terminal,...input.terminal,effectiveMode:caps.terminalMode},diagnostics:{...defaults.diagnostics,...input.diagnostics,effectiveMode:caps.diagnosticsMode}};return{config:applyCapabilityDowngrades(config,caps),warnings:r.warnings};}
export function handshake(req:HandshakeRequest,config:ResolvedConfig,caps:ReturnType<typeof probeCapabilities>,warnings:string[]=[]):HandshakeResponse{const compatible=req.pluginId===PLUGIN_ID&&req.protocolVersion===PROTOCOL_VERSION;return{pluginId:PLUGIN_ID,protocolVersion:PROTOCOL_VERSION,compatible,warnings:compatible?warnings:[...warnings,`Protocol mismatch: host=${PROTOCOL_VERSION}, client=${req.protocolVersion}`],capabilities:caps,resolvedConfig:config};}
export function apply(ctx:HostContextLike,raw:WorkbenchConfig={}):void{const caps=probeCapabilities(ctx);const pluginContext=ctx as HostContextLike&{plugin?:(plugin:unknown)=>unknown};if(typeof pluginContext.plugin!=='function')throw new Error('Cordis plugin registration is unavailable; guarded save service was not mounted.');pluginContext.plugin(WorkspaceSaveService);if(ctx.lsp)pluginContext.plugin(WorkspaceLspService);if(ctx.subprocess)pluginContext.plugin(WorkspaceGitService);const approvalService=ctx.approval as {setPolicy?:(agent:unknown,policy:'ask'|'never')=>void}|undefined;const approvalAvailable=typeof approvalService?.setPolicy==='function';const resolved=resolveConfig(raw,approvalAvailable,caps);const webServer=ctx.webServer as {register?:(route:{kind:'exact';path:string;handler:(req:AsyncIterable<Uint8Array>&{method?:string},res:{statusCode:number;setHeader(name:string,value:string):void;end(body?:string):void},peer?:unknown)=>void|Promise<void>})=>(()=>void)}|undefined;
 const dispose=webServer?.register?.({kind:'exact',path:RPC_CHANNEL,handler:async(req,res,peer)=>{
   if(!peer){res.statusCode=401;res.end('unauthorized');return;}
   if(req.method!=='POST'){res.statusCode=405;res.setHeader('Allow','POST');res.end('method not allowed');return;}
   try{let body='';for await(const chunk of req){body+=new TextDecoder().decode(chunk);if(body.length>65536)throw new Error('request too large');}
     const request=JSON.parse(body) as HandshakeRequest;
     const response=handshake(request,resolved.config,caps,resolved.warnings);
     res.statusCode=200;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(response));
   }catch{res.statusCode=400;res.end('invalid handshake');}
 }});
 if(typeof dispose==='function')ctx.effect?.(()=>dispose);
 // DSH approval policy is per-session. Both manual and auto-policy conservatively map to native 'ask'.
 // 'bypass' is downgraded by resolveApprovalMode until a documented native bypass capability exists.
 const getApprovalAdapter=()=>{const service=ctx.approval as {setPolicy?:(agent:unknown,policy:'ask'|'never')=>void}|undefined;if(typeof service?.setPolicy!=='function')return undefined;return new ApprovalAdapter(service as {setPolicy:(agent:unknown,policy:'ask'|'never')=>void},raw);};
 const agents=ctx.agents as {list?:()=>unknown[]}|undefined;
 for(const agent of agents?.list?.()??[])getApprovalAdapter()?.applyToAgent(agent);
 const eventContext=ctx as HostContextLike&{on?:(event:'agent/created',listener:(payload:{agent:unknown})=>void)=>unknown};
 const stopCreated=eventContext.on?.('agent/created',payload=>{getApprovalAdapter()?.initializeAgent(payload.agent);});
 if(typeof stopCreated==='function')ctx.effect?.(()=>stopCreated as ()=>void);
 // DSH ToolGuard is a monotonic final denial hook, after pre-execute/approval and before tool dispatch.
 const tools=ctx.tools as {guard?:(guard:(exec:{name:string;arguments:unknown})=>string|undefined)=>()=>void}|undefined;
 const removeGuard=tools?.guard?.(exec=>{
   const candidates:string[]=[];
   const visit=(value:unknown,depth=0):void=>{
     if(depth>5||value==null)return;
     if(typeof value==='string'){candidates.push(value);return;}
     if(Array.isArray(value)){for(const item of value)visit(item,depth+1);return;}
     if(typeof value==='object'){for(const [key,item] of Object.entries(value as Record<string,unknown>)){if(['command','cmd','script','shell','code'].includes(key.toLowerCase()))visit(item,depth+1);}}
   };
   visit(exec.arguments);
   if(candidates.some(command=>isHardGuardCommand(command,raw.hardGuardCommands)))return 'Blocked by dsh-workbench-ide hardGuardCommands. Manual intervention is required; the tool was not dispatched.';
   return undefined;
 });
 if(typeof removeGuard==='function')ctx.effect?.(()=>removeGuard);}
export default apply;