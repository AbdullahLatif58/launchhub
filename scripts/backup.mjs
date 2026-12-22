import { cp, mkdir, access, writeFile, readFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import nextEnv from '@next/env';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
const hash=async path=>createHash('sha256').update(await readFile(path)).digest('hex');

function postgresEnvironment(connectionString){
  const url=new URL(connectionString);
  if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('RWLA_DATABASE_URL must use PostgreSQL.');
  return {
    ...process.env,
    PGHOST:decodeURIComponent(url.hostname.replace(/^\[|\]$/g,'')),
    PGPORT:url.port||'5432',
    PGUSER:decodeURIComponent(url.username),
    PGPASSWORD:decodeURIComponent(url.password),
    PGDATABASE:decodeURIComponent(url.pathname.replace(/^\//,'')),
    PGSSLMODE:url.searchParams.get('sslmode')||'prefer',
    PGCONNECT_TIMEOUT:'20',
  };
}

export async function backup(directory=process.env.LAUNCHHUB_DATA_DIR||join(root,'data')){
  await access(join(directory,'store.json'));
  const destination=join(root,'backups','pre-refactor-'+stamp());
  await mkdir(dirname(destination),{recursive:true,mode:0o700});
  await mkdir(destination,{mode:0o700});
  await cp(directory,join(destination,'data'),{recursive:true,errorOnExist:true,force:false});
  const manifest={createdAt:new Date().toISOString(),legacyData:'data/',postgres:null};
  if(process.env.RWLA_DATABASE_URL?.trim()){
    const dumpPath=join(destination,'rwla-postgres.dump');
    const result=spawnSync('pg_dump',['--format=custom','--no-owner','--file',dumpPath],{cwd:root,env:postgresEnvironment(process.env.RWLA_DATABASE_URL),encoding:'utf8'});
    if(result.error||result.status!==0){
      throw new Error(`PostgreSQL backup failed${result.error?`: ${result.error.message}`:result.stderr?`: ${result.stderr.trim()}`:''}.`);
    }
    manifest.postgres={file:'rwla-postgres.dump',sha256:await hash(dumpPath)};
  }
  manifest.legacyFiles=[];
  for(const name of ['store.json','workspace.sqlite']){
    try{manifest.legacyFiles.push({file:`data/${name}`,sha256:await hash(join(destination,'data',name))});}catch(error){if(error.code!=='ENOENT')throw error;}
  }
  await writeFile(join(destination,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log('Backup saved:',destination);
  return destination;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  nextEnv.loadEnvConfig(join(root,'server'));
  console.log('For a consistent local data copy, stop npm run dev before this command.');
  await backup();
}
