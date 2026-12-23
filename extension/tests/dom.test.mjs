import test from 'node:test';
import assert from 'node:assert/strict';
import {pageTask} from '../src/shared/dom.js';

// Minimal DOM mocks exercise the packaged helper's data/event logic. These do
// not substitute for running the extension against real browser fixtures.
function withDOM(body) {
  const old=new Map();
  const put=(key,value)=>{old.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});};
  const nodes=[]; let focused;
  class Input {
    constructor(id,type='text'){this.id=id;this.name=id;this.type=type;this.tagName='INPUT';this.labels=[];this.placeholder='';this._value='';this._checked=false;this._files=[];this.isConnected=true;this.events=[];nodes.push(this);}
    get value(){return this._value;} set value(v){this._value=v;}
    get checked(){return this._checked;} set checked(v){this._checked=v;}
    get files(){return this._files;} set files(v){this._files=v;}
    getAttribute(n){return this[n]??null;} getBoundingClientRect(){return{x:0,y:0,width:100,height:30};}
    scrollIntoView(){focused=this;} focus(){focused=this;} select(){} contains(n){for(let node=n;node;node=node.parentElement)if(node===this)return true;return false;}
    dispatchEvent(event){this.events.push(event.type);this.onEvent?.(event);return true;}
    click(){this.clicks=(this.clicks||0)+1;}
    closest(q){return q==='form'?this.form||null:q==='select'?this.parentSelect||null:q==='[role="option"]'&&this.role==='option'?this:null;}
  }
  class Textarea extends Input {constructor(id){super(id,'textarea');this.tagName='TEXTAREA';}}
  class Select extends Input {constructor(id,options){super(id,'select-one');this.tagName='SELECT';this.options=options;this.multiple=false;for(const o of options)o.parentSelect=this;}
    get selectedOptions(){return this.options.filter(o=>o.selected);}get value(){return this.selectedOptions[0]?.value||'';}set value(value){for(const o of this.options)o.selected=o.value===value;}}
  class Transfer {
    constructor(){this.items={add:f=>this._files.push(f)};this._files=[];} get files(){return this._files;}
  }
  const document={
    readyState:'complete',title:'Test form',body:{innerText:'Product form'},
    get activeElement(){return focused;},
    querySelectorAll(q){if(['*','[id]','[name]'].includes(q))return nodes;if(q==='input[type="password"]')return nodes.filter(n=>n.type==='password');if(q==='label')return nodes.filter(n=>n.tagName==='LABEL');if(q==='input[type="checkbox"],[role="checkbox"],[role="switch"],button[aria-checked],button[aria-pressed],button[data-state="checked"],button[data-state="unchecked"]')return nodes.filter(n=>n.type==='checkbox'||['checkbox','switch'].includes(n.role)||n.tagName==='BUTTON'&&(n['aria-checked']!==undefined||n['aria-pressed']!==undefined||['checked','unchecked'].includes(n['data-state'])));if(q.startsWith('#'))return nodes.filter(n=>n.id===q.slice(1));return[];},
    querySelector(q){return this.querySelectorAll(q)[0]||null;},getElementById(id){return nodes.find(n=>n.id===id)||null;},
    elementFromPoint(){return focused||nodes[0];},
    evaluate(q){const found=nodes.filter(n=>q===`//*[@id="${n.id}"]`);return{snapshotLength:found.length,snapshotItem:i=>found[i]};}
  };
  for(const [k,v] of Object.entries({document,HTMLInputElement:Input,HTMLTextAreaElement:Textarea,HTMLSelectElement:Select,DataTransfer:Transfer,
    Node:{ELEMENT_NODE:1},XPathResult:{ORDERED_NODE_SNAPSHOT_TYPE:7},InputEvent:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}},
    Event:class{constructor(type,opts){this.type=type;Object.assign(this,opts);}},getComputedStyle:()=>({display:'block',visibility:'visible'}),location:{href:'https://example.test/form'}}))put(k,v);
  try{return body({Input,Textarea,Select,nodes,document});}
  finally{for(const[key,desc]of old){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];}}
}

test('ID and name locators find the exact element without executing the locator',()=>withDOM(({Input})=>{
  new Input('first'); const name=new Input('name');
  assert.equal(pageTask({mode:'resolve',target:'id=name',scroll:true}).label,'name');
  assert.equal(pageTask({mode:'resolve',target:'name=name',scroll:true}).found,true);
  assert.equal(pageTask({mode:'resolve',target:'id=missing'}).found,false);
  assert.equal(name._value,'');
}));

