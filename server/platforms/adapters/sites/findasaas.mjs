// Category labels published by the FindASaaS categories directory.
const categoryLabels = [
  "3D Animation",
  "A/B Testing Tools",
  "Accounting Software",
  "Activity tracking",
  "Affiliate Marketing",
  "AI Chatbots",
  "AI Coding Agents",
  "AI Generative Media",
  "AI Infrastructure Tools",
  "Apps for kids",
  "Authentication identity tools",
  "Automation tools",
  "Blogging Platforms",
  "Business intelligence software",
  "Calendar apps",
  "Cloud Computing Platforms",
  "Community management",
  "Compliance software",
  "Content Management Systems",
  "CRM software",
  "Crypto",
  "Customer loyalty platforms",
  "Customer support tools",
  "Data visualization tools",
  "Databases and backend frameworks",
  "Developer Tools",
  "Directory",
  "E-signature apps",
  "Ecommerce platforms",
  "Email Marketing",
  "Event software",
  "Family Care",
  "File storage and sharing apps",
  "Fitness",
  "Games",
  "Graphic design tools",
  "Hiring software",
  "Influencer marketing platforms",
  "Invoicing tools",
  "Knowledge base software",
  "Lead generation software",
  "Legal services",
  "Live streaming platforms",
  "Marketing automation platforms",
  "Medical",
  "Membership software",
  "Messaging apps",
  "Music Generation",
  "Newsletter platforms",
  "No-Code App Builder",
  "Note and writing apps",
  "Observability tools",
  "Online learning",
  "Password managers",
  "Payment processors",
  "Payroll software",
  "Photo Editing",
  "Podcasting Tools",
  "Predictive AI",
  "Project management software",
  "Real estate",
  "Realtime Voice AI",
  "Remote workforce tools",
  "Safety and Privacy platforms",
  "Sales",
  "Scheduling software",
  "Search",
  "Security software",
  "SEO Tools",
  "Social media management tools",
  "Social Networking",
  "Survey and form builders",
  "Task Management",
  "Team collaboration software",
  "Testing and QA software",
  "Text-to-Speech Software",
  "Time tracking apps",
  "Transcription",
  "Translation",
  "uncategorized",
  "Unified API",
  "User research",
  "Video & Screen Capture",
  "Video Conferencing",
  "Video editing",
  "Video hosting platforms",
  "Virtual Events",
  "VPN client",
  "Website analytics",
  "Website Builders",
  "Writing assistants"
];

// The last, complete FindASaaS attempt pasted by the operator on Dec 15.
// Keep the exact original source and command order; aliases are scoped to
// this form, not a generic replacement for recorded controls.
export function configureFindASaaS(recipe) {
  if(new URL(recipe.origin).hostname!=='findasaas.com'||recipe.formProfile==='findasaas-v150')return false;
  const steps=recipe.steps;
  if(steps.length!==39||steps[0].url!=='https://findasaas.com/login'||steps[14].target!=='id=base-ui-_r_a_-1'||steps[15].target!=='xpath=//*[@id="base-ui-_r_a_-3"]/div'||steps[38].target!==steps[32].target) return false;
  const fields=recipe.fields;
  const tag=fields.find(f=>f.target==='id=base-ui-_r_d_');
  if(!tag||tag.lines.length!==3)return false;
  const rename=(target,label,extra={})=>Object.assign(fields.find(f=>f.target===target),{label,...extra});
  rename('id=name','Product name');rename('id=website','Website URL');rename('id=description','Description');
  rename(steps[28].target,'Logo',{multiple:false});rename(steps[31].target,'Cover image',{multiple:false});
  rename('id=metaTitle','Meta title');rename('id=metaDescription','Meta description',{type:'textarea'});
  const tags=[19,22,25].map((n,i)=>({...tag,id:`findasaas_tag_${i+1}`,label:`Tag ${i+1}`,lines:[steps[n-1].line],sample:steps[n-1].value,recordedSamples:[steps[n-1].value],help:'Enter one distinct tag; LaunchHub clicks Add after each entry.'}));
  recipe.fields=fields.flatMap(f=>f.id===tag.id?tags:[f]);
  const annotate=(n,siteAction,alias,extra={})=>{const step=steps[n-1];Object.assign(step,{siteAction,recordedTarget:step.target,...(alias?{target:alias}:{}),...extra});};
  annotate(14,'category-open','findasaas=category-input');
  annotate(15,'category-option','findasaas=category-option-1');
  annotate(16,'category-option','findasaas=category-option-3');
  // Preserve all three click/fill/Add triples; each fill gets its own value.
  for(let i=0;i<3;i++){
    const n=18+i*3;
    annotate(n,'tag-focus','findasaas=tag-input');
    annotate(n+1,'tag-fill','findasaas=tag-input',{fieldId:tags[i].id});
    annotate(n+2,'tag-add','findasaas=tag-add',{fieldId:tags[i].id,valueSource:'client'});
  }
  annotate(33,'first-save',null);
  annotate(34,'seo-open',null);
  annotate(39,'final-save',null);
  recipe.formProfile='findasaas-v150';recipe.signinRequired=true;
  recipe.allowedOrigins=['https://findasaas.com','https://www.findasaas.com'];
  recipe.warnings.push('The new recording has two positional category choices, three distinct tags and two save clicks. Category labels must be observed live; the first save must visibly fail validation before the second is permitted.');
  recipe.revision++;return true;
}

