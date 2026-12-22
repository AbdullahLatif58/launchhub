import {randomUUID} from 'node:crypto';
import {fail,plain,requireText,pageArgs,validateDetails,checkProductInput} from './common.mjs';
import {cleanProductName,normalizeProductName,normalizeProductWebsite} from './normalize.mjs';
import {draftProduct,mapProduct} from './fields.mjs';
import {getPrisma} from '../db/prisma.mjs';
import {publicDatabaseError} from '../db/errors.mjs';

const now=()=>new Date();
const stamp=value=>new Date(value||Date.now());
const parseJson=value=>typeof value==='string'?JSON.parse(value):value;
const contains=text=>text?{contains:text,mode:'insensitive'}:undefined;
const LEGACY_WORKSPACE_LOCK_KEY=1279744597;
const LEGACY_WORKSPACE_LOCK_SLOT=1;
const runnerJobScope=runnerId=>runnerId?{OR:[{runnerId},{runnerId:null,status:'queued'}]}:{};
async function lockLegacyWorkspace(tx){
  await tx.$queryRaw`SELECT true AS acquired FROM (SELECT pg_advisory_xact_lock(${LEGACY_WORKSPACE_LOCK_KEY},${LEGACY_WORKSPACE_LOCK_SLOT})) AS advisory_lock`;
}
async function lockProductScope(tx,userId){
  const scope=userId||'__global__';
  await tx.$queryRaw`SELECT true AS acquired FROM (SELECT pg_advisory_xact_lock(hashtextextended(${`launchhub-products:${scope}`},0))) AS advisory_lock`;
}

export class PrismaWorkspaceDatabase {
  constructor(prisma){this.db=prisma;}
  static async open(directory,root,{importLegacy=false}={}){
    const db=new PrismaWorkspaceDatabase(await getPrisma());
    if(importLegacy)await db.importLegacyWorkspace(directory,root);
    return db;
  }
  async importLegacyWorkspace(directory,root){
    const marker='legacy-workspace-sqlite-v1';
    if(await this.db.migrationCheckpoint.findUnique({where:{id:marker}}))return;
    const {WorkspaceDatabase}=await import('./database.mjs');
    const legacy=new WorkspaceDatabase(directory,root);
    try {
      const snapshot=legacy.snapshot();
      await this.db.$transaction(async tx=>{
        await lockLegacyWorkspace(tx);
        if(await tx.migrationCheckpoint.findUnique({where:{id:marker}}))return;
        if(snapshot.products.length)await tx.product.createMany({data:snapshot.products.map(p=>{
          const name=cleanProductName(p.name)||p.name;
          const web=normalizeProductWebsite(p.website||'');
          return {id:p.id,name,normalizedName:normalizeProductName(name),website:web.display,normalizedWebsite:web.normalized,details:p.details,createdAt:stamp(p.created_at),updatedAt:stamp(p.updated_at)};
        }),skipDuplicates:true});
        if(snapshot.campaigns.length)await tx.campaign.createMany({data:snapshot.campaigns.map(c=>({id:c.id,name:c.name,createdAt:stamp(c.created_at),updatedAt:stamp(c.updated_at)})),skipDuplicates:true});
        if(snapshot.jobs.length)await tx.workspaceJob.createMany({data:snapshot.jobs.map(j=>({id:j.id,userId:j.user_id||null,platformAccountId:j.platform_account_id||null,campaignId:j.campaign_id,productId:j.product_id,recipeId:j.recipe_id,recipeRevision:j.recipe_revision,recipeName:j.recipe_name,payload:j.payload,status:j.status,runId:j.run_id,createdAt:stamp(j.created_at),updatedAt:stamp(j.updated_at),error:j.error})),skipDuplicates:true});
        if(snapshot.importedDrafts.length)await tx.importedDraft.createMany({data:snapshot.importedDrafts.map(d=>({recipeId:d.recipe_id,productId:d.product_id})),skipDuplicates:true});
        if(snapshot.workflowBatches.length)await tx.workflowBatch.createMany({data:snapshot.workflowBatches.map(b=>({id:b.id,userId:b.user_id||null,productId:b.product_id,status:b.status,createdAt:stamp(b.created_at),updatedAt:stamp(b.updated_at)})),skipDuplicates:true});
        if(snapshot.workflowExecutions.length)await tx.workflowExecution.createMany({data:snapshot.workflowExecutions.map(e=>({id:e.id,batchId:e.batch_id,jobId:e.job_id,platformId:e.platform_id,status:e.status,errors:e.errors,createdAt:stamp(e.created_at),updatedAt:stamp(e.updated_at)})),skipDuplicates:true});
        await tx.migrationCheckpoint.create({data:{id:marker,recordCounts:{products:snapshot.products.length,campaigns:snapshot.campaigns.length,jobs:snapshot.jobs.length,importedDrafts:snapshot.importedDrafts.length,workflowBatches:snapshot.workflowBatches.length,workflowExecutions:snapshot.workflowExecutions.length}}});
      });
    } catch(error) { throw publicDatabaseError(error); }
    finally {legacy.close();}
  }

  product(row){
    return row?{id:row.id,userId:row.userId||null,name:row.name,website:row.website,details:parseJson(row.details),createdAt:stamp(row.createdAt).toISOString(),updatedAt:stamp(row.updatedAt).toISOString()}:null;
  }

