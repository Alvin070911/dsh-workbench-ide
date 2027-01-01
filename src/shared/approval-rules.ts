import type {ApprovalDecision,ApprovalRequest,WorkbenchConfig} from './types.js';
import type {ApprovalMode} from './protocol.js';
const DEFAULT_GUARDS=['rm -rf /','sudo ','mkfs','dd if=','shutdown','reboot','curl * | sh','wget * | sh'];
export function isHardGuardCommand(command:string,guards:string[]=DEFAULT_GUARDS):boolean{
 const normalized=command.toLowerCase().replace(/\s+/g,' ').trim();
 return guards.some(rule=>{const pattern=rule.toLowerCase().replace(/\s+/g,' ').trim().split('*').map(part=>part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*');return new RegExp(pattern,'i').test(normalized);});
}
export function resolveApprovalMode(config:WorkbenchConfig,available:boolean):{mode:ApprovalMode;warnings:string[]}{const warnings:string[]=[];let mode=config.approvalMode??'auto-policy';if(mode==='bypass'){mode='manual';warnings.push('bypass is not supported by the documented DSH approval policy API; forced to manual even when allowBypass is true.');}if(!available){mode='manual';warnings.push('Approval pipeline unavailable; fail-closed to manual.');}return{mode,warnings};}
export function evaluateApproval(request:ApprovalRequest,mode:ApprovalMode,guards?:string[]):ApprovalDecision{if(request.kind==='command'&&isHardGuardCommand(request.command??'',guards))return{allowed:false,mode:'manual',requiresHuman:true,reason:'Hard guard matched; human approval or host denial required.'};if(mode==='manual')return{allowed:false,mode,requiresHuman:true,reason:'Manual approval required.'};if(mode==='bypass')return{allowed:false,mode:'manual',requiresHuman:true,reason:'Bypass is unsupported by the native DSH approval policy API; manual approval remains required.'};return{allowed:false,mode,requiresHuman:true,reason:'Must be evaluated by DSH formal approval policy.'};}
