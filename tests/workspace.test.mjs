import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,ROOT} from '../server/app.mjs';
import {dispatchRequest} from '../server/next-adapter.mjs';
import {WorkspaceDatabase} from '../server/workspace/database.mjs';
import {mapProduct,fieldMetadata} from '../server/workspace/fields.mjs';
async function fixture(t){const dir=await mkdtemp(join(tmpdir(),'lh-workspace-'));const app=await createApp({dataDir:dir});t.after(async()=>{await app.store.settled();app.server.emit('close');await rm(dir,{recursive:true,force:true});});async function request(path,method='GET',body,extra={}){const response=await dispatchRequest(new Request('http://127.0.0.1:3000'+path,{method,headers:{host:'127.0.0.1:3000','X-LaunchHub':'1',...(body===undefined?{}:{'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}),app,3000);return {status:response.status,data:await response.json()};}return {...app,dir,request};}
const product={name:'Test product',website:'https://example.test',details:{description:'Test description',email:'client@example.test',price:'29.00',freePlan:true,freeTrial:false,features:['First','Second']}};
test('workspace products persist with mapped AI Pulse values, independent of recipe drafts',async t=>{const f=await fixture(t);const r=Object.values(f.store.data.recipes).find(r=>!r.archived&&r.formProfile==='aipulse-v140');const original=structuredClone(r.savedValues);const p=await f.request('/api/workspace/products','POST',product);assert.equal(p.status,201);const m=await f.request('/api/workspace/map','POST',{recipeId:r.id,productId:p.data.id});assert.equal(m.status,200);assert.equal(m.data.values.f001,'Test product');assert.equal(m.data.values.f005,'29.00');assert.equal(m.data.values.aipulse_free_plan,true);assert.equal(m.data.values.aipulse_free_trial,false);assert.deepEqual(m.data.values.aipulse_features,['First','Second']);assert.deepEqual(r.savedValues,original);const list=await f.request('/api/workspace/products?q=Test&limit=1&page=1');assert.equal(list.data.total,1);assert.equal(list.data.items[0].id,p.data.id);assert.equal((await f.request('/api/workspace/products/'+p.data.id,'PUT',{...product,name:'Renamed'})).data.name,'Renamed');assert.equal((await f.request('/api/workspace/products','POST',{...product,details:{password:'must-not-save'}})).status,422);});
test('AI Pulse job payload uses the current product price and both saved product booleans',async t=>{
 const f=await fixture(t),recipe=Object.values(f.store.data.recipes).find(r=>!r.archived&&r.formProfile==='aipulse-v140');
 const details={...product.details,price:'23',freePlan:true,freeTrial:false};
 const saved=await f.request('/api/workspace/products','POST',{...product,name:'AI Pulse dynamic pricing fixture',details});assert.equal(saved.status,201);
 const mapped=await f.request('/api/workspace/map','POST',{recipeId:recipe.id,productId:saved.data.id});assert.equal(mapped.status,200);
 assert.equal(mapped.data.values.f005,'23');assert.equal(mapped.data.values.aipulse_free_plan,true);assert.equal(mapped.data.values.aipulse_free_trial,false);
 const queued=await f.request('/api/workspace/jobs','POST',{recipeId:recipe.id,productId:saved.data.id,values:{}});assert.equal(queued.status,201);
 const db=new WorkspaceDatabase(f.dir,ROOT);try{const row=db.db.prepare('SELECT payload FROM jobs WHERE id=?').get(queued.data.id);const payload=JSON.parse(row.payload);assert.equal(payload.values.f005,'23');assert.equal(payload.values.aipulse_free_plan,true);assert.equal(payload.values.aipulse_free_trial,false);}finally{db.close();}
});
test('product names and normalized URLs are unique while meaningful paths remain distinct',async t=>{
 const f=await fixture(t),first=await f.request('/api/workspace/products','POST',{name:'  Launch   Hub ',website:'http://www.example.test:80/app/?b=2&a=1#draft',details:{}});
 assert.equal(first.status,201);
 const byName=await f.request('/api/workspace/products','POST',{name:'launch hub',website:'https://another.example.test',details:{}});
 assert.equal(byName.status,409);assert.match(byName.data.error,/Launch Hub/);
 const byWebsite=await f.request('/api/workspace/products','POST',{name:'Different product',website:'https://example.test/app?a=1&b=2#published',details:{}});
 assert.equal(byWebsite.status,409);assert.match(byWebsite.data.error,/Launch Hub/);
 const edited=await f.request('/api/workspace/products/'+first.data.id,'PUT',{name:'Launch Hub Updated',website:'https://example.test/app/?a=1&b=2',details:{}});
 assert.equal(edited.status,200);assert.equal(edited.data.name,'Launch Hub Updated');
 const otherPath=await f.request('/api/workspace/products','POST',{name:'Different path',website:'https://example.test/other',details:{}});
 assert.equal(otherPath.status,201);
 assert.equal((await f.request('/api/workspace/products','POST',{name:'Missing URL',website:'',details:{}})).status,422);
});
test('queue snapshots product data, claims one job at a time, and dispatches the next job after completion',async t=>{
 const f=await fixture(t),recipe=Object.values(f.store.data.recipes).find(r=>!r.archived&&r.formProfile==='aipulse-v140');
 const disposable=(await f.request('/api/workspace/products','POST',{...product,name:'Disposable fixture'})).data;
 assert.equal((await f.request('/api/workspace/products/'+disposable.id,'DELETE')).status,200,'a product without history can be deleted');
 const p=(await f.request('/api/workspace/products','POST',product)).data,campaign=(await f.request('/api/workspace/campaigns','POST',{name:'Test campaign'})).data;
 const jobBody={recipeId:recipe.id,productId:p.id,campaignId:campaign.id,values:{}};
 const queued=await f.request('/api/workspace/jobs','POST',jobBody);assert.equal(queued.status,201);
 assert.equal((await f.request('/api/workspace/jobs','POST',jobBody)).status,409,'a campaign cannot queue the same product and platform twice');
 const second=await f.request('/api/workspace/jobs','POST',{...jobBody,campaignId:null});assert.equal(second.status,201);
 assert.equal((await f.request('/api/workspace/products/'+p.id,'DELETE')).status,409,'a product with queued history cannot be deleted');
 const retryDb=new WorkspaceDatabase(f.dir,ROOT);retryDb.db.prepare("UPDATE jobs SET status='attention' WHERE id=?").run(second.data.id);retryDb.close();
 const retried=await f.request('/api/workspace/jobs/'+second.data.id+'/retry','POST',{});assert.equal(retried.status,200);assert.equal(retried.data.status,'queued','a pre-run job can be retried safely');
 await f.request('/api/workspace/products/'+p.id,'PUT',{...product,name:'Changed after queueing'});
 const heartbeat=async activeRunId=>f.request('/api/runner/heartbeat','POST',{version:'2.1.0',extensionId:'a'.repeat(32),activeRunId},{authorization:`Bearer ${f.store.data.bridgeToken}`});
 const pausedQueue=await f.request('/api/workspace/queue/control','POST',{action:'pause'});assert.equal(pausedQueue.data.status,'paused');
 assert.equal((await heartbeat(null)).data.run,null,'a paused queue does not claim jobs');
 const startedQueue=await f.request('/api/workspace/queue/control','POST',{action:'resume'});assert.equal(startedQueue.status,200);assert.equal(startedQueue.data.status,'running');
 const firstDispatch=await heartbeat(null);assert.equal(firstDispatch.status,200,JSON.stringify(firstDispatch.data));assert.ok(firstDispatch.data.run,JSON.stringify({queue:(await f.request('/api/workspace/queue/state')).data,jobs:(await f.request('/api/workspace/jobs')).data,dispatch:firstDispatch.data}));
 const run=f.store.data.runs[firstDispatch.data.run.id];assert.equal(run.values.f001,'Test product');assert.equal(run.steps.length,25);assert.equal(run.queueJobId,queued.data.id);
 const handoff=await heartbeat(null);assert.equal(handoff.status,200,'a fresh dispatch may take a moment to report the active run checkpoint');assert.equal(run.status,'ready');
 const whileActive=await heartbeat(run.id);assert.equal(whileActive.status,200);assert.equal(whileActive.data.run,null);
 const waiting=(await f.request('/api/workspace/jobs?campaignId='+campaign.id)).data.items;assert.equal(waiting[0].status,'active');
 await f.request('/api/runs/'+run.id+'/control','POST',{action:'cancel'});
 const terminal=(await f.request('/api/workspace/jobs?campaignId='+campaign.id)).data.items;assert.equal(terminal[0].status,'cancelled');assert.equal(terminal[0].runStatus,'cancelled');
 const nextDispatch=await heartbeat(null);assert.equal(nextDispatch.status,200);assert.ok(nextDispatch.data.run,'the next queued job is dispatched automatically');
 const nextRun=f.store.data.runs[nextDispatch.data.run.id];assert.equal(nextRun.queueJobId,second.data.id);assert.equal(nextRun.values.f001,'Test product');
 await f.request('/api/runs/'+nextRun.id+'/control','POST',{action:'cancel'});
 await f.store.mutate(d=>{d.recipes[recipe.id].revision++});
 const stale=(await f.request('/api/workspace/jobs','POST',{...jobBody,campaignId:null})).data;
 await f.store.mutate(d=>{d.recipes[recipe.id].revision++});
 assert.equal((await heartbeat(null)).data.run,null,'a job using an old recording revision is not dispatched');
 assert.equal((await f.request('/api/workspace/jobs/'+stale.id+'/cancel','POST',{})).status,200);
});
test('queue controls immediately skip queued and inconsistent jobs, cancel running jobs, release locks and permit queue progression',async t=>{
 const f=await fixture(t),recipe=Object.values(f.store.data.recipes).find(r=>!r.archived&&r.formProfile==='aipulse-v140');
 const p=(await f.request('/api/workspace/products','POST',product)).data;
 const queued=await f.request('/api/workspace/jobs','POST',{recipeId:recipe.id,productId:p.id,values:{}});
 assert.equal(queued.status,201);
 const ordinarySkip=await f.request(`/api/workspace/jobs/${queued.data.id}/skip`,'POST',{});
 assert.equal(ordinarySkip.status,409);
 const queuedSkip=await f.request(`/api/workspace/jobs/${queued.data.id}/skip-platform`,'POST',{});
 assert.equal(queuedSkip.status,200,JSON.stringify(queuedSkip.data));assert.equal(queuedSkip.data.status,'skipped');
 const historical=(await f.request('/api/workspace/jobs','POST',{recipeId:recipe.id,productId:p.id,values:{}})).data;
 const running=(await f.request('/api/workspace/jobs','POST',{recipeId:recipe.id,productId:p.id,values:{}})).data;
 const next=(await f.request('/api/workspace/jobs','POST',{recipeId:recipe.id,productId:p.id,values:{}})).data;
 const db=new WorkspaceDatabase(f.dir,ROOT);
 const activeRun={id:'run-inconsistent-running',queueJobId:running.id,status:'running',control:null,cursor:2,steps:[],events:[],ownerUserId:null};
 try{
  db.db.prepare("UPDATE jobs SET status='attention',run_id='missing-historical-run',execution_owner='stale-runner',heartbeat_at=? WHERE id=?").run(new Date(Date.now()-360_000).toISOString(),historical.id);
  db.db.prepare("UPDATE jobs SET status='active',run_id=?,execution_owner='local-runner',heartbeat_at=? WHERE id=?").run(activeRun.id,new Date().toISOString(),running.id);
  f.store.data.runs[activeRun.id]=activeRun;
  db.setQueueState('local','running',{runnerId:'local-runner',manual:false});
 }finally{db.close();}
 const historicalSkip=await f.request(`/api/workspace/jobs/${historical.id}/skip-platform`,'POST',{});
 assert.equal(historicalSkip.status,200,JSON.stringify(historicalSkip.data));assert.equal(historicalSkip.data.status,'skipped');
 const cancelled=await f.request(`/api/workspace/jobs/${running.id}/cancel`,'POST',{});
 assert.equal(cancelled.status,200,JSON.stringify(cancelled.data));assert.equal(cancelled.data.status,'cancelled');
 const verify=new WorkspaceDatabase(f.dir,ROOT);
 try{
  const row=verify.db.prepare('SELECT status,execution_owner,heartbeat_at FROM jobs WHERE id=?').get(running.id);
  assert.equal(row.status,'cancelled');assert.equal(row.execution_owner,null);assert.equal(row.heartbeat_at,null);
  assert.equal(f.store.data.runs[activeRun.id].status,'cancelled','the running browser workflow is stopped in server state');
  assert.equal(verify.heartbeat(activeRun.id,'local',2,{runnerId:'local-runner'}),null,'a later heartbeat cannot reacquire a cancelled job lock');
  const claim=verify.claim(null,f.store.data.runs,f.store.data.recipes,{userId:'local',runnerId:'local-runner'});
  assert.equal(claim.id,next.id,'the next queued job is immediately claimable after cancellation');
  assert.equal(verify.db.prepare('SELECT attempt_count FROM jobs WHERE id=?').get(next.id).attempt_count,1);
 }finally{verify.close();}
});
test('workspace database migrations, 1000 products pagination, and old draft import are idempotent',async t=>{const dir=await mkdtemp(join(tmpdir(),'lh-db-'));t.after(()=>rm(dir,{recursive:true,force:true}));let db=new WorkspaceDatabase(dir,ROOT);const r={id:'legacy',name:'Site',savedValues:{f001:'Old saved product'},fields:[{id:'f001',label:'Name'}]};db.importDrafts({legacy:r});db.importDrafts({legacy:r});db.transaction(()=>{for(let i=0;i<1000;i++)db.saveProduct({name:'Product '+i,website:`https://product-${i}.example.test`,details:{}});});let list=db.listProducts(new URL('http://localhost/?q=Product&limit=50&page=2'));assert.equal(list.total,1001);assert.equal(list.items.length,50);assert.equal(new Set(list.items.map(p=>p.id)).size,50);db.close();db=new WorkspaceDatabase(dir,ROOT);assert.equal(db.listProducts(new URL('http://localhost/')).total,1001);db.close();});
test('queue recovery holds interrupted claims for review and retries only before a run exists',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lh-queue-recovery-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const recipe={id:'fixture-recording',name:'Fixture recording',revision:1,steps:[],fields:[],savedValues:{}};
 let db=new WorkspaceDatabase(dir,ROOT);const job=db.enqueue({recipe,values:{},signin:{alreadyLoggedIn:true,method:'existing'}});
 let claim=db.claim(job.id,{}, {[recipe.id]:recipe});db.db.prepare('UPDATE jobs SET updated_at=? WHERE id=?').run(new Date(Date.now()-120_000).toISOString(),job.id);db.close();
 db=new WorkspaceDatabase(dir,ROOT);db.recover({});let listed=db.listJobs(new URL('http://localhost/api/workspace/jobs'),{}).items[0];
 assert.equal(listed.status,'attention');assert.match(listed.error,/browser stopped before this submission started/i);assert.equal(db.queueState().status,'paused');
 assert.equal(db.retry(job.id,{}).status,'queued','an interrupted claim without a run can be retried');
 claim=db.claim(job.id,{}, {[recipe.id]:recipe});const run={id:'fixture-run',queueJobId:job.id,status:'running',cursor:1,events:[]};db.link(job.id,run);
 db.db.prepare('UPDATE jobs SET heartbeat_at=? WHERE id=?').run(new Date(Date.now()-120_000).toISOString(),job.id);
 db.recover({[run.id]:run});listed=db.listJobs(new URL('http://localhost/api/workspace/jobs'),{[run.id]:run}).items[0];
 assert.equal(listed.status,'attention');assert.match(listed.error,/Chrome disconnected/);assert.equal(db.queueState().status,'paused');
 assert.throws(()=>db.retry(job.id,{[run.id]:run}),/run history/,'a job with a run cannot be retried automatically');
 db.close();
});
test('field mapping supports configured keys, transforms, choices and defaults without changing steps',()=>{const field={id:'f',label:'Name',type:'text',required:false};fieldMetadata(field,{productKey:'brandName',transform:'trim',options:[{label:'A',value:'A'}],widget:'dropdown',visibleWhen:{fieldId:'other',equals:true}});const recipe={id:'r',fields:[field,{id:'other',type:'boolean',defaultValue:true}]};assert.deepEqual(mapProduct(recipe,{details:{brandName:' A '}}),{f:'A',other:true});assert.throws(()=>fieldMetadata(field,{productKey:'password'}));});
test('legacy framework and language fields reuse and filter the canonical technology stack',()=>{
 const recipe={id:'tech',fields:[
  {id:'frameworks',label:'Frameworks',type:'list',productKey:'frameworks'},
  {id:'languages',label:'Languages',type:'list',productKey:'languages'},
  {id:'build',label:'Build stack',type:'list',productKey:'buildStack'},
 ]};
 assert.deepEqual(mapProduct(recipe,{details:{techStack:['nextjs','python','postgresql']}}),{
  frameworks:['Next.js'],languages:['Python'],build:['Next.js','Python','PostgreSQL'],
 });
});
test('workspace calls are rejected from a foreign origin and passwords never enter queued payloads',async t=>{const f=await fixture(t);const r=Object.values(f.store.data.recipes).find(x=>!x.archived&&x.origin.includes('directree'));const body={recipeId:r.id,values:{[r.fields[0].id]:'https://example.test'},signin:{alreadyLoggedIn:false,method:'email-password',email:'test@example.test'}};assert.equal((await f.request('/api/workspace/jobs','POST',body)).status,422);assert.equal((await f.request('/api/workspace/jobs','POST',{...body,password:'secret'})).status,400);assert.equal((await f.request('/api/workspace/products','GET',undefined,{origin:'https://foreign.example'})).status,403);});
test('operator configuration revisions are retained, and client views do not expose source',async t=>{const f=await fixture(t);const r=Object.values(f.store.data.recipes).find(x=>!x.archived&&x.origin.includes('directree'));const headers={'X-LaunchHub-Operator':f.operatorToken};const steps=structuredClone(r.steps),revision=r.revision;const priorVersions=(await f.request('/api/recordings/'+r.id+'/versions','GET',undefined,headers)).data.versions.length;const patched=await f.request('/api/recordings/'+r.id,'PATCH',{layout:'single',fields:[{id:r.fields[0].id,productKey:'website',validation:{maxLength:300}}]},headers);assert.equal(patched.status,200);assert.deepEqual(patched.data.steps,steps);const history=await f.request('/api/recordings/'+r.id+'/versions','GET',undefined,headers);assert.equal(history.status,200);assert.equal(history.data.versions.length,priorVersions+1);assert.equal(history.data.current,revision+1);assert.equal((await f.request('/api/recordings/'+r.id+'/versions')).status,403);});
test('credential-bearing recording inputs are rejected before source storage',async t=>{const f=await fixture(t);const result=await f.request('/api/recordings','POST',{name:'Credential fixture',source:"uiv.goto('https://example.test/');\nuiv.page.fill('id=password','never-save-this');"},{'X-LaunchHub-Operator':f.operatorToken});assert.equal(result.status,422);assert.ok(!JSON.stringify(f.store.data.sources).includes('never-save-this'));});
test('legacy website aliases resolve to one canonical product field without exposing recording targets',async t=>{const f=await fixture(t);const r=Object.values(f.store.data.recipes).find(x=>!x.archived&&x.origin.includes('directree'));const headers={'X-LaunchHub-Operator':f.operatorToken};assert.equal((await f.request('/api/recordings/'+r.id,'PATCH',{fields:[{id:r.fields[0].id,productKey:'customWebsite'}]},headers)).status,200);const catalog=await f.request('/api/workspace/product-fields');assert.equal(catalog.status,200);const field=catalog.data.fields.find(x=>x.id==='website');assert.equal(field.type,'url');assert.equal(field.target,undefined);assert.equal(field.sample,undefined);assert.equal(catalog.data.fields.some(x=>x.id==='customWebsite'),false);});
