export type ApprovalOutcome='allowed-once'|'rejected'|'cancelled';
export interface ApprovalRequestView{toolName:string;callId?:string;reason?:string;displayReason?:unknown;signal?:AbortSignal}
export interface PendingApproval{ id:number;sessionId:string;toolName:string;callId?:string;reason?:string;displayReason?:unknown }
type PendingEntry={view:PendingApproval;resolve:(outcome:ApprovalOutcome)=>void;signal?:AbortSignal;abort?:()=>void};
/** One-shot, abort-aware approval queue. It never defaults to allow. */
export class ApprovalQueue{
 private sequence=0;
 private entries=new Map<number,PendingEntry>();
 constructor(private readonly changed:()=>void=()=>{}){}
 get pending():PendingApproval[]{return [...this.entries.values()].map(entry=>entry.view);}
 ask(request:ApprovalRequestView,sessionId:string):Promise<ApprovalOutcome>{
  if(request.signal?.aborted)return Promise.resolve('cancelled');
  const id=++this.sequence;
  return new Promise(resolve=>{
   const entry:PendingEntry={view:{id,sessionId,toolName:request.toolName,...(request.callId===undefined?{}:{callId:request.callId}),...(request.reason===undefined?{}:{reason:request.reason}),...(request.displayReason===undefined?{}:{displayReason:request.displayReason})},resolve,...(request.signal?{signal:request.signal}:{})};
   if(request.signal){entry.abort=()=>this.finish(id,'cancelled');request.signal.addEventListener('abort',entry.abort,{once:true});}
   this.entries.set(id,entry);this.notify();
  });
 }
 decide(id:number,outcome:'allowed-once'|'rejected'):boolean{return this.finish(id,outcome);}
 dispose():void{for(const id of [...this.entries.keys()])this.finish(id,'cancelled');}
 private finish(id:number,outcome:ApprovalOutcome):boolean{
  const entry=this.entries.get(id);if(!entry)return false;
  this.entries.delete(id);if(entry.signal&&entry.abort)entry.signal.removeEventListener('abort',entry.abort);
  entry.resolve(outcome);this.notify();return true;
 }
 private notify():void{try{this.changed();}catch{/* UI rendering must not alter the approval decision. */}}
}
