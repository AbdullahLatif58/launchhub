import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const dataDir=resolve(process.env.LAUNCHHUB_DATA_DIR||join(root,'data'));
const args=process.argv.slice(2),command=args.shift();
function flag(name){const index=args.indexOf(name);if(index<0)return undefined;const value=args[index+1];if(!value)throw Error(`Supply a value after ${name}.`);args.splice(index,2);return value;}
function usage(){console.log(`LaunchHub operator commands — run while npm run dev is running\n\n  npm run operator -- list\n  npm run operator -- import "/absolute/path/recording.js" --name "Site name"\n  npm run operator -- inspect RECIPE_ID\n  npm run operator -- configure RECIPE_ID /path/to/platform-config.json
  npm run operator -- versions RECIPE_ID
  npm run operator -- label RECIPE_ID FIELD_ID "Client field label"\n  npm run operator -- target RECIPE_ID STEP_ID "id=corrected-target"\n  npm run operator -- repeat RECIPE_ID FILL_STEP_ID ADD_CLICK_STEP_ID
  npm run operator -- success RECIPE_ID --target "id=receipt" --text "Submitted"\n  npm run operator -- diagnose RUN_ID\n  npm run operator -- archive RECIPE_ID\n\nThe client dashboard cannot import, inspect source, or change recordings.`);}
async function main(){
  if(!command||command==='help'){usage();return;}
  const base=new URL(process.env.LAUNCHHUB_SERVER||`http://127.0.0.1:${process.env.PORT||3000}`);
  if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.username||base.password)throw Error('Operator commands connect only to the local LaunchHub server.');
  let token;
  try{token=(await readFile(join(dataDir,'operator.key'),'utf8')).trim();}
  catch{throw Error('Start this project with npm run dev first. Its local operator key is not available.');}
  async function api(path,method='GET',body){
    let response;
    try{response=await fetch(new URL(path,base),{method,headers:{'X-LaunchHub':'1','X-LaunchHub-Operator':token,...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20_000),redirect:'error'});}
    catch{throw Error('The local LaunchHub server is unavailable. Keep npm run dev running and use the same PORT.');}
    const result=await response.json();
    if(!response.ok)throw Error(result.error||`HTTP ${response.status}`);
    return result;
  }
  if(command==='list'){
    const state=await api('/api/state');
    console.table(state.recipes.map(r=>({id:r.id,platform:r.name,steps:r.stepCount,clientInputs:r.fieldCount})));
  }else if(command==='import'){
    const name=flag('--name');const candidate=flag('--candidate');const file=args.shift();
    if(!file)throw Error('Supply the path to your UI.Vision .js or .txt recording.');
    const source=await readFile(resolve(file),'utf8');
    const preview=await api('/api/import/preview','POST',{source,name});
    if(preview.errors.length){for(const error of preview.errors)console.error(`Line ${error.line}: ${error.message}`);throw Error('Import blocked; no partial recording was saved.');}
    const result=await api('/api/recordings','POST',{source,name,...(candidate?{candidateIds:[candidate]}:{})});
    console.table(result.recipes.map(r=>({id:r.id,platform:r.name,steps:r.steps.length,clientInputs:r.fields.length})));
    for(const recipe of result.recipes)for(const warning of recipe.warnings||[])console.log(`${recipe.name}: ${warning}`);
    console.log('Saved. Refresh the client dashboard to see the platform. No extension rebuild is needed.');
  }else if(command==='inspect'){
    if(!args[0])throw Error('Supply a recipe ID from the list command.');
    const recipe=await api(`/api/recordings/${encodeURIComponent(args[0])}`);
    console.log(recipe.name);
    console.table(recipe.fields.map(f=>({id:f.id,label:f.label,type:f.type,target:f.target,required:f.required})));
    console.table(recipe.steps.map((s,i)=>({step:i+1,id:s.id,line:s.line,action:s.op,target:s.target||s.url||'',valueSource:s.valueSource||'',recordedChoice:s.fixedChoice?JSON.stringify(s.value??s.checked):''})));
  }else if(command==='configure'){
    const [id,file]=args;if(!id||!file)throw Error('Supply a recipe ID and JSON configuration file.');
    const config=JSON.parse(await readFile(resolve(file),'utf8'));
    const updated=await api(`/api/recordings/${encodeURIComponent(id)}`,'PATCH',config);console.log('Saved configuration revision',updated.revision);
  }else if(command==='versions'){
    if(!args[0])throw Error('Supply a recipe ID.');
    const history=await api(`/api/recordings/${encodeURIComponent(args[0])}/versions`);console.log('Current revision:',history.current);console.table(history.versions.map(v=>({revision:v.revision,steps:v.steps.length,updatedAt:v.updatedAt})));
  }else if(command==='label'){
    const [id,fieldId,label]=args;if(!id||!fieldId||!label)throw Error('Supply RECIPE_ID FIELD_ID "Client field label".');
    await api(`/api/recordings/${encodeURIComponent(id)}`,'PATCH',{fields:[{id:fieldId,label}]});console.log('Client field label saved.');
  }else if(command==='target'){
    const [id,stepId,target]=args;if(!id||!stepId||!target)throw Error('Supply RECIPE_ID STEP_ID "correct selector".');
    await api(`/api/recordings/${encodeURIComponent(id)}`,'PATCH',{stepPatches:[{id:stepId,target}]});console.log('Target corrected for future runs. Original recording remains preserved.');
  }else if(command==='repeat'){
    const [id,fillStepId,addStepId]=args;
    if(!id||!fillStepId||!addStepId)throw Error('Supply RECIPE_ID FILL_STEP_ID ADD_CLICK_STEP_ID from inspect.');
    const recipe=await api(`/api/recordings/${encodeURIComponent(id)}`);
    const specs=[...(recipe.repeaters||[]).filter(r=>r.fillStepId!==fillStepId),{fillStepId,addStepId}];
    await api(`/api/recordings/${encodeURIComponent(id)}`,'PATCH',{repeaters:specs});
    console.log('Saved. Client form now requests 1–10 entries; each entry replays your recorded fill + Add click.');
  }else if(command==='success'){
    const target=flag('--target'),text=flag('--text'),urlIncludes=flag('--url');const id=args[0];
    if(!id||!(target||text||urlIncludes))throw Error('Supply RECIPE_ID and a --target, --text or --url success check.');
    await api(`/api/recordings/${encodeURIComponent(id)}`,'PATCH',{success:{target,text,urlIncludes}});console.log('Result check saved.');
  }else if(command==='diagnose'){
    if(!args[0])throw Error('Supply a run ID.');
    const run=await api(`/api/runs/${encodeURIComponent(args[0])}`);const step=run.steps[run.cursor];
    console.log(JSON.stringify({id:run.id,status:run.status,completed:run.cursor,total:run.steps.length,failingStep:step?run.cursor+1:null,sourceLine:step?.line,action:step?.op,target:step?.target,original:step?.original,requiresRestart:!!run.requiresRestart,lastError:run.lastError,recentEvents:run.events.slice(-8)},null,2));
  }else if(command==='archive'){
    if(!args[0])throw Error('Supply a recipe ID.');
    await api(`/api/recordings/${encodeURIComponent(args[0])}`,'DELETE');console.log('Platform archived. Its source and previous runs remain saved.');
  }else{usage();throw Error(`Unknown command: ${command}`);}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
