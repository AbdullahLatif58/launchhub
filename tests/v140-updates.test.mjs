import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from '../server/app.mjs';
import {compileRecording} from '../server/src/shared/recording.js';
import {valueForStep} from '../extension/src/shared/browser.js';
async function appFor(t) {
  const directory=await mkdtemp(join(tmpdir(),'lh-v140-'));
  const app=await createApp({dataDir:directory});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await app.store.settled();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await rm(directory,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  async function req(path,body,role='client') {
    const res=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'X-LaunchHub':'1','Content-Type':'application/json',...(role==='runner'?{Authorization:`Bearer ${app.store.data.bridgeToken}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  return {...app,req};
}
const sample={f001:'Authorized test app',f002:'A test description',f003:'https://example.test',f005:'29.00',f006:'client@example.test',aipulse_free_plan:false,aipulse_free_trial:true,aipulse_features:['Feature A','Feature B']};
test('AI Pulse client form matches the screenshot order and is not a website-login flow',async t=>{
  const app=await appFor(t);const state=(await app.req('/api/state')).data;
  const summary=state.recipes.find(r=>r.origin.includes('aipulse'));
  const recipe=(await app.req('/api/recordings/'+summary.id)).data;
  assert.equal(recipe.signinRequired,false);
  assert.deepEqual(recipe.fields.map(f=>f.label),['App name','Description','Website URL','Category','Has Free Plan','Has Free Trial','Starting Price (USD/month)','Key Features','Your Email']);
  assert.equal(recipe.fields.find(f=>f.id==='f005').type,'number');
  assert.equal(recipe.fields.find(f=>f.id==='aipulse_features').maxItems,10);
  assert.equal(recipe.fields.find(f=>f.type==='fixed').fixedValue,'E-commerce & Retail');
  assert.equal(recipe.steps,undefined);
});
test('AI Pulse validates prices, email and feature limits and binds all eight remaining steps',async t=>{
  const app=await appFor(t);const id=(await app.req('/api/state')).data.recipes.find(r=>r.origin.includes('aipulse')).id;
  for(const patch of [{f005:'29 USD'},{f005:'-1'},{f005:'2.999'},{f006:'not-email'},{aipulse_features:Array(11).fill('Feature')},{aipulse_features:['A','A']}]){
    assert.equal((await app.req('/api/runs',{recipeId:id,values:{...sample,...patch}})).status,422,JSON.stringify(patch));
  }
  const features=Array.from({length:10},(_,i)=>`Feature ${i+1}`);
  const made=await app.req('/api/runs',{recipeId:id,values:{...sample,aipulse_features:features}});
  assert.equal(made.status,201,JSON.stringify(made.data));
  const run=(await app.req('/api/runs/'+made.data.run.id,undefined,'runner')).data;
  assert.equal(run.steps.length,25);
  assert.deepEqual(run.steps.slice(17).map(s=>s.op),['fill','click','featureList','click','fill','click','fill','click']);
  assert.equal(valueForStep(run.steps[17],run.values),'29.00');
  assert.deepEqual(valueForStep(run.steps[19],run.values),features);
  assert.equal(valueForStep(run.steps[21],run.values),'client@example.test');
  assert.equal(valueForStep(run.steps[23],run.values),'client@example.test');
  assert.deepEqual(run.allowedOrigins,['https://www.aipulse.fyi','https://aipulse.fyi']);
});
test('AI Pulse preserves zero versus missing price and ignores only blank feature rows',async t=>{
  const app=await appFor(t);const id=(await app.req('/api/state')).data.recipes.find(r=>r.origin.includes('aipulse')).id;
  for(const price of ['0','']){
    const made=await app.req('/api/runs',{recipeId:id,values:{...sample,f005:price,aipulse_features:[' A ','',' B ','']}});
    assert.equal(made.status,201);
    const run=(await app.req('/api/runs/'+made.data.run.id,undefined,'runner')).data;
    assert.equal(run.values.f005,price);assert.deepEqual(run.values.aipulse_features,['A','B']);
  }
});
test('Directree active recipe contains all eleven fresh commands including Google auth; older seeded recipes are archived',async t=>{
  const app=await appFor(t);const active=(await app.req('/api/state')).data.recipes.filter(r=>r.origin.includes('directree'));
  assert.equal(active.length,1);assert.equal(active[0].stepCount,11);
  const recipe=app.store.data.recipes[active[0].id];
  const original=await readFile(new URL('../recordings/archive/directree-dec15.uiv.txt',import.meta.url),'utf8');
  const full=await readFile(new URL('../recordings/archive/dec15-original.uiv.txt',import.meta.url),'utf8');
  assert.ok(full.endsWith(original));
  const compiled=compileRecording(original).candidates[0];
  assert.equal(recipe.steps[8].target,'xpath=/html/body/main/div/div[2]/div[7]/button');
  assert.equal(recipe.steps[8].timeout,120000);
  const sourceStep=step=>Object.fromEntries(Object.entries(step).filter(([key])=>!['auth','authEntry','authBlockId','authAfterTarget','authAfterStepId','siteAction'].includes(key)&&!(step.op==='auth'&&key==='target')));
  assert.deepEqual(recipe.steps.filter((_,i)=>i!==8).map(sourceStep),compiled.steps.filter((_,i)=>i!==8).map(sourceStep));
  assert.ok(recipe.steps.some(s=>s.op==='auth'));
  assert.equal(recipe.steps[0].url,'https://www.directree.io/login');
  assert.equal(recipe.steps.at(-1).target,'linkText=Dashboard');
  assert.equal(Object.values(app.store.data.recipes).filter(r=>r.archived&&r.origin.includes('directree')).length,2);
});
