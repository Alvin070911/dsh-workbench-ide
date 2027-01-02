/** Stable per-Session terminal view identities with rotation after an explicit close. */
export type TerminalTokenFactory=()=>string;

let fallbackSequence=0;
function createTerminalToken():string{
 if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')return crypto.randomUUID();
 fallbackSequence+=1;
 return Date.now().toString(36)+'-'+fallbackSequence.toString(36);
}

/** Keeps a terminal identity while switching Sessions and creates a fresh identity after close. */
export class SessionTerminalRegistry{
 private readonly tokens=new Map<string,string>();
 constructor(private readonly createToken:TerminalTokenFactory=createTerminalToken){}
 current(sessionId:string):string{
  const existing=this.tokens.get(sessionId);
  if(existing)return existing;
  const token=this.createToken();
  this.tokens.set(sessionId,token);
  return token;
 }
 rotate(sessionId:string):string{
  const token=this.createToken();
  this.tokens.set(sessionId,token);
  return token;
 }
}
