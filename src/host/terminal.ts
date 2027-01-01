/** Session-owned terminal bridge. It deliberately uses openForAgent, never the unrestricted user-shell create API. */
export interface TerminalControllerService{
 openForAgent(agent:unknown,request:unknown,signal:AbortSignal):Promise<unknown>;
 readScreen(agent:unknown,id:unknown,request:unknown):Promise<unknown>;
 attach(agent:unknown,id:unknown,signal:AbortSignal):unknown;
 close(agent:unknown,id:unknown):Promise<void>;
}
export class ManagedTerminal{
 constructor(private readonly controller?:TerminalControllerService){}
 get effectiveMode(){return this.controller?'managed-shell' as const:'readonly-log' as const;}
 async open(agent:unknown,request:unknown,signal:AbortSignal){if(!this.controller)throw Error('Managed terminal unavailable');return this.controller.openForAgent(agent,request,signal);}
 async readScreen(agent:unknown,id:unknown,request:unknown){if(!this.controller)throw Error('Managed terminal unavailable');return this.controller.readScreen(agent,id,request);}
 attach(agent:unknown,id:unknown,signal:AbortSignal){if(!this.controller)throw Error('Managed terminal unavailable');return this.controller.attach(agent,id,signal);}
 async close(agent:unknown,id:unknown){if(!this.controller)throw Error('Managed terminal unavailable');return this.controller.close(agent,id);}
}