// The video shows a successful return to /dashboard with New listing and
// Create listing. Preserve original commands and only replace the fragile
// login gate and the one post-auth dashboard locator.
export function configureFindasaasSession(recipe) {
  if(recipe.formProfile!=='findasaas-v150'||recipe.findasaasSessionV210)return false;
  const steps=recipe.steps;
  if(steps.length!==39||steps[0].url!=='https://findasaas.com/login'||!steps[1].authEntry||steps[2].op!=='auth'||steps[3].op!=='auth'||steps[4].id!==steps[2].authAfterStepId)return false;
  steps[0].siteAction='findasaas-session-start';
  steps[0].recordedUrl=steps[0].url;
  const after='findasaas=new-listing';
  steps[4].recordedTarget=steps[4].target;steps[4].target=after;
  for(const s of steps.slice(1,4))s.authAfterTarget=after;
  for(const b of recipe.authBlocks||[])if(b.afterStepId===steps[4].id)b.afterTarget=after;
  recipe.findasaasSessionV210=true;recipe.revision++;
  return true;
}

export function patchFindasaas(recipe){
 if(recipe.formProfile!=='findasaas-v150'||recipe.findasaasPatched)return false;
 const step=recipe.steps[16];
 if(step?.target!=='xpath=/html/body/div/div/div/div/div/form')throw Error('FindASaaS step 17 differs from supplied recording');
 step.siteAction='findasaas-category-close';
 for(const [index,kind] of [[28,'logo'],[31,'cover']]){const upload=recipe.steps[index];if(upload.op!=='upload')throw Error('Unexpected image step');upload.siteAction='findasaas-image-upload';upload.imageKind=kind;}
 recipe.findasaasPatched=true;recipe.revision++;return true;
}

export function patchFindasaasSubmission(recipe) {
 if (recipe.formProfile!=='findasaas-v150' || recipe.findasaasSubmissionUpdated || recipe.steps.length!==39) return false;
 const s=recipe.steps;
 const set=(i,changes)=>Object.assign(s[i],changes);
 const website='https://findasaas.com/dashboard/listings/new';
 set(0,{op:'goto',url:website,siteAction:undefined});
 set(1,{op:'auth',target:'platform=google',siteAction:'platform-auth',auth:{probe:website,signup:'https://findasaas.com/register',ready:'findasaas=listing-form',google:'platform=google'}});
 delete s[1].authEntry;
 for(const i of [2,3])set(i,{target:i===2?'google=account':'google=continue',siteAction:'platform-auth-check'});
 const form='findasaas=listing-form';
 for(const i of [1,2,3])s[i].authAfterTarget=form;
 for(const b of recipe.authBlocks)b.afterTarget=form;
 for(const i of [4,5,8])set(i,{op:'wait',target:'id=name'});
 const categories={id:'findasaas_categories',label:'Categories',type:'list',widget:'multiselect',required:false,maxItems:10,options:categoryLabels.map(label=>({value:label,label}))};
 recipe.fields.push(categories);
 set(13,{op:'chooseOptions',target:'findasaas=category-input',fieldId:categories.id,valueSource:'client',optional:true,siteAction:undefined,choice:{kind:'findasaas-category'}});
 for(const i of [14,15,16])set(i,{op:'wait',target:'id=name',siteAction:undefined});
 for(const i of [26,27])set(i,{op:'wait',target:'findasaas=logo-upload'});
 for(const i of [29,30])set(i,{op:'wait',target:'findasaas=cover-upload'});
 set(28,{target:'findasaas=logo-upload'});
 set(31,{target:'findasaas=cover-upload'});
 for(const field of recipe.fields) {
  if(field.id==='f005')field.target='findasaas=logo-upload';
  if(field.id==='f006')field.target='findasaas=cover-upload';
  if(field.id==='f007')Object.assign(field,{required:false,label:'SEO title',validation:{maxLength:160}});
  if(field.id==='f008')Object.assign(field,{required:false,label:'SEO description',validation:{maxLength:300}});
  if(field.id.startsWith('findasaas_tag_'))field.required=false;
 }
 for(const i of [17,18,19,20,21,22,23,24,25]){
  const tag='findasaas_tag_'+(Math.floor((i-17)/3)+1);
  set(i,{fieldId:tag,valueSource:'client',optional:true});
 }
 const extraFields = [
  ...[['facebook','Facebook'],['twitter','Twitter / X'],['instagram','Instagram'],['linkedin','LinkedIn'],['youtube','YouTube']].map(([id,label])=>({id,label,type:'url',required:false,target:'id='+id})),
  {id:'findasaas_gallery',label:'Gallery images',type:'file',required:false,multiple:true,target:'findasaas=gallery-upload'},
 ];
 recipe.fields.push(...extraFields);
 const [submit, , titleFocus, title, descriptionFocus, description] = s.slice(32);
 // The current form shows SEO inline. The original line-33 click is the only save.
 recipe.steps=[...s.slice(0,32),titleFocus,title,descriptionFocus,description,
  ...extraFields.map(f=>({id:f.id,line:33,op:f.type==='file'?'upload':'fill',target:f.target,fieldId:f.id,valueSource:'client',optional:true,...(f.type==='file'?{siteAction:'findasaas-image-upload',imageKind:'gallery'}:{})})),
  {...submit,op:'click',target:'findasaas=create-listing',recordedTarget:submit.target,siteAction:'findasaas-create'}];
 for(const step of recipe.steps)for(const key of Object.keys(step))if(step[key]===undefined)delete step[key];
 recipe.signinMethods=['google','email-password'];
 recipe.success={target:'findasaas=listing-created'};
 recipe.findasaasSubmissionUpdated=true;
 recipe.revision++;
 return true;
}
