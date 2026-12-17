import { cp, mkdir, readdir, rm, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export async function buildExtension({quiet=false}={}) {
  const source=join(root,'extension','src'),target=join(root,'extension','dist');
  const manifest=JSON.parse(await readFile(join(source,'manifest.json'),'utf8'));
  if(manifest.manifest_version!==3)throw new Error('Expected an MV3 Chrome extension.');
  await mkdir(target,{recursive:true});
  for(const name of await readdir(target))await rm(join(target,name),{recursive:true,force:true});
  await cp(source,target,{recursive:true});
  const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
  manifest.version=pkg.version;
  await writeFile(join(target,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  if(!quiet)console.log('Chrome extension ready: '+target);
  return target;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))await buildExtension();
