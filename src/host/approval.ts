import type {WorkbenchConfig} from '../shared/types.js';
import {resolveApprovalMode} from '../shared/approval-rules.js';
export type NativeApprovalPolicy='ask'|'never';
export interface NativeApprovalService{setPolicy(agent:unknown,policy:NativeApprovalPolicy):void}
interface InitializingAgent{session:{append(type:'approval/policy',data:{policy:'ask'}):unknown}}
/** Bridges to DSH's durable per-agent policy without ever manufacturing a grant. */
export class ApprovalAdapter{
 private readonly mode:ReturnType<typeof resolveApprovalMode>['mode'];
 constructor(private readonly service?:NativeApprovalService,config:WorkbenchConfig={}){this.mode=resolveApprovalMode(config,!!service).mode;}
 get effectiveMode(){return this.mode;}
 /** Change an already-live Agent through DSH's user-visible policy-switch API. */
 applyToAgent(agent:unknown):boolean{
  if(!this.service)return false;
  try{this.service.setPolicy(agent,'ask');return true;}catch{return false;}
 }
 /** Initialize a just-created Agent before its first prompt, using the official durable session event. */
 initializeAgent(agent:unknown):boolean{
  if(!this.service||!agent||typeof agent!=='object')return false;
  const session=(agent as InitializingAgent).session;
  if(!session||typeof session.append!=='function')return false;
  try{session.append('approval/policy',{policy:'ask'});return true;}catch{return false;}
 }
}
