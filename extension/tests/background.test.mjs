import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createApp} from '../../server/app.mjs';
import {createCredentialRequest,openCredentialEnvelope,sealValueForPublicKey} from '../src/auth/credential-transport.js';
import {pageTask} from '../src/shared/dom.js';
import {googleTask} from '../src/shared/google.js';
import {CHECKPOINT_KEY} from '../src/auth/session.js';

// Actual service worker + actual HTTP persistence, with a simulated Chrome/CDP
// transport. This deliberately does not claim real-site browser verification.
const eventBus=()=>({listeners:[],addListener(fn){this.listeners.push(fn);},emit(...args){for(const fn of this.listeners)fn(...args);}});
function chromeFixture() {
  const saved={},sessionSaved={},tabs=new Map(),commands=[],values={},attached=new Set(),tabUpdates=[],writes=[];
  let nextId=1,published=false,pointTarget='',loginVisible=false,loginMode='none',googleStage=null,googleTabId=null,siteEmails=[],nextFillDelay=0;
  const googleClicks=[],googleUserActions=[];
  const debuggerEvents=eventBus(),messages=eventBus();
  const chrome={
    runtime:{id:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',getManifest:()=>({version:'1.0.0'}),getURL:path=>`chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/${path}`,
      onMessage:messages,onInstalled:eventBus(),onStartup:eventBus()},
    storage:{local:{async get(key){return{[key]:structuredClone(saved[key])};},async set(data){Object.assign(saved,structuredClone(data));},async remove(key){delete saved[key];},async setAccessLevel(){}},session:{async get(key){return{[key]:structuredClone(sessionSaved[key])};},async set(data){Object.assign(sessionSaved,structuredClone(data));},async remove(key){delete sessionSaved[key];},async setAccessLevel(){}}},
    alarms:{async create(){},onAlarm:eventBus()},sidePanel:{async setPanelBehavior(){}},
    tabs:{
      onCreated:eventBus(),onUpdated:eventBus(),onRemoved:eventBus(),
      async create({url,openerTabId}){const tab={id:nextId++,url,...(openerTabId?{openerTabId}:{})};tabs.set(tab.id,tab);this.onCreated.emit(tab);return tab;},
      async get(id){if(!tabs.has(id))throw Error('Tab absent');return tabs.get(id);},
      async query(){return[...tabs.values()];},
      async update(id,changes){tabUpdates.push({id,...changes});Object.assign(tabs.get(id),changes);return tabs.get(id);}
    },
    debugger:{onEvent:debuggerEvents,onDetach:eventBus(),async attach({tabId}){attached.add(tabId);},async detach({tabId}){attached.delete(tabId);},
      async sendCommand(source,method,params={}) {
        commands.push({source,method,params});
        if(!attached.has(source.tabId))throw Error('Debugger not attached');
        const tab=tabs.get(source.tabId);
        if(method==='Runtime.enable') {
          debuggerEvents.emit(source,'Runtime.executionContextCreated',{context:{id:source.tabId,origin:tab.url==='about:blank'?'null':new URL(tab.url).origin,auxData:{isDefault:true,frameId:'main'}}});return{};
        }
        if(method==='Page.navigate') {
          tab.url=params.url; published=false;loginVisible=loginMode!=='none';
          debuggerEvents.emit(source,'Runtime.executionContextsCleared',{});
          debuggerEvents.emit(source,'Runtime.executionContextCreated',{context:{id:source.tabId,origin:new URL(tab.url).origin,auxData:{isDefault:true,frameId:'main'}}});return{frameId:'main'};
        }
        if(method==='Runtime.evaluate') {
          const googlePrefix=`(${googleTask.toString()})`;
          if(params.expression.startsWith(googlePrefix)) {
            assert.equal(new URL(tab.url).origin,'https://accounts.google.com');
            assert.equal(source.tabId,googleTabId);
            const p=JSON.parse(params.expression.slice(googlePrefix.length+1,-1));
            assert.equal(p.email,'client@example.com');assert.equal(p.siteOrigin,'https://example.test');
            if(p.mode==='inspect')return{result:{value:loginMode==='google-missing'?{kind:'manual'}:{kind:googleStage}}};
            assert.equal(p.mode,'element');assert.equal(p.expectedKind,googleStage);
            return {result:{objectId:`node:google-${googleStage}`}};
          }
          const prefix=`(${pageTask.toString()})`;
          assert.ok(params.expression.startsWith(prefix),'only packaged pageTask may execute');
          const p=JSON.parse(params.expression.slice(prefix.length+1,-1));
          let value;
          if(p.mode==='authPageReady')value={ready:true,url:tab.url};
          else if(p.mode==='authSessionState')value={status:loginVisible?'logged-out':'authenticated',evidence:loginVisible?'fixture-login-form':'fixture-account-session',url:tab.url};
          else if(p.mode==='authIdentity')value={emails:[...siteEmails]};
          else if(p.mode==='ready')value={ready:true,url:tab.url};
          else if(p.mode==='challenge')value={blocking:false,url:tab.url};
          else if(p.mode==='loginForm')value={found:loginVisible&&!loginMode.startsWith('google-'),unambiguous:loginVisible&&loginMode==='unambiguous',url:tab.url};
          else if(p.mode==='fillLogin'){assert.equal(new URL(tab.url).origin,p.expectedOrigin);value={ok:loginVisible&&loginMode==='unambiguous'};}
          else if(p.mode==='loginButton')return{result:{objectId:'node:login-submit'}};
          else if(p.mode==='resolve')value=p.target==='css=['?{found:false,invalidSelector:true,reason:'Invalid selector'}:
            {found:p.target==='id=name'&&loginVisible?false:p.target!=='id=success'||published,ok:true,visible:true,disabled:false,covered:false,label:p.target,type:p.target==='id=pricing'?'select-one':'text',url:tab.url};
          else if(p.mode==='element')return{result:{objectId:`node:${p.target}`}};
          else if(p.mode==='fill'||p.mode==='select'){if(p.mode==='fill'&&nextFillDelay){const delayMs=nextFillDelay;nextFillDelay=0;await new Promise(resolve=>setTimeout(resolve,delayMs));}values[p.target]=p.value;writes.push({tabId:source.tabId,target:p.target,value:p.value});value={ok:true};}
          else if(p.mode==='verifyValue')value={ok:JSON.stringify(values[p.target])===JSON.stringify(p.value)};
          else if(p.mode==='success')value={verified:published&&p.success.target==='id=success',checks:[published],url:tab.url};
          else throw Error(`Unexpected DOM mode ${p.mode}`);
          return{result:{value}};
        }
        if(method==='DOM.getContentQuads'){pointTarget=params.objectId;return{quads:[[0,0,100,0,100,30,0,30]]};}
        if(method==='DOM.getBoxModel'){pointTarget=params.objectId;return{model:{border:[0,0,100,0,100,30,0,30]}};}
        if(method==='Input.dispatchMouseEvent'&&params.type==='mouseReleased'){
          if(pointTarget==='node:id=open-tab')await chrome.tabs.create({url:'https://example.test/second',openerTabId:source.tabId});
          else if(pointTarget==='node:login-submit')loginVisible=false;
          else if(pointTarget==='node:id=login-entry'&&loginMode.startsWith('google-')) {
            const popup=await chrome.tabs.create({url:'https://accounts.google.com/v3/signin/accountchooser',openerTabId:source.tabId});googleTabId=popup.id;googleStage='account';
          } else if(pointTarget==='node:google-account'||pointTarget==='node:google-continue') {
            const kind=pointTarget.replace('node:google-','');googleClicks.push(kind);
            if(kind==='account'&&loginMode==='google-signup') {googleStage='continue';tab.url='https://accounts.google.com/o/oauth2/consent';}
            else {loginVisible=false;googleStage=null;tabs.delete(googleTabId);attached.delete(googleTabId);chrome.tabs.onRemoved.emit(googleTabId);googleTabId=null;}
          } else published=true;
        }
        return{};
      }
    }
  };
  async function send(message,baseUrl){
    return new Promise(resolve=>messages.listeners[0](message,{id:chrome.runtime.id,url:`${baseUrl}/`,tab:{id:99,url:`${baseUrl}/`}},resolve));
  }
  const closeGoogleTab=()=>{if(googleTabId){tabs.delete(googleTabId);attached.delete(googleTabId);chrome.tabs.onRemoved.emit(googleTabId);googleTabId=null;}};
  return{chrome,send,saved,sessionSaved,commands,values,tabUpdates,writes,googleClicks,googleUserActions,setLoginMode(mode){loginMode=mode;},setSiteEmails(emails){siteEmails=[...emails];},delayNextFill(ms){nextFillDelay=ms;},selectGoogleAccount(){googleUserActions.push('account');if(loginMode==='google-signup'){googleStage='continue';const authTab=tabs.get(googleTabId);if(authTab)authTab.url='https://accounts.google.com/o/oauth2/consent';}else{loginVisible=false;googleStage=null;closeGoogleTab();}},completeGoogleConsent(){googleUserActions.push('consent');loginVisible=false;googleStage=null;closeGoogleTab();}};
}

