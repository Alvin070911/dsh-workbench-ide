import type {ApprovalMode,ResolvedConfig,WorkbenchMode} from './protocol.js';
export interface WorkbenchConfig extends Partial<Omit<ResolvedConfig,'terminal'|'diagnostics'>>{terminal?:Partial<ResolvedConfig['terminal']>;diagnostics?:Partial<ResolvedConfig['diagnostics']>;hardGuardCommands?:string[]}
export interface LayoutSnapshot{mode:WorkbenchMode;explorerWidth:number;chatWidth:number;bottomHeight:number;openTabs:string[];activeFile:string|null;explorerExpanded:boolean;bottomPanel:'terminal'|'problems'|null;timestamp:number}
export interface ApprovalRequest{kind:'file-write'|'command';target:string;command?:string;reason?:string}
export interface ApprovalDecision{allowed:boolean;mode:ApprovalMode;requiresHuman:boolean;reason:string}
export interface WorkspaceFile{path:string;content?:string;kind:'file'|'directory';modified?:number}
export interface Diagnostic{file:string;line:number;column?:number;severity:'error'|'warning'|'info';message:string;source?:string}
export type {WorkbenchMode} from './protocol.js';