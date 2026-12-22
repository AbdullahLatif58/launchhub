import test from 'node:test';
import assert from 'node:assert/strict';
import {googleTask} from '../src/shared/google.js';
import {BrowserDriver} from '../src/shared/browser.js';
import {normalizeSignin} from '../../server/signin.mjs';

const requested='client@example.com', siteOrigin='https://example.test';
const defaultArgs={mode:'inspect',email:requested,siteOrigin};
function element({id='',email='',text='',tag='button',hidden=false,disabled=false,role='',parent=null}={}) {
  return {id,tagName:tag.toUpperCase(),innerText:text,isConnected:true,hidden,disabled,role,parent,
    getAttribute(key){return key==='data-identifier'?email||null:key==='role'?role||null:key==='aria-label'?null:null;},
    closest(selector){if(selector.includes('[hidden]'))return this.hidden?this:null;if(selector==='[aria-disabled="true"]')return null;if(selector==='li')return tag==='li'?this:null;if(selector.includes('button'))return tag==='button'||role==='button'||email?this:parent;return null;},
    contains(child){return child===this||child?.parent===this;},getBoundingClientRect(){return{x:0,y:0,width:100,height:30};},scrollIntoView(){}};
}
function fixture(options,fn) {
  const {url='https://accounts.google.com/v3/signin/accountchooser',body='Choose an account',accounts=[],buttons=[],challenge=[],checkboxes=[],recordedButton=null,hit=null,iframe=false}=options;
  const old=new Map();const set=(k,v)=>{old.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});};
  const win={};win.top=iframe?{}:win;
  const doc={body:{innerText:body},querySelectorAll(sel){
    if(sel.startsWith('input[type="password"]'))return challenge;
    if(sel.startsWith('input[type="checkbox"]'))return checkboxes;
    if(sel.startsWith('[data-identifier]'))return accounts;
    if(sel.startsWith('button,'))return buttons;
    return [];
  },evaluate(){return{singleNodeValue:recordedButton};},elementFromPoint(){return hit || accounts[0] || buttons[0] || null;}};
  set('window',win);set('location',new URL(url));set('document',doc);set('XPathResult',{FIRST_ORDERED_NODE_TYPE:9});set('getComputedStyle',el=>({display:el.hidden?'none':'block',visibility:'visible'}));
  try{return fn();}finally{for(const[k,v]of old){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}
}

