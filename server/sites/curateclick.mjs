// The supplied recording has a category click, but no category selection.
// Ask for the exact category label instead of inventing a choice. The native
// select is verified at execution; unsupported custom controls stop visibly.
export function configureCurateclick(recipe) {
  if(new URL(recipe.origin).hostname.replace(/^www\./,'')!=='curateclick.com'||recipe.formProfile==='curateclick-v210')return false;
  const steps=recipe.steps;
  if(steps.length!==25||steps[15].target!=='id=_r_h_-category'||steps[19].op!=='select'||steps[19].value!=='Freemium')return false;
  const mapping=[['id=_r_e_-form-item','Website URL','url','website'],['id=_r_f_-form-item','Product name','text','name'],['id=_r_g_-form-item','Description','textarea','description'],['id=_r_h_-tags','Tags','text','tags']];
  if(mapping.some(([target])=>!recipe.fields.some(f=>f.target===target)))return false;
  for(const [target,label,type,productKey] of mapping)Object.assign(recipe.fields.find(f=>f.target===target),{label,type,productKey});
  const category={id:'curateclick_category',label:'Category (exact website option)',type:'text',required:true,help:'Your recording opens the category but does not select one. Enter the exact live option label; no category will be guessed.'};
  recipe.fields.splice(3,0,category,{id:'curateclick_pricing',label:'Pricing',type:'fixed',required:false,fixedValue:'Freemium'});
  Object.assign(steps[15],{siteAction:'curateclick-category',fieldId:category.id,valueSource:'client',augmentation:'Apply the client-supplied exact category after the original click.'});
  // Do not treat a generic content container as proof of login. The next
  // recorded submission link is the more specific post-auth readiness target.
  for(const s of steps.slice(2,5)){s.authAfterTarget=steps[6].target;s.authAfterStepId=steps[6].id;}
  for(const b of recipe.authBlocks||[]){b.afterTarget=steps[6].target;b.afterStepId=steps[6].id;}
  recipe.name='CurateClick';recipe.formProfile='curateclick-v210';recipe.signinRequired=true;
  recipe.allowedOrigins=['https://curateclick.com','https://www.curateclick.com'];
  recipe.warnings.push('Category choice was not recorded; use the exact website category label. Pricing stays Freemium. The final confirmation click is preserved; no publication claim is made without evidence.');
  recipe.revision++;return true;
}

// Upgrade only this platform; retain the original source and IDs.
export function patchCurateclick(recipe) {
 if(recipe.formProfile!=='curateclick-v210'||recipe.curateclickPatched)return false;
 const summary=recipe.fields.find(f=>f.target==='id=_r_g_-form-item');
 const category=recipe.fields.find(f=>f.id==='curateclick_category');
 if(!summary||!category)return false;
 const labels=['Choose automatically','AI Chat & Agents','AI Image & Design','AI Video & Audio','Developer Tools & APIs','Productivity & Writing','Marketing & SEO','Business & Finance','Shopping & Deals','Education & Learning','Games & Entertainment','Lifestyle & Travel','Media & Content','Directories & Communities','Utilities & Web Tools'];
 Object.assign(category,{label:'Category',widget:'dropdown',options:labels.map(label=>({label,value:label})),help:'Select the exact website category.'});
 const description={...summary,id:'curateclick_description',label:'Product Description',target:'curateclick=description',productKey:'description',type:'textarea',required:true};
 delete description.validation;delete description.sample;delete description.recordedSamples;
 Object.assign(summary,{label:'Product Summary',productKey:'summary',validation:{maxLength:200},help:'Brief product introduction, maximum 200 characters.'});
 recipe.fields.splice(recipe.fields.indexOf(summary)+1,0,description);
 for(const step of recipe.steps)if(step.target==='id=_r_h_-pricing'&&step.op==='click')step.siteAction='curateclick-pricing-focus';
 const submit=recipe.steps.findIndex(s=>s.target==='xpath=//*[@id="main-content"]/div/div/div[2]/div[2]/form/div[6]/button');
 if(submit<0)throw Error('CurateClick submit target missing');
 recipe.steps.splice(submit,0,{id:'curateclick-description-fill',line:recipe.steps[submit].line,op:'fill',target:description.target,fieldId:description.id,valueSource:'client',augmentation:'Fill separate full product description before submit.'});
 if(recipe.savedValues){const old=recipe.savedValues[summary.id];if(typeof old==='string'){recipe.savedValues[description.id]=old;delete recipe.savedValues[summary.id];}if(!labels.includes(recipe.savedValues[category.id]))delete recipe.savedValues[category.id];}
 recipe.curateclickPatched=true;recipe.revision++;return true;
}

export function normalizeCurateTags(value){
 if(typeof value!=='string')return null;
 const tags=value.split(',').map(v=>v.trim().toLowerCase().replace(/\s+/g,'-'));
 return tags.length<=3&&tags.every(v=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v))?tags.join(', '):null;
}
export function patchCurateclickFinal(recipe){
 if(!recipe.curateclickPatched||recipe.curateclickFinal)return false;
 const pricing=recipe.fields.find(f=>f.id==='curateclick_pricing');
 const tags=recipe.fields.find(f=>f.target==='id=_r_h_-tags');
 const step=recipe.steps.find(s=>s.op==='select'&&s.target==='id=_r_h_-pricing');
 if(!pricing||!tags||!step)return false;
 Object.assign(pricing,{type:'text',widget:'dropdown',required:true,defaultValue:'Freemium',productKey:'pricingModel',options:['Unknown','Free','Freemium','Paid','Open source'].map(label=>({label,value:label}))});delete pricing.fixedValue;
 Object.assign(step,{siteAction:'curateclick-pricing-select',fieldId:pricing.id,valueSource:'client',fixedChoice:false});
 Object.assign(tags,{help:'Up to 3 comma-separated lowercase tags. Spaces within a tag become hyphens.',productKey:'tags'});
 if(recipe.savedValues?.[tags.id]){const v=normalizeCurateTags(recipe.savedValues[tags.id]);if(v)recipe.savedValues[tags.id]=v;}
 recipe.curateclickFinal=true;recipe.revision++;return true;
}
