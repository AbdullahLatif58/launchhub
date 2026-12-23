/* Restricted, packaged Google sign-in helper. This is NOT a recording executor.
 * It only identifies an explicitly requested account or a basic sign-in
 * confirmation on the genuine top-level Google Accounts origin. No password,
 * cookies, OAuth tokens, arbitrary imported code or positional account clicks.
 */
export const GOOGLE_ORIGIN = 'https://accounts.google.com';
export function googleTask(p) {
  const inferStage=reason=>/account|requested account|select|chooser/i.test(reason)?'account':/permission|consent|continue|access/i.test(reason)?'consent':/verification|password|captcha|security|challenge/i.test(reason)?'verification':'redirect';
  const manual = (reason,attention=false,stage=inferStage(reason)) => p.mode === 'element' ? null : {kind:'manual',reason,stage,...(attention?{attention}: {})};
  try {
    if (location.origin !== 'https://accounts.google.com' || window.top !== window)
      return manual('Not the top-level Google Accounts page.');
    const email = String(p.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return manual('A Google account email is required.');
    const site = new URL(p.siteOrigin);
    if (site.protocol !== 'https:' || site.hostname === 'accounts.google.com') return manual('Invalid sign-in destination.');
    const normalize = value => String(value || '').replace(/\s+/g,' ').trim();
    const visible = el => {
      if (!el?.isConnected || el.closest('[hidden],[aria-hidden="true"],[inert]')) return false;
      const style = getComputedStyle(el), rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' && rect.width > 0 && rect.height > 0;
    };
    const enabled = el => visible(el) && !el.disabled && !el.closest('[aria-disabled="true"]');
    const all = selector => [...document.querySelectorAll(selector)].filter(visible);
    const body = normalize(document.body?.innerText);
    const url = new URL(location.href);
    // Never progress a security challenge, password entry, account creation
    // on Google itself, or an OAuth error page automatically.
    if (all('input[type="email"]#identifierId').length)
      return manual('Select or add the requested Google account in the Google tab, then continue sign-in.',true);
    if (all('input[type="password"]').length || /enter your password/i.test(body))
      return manual('Enter your Google password in the Google tab.',true);
    if (all('input[autocomplete="one-time-code"],iframe[src*="recaptcha"],iframe[src*="captcha"]').length ||
        /verify (?:it.?s|it is) you|2.step verification|security key|confirm your recovery|use your passkey/i.test(body) ||
        /\/challenge(?:\/|$)/i.test(url.pathname))
      return manual('Complete the security verification in the Google tab.',true);
    if (/\/(?:signup|recovery|error)(?:\/|$)/i.test(url.pathname)||/unverified app|access blocked|state_mismatch/i.test(body))
      return manual('Review the account or access message in the Google tab.',true);
    const scope = url.searchParams.get('scope');
    const basicScopes = new Set(['openid','email','profile','https://www.googleapis.com/auth/userinfo.email','https://www.googleapis.com/auth/userinfo.profile']);
    if (scope && !scope.split(/\s+/).filter(Boolean).every(s=>basicScopes.has(s))) return manual('Review the requested Google permissions yourself.',true);
    const chooser = /accountchooser/i.test(url.pathname) || /\bchoose an account\b/i.test(body);
    const identity = el => String(el.getAttribute('data-identifier') || el.getAttribute('data-email') || el.getAttribute('data-account-email') || '').trim().toLowerCase();
    const rowFor = el => el.closest('button,[role="button"],[role="link"],a') || el.closest('li') || el.closest('[data-identifier],[data-email],[data-account-email]') || el;
    const accountRows = () => {
      const matches = new Set();
      for (const el of all('[data-identifier],[data-email],[data-account-email],button,[role="button"],[role="link"],a,li')) {
        const id = identity(el);
        const lines = String(el.innerText || '').split(/\n/).map(x => x.trim().toLowerCase());
        if (id ? id !== email : !lines.includes(email)) continue;
        const row = rowFor(el);
        if (!enabled(row)) continue;
        const rowId = identity(row);
        if (rowId && rowId !== email) continue;
        const addresses = String(row.innerText || '').match(/[^\s<>@]+@[^\s<>@]+\.[a-z0-9.-]+/gi) || [];
        if (addresses.some(x=>x.toLowerCase()!==email)) continue;
        matches.add(row);
      }
      // Remove nested duplicates only; two distinct account rows are ambiguous.
      return [...matches].filter(el=>![...matches].some(other=>other!==el && other.contains(el)));
    };
    const exactAccountRow = row => {
      if(!enabled(row))return false;
      const id=identity(row),lines=String(row.innerText||'').split(/\n/).map(value=>value.trim().toLowerCase());
      const addresses=String(row.innerText||'').match(/[^\s<>@]+@[^\s<>@]+\.[a-z0-9.-]+/gi)||[];
      return (id===email||lines.includes(email))&&(!id||id===email)&&addresses.every(value=>value.toLowerCase()===email);
    };
    // NoonLaunch may be presented by app name. Only accept that alternate
    // destination when the Google OAuth URL independently names its exact
    // HTTPS callback origin. A brand name alone cannot prove destination.
    const noonlaunch=site.hostname.replace(/^www\./,'')==='noonlaunch.com';
    let noonCallback=false;
    if(noonlaunch){try{const redirect=new URL(url.searchParams.get('redirect_uri')||'');noonCallback=redirect.protocol==='https:'&&redirect.hostname.replace(/^www\./,'')==='noonlaunch.com'&&!redirect.port&&!redirect.username&&!redirect.password;}catch{}}
    const noonNamed=noonCallback&&/(?:continue\s+to|sign(?:ing)?\s*in\s+to|sign\s*up\s*(?:for|with))\s+NoonLaunch(?=$|[\s,/:;!?])/i.test(body);
    let kind, target;
    if (chooser) {
      // The supplied FindASaaS chooser explicitly names its destination.
      const host=site.hostname.replace(/^www\./,'');
      if(['findasaas.com','curateclick.com','shipgrowth.dev','noonlaunch.com'].includes(host)){
        const destination=new RegExp('continue to (?:www\\.)?'+host.replace(/\./g,'\\.')+'(?=$|[\\s,/:;!?])','i');
        if(!destination.test(body)&&!(noonlaunch&&(/(?:continue\s+to|sign\s*in\s+to)\s+(?:https?:\/\/)?(?:www\.)?noonlaunch\.com(?=$|[\s,/:;!?])/i.test(body)||noonNamed)))return manual('Check the Google account chooser destination yourself.');
      }
      let matches = accountRows();
      if(matches.length===0){
        // This historical locator is a fallback only. The containing account
        // row must still expose the exact requested email before it is used.
        const recorded=document.evaluate('//*[@id="yDmH0d"]/c-wiz/main/div[2]/div/div/div/span/section/div/div/div/div/ul/li/div/div/div/div[2]/div[2]',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
        const row=recorded&&rowFor(recorded);
        if(exactAccountRow(row))matches=[row];
      }
      if (matches.length !== 1) return manual('The requested account is absent or ambiguous. Select or add it yourself.',true);
      kind='account'; target=matches[0];
    } else {
      // Ordinary first-use Google sign-in confirmation. Require the same
      // visible email, the actual recorded site's host and basic identity
      // permission evidence. An ambiguous or expanded grant stays manual.
      const escapedHost = site.hostname.replace(/^www\./i,'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const destination = new RegExp('(?:sign\\s*in\\s*to|signing\\s*in\\s*to|continue\\s*to|sign\\s*up\\s*(?:for|with))\\s+(?:https?://)?(?:www\\.)?'+escapedHost+'(?=$|[\\s,/:;!?])','i');
      const emailTokens = body.match(/[^\s<>@]+@[^\s<>@]+\.[a-z0-9.-]+/gi) || [];
      const exactEmail = emailTokens.some(x=>x.toLowerCase()===email) || all('[data-identifier],[data-email],[data-account-email]').some(el=>identity(el)===email);
      if ((!destination.test(body)&&!noonNamed) || !exactEmail || emailTokens.some(x=>x.toLowerCase()!==email)) return manual('Google confirmation does not unambiguously identify the requested account and website.');
      if (all('input[type="checkbox"],[role="checkbox"]').length || /manage your|read your|delete your|edit your|access your (?!name|email|profile|basic|public)|access to (?:your|the) (?!name|email|profile|basic|public)|all your|gmail|google drive|calendar|contacts|photos|payments|sensitive|additional access/i.test(body.replace(/[^\s<>@]+@[^\s<>@]+\.[a-z0-9.-]+/gi,'')))
        return manual('Google is asking for permissions or verification that need your review.',true);
      const splitIdentity=/\bname and profile picture\b/i.test(body)&&/\bemail address\b/i.test(body)&&/google will allow .+? to access this info about you/i.test(body);
      if (!scope && !splitIdentity && !/\b(?:name(?:,| and)\s*(?:email|profile)|email(?: address)?(?:,| and)\s*(?:name|profile)|basic profile|basic account information|name,\s*email(?: address)? and profile picture)\b/i.test(body))
        return manual('Google sign-in permissions could not be confirmed as basic identity information.');
      const label = el=>normalize(el.getAttribute('aria-label') || el.innerText || el.value);
      let choices = all('button,[role="button"],input[type="submit"]').filter(el=>enabled(el) && /^continue$/i.test(label(el)));
      if(!choices.length){
        const recorded=document.evaluate('//*[@id="yDmH0d"]/c-wiz/main/div[3]/div/div/div[2]/div/div/button/div[3]',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
        const row=recorded&&rowFor(recorded);
        if(row&&enabled(row)&&/^continue$/i.test(label(row)))choices=[row];
      }
      if (choices.length > 1) return manual('The Google Continue button is ambiguous.');
      if(choices.length===1){kind='continue';target=choices[0];}
      else kind='continue-absent';
    }
    if (p.expectedKind && p.expectedKind!==kind) return manual('The Google sign-in stage changed.');
    if (p.mode === 'element') {
      if(!target)return null;
      target.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
      const r=target.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if (!enabled(target) || !hit || !(target===hit || target.contains(hit))) return null;
      return target;
    }
    return {kind};
  } catch { return manual('Google sign-in could not be identified safely. Continue in the website tab.'); }
}
