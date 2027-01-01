import {build} from 'esbuild';
import {mkdir,readFile,writeFile,rm} from 'node:fs/promises';
await mkdir('dist/client',{recursive:true});
const temporary='dist/client/.entry.cjs';
await build({entryPoints:['src/client/index.ts'],outfile:temporary,bundle:true,platform:'browser',format:'cjs',target:['es2022'],sourcemap:false,external:[],loader:{'.css':'text'}});
const body=await readFile(temporary,'utf8');
const registration="/* DSH lazy-CJS factory registration. */\nwindow.__ModuleLoader__.load({id:'dsh-workbench-ide',factory:function(require){const module={exports:{}};const exports=module.exports;(function(require,module,exports){\n"+body+"\n})(require,module,exports);return module.exports;}});\n";
await writeFile('dist/client/index.js',registration);
await rm(temporary,{force:true});