test('TinyLaunch maker handle can be read to resume a manually completed onboarding step',()=>withDOM(({Input})=>{
  const handle=new Input('handle');handle.value='existing-maker';
  assert.deepEqual(pageTask({mode:'readValue',target:'id=handle'}),{ok:true,value:'existing-maker'});
}));

test('a text fill uses the native value setter and dispatches input then change',()=>withDOM(({Input})=>{
  const el=new Input('name');
  const result=pageTask({mode:'fill',target:'id=name',value:'Customer product'});
  assert.equal(result.ok,true);assert.equal(el.value,'Customer product');assert.deepEqual(el.events,['input','change']);
  assert.equal(pageTask({mode:'verifyValue',target:'id=name',value:'Customer product'}).ok,true);
}));

test('site reset of a controlled input is detected',()=>withDOM(({Input})=>{
  const el=new Input('name');el.onEvent=e=>{if(e.type==='input')el.value='';};
  assert.equal(pageTask({mode:'fill',target:'id=name',value:'Customer product'}).ok,false);
}));

test('URL fields accept browser-added https prefixes and normalized trailing slashes',()=>withDOM(({Input})=>{
  const el=new Input('website','url');el.value='https://tinystartups.com/';
  assert.equal(pageTask({mode:'verifyValue',target:'id=website',value:'tinystartups.com',type:'url'}).ok,true);
  assert.equal(pageTask({mode:'verifyValue',target:'id=website',value:'https://tinystartups.com',type:'url'}).ok,true);
  el.value='https://other.test/';
  assert.equal(pageTask({mode:'verifyValue',target:'id=website',value:'tinystartups.com',type:'url'}).ok,false);
}));

test('selectOption requires the actual option label or value',()=>withDOM(({Select})=>{
  const el=new Select('pricing',[{value:'free',textContent:'Free',selected:false},{value:'paid',textContent:'Paid',selected:false}]);
  assert.equal(pageTask({mode:'select',target:'id=pricing',value:'Paid'}).ok,true);
  assert.equal(el.options[1].selected,true);assert.equal(el.options[0].selected,false);
  const missing=pageTask({mode:'select',target:'id=pricing',value:'Invented'});
  assert.equal(missing.ok,false);assert.equal(missing.options.length,2);
}));

test('successive recorded pricing choices retain their own values and each emits change',()=>withDOM(({Select})=>{
  const labels=['Free','Freemium','Free for personal use','Commercial'];
  const el=new Select('licenseCost',labels.map((label,i)=>({value:String(i),textContent:label,selected:false})));
  for(const label of [...labels,'Free']) {
    assert.equal(pageTask({mode:'select',target:'id=licenseCost',value:label}).ok,true);
    assert.equal(pageTask({mode:'verifyValue',target:'id=licenseCost',value:label}).ok,true);
    assert.equal(el.selectedOptions[0].textContent,label);
  }
  assert.equal(el.events.filter(e=>e==='change').length,5);
}));

test('a native option locator selects its own owning select exactly',()=>withDOM(({Input,Select})=>{
  const free=new Input('free');free.tagName='OPTION';free.value='free';free.textContent='Free';free.selected=false;
  const paid=new Input('paid');paid.tagName='OPTION';paid.value='paid';paid.textContent='Paid';paid.selected=false;
  const el=new Select('pricing',[free,paid]);
  assert.equal(pageTask({mode:'resolve',target:'id=paid'}).nativeOption,true);
  assert.equal(pageTask({mode:'clickOption',target:'id=paid'}).ok,true);
  assert.equal(el.value,'paid');
  assert.equal(pageTask({mode:'verifyOption',target:'id=paid'}).ok,true);
}));

