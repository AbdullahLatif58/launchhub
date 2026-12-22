import {createHash,randomUUID} from 'node:crypto';
import {createAdapterRegistry} from '../adapters/registry.mjs';
import {createPlatformAuthAdapter,platformAuthConfiguration} from '../auth/platform-adapters.mjs';
import {fail} from '../../workspace/common.mjs';

export class PlatformWorkflowService{
  constructor({database,recipes,validateValues,resolveAccount=null,userId=null,runnerId=null}){this.database=database;this.adapters=createAdapterRegistry(recipes,{validateValues});this.resolveAccount=resolveAccount;this.userId=userId;this.runnerId=runnerId;}
  selectedPlatforms(platformIds,allPlatforms){
    const selected=allPlatforms?[...this.adapters.keys()]:platformIds;
    if(!Array.isArray(selected)||!selected.length||selected.length>500||selected.some(id=>typeof id!=='string')||new Set(selected).size!==selected.length)fail(422,'Choose one or more available platforms.');
    return selected;
  }
  async validate({productId,platformIds,allPlatforms=false,googleAccountId,accountIds={},platformOverrides={},userId=this.userId}){
    const selected=this.selectedPlatforms(platformIds,allPlatforms),product=await this.database.getProduct(productId,userId),platforms=[];
    for(const platformId of selected){
      const adapter=this.adapters.get(platformId);
      if(!adapter){platforms.push({platformId,platformName:platformId,valid:false,errors:['This platform recording is unavailable.'],missing:[]});continue;}
      const {recipe}=adapter,validation=adapter.validateProduct(product,{overrides:platformOverrides?.[platformId]||{}}),errors=[...validation.errors],missing=[...(validation.missing||[])];
      let account=null,platformAccountId=null,platformAuth=null,signin;
      if(recipe.signinRequired===false){signin={mode:'session',alreadyLoggedIn:true,method:'existing',email:''};}
      else{
        const supported=platformAuthConfiguration(recipe).supportedMethods;
        if(!supported.includes('google'))errors.push(supported.length?`${recipe.name} requires ${supported.join(' or ')} authentication; its saved recording does not support Google.`:`${recipe.name} requires authentication, but its saved recording has no supported sign-in method.`);
        else if(!this.resolveAccount)errors.push('Save a Google account email before queueing submissions.');
        else{
          try{
            const id=googleAccountId||accountIds?.google||accountIds?.[platformId];
            account=id?await this.resolveAccount({userId,id,platformId:'google'}):null;
            if(!account||account.authMode!=='google')throw new Error('Select a saved Google account email.');
            const plan=await createPlatformAuthAdapter(recipe).login(account);
            signin=plan.signin;platformAuth=plan.configuration;platformAccountId=account.id;
          }catch(error){errors.push(error.message||'The selected Google account email is unavailable.');}
        }
        if(!account&&supported.includes('google'))missing.push({fieldKey:'googleAccount',label:'Google account email',reason:'Select a saved Google account email.'});
      }
      platforms.push({platformId,platformName:recipe.name,valid:errors.length===0&&validation.valid,errors,missing:[...new Map(missing.map(item=>[item.fieldKey,item])).values()],overridesRequired:validation.overridesRequired||[],unresolvedMappings:validation.unresolvedMappings||[],
        optionalOverrides:validation.optionalOverrides||[],
        recording:{id:recipe.id,revision:recipe.revision},authRequired:recipe.signinRequired!==false,googleSupported:platformAuthConfiguration(recipe).supportedMethods.includes('google'),
        ...(account?{account:{id:account.id,email:account.email}}:{})});
    }
    const byField=new Map();
    for(const platform of platforms)for(const item of platform.missing){
      const previous=byField.get(item.fieldKey);
      if(previous)previous.platformNames=[...new Set([...previous.platformNames,platform.platformName])];
      else byField.set(item.fieldKey,{...item,platformNames:[platform.platformName]});
    }
    return {productId,platformIds:selected,valid:platforms.every(platform=>platform.valid),platforms,missing:[...byField.values()]};
  }
  async execute({productId,platformIds,allPlatforms=false,googleAccountId,accountIds={},platformOverrides={},userId=this.userId,requestId}={}){
    let workflowId=randomUUID();
    if(requestId!==undefined){
      if(typeof requestId!=='string'||!/^[-_a-zA-Z0-9]{16,120}$/.test(requestId))fail(400,'Submission request could not be identified. Refresh the form and try again.');
      workflowId=`workflow_${createHash('sha256').update(`${userId||'local'}\0${requestId}`).digest('hex').slice(0,40)}`;
      if(typeof this.database.getWorkflow==='function'){
        try{return {...await this.database.getWorkflow(workflowId,{},userId),idempotentReplay:true};}
        catch(error){if(error?.status!==404)throw error;}
      }
    }
    const validation=await this.validate({productId,platformIds,allPlatforms,googleAccountId,accountIds,platformOverrides,userId});
    if(!validation.platforms.some(platform=>platform.valid))throw Object.assign(new Error('No selected platform is ready to queue. Resolve at least one platform’s validation issues first.'),{status:422,details:{validation}});
    const product=await this.database.getProduct(productId,userId),entries=[];
    for(const item of validation.platforms){
      if(!item.valid){entries.push({id:randomUUID(),platformId:item.platformId,status:'failed',errors:item.errors});continue;}
      const recipe=this.adapters.get(item.platformId).recipe,accountId=item.account?.id||null;
      const signin=recipe.signinRequired===false?{mode:'session',alreadyLoggedIn:true,method:'existing',email:''}:{mode:'login',alreadyLoggedIn:false,method:'google',email:item.account.email};
      const values=this.adapters.get(item.platformId).validateProduct(product,{overrides:platformOverrides?.[item.platformId]||{}}).values;
      entries.push({id:randomUUID(),platformId:item.platformId,status:'queued',errors:[],job:{id:randomUUID(),recipe,productId,values,signin,platformAccountId:accountId,platformAuth:recipe.signinRequired===false?null:platformAuthConfiguration(recipe),userId}});
    }
    let batch;
    try{batch=await this.database.createWorkflow({id:workflowId,productId,userId,runnerId:this.runnerId,entries});}
    catch(error){
      if(!requestId||typeof this.database.getWorkflow!=='function')throw error;
      try{return {...await this.database.getWorkflow(workflowId,{},userId),idempotentReplay:true};}
      catch{throw error;}
    }
    return {...batch,validation};
  }
}

