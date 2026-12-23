import {DEFAULT_AUTH_POLICY} from '../../../extension/src/auth/state-machine.js';
const modes=new Set(['session','google','email-password']);
const flows=new Set(['session','login','signup']);
const hostname=recipe=>{try{return new URL(recipe.origin).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
export const platformKeyForRecipe=hostname;
const platformAuthDefaults={
  'betterlaunch.co':{openLogin:'betterlaunch=login-entry',google:'betterlaunch=google-signup'},
};

/** Static configuration is keyed by each platform's origin; selector values are taken from its saved auth block. */
export function platformAuthConfiguration(recipe){
  const host=hostname(recipe),step=(recipe.steps||[]).find(item=>item.op==='auth'&&item.auth),auth=step?.auth||recipe.platformAuth||recipe.auth||{};
  const defaults=platformAuthDefaults[host]||{};
  const loginEntry=(recipe.steps||[]).find(item=>item.siteAction==='platform-login-entry'||item.authEntry);
  const googleEntry=(recipe.steps||[]).find(item=>item.siteAction==='platform-google-entry');
  const recordedGoogle=Boolean(auth.google||step?.target==='platform=google'||(recipe.steps||[]).some(item=>item.op==='auth'&&(item.target==='platform=google'||item.auth===true&&/yDmH0d|accounts\.google\.com/i.test(item.target||''))));
  const supportedMethods=recipe.signinRequired===false?['session']:[...(recipe.signinMethods|| (recordedGoogle?['google']:[]))];
  const extraSteps=Array.isArray(recipe.authBlocks)?recipe.authBlocks:Array.isArray(auth.extraSteps)?auth.extraSteps:[];
  return Object.freeze({
    platformId:recipe.id,platformKey:host,host,origin:recipe.origin,
    loginUrl:auth.loginUrl||auth.probe||recipe.startUrl||recipe.origin,
    signupUrl:auth.signupUrl||auth.signup||null,
    selectors:Object.freeze({openLogin:auth.openLogin||defaults.openLogin||loginEntry?.target||null,google:auth.google||defaults.google||googleEntry?.target||'platform=google',ready:auth.ready||step?.authAfterTarget||(recipe.steps||[]).find(item=>item.authAfterTarget)?.authAfterTarget||null,emailInput:auth.emailInput||auth.emailSelector||null,passwordInput:auth.passwordInput||auth.passwordSelector||null,confirmationInput:auth.confirmationInput||auth.confirmationSelector||null,loginButton:auth.loginButton||auth.loginSelector||null,signupButton:auth.signupButton||auth.signupSelector||null}),
    extraSteps:Object.freeze(extraSteps.map(block=>typeof block==='string'?{id:block}:({id:block.id,entryStepIds:[...(block.entryStepIds||[])],authStepIds:[...(block.authStepIds||[])],afterTarget:block.afterTarget||null}))),
    google:Object.freeze({accountSelection:'exact-email',continue:'verified-basic-identity',callbackOrigin:recipe.origin}),
    authenticationPolicy:DEFAULT_AUTH_POLICY,
    supportedMethods:Object.freeze(supportedMethods),
  });
}

function fail(message){throw Object.assign(new Error(message),{status:422});}

export function createPlatformAuthAdapter(recipe){
  const config=platformAuthConfiguration(recipe);
  function makePlan(account,flow){
    if(!flows.has(flow))fail('Choose a platform session, login, or signup flow.');
    if(!account||!modes.has(account.authMode))fail('Choose a configured account for this platform.');
    if(flow==='session'){
      if(account.authMode!=='session')fail('Choose an account configured for an existing browser session.');
      return {signin:{mode:'session',alreadyLoggedIn:true,method:'existing',email:''},configuration:config};
    }
    if(account.authMode==='session')fail('This platform account uses an existing session. Choose session mode.');
    const method=account.authMode;
    if(!config.supportedMethods.includes(method))fail(`${recipe.name} does not support ${method==='google'?'Google':'email/password'} sign-in in its saved recording.`);
    if(typeof account.email!=='string'||!account.email.trim())fail('Add the email address for this platform account first.');
    return {signin:{mode:flow,alreadyLoggedIn:false,method,email:account.email.trim().toLowerCase(),firstTime:flow==='signup'},configuration:config};
  }
  return Object.freeze({
    platformId:recipe.id,
    configuration:config,
    async login(account){return makePlan(account,'login');},
    async signup(account){return makePlan(account,'signup');},
    async useSession(account){return makePlan(account,'session');},
    async verifySession(context){return context?.authenticatedTargetVisible===true;},
    async logout(context){if(typeof context?.logout==='function')return context.logout();return false;},
  });
}

export function resolvePlatformFlow(adapter,account,flow='login'){
  if(flow==='session')return adapter.useSession(account);
  return adapter[flow]?.(account);
}