test('login helper fills only one visible sign-in form and excludes a registration button',()=>withDOM(({Input})=>{
  const email=new Input('email','email'),password=new Input('password','password'),button=new Input('login','submit');
  button.value='Sign in';
  const form={querySelectorAll:q=>q==='input[type="password"]'?[password]:q==='input'?[email,password]:[button]};
  email.form=password.form=button.form=form;
  assert.equal(pageTask({mode:'loginForm'}).unambiguous,true);
  const secret='ephemeral-only-password';
  const filled=pageTask({mode:'fillLogin',expectedOrigin:'https://example.test',email:'client@example.test',password:secret});
  assert.equal(filled.ok,true);assert.equal(password.value,secret);assert.equal(JSON.stringify(filled).includes(secret),false);
  button.value='Sign up';
  assert.equal(pageTask({mode:'loginForm'}).unambiguous,false);
  assert.equal(pageTask({mode:'fillLogin',expectedOrigin:'https://example.test',email:'another@example.test',password:'different'}).ok,false);
  assert.equal(password.value,secret);
  button.value='Sign in';form.action='https://other.example.test/login';
  assert.equal(pageTask({mode:'loginForm'}).unambiguous,false,'cross-origin form action cannot receive website credentials');
}));

test('credential entry is rejected before touching DOM after an origin change',()=>withDOM(({Input})=>{
  const password=new Input('password','password');
  location.href='https://accounts.google.com/signin';
  const result=pageTask({mode:'fillLogin',expectedOrigin:'https://example.test',email:'client@example.test',password:'Never enter'});
  assert.equal(result.originBlocked,true);assert.equal(password.value,'');
  assert.equal(pageTask({mode:'loginButton',expectedOrigin:'https://example.test'}).originBlocked,true);
}));

test('checkbox values become a checked state instead of writing an input value',()=>withDOM(({Input})=>{
  const el=new Input('terms','checkbox');
  assert.equal(pageTask({mode:'fill',target:'id=terms',value:'on'}).checked,true);
  assert.equal(el.checked,true);assert.equal(el.value,'');
  assert.equal(pageTask({mode:'fill',target:'id=terms',value:false}).checked,false);
}));

test('semantic boolean labels resolve native checkboxes with changing IDs in both states',()=>withDOM(({Input,nodes})=>{
  const checkbox=new Input('runtime-generated-id','checkbox'),label=new Input('semantic-label');
  label.tagName='LABEL';label.textContent=label.innerText='Has Free Plan';label.control=checkbox;checkbox.labels=[label];nodes.push(label);
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Plan',controlLabel:'Has Free Plan'}),{ok:true,checked:false});
  assert.equal(pageTask({mode:'element',target:'boolean=Has Free Plan'}),label);
  checkbox.checked=true;
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Plan'}),{ok:true,checked:true});
}));

test('semantic boolean labels read ARIA switches, toggle buttons, and a hidden native mirror',()=>withDOM(({Input,nodes})=>{
  const roleSwitch=new Input('switch-id');roleSwitch.role='switch';roleSwitch['aria-checked']='false';roleSwitch.textContent=roleSwitch.innerText='Has Free Trial';
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Trial'}),{ok:true,checked:false});
  roleSwitch['aria-checked']='true';assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Trial'}),{ok:true,checked:true});
  nodes.splice(nodes.indexOf(roleSwitch),1);
  const toggle=new Input('button-id');toggle.tagName='BUTTON';toggle['aria-pressed']='true';toggle.textContent=toggle.innerText='Has Free Trial';
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Trial'}),{ok:true,checked:true});
  nodes.splice(nodes.indexOf(toggle),1);
  const hidden=new Input('hidden-dynamic-id','checkbox'),visible=new Input('visible-switch');
  hidden.getBoundingClientRect=()=>({x:0,y:0,width:1,height:1});
  visible.role='switch';visible['aria-checked']='false';
  const row=new Input('row');row.tagName='DIV';row.textContent='Has Free Trial';hidden.parentElement=visible.parentElement=row;
  nodes.push(row);
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Trial'}),{ok:true,checked:false});
  assert.equal(pageTask({mode:'element',target:'boolean=Has Free Trial'}),visible);
}));

test('semantic boolean lookup fails closed for a missing or ambiguous label',()=>withDOM(({Input})=>{
  assert.equal(pageTask({mode:'booleanState',target:'boolean=Has Free Plan'}).ok,false);
  const a=new Input('a','checkbox'),b=new Input('b','checkbox');
  for(const control of [a,b]){const label=new Input('label-'+control.id);label.tagName='LABEL';label.textContent='Has Free Plan';label.control=control;control.labels=[label];}
  assert.equal(pageTask({mode:'booleanState',target:'boolean=Has Free Plan'}).ok,false);
}));

