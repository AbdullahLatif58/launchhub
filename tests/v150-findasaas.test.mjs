import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/app.mjs';
import {compileRecording} from '../server/src/shared/recording.js';
import {configureFindASaaS} from '../server/platforms/adapters/site-updates.mjs';
import {valueForStep} from '../extension/src/shared/browser.js';
const source=await readFile(new URL('../recordings/archive/findasaas-dec15.uiv.txt',import.meta.url),'utf8');
const compiled=()=>compileRecording(source).candidates[0];
async function appFor(t,seed=true){
  const dir=await mkdtemp(join(tmpdir(),'lh-v150-'));
  const app=await createApp({dataDir:dir,seed});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  t.after(async()=>{await app.store.settled();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await rm(dir,{recursive:true,force:true});});
  async function req(path,body,role='client',method=body===undefined?'GET':'POST') {
    const res=await fetch(base+path,{method,headers:{'X-LaunchHub':'1','Content-Type':'application/json',...(role==='runner'?{Authorization:`Bearer ${app.store.data.bridgeToken}`}:{}) ,...(role==='operator'?{'X-LaunchHub-Operator':app.operatorToken}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  return {...app,req};
}
test('fresh FindASaaS contains all 39 actions, both auth lines, exact category suffixes, and three independent tags',()=>{
  const recipe=compiled();const original=structuredClone(recipe.steps);assert.equal(original.length,39);
  assert.equal(configureFindASaaS(recipe),true);assert.equal(recipe.steps.length,39);
  for(let i=0;i<39;i++){
    assert.equal(recipe.steps[i].original,source.split('\n')[original[i].line-1]);
    assert.equal(recipe.steps[i].id,original[i].id);assert.equal(recipe.steps[i].op,original[i].op);
    assert.equal(recipe.steps[i].recordedTarget||recipe.steps[i].target,original[i].target);
  }
  assert.deepEqual(recipe.steps.filter(s=>s.op==='auth').map(s=>s.line),[3,4]);
  assert.deepEqual(recipe.steps.filter(s=>s.siteAction==='category-option').map(s=>s.target),['findasaas=category-option-1','findasaas=category-option-3']);
  const tags={findasaas_tag_1:'Automation',findasaas_tag_2:'CRM',findasaas_tag_3:'Customer care'};
  assert.deepEqual(recipe.steps.filter(s=>s.siteAction==='tag-fill').map(s=>valueForStep(s,tags)),Object.values(tags));
  assert.deepEqual(recipe.steps.filter(s=>s.siteAction==='tag-add').map(s=>valueForStep(s,tags)),Object.values(tags));
  assert.deepEqual(recipe.steps.filter(s=>s.siteAction?.includes('save')).map(s=>s.siteAction),['first-save','final-save']);
  assert.equal(configureFindASaaS(recipe),false);
});
test('new active FindASaaS form does not expose selectors and keeps the earlier attempt archived',async t=>{
  const app=await appFor(t);const state=(await app.req('/api/state')).data;
  const matches=state.recipes.filter(r=>r.origin==='https://findasaas.com');assert.equal(matches.length,1);assert.equal(matches[0].stepCount,43);
  const recipe=(await app.req('/api/recordings/'+matches[0].id)).data;
  assert.equal(recipe.formProfile,'findasaas-v150');assert.equal(recipe.steps,undefined);
  assert.deepEqual(recipe.fields.map(f=>f.label),['Product name','Website URL','Description','Tag 1','Tag 2','Tag 3','Logo','Cover image','SEO title','SEO description','Categories','Facebook','Twitter / X','Instagram','LinkedIn','YouTube','Gallery images']);
  const old=Object.values(app.store.data.recipes).find(r=>r.origin==='https://findasaas.com'&&r.archived);assert.equal(old.steps.length,35);assert.equal(old.replacementRecipeId,matches[0].id);
});
test('three distinct tags and real assets bind to all recorded additions; first-time preference is saved',async t=>{
  const app=await appFor(t);const recipe=Object.values(app.store.data.recipes).find(r=>r.formProfile==='findasaas-v150');
  const asset=(await app.req('/api/assets',{name:'logo.png',type:'image/png',data:'aGVsbG8='})).data;
  const values={f001:'Sample app',f002:'https://example.test',f003:'Test description',f005:{assetId:asset.id},f006:{assetId:asset.id},f007:'Title',f008:'SEO description',findasaas_tag_1:'One',findasaas_tag_2:'Two',findasaas_tag_3:'Three'};
  const signin={alreadyLoggedIn:false,method:'google',email:'client@example.test',firstTime:true};
  for(const patch of [{findasaas_tag_2:' one '}])assert.equal((await app.req('/api/runs',{recipeId:recipe.id,values:{...values,...patch},signin})).status,422);
  const made=await app.req('/api/runs',{recipeId:recipe.id,values,signin});assert.equal(made.status,201,JSON.stringify(made.data));
  const run=(await app.req('/api/runs/'+made.data.run.id,undefined,'runner')).data;
  assert.equal(run.signin.firstTime,true);assert.equal(run.steps.length,43);assert.equal(run.steps.at(-1).target,'findasaas=create-listing');
  assert.deepEqual(run.steps.filter(s=>s.siteAction==='tag-add').map(s=>valueForStep(s,run.values)),['One','Two','Three']);
});
test('explicit skip records one omission, advances once, and repeated delivery is idempotent',async t=>{
  const app=await appFor(t,false);
  const saved=await app.req('/api/recordings',{source:"uiv.goto('https://example.test/');\nuiv.page.click('id=next');\nuiv.page.click('id=done');"},'operator');
  assert.equal(saved.status,201);const recipeId=saved.data.recipes[0].id;
  const made=await app.req('/api/runs',{recipeId,values:{}});const id=made.data.run.id;const route='/api/runs/'+id;let n=0;
  const report=(kind,index,details)=>app.req(route+'/events',{eventId:'e'+(++n),kind,index,details},'runner');
  await report('started',0);await report('step_started',0);await report('step_completed',0);await report('step_started',1);await report('failed',1,{reason:'error',code:'TARGET_NOT_FOUND'});
  assert.equal((await app.req(route)).data.canSkip,true);
  const skip=await app.req(route+'/control',{action:'resume',resolution:'skip',expectedIndex:1});assert.equal(skip.status,200);assert.equal(skip.data.cursor,2);assert.equal(skip.data.skippedCount,1);
  assert.equal(skip.data.events.find(e=>e.kind==='step_skipped').index,1);assert.equal(skip.data.events.filter(e=>e.kind==='step_completed').length,1);
  const duplicate=await app.req(route+'/control',{action:'resume',resolution:'skip',expectedIndex:1});
  assert.equal(duplicate.status,200);assert.equal(duplicate.data.cursor,2);assert.equal(duplicate.data.skippedCount,1);
});
test('auth and verification cannot be skipped',async t=>{
  const app=await appFor(t,false);
  const saved=await app.req('/api/recordings',{source:"uiv.goto('https://example.test/');\nuiv.page.click('id=next');"},'operator');
  const id=(await app.req('/api/runs',{recipeId:saved.data.recipes[0].id,values:{}})).data.run.id;const route='/api/runs/'+id;let n=0;
  const report=(kind,index,details)=>app.req(route+'/events',{eventId:'a'+(++n),kind,index,details},'runner');
  await report('started',0);await report('step_started',0);await report('step_completed',0);await report('paused',1,{reason:'verification'});
  assert.equal((await app.req(route)).data.canSkip,false);assert.equal((await app.req(route+'/control',{action:'resume',resolution:'skip',expectedIndex:1})).status,409);
});
