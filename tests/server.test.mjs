import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { createApp } from '../server/app.mjs';

async function start(t,options={}) {
  const directory=options.dataDir || await mkdtemp(join(tmpdir(),'launchhub-test-'));
  const app=await createApp({dataDir:directory,seed:false,...options});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.server.address().port}`;
  let closed=false;
  const close=async()=>{if(closed)return;closed=true;await app.store.settled();app.server.closeAllConnections();await new Promise(r=>app.server.close(r));};
  t.after(async()=>{await close();if(!options.dataDir)await rm(directory,{recursive:true,force:true});});
  const request=async(path,body,extra={})=>{
    const {headers:extraHeaders,...rest}=extra;
    const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-LaunchHub':'1','X-LaunchHub-Operator':app.operatorToken,...extraHeaders},body:body===undefined?undefined:JSON.stringify(body),...rest});
    const data=(response.headers.get('content-type')||'').includes('json')?await response.json():Buffer.from(await response.arrayBuffer());
    return {status:response.status,data,response};
  };
  const event=async(id,index,kind,eventId=crypto.randomUUID(),details)=>request(`/api/runs/${id}/events`,{index,kind,eventId,details},{headers:{Authorization:`Bearer ${app.store.data.bridgeToken}`}});
  return {...app,base,request,event,directory,close};
}
const recording=`uiv.goto('https://example.com/submit');
uiv.page.fill('id=name','Recorded sample');
uiv.page.fill('id=logo','C:\\\\fakepath\\\\logo.png');
uiv.page.click('id=submit');`;
async function recipe(app,source=recording){const r=await app.request('/api/recordings',{name:'Test recording',source});assert.equal(r.status,201,JSON.stringify(r.data));return r.data.recipes[0];}

test('imports a generic recording, validates user data, stores real assets and snapshots each run',async t=>{
  const app=await start(t),r=await recipe(app);
  assert.equal(r.steps.length,4);assert.equal(r.fields.length,2);
  const missing=await app.request('/api/runs',{recipeId:r.id,values:{}});assert.equal(missing.status,422);
  const asset=await app.request('/api/assets',{name:'real-logo.png',type:'image/png',data:Buffer.from('actual-file-bytes').toString('base64')});assert.equal(asset.status,201);
  const bytes=await app.request(`/api/assets/${asset.data.id}`);assert.equal(bytes.data.toString(),'actual-file-bytes');
  const values={[r.fields[0].id]:'User A',[r.fields[1].id]:{assetId:asset.data.id}};
  const saved=await app.request(`/api/recordings/${r.id}/values`,{values},{method:'PUT'});assert.equal(saved.status,200);
  const first=await app.request('/api/runs',{recipeId:r.id,values});assert.equal(first.status,201);
  values[r.fields[0].id]='User B';const second=await app.request('/api/runs',{recipeId:r.id,values});assert.equal(second.status,201);
  const one=await app.request(`/api/runs/${first.data.run.id}`);assert.equal(one.data.values[r.fields[0].id],'User A');
  assert.equal(second.data.run.values[r.fields[0].id],'User B');
  assert.equal(second.data.run.values[r.fields[1].id].name,'real-logo.png');
  assert.equal(r.source,recording);
});

test('strict checkpoints reject omitted, repeated, unauthenticated and fabricated successful steps',async t=>{
  const app=await start(t),r=await recipe(app,`uiv.goto('https://example.com/');\nuiv.page.click('id=submit');`);
  const run=(await app.request('/api/runs',{recipeId:r.id,values:{[r.fields[0].id]:'sample'}})).data.run;
  assert.equal((await app.request(`/api/runs/${run.id}/events`,{eventId:'bad',index:0,kind:'step_started'})).status,401);
  assert.equal((await app.event(run.id,1,'step_started')).status,409);
  assert.equal((await app.event(run.id,0,'completed')).status,409);
  assert.equal((await app.event(run.id,0,'started')).status,200);
  assert.equal((await app.event(run.id,0,'step_started','dispatch-0')).status,200);
  assert.equal((await app.event(run.id,0,'step_started','dispatch-0')).status,200);
  assert.equal((await app.event(run.id,0,'step_started','dispatch-another')).status,409);
  assert.equal((await app.event(run.id,0,'step_completed','done-0')).data.cursor,1);
  assert.equal((await app.event(run.id,0,'step_completed','done-0')).data.cursor,1);
  await app.event(run.id,1,'step_started');await app.event(run.id,1,'step_completed');
  const result=await app.event(run.id,2,'completed');assert.equal(result.data.status,'completed');
  assert.equal((await app.event(run.id,2,'verified','fake',{evidence:'made up'})).status,409);
});

test('backend owns the authentication state machine and requires a protected-target proof for success',async t=>{
  const app=await start(t),r=await recipe(app,`uiv.goto('https://example.com/submit');\nuiv.page.fill('id=name','sample');`);
  const created=await app.request('/api/runs',{recipeId:r.id,values:Object.fromEntries(r.fields.map(field=>[field.id,field.defaultValue??'sample']))});
  const run=created.data.run;
  assert.ok(run?.id,JSON.stringify(created.data));
  await app.store.mutate(data=>{data.runs[run.id].platformAuth={selectors:{ready:'id=name'}};data.runs[run.id].steps[1].authAfterTarget='id=name';});
  const headers={Authorization:`Bearer ${app.store.data.bridgeToken}`};
  const transition=(state,transitionId,extra={})=>app.request(`/api/runs/${run.id}/auth/state`,{transitionId,state,...extra},{headers});
  assert.equal((await transition('AUTH_CHECKING_SESSION','auth-state-001')).status,200);
  assert.equal((await transition('AUTH_CHECKING_SESSION','auth-state-001')).data.authState.state,'AUTH_CHECKING_SESSION','duplicate delivery is idempotent');
  assert.equal((await transition('AUTH_LOGIN_STARTED','auth-state-002')).status,409,'required-session transition cannot be skipped');
  assert.equal((await transition('AUTH_REQUIRED','auth-state-003',{reason:'session'})).status,200);
  assert.equal((await transition('AUTH_LOGIN_STARTED','auth-state-004',{provider:'google'})).status,200);
  assert.equal((await transition('AUTH_PROVIDER_DETECTED','auth-state-005',{provider:'google'})).status,200);
  assert.equal((await transition('AUTH_WAITING_FOR_CONSENT','auth-state-006',{provider:'google',reason:'consent'})).status,200);
  assert.equal((await transition('AUTH_VERIFYING_SESSION','auth-state-007',{provider:'google'})).status,200);
  assert.equal((await transition('AUTH_SUCCESS','auth-state-008',{provider:'google',evidence:'redirect'})).status,422,'a redirect alone cannot verify authentication');
  assert.equal((await transition('AUTH_SUCCESS','auth-state-009',{provider:'google',evidence:'protected-target',verifiedTarget:'id=not-configured'})).status,422);
  const success=await transition('AUTH_SUCCESS','auth-state-010',{provider:'google',evidence:'protected-target',verifiedTarget:'id=name'});
  assert.equal(success.status,200);assert.equal(success.data.authState.state,'AUTH_SUCCESS');
  const saved=(await app.request(`/api/runs/${run.id}`)).data;
  assert.equal(saved.authState.transitionId,'auth-state-010');
  assert.equal(JSON.stringify(saved.authState).includes('token'),false);
});

test('paused side effects require explicit resolution and retry controls are idempotent',async t=>{
  const app=await start(t),r=await recipe(app,`uiv.goto('https://example.com/');\nuiv.page.click('id=submit');`);
  const run=(await app.request('/api/runs',{recipeId:r.id,values:{}})).data.run;
  await app.event(run.id,0,'step_started');await app.event(run.id,0,'step_completed');await app.event(run.id,1,'step_started');
  await app.event(run.id,1,'failed');
  assert.equal((await app.request(`/api/runs/${run.id}/control`,{action:'resume'})).status,409);
  assert.equal((await app.request(`/api/runs/${run.id}/control`,{action:'resume',resolution:'done'})).data.cursor,2);
  assert.equal((await app.request(`/api/runs/${run.id}/control`,{action:'resume',resolution:'done'})).data.cursor,2);
  const done=await app.event(run.id,2,'completed');assert.equal(done.data.status,'completed');
});

test('Skip Step is available during authentication and persists a skipped cursor without claiming auth success',async t=>{
  const app=await start(t),r=await recipe(app,`uiv.goto('https://example.com/submit');\nuiv.page.fill('id=name','sample');`);
  const run=(await app.request('/api/runs',{recipeId:r.id,values:{[r.fields[0].id]:'sample'}})).data.run;
  await app.store.mutate(data=>{
    const current=data.runs[run.id];current.steps[0]={...current.steps[0],op:'auth',target:'platform=google',authBlockId:'auth-test'};
    current.status='paused';current.pauseReason='auth';current.lastError='Checking Website Session';current.authState={state:'AUTH_REQUIRED'};
  });
  const result=await app.request(`/api/runs/${run.id}/control`,{action:'resume',resolution:'skip',expectedIndex:0});
  assert.equal(result.status,200);assert.equal(result.data.cursor,1);assert.equal(result.data.status,'ready');
  assert.equal(result.data.lastError,null);assert.equal(result.data.authState?.state,'AUTH_REQUIRED');
  assert.equal(result.data.events.filter(event=>event.kind==='step_skipped'&&event.index===0).length,1);
});

test('persists progress and files across restart without replaying an in-flight action',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'launchhub-restart-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const app=await start(t,{dataDir:directory}),r=await recipe(app,`uiv.goto('https://example.com/');\nuiv.page.click('id=submit');`);
  const run=(await app.request('/api/runs',{recipeId:r.id,values:{}})).data.run;
  await app.event(run.id,0,'step_started');await app.event(run.id,0,'step_completed');await app.event(run.id,1,'step_started');
  const token=app.store.data.bridgeToken;await app.close();
  const again=await start(t,{dataDir:directory});assert.equal(again.store.data.bridgeToken,token);
  const restored=(await again.request(`/api/runs/${run.id}`)).data;
  assert.equal(restored.status,'paused');assert.equal(restored.pauseReason,'restart');assert.equal(restored.cursor,1);assert.equal(restored.activeStep.index,1);
  assert.equal((await again.event(run.id,1,'started')).status,409);
});

test('recording correction changes a future target and keeps immutable source and audit',async t=>{
  const app=await start(t),source=`uiv.goto('https://example.com/');\nuiv.page.click('id=old');`,r=await recipe(app,source);
  const run=(await app.request('/api/runs',{recipeId:r.id,values:{}})).data.run;
  const patched=await app.request(`/api/runs/${run.id}/repair`,{index:1,target:'id=new'});assert.equal(patched.status,200);assert.equal(patched.data.steps[1].target,'id=new');
  const saved=(await app.request(`/api/recordings/${r.id}`)).data;
  assert.equal(saved.source,source);assert.equal(saved.patches[0].previous,'id=old');assert.equal(saved.steps[1].target,'id=new');
});

test('local API rejects cross-site calls, rebinding hosts, unpaired extension and missing CSRF header',async t=>{
  const app=await start(t);
  const localhostAlias=`http://localhost:${new URL(app.base).port}`;
  assert.equal((await app.request('/api/state',undefined,{headers:{Origin:localhostAlias}})).status,200,'same local dashboard remains valid across localhost and 127.0.0.1');
  assert.equal((await app.request('/api/state',undefined,{headers:{Origin:'https://evil.example'}})).status,403);
  const badHostStatus=await new Promise((resolve,reject)=>{http.get(app.base+'/api/state',{headers:{Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
  assert.equal(badHostStatus,403);
  const ext='chrome-extension://'+'a'.repeat(32);
  assert.equal((await app.request('/api/state',undefined,{headers:{Origin:ext}})).status,401);
  assert.equal((await app.request('/api/state',undefined,{headers:{Origin:ext,Authorization:`Bearer ${app.store.data.bridgeToken}`}})).status,200);
  assert.equal((await app.request('/api/recordings',{source:recording},{headers:{'X-LaunchHub':''}})).status,403);
});

test('unknown code blocks import, adding a second domain needs no code edits, concurrent saves survive',async t=>{
  const app=await start(t);
  assert.equal((await app.request('/api/recordings',{source:`uiv.goto('https://example.com/');\nfetch('https://bad.example');`})).status,422);
  const results=await Promise.all(['one','two','three'].map(domain=>recipe(app,`uiv.goto('https://${domain}.example/submit');\nuiv.page.fill('id=title','sample');\nuiv.page.click('id=publish');`)));
  assert.equal(new Set(results.map(r=>r.origin)).size,3);
  const state=(await app.request('/api/state')).data;assert.equal(state.recipes.length,0,'synthetic fixture hosts do not enter the available platform catalog');
  assert.equal(Object.keys(app.store.data.recipes).length,3,'isolated recordings remain available to the test store');
  const disk=JSON.parse(await readFile(join(app.directory,'store.json'),'utf8'));assert.equal(Object.keys(disk.recipes).length,3);
});
