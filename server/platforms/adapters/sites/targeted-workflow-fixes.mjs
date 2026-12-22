import {BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT} from './submission-platforms.mjs';

const hostOf=recipe=>{
  try{return new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase();}
  catch{return '';}
};

export function fixBetterLaunchFinalAction(recipe){
  if(hostOf(recipe)!=='betterlaunch.co'||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchVerifiedFinalV221)return false;
  const steps=recipe.steps||[];
  if(![18,20].includes(steps.length))throw new Error(`BetterLaunch final step differs from the active ${steps.length}-step recording.`);
  const final=steps.at(-1);
  if(final?.target!==BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT||final.op!=='click'){
    if(!final||final.op!=='wait')throw new Error('BetterLaunch step 20 is not the expected final action.');
    Object.assign(final,{op:'click',target:BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT,siteAction:'confirmed-submit',receiptTarget:'platform=receipt'});
    delete final.milliseconds;
    final.timeout=20000;
  }else Object.assign(final,{siteAction:'confirmed-submit',receiptTarget:'platform=receipt'});
  const logo=recipe.fields?.find(field=>field.id==='logo');
  if(logo)logo.required=true;
  recipe.betterLaunchVerifiedFinalV221=true;
  recipe.revision++;
  return true;
}

export function fixDirectreeSharedGoogleAuth(recipe){
  if(hostOf(recipe)!=='directree.io'||recipe.directreeSharedGoogleV221)return false;
  const entry=recipe.steps?.[1],auth=recipe.steps?.[2];
  if(!entry||entry.target!=='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button'||auth?.op!=='auth')
    throw new Error('Directree login entry or authentication step differs from the active recording.');
  const ready='linkText=Submit a tool';
  Object.assign(entry,{siteAction:'platform-google-entry',authAfterTarget:ready});
  delete entry.authEntry;
  Object.assign(auth,{op:'auth',target:'platform=google',siteAction:'platform-auth',authAfterTarget:ready,
    auth:{probe:recipe.startUrl||recipe.origin,ready,google:'platform=google'}});
  for(const block of recipe.authBlocks||[])block.afterTarget=ready;
  recipe.directreeSharedGoogleV221=true;
  recipe.revision++;
  return true;
}

export function fixFindasaasAuthRecovery(recipe){
  if(hostOf(recipe)!=='findasaas.com'||recipe.formProfile!=='findasaas-v150'||recipe.findasaasAuthRecoveryV221)return false;
  const steps=recipe.steps||[];
  const currentLayout=[43,45].includes(steps.length)&&steps[1]?.op==='auth';
  const legacy39=steps.length===39&&steps[1]?.authEntry===true&&steps[2]?.op==='auth';
  if(!currentLayout&&!legacy39)return false;
  const ready='findasaas=listing-form',url='https://findasaas.com/dashboard/listings/new';
  Object.assign(steps[0],{op:'goto',url});
  const authIndex=legacy39?2:1;
  for(let index=1;index<=Math.min(3,steps.length-1);index++)steps[index].authAfterTarget=ready;
  Object.assign(steps[authIndex],{op:'auth',target:'platform=google',siteAction:'platform-auth',
    auth:{...(steps[authIndex].auth&&typeof steps[authIndex].auth==='object'?steps[authIndex].auth:{}),probe:url,ready,google:'platform=google'}});
  Object.assign(steps[4],{op:'wait',target:ready});
  for(const block of recipe.authBlocks||[])block.afterTarget=ready;
  recipe.findasaasAuthRecoveryV221=true;
  recipe.revision++;
  return true;
}

export function configureCurateclickFreeSlots(recipe){
  if(hostOf(recipe)!=='curateclick.com'||recipe.curateclickFreeSlotsV221)return false;
  recipe.freeSlots='no';
  recipe.freeSlotsMessage='All free submission slots are currently filled.';
  recipe.curateclickFreeSlotsV221=true;
  recipe.revision++;
  return true;
}

