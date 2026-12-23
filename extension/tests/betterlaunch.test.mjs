import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserDriver} from '../src/shared/browser.js';
import {pageTask} from '../src/shared/dom.js';

function driverFixture(){
  const driver=new BrowserDriver({});
  driver.configure({origin:'https://www.betterlaunch.co',steps:[]},{tabId:1,tabIds:[1]});
  driver.stopCheck=()=>{};
  return driver;
}

function withBetterLaunchPage(path,callback){
  const previous=new Map();
  const set=(key,value)=>{previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});};
  const button={tagName:'BUTTON',innerText:'Continue with Google',isConnected:true,disabled:false,
    getAttribute:()=>null,closest:()=>null,querySelector:()=>null,querySelectorAll:()=>[],getBoundingClientRect:()=>({x:0,y:0,width:120,height:32})};
  const document={querySelectorAll(selector){
    if(selector==='button,a,[role="button"],[role="link"]')return[button];
    return[];
  }};
  set('document',document);set('location',{href:'https://www.betterlaunch.co'+path,origin:'https://www.betterlaunch.co',hostname:'www.betterlaunch.co',pathname:path});
  set('getComputedStyle',()=>({display:'block',visibility:'visible'}));
  try{return callback(button);}finally{for(const[key,descriptor]of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
}

test('BetterLaunch login entry resolves only on a visible login screen',()=>{
  withBetterLaunchPage('/dashboard/products',()=>assert.equal(pageTask({mode:'resolve',target:'betterlaunch=login-entry'}).found,false));
  withBetterLaunchPage('/sign-in',button=>assert.equal(pageTask({mode:'element',target:'betterlaunch=login-entry'}),button));
});

test('BetterLaunch step 2 tries the recorded XPath, text XPath and accessible button in the job tab',async()=>{
  const driver=driverFixture(),attempts=[];
  driver.chrome={tabs:{get:async id=>({id,url:'https://www.betterlaunch.co/sign-in'})}};
  driver.platformTabId=71;driver.allowed=()=>true;
  driver.findInTab=async(tabId,selector)=>{
    assert.equal(tabId,71);attempts.push(selector);
    const matched=selector.startsWith('role=');
    return {context:matched?{tabId}:null,result:{matches:matched?1:0,visible:matched,disabled:false,covered:false}};
  };
  const found=await driver.waitBetterLaunchGoogleButton(1000);
  assert.deepEqual(attempts,[
    'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button',
    'xpath=//button[contains(normalize-space(.),"Continue with Google")]',
    'role=button:Continue with Google'
  ]);
  assert.equal(found.tabId,71);
  assert.equal(found.matchedTarget,'role=button:Continue with Google');
  assert.equal(found.result.matches,1);
});

test('BetterLaunch Google entry executes one resolved click and records the OAuth transition',async()=>{
  const driver=driverFixture();driver.primaryOrigin='https://betterlaunch.co';let clicks=0;
  driver.click=async(_context,target)=>{clicks++;assert.equal(target,'role=button:Continue with Google');return{transport:'trusted Chrome input'};};
  driver.settle=async()=>{};driver.waitForAssociatedGoogleTab=async parent=>{assert.equal(parent,71);return 72;};
  const step={id:'betterlaunch-login-entry',op:'click',target:'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button'};
  const found={context:{tabId:71},matchedTarget:'role=button:Continue with Google',result:{matches:1},attempts:[{selector:'role=button:Continue with Google',attempted:true,matchedElementCount:1}]};
  const result=await driver.execute(step,undefined,found);
  assert.equal(clicks,1);
  assert.equal(result.navigationOutcome,'google-tab-opened');
  assert.equal(result.googleTabId,72);
});

test('BetterLaunch opens the submission form once and skips the click when it is already open',async()=>{
  const driver=driverFixture();let formOpen=false,clicks=0;
  driver.find=async target=>({context:formOpen&&target==='betterlaunch=product-form'?{tabId:1}:null});
  driver.waitTarget=async target=>({context:{tabId:1},result:{target}});
  driver.click=async()=>{clicks++;formOpen=true;};
  const step={op:'click',target:'betterlaunch=submit-product',siteAction:'betterlaunch-open-form'};
  assert.equal((await driver.execute(step)).productFormVerified,true);
  assert.equal(clicks,1);
  assert.equal((await driver.execute(step)).alreadyOpen,true);
  assert.equal(clicks,1,'a retry must not click Submit a product again');
});

test('BetterLaunch logo upload uses the saved asset, confirms once inside the handler, and verifies acceptance',async()=>{
  const driver=driverFixture(),asset={assetId:'saved-product-logo',name:'product-mark.png'},calls=[];
  let state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:false,error:''},confirmClicks=0;
  driver.betterLaunchLogoState=async()=>({...state});
  driver.waitTarget=async(target,options)=>{assert.match(target,/headlessui-dialog-panel-_r_g_/);assert.deepEqual(options.fallbackTargets,['betterlaunch=logo-confirm']);return{context:{tabId:1},result:{target}};};
  driver.click=async()=>{confirmClicks++;state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:true,error:''};};
  driver.evaluate=async(_context,payload)=>{
    calls.push(payload);
    assert.equal(payload.mode,'upload');
    assert.equal(payload.files[0].name,'product-mark.png');
    state={ok:true,dialogVisible:true,previewVisible:true,confirmVisible:true,logoApplied:false,error:''};
    return{ok:true};
  };
  const result=await driver.execute({op:'upload',target:'id=logo-upload',fieldId:'logo',valueSource:'client',siteAction:'betterlaunch-logo-upload'},asset,
    {context:{tabId:1},result:{visible:true,type:'file'}},async value=>{assert.equal(value,asset);return{name:value.name,type:'image/png',data:'aGVsbG8='};});
  assert.equal(result.logoPreviewVerified,true);
  assert.equal(result.confirmationDialogReady,true);
  assert.equal(result.logoApplied,true);
  assert.equal(result.confirmationVerified,true);
  assert.equal(confirmClicks,1);
  assert.equal(calls.length,1);
});

