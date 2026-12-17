import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.mjs';
import {dispatchRequest} from '../server/next-adapter.mjs';
import {groupSites} from '../lib/client-api.js';
import {valueForStep} from '../extension/src/browser.js';
import {fixAIPulsePricing} from '../server/sites/aipulse.mjs';

async function fixture(t,seed=true){const dir=await mkdtemp(join(tmpdir(),'lh-v2-'));const app=await createApp({dataDir:dir,seed});t.after(async()=>{await app.store.settled();await rm(dir,{recursive:true,force:true})});const base='http://127.0.0.1:3000';
 async function send(path,method='GET',body,headers={}){return dispatchRequest(new Request(base+path,{method,headers:{host:'127.0.0.1:3000','X-LaunchHub':'1',...(body===undefined?{}:{'content-type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),app,3000)}
 async function json(...args){const r=await send(...args);return {status:r.status,data:await r.json(),headers:r.headers}}
 return {...app,dir,send,json};}

test('Next Web Request adapter preserves API endpoints and keeps source operator-only',async t=>{
 const f=await fixture(t);const h=await f.json('/api/health');assert.equal(h.status,200);assert.equal(h.data.version,'2.1.0');
 const state=(await f.json('/api/state')).data;assert.equal(groupSites(state.recipes).length,15);assert.equal(state.recipes.length,19);
 const r=state.recipes.find(x=>x.origin.includes('aipulse'));const client=(await f.json('/api/recordings/'+r.id)).data;assert.equal(client.source,undefined);assert.equal(client.steps,undefined);const operator=(await f.json('/api/recordings/'+r.id,'GET',undefined,{'X-LaunchHub-Operator':f.operatorToken})).data;assert.equal(operator.steps.length,25);assert.ok(operator.source);
 assert.equal((await f.json('/api/recordings/'+r.id,'PATCH',{name:'bad'})).status,403);
 assert.equal((await f.json('/api/state','GET',undefined,{host:'untrusted.example:3000'})).status,403);
 assert.equal((await f.json('/api/state','GET',undefined,{origin:'https://untrusted.example'})).status,403);
});
test('Next adapter preserves extension CORS, runner tokens and binary asset downloads',async t=>{
 const f=await fixture(t,false),origin='chrome-extension://'+ 'a'.repeat(32);const pre=await f.send('/api/runner/heartbeat','OPTIONS',undefined,{origin});assert.equal(pre.status,204);assert.equal(pre.headers.get('access-control-allow-origin'),origin);
 assert.equal((await f.json('/api/runner/heartbeat','POST',{}, {origin})).status,401);assert.equal((await f.json('/api/runner/heartbeat','POST',{version:'2.0.0'},{origin,authorization:`Bearer ${f.store.data.bridgeToken}`})).status,200);
 const bytes=Buffer.from([0,12,66,255]);const up=await f.json('/api/assets','POST',{name:'fixture.png',type:'image/png',data:bytes.toString('base64')});assert.equal(up.status,201);
 const down=await f.send('/api/assets/'+up.data.id,'GET',undefined,{origin,authorization:`Bearer ${f.store.data.bridgeToken}`});assert.equal(down.status,200);assert.equal(down.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await down.arrayBuffer()),bytes);
});
test('AI Pulse migration retains source and all 25 actions; independent boolean combinations bind correctly',async t=>{
 const f=await fixture(t);const r=Object.values(f.store.data.recipes).find(r=>r.origin.includes('aipulse')&&!r.archived);const original=r.steps.map(s=>({...s}));assert.equal(r.aiPulsePricingFixed,true);assert.equal(fixAIPulsePricing(r),false);assert.deepEqual(r.steps,original);assert.deepEqual(r.steps.slice(14,16).map(s=>s.target),['aipulse=free-plan','aipulse=free-trial']);assert.ok(r.steps.slice(14,16).every(s=>s.recordedTarget&&s.op==='setBoolean'));
 for(const free of [false,true])for(const trial of [false,true]){const values={f001:'Authorized test app',f002:'Test description',f003:'https://example.test',f005:'29.00',f006:'client@example.test',aipulse_free_plan:free,aipulse_free_trial:trial,aipulse_features:['Feature A','Feature B']};const result=await f.json('/api/runs','POST',{recipeId:r.id,values});assert.equal(result.status,201);const run=(await f.json('/api/runs/'+result.data.run.id,'GET',undefined,{authorization:`Bearer ${f.store.data.bridgeToken}`})).data;assert.equal(run.steps.length,25);assert.equal(valueForStep(run.steps[14],run.values),free);assert.equal(valueForStep(run.steps[15],run.values),trial);assert.equal(valueForStep(run.steps[17],run.values),'29.00');assert.deepEqual(valueForStep(run.steps[19],run.values),['Feature A','Feature B']);}
});
test('catalog groups 1000 attempts into 200 unique sites with no duplicates',()=>{
 const attempts=Array.from({length:1000},(_,i)=>({id:String(i),origin:`https://${i%2?'www.':''}site${i%200}.example`,stepCount:20}));const groups=groupSites(attempts);assert.equal(groups.length,200);assert.equal(groups.reduce((n,s)=>n+s.attempts.length,0),1000);assert.ok(groups.every(g=>g.attempts.length===5));
});
test('AI Pulse update modifies only its targets on existing data and pauses stale runs',async t=>{
 const f=await fixture(t);const id=Object.values(f.store.data.recipes).find(r=>r.formProfile==='aipulse-v140').id;const other=Object.values(f.store.data.recipes).filter(r=>r.id!==id).map(r=>structuredClone(r));
 await f.store.mutate(data=>{const r=data.recipes[id];delete r.aiPulsePricingFixed;for(const step of r.steps.slice(14,16))step.target=step.recordedTarget;r.savedValues.f001='Saved client data';data.runs.test={id:'test',recipeId:id,status:'failed',cursor:14,steps:structuredClone(r.steps),events:[]};});
 const next=await createApp({dataDir:f.dir});assert.equal(next.store.data.recipes[id].savedValues.f001,'Saved client data');assert.equal(next.store.data.runs.test.requiresRestart,true);assert.deepEqual(Object.values(next.store.data.recipes).filter(r=>r.id!==id),other);assert.ok(await readFile(join(f.dir,'store.before-v2.0.0.json'),'utf8'));
});
