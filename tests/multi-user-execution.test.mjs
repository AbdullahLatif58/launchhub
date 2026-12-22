import test from 'node:test';
import assert from 'node:assert/strict';
import {PrismaWorkspaceDatabase} from '../server/workspace/prisma-database.mjs';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fakePrisma(initialJobs){
  const jobs=new Map(initialJobs.map(job=>[job.id,job])),locks=new Map();let activeTransactions=0,maxActiveTransactions=0;
  async function lock(key){
    const previous=locks.get(key)||Promise.resolve();let release;
    const gate=new Promise(resolve=>{release=resolve;}),tail=previous.then(()=>gate);locks.set(key,tail);await previous;
    return ()=>{release();if(locks.get(key)===tail)locks.delete(key);};
  }
  function matches(job,where={}){
    if(where.id&&job.id!==where.id)return false;
    if(where.userId&&job.userId!==where.userId)return false;
    if(where.status&&typeof where.status==='string'&&job.status!==where.status)return false;
    if(where.status?.in&&!where.status.in.includes(job.status))return false;
    if(where.AND&&where.AND.some(part=>!matches(job,part)))return false;
    if(where.OR&&!where.OR.some(part=>matches(job,part)))return false;
    if(Object.hasOwn(where,'runnerId')&&job.runnerId!==where.runnerId)return false;
    return true;
  }
  const workspaceJob={
    async findMany({where={}}={}){await sleep(1);return [...jobs.values()].filter(job=>matches(job,where)).map(job=>({...job}));},
    async findFirst({where={}}={}){await sleep(1);const job=[...jobs.values()].find(item=>matches(item,where));return job?{...job}:null;},
    async findUnique({where}){const job=jobs.get(where.id);return job?{...job}:null;},
    async updateMany({where,data}){
      const job=jobs.get(where.id);if(!job||!matches(job,where))return{count:0};
      Object.assign(job,data);return{count:1};
    },
  };
  const prisma={workspaceJob,workflowExecution:{async findUnique(){return null;}},async $transaction(fn){let release=null,locked=false;const tx={workspaceJob,workflowExecution:prisma.workflowExecution,async $queryRaw(_strings,key){release=await lock(String(key));locked=true;activeTransactions++;maxActiveTransactions=Math.max(maxActiveTransactions,activeTransactions);await sleep(2);return true;}};try{return await fn(tx);}finally{if(locked){activeTransactions--;release();}}}};
  return {prisma,jobs,get maxActiveTransactions(){return maxActiveTransactions;}};
}

test('100 users claim the same platform independently while duplicate claims stay runner-local',async()=>{
  const recipe={id:'shared-platform-recording',revision:1,archived:false},recipes={[recipe.id]:recipe};
  const jobs=Array.from({length:100},(_,index)=>({id:`job-${index}`,userId:`user-${index}`,runnerId:`runner-${index}`,recipeId:recipe.id,recipeRevision:1,recipeName:'Shared platform',payload:{values:{f001:`Test product ${index}`},signin:{alreadyLoggedIn:true}},status:'queued',attemptCount:0,currentStep:0,createdAt:new Date(index),updatedAt:new Date(index),startedAt:null}));
  jobs.push({id:'duplicate-job',userId:'duplicate-user',runnerId:'duplicate-runner',recipeId:recipe.id,recipeRevision:1,recipeName:'Shared platform',payload:{values:{f001:'One test product'},signin:{alreadyLoggedIn:true}},status:'queued',attemptCount:0,currentStep:0,createdAt:new Date(),updatedAt:new Date(),startedAt:null});
  const fake=fakePrisma(jobs),database=new PrismaWorkspaceDatabase(fake.prisma);
  const claims=await Promise.all(jobs.slice(0,100).map(job=>database.claim(job.id,{},recipes,{userId:job.userId,runnerId:job.runnerId})));
  assert.equal(claims.length,100);
  assert.equal(new Set(claims.map(claim=>claim.userId)).size,100);
  assert.equal(new Set(claims.map(claim=>claim.runnerId)).size,100);
  assert.ok(fake.maxActiveTransactions>1,'independent users enter claim transactions concurrently');
  assert.equal([...fake.jobs.values()].filter(job=>job.status==='dispatching').length,100);

  const duplicates=await Promise.allSettled(Array.from({length:12},()=>database.claim('duplicate-job',{},recipes,{userId:'duplicate-user',runnerId:'duplicate-runner'})));
  assert.equal(duplicates.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(duplicates.filter(result=>result.status==='rejected').length,11);
});

test('a browser runner cannot auto-claim or explicitly claim another runner’s queued job',async()=>{
  const recipe={id:'same-account-shared-platform',revision:1,archived:false},recipes={[recipe.id]:recipe};
  const jobs=['runner-b','runner-a'].map((runnerId,index)=>({id:`${runnerId}-job`,userId:'same-user',runnerId,recipeId:recipe.id,recipeRevision:1,recipeName:'Shared platform',payload:{values:{f001:`Product ${index}`},signin:{alreadyLoggedIn:true}},status:'queued',attemptCount:0,currentStep:0,createdAt:new Date(index),updatedAt:new Date(index),startedAt:null}));
  const fake=fakePrisma(jobs),database=new PrismaWorkspaceDatabase(fake.prisma);
  await assert.rejects(database.claim('runner-b-job',{},recipes,{userId:'same-user',runnerId:'runner-a'}),/No queued submission/);
  const first=await database.claim(null,{},recipes,{userId:'same-user',runnerId:'runner-a'});
  assert.equal(first.id,'runner-a-job');
  const second=await database.claim(null,{},recipes,{userId:'same-user',runnerId:'runner-b'});
  assert.equal(second.id,'runner-b-job');
});