  async getProduct(id,userId){
    try{
      const row=await this.db.product.findFirst({where:{id,...(userId?{userId}:{})}});
      const p=this.product(row);
      if(!p)fail(404,'Product not found.');
      return p;
    }catch(error){throw publicDatabaseError(error);}
  }

  async saveProduct(body,id=randomUUID(),userId=null){
    const {name,normalizedName,website,normalizedWebsite,details}=checkProductInput(body),time=now();
    try{
      return await this.db.$transaction(async tx=>{
        const observed=await tx.product.findUnique({where:{id},select:{id:true,userId:true}});
        if(observed&&userId&&observed.userId&&observed.userId!==userId)fail(404,'Product not found.');
        let effectiveUserId=observed?(observed.userId||userId):userId;
        await lockProductScope(tx,effectiveUserId);
        const existing=await tx.product.findUnique({where:{id},select:{id:true,userId:true}});
        if(existing&&userId&&existing.userId&&existing.userId!==userId)fail(404,'Product not found.');
        effectiveUserId=existing?(existing.userId||userId):userId;
        const effectiveScope=effectiveUserId?{userId:effectiveUserId}:{userId:null};

        const nameConflict=await tx.product.findFirst({
          where:{...effectiveScope,normalizedName,id:{not:id}},
          select:{id:true,name:true},
        });
        if(nameConflict)fail(409,`A product named "${nameConflict.name}" already exists.`);

        if(normalizedWebsite){
          const webConflict=await tx.product.findFirst({
            where:{...effectiveScope,normalizedWebsite,id:{not:id}},
            select:{id:true,name:true,website:true},
          });
          if(webConflict)fail(409,`The website URL is already used by "${webConflict.name}".`);
        }

        const row=await tx.product.upsert({
          where:{id},
          create:{id,userId:effectiveUserId,name,normalizedName,website,normalizedWebsite,details,createdAt:time,updatedAt:time},
          update:{userId:effectiveUserId,name,normalizedName,website,normalizedWebsite,details,updatedAt:time},
        });
        return this.product(row);
      });
    }catch(error){
      if(error?.code==='P2002'){
        const scope=userId?{userId}:{userId:null},conditions=[{normalizedName},...(normalizedWebsite?[{normalizedWebsite}]:[])];
        const duplicate=await this.db.product.findFirst({where:{...scope,id:{not:id},OR:conditions},select:{id:true,name:true,normalizedName:true,website:true}}).catch(()=>null);
        if(duplicate)fail(409,duplicate.normalizedName===normalizedName?`A product named "${duplicate.name}" already exists.`:`The website URL is already used by "${duplicate.name}".`);
        fail(409,'A product with that name or website URL already exists.');
      }
      throw publicDatabaseError(error);
    }
  }

  async deleteProduct(id,userId=null){
    try{return await this.db.$transaction(async tx=>{
      const existing=await tx.product.findFirst({where:{id,...(userId?{userId}:{})},select:{id:true,name:true}});
      if(!existing)fail(404,'Product not found.');
      const activeJob=await tx.workspaceJob.findFirst({where:{productId:id,status:{in:['queued','dispatching','active','attention']}},select:{id:true}});
      if(activeJob)fail(409,`“${existing.name}” has active or queued submission jobs and cannot be deleted.`);
      if(await tx.workflowBatch.findFirst({where:{productId:id},select:{id:true}})||await tx.workspaceJob.findFirst({where:{productId:id},select:{id:true}})){
        fail(409,`“${existing.name}” has submission history and cannot be deleted.`);
      }
      await tx.importedDraft.deleteMany({where:{productId:id}});
      await tx.product.delete({where:{id}});
      return {id,deleted:true};
    });}catch(error){throw publicDatabaseError(error);}
  }

