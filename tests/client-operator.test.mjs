import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {normalizeSignin,temporaryCredentials} from '../server/signin.mjs';
import {importData} from '../scripts/import-data.mjs';

async function start(t,directory) {
  const owned=!directory;
  directory ||= await mkdtemp(join(tmpdir(),'launchhub-v11-'));
  const app=await createApp({dataDir:directory,seed:false});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  let closed=false;
  const close=async()=>{if(closed)return;closed=true;await app.store.settled();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));};
  t.after(async()=>{await close();if(owned)await rm(directory,{recursive:true,force:true});});
  async function api(path,{method='GET',body,role='client'}={}) {
    const response=await fetch(base+path,{method,headers:{'X-LaunchHub':'1','Content-Type':'application/json',...(role==='operator'?{'X-LaunchHub-Operator':app.operatorToken}:{}),...(role==='runner'?{Authorization:`Bearer ${app.store.data.bridgeToken}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  }
  async function importRecipe(source) {
    const response=await api('/api/recordings',{method:'POST',role:'operator',body:{name:'Operator recording',source}});
    assert.equal(response.status,201,JSON.stringify(response.data));return response.data.recipes[0];
  }
  return {...app,api,importRecipe,directory,close};
}

const basic=`uiv.goto('https://example.com/submit');
uiv.page.fill('id=name','ORIGINAL RECORDING SAMPLE');
uiv.page.selectOption('id=pricing','Free');
uiv.page.click('id=submit');`;

test('clients receive only product fields and run progress; source management requires the operator key',async t=>{
  const app=await start(t);
  for(const path of ['/api/import/preview','/api/recordings']) {
    assert.equal((await app.api(path,{method:'POST',body:{source:basic}})).status,403);
  }
  const recipe=await app.importRecipe(basic);
  const view=(await app.api(`/api/recordings/${recipe.id}`)).data;
  for(const key of ['source','normalizedSource','steps','audit','adjustments','warnings','patches','sourceHash'])assert.equal(view[key],undefined,key);
  assert.equal(view.fieldCount,1);assert.equal(view.stepCount,4);
  assert.equal(view.fields[0].target,undefined);assert.equal(view.fields[0].sample,undefined);
  assert.equal(JSON.stringify(view).includes('ORIGINAL RECORDING SAMPLE'),false);
  assert.equal((await app.api(`/api/recordings/${recipe.id}`,{method:'PATCH',body:{name:'Client change'}})).status,403);
  assert.equal((await app.api(`/api/recordings/${recipe.id}`,{method:'DELETE'})).status,403);
  const values={[recipe.fields[0].id]:'Client product'};
  const run=(await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values}})).data.run;
  assert.equal(run.steps,undefined);assert.equal(run.values,undefined);assert.equal(run.fields,undefined);
  assert.deepEqual(run.currentStep,{number:1,action:'goto'});
  assert.equal((await app.api(`/api/runs/${run.id}/repair`,{method:'POST',body:{index:3,target:'id=new'}})).status,403);
  const runner=(await app.api(`/api/runs/${run.id}`,{role:'runner'})).data;
  assert.equal(runner.steps.length,4);assert.equal(runner.steps[2].value,'Free');
  const saved=(await app.api(`/api/recordings/${recipe.id}`)).data;
  assert.equal(saved.savedValues[recipe.fields[0].id],'Client product');assert.ok(saved.valuesSavedAt);
  const operator=(await app.api(`/api/recordings/${recipe.id}`,{role:'operator'})).data;
  assert.equal(operator.source,basic);assert.equal(operator.steps.length,4);
});

test('sign-in metadata persists while passwords are one-use process memory and never run or recipe data',async t=>{
  const app=await start(t),recipe=await app.importRecipe(basic);
  const signin={alreadyLoggedIn:false,method:'email-password',email:'client@example.com'};
  const values={[recipe.fields[0].id]:'Product'};
  const made=await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values,signin}});
  assert.equal(made.status,201);const id=made.data.run.id;
  const password='Unique secret for transient credential test !';
  assert.equal((await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values,signin,password}})).status,400);
  assert.equal((await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values,signin:{...signin,password}}})).status,400);
  const stored=await app.api(`/api/runs/${id}/credentials`,{method:'POST',body:{password}});
  assert.equal(stored.status,200);assert.equal(stored.data.expiresInSeconds,600);
  assert.equal(stored.data.password,undefined);
  assert.equal((await app.api(`/api/runs/${id}/credentials`)).status,401);
  assert.equal((await app.api(`/api/runs/${id}/credentials`,{role:'operator'})).status,401);
  const consumed=await app.api(`/api/runs/${id}/credentials`,{role:'runner'});
  assert.equal(consumed.status,200);assert.equal(consumed.data.password,password);
  assert.equal((await app.api(`/api/runs/${id}/credentials`,{role:'runner'})).status,404);
  const run=(await app.api(`/api/runs/${id}`,{role:'runner'})).data;
  assert.deepEqual(run.signin,signin);assert.equal(JSON.stringify(run).includes(password),false);
  const product=(await app.api(`/api/recordings/${recipe.id}`)).data;
  assert.deepEqual(product.signinPreferences,signin);assert.equal(JSON.stringify(product).includes(password),false);
  await app.api(`/api/runs/${id}/events`,{method:'POST',role:'runner',body:{eventId:'signin-metadata-only',kind:'info',message:'Sign-in completed.',details:{password,secret:password,handledBy:'email-password'}}});
  assert.equal((await readFile(join(app.directory,'store.json'),'utf8')).includes(password),false);
});

test('Google and existing sessions do not accept a password; temporary credentials expire or clear',async t=>{
  const app=await start(t),recipe=await app.importRecipe(basic);
  for(const signin of [{alreadyLoggedIn:false,method:'google',email:'client@example.com'},{alreadyLoggedIn:true,method:'email-password',email:'client@example.com'}]) {
    const run=(await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values:{[recipe.fields[0].id]:'Product'},signin}})).data.run;
    assert.equal((await app.api(`/api/runs/${run.id}/credentials`,{method:'POST',body:{password:'unused'}})).status,400);
  }
  let time=100;const memory=temporaryCredentials({ttlMs:25,clock:()=>time});
  memory.put('a','secret-a');time=126;assert.equal(memory.take('a'),null);
  memory.put('b','secret-b');memory.clear('b');assert.equal(memory.take('b'),null);
  memory.put('c','secret-c');assert.deepEqual(memory.take('c'),{password:'secret-c'});assert.equal(memory.take('c'),null);
  memory.put('d','secret-d');memory.close();assert.equal(memory.take('d'),null);
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:false,method:'email-password',email:''}));
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:true,method:'arbitrary'}));
});

test('v1.0 migration restores each recorded choice, preserves client text/source and stops stale run snapshots',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'launchhub-migrate-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const app=await start(t,directory);
  const source=`uiv.goto('https://example.com/submit');
uiv.page.fill('id=name','Sample');
uiv.page.selectOption('id=licenseCost','Free');
uiv.page.selectOption('id=licenseCost','Freemium');
uiv.page.fill('id=description','Recorded description');
uiv.page.click('id=pricing-section');`;
  const recipe=await app.importRecipe(source);
  assert.deepEqual(recipe.fields.map(f=>f.id),['f001','f003']);
  const originalIds=recipe.steps.map(s=>s.id);
  await app.store.mutate(data=>{
    const old=data.recipes[recipe.id];old.compilerVersion=1;old.bindingVersion=1;
    old.fields.splice(1,0,{id:'f002',label:'Old pricing field',type:'select',target:'id=licenseCost',required:true});
    old.fields[0].label='Product title';old.fields[2].label='Product description';
    old.savedValues={f001:'Saved client product',f002:'Free',f003:'Saved client description'};
    for(const s of old.steps)if(s.op==='select'){s.fieldId='f002';delete s.fixedChoice;delete s.valueSource;}
    old.steps[5].target='id=corrected-pricing-section';
    old.patches=[{stepId:old.steps[5].id,target:'id=corrected-pricing-section',previous:'id=pricing-section'}];
    for(const [id,status] of [['old-active','failed'],['old-finished','completed']]) {
      data.runs[id]={id,recipeId:old.id,recipeName:old.name,status,cursor:status==='completed'?6:5,steps:structuredClone(old.steps),fields:structuredClone(old.fields),values:structuredClone(old.savedValues),events:[],activeStep:null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    }
  });
  await app.close();
  const updated=await start(t,directory);
  const migrated=(await updated.api(`/api/recordings/${recipe.id}`,{role:'operator'})).data;
  assert.equal(migrated.source,source);assert.equal(migrated.compilerVersion,2);
  assert.deepEqual(migrated.steps.map(s=>s.id),originalIds);
  assert.deepEqual(migrated.steps.filter(s=>s.op==='select').map(s=>[s.value,s.fieldId]),[['Free',undefined],['Freemium',undefined]]);
  assert.deepEqual(migrated.savedValues,{f001:'Saved client product',f003:'Saved client description'});
  assert.equal(migrated.fields[0].label,'Product title');assert.equal(migrated.steps[5].target,'id=corrected-pricing-section');
  const stale=(await updated.api('/api/runs/old-active',{role:'operator'})).data;
  assert.equal(stale.requiresRestart,true);assert.equal(stale.status,'paused');assert.equal(stale.cursor,5);
  assert.equal(stale.steps[2].fieldId,'f002');
  assert.equal((await updated.api('/api/runs/old-active/control',{method:'POST',body:{action:'resume'}})).status,409);
  assert.equal((await updated.api('/api/runs/old-finished')).data.status,'completed');
  const backup=JSON.parse(await readFile(join(directory,'store.before-v1.1.0.json'),'utf8'));
  assert.equal(backup.recipes[recipe.id].compilerVersion,1);
  const fresh=await updated.api('/api/runs',{method:'POST',role:'operator',body:{recipeId:recipe.id,values:{...migrated.savedValues,f002:'Should not override'}}});
  assert.equal(fresh.status,201);assert.equal(fresh.data.run.steps[3].value,'Freemium');assert.equal(fresh.data.run.values.f002,undefined);
  assert.equal((await updated.api('/api/runs/old-active/control',{method:'POST',body:{action:'cancel'}})).status,200);
});

test('progress reports 39 completed actions separately from the next action numbered 40',async t=>{
  const app=await start(t);
  const recipe=await app.importRecipe(`uiv.goto('https://example.com/');\n${Array.from({length:40},(_,i)=>`uiv.page.click('id=step-${i}');`).join('\n')}`);
  const run=(await app.api('/api/runs',{method:'POST',body:{recipeId:recipe.id,values:{}}})).data.run;
  await app.store.mutate(data=>{const row=data.runs[run.id];row.cursor=39;row.status='failed';row.lastError='Missing target id=private-selector at source line 40';row.events.push({eventId:'technical',index:39,kind:'failed',message:row.lastError,at:new Date().toISOString()});});
  const view=(await app.api(`/api/runs/${run.id}`)).data;
  assert.equal(view.cursor,39);assert.deepEqual(view.currentStep,{number:40,action:'click'});
  assert.equal(view.steps,undefined);
  assert.equal(JSON.stringify(view).includes('private-selector'),false);
  assert.equal(JSON.stringify((await app.api('/api/state')).data).includes('private-selector'),false);
  const details=(await app.api(`/api/runs/${run.id}`,{role:'operator'})).data;
  assert.equal(details.steps[39].line,40);assert.match(details.lastError,/private-selector/);
});

test('upgrade copy preserves original data and uploads, refuses overwrite and rejects unrelated projects',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'launchhub-copy-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const old=join(directory,'old project'),data=join(old,'data'),destination=join(directory,'new','data');
  await mkdir(join(data,'assets'),{recursive:true});
  const saved=JSON.stringify({schemaVersion:1,sources:{},recipes:{},runs:{},assets:{logo:{name:'logo.png'}}});
  await writeFile(join(data,'store.json'),saved);await writeFile(join(data,'assets','logo'),'actual image bytes');
  await importData(old,destination);
  assert.equal(await readFile(join(destination,'store.json'),'utf8'),saved);
  assert.equal(await readFile(join(destination,'assets','logo'),'utf8'),'actual image bytes');
  assert.equal(await readFile(join(data,'store.json'),'utf8'),saved);
  await assert.rejects(importData(old,destination),/already has a data folder/);
  await assert.rejects(importData(old,data),/separate new project/);
  await assert.rejects(importData(join(directory,'not-a-project'),join(directory,'empty','data')),/No Recorder/);
});