test('AI Pulse boolean locators are fallback-only and resolve one verified checkbox',()=>withDOM(({Input,nodes})=>{
  const plan=new Input('_R_linpflb_-form-item','checkbox');
  const trial=new Input('_R_15inpflb_-form-item','checkbox');
  let planClicks=0;plan.click=()=>{planClicks++;plan.checked=!plan.checked;};
  trial.checked=true;
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Plan',controlLabel:'Has Free Plan',fallbackTargets:[
    'id=_R_linpflb_-form-item','xpath=//*[@id="_R_linpflb_-form-item"]',
  ]}),{ok:true,checked:false});
  assert.equal(pageTask({mode:'resolve',target:'boolean=Has Free Plan',fallbackTargets:[
    'id=_R_linpflb_-form-item','xpath=//*[@id="_R_linpflb_-form-item"]',
  ]}).matches,1);
  pageTask({mode:'element',target:'boolean=Has Free Plan',fallbackTargets:[
    'id=_R_linpflb_-form-item','xpath=//*[@id="_R_linpflb_-form-item"]',
  ]}).click();
  assert.equal(plan.checked,true,'the first locator wins; the equivalent XPath is not clicked separately');assert.equal(planClicks,1);
  assert.equal(trial.checked,true,'the other checkbox is untouched');
  assert.deepEqual(pageTask({mode:'booleanState',target:'boolean=Has Free Trial',controlLabel:'Has Free Trial',fallbackTargets:[
    'id=_R_15inpflb_-form-item','xpath=//*[@id="_R_15inpflb_-form-item"]',
  ]}),{ok:true,checked:true});
}));

test('fakepath text is rejected by a file input',()=>withDOM(({Input})=>{
  new Input('logo','file');
  assert.equal(pageTask({mode:'fill',target:'id=logo',value:'C:\\fakepath\\old.png'}).ok,false);
}));

test('upload constructs real File bytes and assigns a FileList',()=>withDOM(({Input})=>{
  const el=new Input('logo','file');
  const result=pageTask({mode:'upload',target:'id=logo',files:[{name:'actual.txt',type:'text/plain',data:'aGVsbG8='}]});
  assert.equal(result.ok,true);assert.equal(el.files.length,1);
  assert.equal(el.files[0] instanceof File,true);assert.equal(el.files[0].size,5);assert.equal(el.files[0].name,'actual.txt');
  assert.deepEqual(el.events,['input','change']);
  assert.equal(pageTask({mode:'verifyFiles',target:'id=logo',files:[{name:'actual.txt',size:5}]}).ok,true);
}));

test('upload rejects malformed Base64 before constructing a File',()=>withDOM(({Input})=>{
  new Input('logo','file');
  assert.equal(pageTask({mode:'upload',target:'id=logo',files:[{name:'bad.txt',type:'text/plain',data:'AQ='}]}).ok,false);
}));

test('empty upload explicitly clears previously assigned files',()=>withDOM(({Input})=>{
  const el=new Input('logo','file');el.files=[new File(['x'],'old.txt')];
  assert.equal(pageTask({mode:'upload',target:'id=logo',files:[]}).ok,true);
  assert.equal(el.files.length,0);
}));

test('success needs every configured check and is false without a check',()=>withDOM(()=>{
  assert.equal(pageTask({mode:'success',success:{}}).verified,false);
  assert.equal(pageTask({mode:'success',success:{text:'Product form',urlIncludes:'/form'}}).verified,true);
  assert.equal(pageTask({mode:'success',success:{text:'Published',urlIncludes:'/form'}}).verified,false);
}));

test('known website receipt distinguishes email verification from publication',()=>withDOM(({document})=>{
  document.body.innerText='Thanks for submitting your app! Please check your email to verify your submission.';
  const receipt=pageTask({mode:'receipt'});
  assert.equal(receipt.found,true);assert.equal(receipt.status,'pending_verification');
  assert.equal(receipt.receiptType,'email_verification');
  document.body.innerText='Welcome to a form with no confirmation.';
  assert.equal(pageTask({mode:'receipt'}).found,false);
}));

