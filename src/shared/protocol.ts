export const PLUGIN_ID='dsh-workbench-ide' as const;
export const RPC_CHANNEL='/dsh-workbench-ide/v1' as const;
export const PROTOCOL_VERSION='1.0.0' as const;
export type WorkbenchMode='agent'|'ide';
export type ApprovalMode='manual'|'auto-policy'|'bypass';
export type EditorEngine='auto'|'codemirror'|'monaco'|'readonly';
export type TerminalEffectiveMode='managed-shell'|'readonly-log'|'disabled';
export type DiagnosticsEffectiveMode='lsp'|'static'|'disabled';
export interface TerminalConfig{enabled:boolean;mode:'managed-shell';effectiveMode:TerminalEffectiveMode}
export interface DiagnosticsConfig{enabled:boolean;preferLsp:boolean;effectiveMode:DiagnosticsEffectiveMode}
export interface ResolvedConfig{defaultMode:WorkbenchMode;restoreLayoutSnapshot:boolean;approvalMode:ApprovalMode;approvalUnavailableFallback:'manual';allowBypass:boolean;editorEngine:EditorEngine;inlineCompletionEnabled:boolean;terminal:TerminalConfig;diagnostics:DiagnosticsConfig;locale:'auto'|'zh-CN'|'en';showNativeViewFallback:boolean}
export interface HostCapabilities{connection:boolean;webServer:boolean;workspace:boolean;tools:boolean;approval:boolean;shell:boolean;terminalMode:TerminalEffectiveMode;diagnosticsMode:DiagnosticsEffectiveMode;editor:'host'|'codemirror'|'readonly'}
export interface HandshakeRequest{pluginId:typeof PLUGIN_ID;protocolVersion:string;clientBuild:string}
export interface HandshakeResponse{pluginId:typeof PLUGIN_ID;protocolVersion:typeof PROTOCOL_VERSION;compatible:boolean;warnings:string[];capabilities:HostCapabilities;resolvedConfig:ResolvedConfig}
export interface CapabilityProbeResult{available:boolean;reason?:string}
export interface DegradationWarning{code:string;message:string}