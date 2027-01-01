/** Read-only bridge to DSH's session-scoped workspaceFiles API. Writes must go through the guarded DSH fs/tool pipeline. */
export interface WorkspaceFilesService{
 scopeOf(sessionId:string,signal?:AbortSignal):Promise<unknown|undefined>;
 list(scope:unknown,path:string,signal:AbortSignal):Promise<unknown>;
 read(scope:unknown,path:string,range:unknown,signal:AbortSignal):Promise<unknown>;
 stat(scope:unknown,path:string,signal:AbortSignal):Promise<unknown>;
}
export class WorkspaceAdapter{
 constructor(private readonly files?:WorkspaceFilesService){}
 get available(){return!!this.files;}
 async scope(sessionId:string,signal?:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.files.scopeOf(sessionId,signal);if(!scope)throw Error('Session workspace unavailable');return scope;}
 async list(sessionId:string,path:string,signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.list(scope,path,signal);}
 async read(sessionId:string,path:string,range:unknown,signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.read(scope,path,range,signal);}
 async stat(sessionId:string,path:string,signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.stat(scope,path,signal);}
}