  async importDrafts(recipes){
    const marker='legacy-recorder-drafts-v1';
    try{return await this.db.$transaction(async tx=>{
      await lockLegacyWorkspace(tx);
      if(await tx.migrationCheckpoint.findUnique({where:{id:marker}}))return {created:0,reused:0,skipped:0,alreadyImported:true};
      let created=0,reused=0,skipped=0;
      for(const recipe of Object.values(recipes||{})){
        if(!Object.keys(recipe.savedValues||{}).length){skipped++;continue;}
        if(await tx.importedDraft.findUnique({where:{recipeId:recipe.id}})){skipped++;continue;}
        const draft=draftProduct(recipe),time=now();
        const name=cleanProductName(draft.name).slice(0,160)||`Saved ${recipe.name} draft`;
        const normalizedName=normalizeProductName(name),web=normalizeProductWebsite(draft.website||'');
        const normalizedWebsite=web.normalized;
        const conflicts=await tx.product.findMany({
          where:{userId:null,OR:[{normalizedName},...(normalizedWebsite?[{normalizedWebsite}]:[])]},
          select:{id:true,name:true,normalizedName:true,normalizedWebsite:true,details:true},
        });
        const byName=conflicts.find(product=>product.normalizedName===normalizedName);
        const byWebsite=normalizedWebsite?conflicts.find(product=>product.normalizedWebsite===normalizedWebsite):null;
        if(byName&&byWebsite&&byName.id!==byWebsite.id)fail(409,`Legacy draft "${name}" matches two different existing products; resolve the product mapping before importing drafts.`);
        let product=byWebsite||byName;
        if(product){
          const prior=parseJson(product.details)||{},candidate=validateDetails(draft.details);
          const priorRecipeValues=plain(prior.recipeValues)?prior.recipeValues:{};
          const candidateRecipeValues=plain(candidate.recipeValues)?candidate.recipeValues:{};
          const recipeValues={...candidateRecipeValues,...priorRecipeValues};
          if(!Object.hasOwn(priorRecipeValues,recipe.id)&&Object.hasOwn(candidateRecipeValues,recipe.id))recipeValues[recipe.id]=candidateRecipeValues[recipe.id];
          const merged=validateDetails({...candidate,...prior,recipeValues});
          if(JSON.stringify(merged)!==JSON.stringify(prior))product=await tx.product.update({where:{id:product.id},data:{details:merged,updatedAt:time}});
          reused++;
        }else{
          product=await tx.product.create({data:{id:randomUUID(),userId:null,name,normalizedName,website:web.display,normalizedWebsite,details:validateDetails(draft.details),createdAt:time,updatedAt:time}});
          created++;
        }
        await tx.importedDraft.create({data:{recipeId:recipe.id,productId:product.id}});
      }
      await tx.migrationCheckpoint.create({data:{id:marker,recordCounts:{created,reused,skipped,sourceRecipes:Object.keys(recipes||{}).length}}});
      return {created,reused,skipped,alreadyImported:false};
    });}catch(error){throw publicDatabaseError(error);}
  }

  async listProducts(url,userId=null){
    const {page,limit,q}=pageArgs(url);
    const clauses=[];
    if(userId)clauses.push({userId});
    if(q)clauses.push({OR:[{name:contains(q)},{website:contains(q)}]});
    const where=clauses.length?{AND:clauses}:{};
    try{
      const [total,rows]=await Promise.all([
        this.db.product.count({where}),
        this.db.product.findMany({where,orderBy:[{updatedAt:'desc'},{id:'asc'}],take:limit,skip:(page-1)*limit}),
      ]);
      return {items:rows.map(r=>this.product(r)),total,page,limit};
    }catch(error){throw publicDatabaseError(error);}
  }

  async listCampaigns(url,userId=null){
    const {page,limit,q}=pageArgs(url);
    const clauses=[];
    if(userId)clauses.push({userId});
    if(q)clauses.push({name:contains(q)});
    const where=clauses.length?{AND:clauses}:{};
    try{
      const [total,rows]=await Promise.all([
        this.db.campaign.count({where}),
        this.db.campaign.findMany({where,include:{_count:{select:{jobs:true}}},orderBy:[{updatedAt:'desc'},{id:'asc'}],take:limit,skip:(page-1)*limit}),
      ]);
      return {items:rows.map(c=>({id:c.id,name:c.name,jobs:c._count.jobs,created_at:c.createdAt.toISOString(),updated_at:c.updatedAt.toISOString()})),total,page,limit};
    }catch(error){throw publicDatabaseError(error);}
  }

  async createCampaign(name,userId=null){
    name=requireText(name,'campaign name');
    const id=randomUUID(),time=now();
    try{
      return await this.db.campaign.create({data:{id,userId,name,createdAt:time,updatedAt:time},select:{id:true,name:true}});
    }catch(error){throw publicDatabaseError(error);}
  }

  job(row,runs){
    if(!row)return null;
    const run=(row.runId&&runs[row.runId])||Object.values(runs).find(item=>item.queueJobId===row.id),payload=parseJson(row.payload)||{};
    return {
      id:row.id,
      campaignId:row.campaignId,
      productId:row.productId,
      runnerId:row.runnerId||null,
      recipeId:row.recipeId,
      recipeName:row.recipeName,
      recipeRevision:row.recipeRevision,
      workflowId:payload.workflowId||null,
      status:row.status,
      runId:row.runId||run?.id||null,
      runStatus:run?.status||null,
      pauseReason:run?.pauseReason||null,
      currentStep:row.currentStep,
      attemptCount:row.attemptCount,
      heartbeatAt:row.heartbeatAt?.toISOString?.()||null,
      startedAt:row.startedAt?.toISOString?.()||null,
      finishedAt:row.finishedAt?.toISOString?.()||null,
      error:row.error,
      createdAt:row.createdAt.toISOString(),
      updatedAt:row.updatedAt.toISOString(),
    };
  }

