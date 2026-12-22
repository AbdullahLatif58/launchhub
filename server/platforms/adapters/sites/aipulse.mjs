// Explicit mappings from the supplied AI Pulse screenshot and recording.
// Do not modify the original source or manufacture recorded commands.
const expected = [
  'id=_r_0_-form-item','id=_r_1_-form-item','id=_r_2_-form-item',
  'id=_r_7_-form-item','id=_r_9_-form-item'
];
export function configureAIPulse(recipe) {
  if (new URL(recipe.origin).hostname.replace(/^www\./,'') !== 'aipulse.fyi' || recipe.formProfile === 'aipulse-v140') return false;
  const steps=recipe.steps;
  // Apply to the known supplied attempt only, never to an unrelated future recording.
  if(steps.length!==25 || !expected.every(target=>recipe.fields.some(f=>f.target===target)) ||
    steps[17].op!=='fill' || steps[17].target!==expected[3] || steps[18].op!=='click' || steps[19].target!==steps[18].target || steps[19].op!=='click' || steps[24].op!=='click') return false;
  const fields=recipe.fields;
  const [name,description,url,price,email]=expected.map(target=>fields.find(f=>f.target===target));
  Object.assign(name,{label:'App name',type:'text'});
  Object.assign(description,{label:'Description',type:'textarea'});
  Object.assign(url,{label:'Website URL',type:'url'});
  Object.assign(price,{label:'Starting Price (USD/month)',type:'number',required:false,help:'Leave empty if pricing is not available. Enter a number, for example 29.00.'});
  Object.assign(email,{label:'Your Email',type:'email',help:"The site will contact this address if it needs more information."});
  const makeField=(id,label,type,extra)=>({id,label,type,required:false,...extra});
  const category=makeField('aipulse_category','Category','fixed',{fixedValue:steps[13].value,help:'Category captured in the supplied recording.'});
  const freePlan=makeField('aipulse_free_plan','Has Free Plan','boolean',{productKey:'freePlan',defaultValue:false});
  const freeTrial=makeField('aipulse_free_trial','Has Free Trial','boolean',{productKey:'freeTrial',defaultValue:true});
  const features=makeField('aipulse_features','Key Features','list',{maxItems:10,allowBlankRows:true,help:'Add up to 10 features. Each is entered separately and added using Enter.'});
  for(const [i,field] of [[14,freePlan],[15,freeTrial]]) {
    const step=steps[i];
    Object.assign(step,{recordedOp:step.op,recordedTarget:step.target,op:'setBoolean',fieldId:field.id,controlLabel:field.label});
  }
  for(const i of [16,17]) Object.assign(steps[i],{expectedType:'number',controlLabel:price.label});
  // The screenshot specifies Enter or +. The source only clicks the feature input twice.
  // Keep both recorded clicks; augment the second with the requested repeated input/add operation.
  const featureTarget='css=input[placeholder="Enter a feature and press Enter"]';
  for(const i of [18,19]) Object.assign(steps[i],{recordedTarget:steps[i].target,target:featureTarget,expectedType:'text',controlLabel:'Key Features'});
  Object.assign(steps[19],{recordedOp:'click',op:'featureList',fieldId:features.id,augmentation:'User-requested entry of each feature followed by Enter (visible site instruction).'});
  if(steps[24].op==='click'&&(steps[24].recordedTarget||steps[24].target)==='xpath=/html/body/div[2]/div[2]/form/div[8]/button')steps[24].siteAction='confirmed-submit';
  recipe.fields=[name,description,url,category,freePlan,freeTrial,price,features,email];
  recipe.formProfile='aipulse-v140';
  recipe.signinRequired=false;
  recipe.allowedOrigins=['https://www.aipulse.fyi','https://aipulse.fyi'];
  recipe.savedValues ||= {};
  // Keep valid old text price; invalid text remains in the archived backup, not in the numeric field.
  const old=recipe.savedValues[price.id];
  if(old!==undefined && !validPrice(old))delete recipe.savedValues[price.id];
  recipe.aiPulseCanonicalBindingsV211=true;
  recipe.aiPulseFinalBooleanCheckV212=true;
  recipe.revision++;return true;
}
export function validPrice(value) {
  return typeof value==='string' && (value.trim()==='' || (/^\d+(?:\.\d{1,2})?$/.test(value.trim()) && Number.isFinite(Number(value))));
}


