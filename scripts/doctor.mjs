import { access, readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { ROOT } from '../server/app.mjs';
import {isPostgresConfigured} from '../server/db/prisma.mjs';
import { join } from 'node:path';

console.log('LaunchHub Recorder setup check');
console.log('Project:',ROOT);
console.log('Node:',process.version);
const pkg=JSON.parse(await readFile(join(ROOT,'package.json'),'utf8'));console.log('Version:',pkg.version);
for(const file of ['recordings/nxgntools.uiv.txt','recordings/tinylaunch.uiv.txt','recordings/aipulse.uiv.txt','recordings/findasaas.uiv.txt','recordings/directree.uiv.txt','recordings/alternativeto.uiv.txt','recordings/curateclick.uiv.txt','server/src/shared/recording.js','server/src/app/layout.tsx','server/src/app/api/[...path]/route.ts','server/src/frontend/components/forms/CanonicalProductForm.tsx','server/src/frontend/components/platforms/PlatformAccountsPage.tsx','server/platforms/auth/credential-vault.mjs','extension/src/manifest.json']){
  try{await access(join(ROOT,file),constants.R_OK);console.log('OK:',file);}catch{console.log('MISSING:',file);process.exitCode=1;}
}
const port=Number(process.env.PORT||3000);
try{
  const response=await fetch(`http://127.0.0.1:${port}/api/health`,{signal:AbortSignal.timeout(1500)});
  const data=await response.json();console.log(data.ok?'Server is running.':'Another app is using this port.');
}catch{console.log('Server is stopped. Start it with npm run dev.');}
console.log(isPostgresConfigured()?'Uses Next.js and the configured RWLA PostgreSQL database.':'Uses Next.js and local SQLite for offline development; LaunchHub login and platform accounts require RWLA PostgreSQL.');
