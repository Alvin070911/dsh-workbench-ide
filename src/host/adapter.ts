import type {HostCapabilities,ResolvedConfig} from '../shared/protocol.js';
export interface HostContextLike{effect?(callback:()=>void|(()=>void)):void;[key:string]:unknown}
export function probeService(ctx:HostContextLike,name:string){try{const v=ctx[name];return{available:v!==undefined&&v!==null};}catch(e){return{available:false,reason:e instanceof Error?e.message:'probe failed'};}}
function hasMethods(value:unknown,names:string[]):boolean{return!!value&&typeof value==='object'&&names.every(name=>typeof(value as Record<string,unknown>)[name]==='function');}
export function probeCapabilities(ctx:HostContextLike):HostCapabilities{
 const connection=probeService(ctx,'connection').available;
 const webServer=hasMethods(ctx.webServer,['register']);
 const workspace=hasMethods(ctx.workspaceFiles,['scopeOf','list','read','stat']);
 const tools=hasMethods(ctx.tools,['guard']);
 const approval=hasMethods(ctx.approval,['setPolicy']);
 const shell=hasMethods(ctx.terminalController,['environment','shells','list','create','watch','retain','attach','close']);
 const diagnostics=hasMethods(ctx.lsp,['query']);
 return{connection,webServer,workspace,tools,approval,shell,terminalMode:shell?'managed-shell':'readonly-log',diagnosticsMode:diagnostics?'lsp':'disabled',editor:'codemirror'};
}
export function applyCapabilityDowngrades(c:ResolvedConfig,p:HostCapabilities):ResolvedConfig{return{...c,terminal:{...c.terminal,effectiveMode:c.terminal.enabled?p.terminalMode:'disabled'},diagnostics:{...c.diagnostics,effectiveMode:c.diagnostics.enabled&&c.diagnostics.preferLsp?p.diagnosticsMode:'disabled'}};}