  async reconcile(runs,{userId,runnerId}={}){
    const scope={...(userId?{userId}:{}),...(runnerId?{AND:[{OR:[{runnerId},{runnerId:null}]}]}:{})};
    // Include attention rows so a user-confirmed cancellation can release an
    // item that was already reconciled to review before the cancel arrived.
    const rows=await this.db.workspaceJob.findMany({where:{status:{in:['queued','dispatching','active','attention']},...scope}});
    for(const row of rows){
      const run=(row.runId&&runs[row.runId])||Object.values(runs).find(r=>r.queueJobId===row.id);
      if(row.status==='attention'){
        await this.db.workspaceJob.updateMany({where:{id:row.id,status:'attention'},data:{executionOwner:null,heartbeatAt:null}});
        if(!run||!['completed','verified','pending_verification','cancelled','skipped'].includes(run.status)){
          await this.db.workflowExecution.updateMany({where:{jobId:row.id,status:{in:['active','queued']}},data:{status:'failed',errors:['This submission needs review before it can continue.'],updatedAt:now()}});
          continue;
        }
      }
      if(run&&['completed','verified','pending_verification','cancelled','skipped'].includes(run.status)){
        const status=run.status==='cancelled'?'cancelled':run.status==='skipped'?'skipped':'finished';
        await this.db.workspaceJob.update({where:{id:row.id},data:{status,runId:run.id,currentStep:run.cursor||0,executionOwner:null,finishedAt:now(),heartbeatAt:null,error:null,updatedAt:now()}});
        await this.db.workflowExecution.updateMany({where:{jobId:row.id},data:{status:run.status==='cancelled'?'cancelled':run.status,updatedAt:now()}});
      }else if(run&&['failed','paused'].includes(run.status)){
        const event=run.events?.at(-1),uncertain=event?.details?.uncertain===true;
        await this.db.workspaceJob.update({
          where:{id:row.id},
          data:{
            status:'attention',
            runId:run.id,
            currentStep:run.cursor||0,
            error:uncertain?'The previous action may have completed. Review the website and run history before retrying.':event?.message||run.lastError||'Review this interrupted execution before retrying.',
            executionOwner:null,
            heartbeatAt:null,
            finishedAt:now(),
            updatedAt:now(),
          },
        });
        await this.db.workflowExecution.updateMany({where:{jobId:row.id},data:{status:'failed',errors:[event?.message||run.lastError||'Review this interrupted execution before retrying.'],updatedAt:now()}});
      }else if(run){
        await this.db.workspaceJob.update({where:{id:row.id},data:{status:'active',runId:run.id,currentStep:run.cursor||0,updatedAt:now()}});
      }
    }
  }

  async recover(runs,{userId,runnerId}={}){
    await this.reconcile(runs,{userId,runnerId});
    const time=now(),staleBefore=new Date(Date.now()-90_000),scope={...(userId?{userId}:{}),...(runnerId?{AND:[{OR:[{runnerId},{runnerId:null}]}]}:{})};
    const dispatching=await this.db.workspaceJob.findMany({where:{status:'dispatching',updatedAt:{lt:staleBefore},...scope},select:{id:true}});
    await this.db.workspaceJob.updateMany({where:{status:'dispatching',updatedAt:{lt:staleBefore},...scope},data:{status:'attention',error:'The browser stopped before this submission started. Review it before retrying.',executionOwner:null,heartbeatAt:null,finishedAt:time,updatedAt:time}});
    for(const row of dispatching)await this.db.workflowExecution.updateMany({where:{jobId:row.id,status:{in:['active','queued']}},data:{status:'failed',errors:['Chrome stopped before this submission started.'],updatedAt:time}});
    const stale=await this.db.workspaceJob.findMany({where:{status:'active',...scope,OR:[{heartbeatAt:{lt:staleBefore}},{heartbeatAt:null}]}});
    for(const row of stale){
      const run=(row.runId&&runs[row.runId])||Object.values(runs).find(r=>r.queueJobId===row.id);
      await this.db.workspaceJob.updateMany({where:{id:row.id,status:'active'},data:{status:'attention',currentStep:run?.cursor||row.currentStep,error:run?'Chrome disconnected during this submission. Inspect the website and current step before resuming.':'Chrome disconnected before this submission could be recovered. Review its run history before resuming.',executionOwner:null,heartbeatAt:null,finishedAt:time,updatedAt:time}});
      await this.db.workflowExecution.updateMany({where:{jobId:row.id,status:{in:['active','queued']}},data:{status:'failed',errors:['The browser connection stopped before this submission could continue.'],updatedAt:time}});
    }
    if(userId&&(dispatching.length||stale.length))await this.resumeQueueIfAutomatic(userId,runnerId);
  }

  async resumeQueueIfAutomatic(userId,runnerId){
    if(!userId)return;
    const queue=await this.queueState(userId,runnerId);
    if(!queue.manualPaused&&(queue.counts.queued||0)>0&&queue.status!=='running')await this.setQueueState(userId,'running',{runnerId,manual:false});
  }

  async heartbeat(runId,userId,currentStep,{resume=false,runnerId}={}){
    if(!runId)return null;
    const row=await this.db.workspaceJob.findFirst({where:{runId,...(userId?{userId}:{}),...(runnerId?{runnerId}:{})}});
    if(!row)return null;
    const time=now();
    const changed=await this.db.workspaceJob.updateMany({where:{id:row.id,status:{in:['active','dispatching','attention']}},data:{heartbeatAt:time,currentStep:Number.isInteger(currentStep)?currentStep:row.currentStep,executionOwner:runnerId||row.executionOwner,...(resume&&row.status==='attention'?{status:'active',error:null}:{}),updatedAt:time}});
    if(!changed.count)return null;
    return {id:row.id,heartbeatAt:time.toISOString()};
  }

