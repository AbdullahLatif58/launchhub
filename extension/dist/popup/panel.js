const $=id=>document.getElementById(id);
const PENDING_SUBMIT_KEY='launchhubPendingSubmit';
let refreshing=null,refreshQueued=false,loginInFlight=false,submitBusy=false,catalogAt=0,catalog=null,validation=null,validatedKey='';
let platformOverrides={},selectedPlatformIds=[];

function friendly(message){
  if(/extension context invalidated|receiving end does not exist|could not establish connection|temporarily unavailable|reconnecting/i.test(String(message)))return 'Chrome is reconnecting to LaunchHub. Keep this panel open; the connection will update automatically.';
  if(/server error|internal server|prisma|database|\b500\b/i.test(String(message)))return 'LaunchHub hit a temporary service problem. Refresh the queue before retrying; your submission may already be queued.';
  if(/xpath|selector|source line|no element|not found.*element|execution context|protocol error|exception/i.test(String(message)))return 'The website changed and a required field could not be found. Review the website tab and product details.';
  return String(message||'LaunchHub could not complete that action. Try again in a moment.');
}
async function send(message){
  let result;
  try{result=await chrome.runtime.sendMessage(message)}catch(error){throw new Error(friendly(error?.message))}
  if(!result?.ok)throw Object.assign(new Error(friendly(result?.error)),{status:result.status||undefined,details:result.details});
  return result;
}
function notice(message){$('notice').textContent=message||'';$('notice').hidden=!message;}
function showAuth(message=''){$('auth-view').hidden=false;$('workspace-view').hidden=true;$('account-view').hidden=true;$('connection').textContent='Sign in';$('connection').className='pill';notice(message);}
function showWorkspace(user){$('auth-view').hidden=true;$('workspace-view').hidden=false;$('account-view').hidden=false;$('account-name').textContent=user?.username||user?.email||'LaunchHub user';$('account-email').textContent=user?.email||'';}
function button(parent,label,message,style=''){
  const control=document.createElement('button');control.type='button';control.textContent=label;control.className=style;
  control.addEventListener('click',async()=>{control.disabled=true;notice('');try{await send(message);await refresh();}catch(error){notice(friendly(error.message));}finally{control.disabled=false;}});
  parent.append(control);
}
function queueButton(parent,label,job,action,style=''){
  const control=document.createElement('button');control.type='button';control.textContent=label;control.className=style;
  control.addEventListener('click',async()=>{
    control.disabled=true;notice('');
    try{
      if(action==='view-run')await send({type:'OPEN_RUN',runId:job.runId});
      else if(['cancel','skip-platform'].includes(action))await send({type:'RUNNER_JOB_CONTROL',jobId:job.id,action});
      else await send({type:'CONTROL',runId:job.runId,action:action==='pause'?'pause':'resume',...(action==='retry-step'?{resolution:'retry'}:{}),...(action==='skip-step'?{resolution:'skip',expectedIndex:job.run?.cursor}: {})});
      await refresh();
    }catch(error){notice(friendly(error.message));}
    finally{control.disabled=false;}
  });
  parent.append(control);return control;
}
function currentInput(){const available=new Set((catalog?.platforms||[]).map(item=>item.id));return {productId:$('product-select').value,platformIds:selectedPlatformIds.filter(id=>available.has(id)),googleAccountId:$('google-select').value,platformOverrides};}
function inputKey(){return JSON.stringify(currentInput());}
function invalidate(){validation=null;validatedKey='';void chrome.storage.local.remove(PENDING_SUBMIT_KEY);$('run-submit').disabled=true;$('validation').hidden=true;$('submit-state').textContent='Needs validation';}
function renderCatalog(){
  if(!catalog)return;
  const productSelect=$('product-select'),googleSelect=$('google-select');
  const productValue=productSelect.value,googleValue=googleSelect.value;
  productSelect.replaceChildren(new Option('Choose a saved product',''));
  for(const product of catalog.products||[])productSelect.add(new Option(`${product.name}${product.website?` · ${product.website}`:''}`,product.id));
  if((catalog.products||[]).some(item=>item.id===productValue))productSelect.value=productValue;
  const platforms=catalog.platforms||[],available=new Set(platforms.map(item=>item.id));
  selectedPlatformIds=selectedPlatformIds.filter(id=>available.has(id));
  const query=$('platform-search').value.trim().toLocaleLowerCase();
  const options=$('platform-options');options.replaceChildren();
  for(const platform of platforms.filter(item=>!query||`${item.name} ${item.origin||''}`.toLocaleLowerCase().includes(query))){
    const label=document.createElement('label');label.className='platform-option';
    const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.value=platform.id;checkbox.checked=selectedPlatformIds.includes(platform.id);
    checkbox.addEventListener('change',()=>{selectedPlatformIds=checkbox.checked?[...new Set([...selectedPlatformIds,platform.id])]:selectedPlatformIds.filter(id=>id!==platform.id);platformOverrides={};$('overrides').replaceChildren();invalidate();renderCatalog();});
    const name=document.createElement('span');name.textContent=platform.name;label.append(checkbox,name);options.append(label);
  }
  const selected=platforms.filter(item=>selectedPlatformIds.includes(item.id));
  $('platform-count').textContent=`${selected.length} selected`;
  $('select-all-platforms').textContent=selected.length===platforms.length&&platforms.length?'Clear selection':'Select All';
  $('select-all-platforms').disabled=!platforms.length;
  googleSelect.replaceChildren(new Option('Choose a Google account',''));
  for(const account of catalog.googleAccounts||[])googleSelect.add(new Option(account.email||account.label,account.id));
  if((catalog.googleAccounts||[]).some(item=>item.id===googleValue))googleSelect.value=googleValue;
  $('google-row').hidden=!selected.some(item=>item.authModes?.includes('google'));
  if(!productSelect.value&&catalog.products?.length)productSelect.value=catalog.products[0].id;
  if(!catalog.products?.length)$('submit-state').textContent='Add a product in LaunchHub first';
  else if(!selected.length)$('submit-state').textContent='Choose one or more platforms';
}
async function loadCatalog(force=false){
  if(!force&&catalog&&Date.now()-catalogAt<60000)return;
  catalog=await send({type:'RUNNER_CATALOG'});catalogAt=Date.now();renderCatalog();
}
function renderValidation(value){
  validation=value;const readyCount=value?.platforms?.filter(item=>item.valid).length||0;validatedKey=readyCount?inputKey():'';
  const panel=$('validation');panel.replaceChildren();panel.hidden=!value;
  if(!value)return;
  const heading=document.createElement('strong');heading.textContent=readyCount===value.platforms?.length?'Ready to run':readyCount?`${readyCount} platform${readyCount===1?' is':'s are'} ready; review the rest`:'Review these details';panel.append(heading);
  const overrides=$('overrides');overrides.replaceChildren();
  for(const platform of value.platforms||[]){
    const group=document.createElement('div');group.className='validation-platform';
    const name=document.createElement('strong');name.textContent=`${platform.platformName}: ${platform.valid?'Ready':'Needs review'}`;group.append(name);
    for(const choice of [...(platform.overridesRequired||[]),...(platform.optionalOverrides||[]).map(item=>({...item,optional:true}))]){
      const label=document.createElement('label');label.className='form-label override-label';label.textContent=`${choice.optional?'Optional ':''}${choice.label}`;
      let input;
      if(choice.kind==='select'){input=document.createElement('select');input.add(new Option('Choose an option',''));for(const item of choice.choices||[])input.add(new Option(item.label,item.value));}
      else {input=document.createElement(choice.inputType==='textarea'?'textarea':'input');if(input.tagName==='INPUT')input.type=choice.inputType==='url'?'url':choice.inputType==='email'?'email':'text';input.placeholder=choice.help||`Enter ${choice.label.toLowerCase()}`;}
      const saved=platformOverrides[platform.platformId]?.[choice.fieldKey];input.value=Array.isArray(saved)?saved.join(', '):String(saved??'');
      input.addEventListener('change',()=>{platformOverrides={...platformOverrides,[platform.platformId]:{...platformOverrides[platform.platformId],[choice.fieldKey]:choice.kind==='list'?input.value.split(/[\n,]/).map(v=>v.trim()).filter(Boolean):input.value}};invalidate();});
      label.append(input);group.append(label);overrides.append(group);
    }
    for(const error of platform.errors||[]){const p=document.createElement('p');p.className='validation-item';p.textContent=friendly(error);group.append(p);}
    for(const item of platform.missing||[]){const p=document.createElement('p');p.className='validation-item';p.textContent=`${item.label}: ${friendly(item.reason)}`;group.append(p);}
    panel.append(group);
  }
  $('submit-state').textContent=readyCount?'Validated':'Needs attention';$('run-submit').disabled=!readyCount||validatedKey!==inputKey();
}
async function validateSelection(){
  notice('');
  const input=currentInput();
  if(!input.productId||!input.platformIds.length){notice('Choose a product and at least one platform first.');return;}
  if(input.platformIds.some(id=>(catalog?.platforms||[]).find(item=>item.id===id)?.authModes?.includes('google'))&&!input.googleAccountId){notice('Choose a saved Google account to run the selected platforms that use Google sign-in.');return;}
  $('validate-submit').disabled=true;$('submit-state').textContent='Validating…';
  try{const result=await send({type:'RUNNER_VALIDATE',input});renderValidation(result.validation);}
  catch(error){const report=error.details?.validation;if(report)renderValidation(report);else notice(friendly(error.message));$('submit-state').textContent='Needs attention';}
  finally{$('validate-submit').disabled=false;}
}
async function runSubmission(){
  if(submitBusy||!validation?.platforms?.some(item=>item.valid)||validatedKey!==inputKey())return;
  submitBusy=true;
  $('run-submit').disabled=true;$('submit-state').textContent='Starting…';notice('');
  try{
    const input=currentInput(),result=await send({type:'RUNNER_SUBMIT',input});
    if(result.run){notice('Submission started in your Chrome browser.');await refresh();}
    else if(result.queue?.manualPaused)notice('Your queue is paused. Resume it from the Submission Queue before this submission can start.');
    else notice(result.queue?.counts?.active||result.queue?.counts?.dispatching?'Added to your queue. It will start when the current submission finishes.':'Added to your queue. Waiting for Chrome to claim it.');
    validation=null;validatedKey='';$('validation').hidden=true;
  }catch(error){notice(friendly(error.message));$('validation').hidden=true;$('submit-state').textContent='Could not start';}
  finally{submitBusy=false;$('run-submit').disabled=!validation?.platforms?.some(item=>item.valid)||validatedKey!==inputKey();}
}
function renderRun(status){
  const run=status?.activeRun,container=$('run-controls');container.replaceChildren();$('run-error').hidden=true;
  if(!run){const counts=status?.queue?.counts||{},queued=counts.queued||0,active=(counts.active||0)+(counts.dispatching||0),attention=(counts.attention||0)+(counts.failed||0)+(counts.interrupted||0);$('platform').textContent=attention?'Submissions need attention':queued?'Submission queue':active?'Preparing your submission':'No active submission';$('step').textContent=attention?`${attention} submission${attention===1?' needs':'s need'} your review in the queue.`:queued?`${queued} submission${queued===1?' is':'s are'} waiting for Chrome.`:active?'Chrome is preparing the next step.':'The queue is ready for a submission.';$('run-status').textContent=attention?'Needs attention':active?'Starting':queued?(status?.queue?.effectiveStatus==='paused'?'Paused':'Queued'):'Idle';$('progress').value=0;$('progress').max=1;return;}
  const cursor=run.cursor||0,total=run.totalSteps||0,step=run.currentStep;
  const authLabels={AUTH_CHECKING_SESSION:'Checking website session',AUTH_ALREADY_AUTHENTICATED:'Signed-in session found',AUTH_REQUIRED:'Sign-in required',AUTH_LOGIN_STARTED:'Opening sign-in',AUTH_PROVIDER_DETECTED:'Google sign-in detected',AUTH_WAITING_FOR_ACCOUNT:'Waiting for Google account selection',AUTH_WAITING_FOR_CONSENT:'Waiting for Google consent',AUTH_WAITING_FOR_VERIFICATION:'Waiting for security verification',AUTH_WAITING_FOR_REDIRECT:'Waiting for platform return',AUTH_VERIFYING_SESSION:'Verifying platform session'};
  const authWaiting=run.authState&&authLabels[run.authState.state]&&run.authState.state!=='AUTH_SUCCESS';
  $('platform').textContent=run.recipeName||'Submission';$('run-status').textContent=authWaiting?authLabels[run.authState.state]:run.status==='running'?'Running':run.status==='paused'?'Waiting for assistance':run.status;
  $('step').textContent=authWaiting?authLabels[run.authState.state]:total?`Step ${Math.min(cursor+1,total)} of ${total}${step?.action?` · ${step.action}`:''}`:'Preparing submission';
  $('progress').max=Math.max(total,1);$('progress').value=Math.min(cursor,total);
  if(run.lastError){$('run-error').textContent=friendly(run.lastError);$('run-error').hidden=false;}
  if(run.status==='running')button(container,'Pause',{type:'CONTROL',runId:run.id,action:'pause'});
  if(run.canSkip)button(container,'Skip Step',{type:'CONTROL',runId:run.id,action:'resume',resolution:'skip',expectedIndex:run.cursor});
  if(run.pauseReason==='auth')button(container,'Continue sign-in',{type:'CONTROL',runId:run.id,action:'resume',resolution:'retry'},'primary');
  else if(['paused','failed','ready'].includes(run.status)&&['user','restart'].includes(run.pauseReason))button(container,'Resume submission',{type:'CONTROL',runId:run.id,action:'resume',resolution:'retry'},'primary');
  else if(['paused','failed'].includes(run.status))button(container,'I checked the website — retry this step',{type:'CONTROL',runId:run.id,action:'resume',resolution:'retry'},'primary');
  if(['running','paused','failed','ready'].includes(run.status))button(container,'Cancel',{type:'CONTROL',runId:run.id,action:'cancel'},'danger');
  if(run.tabId)button(container,'Open website tab',{type:'FOCUS_RUN',runId:run.id});
}
function renderRecent(items=[]){
  const root=$('recent-runs');root.replaceChildren();
  const queueRunIds=new Set((window.latestJobs||[]).map(job=>job.runId).filter(Boolean));
  const unique=new Map();
  for(const run of items){if(run?.id&&!queueRunIds.has(run.id)&&!unique.has(run.id))unique.set(run.id,run);}
  items=[...unique.values()];
  if(!items.length){const p=document.createElement('p');p.className='meta';p.textContent='No submissions yet.';root.append(p);return;}
  for(const run of items){const row=document.createElement('div');row.className='recent-item';const name=document.createElement('strong');name.textContent=run.recipeName||'Submission';const state=document.createElement('span');state.textContent=run.status==='completed'?'Completed successfully':run.status==='verified'?'Verified':run.status==='pending_verification'?'Check your email':run.status==='cancelled'?'Cancelled':run.status==='failed'||run.status==='paused'?'Needs review':run.status==='running'?'In progress':run.status;row.append(name,state);root.append(row);}
}
function renderQueue(jobs=[]){
  const root=$('queue-jobs');root.replaceChildren();
  const unique=new Map();for(const job of jobs)if(job?.id&&!unique.has(job.id))unique.set(job.id,job);jobs=[...unique.values()];
  if(!jobs.length){const p=document.createElement('p');p.className='meta';p.textContent='No submissions in this queue.';root.append(p);return;}
  for(const job of jobs.slice(0,100)){
    const row=document.createElement('article');row.className='queue-job';
    const heading=document.createElement('div');heading.className='queue-job-heading';
    const title=document.createElement('strong');title.textContent=job.recipeName||'Submission';
    const status=document.createElement('span');
    const needsAttention=['attention','paused','failed','interrupted'].includes(job.status)||['paused','failed'].includes(job.runStatus||'');
    const running=['active','dispatching','running'].includes(job.status)&&!needsAttention;
    const authStates={AUTH_CHECKING_SESSION:'Checking sign-in',AUTH_LOGIN_STARTED:'Opening sign-in',AUTH_PROVIDER_DETECTED:'Google sign-in',AUTH_WAITING_FOR_ACCOUNT:'Waiting for account',AUTH_WAITING_FOR_CONSENT:'Waiting for consent',AUTH_WAITING_FOR_VERIFICATION:'Waiting for verification',AUTH_WAITING_FOR_REDIRECT:'Waiting for platform return',AUTH_VERIFYING_SESSION:'Verifying sign-in'};
    status.textContent=needsAttention?'Needs attention':running?(authStates[job.run?.authState?.state]||'Running'):job.status==='queued'?'Queued':job.status==='finished'?'Completed':job.status;
    heading.append(title,status);row.append(heading);
    if(job.error){const detail=document.createElement('p');detail.className='meta';detail.textContent=job.error;row.append(detail);}
    const actions=document.createElement('div');actions.className='controls queue-job-actions';
    if(job.status==='queued'){
      queueButton(actions,'Skip Platform',job,'skip-platform','danger');queueButton(actions,'Cancel',job,'cancel','danger');
    }else if(running){
      if(job.runId)queueButton(actions,'Pause',job,'pause');
      if(job.run?.canSkip)queueButton(actions,'Skip Step',job,'skip-step');
      queueButton(actions,'Skip Platform',job,'skip-platform','danger');queueButton(actions,'Cancel',job,'cancel','danger');
    }else if(needsAttention){
      if(job.runId){
        queueButton(actions,'Retry Step',job,'retry-step');
        if(job.run?.canSkip)queueButton(actions,'Skip Step',job,'skip-step');
        const resume=queueButton(actions,'Resume',job,'resume','primary');resume.disabled=Boolean(job.run?.activeStep);
        if(job.run?.activeStep)resume.title='Retry or skip the interrupted step before resuming.';
      }
      queueButton(actions,'Skip Platform',job,'skip-platform','danger');queueButton(actions,'Cancel',job,'cancel','danger');
    }
    if(job.runId&&needsAttention)queueButton(actions,'View Run',job,'view-run');
    if(job.runId&&['finished','completed','verified','pending_verification','cancelled','skipped'].includes(job.status))queueButton(actions,'View Run',job,'view-run');
    row.append(actions);root.append(row);
  }
}
async function refresh(){
  if(refreshing){refreshQueued=true;return refreshing;}
  const work=(async()=>{
    do{
      refreshQueued=false;
      try{
        const result=await send({type:'GET_EXTENSION_STATUS'});
        if(!result.authenticated){showAuth(result.error||'');continue;}
        const status=result.status||{},queue=status.queue||{};showWorkspace(status.user||result.user);
        const runnerConnected=Boolean(status.runner?.connected);$('connection').textContent=runnerConnected?'Connected':'Reconnecting…';$('connection').className=`pill${runnerConnected?' good':''}`;
        const counts=queue.counts||{},queued=counts.queued||0,attention=counts.attention||0,active=(counts.active||0)+(counts.dispatching||0);
        $('queue-status').textContent=queue.effectiveStatus==='running'?'Running':queue.effectiveStatus==='paused'?'Paused':queue.effectiveStatus==='needs_attention'?'Needs attention':attention?'Needs attention':queued?'Queued':active?'Running':'Idle';
        $('queue-summary').textContent=`${queued} queued · ${active} active · ${attention} need attention`;
        $('version').textContent=`LaunchHub ${result.version}`;window.latestJobs=status.jobs||[];renderRun(status);renderQueue(status.jobs||[]);renderRecent(status.recentRuns||[]);
        const root=$('attention');root.replaceChildren();
        for(const job of status.attention||[]){const item=document.createElement('p');item.className='error';item.textContent=`${job.recipeName}: This submission needs review before it can continue.`;root.append(item);}
        notice(result.lastError?friendly(result.lastError):'');
        if(result.connected){try{await loadCatalog();}catch(error){if(!catalog)notice(friendly(error.message));}}
      }catch(error){
        if($('workspace-view').hidden)showAuth(friendly(error.message));
        else{$('connection').textContent='Reconnecting…';$('connection').className='pill';notice(friendly(error.message));}
      }
    }while(refreshQueued);
  })();
  refreshing=work;
  try{return await work;}finally{if(refreshing===work)refreshing=null;}
}
$('login-form').addEventListener('submit',async event=>{
  event.preventDefault();if(loginInFlight)return;loginInFlight=true;const submit=$('login-submit');submit.disabled=true;notice('');
  let password=$('password').value;
  try{const result=await send({type:'EXTENSION_LOGIN',email:$('email').value,password});password='';$('password').value='';showWorkspace(result.user);$('connection').textContent=result.connected?'Connected':'Reconnecting…';$('connection').className=`pill${result.connected?' good':''}`;await refresh();}
  catch(error){showAuth(friendly(error.message));}
  finally{password='';$('password').value='';loginInFlight=false;submit.disabled=false;}
});
$('create-account').addEventListener('click',()=>send({type:'OPEN_SIGNUP'}).catch(error=>notice(friendly(error.message))));
$('logout').addEventListener('click',async()=>{const control=$('logout');control.disabled=true;try{await send({type:'EXTENSION_LOGOUT'});showAuth('You are signed out of the LaunchHub extension.');}catch(error){notice(friendly(error.message));}finally{control.disabled=false;}});
$('dashboard').addEventListener('click',()=>send({type:'OPEN_DASHBOARD'}).catch(error=>notice(friendly(error.message))));
$('queue').addEventListener('click',()=>send({type:'OPEN_QUEUE'}).catch(error=>notice(friendly(error.message))));
for(const id of ['product-select','google-select'])$(id).addEventListener('change',()=>{platformOverrides={};$('overrides').replaceChildren();invalidate();renderCatalog();});
$('platform-search').addEventListener('input',renderCatalog);
$('select-all-platforms').addEventListener('click',()=>{const all=(catalog?.platforms||[]).map(item=>item.id);selectedPlatformIds=selectedPlatformIds.length===all.length?[]:all;platformOverrides={};$('overrides').replaceChildren();invalidate();renderCatalog();});
$('validate-submit').addEventListener('click',validateSelection);$('run-submit').addEventListener('click',runSubmission);
refresh();setInterval(refresh,3000);
