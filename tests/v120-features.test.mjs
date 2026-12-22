import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {compileRecording} from '../server/src/shared/recording.js';
import {createApp} from '../server/app.mjs';
import {expandRecordedRepeats} from '../server/recordings/repeaters.mjs';
import {valueForStep} from '../extension/src/shared/browser.js';

async function appFor(t,{seed=false}={}){
  const dir=await mkdtemp(join(tmpdir(),'launchhub-v120-'));
  const app=await createApp({dataDir:dir,seed});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await app.store.settled();app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));await rm(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${app.server.address().port}`;
  async function req(path,method='GET',body,role='client'){
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json','X-LaunchHub':'1',...(role==='operator'?{'X-LaunchHub-Operator':app.operatorToken}:{}),...(role==='runner'?{Authorization:`Bearer ${app.store.data.bridgeToken}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return{status:response.status,data:await response.json()};
  }
  return {...app,req};
}

test('the exact supplied new-site recording produces FindASaaS and AI Pulse without dropped commands',async()=>{
  const source=await readFile(new URL('../recordings/archive/new-sites.uiv.txt',import.meta.url),'utf8');
  const result=compileRecording(source);
  assert.deepEqual(result.errors,[]);
  assert.equal(result.actionCount,60);
  assert.equal(result.candidates.length,2);
  assert.deepEqual(result.candidates.map(c=>[c.origin,c.steps.length]),[['https://findasaas.com',35],['https://www.aipulse.fyi',25]]);
  assert.deepEqual(result.candidates[0].steps.filter(s=>s.op==='switchTab').map(s=>s.tabIndex),[-1]);
  for(const c of result.candidates)for(const step of c.steps)assert.equal(step.original,source.split('\n')[step.line-1]);
  assert.ok(result.candidates[0].fields.filter(f=>f.type==='file').length===3,'FindASaaS requires logo, cover and gallery assets');
  assert.ok(result.candidates[1].steps.some(s=>s.op==='select'&&s.value==='E-commerce & Retail'));
});

test('platform catalog contains the added workflows and preserves the recorded attempts',async t=>{
  const app=await appFor(t,{seed:true});
  const state=(await app.req('/api/state')).data;
  assert.equal(state.recipes.length,18);
  assert.equal(new Set(state.recipes.map(r=>new URL(r.origin).hostname.replace(/^www\./,''))).size,14);
  assert.equal(Object.keys(app.store.data.sources).length,14);
  assert.ok(state.recipes.every(r=>!('source'in r)&&!('steps'in r)));
});

test('repeatable recorded feature/add pair expands to ten ordered input-and-click actions, keeping source unchanged',async t=>{
  const app=await appFor(t);
  const source="uiv.goto('https://example.test/submit');\nuiv.page.fill('id=keyFeature','Example feature');\nuiv.page.click('id=addFeature');\nuiv.page.click('id=submit');";
  const imported=await app.req('/api/recordings','POST',{source},'operator');
  assert.equal(imported.status,201);
  const recipe=imported.data.recipes[0];
  const [fill,add]=recipe.steps.slice(1,3);
  const changed=await app.req(`/api/recordings/${recipe.id}`,'PATCH',{repeaters:[{fillStepId:fill.id,addStepId:add.id}]},'operator');
  assert.equal(changed.status,200,JSON.stringify(changed.data));
  const field=changed.data.fields[0];
  assert.equal(field.type,'list');assert.equal(field.maxItems,10);
  assert.equal(changed.data.source,source);
  const client=(await app.req(`/api/recordings/${recipe.id}`)).data;
  assert.equal(client.fields[0].type,'list');
  assert.equal(client.steps,undefined);
  const list=Array.from({length:10},(_,i)=>`Feature ${i+1}`);
  const tooMany=await app.req('/api/runs','POST',{recipeId:recipe.id,values:{[field.id]:[...list,'Feature 11']}});
  assert.equal(tooMany.status,422);
  const made=await app.req('/api/runs','POST',{recipeId:recipe.id,values:{[field.id]:list}});
  assert.equal(made.status,201,JSON.stringify(made.data));
  const run=(await app.req(`/api/runs/${made.data.run.id}`, 'GET',undefined,'runner')).data;
  assert.equal(run.steps.length,22);
  for(let i=0;i<10;i++){
    const input=run.steps[1+2*i],click=run.steps[2+2*i];
    assert.equal(input.line,2);assert.equal(click.line,3);
    assert.equal(input.id,`${fill.id}:item${i+1}`);assert.equal(click.id,`${add.id}:item${i+1}`);
    assert.equal(valueForStep(input,run.values),list[i]);assert.equal(click.target,'id=addFeature');
  }
  assert.equal(run.steps.at(-1).target,'id=submit');
  const original=(await app.req(`/api/recordings/${recipe.id}`,'GET',undefined,'operator')).data;
  assert.equal(original.steps.length,4);
  const invalid=await app.req(`/api/recordings/${recipe.id}`,'PATCH',{repeaters:[{fillStepId:fill.id,addStepId:recipe.steps[3].id}]},'operator');
  assert.equal(invalid.status,400);
});

test('email-verification status requires a real receipt and cannot be mistaken for published',async t=>{
  const app=await appFor(t);
  const source="uiv.goto('https://example.test/submit');\nuiv.page.click('id=submit');";
  const recipe=(await app.req('/api/recordings','POST',{source},'operator')).data.recipes[0];
  const run=(await app.req('/api/runs','POST',{recipeId:recipe.id,values:{}})).data.run;
  const route=`/api/runs/${run.id}/events`;
  let n=0;
  const report=(kind,index,details)=>app.req(route,'POST',{eventId:`e${++n}`,kind,index,details},'runner');
  await report('started',0);
  for(let i=0;i<2;i++){assert.equal((await report('step_started',i)).status,200);assert.equal((await report('step_completed',i)).status,200);}
  assert.equal((await report('pending_verification',2,{receiptType:'email_verification'})).status,422);
  const accepted=await report('pending_verification',2,{receiptType:'email_verification',confirmationText:'Please check your email to verify your submission.'});
  assert.equal(accepted.status,200);
  assert.equal(accepted.data.status,'pending_verification');
  const client=(await app.req(`/api/runs/${run.id}`)).data;
  assert.equal(client.status,'pending_verification');
  assert.match(client.confirmationText,/verify/i);
  assert.equal((await report('step_started',2)).status,409);
});
