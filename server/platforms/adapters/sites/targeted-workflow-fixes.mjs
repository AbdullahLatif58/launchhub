import {BETTERLAUNCH_ORIGINAL_FINAL_SUBMIT} from './submission-platforms.mjs';

const hostOf=recipe=>{
  try{return new URL(recipe.origin||recipe.startUrl).hostname.replace(/^www\./,'').toLowerCase();}
  catch{return '';}
};

export function fixBetterLaunchFinalAction(recipe){
  if(hostOf(recipe)!=='betterlaunch.co'||recipe.formProfile!=='betterlaunch-submission'||recipe.betterLaunchVerifiedFinalV221)return false;
  const steps=recipe.steps||[];
  if(steps.length!==20)throw new Error('BetterLaunch step 20 differs from the active 20-step recording.');
  const final=steps[19];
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
  Object.assign(entry,{authEntry:true,authAfterTarget:ready});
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