  async enqueue({recipe,productId,campaignId,values,signin,userId,runnerId,platformAccountId,platformAuth}){
    if(productId)await this.getProduct(productId,userId);
    if(campaignId&&!await this.db.campaign.findFirst({where:{id:campaignId,...(userId?{userId}:{})},select:{id:true}}))fail(404,'Campaign not found.');
    if(signin?.method==='email-password'&&!signin.alreadyLoggedIn&&!platformAccountId)fail(422,'Choose a configured platform account before queueing email/password sign-in.');
    const id=randomUUID(),time=now();
    try{
      await this.db.workspaceJob.create({data:{id,userId:userId||null,runnerId:runnerId||null,platformAccountId:platformAccountId||null,campaignId:campaignId||null,productId:productId||null,recipeId:recipe.id,recipeRevision:recipe.revision,recipeName:recipe.name,payload:{values,signin,platformAuth:platformAuth||null},status:'queued',createdAt:time,updatedAt:time}});
    }catch(error){
      if(error?.code==='P2002')fail(409,'This campaign already includes the product and recipe.');
      throw publicDatabaseError(error);
    }
    return {id,status:'queued'};
  }

  async listJobs(url,runs,userId,runnerId){
    await this.reconcile(runs,{userId,runnerId});
    const {page,limit,q}=pageArgs(url),campaignId=url.searchParams.get('campaignId')||'',status=url.searchParams.get('status')||'',clauses=[];
    if(q)clauses.push({OR:[{recipeName:contains(q)},{id:contains(q)}]});
    if(userId)clauses.push({userId});
    if(runnerId)clauses.push({OR:[{runnerId},{runnerId:null,status:'queued'}]});
    if(campaignId)clauses.push({campaignId});
    if(status)clauses.push({status});
    const where=clauses.length?{AND:clauses}:{};
    try{
      const [total,rows]=await Promise.all([
        this.db.workspaceJob.count({where}),
        this.db.workspaceJob.findMany({where,orderBy:[{createdAt:'desc'},{id:'asc'}],take:limit,skip:(page-1)*limit}),
      ]);
      return {items:rows.map(r=>this.job(r,runs)),total,page,limit};
    }catch(error){throw publicDatabaseError(error);}
  }

  async runnerQueueDiagnostics(userId,runnerId,recipes={}){
    const [queue,rows,busy]=await Promise.all([
      this.queueState(userId,runnerId),
      this.db.workspaceJob.findMany({
        where:{status:'queued',...(userId?{userId}:{})},
        orderBy:[{createdAt:'asc'},{id:'asc'}],
        select:{id:true,userId:true,runnerId:true,recipeId:true,recipeRevision:true,workflowExecution:{select:{status:true}}},
      }),
      runnerId?this.db.workspaceJob.findFirst({where:{status:{in:['active','dispatching']},...(userId?{userId}:{}),runnerId},select:{id:true}}):null,
    ]);
    const excludedJobs=[];let eligibleJobCount=0;
    for(const row of rows){
      const recipe=recipes[row.recipeId],entryStatus=row.workflowExecution?.status||null;
      let reason=null;
      if(!runnerId)reason='runner_identity_missing';
      else if(row.userId!==userId)reason='user_scope_mismatch';
      else if(row.runnerId&&row.runnerId!==runnerId)reason='runner_id_mismatch';
      else if(row.workflowExecution&&entryStatus!=='queued')reason=`workflow_status_${entryStatus||'unknown'}`;
      else if(!recipe)reason='recipe_missing';
      else if(recipe.archived)reason='recipe_archived';
      else if(recipe.revision!==row.recipeRevision)reason='recipe_revision_changed';
      else if(queue.manualPaused)reason='queue_manually_paused';
      else if(queue.status!=='running')reason=`queue_${queue.status||'paused'}`;
      else if(busy)reason=`runner_busy:${busy.id}`;
      if(reason)excludedJobs.push({jobId:row.id,reason,jobRunnerId:row.runnerId,workflowStatus:entryStatus});
      else eligibleJobCount++;
    }
    return {pendingJobCount:rows.length,eligibleJobCount,activeJobId:busy?.id||null,queueStatus:queue.status,manualPaused:queue.manualPaused,excludedJobs};
  }

  async queueState(userId,runnerId){
    const jobScope={...(userId?{userId}:{}),...(runnerId?{OR:[{runnerId},{runnerId:null,status:'queued'}]}:{})};
    const [specificControl,defaultControl,groups]=await Promise.all([
      userId&&runnerId?this.db.queueControl.findUnique({where:{userId_runnerId:{userId,runnerId}},select:{status:true,manualPaused:true}}):null,
      userId?this.db.queueControl.findUnique({where:{userId_runnerId:{userId,runnerId:'__default__'}},select:{status:true,manualPaused:true}}):null,
      this.db.workspaceJob.groupBy({by:['status'],where:jobScope,_count:{_all:true}}),
    ]);
    const control=specificControl||defaultControl;
    const counts=Object.fromEntries(groups.map(group=>[group.status,group._count._all]));
    const controlStatus=control?.status||'paused';
    const active=(counts.active||0)+(counts.dispatching||0);
    const queued=counts.queued||0;
    const attention=(counts.attention||0)+(counts.failed||0)+(counts.interrupted||0);
    const effectiveStatus=active>0?'running':controlStatus==='paused'?(queued>0||attention>0?'paused':'idle'):queued>0?'running':attention>0?'needs_attention':'idle';
    return {status:controlStatus,controlStatus,effectiveStatus,manualPaused:Boolean(control?.manualPaused),counts};
  }

