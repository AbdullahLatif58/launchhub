import { cp, mkdir, access } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function backup(directory=process.env.LAUNCHHUB_DATA_DIR||join(root,'data')){
  await access(join(directory,'store.json'));
  const destination=join(root,'backups','data-'+new Date().toISOString().replace(/[:.]/g,'-'));
  await mkdir(dirname(destination),{recursive:true,mode:0o700});
  await cp(directory,destination,{recursive:true,errorOnExist:true,force:false});
  console.log('Backup saved:',destination);return destination;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  console.log('For a consistent backup, stop npm run dev before this command.');await backup();
}
