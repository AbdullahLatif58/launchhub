import {
 SIDEPROJECTORS_LISTING_PURPOSES,
 SIDEPROJECTORS_PROJECT_TYPES,
 TRYLAUNCH_LAUNCH_TYPES,
} from '../../../src/config/platform-product-fields/index.mjs';
import {createHash} from 'node:crypto';

const options = labels => (Array.isArray(labels)?labels:labels.split('|')).map(label=>({label,value:label}));
export const BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT='xpath=/html/body/main/div/div[3]/div[2]/div/div/form/button';
export function stripBetterLaunchOriginalSubmit(source){
 return String(source||'').split(/\r?\n/).filter(line=>{
  const match=line.match(/^\s*uiv\.page\.click\(\s*(['"])(.*?)\1\s*\);\s*$/);
  return !match||match[2]!==BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT;
 }).join('\n');
}
const field = (id,label,type='text',extra={}) => ({id,label,type,required:true,...extra});
const optional = (id,label,type='text',extra={}) => field(id,label,type,{required:false,...extra});
const dropdown = (id,label,labels,extra={}) => field(id,label,'select',{widget:'dropdown',options:options(labels),...extra});
const multi = (id,label,labels,maxItems,extra={}) => field(id,label,'list',{widget:'multiselect',options:options(labels),maxItems,...extra});
const list = (id,label,maxItems,extra={})=>field(id,label,'list',{maxItems,help:'Enter exact website option labels, one per row.',...extra});
const logo = (required=true)=>field('logo','Logo','file',{multiple:false,required});
const url = (type='url')=>field('website','Website URL',type);
const next='role=button:Next|Continue';
const by=(type,id,target,extra={})=>({op:type,fieldId:id,target,valueSource:'client',...extra});
const fill=(id,target='id='+id)=>by('fill',id,target);
const upload=(id,target)=>by('upload',id,target);
const native=(id,target)=>by('select',id,target);
const check=(id,target)=>by('setBoolean',id,target);
const pick=(id,target,choice={})=>by('chooseOptions',id,target,{choice});
const click=(target,extra={})=>({op:'click',target,...extra});
const wait=(target,milliseconds=30000)=>({op:'wait',target,milliseconds});
const publish=(target,receiptTarget)=>click(target,{siteAction:'confirmed-submit',receiptTarget});
const review=(target,reason)=>({op:'wait',target,siteAction:'website-review',reason});
const targetReceipt='platform=receipt';
export const BETTERLAUNCH_LOGIN_BUTTON_XPATH='xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button';
const BETTERLAUNCH_LOGIN_BUTTON_COMMAND=`uiv.page.click('${BETTERLAUNCH_LOGIN_BUTTON_XPATH}');`;
const BETTERLAUNCH_SKIPPED_LOGO_WAIT='Automatically skipped the obsolete BetterLaunch logo form wait.';
const tryCategories='Productivity|Engineering & Development|Design & Creative|Finance|Social & Community|Marketing & Sales|Health & Fitness|Travel|Platforms|Product add-ons|AI Agents|Web3|LLMs|Physical Products|Voice AI Tools|Ecommerce|No-code Platforms|Data analysis tools';
const tryLanguages='English|Spanish|French|German|Italian|Portuguese|Dutch|Russian|Chinese|Japanese|Korean|Arabic|Hindi|Turkish|Polish|Swedish|Danish|Finnish|Norwegian|Czech|Thai|Vietnamese|Indonesian|Malay|Hebrew|Ukrainian|Greek|Romanian|Hungarian|Bulgarian';
const openCategories='APIs & Integrations|AR/VR|Artificial Intelligence|Blockchain & Crypto|Business Analytics|CMS & No-Code|Data Science & Analytics|Databases|Design Tools|Developer Tools|DevOps & Cloud|E-commerce|Education Tech|Finance & FinTech|Gaming Tech|Graphics & Illustration|Green Tech|Hardware|Health Tech|Internet of Things (IoT)|Machine Learning|Marketing Tools|Mobile Development|Natural Language Processing|Open Source|Platforms|Productivity|Prototyping|Robotics|SaaS|Sales Tools';
const tinyCategories='Finance & FinTech|HR & Recruitment|Marketing & Sales|Startup & Small Business|Education & Learning|Health & Wellness|Home & Living|Productivity|E-commerce|Logistics & Delivery|Retail Tech|Design & Art|Gaming|Music & Audio|Video & Content Creation|AI & Machine Learning|Developer Tools|SaaS & Tools|Social Media|Travel & Tourism|Community & Networking|Side Projects & Hacks|Real Estate & PropTech|Legal & Compliance|Healthcare & MedTech|DIY & Makers|Mobility & Transportation|Beta & Early Access|Web3 & Blockchain|Nonprofit Tools';
const startupCategories='AI & ML|Analytics|Design|Developer Tools|DevOps|E-Commerce|Education|Finance|Gaming|Health|HR Tech|Marketing|Productivity|Social|Other';

export const submissionPlatforms = [
 {
   id:'betterlaunch',
  name:'BetterLaunch',
  origin:'https://www.betterlaunch.co',
  path:'/dashboard/products',

  ready:'betterlaunch=products',openLogin:'betterlaunch=login-entry',google:'betterlaunch=google-signup',
  signup:'/sign-up',
  loginEntry:{id:'betterlaunch-login-entry',op:'click',target:BETTERLAUNCH_LOGIN_BUTTON_XPATH,recordedTarget:BETTERLAUNCH_LOGIN_BUTTON_XPATH,fallbackTargets:['betterlaunch=login-entry'],siteAction:'betterlaunch-login-entry',recordedCommand:BETTERLAUNCH_LOGIN_BUTTON_COMMAND},

  fields:[url(),logo(false)],

  steps:[
    {id:'betterlaunch-s5',...click('betterlaunch=submit-product',{siteAction:'betterlaunch-open-form'})},

    {id:'betterlaunch-s6',...fill('website',
      'xpath=/html/body/main/div/div/form/div/div/div/div/input'),
    },

    {id:'betterlaunch-s7',op:'wait', milliseconds:5000},

    {id:'betterlaunch-s8',...click('xpath=/html/body/main/div/div/form/div/div/div/div/button/span')},

    {id:'betterlaunch-s9',op:'wait', milliseconds:30000},

    {id:'betterlaunch-logo-upload',...upload('logo','id=logo-upload'),siteAction:'betterlaunch-logo-upload'},
    {op:'log',id:'betterlaunch-s10',message:BETTERLAUNCH_SKIPPED_LOGO_WAIT},

    {id:'betterlaunch-s11',...click('xpath=/html/body/main/div/div/form/div[2]/div/button')},

    {id:'betterlaunch-s12',op:'wait', milliseconds:5000},

    {id:'betterlaunch-s13',...click("xpath=//button[contains(normalize-space(.),'Earliest open free slot')]")},

    {id:'betterlaunch-s14',op:'wait', milliseconds:5000},

    {id:'betterlaunch-s15',...click("xpath=//button[normalize-space(.)='Launch for free']")},

    {id:'betterlaunch-s16',...publish(BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT,targetReceipt)},
  ],
 },
 {
  id:'trylaunch', name:'TryLaunch', origin:'https://trylaunch.ai', path:'/submit',
  ready:'any=role=heading:Basic Information||role=heading:Media & Assets||role=heading:Product Details||role=heading:Choose Your Plan||role=heading:Review & Submit',
  signup:'/auth?mode=signup',openLogin:'platform=login',
  fields:[
   dropdown('submissionType','Launch type',TRYLAUNCH_LAUNCH_TYPES),field('name','Product name'),field('tagline','Tagline'),url(),
   optional('twitterHandle','X (Twitter) handle'),field('logo','Product icon','file',{multiple:false}),field('cover','Hero image','file',{multiple:false}),
   optional('screenshots','Screenshots','file',{multiple:true,maxItems:6,help:'The website asks for 3–6 images.'}),optional('demoVideo','Demo video URL','url'),
   field('description','Description','textarea'),multi('categories','Categories',tryCategories,3),multi('platforms','Platforms','Web|iOS|Android|Hardware',4),
   list('tags','Tags',5,{required:false}),optional('slug','URL slug'),optional('couponCode','Discount coupon code','text',{validation:{maxLength:50}}),
   optional('couponDescription','Discount description','text',{validation:{maxLength:200}}),list('buildStack','Build stack',10,{required:false}),
   multi('languages','App languages',tryLanguages,5,{required:false}),
   dropdown('plan','Launch plan','Free|Launch Lite|Launch Pro',{defaultValue:'Free'}),
  ],
  steps:[
   pick('submissionType','role=heading:Basic Information',{kind:'card'}),fill('name'),fill('tagline'),fill('website','id=url'),fill('twitterHandle'),
   click(next),wait('role=heading:Media & Assets'),
   upload('logo','upload=Product Icon'),upload('cover','upload=Hero Image'),upload('screenshots','upload=Screenshots (3-6 images)'),
   fill('demoVideo','input=https://youtube.com/watch?v=...|Demo Video URL (Optional)'),
   click(next),wait('role=heading:Product Details'),fill('description'),
   pick('categories','input=Categories',{kind:'within'}),pick('platforms','input=Platforms',{kind:'within'}),
   pick('tags','input=Search tags, e.g. SEO',{search:true}),fill('slug'),fill('couponCode'),fill('couponDescription'),
   pick('buildStack','input=Search tech, e.g. Next.js, Supabase',{search:true,allowCustom:true}),pick('languages','input=Languages',{kind:'within'}),
   click(next),wait('role=heading:Choose Your Plan'),
   pick('plan','role=heading:Choose Your Plan',{kind:'card'}),{...click(next),paidChoice:'plan'},wait('role=heading:Review & Submit'),
   publish('role=button:Submit to Launch','any=platform=try-receipt||platform=receipt'),
  ],
 },
 {
  id:'tinylaunch', name:'TinyLaunch', origin:'https://www.tinylaunch.com', path:'/dashboard/products/new',
  ready:'any=id=url||id=handle||role=link:Create New Product',
  fields:[
   optional('handle','Maker handle','text',{help:'Required by TinyLaunch when creating a maker profile.'}),url('text'),field('name','Product name'),field('tagline','Tagline'),logo(),
   optional('screenshots','Screenshots','file',{multiple:true,maxFileBytes:500000,help:'TinyLaunch allows up to 500 KB per screenshot.'}),field('description','Description','textarea'),
   dropdown('category','Category',tinyCategories),optional('youtube','YouTube video URL','url'),
   field('terms','I accept TinyLaunch’s submission terms','boolean',{mustAccept:true}),
   optional('schedule','Schedule the launch','boolean'),
   optional('launchDate','Launch date as shown on TinyLaunch','text',{visibleWhen:{fieldId:'schedule',equals:true}}),
   dropdown('tier','Launch tier','Free|Premium',{required:false,visibleWhen:{fieldId:'schedule',equals:true}}),
  ],
  steps:[
   {op:'wait',target:'any=id=url||id=handle||role=link:Create New Product',siteAction:'tiny-onboarding',fieldId:'handle',valueSource:'client'},
   fill('website','id=url'),fill('name'),fill('tagline'),upload('logo','id=logo'),upload('screenshots','id=screenshots'),
   fill('description','any=css=#description[contenteditable="true"]||css=[aria-label="Description"][contenteditable="true"]||input=Description||css=main .CodeMirror textarea||css=main [contenteditable="true"]'),
   native('category','id=categoryId'),fill('youtube','input=YouTube video URL|https://youtu.be/...'),check('terms','id=terms'),
   publish('role=button:Create Product','platform=tiny-product-created'),
   {op:'click',target:'platform=tiny-launch-config',when:'schedule'},
   {...pick('launchDate','role=heading:Choose a Launch Date',{kind:'tiny-date',navigation:true}),when:'schedule'},
   {...pick('tier','css=#configure-launch',{kind:'tier'}),when:'schedule'},
   {...click('css=#configure-launch button[type="submit"]'),when:'schedule',paidChoice:'tier'},
   {...publish('role=button:Confirm launch|Schedule launch|Confirm|Schedule','platform=tiny-launch-created'),when:'schedule'},
  ],
 },
 {
  id:'openhunts',name:'OpenHunts',origin:'https://openhunts.com',path:'/projects/submit',
  ready:'any=id=url-analyzer-input||input=Project Name',signup:'/sign-up',openLogin:'xpath=/html/body/div[2]/div/main/div/div/div/div/div/div[2]/form/button',methods:['google','email-password'],
  fields:[
   url(),field('name','Project name'),field('tagline','Tagline'),field('description','Description','textarea'),
   multi('categories','Categories',openCategories,3),multi('platforms','Platforms','Web|Mobile|Desktop|API|Other',5),
   dropdown('pricing','Pricing','Free|Freemium|Paid'),optional('twitter','Twitter / X URL','url'),optional('github','GitHub URL','url'),
  ],
  steps:[
   fill('website','id=url-analyzer-input'),click('role=button:Analyze|Analyze URL|Analyze Website|Autofill|Get project info'),
   wait('input=Project Name'),fill('name','input=Project Name'),fill('tagline','input=Tagline'),
   fill('description','any=input=Description||css=main [contenteditable="true"]'),
   {...pick('categories','openhunts=categories',{kind:'openhunts-category'}),siteAction:'openhunts-categories'},
   {...pick('platforms','openhunts=platforms',{kind:'openhunts-platform'}),siteAction:'openhunts-platforms'},
   {...pick('pricing','openhunts=pricing',{kind:'openhunts-pricing'}),siteAction:'openhunts-pricing'},
   {op:'wait',target:'openhunts=validated-next',milliseconds:30000,siteAction:'openhunts-verify-details'},
   fill('twitter','input=Twitter / X|https://x.com/username'),fill('github','input=GitHub|https://github.com/username'),
   click('openhunts=advance-scheduling',{siteAction:'openhunts-advance-scheduling'}),
   click('openhunts=free-week-trigger',{siteAction:'free-slot-scan'}),
   publish('xpath=/html/body/div[2]/div/main/div/form/div/div[2]/div/div[3]/button[2]',targetReceipt),
  ],
 },
 {
  id:'tinystartups',name:'Tiny Startups',origin:'https://www.tinystartups.com',path:'/submit',
  ready:'platform=tinystartups-session',openLogin:'platform=login',
  fields:[
   url('text'),field('name','Name'),field('tagline','Tagline','textarea',{validation:{maxLength:200}}),
   dropdown('category','Category',startupCategories),
   optional('feature1','What sets it apart (first entry)'),optional('feature2','What sets it apart (second entry)'),optional('feature3','What sets it apart (third entry)'),
   optional('description','A longer description','textarea',{validation:{maxLength:500}}),field('email','Your email','email'),
  ],
  steps:[
   fill('website','input=Your startup’s URL|yourstartup.com'),click(next),
   fill('name','input=Name'),fill('tagline','input=Tagline'),pick('category','input=Category',{kind:'within'}),
   fill('feature1','input=e.g. Works offline'),fill('feature2','input=e.g. No account needed'),fill('feature3','input=e.g. Exports to Figma'),
   fill('description','input=A longer description|A paragraph for the listing page. Who it is for, what it replaces, why you built it.'),
   fill('email','input=Your email|Email'),
   publish('role=button:Submit|Submit startup|Submit for review|Launch now',targetReceipt),
  ],
 },
 {
  id:'sideprojectors',name:'SideProjectors',origin:'https://www.sideprojectors.com',path:'/submit/type',
  ready:'platform=side-type',openLogin:'platform=login',
  fields:[
   dropdown('projectPurpose','Listing purpose',SIDEPROJECTORS_LISTING_PURPOSES),
   dropdown('projectType','Project type',SIDEPROJECTORS_PROJECT_TYPES),
   field('name','Project name'),field('tagline','Project pitch'),optional('website','Project homepage','url'),
   field('description','Project description','textarea'),list('markets','Markets',5),
   optional('screenshots','Project screenshots','file',{multiple:true}),
   ...['languages','frameworks','libraries','databases','hosting','services'].map(key=>list(key,key[0].toUpperCase()+key.slice(1),10,{required:false})),
   optional('otherTech','Other tools or technologies','textarea'),
  ],
  steps:[
   pick('projectPurpose','platform=side-type',{kind:'side-purpose',navigation:true}),
   click('role=button:Start a submission from scratch'),
   fill('name','platform=side-name'),native('projectType','platform=side-project-type'),fill('tagline','platform=side-tagline'),fill('website','platform=side-homepage'),
   fill('description','css=#description [contenteditable="true"]'),
   pick('markets','platform=side-markets',{open:true,search:true}), click(next),
   upload('screenshots','upload=Upload screenshots of your project'),click(next),
   ...[
    ['languages','JavaScript, Python, PHP...'],['frameworks','React, Laravel, Next.js...'],
    ['libraries','Tailwind, jQuery, Prisma...'],['databases','PostgreSQL, MongoDB, Redis...'],
    ['hosting','AWS, Vercel, Docker...'],['services','Stripe, OpenAI, Twilio...'],
   ].map(([id,placeholder])=>pick(id,'input='+placeholder,{kind:'side-tech',open:true,search:true})),
   fill('otherTech','input=List any other tools, platforms, or technologies not covered above...'),click(next),
   review('any=role=heading:Metrics||role=heading:Cofounder details||role=heading:Confirm & submit||role=button:Next','Review the remaining metrics, cofounder and confirmation stages in SideProjectors.'),

  ],
 },
];

export function configureSubmissionPlatform(recipe,spec) {
 const address=spec.origin+spec.path;
 const fields=spec.fields.map(f=>({...f,...(['name','website','description','tagline','logo','cover','screenshots','email','metaTitle','metaDescription'].includes(f.id)?{productKey:f.id}:{})}));
 const methods=spec.methods||['google'];
 const probe={op:'goto',url:address};
 const auth={...(spec.id==='betterlaunch'?{id:'betterlaunch-s2'}:{}),op:'auth',siteAction:'platform-auth',target:spec.google||'platform=google',authBlockId:spec.id+'-oauth',authAfterTarget:spec.ready,
  auth:{probe:address,ready:spec.ready,google:spec.google||'platform=google',...(spec.openLogin?{openLogin:spec.openLogin}:{}),...(spec.signup?{signup:spec.origin+spec.signup}:{})}};
 const checks=['account','continue'].map((kind,index)=>({...(spec.id==='betterlaunch'?{id:`betterlaunch-s${index+3}`} : {}),op:'auth',target:'google='+kind,siteAction:'platform-auth-check',authAfterTarget:spec.ready}));
 const authIndex=spec.loginEntry?2:1,authSequence=[...(spec.loginEntry?[spec.loginEntry]:[]),auth,...checks];
 const steps=[probe,...authSequence,...spec.steps].map((step,index)=>({
  id:spec.id+'-s'+(index+1),line:index+1,phase:index<authIndex+3?'authentication':'submission',...step,
  ...(step.fieldId&&fields.find(f=>f.id===step.fieldId)?.required===false&&step.siteAction!=='tiny-onboarding'?{optional:true}:{}),
 }));
 Object.assign(recipe,{name:spec.name,origin:spec.origin,startUrl:address,steps,fields,formProfile:spec.id+'-submission',
  signinMethods:methods,signinRequired:true,allowedOrigins:[spec.origin,spec.origin.includes('www.')?spec.origin.replace('www.',''):spec.origin.replace('://','://www.')],
  authBlocks:[{id:spec.id+'-oauth',entryStepIds:[steps[authIndex].id],authStepIds:steps.slice(authIndex+1,authIndex+3).map(s=>s.id),afterStepId:steps[authIndex+3].id,afterTarget:spec.ready}],
  submissionPlatform:true});
 if(spec.id==='betterlaunch'){
  recipe.betterLaunchWorkflowV2=true;
  recipe.betterLaunchWorkflowV224=true;
  recipe.executionChecksum=createHash('sha256').update(JSON.stringify(recipe.steps)).digest('hex');
 }
 recipe.revision++;
}

/** Upgrade the existing BetterLaunch recipe by stable step identity, preserving every other action. */
export function fixBetterLaunchWorkflow(recipe) {
 if(!recipe||recipe.betterLaunchWorkflowV2||recipe.formProfile!=='betterlaunch-submission'||new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()!=='betterlaunch.co')return false;
 const spec=submissionPlatforms.find(item=>item.id==='betterlaunch'),steps=recipe.steps||[];
 const auth=steps.find(step=>step.id==='betterlaunch-s2'&&step.op==='auth'&&step.siteAction==='platform-auth');
 const openForm=steps.find(step=>step.id==='betterlaunch-s5'&&step.op==='click');
 const originalLogoInsertionPoint=steps.find(step=>step.id==='betterlaunch-s10');
 const originalFinalSubmit=steps.find(step=>step.id==='betterlaunch-s17'&&step.op==='click'&&step.target===BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT);
 if(!auth||!openForm||!originalLogoInsertionPoint||!originalFinalSubmit||steps.filter(step=>step.id==='betterlaunch-s17').length!==1)return false;
 const loginEntry={...structuredClone(spec.loginEntry),id:'betterlaunch-login-entry'};
 const logoSteps=spec.steps.filter(step=>step.siteAction==='betterlaunch-logo-upload'||step.id==='betterlaunch-s10').map(step=>structuredClone(step));
 if(logoSteps.length!==2)return false;
 const output=[];
 for(const step of steps){
  if(step===originalFinalSubmit)continue;
  if(step===auth)output.push(loginEntry);
  if(step===originalLogoInsertionPoint){output.push(...logoSteps);continue;}
  output.push(step);
 }
 const logo=recipe.fields?.find(field=>field.id==='logo');
 if(logo)Object.assign(logo,{label:'Logo',type:'file',required:false,multiple:false,productKey:'logo'});
 else (recipe.fields||= []).push({id:'logo',label:'Logo',type:'file',required:false,multiple:false,productKey:'logo'});
 auth.authAfterTarget=spec.ready;
 auth.auth={...(auth.auth||{}),probe:spec.origin+spec.path,ready:spec.ready,google:spec.google,...(spec.openLogin?{openLogin:spec.openLogin}:{})};
 openForm.target='betterlaunch=submit-product';
 openForm.siteAction='betterlaunch-open-form';
 recipe.steps=output.map((step,index)=>({...step,line:index+1,phase:index<5?'authentication':'submission'}));
 recipe.authBlocks=[{id:'betterlaunch-oauth',entryStepIds:[auth.id],authStepIds:recipe.steps.filter(step=>step.siteAction==='platform-auth-check').map(step=>step.id),afterStepId:openForm.id,afterTarget:spec.ready}];
 recipe.betterLaunchWorkflowV2=true;
 recipe.betterLaunchWorkflowV224=true;
 recipe.executionChecksum=createHash('sha256').update(JSON.stringify(recipe.steps)).digest('hex');
 recipe.revision++;
 return true;
}

/** Remove only BetterLaunch's original logo-dialog wait and duplicate click. */
export function fixBetterLaunchWorkflowV224(recipe) {
 if(!recipe||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchWorkflowV224||new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase()!=='betterlaunch.co')return false;
 const steps=recipe.steps||[];
 const loginEntry=steps.find(step=>step.siteAction==='betterlaunch-login-entry'||step.id==='betterlaunch-login-entry');
 const upload=steps.find(step=>step.siteAction==='betterlaunch-logo-upload'||step.id==='betterlaunch-logo-upload');
 const confirmationWait=steps.find(step=>step.id==='betterlaunch-logo-dialog');
 const duplicateConfirmation=steps.find(step=>step.id==='betterlaunch-logo-confirm');
 const preservedStep14=steps.find(step=>step.id==='betterlaunch-s10');
 if(steps.length===18&&!confirmationWait&&!duplicateConfirmation){
  if(!loginEntry)return false;
  Object.assign(loginEntry,structuredClone(submissionPlatforms.find(item=>item.id==='betterlaunch').loginEntry));
  recipe.betterLaunchWorkflowV2=true;recipe.betterLaunchWorkflowV224=true;
  recipe.executionChecksum=createHash('sha256').update(JSON.stringify(recipe.steps)).digest('hex');recipe.revision++;
  return true;
 }
 if(steps.length!==20||!loginEntry||!upload||!confirmationWait||!duplicateConfirmation||!preservedStep14||
   steps.indexOf(upload)!==10||steps.indexOf(confirmationWait)!==11||steps.indexOf(duplicateConfirmation)!==12||steps.indexOf(preservedStep14)!==13)return false;
 Object.assign(loginEntry,structuredClone(submissionPlatforms.find(item=>item.id==='betterlaunch').loginEntry));
 recipe.steps=steps.filter(step=>step!==confirmationWait&&step!==duplicateConfirmation)
   .map((step,index)=>({...step,line:index+1,phase:index<5?'authentication':'submission'}));
 if(recipe.steps.length!==18)throw new Error(`BetterLaunch update produced ${recipe.steps.length} steps instead of 18.`);
 recipe.betterLaunchWorkflowV2=true;
 recipe.betterLaunchWorkflowV224=true;
 recipe.executionChecksum=createHash('sha256').update(JSON.stringify(recipe.steps)).digest('hex');
 recipe.revision++;
 return true;
}
