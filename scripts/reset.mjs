import { rename } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const directory=resolve(process.env.LAUNCHHUB_DATA_DIR||join(root,'data'));
if(process.argv.slice(2).join(' ')!=='--confirm launchhub-recorder'){
  console.log('This resets only this Recorder workspace, including its recordings, saved inputs and run history.');
  console.log('Data folder:',directory);
  console.log('Stop the server first. To proceed: npm run reset -- --confirm launchhub-recorder');
  console.log('The existing folder will be renamed as a backup. No old LaunchHub/PostgreSQL database is touched.');
  process.exit(0);
}
try{
  const response=await fetch(`http://127.0.0.1:${Number(process.env.PORT||3000)}/api/health`,{signal:AbortSignal.timeout(1000)});
  if((await response.json()).ok){console.error('Stop the running server with Ctrl+C before resetting.');process.exit(1);}
}catch{/* server stopped */}
const destination=directory+'.backup-'+new Date().toISOString().replace(/[:.]/g,'-');
try{await rename(directory,destination);console.log('Previous workspace preserved:',destination);}
catch(error){if(error.code!=='ENOENT')throw error;console.log('No existing workspace to reset.');}
console.log('Run npm run dev to create a clean workspace with the supplied recordings.');