test('Google form requires the selected email, never a Google password',()=>{
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:false,method:'google'}),/email/i);
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:true,method:'google',email:''}),/email/i);
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:false,method:'google',email:requested,password:'secret'}));
  assert.deepEqual(normalizeSignin({alreadyLoggedIn:false,method:'google',email:' client@example.com '}),{alreadyLoggedIn:false,method:'google',email:requested});
});
test('account chooser matches the exact email, independent of list position',()=>{
  const wrong=element({email:'other@example.com',text:'Other User\nother@example.com'}),right=element({email:requested,text:'Client\n'+requested});
  fixture({accounts:[wrong,right],hit:right},()=>{
    assert.deepEqual(googleTask(defaultArgs),{kind:'account'});
    assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'account'}),right);
  });
});
test('Google exact match also supports visible account-row text and case differences',()=>{
  const right=element({text:'Client\nCLIENT@EXAMPLE.COM'});
  fixture({accounts:[right]},()=>assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'account'}),right));
});
test('missing, partial, disabled, hidden and ambiguous Google accounts are not clicked',()=>{
  const duplicate=element({email:requested,text:requested});
  for(const accounts of [[element({email:'other@example.com'})],[element({email:'client@example.com.evil.test'})],[element({email:requested,hidden:true})],[element({email:requested,disabled:true})],[duplicate,element({email:requested,text:requested})]]){
    fixture({accounts},()=>{assert.equal(googleTask(defaultArgs).kind,'manual');assert.equal(googleTask({...defaultArgs,mode:'element'}),null);});
  }
});
test('Google account chooser rejects a different origin, an iframe, and blocked security checks',()=>{
  const right=element({email:requested,text:requested});
  for(const config of [{url:'https://accounts.google.com.evil.test/v3/signin/accountchooser'},{iframe:true},{url:'https://accounts.google.com/v3/signin/challenge/pwd'},{challenge:[element()]},{body:'Choose an account. Verify it is you.'},{url:'https://accounts.google.com/v3/signin/accountchooser?scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fdrive'}])
    fixture({...config,accounts:[right]},()=>assert.equal(googleTask(defaultArgs).kind,'manual'));
});
const basicBody='Sign in to example.test '+requested+' Google will share your name and email address.';
const continueButton=element({text:'Continue'});
const confirmation={url:'https://accounts.google.com/o/oauth2/consent?scope=openid%20email%20profile',body:basicBody,buttons:[continueButton],recordedButton:continueButton};
test('new-site Continue uses the verified unique confirmation button',()=>{
  fixture(confirmation,()=>{
    assert.deepEqual(googleTask(defaultArgs),{kind:'continue'});
    assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'continue'}),continueButton);
    assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'account'}),null);
  });
});
test('basic sign-in Continue can use the explicit button label when the XPath changes',()=>{
  fixture({...confirmation,recordedButton:null,url:'https://accounts.google.com/o/oauth2/consent'},()=>assert.equal(googleTask(defaultArgs).kind,'continue'));
});
test('verified basic Google sign-in proceeds when the consent screen has no Continue action',()=>{
  fixture({...confirmation,buttons:[],recordedButton:null},()=>{
    assert.deepEqual(googleTask(defaultArgs),{kind:'continue-absent'});
    assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'continue-absent'}),null);
  });
});
test('Continue is blocked for wrong account/site, expanded scope, missing basic evidence or ambiguous buttons',()=>{
  for(const override of [{body:basicBody.replace(requested,'other@example.com')},{body:basicBody.replace('example.test','unrelated.test')},{body:basicBody.replace('example.test','example.test.evil.test')},{body:basicBody+' Access your Google Drive.'},{checkboxes:[element()]},{body:'Sign in to example.test '+requested,url:'https://accounts.google.com/o/oauth2/consent'},{url:'https://accounts.google.com/o/oauth2/consent?scope=openid%20https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fgmail.readonly'},{buttons:[continueButton,element({text:'Continue'})]}])
    fixture({...confirmation,...override},()=>{assert.equal(googleTask(defaultArgs).kind,'manual');assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'continue'}),null);});
});
test('Google element is revalidated for the stage and must not be covered',()=>{
  const right=element({email:requested,text:requested});
  fixture({accounts:[right],hit:element({text:'overlay'})},()=>assert.equal(googleTask({...defaultArgs,mode:'element',expectedKind:'account'}),null));
});
test('browser helper only inspects an owned Google tab; no unrelated tab or ambiguous popup',async()=>{
  const tabs=new Map([[1,{url:siteOrigin}],[2,{url:'https://accounts.google.com/v3/signin/accountchooser'}],[3,{url:'https://accounts.google.com/v3/signin/accountchooser'}]]);
  const driver=new BrowserDriver({tabs:{get:async id=>tabs.get(id)}});driver.configure({origin:siteOrigin,steps:[]},{tabIds:[1],tabId:1});
  let calls=[];driver.googleEvaluate=async(id,payload)=>{calls.push({id,payload});return{kind:'account'};};
  assert.equal(await driver.inspectGoogle(requested),null);assert.equal(calls.length,0);
  driver.owned.add(2);assert.deepEqual(await driver.inspectGoogle(requested),{tabId:2,kind:'account'});assert.equal(calls[0].id,2);
  driver.owned.add(3);assert.equal(await driver.inspectGoogle(requested),null);assert.equal(calls.length,1);
  driver.origins.add('https://accounts.google.com');assert.equal(driver.allowed('https://accounts.google.com/signin'),false);
});
test('Google click uses a revalidated element and one trusted press/release, not the recorded XPath',async()=>{
  const calls=[];const driver=new BrowserDriver({tabs:{get:async()=>({url:'https://accounts.google.com/v3/signin/accountchooser'})},debugger:{sendCommand:async(_source,method,params)=>{calls.push({method,params});return method==='DOM.getContentQuads'?{quads:[[0,0,100,0,100,30,0,30]]}:{};}}});
  driver.owned.add(2);driver.googleEvaluate=async(id,payload,byValue)=>{assert.equal(id,2);assert.equal(payload.email,requested);assert.equal(payload.expectedKind,'account');assert.equal(byValue,false);return{objectId:'verified-account'};};
  assert.equal(await driver.clickGoogle({tabId:2,kind:'account'},requested),true);
  assert.deepEqual(calls.filter(x=>x.method==='Input.dispatchMouseEvent').map(x=>x.params.type),['mouseMoved','mousePressed','mouseReleased']);
});

