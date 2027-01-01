import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
await mkdir('dist/client',{recursive:true});
// DSH browser client-module artifact: bundled lazy-CJS entry; no Node built-ins.
await build({entryPoints:['src/client/index.ts'],outfile:'dist/client/index.js',bundle:true,platform:'browser',format:'cjs',target:['es2022'],sourcemap:true,external:[],loader:{'.css':'css'},banner:{js:'/* DSH client module bundle; browser-only. */'}});
