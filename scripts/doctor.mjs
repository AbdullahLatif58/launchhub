import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { ROOT } from '../server/app.mjs';
import { join } from 'node:path';

console.log('LaunchHub Recorder setup check');
console.log('Project:',ROOT);
console.log('Node:',process.version);
const pkg=JSON.parse(await readFile(join(ROOT,'package.json'),'utf8'));console.log('Version:',pkg.version);
for(const file of ['recordings/nxgntools.uiv.txt','recordings/tinylaunch.uiv.txt','recordings/aipulse.uiv.txt','recordings/findasaas.uiv.txt','recordings/directree.uiv.txt','recordings/alternativeto.uiv.txt','recordings/curateclick.uiv.txt','shared/recording.js','app/layout.tsx','app/api/[...path]/route.ts','components/forms/ProductField.tsx','extension/src/manifest.json']){
  try{await access(join(ROOT,file),constants.R_OK);console.log('OK:',file);}catch{console.log('MISSING:',file);process.exitCode=1;}
}
const port=Number(process.env.PORT||3000);
try{
  const response=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(1500)});
  const data=await response.json();console.log(data.ok?'Server is running.':'Another app is using this port.');
}catch{console.log('Server is stopped. Start it with npm run dev.');}
console.log('Uses Next.js and local SQLite + recording storage. Run npm install first; no Docker required.');
