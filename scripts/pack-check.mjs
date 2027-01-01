import {execFileSync} from 'node:child_process';
const allowed=['package.json','dist/host/','dist/client/','dist/shared/','cordis.patch.yml','README.md','LICENSE','src/host/types.ts'];
const files=JSON.parse(execFileSync('npm',['pack','--dry-run','--json'],{encoding:'utf8'}))[0].files.map(f=>f.path);
const bad=files.filter(p=>!allowed.some(a=>a.endsWith('/')?p.startsWith(a):p===a));
const missing=allowed.filter(a=>!files.some(p=>a.endsWith('/')?p.startsWith(a):p===a));
if(bad.length||missing.length){console.error({bad,missing,files});process.exit(1);}
console.log('pack whitelist OK:',files.length,'files');