  async setQueueState(userId,status,{manual,runnerId}={}){
    if(!['running','paused'].includes(status))fail(422,'Queue state must be running or paused.');
    const time=now();
    const update={status,updatedAt:time,...(manual===undefined?{}:{manualPaused:status==='paused'})};
    const keyRunnerId=runnerId||'__default__';
    await this.db.queueControl.upsert({where:{userId_runnerId:{userId,runnerId:keyRunnerId}},create:{userId,runnerId:keyRunnerId,...update,manualPaused:manual??false},update});
    return this.queueState(userId,runnerId);
  }

  async claim(id,runs,recipes,{userId,runnerId,workflowId}={}){
    runnerId=runnerId||'local-runner';
    await this.recover(runs,{userId,runnerId});
    try{return await this.db.$transaction(async tx=>{
      if(userId)await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${`launchhub-runner:${userId}:${runnerId}`},0))`;
      const busyWhere={status:{in:['active','dispatching']},...(userId?{userId}:{}),runnerId};
      const busy=await tx.workspaceJob.findFirst({where:busyWhere,select:{id:true}});
      if(busy)throw Object.assign(new Error('This browser already has a submission in progress.'),{status:409,details:{jobId:id||null,reason:'runner_busy',activeJobId:busy.id}});
      const eligible={OR:[{workflowExecution:{is:{status:'queued'}}},{workflowExecution:{is:null}}]};
      const queueWhere={status:'queued',AND:[eligible,...(userId?[{userId}]:[]),runnerJobScope(runnerId)]};
      const row=id?await tx.workspaceJob.findUnique({where:{id}}):await tx.workspaceJob.findFirst({where:queueWhere,orderBy:[{createdAt:'asc'},{id:'asc'}]});
      if(!row)throw Object.assign(new Error('No queued submission is available for this LaunchHub account and browser.'),{status:409,details:{jobId:id||null,reason:id?'job_not_found_or_out_of_scope':'no_eligible_job'}});
      if(row.status!=='queued')throw Object.assign(new Error('No queued submission is available for this LaunchHub account and browser.'),{status:409,details:{jobId:row.id,reason:`job_status_${row.status}`}});
      if(userId&&row.userId!==userId)throw Object.assign(new Error('No queued submission is available for this LaunchHub account and browser.'),{status:409,details:{jobId:row.id,reason:'user_scope_mismatch'}});
      if(runnerId&&row.runnerId&&row.runnerId!==runnerId)throw Object.assign(new Error('No queued submission is available for this LaunchHub account and browser.'),{status:409,details:{jobId:row.id,reason:'runner_id_mismatch',jobRunnerId:row.runnerId}});
      const workflowEntry=await tx.workflowExecution.findUnique({where:{jobId:row.id},select:{batchId:true,status:true}});
      if(workflowEntry&&workflowEntry.status!=='queued')throw Object.assign(new Error('This queue entry is paused or no longer eligible.'),{status:409,details:{jobId:row.id,reason:`workflow_status_${workflowEntry.status}`}});
      if(workflowId&&workflowEntry?.batchId!==workflowId)throw Object.assign(new Error('Platform workflow entry not found.'),{status:404,details:{jobId:row.id,reason:'workflow_id_mismatch'}});
      const recipe=recipes[row.recipeId];
      if(!recipe||recipe.archived||recipe.revision!==row.recipeRevision){const reason=!recipe?'recipe_missing':recipe.archived?'recipe_archived':'recipe_revision_changed';throw Object.assign(new Error('The recipe changed. Cancel this job and prepare a new one.'),{status:409,details:{jobId:row.id,reason}});}
      const time=now(),claimed=await tx.workspaceJob.updateMany({where:{id:row.id,status:'queued',...(userId?{userId}:{}),AND:[{OR:[{runnerId:null},{runnerId}]}]},data:{status:'dispatching',runnerId,attemptCount:{increment:1},currentStep:0,executionOwner:runnerId,heartbeatAt:time,startedAt:row.startedAt||time,finishedAt:null,error:null,updatedAt:time}});
      if(claimed.count!==1)throw Object.assign(new Error('Another runner claimed this submission first.'),{status:409,details:{jobId:row.id,reason:'concurrent_claim_lost'}});
      return {...row,...parseJson(row.payload),runnerId,attemptCount:row.attemptCount+1,executionOwner:runnerId,heartbeatAt:time,workflowBatchId:workflowEntry?.batchId||null};
    });}catch(error){if(error?.code==='P2002'||error?.code==='P2034')fail(409,'This browser already has a submission in progress.');throw publicDatabaseError(error);}
  }

  async link(id,run){
    const time=now();
    await this.db.workspaceJob.update({where:{id},data:{status:'active',runId:run.id,currentStep:run.cursor||0,heartbeatAt:time,updatedAt:time}});
    await this.db.workflowExecution.updateMany({where:{jobId:id},data:{status:'active',updatedAt:time}});
  }

  async attention(id,message){
    const time=now(),error=String(message).slice(0,300);
    await this.db.workspaceJob.update({where:{id},data:{status:'attention',error,executionOwner:null,heartbeatAt:null,finishedAt:time,updatedAt:time}});
    await this.db.workflowExecution.updateMany({where:{jobId:id},data:{status:'failed',errors:[error],updatedAt:time}});
  }

  async retry(id,runs,userId){
    const row=await this.db.workspaceJob.findFirst({where:{id,...(userId?{userId}:{})}});
    if(!row)fail(404,'Queued submission not found.');
    if(row.status!=='attention')fail(409,'Only a job waiting for attention can be retried.');
    if(row.runId||Object.values(runs).some(run=>run.queueJobId===id))fail(409,'This job has a run history. Review the previous website outcome before creating another submission.');
    const time=now();
    await this.db.workspaceJob.update({where:{id},data:{status:'queued',runnerId:null,error:null,executionOwner:null,heartbeatAt:null,startedAt:null,finishedAt:null,updatedAt:time}});
    await this.db.workflowExecution.updateMany({where:{jobId:id},data:{status:'queued',errors:[],updatedAt:time}});
    return {id,status:'queued'};
  }

  async skip(id,userId){
    const row=await this.db.workspaceJob.findFirst({where:{id,...(userId?{userId}:{})},select:{id:true}});
    if(!row)fail(404,'Queued submission not found.');
    fail(409,'Queued submissions cannot be skipped. Skip Platform is available only when a submission needs your attention.');
  }

  async skipPlatform(id,userId,runs={},runnerId){
    const scope=runnerJobScope(runnerId);
    const row=await this.db.workspaceJob.findFirst({where:{id,...(userId?{userId}:{}),...scope}});
    if(!row)fail(404,'Queued submission not found.');
    if(row.status==='skipped')return {id,status:'skipped',runId:row.runId||null};
    if(['finished','completed','verified','pending_verification','cancelled','skipped'].includes(row.status))fail(409,'This submission has already ended.');
    const run=(row.runId&&runs[row.runId])||Object.values(runs).find(item=>item.queueJobId===row.id);
    const time=now();
    try{await this.db.$transaction(async tx=>{
      const changed=await tx.workspaceJob.updateMany({where:{id,status:{notIn:['finished','completed','verified','pending_verification','cancelled','skipped']},...(userId?{userId}:{}),...scope},data:{status:'skipped',finishedAt:time,error:null,executionOwner:null,heartbeatAt:null,updatedAt:time}});
      if(changed.count!==1)fail(409,'The submission changed. Refresh the queue before trying again.');
      await tx.workflowExecution.updateMany({where:{jobId:id},data:{status:'skipped',errors:[],updatedAt:time}});
    });}catch(error){throw publicDatabaseError(error);}
    await this.resumeQueueIfAutomatic(row.userId,row.runnerId);
    return {id,status:'skipped',runId:run?.id||row.runId||null};
  }

  async cancel(id,userId,runs={},runnerId){
    const scope=runnerJobScope(runnerId);
    const row=await this.db.workspaceJob.findFirst({where:{id,...(userId?{userId}:{}),...scope}});
    if(!row)fail(404,'Queued submission not found.');
    if(row.status==='cancelled')return {id,status:'cancelled',runId:row.runId||null};
    if(['finished','completed','verified','pending_verification','cancelled','skipped'].includes(row.status))fail(409,'This submission has already ended.');
    const run=(row.runId&&runs[row.runId])||Object.values(runs).find(item=>item.queueJobId===row.id);
    const time=now();
    try{await this.db.$transaction(async tx=>{
      const changed=await tx.workspaceJob.updateMany({where:{id,status:{notIn:['finished','completed','verified','pending_verification','cancelled','skipped']},...(userId?{userId}:{}),...scope},data:{status:'cancelled',finishedAt:time,error:null,executionOwner:null,heartbeatAt:null,updatedAt:time}});
      if(changed.count!==1)fail(409,'The submission changed. Refresh the queue before trying again.');
      await tx.workflowExecution.updateMany({where:{jobId:id},data:{status:'cancelled',errors:[],updatedAt:time}});
    });}catch(error){throw publicDatabaseError(error);}
    await this.resumeQueueIfAutomatic(row.userId,row.runnerId);
    return {id,status:'cancelled',runId:run?.id||row.runId||null};
  }

  workflowStatus(entries){
    const status=new Set(entries.map(e=>e.status));
    if(status.has('active')||status.has('paused'))return 'running';
    if(status.has('queued'))return 'queued';
    if(status.has('failed'))return 'partial';
    if(status.size===1&&status.has('skipped'))return 'failed';
    if(status.has('skipped'))return 'partial';
    return 'completed';
  }

  async getWorkflow(id,runs={},userId){
    const batch=await this.db.workflowBatch.findFirst({where:{id,...(userId?{userId}:{})},include:{entries:{include:{job:true},orderBy:[{createdAt:'asc'},{platformId:'asc'}]}}});
    if(!batch)fail(404,'Platform workflow not found.');
    const entries=batch.entries.map(e=>{
      const job=e.job,run=job?.runId?runs[job.runId]:null;
      let status=e.status;
      if(run)status=run.status==='running'?'active':run.status==='paused'?'paused':['completed','verified','pending_verification','failed','cancelled'].includes(run.status)?run.status:status;
      return {id:e.id,platformId:e.platformId,jobId:e.jobId,status,errors:parseJson(e.errors)||[],runId:job?.runId||null,runStatus:run?.status||null};
    });
    const status=this.workflowStatus(entries),updatedAt=now();
    if(status!==batch.status)await this.db.workflowBatch.update({where:{id},data:{status,updatedAt}});
    return {id:batch.id,productId:batch.productId,status,createdAt:batch.createdAt.toISOString(),updatedAt:updatedAt.toISOString(),entries};
  }

  async createWorkflow({id,productId,entries,userId,runnerId}){
    const time=now();
    try{await this.db.$transaction(async tx=>{
      if(!await tx.product.findFirst({where:{id:productId,...(userId?{userId}:{})},select:{id:true}}))fail(404,'Product not found.');
      await tx.workflowBatch.create({data:{id,userId:userId||null,productId,status:'queued',createdAt:time,updatedAt:time}});
      for(const entry of entries){
        let jobId=null;
        if(entry.job){
          jobId=entry.job.id;const j=entry.job;
          await tx.workspaceJob.create({data:{id:jobId,userId:userId||null,runnerId:j.runnerId||runnerId||null,platformAccountId:j.platformAccountId||null,campaignId:j.campaignId||null,productId,recipeId:j.recipe.id,recipeRevision:j.recipe.revision,recipeName:j.recipe.name,payload:{values:j.values,signin:j.signin,platformAuth:j.platformAuth||null,workflowId:id},status:'queued',createdAt:time,updatedAt:time}});
        }
        await tx.workflowExecution.create({data:{id:entry.id,batchId:id,jobId,platformId:entry.platformId,status:entry.status,errors:entry.errors||[],createdAt:time,updatedAt:time}});
      }
    });return await this.getWorkflow(id,{},userId);}catch(error){throw publicDatabaseError(error);}
  }

  async listWorkflows(url,runs={},userId){
    const {page,limit}=pageArgs(url),where=userId?{userId}:{};
    const [total,rows]=await Promise.all([this.db.workflowBatch.count({where}),this.db.workflowBatch.findMany({where,orderBy:[{createdAt:'desc'},{id:'asc'}],take:limit,skip:(page-1)*limit,select:{id:true}})]);
    return {items:await Promise.all(rows.map(r=>this.getWorkflow(r.id,runs,userId))),total,page,limit};
  }

  async nextWorkflowJob(batchId,userId){
    const batch=await this.db.workflowBatch.findFirst({where:{id:batchId,userId},select:{id:true}});
    if(!batch)fail(404,'Platform workflow not found.');
    const entries=await this.db.workflowExecution.findMany({where:{batchId,status:'queued',jobId:{not:null}},orderBy:[{createdAt:'asc'},{platformId:'asc'}],select:{jobId:true}});
    for(const entry of entries){
      const job=await this.db.workspaceJob.findFirst({where:{id:entry.jobId,status:'queued',userId},select:{id:true}});
      if(job)return job.id;
    }
    return null;
  }

  async cancelWorkflow(batchId,userId){
    const batch=await this.db.workflowBatch.findFirst({where:{id:batchId,userId},select:{id:true}});
    if(!batch)fail(404,'Platform workflow not found.');
    const terminal=['completed','finished','verified','pending_verification','cancelled','skipped'];
    const rows=await this.db.workflowExecution.findMany({where:{batchId,status:{notIn:terminal}},select:{id:true,jobId:true}});
    const time=now();
    await this.db.$transaction(async tx=>{
      for(const row of rows){
        if(row.jobId)await tx.workspaceJob.updateMany({where:{id:row.jobId,userId,status:{notIn:terminal}},data:{status:'cancelled',executionOwner:null,heartbeatAt:null,finishedAt:time,error:null,updatedAt:time}});
        await tx.workflowExecution.updateMany({where:{id:row.id,status:{notIn:terminal}},data:{status:'cancelled',errors:[],updatedAt:time}});
      }
    });
    return this.getWorkflow(batchId,{},userId);
  }

  async replaceWorkflowEntry(batchId,platformId,entry,userId){
    const existing=await this.db.workflowExecution.findFirst({where:{batchId,platformId,...(userId?{batch:{userId}}:{})}});
    if(!existing)fail(404,'Platform workflow entry not found.');
    try{await this.db.$transaction(async tx=>{
      let jobId=entry.jobId||null;
      if(entry.job){
        const j=entry.job;jobId=j.id;
        await tx.workspaceJob.create({data:{id:j.id,userId:userId||null,runnerId:j.runnerId||null,platformAccountId:j.platformAccountId||null,campaignId:j.campaignId||null,productId:j.productId||null,recipeId:j.recipe.id,recipeRevision:j.recipe.revision,recipeName:j.recipe.name,payload:{values:j.values,signin:j.signin,platformAuth:j.platformAuth||null,workflowId:batchId},status:'queued',createdAt:now(),updatedAt:now()}});
      }
      await tx.workflowExecution.update({where:{id:existing.id},data:{jobId,status:entry.status,errors:entry.errors||[],updatedAt:now()}});
    });return this.getWorkflow(batchId,{},userId);}catch(error){throw publicDatabaseError(error);}
  }

  async close(){await this.db.$disconnect();}
}

export {mapProduct};
