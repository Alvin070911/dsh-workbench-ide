import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
await mkdir('dist/host',{recursive:true}); await mkdir('dist/shared',{recursive:true}); await mkdir('dist/client',{recursive:true});
await build({entryPoints:['src/host/index.ts','src/host/adapter.ts','src/host/approval.ts','src/host/workspace.ts','src/host/terminal.ts','src/host/diagnostics.ts'],outdir:'dist/host',bundle:false,platform:'node',format:'esm',target:'node24',sourcemap:true,packages:'external'});
await build({entryPoints:['src/shared/protocol.ts','src/shared/types.ts','src/shared/approval-rules.ts','src/shared/i18n/index.ts'],outdir:'dist/shared',bundle:false,platform:'neutral',format:'esm',target:'es2022',sourcemap:true});
execFileSync('npx',['tsc','--emitDeclarationOnly','--declaration','--outDir','dist/host','--rootDir','src','-p','tsconfig.json'],{stdio:'inherit'});
execFileSync('npx',['tsc','--emitDeclarationOnly','--declaration','--outDir','dist/client','--rootDir','src','-p','tsconfig.json'],{stdio:'inherit'});
await build({entryPoints:['src/client/state/layout.ts'],outdir:'dist/client/state',bundle:false,platform:'browser',format:'esm',target:'es2022'});\nawait import('./build-client.mjs');
