import {DEFAULT_AUTH_POLICY} from './state-machine.js';

const sessionTargetsFor = host => {
  if (host === 'findasaas.com') return ['findasaas=new-listing','findasaas=listing-form'];
  if (host === 'shipgrowth.dev') return ['shipgrowth=session'];
  if (host === 'noonlaunch.com') return ['noonlaunch=session','noonlaunch=product-website'];
  if (host === 'tinystartups.com') return ['platform=tinystartups-session'];
  if (host === 'launchllama.com') return ['platform=llama-session'];
  return [];
};

/** Inspect the live site before any recorded or managed authentication action. */
export async function findAuthenticatedSiteTarget(driver, ready, preferredTargets = [], authTargets = {}) {
  const host = (() => { try { return new URL(driver.primaryOrigin).hostname.replace(/^www\./,'').toLowerCase(); } catch { return ''; } })();
  const targets = [...new Set([...sessionTargetsFor(host), ...preferredTargets, ready]
    .filter(value => typeof value === 'string' && value))];
  if (typeof driver.waitForAuthPageReady === 'function') {
    const page = await driver.waitForAuthPageReady(driver.platformAuth?.authenticationPolicy?.pageReadyTimeoutMs||DEFAULT_AUTH_POLICY.pageReadyTimeoutMs);
    if (!page) return {status:'uncertain',context:null,verifiedTarget:ready,reason:'page-not-ready'};
  }
  for (const target of targets) {
    const match = await driver.find(target, {allowHiddenFile:true});
    if (match?.context) return {...match,status:'authenticated',verifiedTarget:target,evidence:'protected-site-target'};
  }
  if (typeof driver.inspectSiteAuthentication !== 'function') {
    return {status:'uncertain',context:null,verifiedTarget:ready,reason:'inspection-unavailable'};
  }
  const state = await driver.inspectSiteAuthentication({
    readyTarget:ready,
    loginTargets:[authTargets.openLogin,authTargets.google,authTargets.loginButton,authTargets.signupButton].filter(Boolean),
  });
  return {...state,verifiedTarget:ready};
}