/** Version the active OpenHunts recording without changing any other platform. */
export function fixOpenHuntsSubmission(recipe){
  if(hostOf(recipe)!=='openhunts.com'||recipe.openHuntsSubmissionV1)return false;
  const steps=recipe.steps||[];
  const formEntry=steps.find(step=>step.siteAction==='openhunts-form-entry');
  const obsoleteLog=steps.find(step=>step.op==='log'&&step.siteAction!=='openhunts-verify-details');
  const categories=steps.find(step=>step.siteAction==='openhunts-categories'||step.choice?.kind==='openhunts-category');
  const platforms=steps.find(step=>step.siteAction==='openhunts-platforms'||step.choice?.kind==='openhunts-platform');
  const pricing=steps.find(step=>step.siteAction==='openhunts-pricing'||step.choice?.kind==='openhunts-pricing');
  const verify=steps.find(step=>step.siteAction==='openhunts-verify-details');
  const slot=steps.find(step=>step.siteAction==='free-slot-scan');
  const submit=steps.find(step=>step.siteAction==='openhunts-submit');
  if(steps.length!==19||steps.indexOf(formEntry)!==6||steps.indexOf(obsoleteLog)!==10||!categories||!platforms||!pricing||!verify||!slot||!submit)return false;
  const auth=steps.find(step=>step.siteAction==='platform-auth');
  if(!auth)return false;
  auth.auth={...(auth.auth||{}),openLogin:'xpath=/html/body/div[2]/div/main/div/div/div/div/div/div[2]/form/button'};
  for(const [step,kind] of [[categories,'openhunts-category'],[platforms,'openhunts-platform'],[pricing,'openhunts-pricing']]){
    step.op='chooseOptions';step.choice={...(step.choice||{}),kind};step.target=`openhunts=${kind==='openhunts-category'?'categories':kind==='openhunts-platform'?'platforms':'pricing'}`;
  }
  categories.siteAction='openhunts-categories';
  platforms.siteAction='openhunts-platforms';
  pricing.siteAction='openhunts-pricing';
  verify.op='wait';verify.target='openhunts=validated-next';verify.siteAction='openhunts-verify-details';verify.milliseconds=30000;
  slot.target='openhunts=free-week-trigger';slot.siteAction='free-slot-scan';
  submit.op='click';submit.target='xpath=/html/body/div[2]/div/main/div/form/div/div[2]/div/div[3]/button[2]';submit.siteAction='openhunts-submit';submit.receiptTarget='platform=receipt';
  recipe.steps=steps.filter(step=>step!==formEntry&&step!==obsoleteLog).map((step,index)=>({...step,line:index+1,phase:index<4?'authentication':'submission'}));
  recipe.openHuntsSubmissionV1=true;
  recipe.revision++;
  return true;
}

/** Repair only the known broken auth and choice targets in four active platform recordings. */
export function fixSubmissionExecutionV1(recipe){
  const host=hostOf(recipe),steps=recipe.steps||[];
  if(host==='directree.io'&&!recipe.directreeExecutionV1&&steps.length===11&&steps[1]?.target==='xpath=/html/body/div[2]/div/div[2]/div/div[2]/button'&&steps[2]?.op==='auth'){
    const ready='linkText=Submit a tool';
    Object.assign(steps[1],{op:'click',siteAction:'platform-google-entry',authAfterTarget:ready});delete steps[1].authEntry;
    Object.assign(steps[2],{op:'auth',siteAction:'platform-auth',target:'platform=google',authAfterTarget:ready,auth:{probe:recipe.startUrl||recipe.origin,ready,google:'platform=google'}});
    for(const block of recipe.authBlocks||[])block.afterTarget=ready;
    recipe.directreeExecutionV1=true;
  }else if(host==='noonlaunch.com'&&!recipe.submissionExecutionV1&&recipe.noonlaunchSessionSeparated&&steps.length===27&&steps[1]?.id==='s2'&&steps[2]?.id==='s3'){
    for(const [index,target,siteAction] of [[1,'linkText=Login','platform-login-entry'],[2,'linkText=Continue with Google','platform-google-entry']])
      Object.assign(steps[index],{op:'click',target,siteAction,authAfterTarget:'noonlaunch=session'});
    Object.assign(steps[3],{op:'auth',target:'google=account',siteAction:'platform-auth-check',authAfterTarget:'noonlaunch=session',auth:{initialProbe:true,probe:'https://noonlaunch.com/submit',ready:'noonlaunch=session',google:'platform=google',openLogin:'linkText=Login'}});
    Object.assign(steps[4],{op:'auth',target:'google=continue',siteAction:'platform-auth-check',authAfterTarget:'noonlaunch=session'});
    for(const block of recipe.authBlocks||[])block.afterTarget='noonlaunch=session';
  }else if(host==='tinystartups.com'&&!recipe.submissionExecutionV1&&steps.length===15&&steps[8]?.fieldId==='category'){
    steps[8].target='input=Category';steps[8].choice={...(steps[8].choice||{}),kind:'within'};
  }else if(host==='tinylaunch.com'&&!recipe.submissionExecutionV1&&steps.length===32&&steps[2]?.id==='s3'&&steps[3]?.id==='s4'){
    const ready='any=id=url||id=handle||role=link:Create New Product';
    Object.assign(steps[2],{op:'click',target:'platform=google',siteAction:'platform-google-entry',authAfterTarget:ready});
    Object.assign(steps[3],{op:'auth',target:'google=account',siteAction:'platform-auth-check',authAfterTarget:ready,auth:{probe:recipe.startUrl||recipe.origin,ready,google:'platform=google'}});
    Object.assign(steps[4],{op:'auth',target:'google=continue',siteAction:'platform-auth-check',authAfterTarget:ready});
  }else if(host==='trylaunch.ai'&&!recipe.submissionExecutionV1&&steps.length===32&&steps[18]?.fieldId==='categories'&&steps[19]?.fieldId==='platforms'){
    for(const [index,target] of [[18,'input=Categories'],[19,'input=Platforms'],[25,'input=Languages']]){
      steps[index].target=target;steps[index].choice={...(steps[index].choice||{}),kind:'within'};
    }
  }else return false;
  if(host!=='directree.io')recipe.submissionExecutionV1=true;
  recipe.revision++;
  return true;
}
