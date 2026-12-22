import test from 'node:test';
import assert from 'node:assert/strict';
import {BrowserDriver} from '../src/shared/browser.js';

function driverFixture(){
  const driver=new BrowserDriver({});
  driver.configure({origin:'https://www.betterlaunch.co',steps:[]},{tabId:1,tabIds:[1]});
  driver.stopCheck=()=>{};
  return driver;
}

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

test('BetterLaunch logo upload uses the saved asset and verifies preview and dialog before continuing',async()=>{
  const driver=driverFixture(),asset={assetId:'saved-product-logo',name:'product-mark.png'},calls=[];
  let state={ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:false,error:''};
  driver.betterLaunchLogoState=async()=>({...state});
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
  assert.equal(calls.length,1);
});

test('BetterLaunch retry does not reassign a saved logo when Chrome still has its file but the dialog is late',async()=>{
  const driver=driverFixture();let assignments=0,assetReads=0;
  driver.betterLaunchLogoState=async()=>({ok:true,dialogVisible:false,previewVisible:false,confirmVisible:false,logoApplied:false,files:[{name:'product-mark.png',size:5}]});
  driver.waitBetterLaunchLogoReady=async()=>({dialogVisible:true,previewVisible:true,confirmVisible:true});
  driver.evaluate=async()=>{assignments++;return{ok:true};};
  const result=await driver.execute({op:'upload',target:'id=logo-upload',fieldId:'logo',valueSource:'client',siteAction:'betterlaunch-logo-upload'},
    {assetId:'saved-product-logo'}, {context:{tabId:1},result:{type:'file'}},async()=>{assetReads++;return{name:'product-mark.png',type:'image/png',data:'aGVsbG8='};});
  assert.equal(result.alreadyPending,true);
  assert.equal(assignments,0,'a retry must not assign a second FileList');
  assert.equal(assetReads,1);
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
