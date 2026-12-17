import {cp,readFile,lstat,mkdir,rename,rm} from 'node:fs/promises';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
async function exists(path){try{await lstat(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}}

export async function importData(project,destination=join(root,'data')) {
  if(!project)throw Error('Supply the old Recorder project folder. Stop its server first.');
  const source=join(resolve(project),'data');destination=resolve(destination);
  if(source===destination||destination.startsWith(source+'/'))throw Error('Use a separate new project folder.');
  if(await exists(destination))throw Error('The new project already has a data folder. Nothing was overwritten.');
  let data;
  try{data=JSON.parse(await readFile(join(source,'store.json'),'utf8'));}
  catch{throw Error('No Recorder data/store.json was found in that old project. Check its folder path.');}
  if(data.schemaVersion!==1||!data.sources||!data.recipes||!data.runs||!data.assets)throw Error('That folder is not a compatible Recorder data store.');
  const staging=join(dirname(destination),'import-data-'+randomUUID());
  await mkdir(dirname(destination),{recursive:true});
  try {
    await cp(source,staging,{recursive:true,errorOnExist:true,force:false,dereference:false});
    if(await exists(destination))throw Error('A data folder appeared during the copy. Stop the new server and try again. Nothing was overwritten.');
    await rename(staging,destination);
  } catch(error){await rm(staging,{recursive:true,force:true});throw error;}
  return destination;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try{const destination=await importData(process.argv[2]);console.log('Copied your saved Recorder data to:',destination);console.log('The old folder is unchanged. Run npm run dev to apply the current update.');}
  catch(error){console.error(error.message);process.exitCode=1;}
}