test('FindASaaS session detection distinguishes its dashboard, login page, and uncertain page states',()=>withDOM(({document})=>{
  const priorQuery=document.querySelectorAll.bind(document),controls=[];
  document.querySelectorAll=selector=>{
    if(selector==='a,button,[role="button"],[role="link"],[role="menuitem"]'||selector==='a,button,[role="button"],[role="link"]')return controls;
    if(selector==='header a,header button,header [role="button"],nav a,nav button,nav [role="button"]')return controls;
    return priorQuery(selector);
  };
  const setUrl=value=>{const url=new URL(value);globalThis.location={href:url.href,origin:url.origin,hostname:url.hostname,pathname:url.pathname};};
  const makeControl=(label,href)=>({tagName:href?'A':'BUTTON',textContent:label,innerText:label,isConnected:true,disabled:false,
    getAttribute(name){return name==='href'?href:null;},getBoundingClientRect(){return{x:0,y:0,width:80,height:20};},closest(){return null;},querySelector(){return null;}});
  setUrl('https://findasaas.com/dashboard');
  controls.push(makeControl('New listing','/dashboard/listings/new'));
  assert.equal(pageTask({mode:'authPageReady'}).ready,true);
  assert.equal(pageTask({mode:'authSessionState'}).status,'authenticated');
  controls.splice(0,controls.length,makeControl('Sign in'));
  setUrl('https://findasaas.com/login');
  assert.equal(pageTask({mode:'authSessionState'}).status,'logged-out');
  controls.length=0;
  setUrl('https://findasaas.com/');
  assert.equal(pageTask({mode:'authSessionState'}).status,'uncertain');
}));

test('React Select probes require the exact matching group input and do not guess another menu',()=>withDOM(({Input,document})=>{
  const input=new Input('react-select-tags-input');
  input.focus=()=>{input.focused=true;};
  document.getElementById=id=>id===input.id?input:null;
  document.querySelector=q=>q==='[id="tags"] input'?null:null;
  const target='xpath=//*[@id="react-select-tags-option-0"]/div/span';
  const state=pageTask({mode:'reactMenuState',target});
  assert.equal(state.hasInput,true);assert.equal(state.open,false);
  assert.equal(pageTask({mode:'reactFocus',target}).focused,true);
  assert.equal(input.focused,true);
  assert.equal(pageTask({mode:'reactFocus',target:'id=another'}).ok,false);
}));

test('React Select recorded tag option falls back only inside its visible listbox',()=>withDOM(({Input,document})=>{
  const input=new Input('react-select-tags-input');
  const option=new Input('react-select-tags-option-0');option.tagName='DIV';option.role='option';option.textContent='SaaS';
  option.querySelector=()=>null;
  const listbox=new Input('react-select-tags-listbox');listbox.tagName='DIV';
  listbox.querySelectorAll=key=>key==='[role="option"]'?[option]:[];
  listbox.querySelector=key=>key==='[id="react-select-tags-option-0"]'?option:null;
  document.getElementById=id=>({[input.id]:input,[option.id]:option,[listbox.id]:listbox})[id]||null;
  document.evaluate=()=>({snapshotLength:0,snapshotItem:()=>null});
  document.elementFromPoint=()=>option;
  const found=pageTask({mode:'resolve',target:'xpath=//*[@id="react-select-tags-option-0"]/div/span'});
  assert.equal(found.found,true);assert.equal(found.ariaOption,true);assert.equal(found.optionLabel,'SaaS');
  const unrelated=pageTask({mode:'resolve',target:'xpath=//*[@id="react-select-creator-option-0"]/div/span'});
  assert.equal(unrelated.found,false,'cannot use an option from another menu');
}));

test('numeric pricing tolerates equivalent decimal formatting but rejects empty-as-zero',()=>withDOM(({Input})=>{
  const el=new Input('price','number');
  el.onEvent=e=>{if(e.type==='input'&&el.value!=='')el.value=Number(el.value).toFixed(2);};
  assert.equal(pageTask({mode:'fill',target:'id=price',value:'29'}).ok,true);
  assert.equal(pageTask({mode:'verifyValue',target:'id=price',value:'29.00'}).ok,true);
  el.value='';assert.equal(pageTask({mode:'verifyValue',target:'id=price',value:'0'}).ok,false);
  assert.equal(pageTask({mode:'fill',target:'id=price',value:'0'}).ok,true);
  assert.equal(pageTask({mode:'verifyValue',target:'id=price',value:''}).ok,false);
}));
