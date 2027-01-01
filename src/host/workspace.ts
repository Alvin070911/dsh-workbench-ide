/** Session-scoped read bridge to DSH's workspaceFiles service. The service is read-only. */
export interface WorkspaceLocation { path:string; hostId?:string }
export interface WorkspaceFilesService{
 scopeOf(sessionId:string,signal?:AbortSignal):Promise<unknown|undefined>;
 list(scope:unknown,location:WorkspaceLocation,signal:AbortSignal):Promise<unknown>;
 read(scope:unknown,location:WorkspaceLocation,range:{offset?:number;limit?:number},signal:AbortSignal):Promise<unknown>;
 stat(scope:unknown,location:WorkspaceLocation,signal:AbortSignal):Promise<unknown>;
}
export class WorkspaceAdapter{
 constructor(private readonly files?:WorkspaceFilesService){}
 get available(){return!!this.files;}
 async scope(sessionId:string,signal?:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.files.scopeOf(sessionId,signal);if(!scope)throw Error('Session workspace unavailable');return scope;}
 async list(sessionId:string,location:WorkspaceLocation,signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.list(scope,location,signal);}
 async read(sessionId:string,location:WorkspaceLocation,range:{offset?:number;limit?:number},signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.read(scope,location,range,signal);}
 async stat(sessionId:string,location:WorkspaceLocation,signal:AbortSignal){if(!this.files)throw Error('Workspace files unavailable');const scope=await this.scope(sessionId,signal);return this.files.stat(scope,location,signal);}
}
