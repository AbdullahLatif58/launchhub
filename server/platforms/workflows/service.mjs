import {randomUUID} from 'node:crypto';
import {createAdapterRegistry} from '../adapters/registry.mjs';
import {createPlatformAuthAdapter,platformAuthConfiguration} from '../auth/platform-adapters.mjs';
import {fail} from '../../workspace/database.mjs';

export class PlatformWorkflowService{
  constructor({database,recipes,validateValues,resolveAccount=null,userId=null}){this.database=database;this.adapters=createAdapterRegistry(recipes,{validateValues});this.resolveAccount=resolveAccount;this.userId=userId;}
  selectedPlatforms(platformIds,allPlatforms){
    const selected=allPlatforms?[...this.adapters.keys()]:platformIds;
    if(!Array.isArray(selected)||!selected.length||selected.length>500||selected.some(id=>typeof id!=='string')||new Set(selected).size!==selected.length)fail(422,'Choose one or more available platforms.');
    return selected;
  }
  async validate({productId,platformIds,allPlatforms=false,googleAccountId,accountIds={},userId=this.userId}){
    const selected=this.selectedPlatforms(platformIds,allPlatforms),product=await this.database.getProduct(productId),platforms=[];
    for(const platformId of selected){
      const adapter=this.adapters.get(platformId);
      if(!adapter){platforms.push({platformId,platformName:platformId,valid:false,errors:['This platform recording is unavailable.'],missing:[]});continue;}
      const {recipe}=adapter,validation=adapter.validateProduct(product),errors=[...validation.errors],missing=[...(validation.missing||[])];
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
      platforms.push({platformId,platformName:recipe.name,valid:errors.length===0,errors,missing:[...new Map(missing.map(item=>[item.fieldKey,item])).values()],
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
  async execute({productId,platformIds,allPlatforms=false,googleAccountId,accountIds={},userId=this.userId}){
    const validation=await this.validate({productId,platformIds,allPlatforms,googleAccountId,accountIds,userId});
    if(!validation.valid)throw Object.assign(new Error('Resolve the validation issues before queueing these submissions.'),{status:422,details:{validation}});
    const product=await this.database.getProduct(productId),entries=[];
    for(const item of validation.platforms){
      const recipe=this.adapters.get(item.platformId).recipe,accountId=item.account?.id||null;
      const signin=recipe.signinRequired===false?{mode:'session',alreadyLoggedIn:true,method:'existing',email:''}:{mode:'login',alreadyLoggedIn:false,method:'google',email:item.account.email};
      const values=this.adapters.get(item.platformId).validateProduct(product).values;
      entries.push({id:randomUUID(),platformId:item.platformId,status:'queued',errors:[],job:{id:randomUUID(),recipe,productId,values,signin,platformAccountId:accountId,platformAuth:recipe.signinRequired===false?null:platformAuthConfiguration(recipe),userId}});
    }
    return this.database.createWorkflow({id:randomUUID(),productId,userId,entries});
  }
}

const endedRunStatuses = new Set(['completed','verified','pending_verification','cancelled']);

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
export async function controlWorkflow({database,store,batchId,action,userId,retryEntryFn}){
  const workflow=await database.getWorkflow(batchId,store.data.runs,userId);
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
  if(!['pause','resume','skip','complete'].includes(action))fail(400,'Unsupported campaign control action.');

  const runUpdates=[];
  const entryUpdates=[];
  await store.mutate(data=>{
    for(const entry of workflow.entries){
      const run=entry.runId&&data.runs[entry.runId];
      if(!run){
        if(action==='pause'&&entry.status==='queued')entryUpdates.push({entry,status:'paused'});
        else if(action==='resume'&&entry.status==='paused')entryUpdates.push({entry,status:'queued'});
        else if(action==='skip'&&['queued','paused','failed'].includes(entry.status))entryUpdates.push({entry,status:'skipped'});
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
      }else if(action==='skip'&&canSkipRun(run)){
        const step=run.steps[run.cursor];
        run.events.push({eventId:randomUUID(),kind:'step_skipped',index:run.cursor,message:'User explicitly skipped this step; execution is not verified.',details:{sourceLine:step.line,stepId:step.id,op:step.op,target:step.target},at:new Date().toISOString()});
        run.cursor++;run.activeStep=null;run.pendingIndex=null;run.control=null;run.status='ready';run.pauseReason=null;run.lastError=null;run.updatedAt=new Date().toISOString();
        runUpdates.push({entry,status:'queued'});
      }else if(action==='complete'&&['ready','running','paused','failed'].includes(run.status)&&!endedRunStatuses.has(run.status)){
        run.status='pending_verification';run.control='cancel';run.activeStep=null;run.pendingIndex=null;run.pauseReason=null;
        run.confirmationText='Marked complete manually. LaunchHub did not verify the listing.';
        appendControlEvent(run,'User marked this platform submission complete manually.');
        runUpdates.push({entry,status:'pending_verification'});
      }
    }
  });

  if(!runUpdates.length&&!entryUpdates.length)fail(409,action==='skip'?'No safely skippable platform step is waiting.':'No platform workflow entries support this action.');
  for(const {entry,status} of [...entryUpdates,...runUpdates.filter(update=>!update.entry.runId)]){
    if(status==='skipped'&&entry.jobId){
      try{await database.cancel(entry.jobId,userId);}catch(error){if(error?.status!==409)throw error;}
    }
    await database.replaceWorkflowEntry(batchId,entry.platformId,{jobId:entry.jobId,status,errors:entry.errors||[]},userId);
  }
  return database.getWorkflow(batchId,store.data.runs,userId);
}
