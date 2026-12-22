import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import nextEnv from '@next/env';
import {createApp} from '../../server/app.mjs';
import {getPrisma,disconnectPrisma,isPostgresConfigured} from '../../server/db/prisma.mjs';

nextEnv.loadEnvConfig(join(process.cwd(),'server'));
if(!isPostgresConfigured())throw new Error('RWLA_DATABASE_URL is required for runner submission verification.');

const prisma=await getPrisma(),baselineProducts=await prisma.product.count();
const dataDir=await mkdtemp(join(tmpdir(),'launchhub-runner-submit-'));
const suffix=randomUUID(),password=`Runner-${randomUUID()}-Strong`;
const accounts=[
  {email:`runner-a-${suffix}@example.invalid`,username:`Runner A ${suffix}`},
  {email:`runner-b-${suffix}@example.invalid`,username:`Runner B ${suffix}`},
];
const userIds=[],productIds=[],jobIds=[],batchIds=[],runIds=[];
let recipeId=null,recipeName='',recipeOrigin='',recipeStartUrl='';
let app=null,baseUrl='';

async function start(){
  app=await createApp({dataDir,seed:false});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
  baseUrl=`http://127.0.0.1:${app.server.address().port}`;
}
async function stop(){
  if(!app)return;app.server.closeAllConnections();await new Promise(resolve=>app.server.close(resolve));app=null;
}
async function request(path,{method='GET',body,cookie='',token='',operator=false}={}){
  const response=await fetch(`${baseUrl}${path}`,{method,headers:{'X-LaunchHub':'1',...(cookie?{Cookie:cookie}:{}),...(token?{Authorization:`Bearer ${token}`} : {}),...(operator?{'X-LaunchHub-Operator':app.operatorToken}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  let payload={};try{payload=await response.json();}catch{}
  return {status:response.status,payload,headers:response.headers};
}
async function makeUser(account,index){
  const signup=await request('/api/auth/signup',{method:'POST',body:{...account,email:account.email,password,confirmPassword:password}});
  assert.equal(signup.status,201,JSON.stringify(signup.payload));
  const userId=signup.payload.user.id;userIds.push(userId);
  const login=await request('/api/auth/login',{method:'POST',body:{email:account.email,password}});
  assert.equal(login.status,200,JSON.stringify(login.payload));
  const extension=await request('/api/auth/extension/login',{method:'POST',body:{email:account.email,password}});
  assert.equal(extension.status,201,JSON.stringify(extension.payload));
  const sessionCookie=login.headers.get('set-cookie')?.split(';',1)[0]||'';
  assert.ok(sessionCookie.startsWith('launchhub_session='));
  return {userId,extensionToken:extension.payload.token,runnerId:extension.payload.runnerId,cookie:sessionCookie,index};
}

try{
  const lockResult=await prisma.$transaction(tx=>tx.$queryRaw`SELECT true AS acquired FROM (SELECT pg_advisory_xact_lock(1279744597,1)) AS advisory_lock`);
  assert.equal(lockResult[0]?.acquired,true,'void advisory locks must be wrapped in a supported result type');
  await start();
  const [a,b]=await Promise.all(accounts.map(makeUser));
  recipeName=`Controlled Postgres runner ${suffix}`;recipeOrigin=`https://example.invalid/controlled-form/${suffix}`;
  const platformResponse=await request('/api/recordings',{method:'POST',operator:true,body:{name:recipeName,source:`uiv.goto('${recipeOrigin}');`}});
  assert.equal(platformResponse.status,201,JSON.stringify(platformResponse.payload));
  const recipe=platformResponse.payload.recipes[0];assert.ok(recipe?.id);recipeId=recipe.id;recipeOrigin=recipe.origin;recipeStartUrl=recipe.startUrl;
  await app.store.mutate(data=>{data.recipes[recipe.id].signinRequired=false;data.recipes[recipe.id].signinMethods=['existing'];});

  const products=[];
  for(const account of [a,b]){
    const name=`Runner fixture ${account.index} ${suffix}`;
    const created=await request('/api/workspace/products',{method:'POST',cookie:account.cookie,body:{name,website:`https://fixture-${account.index}-${suffix}.example.invalid`,details:{name,tagline:'Temporary execution fixture',description:'A controlled local runner test product.',category:['software'],tags:['test'],features:['local only']}}});
    assert.equal(created.status,201,JSON.stringify(created.payload));productIds.push(created.payload.id);products.push(created.payload);
  }
  const requestId=`runner-submit-${suffix}`;
  const payloads=[a,b].map((account,index)=>request('/api/runner/submit',{method:'POST',token:account.extensionToken,body:{productId:products[index].id,platformIds:[recipe.id],requestId}}));
  const submitted=await Promise.all(payloads);
  assert.deepEqual(submitted.map(result=>result.status),[201,201],JSON.stringify(submitted.map(result=>result.payload)));
  const runs=submitted.map(result=>result.payload.run);
  runIds.push(...runs.map(run=>run.id));
  const submittedJobIds=submitted.map(result=>result.payload.workflow.entries[0]?.jobId);
  assert.ok(runs.every(run=>run?.id)&&submittedJobIds.every(Boolean),`each runner should claim its own queued job immediately: ${JSON.stringify(submitted.map(result=>result.payload))}`);
  assert.notEqual(runs[0].id,runs[1].id);
  const jobs=await Promise.all([a,b].map((account,index)=>request(`/api/workspace/jobs?limit=100`,{cookie:account.cookie})));
  for(let index=0;index<2;index++){
    assert.equal(jobs[index].status,200);
    const job=jobs[index].payload.items.find(item=>item.id===submittedJobIds[index]);
    assert.equal(job?.status,'active');assert.equal(job?.attemptCount,1,'a successful atomic claim increments the attempt count exactly once');
    assert.equal(job?.runnerId,[a,b][index].runnerId);
    jobIds.push(job.id);batchIds.push(submitted[index].payload.workflow.id);
  }
  const heartbeats=await Promise.all([a,b].map((account,index)=>request('/api/runner/heartbeat',{method:'POST',token:account.extensionToken,body:{version:'controlled-postgres-test',runnerId:account.runnerId,activeRunId:runs[index].id}})));
  assert.ok(heartbeats.every(result=>result.status===200),JSON.stringify(heartbeats.map(result=>result.payload)));

  const duplicate=await request('/api/runner/submit',{method:'POST',token:a.extensionToken,body:{productId:products[0].id,platformIds:[recipe.id],requestId}});
  assert.equal(duplicate.status,201,JSON.stringify(duplicate.payload));
  assert.equal(duplicate.payload.workflow.id,submitted[0].payload.workflow.id,'a retry must return the original workflow');
  const aJobs=await prisma.workspaceJob.findMany({where:{userId:a.userId,recipeId:recipe.id}});
  assert.equal(aJobs.length,1,'repeated request IDs must not create a duplicate submission');
  assert.equal((await prisma.workspaceJob.count({where:{userId:b.userId,recipeId:recipe.id}})),1,'another account can run the same platform concurrently');

  const nextResponse=await request('/api/runner/submit',{method:'POST',token:b.extensionToken,body:{productId:products[1].id,platformIds:[recipe.id],requestId:`${requestId}-queued-next`}});
  assert.equal(nextResponse.status,201,JSON.stringify(nextResponse.payload));
  const nextJobId=nextResponse.payload.workflow.entries[0]?.jobId;assert.ok(nextJobId,'a second job should remain queued behind the first runner job');
  jobIds.push(nextJobId);batchIds.push(nextResponse.payload.workflow.id);

  await prisma.workspaceJob.update({where:{id:submittedJobIds[0]},data:{status:'attention',heartbeatAt:new Date(Date.now()-180_000),executionOwner:a.runnerId}});
  await app.store.mutate(data=>{data.runs[runs[0].id].status='running';data.runs[runs[0].id].control=null;});
  const skipResponse=await request(`/api/runner/jobs/${submittedJobIds[0]}/skip-platform`,{method:'POST',token:a.extensionToken,body:{}});
  assert.equal(skipResponse.status,200,JSON.stringify(skipResponse.payload));assert.equal(skipResponse.payload.status,'skipped');
  const skippedRow=await prisma.workspaceJob.findUnique({where:{id:submittedJobIds[0]}});
  assert.equal(skippedRow.status,'skipped');assert.equal(skippedRow.executionOwner,null);assert.equal(skippedRow.heartbeatAt,null);
  assert.equal(app.store.data.runs[runs[0].id].status,'skipped','a running but historically attention-marked run stops cleanly');
  const extensionStatus=await request('/api/extension/status',{token:a.extensionToken});
  assert.equal(extensionStatus.status,200,JSON.stringify(extensionStatus.payload));
  assert.equal(extensionStatus.payload.jobs.find(job=>job.id===submittedJobIds[0])?.status,'skipped');
  assert.equal(extensionStatus.payload.queue.counts.skipped,1,'extension queue status reflects the persisted skip immediately');

  const cancelResponse=await request(`/api/runner/jobs/${submittedJobIds[1]}/cancel`,{method:'POST',token:b.extensionToken,body:{}});
  assert.equal(cancelResponse.status,200,JSON.stringify(cancelResponse.payload));assert.equal(cancelResponse.payload.status,'cancelled');
  const cancelledRow=await prisma.workspaceJob.findUnique({where:{id:submittedJobIds[1]}});
  assert.equal(cancelledRow.status,'cancelled');assert.equal(cancelledRow.executionOwner,null);assert.equal(cancelledRow.heartbeatAt,null);
  assert.equal(app.store.data.runs[runs[1].id].status,'cancelled');
  const progression=await request('/api/runner/heartbeat',{method:'POST',token:b.extensionToken,body:{version:'controlled-queue-test',runnerId:b.runnerId,activeRunId:null}});
  assert.equal(progression.status,200,JSON.stringify(progression.payload));assert.ok(progression.payload.run,'the queued job starts after the active job is cancelled');
  runIds.push(progression.payload.run.id);
  assert.equal(app.store.data.runs[progression.payload.run.id].queueJobId,nextJobId);
  const progressionRow=await prisma.workspaceJob.findUnique({where:{id:nextJobId}});
  assert.equal(progressionRow.status,'active');assert.equal(progressionRow.attemptCount,1);

  console.log(JSON.stringify({ok:true,postgresAdvisoryClaim:'passed',simultaneousAccounts:2,samePlatform:recipe.name,runnerHeartbeatStatuses:heartbeats.map(result=>result.status),claimedJobs:jobs.map(result=>result.payload.items.find(item=>item.recipeId===recipe.id)?.attemptCount),duplicateRequest:'returned original workflow; one job per account',queueSkip:'passed for an attention row with a running historical run',queueCancel:'passed while Chrome execution was active',lockCleanup:'executionOwner and heartbeatAt cleared',extensionQueueSync:'persisted skip visible with matching count',queueProgression:'next job claimed once after cancellation',externalSubmission:'none; fixture origin is example.invalid and the browser was not attached'},null,2));
}finally{
  const testStore=app?.store;
  await stop();
  if(recipeId&&testStore)await testStore.mutate(data=>{
    for(const id of runIds)delete data.runs[id];
    const fixture=data.recipes[recipeId];
    if(fixture?.name===recipeName&&fixture?.origin===recipeOrigin&&fixture?.startUrl===recipeStartUrl){
      const sourceId=fixture.sourceId;delete data.recipes[recipeId];
      for(const key of Object.keys(data.recipeVersions||{}))if(key.startsWith(`${recipeId}:`))delete data.recipeVersions[key];
      if(sourceId&&!Object.values(data.recipes).some(item=>item.sourceId===sourceId))delete data.sources[sourceId];
    }
  });
  if(userIds.length)await prisma.workspaceJob.deleteMany({where:{userId:{in:userIds}}});
  if(jobIds.length)await prisma.workspaceJob.deleteMany({where:{id:{in:jobIds}}});
  if(batchIds.length)await prisma.workflowBatch.deleteMany({where:{id:{in:batchIds}}});
  if(productIds.length)await prisma.product.deleteMany({where:{id:{in:productIds}}});
  if(userIds.length)await prisma.user.deleteMany({where:{id:{in:userIds}}});
  if(recipeId){
    const fixture=await prisma.recording.findUnique({where:{id:recipeId},select:{name:true,origin:true,startUrl:true,sourceId:true}});
    if(fixture){
      if(fixture.name!==recipeName||fixture.origin!==recipeOrigin||fixture.startUrl!==recipeStartUrl)throw new Error('Refusing to remove a recording that is not this controlled test fixture.');
      if(await prisma.workspaceJob.count({where:{recipeId}})!==0)throw new Error('Controlled runner fixture still has associated jobs; refusing to remove it.');
      if(runIds.length)await prisma.recordingRun.deleteMany({where:{id:{in:runIds}}});
      await prisma.recording.delete({where:{id:recipeId}});
      if(fixture.sourceId&&await prisma.recording.count({where:{sourceId:fixture.sourceId}})===0)await prisma.recordingSource.deleteMany({where:{id:fixture.sourceId}});
    }
  }
  const finalProducts=await prisma.product.count();
  await disconnectPrisma();await rm(dataDir,{recursive:true,force:true});
  if(finalProducts!==baselineProducts)throw new Error(`Temporary runner verification changed the product count: ${baselineProducts} -> ${finalProducts}.`);
}