test('approved dashboard can read STATUS before an extension session is connected',async()=>{
  const previousChrome=globalThis.chrome,fixture=chromeFixture();globalThis.chrome=fixture.chrome;
  try{
    await import(`../src/background/service-worker.js?unconnected-status=${Date.now()}`);
    const status=await fixture.send({type:'STATUS'},'http://localhost:3000');
    assert.equal(status.ok,true);assert.equal(status.connected,false);assert.equal(status.baseUrl,'http://127.0.0.1:3000');
    assert.equal((await fixture.send({type:'STATUS'},'http://localhost:6553')).ok,false,'non-dashboard origins remain rejected');
  }finally{globalThis.chrome=previousChrome;}
});

test('queue heartbeat dispatches a Chrome run that persists checkpoints and verifies its sequence',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'launchhub-runner-test-'));
  const {server,store,operatorToken}=await createApp({dataDir:dir,seed:false});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const serverBase=`http://127.0.0.1:${server.address().port}`,base='http://127.0.0.1:3001',previousFetch=globalThis.fetch;
  globalThis.fetch=(input,init)=>{const url=typeof input==='string'?input:input.url;return previousFetch(url.startsWith(base+'/')?url.replace(base,serverBase):input,init);};
  const previousChrome=globalThis.chrome;
  const fixture=chromeFixture();globalThis.chrome=fixture.chrome;
  let token='';
  const call=async(path,body,method=body?'POST':'GET')=>{
    const res=await fetch(base+path,{method,headers:{'X-LaunchHub':'1','X-LaunchHub-Operator':operatorToken,...(token?{Authorization:`Bearer ${token}`} : {}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const value=await res.json();assert.ok(res.ok,JSON.stringify(value));return value;
  };
  const queueRun=async(recipeId,values,signin)=>{
    const job=await call('/api/workspace/jobs',{recipeId,values,signin});
    await call('/api/workspace/queue/control',{action:'start'});
    const wake=await fixture.send({type:'QUEUE_WAKE'},base);assert.equal(wake.ok,true,wake.error);
    let assigned=null;
    for(let n=0;n<120;n++){
      const listing=await call('/api/workspace/jobs?limit=100');
      assigned=listing.items.find(item=>item.id===job.id);
      if(assigned?.runId)break;
      await new Promise(resolve=>setTimeout(resolve,25));
    }
      assert.ok(assigned?.runId,`queue did not dispatch job ${job.id}: ${JSON.stringify({wake,assigned,queue:await call('/api/workspace/queue/state'),extension:await fixture.send({type:'STATUS'},base)})}`);
    return call(`/api/runs/${assigned.runId}`);
  };
  try {
    await import(`../src/background/service-worker.js?test=${Date.now()}`);
    const state=await call('/api/state');
    token=state.bridgeToken;
    const connectionKey=await fixture.send({type:'CONNECT_KEY'},base);
    assert.equal(connectionKey.ok,true);
    const encryptedToken=await sealValueForPublicKey(state.bridgeToken,connectionKey.publicKey);
    assert.equal((await fixture.send({type:'CONNECT',baseUrl:base,encryptedToken},base)).ok,true);
    assert.equal((await fixture.send({type:'STATUS'},'http://localhost:6553')).ok,false,'another local origin must not control this connection');
    assert.equal((await fixture.send({type:'STATUS'},'http://localhost:3000')).ok,true,'the previous explicitly authorized dashboard port remains supported');
    assert.equal((await fixture.send({type:'STATUS'},'http://localhost:3001')).ok,true,'the current explicitly authorized dashboard port can control the connected runner');
    const panelState=await fixture.send({type:'STATUS'},base);
    assert.equal(panelState.ok,true);assert.equal(panelState.connected,true);assert.equal(panelState.active,null);
    const source=[
      "uiv.goto('https://example.test/form');",
      "uiv.goto('https://example.test/form');",
      "uiv.page.click('xpath=//*[@id=\"yDmH0d\"]/button');",
      "uiv.page.fill('id=name', 'Recorded sample');",
      "uiv.page.selectOption('id=pricing', 'Paid');",
      "uiv.page.click('id=submit');"
    ].join('\n');
    const {recipes}=await call('/api/recordings',{name:'Test replay',source});
    const recipe=recipes[0];
    await call(`/api/recordings/${recipe.id}`,{success:{target:'id=success'}},'PATCH');
    const values=Object.fromEntries(recipe.fields.map(f=>[f.id,f.target==='id=name'?'Customer replacement':'Free']));
    const run=await queueRun(recipe.id,values);
    assert.ok(run.queueJobId);
    let complete;
    for(let n=0;n<120;n++){
      complete=await call(`/api/runs/${run.id}`);
      if(['completed','verified','failed'].includes(complete.status))break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(complete.status,'verified',JSON.stringify({status:complete.status,lastError:complete.lastError,cursor:complete.cursor,events:complete.events.slice(-8)}));
    assert.equal(complete.cursor,6);
    assert.equal(complete.events.filter(e=>e.kind==='step_completed').length,6);
    const recordedGoogle=complete.events.find(e=>e.kind==='step_completed'&&e.index===2);
    assert.equal(recordedGoogle.details.op,'auth');
    assert.equal(recordedGoogle.details.manual,false);
    assert.equal(recordedGoogle.details.handledBy,'universal-auth-engine',JSON.stringify(recordedGoogle));
    assert.equal(recordedGoogle.details.dispatched,false,'the original positional Google selector is resolved by the shared auth handler');
    assert.equal(fixture.values['id=name'],'Customer replacement');
    assert.equal(fixture.values['id=pricing'],'Paid');
    assert.equal(fixture.commands.filter(c=>c.method==='Page.navigate').length,2);
    assert.equal(fixture.commands.filter(c=>c.method==='Input.dispatchMouseEvent'&&c.params.type==='mousePressed').length,1);
    assert.ok(complete.events.at(-1).details.evidence);
    assert.equal(JSON.stringify(fixture.saved).includes('Customer replacement'),false,'form data stays on the server');
    assert.equal(JSON.stringify(fixture.saved).includes('Recorded sample'),false,'recipe source is not persisted in extension storage');
    assert.ok(fixture.saved[CHECKPOINT_KEY],'the local checkpoint is persisted outside session storage for worker recovery');

    const skipRecording=await call('/api/recordings',{name:'Skip continues after active step',source:[
      "uiv.goto('https://example.test/form');",
      "uiv.page.fill('id=name', 'First value');",
      "uiv.page.fill('id=description', 'Next value');"
    ].join('\n')});
    fixture.delayNextFill(500);
    const skipValues=Object.fromEntries(skipRecording.recipes[0].fields.map(field=>[field.id,field.label==='Name'?'First value':'Next value']));
    const skipRun=await queueRun(skipRecording.recipes[0].id,skipValues);
    let activeSkipRun=skipRun;
    for(let n=0;n<80;n++){
      activeSkipRun=await call(`/api/runs/${skipRun.id}`);
      if(activeSkipRun.activeStep?.index===1)break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.equal(activeSkipRun.activeStep?.index,1,'the first fill is actively waiting in the browser transport');
    const skipped=await call(`/api/runs/${skipRun.id}/control`,{action:'resume',resolution:'skip',expectedIndex:1});
    assert.equal(skipped.cursor,2);assert.equal(skipped.lastError,null);assert.equal(skipped.status,'ready');
    await call('/api/workspace/queue/control',{action:'resume'});
    const resumed=await fixture.send({type:'CONTROL',runId:skipRun.id,action:'resume',resolution:'skip',expectedIndex:1,serverApplied:true},base);
    assert.equal(resumed.ok,true,resumed.error);
    let afterSkip;
    for(let n=0;n<120;n++){
      afterSkip=await call(`/api/runs/${skipRun.id}`);
      if(['completed','verified','failed'].includes(afterSkip.status))break;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.equal(afterSkip.status,'completed',JSON.stringify({status:afterSkip.status,error:afterSkip.lastError,events:afterSkip.events.slice(-6)}));
    assert.equal(afterSkip.cursor,3);assert.equal(afterSkip.events.filter(event=>event.kind==='step_skipped'&&event.index===1).length,1);
    assert.equal(afterSkip.events.filter(event=>event.kind==='failed').length,0,'a late browser result cannot overwrite the skipped step');
    assert.equal(fixture.values['id=description'],'Next value','Skip Step automatically executes the next operation');
    const jobProgress=(await call('/api/workspace/jobs?limit=100')).items.find(item=>item.runId===skipRun.id);
    assert.equal(jobProgress.currentStep,afterSkip.cursor,'queue and run progress persist the same cursor');

    // An absent/invalid selector must leave the cursor at the failing step.
    const other=await call('/api/recordings',{name:'Broken selector',source:"uiv.goto('https://example.test/form');\nuiv.page.click('css=[');"});
    const second=await queueRun(other.recipes[0].id,{});
    let failed;
    for(let n=0;n<80;n++){
      failed=await call(`/api/runs/${second.id}`);
      if(failed.status==='failed')break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(failed.status,'failed');assert.equal(failed.cursor,1);assert.equal(failed.activeStep,null);
    assert.match(failed.lastError,/Step 2 failed after 1 completed steps/);
    assert.equal(failed.events.at(-1).details.failedStepNumber,2);
    assert.equal(failed.events.filter(e=>e.kind==='step_completed').length,1);
    // A failed queue item needs explicit review before this same runner starts
    // later work. Cancel this simulated failure after checking its recovery data.
    await call(`/api/runs/${second.id}/control`,{action:'cancel'});
    const cancelledJob=(await call('/api/workspace/jobs?limit=100')).items.find(item=>item.runId===second.id);
    assert.equal(cancelledJob.status,'cancelled','cancelling a reviewed failed run releases its queue item');
    await call('/api/workspace/queue/control',{action:'start'});
    // Literal selectWindow commands are real actions, scoped to tabs opened
    // by this recording; following field entry must use that selected tab.
    const switched=await call('/api/recordings',{name:'Recorded tab switches',source:[
      "uiv.goto('https://example.test/form');",
      "uiv.page.click('id=open-tab');",
      "uiv.run('selectWindow','tab=1');",
      "uiv.page.fill('id=contact','Recorded contact');",
      "uiv.run('selectWindow','tab=0');",
      "uiv.page.fill('id=linkedin','https://example.test/recorded-profile');"
    ].join('\n')});
    const switchRecipe=switched.recipes[0];
    const third=await queueRun(switchRecipe.id,Object.fromEntries(switchRecipe.fields.map(f=>[f.id,f.target==='id=contact'?'New contact':'https://example.test/customer-profile'])));
    let switchedRun;
    for(let n=0;n<120;n++){
      switchedRun=await call(`/api/runs/${third.id}`);
      if(['completed','failed'].includes(switchedRun.status))break;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.equal(switchedRun.status,'completed',switchedRun.lastError);
    assert.equal(switchedRun.cursor,6);
    const clicks=fixture.tabUpdates.slice(-2);
    assert.equal(clicks.length,2);assert.notEqual(clicks[0].id,clicks[1].id);
    const contact=fixture.writes.find(w=>w.target==='id=contact');
    const linkedin=fixture.writes.find(w=>w.target==='id=linkedin');
    assert.equal(contact.tabId,clicks[0].id);assert.equal(linkedin.tabId,clicks[1].id);
    assert.equal(switchedRun.events.filter(e=>e.kind==='step_completed'&&e.details.op==='switchTab').length,2);

    // Existing-session bypass is allowed only for compiler-annotated entry
    // clicks and only after the exact post-auth target is observed.
    const authRecipe=(await call('/api/recordings',{name:'Recorded login',source:[
      "uiv.goto('https://example.test/form');",
      "uiv.page.click('id=login-entry');",
      "uiv.page.click('xpath=//*[@id=\"yDmH0d\"]/button');",
      "uiv.page.fill('id=name','Sample');",
      "uiv.page.click('id=submit');"
    ].join('\n')})).recipes[0];
    await store.mutate(data=>{data.recipes[authRecipe.id].signinMethods=['google','email-password'];});
    assert.equal(authRecipe.steps[1].authEntry,true);
    const authValues=Object.fromEntries(authRecipe.fields.map(f=>[f.id,'Client data']));
    await new Promise(resolve=>setTimeout(resolve,100));
    fixture.setSiteEmails(['client@example.test']);
    const authEntryClicksBefore=fixture.commands.filter(c=>c.method==='DOM.getContentQuads'&&c.params.objectId==='node:id=login-entry').length;
    const googleClicksBefore=fixture.googleClicks.length;
    const existing=await queueRun(authRecipe.id,authValues,{alreadyLoggedIn:true,method:'email-password',email:'client@example.test'});
    const untilDone=async id=>{let r;for(let n=0;n<200;n++){r=await call(`/api/runs/${id}`);if(['completed','verified','failed'].includes(r.status))return r;await new Promise(resolve=>setTimeout(resolve,40));}return r;};
    const existingDone=await untilDone(existing.id);
    assert.equal(existingDone.status,'completed',existingDone.lastError);
    assert.equal(existingDone.events.find(e=>e.kind==='step_completed'&&e.index===1).details.handledBy,'universal-auth-engine');
    assert.equal(existingDone.events.find(e=>e.kind==='step_completed'&&e.index===1).details.dispatched,false);
    assert.equal(fixture.commands.filter(c=>c.method==='DOM.getContentQuads'&&c.params.objectId==='node:id=login-entry').length,authEntryClicksBefore,'an existing session dispatches no login or signup clicks');
    assert.equal(fixture.googleClicks.length,googleClicksBefore,'an existing session dispatches no Google account or Continue clicks');
    fixture.setSiteEmails(['other@example.test']);
    const mismatchClicksBefore=fixture.commands.filter(c=>c.method==='DOM.getContentQuads'&&c.params.objectId==='node:id=login-entry').length;
    const mismatchGoogleBefore=fixture.googleClicks.length;
    const wrongAccount=await queueRun(authRecipe.id,authValues,{alreadyLoggedIn:true,method:'email-password',email:'client@example.test'});
    let wrongAccountState;
    for(let n=0;n<100;n++){wrongAccountState=await call(`/api/runs/${wrongAccount.id}`);if(['paused','failed'].includes(wrongAccountState.status))break;await new Promise(resolve=>setTimeout(resolve,40));}
    assert.equal(wrongAccountState.status,'paused',wrongAccountState.lastError);
    assert.match(wrongAccountState.lastError,/different signed-in account/i);
    assert.equal(fixture.commands.filter(c=>c.method==='DOM.getContentQuads'&&c.params.objectId==='node:id=login-entry').length,mismatchClicksBefore);
    assert.equal(fixture.googleClicks.length,mismatchGoogleBefore);
    await call(`/api/runs/${wrongAccount.id}/control`,{action:'cancel'});
    await call('/api/workspace/queue/control',{action:'start'});
    fixture.setSiteEmails([]);

    // Real HTTP one-use credential delivery. The secret is used solely in
    // the packaged helper, is never written to checkpoint or server state,
    // and the explicit Sign in button receives a single trusted click.
    fixture.setLoginMode('unambiguous');
    const emailRun=await queueRun(authRecipe.id,authValues,{alreadyLoggedIn:false,method:'email-password',email:'client@example.test'});
    const secret='ephemeral-password-must-never-persist';
    await call(`/api/runs/${emailRun.id}/credentials`,{password:secret});
    const emailDone=await untilDone(emailRun.id);
    assert.equal(emailDone.status,'completed',emailDone.lastError);
    assert.equal(fixture.commands.filter(c=>c.method==='Runtime.evaluate'&&c.params.expression.includes('"mode":"fillLogin"')).length,1);
    assert.equal(JSON.stringify(fixture.saved).includes(secret),false);
    assert.equal(JSON.stringify(store.data).includes(secret),false);

    // Google login is executed through the actual background controller and
    // local HTTP checkpoint flow, with the browser/Google pages simulated.
    // The shared handler selects the configured account and activates only
    // the matching basic Continue control when the site shows it.
    for (const mode of ['google-existing','google-signup']) {
      fixture.setLoginMode(mode);
      const previousClicks=fixture.googleClicks.length;
      const previousUserActions=fixture.googleUserActions.length;
      const googleRun=await queueRun(authRecipe.id,authValues,{alreadyLoggedIn:false,method:'google',email:'client@example.com'});
      const googleDone=await untilDone(googleRun.id);
      assert.equal(googleDone.status,'completed',googleDone.lastError);
      assert.deepEqual(fixture.googleClicks.slice(previousClicks),mode==='google-signup'?['account','continue']:['account'],'the configured account is selected and optional basic Continue is activated');
      assert.deepEqual(fixture.googleUserActions.slice(previousUserActions),[],'no user click is needed for the verified account or basic Continue');
      assert.equal(googleDone.cursor,authRecipe.steps.length);
      const completedAuth=googleDone.events.find(e=>e.kind==='step_completed'&&e.details.op==='auth');
      assert.equal(completedAuth.details.manual,false);assert.equal(completedAuth.details.handledBy,'universal-auth-engine');
      assert.equal(googleDone.authState.state,'AUTH_SUCCESS');
      assert.equal(googleDone.events.filter(e=>e.kind==='step_completed').length,authRecipe.steps.length);
      assert.equal(fixture.values['id=name'],'Client data');
      assert.equal(JSON.stringify(fixture.saved).includes('client@example.com'),false,'Google email must not enter extension checkpoint storage');
    }

    fixture.setLoginMode('ambiguous');
    const ambiguous=await queueRun(authRecipe.id,authValues,{alreadyLoggedIn:false,method:'email-password',email:'client@example.test'});
    await call(`/api/runs/${ambiguous.id}/credentials`,{password:'unconsumed-secret'});
    let paused;
    for(let n=0;n<100;n++){paused=await call(`/api/runs/${ambiguous.id}`);if(paused.status==='paused')break;await new Promise(resolve=>setTimeout(resolve,40));}
    assert.equal(paused.status,'paused');
    const unconsumed=await createCredentialRequest();
    const envelope=await call(`/api/runs/${ambiguous.id}/credentials/consume`,{publicKey:unconsumed.publicKey});
    assert.equal(envelope.password,undefined,'credential API responses must contain ciphertext only');
    assert.equal(await openCredentialEnvelope(envelope,unconsumed.privateKey),'unconsumed-secret','ambiguous forms must not consume a password');
    await fixture.send({type:'CONTROL',runId:ambiguous.id,action:'cancel'},base);
    await new Promise(resolve=>setTimeout(resolve,1100));

    // An old run snapshot is refused without keeping a worker run lock.
    const staleJob=await call('/api/workspace/jobs',{recipeId:authRecipe.id,values:authValues,signin:{alreadyLoggedIn:true,method:'existing'}});
    await store.mutate(data=>{data.recipes[authRecipe.id].revision++;});
    await call('/api/workspace/queue/control',{action:'start'});
    const rejected=await fixture.send({type:'QUEUE_WAKE'},base);assert.equal(rejected.ok,true);
    const staleStatus=(await call('/api/workspace/jobs?limit=100')).items.find(item=>item.id===staleJob.id);
    assert.equal(staleStatus.status,'queued');assert.equal(staleStatus.runId,null,'an outdated recording revision is never dispatched');
    assert.equal((await fixture.send({type:'STATUS'},base)).active,null);
    assert.equal(fixture.saved[CHECKPOINT_KEY],undefined,'explicit cancellation clears its execution checkpoint');
    assert.equal(fixture.sessionSaved[CHECKPOINT_KEY],undefined,'session storage is not the source of truth for runner recovery');
  } finally {
    await new Promise(resolve=>setTimeout(resolve,100));
    await new Promise(resolve=>server.close(resolve));
    globalThis.fetch=previousFetch;
    globalThis.chrome=previousChrome;
    await rm(dir,{recursive:true,force:true});
  }
});