const AIPULSE_CHECKBOX_FALLBACKS = Object.freeze({
  aipulse_free_plan: Object.freeze([
    'id=_R_linpflb_-form-item',
    'xpath=/html/body/div[2]/div[2]/form/div[5]/div/input',
  ]),
  aipulse_free_trial: Object.freeze([
    'id=_R_15inpflb_-form-item',
    'xpath=/html/body/div[2]/div[2]/form/div[5]/div[2]/input',
  ]),
});

/** Bind only AI Pulse steps 15–18 to saved product values and current selectors. */
export function fixAIPulseSteps15to18(recipe) {
  if (recipe.formProfile !== 'aipulse-v140' || new URL(recipe.origin).hostname.replace(/^www\./,'') !== 'aipulse.fyi' || recipe.aiPulseSteps15to18V213) return false;
  const steps=recipe.steps||[];
  const plan=recipe.fields?.find(field=>field.id==='aipulse_free_plan');
  const trial=recipe.fields?.find(field=>field.id==='aipulse_free_trial');
  const price=recipe.fields?.find(field=>field.productKey==='price'||field.id==='f005');
  const [planStep,trialStep,priceClick,priceFill]=steps.slice(14,18);
  if(!plan||!trial||!price||planStep?.fieldId!=='aipulse_free_plan'||trialStep?.fieldId!=='aipulse_free_trial'||priceFill?.fieldId!==price.id||priceClick?.op!=='click'||priceFill?.op!=='fill')return false;

  const bindBoolean=(step,field)=>{
    step.recordedTarget ||= step.target;
    step.recordedOp ||= 'click';
    step.op='setBoolean';
    step.fieldId=field.id;
    step.controlLabel=field.label;
    step.target=`boolean=${field.label}`;
    step.fallbackTargets=[...AIPULSE_CHECKBOX_FALLBACKS[field.id]];
  };
  bindBoolean(planStep,plan);
  bindBoolean(trialStep,trial);

  priceClick.recordedTarget ||= priceClick.target;
  priceClick.fieldId=price.id;
  priceClick.valueSource='client';
  priceClick.target=`input=${price.label}`;
  priceClick.expectedType='number';
  priceClick.controlLabel=price.label;

  priceFill.recordedTarget ||= priceFill.target;
  priceFill.fieldId=price.id;
  priceFill.valueSource='client';
  priceFill.target=`input=${price.label}`;
  priceFill.expectedType='number';
  priceFill.controlLabel=price.label;
  delete priceFill.value;

  recipe.aiPulseSteps15to18V213=true;
  recipe.revision++;
  return true;
}


// Idempotent update of the same executable recipe. The source stays intact.
export function fixAIPulsePricing(recipe) {
  if (recipe.formProfile !== 'aipulse-v140' || new URL(recipe.origin).hostname.replace(/^www\./,'') !== 'aipulse.fyi') return false;
  const targets={aipulse_free_plan:'boolean=Has Free Plan',aipulse_free_trial:'boolean=Has Free Trial'};
  const steps=recipe.steps.filter(s=>Object.hasOwn(targets,s.fieldId||''));
  if(steps.length!==2||new Set(steps.map(s=>s.fieldId)).size!==2||steps.some(s=>s.op!=='setBoolean'))return false;
  let changed=false;
  for(const step of steps){
    if(!recipe.aiPulsePricingFixed){step.recordedTarget ||= step.target;step.target=targets[step.fieldId];changed=true;}
    const field=recipe.fields.find(item=>item.id===step.fieldId);
    const productKey=step.fieldId==='aipulse_free_plan'?'freePlan':'freeTrial';
    if(field&&field.productKey!==productKey){field.productKey=productKey;changed=true;}
  }
  if(!recipe.aiPulseFinalBooleanCheckV212){
    const submit=recipe.steps.at(-1);
    if(submit?.op==='click'&&(submit.recordedTarget||submit.target)==='xpath=/html/body/div[2]/div[2]/form/div[8]/button'&&submit.siteAction!=='confirmed-submit'){
      submit.siteAction='confirmed-submit';changed=true;
    }
    recipe.aiPulseFinalBooleanCheckV212=true;changed=true;
  }
  if(!recipe.aiPulsePricingFixed){recipe.aiPulsePricingFixed=true;changed=true;}
  if(!recipe.aiPulseCanonicalBindingsV211){recipe.aiPulseCanonicalBindingsV211=true;changed=true;}
  if(changed)recipe.revision++;
  return changed;
}