test('BetterLaunch retry does not reassign a saved logo when Chrome still has its file but the dialog is late',async()=>{
  const driver=driverFixture();let assignments=0,assetReads=0,confirmClicks=0;
  let state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:false,files:[{name:'product-mark.png',size:5}]};
  driver.betterLaunchLogoState=async()=>({...state});
  driver.waitBetterLaunchLogoReady=async()=>({dialogVisible:true,previewVisible:true,confirmVisible:true});
  driver.waitTarget=async()=>({context:{tabId:1},result:{}});
  driver.click=async()=>{confirmClicks++;state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:true,files:[]};};
  driver.evaluate=async()=>{assignments++;return{ok:true};};
  const result=await driver.execute({op:'upload',target:'id=logo-upload',fieldId:'logo',valueSource:'client',siteAction:'betterlaunch-logo-upload'},
    {assetId:'saved-product-logo'}, {context:{tabId:1},result:{type:'file'}},async()=>{assetReads++;return{name:'product-mark.png',type:'image/png',data:'aGVsbG8='};});
  assert.equal(result.alreadyPending,true);
  assert.equal(result.confirmationVerified,true);
  assert.equal(assignments,0,'a retry must not assign a second FileList');
  assert.equal(assetReads,0);
  assert.equal(confirmClicks,1);
});

test('BetterLaunch confirms a unique logo dialog once and recognizes the applied logo on retry',async()=>{
  const driver=driverFixture();let clicks=0;
  let state={ok:true,dialogVisible:true,previewVisible:true,confirmVisible:true,logoApplied:false,error:''};
  driver.betterLaunchLogoState=async()=>({...state});
  driver.waitTarget=async target=>({context:{tabId:1},result:{target}});
  driver.click=async()=>{clicks++;state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:true,error:''};};
  const step={op:'click',target:'betterlaunch=logo-confirm',siteAction:'betterlaunch-logo-confirm',fieldId:'logo',valueSource:'client'};
  const result=await driver.execute(step,undefined,null);
  assert.equal(result.confirmationVerified,true);
  assert.equal(result.logoApplied,true);
  assert.equal(clicks,1);
  assert.equal((await driver.execute(step,undefined,{betterLaunchLogoApplied:true})).confirmationAlreadyComplete,true);
  assert.equal(clicks,1,'a retry must not confirm the logo twice');
});
