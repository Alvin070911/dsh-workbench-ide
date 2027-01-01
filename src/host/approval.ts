import type {WorkbenchConfig} from '../shared/types.js';
import {resolveApprovalMode} from '../shared/approval-rules.js';
export type NativeApprovalPolicy='ask'|'never';
export interface NativeApprovalService{setPolicy(agent:unknown,policy:NativeApprovalPolicy):void}
/** Bridges plugin policy to DSH's durable per-agent approval policy. It never manufactures a grant. */
export class ApprovalAdapter{
 private readonly mode:ReturnType<typeof resolveApprovalMode>['mode'];
 constructor(private readonly service?:NativeApprovalService,config:WorkbenchConfig={}){this.mode=resolveApprovalMode(config,!!service).mode;}
 get effectiveMode(){return this.mode;}
 applyToAgent(agent:unknown):boolean{
  if(!this.service)return false;
  try{this.service.setPolicy(agent,'ask');return true;}catch{return false;}
 }
}