test('FindASaaS account chooser matches the requested account and names the destination',()=>{
  const right=element({email:requested,text:'Client\n'+requested}),wrong=element({email:'other@example.test'});
  const p={...defaultArgs,siteOrigin:'https://findasaas.com'};
  fixture({accounts:[wrong,right],hit:right,body:'Choose an account to continue to findasaas.com'},()=>assert.equal(googleTask({...p,mode:'element',expectedKind:'account'}),right));
  fixture({accounts:[right],body:'Choose an account to continue to unrelated.test'},()=>assert.equal(googleTask(p).kind,'manual'));
});
test('FindASaaS screenshot-style basic Continue recognizes split identity permission labels',()=>{
  const p={...defaultArgs,siteOrigin:'https://findasaas.com'};
  const body=`Sign in to findasaas.com ${requested} Google will allow findasaas.com to access this info about you Client Name and profile picture ${requested} Email address Review findasaas.com's privacy policy and Terms of Service`;
  fixture({...confirmation,body,url:'https://accounts.google.com/signin/oauth/id'},()=>assert.equal(googleTask(p).kind,'continue'));
  fixture({...confirmation,body:body+' Access your Google Drive.',url:'https://accounts.google.com/signin/oauth/id'},()=>assert.equal(googleTask(p).kind,'manual'));
});
test('first-time permission is explicit, normalized and never granted by the already-signed-in option',()=>{
  assert.equal(normalizeSignin({alreadyLoggedIn:false,method:'google',email:requested,firstTime:true}).firstTime,true);
  assert.equal(normalizeSignin({alreadyLoggedIn:true,method:'google',email:requested,firstTime:true}).firstTime,false);
  assert.equal(normalizeSignin({alreadyLoggedIn:false,method:'google',email:requested,firstTime:false}).firstTime,false);
  assert.throws(()=>normalizeSignin({alreadyLoggedIn:false,method:'google',email:requested,firstTime:'true'}));
});

test('NoonLaunch chooser accepts explicit site URL and never chooses a different email',()=>{
  const right=element({email:requested,text:requested}),wrong=element({email:'wrong@example.com',text:'wrong@example.com'});const p={...defaultArgs,siteOrigin:'https://noonlaunch.com'};
  fixture({accounts:[wrong,right],hit:right,body:'Choose an account to continue to https://noonlaunch.com'},()=>assert.equal(googleTask({...p,mode:'element',expectedKind:'account'}),right));
  fixture({accounts:[wrong],body:'Choose an account to continue to noonlaunch.com'},()=>assert.equal(googleTask(p).kind,'manual'));
});
test('NoonLaunch branded OAuth destination requires exact verified callback origin',()=>{
  const right=element({email:requested,text:requested});const p={...defaultArgs,siteOrigin:'https://noonlaunch.com'};const body='Choose an account to continue to NoonLaunch';
  fixture({accounts:[right],body,url:'https://accounts.google.com/v3/signin/accountchooser?redirect_uri=https%3A%2F%2Fnoonlaunch.com%2Fcallback'},()=>assert.equal(googleTask(p).kind,'account'));
  fixture({accounts:[right],body,url:'https://accounts.google.com/v3/signin/accountchooser?redirect_uri=https%3A%2F%2Fevil.test%2Fcallback'},()=>assert.equal(googleTask(p).kind,'manual'));
});