const endedRunStatuses = new Set(['completed','verified','pending_verification','cancelled','skipped']);

function canSkipRun(run){
  const step=run.steps?.[run.cursor];
  return !!step&&!run.requiresRestart&&['paused','failed'].includes(run.status)&&
    !['auth','verification','credentials','dialog'].includes(run.pauseReason)&&
    !['auth','goto','switchTab'].includes(step.op)&&!step.authEntry&&
    !['first-save','seo-open','final-save','shipgrowth-analyze','shipgrowth-slot','shipgrowth-publish','noonlaunch-next'].includes(step.siteAction)&&
    !['PAYMENT_REQUIRED','SUBMISSION_UNCERTAIN','HUMAN_REQUIRED','WEBSITE_REVIEW'].includes(run.events?.at(-1)?.details?.code);
}

function appendControlEvent(run,message,details){
  run.events ||= [];
  run.events.push({eventId:randomUUID(),kind:'info',index:run.cursor,message,details,at:new Date().toISOString()});
  run.updatedAt=new Date().toISOString();
}

/** Apply the controls shown by the existing campaign workflow UI. */
export async function controlWorkflow({database,store,batchId,action,userId,retryEntryFn,platformId}){
  const workflow=await database.getWorkflow(batchId,store.data.runs,userId);
  if(action==='skip_platform'){
    if(typeof platformId!=='string'||!platformId)fail(422,'Choose the platform that needs to be skipped.');
    const entry=workflow.entries.find(item=>item.platformId===platformId);
    if(!entry)fail(404,'Platform workflow entry not found.');
    const run=entry.runId&&store.data.runs[entry.runId];
    if(['completed','finished','verified','pending_verification','cancelled','skipped'].includes(entry.status)||run&&['completed','finished','verified','pending_verification','cancelled','skipped'].includes(run.status))fail(409,'This platform submission has already ended.');
    if(entry.jobId){
      if(typeof database.skipPlatform!=='function')fail(409,'This platform submission cannot be skipped from the current queue.');
      await database.skipPlatform(entry.jobId,userId,store.data.runs);
    }else await database.replaceWorkflowEntry(batchId,platformId,{jobId:null,status:'skipped',errors:entry.errors||[]},userId);
    if(run)await store.mutate(data=>{
      const current=data.runs[run.id];
      if(!current)return;
      current.status='skipped';current.control='cancel';current.activeStep=null;current.pendingIndex=null;current.pauseReason=null;current.lastError=null;
      appendControlEvent(current,'User explicitly skipped this platform. Its submission was not verified.');
    });
    return database.getWorkflow(batchId,store.data.runs,userId);
  }
  if(action==='cancel'){
    await database.cancelWorkflow(batchId,userId);
    await store.mutate(data=>{
      for(const entry of workflow.entries){
        const run=entry.runId&&data.runs[entry.runId];
        if(!run||endedRunStatuses.has(run.status))continue;
        run.status='cancelled';run.control='cancel';run.activeStep=null;run.pendingIndex=null;
        appendControlEvent(run,'Cancelled with its platform workflow.');
      }
    });
    return database.getWorkflow(batchId,store.data.runs,userId);
  }
  if(action==='retry_failed'){
    if(typeof retryEntryFn!=='function')fail(409,'Failed platforms cannot be retried from this connection.');
    const failed=workflow.entries.filter(entry=>entry.status==='failed');
    if(!failed.length)fail(409,'This platform workflow has no failed platforms to retry.');
    for(const entry of failed)await retryEntryFn(batchId,entry.platformId);
    return database.getWorkflow(batchId,store.data.runs,userId);
  }
  if(!['pause','resume','complete'].includes(action))fail(400,'Unsupported campaign control action.');

  const runUpdates=[];
  const entryUpdates=[];
  await store.mutate(data=>{
    for(const entry of workflow.entries){
      const run=entry.runId&&data.runs[entry.runId];
      if(!run){
        if(action==='pause'&&entry.status==='queued')entryUpdates.push({entry,status:'paused'});
        else if(action==='resume'&&entry.status==='paused')entryUpdates.push({entry,status:'queued'});
        continue;
      }
      if(action==='pause'&&['ready','running'].includes(run.status)&&!endedRunStatuses.has(run.status)){
        run.control='pause';
        if(run.status==='ready')run.status='paused';
        appendControlEvent(run,'Pause requested from the platform workflow.');
        runUpdates.push({entry,status:run.status==='paused'?'paused':'active'});
      }else if(action==='resume'&&run.status==='paused'&&!run.requiresRestart){
        run.status='ready';run.control=null;run.pauseReason=null;run.lastError=null;
        appendControlEvent(run,'Resumed from the platform workflow.');
        runUpdates.push({entry,status:'queued'});
      }else if(action==='complete'&&['ready','running','paused','failed'].includes(run.status)&&!endedRunStatuses.has(run.status)){
        run.status='pending_verification';run.control='cancel';run.activeStep=null;run.pendingIndex=null;run.pauseReason=null;
        run.confirmationText='Marked complete manually. LaunchHub did not verify the listing.';
        appendControlEvent(run,'User marked this platform submission complete manually.');
        runUpdates.push({entry,status:'pending_verification'});
      }
    }
  });

  if(!runUpdates.length&&!entryUpdates.length)fail(409,'No platform workflow entries support this action.');
  for(const {entry,status} of [...entryUpdates,...runUpdates.filter(update=>!update.entry.runId)]){
    await database.replaceWorkflowEntry(batchId,entry.platformId,{jobId:entry.jobId,status,errors:entry.errors||[]},userId);
  }
  return database.getWorkflow(batchId,store.data.runs,userId);
}
