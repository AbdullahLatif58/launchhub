/*
 * Trusted, packaged DOM operations. The runner serializes THIS function plus
 * JSON data into CDP. No source from an imported recording is evaluated.
 * Exported separately so the same code is exercised by browser fixture tests.
 */
export function pageTask(p) {
  // A navigation can replace the document between a normal site lookup and
  // the action. Ordinary product/recorded operations may never target Google.
  if (new URL(location.href).origin==='https://accounts.google.com') return {ok:false,found:false,originBlocked:true,reason:'Use the restricted Google authentication helper.'};
  if (['fillLogin','loginButton'].includes(p.mode) && (!p.expectedOrigin || new URL(location.href).origin !== p.expectedOrigin)) {
    return {ok: false, reason: 'The sign-in origin changed. No credentials were entered.', originBlocked: true};
  }
  const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  // React Select option selectors in the user's recording identify a
  // specific group and exact option index. Only recover within that group.
  const reactOption = target => {
    const hit = /react-select-([a-zA-Z][\w-]*)-option-(\d+)/.exec(String(target || ''));
    return hit && Number.isSafeInteger(Number(hit[2])) ? {group:hit[1], index:Number(hit[2])} : null;
  };
  const reactInput = group => document.getElementById?.(`react-select-${group}-input`) ||
    document.querySelector?.(`#${group} input[role="combobox"]`) ||
    document.querySelector?.(`[id="${group}"] input`) || null;
  const reactListbox = group => document.getElementById?.(`react-select-${group}-listbox`) || null;
  const roots = [document];
  for (let i = 0; i < roots.length && i < 100; i++) {
    for (const n of roots[i].querySelectorAll('*')) if (n.shadowRoot) roots.push(n.shadowRoot);
  }
  // FindASaaS uses generated Base UI IDs. Resolve only inside its listing
  // form and the exact named category/tag group shown in the supplied image.
  function findasaasForm() {
    if (!['https://findasaas.com','https://www.findasaas.com'].includes(location.origin) || !/^\/dashboard\/listings\/new\/?$/.test(location.pathname)) return null;
    const forms=[...document.querySelectorAll('form')].filter(f=>f.querySelector('#name')&&f.querySelector('#website')&&f.querySelector('#description')&&isVisible(f));
    return forms.length===1?forms[0]:null;
  }
  function findasaasGroup(kind) {
    const form=findasaasForm();if(!form)return null;
    const category=kind==='category';
    const choices=[...form.querySelectorAll('input,[role="combobox"]')].filter(e=>isVisible(e)&&!e.disabled&&(category?(/select categories/i.test(e.getAttribute('placeholder')||e.getAttribute('aria-label')||'')):(e.getAttribute('placeholder')==='e.g. analytics'||e.getAttribute('aria-label')==='Add a tag')));
    // A wrapper and its actual input can both match; prefer the input only.
    const inputs=choices.filter(e=>e.tagName==='INPUT');const list=inputs.length?inputs:choices;
    if(list.length!==1)return null;
    const input=list[0], heading=category?'Categories':'Tags';
    for(let group=input.parentElement,depth=0;group&&group!==form&&depth<10;group=group.parentElement,depth++) {
      if([...group.querySelectorAll('label,legend,h2,h3,h4,p,span,div')].some(n=>!n.contains(input)&&text(n.textContent)===heading))return {input,group};
    }
    return null;
  }
  function findasaasOption(group,index) {
    // Preserve the exact recorded suffix, never substitute a different
    // visible option or use the ordinal of a filtered list.
    const input=group.input;
    const owner=input.closest('[role="combobox"]')||input;
    const ids=(owner.getAttribute('aria-controls')||input.getAttribute('aria-controls')||owner.getAttribute('aria-owns')||'').split(/\s+/).filter(Boolean);
    const boxes=ids.map(id=>document.getElementById(id)).filter(n=>n&&isVisible(n)&&n.getAttribute('role')==='listbox');
    const id=String(input.id||owner.id||'');
    if(!/^base-ui-/.test(id)||boxes.length>1)return null;
    const wanted=document.getElementById(`${id}-${index}`);
    if(!wanted||!isVisible(wanted)||wanted.getAttribute('aria-disabled')==='true')return null;
    const option=wanted.closest('[role="option"]');
    const box=option?.closest('[role="listbox"]');
    if(!option||!box||!isVisible(box)||(boxes.length&&!boxes[0].contains(option)))return null;
    return option;
  }
  function hasFindasaasChip(group,value) {
    const wanted=text(value);if(!wanted)return false;
    return [...group.group.querySelectorAll('span,div,li,button')].some(n=>isVisible(n)&&!n.contains(group.input)&&!n.closest('[role="listbox"],[role="option"],[role="menu"]')&&text(n.textContent).replace(/\s*[×✕✖]\s*$/,'').trim()===wanted);
  }
  function findasaasImageGroup(form, kind) {
    const ids = {logo:'logo', cover:'coverImage', gallery:'galleryInput'};
    const anchor = form.querySelector('#'+ids[kind]);
    let fallback = null;
    for (let group=anchor?.parentElement;group && group!==form;group=group.parentElement) {
      const inputs=group.querySelectorAll('input[type="file"]');
      if (inputs.length>1) break;
      if (inputs.length!==1) continue;
      const candidate={group,input:inputs[0],anchor};
      if ([...group.querySelectorAll('label')].some(label=>label.htmlFor===anchor.id)) return candidate;
      fallback ||= candidate;
    }
    return fallback;
  }
  const cleanLabel = value => text(value).replace(/\s*\*\s*$/, '').toLowerCase();
  const accessibleLabel = el => text(el.getAttribute('aria-label') ||
    [...(el.labels || [])].map(l=>l.innerText || l.textContent).join(' ') ||
    el.innerText || el.textContent || el.value);
  function captionMatches(value, alternatives) {
    return alternatives.split('|').some(label=>cleanLabel(label)===cleanLabel(value));
  }
  function namedControls(root, selector, names) {
    return [...root.querySelectorAll(selector)].filter(el=>isVisible(el)&&captionMatches(accessibleLabel(el),names));
  }
  function optionChoices(kind, value, anchor, groupSelector) {
    const root = groupSelector ? document.querySelector(groupSelector) : (document.querySelector('main') || document);
    if (!root) return [];
    if(kind==='better-slot') {
      const articles=[...root.querySelectorAll('article')].filter(article=>isVisible(article)&&
        [...article.querySelectorAll('time,h2,h3,h4')].some(heading=>isVisible(heading)&&cleanLabel(heading.innerText)===cleanLabel(value)));
      if(articles.length!==1)return [];
      return [...articles[0].querySelectorAll('button')].filter(isVisible);
    }
    if(kind==='side-purpose') {
      const path={
        'I want to promote / showcase my project':'/submit/shortcut/showcase',
        'I’m seeking a co-founder / collaborator':'/submit/shortcut/cofounder',
        'I’d like to sell my project':'/submit/sell-mode',
      }[value];
      return path?[...document.querySelectorAll('a[href]')].filter(el=>isVisible(el)&&new URL(el.href).pathname===path):[];
    }
    if(kind==='tier') {
      return [...root.querySelectorAll('input[name="tier"]')].filter(el=>captionMatches(el.value,value)).flatMap(el=>{
        const label=[...(el.labels||[])].filter(isVisible);
        return label.length?label:isVisible(el)?[el]:[];
      });
    }
    if (kind==='noon-plan') {
      const exact=namedControls(root,'label,button,[role="radio"]',value+'|'+value+' plan|'+value+' launch');
      return exact.filter(el=>!exact.some(other=>other!==el&&other.contains(el)));
    }
    if (kind==='findasaas-category') return [...document.querySelectorAll('[role="option"]')].filter(el=>isVisible(el)&&cleanLabel(accessibleLabel(el))===cleanLabel(value));
    const scoped = kind==='within' ? anchor?.closest('fieldset,[role="group"],section') : root;
    if (!scoped) return [];
    let items=[...scoped.querySelectorAll('[role="option"],[role="radio"],[role="checkbox"],button,label,a,[data-value]')].filter(el=>isVisible(el)&&cleanLabel(accessibleLabel(el))===cleanLabel(value));
    if (!items.length && (kind==='card'||kind==='tiny-date'||kind==='tier')) {
      items=[...scoped.querySelectorAll('h2,h3,h4,span,strong,p')].filter(el=>isVisible(el)&&cleanLabel(el.innerText)===cleanLabel(value)).map(el=>el.closest('button,a[href],label,[role="button"],[role="radio"],[role="option"]')).filter(Boolean);
      items=[...new Set(items)];
    }
    if (!items.length) items = [...scoped.querySelectorAll('li,span,p')].filter(el=>isVisible(el)&&!el.children.length&&cleanLabel(el.textContent)===cleanLabel(value));
    return items.filter(el=>!items.some(other=>other!==el&&other.contains(el)));
  }
  function openHuntsGroup(kind){
    if(location.hostname.replace(/^www\./,'')!=='openhunts.com')return null;
    const name={ 'openhunts-category':'Categories','openhunts-platform':'Platforms','openhunts-pricing':'Pricing' }[kind];
    const form=document.querySelector('main form');if(!name||!form)return null;
    const captions=[...form.querySelectorAll('label,legend,h2,h3,h4,[role="heading"]')].filter(isVisible).filter(el=>cleanLabel(el.innerText||el.textContent)===cleanLabel(name));
    let anchors=captions.length===1?[captions[0]]:[];
    if(!anchors.length){
      const refs={
        'openhunts-category':['/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[4]/div/div/div','/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[4]/div/div/div[2]','/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[4]/div/div/div[3]'],
        'openhunts-platform':['/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[5]/div/div/div','/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[5]/div/div/div[2]','/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[5]/div/div/div[3]'],
        'openhunts-pricing':['/html/body/div[2]/div/main/div/form/div/div[2]/div/div[2]/div[3]/div/div[5]/div[2]/div/div'],
      }[kind]||[];
      anchors=refs.map(path=>document.evaluate(path,document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue).filter(el=>el&&form.contains(el)&&isVisible(el));
    }
    if(!anchors.length)return null;
    for(const anchor of anchors){
      let group=anchor;
      for(let depth=0;depth<7&&group&&form.contains(group);depth++,group=group.parentElement){
        const controls=[...group.querySelectorAll('button,[role="option"],[role="checkbox"],[role="radio"],input[type="checkbox"],input[type="radio"],label,[data-state]')].filter(isVisible);
        if(controls.length)return {root:group,controls};
      }
    }
    return null;
  }
  function openHuntsOptions(kind,value){
    const group=openHuntsGroup(kind);if(!group)return [];
    return [...new Set(group.controls.map(el=>el.control||el))].filter(el=>cleanLabel(accessibleLabel(el))===cleanLabel(value)||cleanLabel(el.innerText||el.textContent)===cleanLabel(value));
  }
  function openHuntsFreePackage(){
    if(location.hostname.replace(/^www\./,'')!=='openhunts.com')return [];
    const controls=[...document.querySelectorAll('main button,main [role="button"],main [role="radio"],main input[type="radio"],main label')].filter(isVisible);
    return controls.filter(el=>{const value=text(el.innerText||el.textContent||el.getAttribute('aria-label')||el.value);return /\bfree\b/i.test(value)&&/(?:\$\s*0(?:\.00)?|\b0\s*USD\b)/i.test(value);}).filter(el=>!controls.some(other=>other!==el&&other.contains(el)&&/\bfree\b/i.test(text(other.innerText||other.textContent))));
  }
  function openHuntsFreeWeeks(){
    let boxes=[...document.querySelectorAll('[role="listbox"],[role="menu"]')].filter(isVisible);
    if(!boxes.length)boxes=[...document.querySelectorAll('[data-radix-popper-content-wrapper]')].filter(isVisible);
    const box=boxes.length===1?boxes[0]:null;
    if(!box)return {ok:false,reason:boxes.length?'ambiguous_week_dropdown':'week_dropdown_not_open'};
    const nodes=[...box.querySelectorAll('[role="option"],[role="menuitem"],button,[data-value]')].filter(isVisible);
    const unique=[...new Set(nodes)].filter(el=>!nodes.some(other=>other!==el&&other.contains(el)));
    const options=unique.map(el=>({label:text(el.innerText||el.textContent),disabled:Boolean(el.disabled||el.getAttribute('aria-disabled')==='true'||el.hasAttribute('data-disabled')||el.closest('[aria-disabled="true"],[data-disabled]')),selected:el.getAttribute('aria-selected')==='true'||el.getAttribute('aria-checked')==='true'||el.getAttribute('data-state')==='checked',full:/\bfull\b|sold\s*out|unavailable|closed/i.test(text(el.innerText||el.textContent))})).filter(option=>option.label);
    const scroll=box.querySelector('[role="listbox"], [data-radix-scroll-area-viewport], [data-radix-scroll-area-viewport=""]')||box;
    return {ok:true,options,scrollTop:scroll.scrollTop,clientHeight:scroll.clientHeight,scrollHeight:scroll.scrollHeight,atBottom:scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-2};
  }
  function findasaasTargets(target) {
    const key=target.slice('findasaas='.length);
    if(key==='listing-created') {
      return /^\/dashboard\/listings\/(?!new(?:\/|$))[^/]+\/?$/.test(location.pathname)
        ? [...document.querySelectorAll('main, h1')].filter(isVisible).slice(0,1) : [];
    }
    if(key==='listing-form') {
      const form=findasaasForm();
      const name=form?.querySelector('#name');
      return name ? [name] : [];
    }
    if(key==='create-listing') {
      const form=findasaasForm();
      return form ? namedControls(form,'button[type="submit"],[role="button"]','Create listing|Save listing|Submit listing') : [];
    }
    if(key==='account-session') {
      if(!['https://findasaas.com','https://www.findasaas.com'].includes(location.origin))return [];
      const controls=[...document.querySelectorAll('header a,header button,header [role="button"],nav a,nav button,nav [role="button"]')].filter(el=>isVisible(el)&&!el.disabled);
      const signedOut=controls.some(el=>/^(?:log ?in|sign ?in|sign ?up|register)$/i.test(text(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||el.textContent)));
      if(signedOut)return [];
      return controls.filter(el=>/^(?:account|profile|my account|user menu|log ?out|sign ?out)$/i.test(text(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||el.textContent))||
        /(?:avatar|profile|account-menu|user-menu)/i.test(`${el.getAttribute('data-testid')||''} ${el.getAttribute('data-slot')||''}`)||
        Boolean(el.querySelector('img[alt*="avatar" i],img[alt*="profile" i],[data-slot="avatar"],[data-testid*="avatar" i]')));
    }
    if(key.endsWith('-upload')) {
      const form=findasaasForm(), slot=form && findasaasImageGroup(form,key.slice(0,-7));
      return slot ? [slot.input] : [];
    }
    if(key==='new-listing') {
      if(!['https://findasaas.com','https://www.findasaas.com'].includes(location.origin)||!/^\/dashboard\/?$/.test(location.pathname))return [];
      const controls=[...document.querySelectorAll('a,button,[role="button"],[role="link"]')].filter(e=>isVisible(e)&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'&&!e.closest('[inert],[hidden],[aria-hidden="true"]'));
      const label=e=>text(e.getAttribute('aria-label')||e.textContent).replace(/^\+\s*/, '').toLowerCase();
      const toNew=e=>{try{const u=new URL(e.getAttribute('href'),location.href);return u.origin===location.origin&&/^\/dashboard\/listings\/new\/?$/.test(u.pathname);}catch{return false;}};
      // Two observed affordances lead to the same listing workflow. Prefer the
      // exact visible New listing control; otherwise the Create listing button.
      for(const matches of [controls.filter(e=>toNew(e)&&label(e)==='new listing'),controls.filter(e=>toNew(e)&&label(e)==='create listing'),controls.filter(e=>label(e)==='new listing'),controls.filter(e=>label(e)==='create listing')]) {
        if(matches.length)return matches.length===1?matches:[];
      }
      return [];
    }
    const kind=key.startsWith('category')?'category':'tag';
    const group=findasaasGroup(kind);if(!group)return [];
    if(key==='category-input'||key==='tag-input')return [group.input];
    if(/^category-option-[13]$/.test(key)){const option=findasaasOption(group,key.at(-1));return option?[option]:[];}
    if(key==='tag-add')return [...group.group.querySelectorAll('button,[role="button"]')].filter(e=>isVisible(e)&&!e.disabled&&text(e.getAttribute('aria-label')||e.textContent)==='Add');
    return [];
  }
  // Resolve a boolean field by its accessible label, regardless of its
  // generated ID, framework or visual control type.
  function booleanControl(wantedLabel, fallbackTargets=[]) {
    const wanted=cleanLabel(wantedLabel||'');if(!wanted)return null;
    const selector='input[type="checkbox"],[role="checkbox"],[role="switch"],button[aria-checked],button[aria-pressed],button[data-state="checked"],button[data-state="unchecked"]';
    const controls=[...new Set(roots.flatMap(root=>[...root.querySelectorAll(selector)]))]
      .filter(el=>!['radio','menuitemradio'].includes(el.getAttribute('role'))&&el.type!=='radio');
    const native=el=>el.tagName==='INPUT'&&el.type==='checkbox';
    const disabled=el=>Boolean(el.disabled||el.getAttribute('aria-disabled')==='true'||el.matches?.(':disabled')||el.closest?.('[inert]'));
    const visible=el=>isVisible(el)&&!disabled(el);
    const clickable=el=>{if(!visible(el))return false;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>=3&&r.height>=3&&s.pointerEvents!=='none'&&(Number(s.opacity)!==0||native(el));};
    const hidden=el=>{if(!isVisible(el))return true;const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width<3||r.height<3||Number(s.opacity)===0||s.pointerEvents==='none';};
    const state=el=>{
      if(native(el)){if(el.indeterminate)return null;return typeof el.checked==='boolean'?el.checked:null;}
      const raw=el.getAttribute('aria-checked')??el.getAttribute('aria-pressed')??el.getAttribute('data-state');
      return [true,'true','checked'].includes(raw)?true:[false,'false','unchecked'].includes(raw)?false:null;
    };
    const matches=[];
    for(const control of controls){
      const labels=[...new Set([...(control.labels||[]),...roots.flatMap(root=>[...root.querySelectorAll('label')].filter(label=>label.control===control||(control.id&&label.htmlFor===control.id)))])];
      const ids=(control.getAttribute('aria-labelledby')||'').split(/\s+/).filter(Boolean);
      const names=[control.getAttribute('aria-label'),control.getAttribute('title'),control.innerText,control.textContent,...labels.map(label=>label.innerText||label.textContent),...ids.map(id=>document.getElementById(id)?.textContent)];
      let row=null;
      for(let node=control.parentElement,depth=0;node&&node!==document.body&&depth<8;node=node.parentElement,depth++){
        if(text(node.textContent)===wantedLabel.trim()&&controls.filter(item=>node.contains(item)).length<=2){row=node;break;}
      }
      if(!names.some(name=>cleanLabel(name)===wanted)&&!row)continue;
      const label=labels.find(item=>cleanLabel(item.innerText||item.textContent)===wanted&&clickable(item));
      const clickTarget=label||(clickable(control)?control:null);
      matches.push({control,row,clickTarget,checked:state(control)});
    }
    let match=matches.length===1?matches[0]:null;
    if(!match&&matches.length===2){
      const input=matches.find(item=>native(item.control)),custom=matches.find(item=>!native(item.control));
      if(input&&custom&&input.row&&input.row===custom.row&&hidden(input.control)&&clickable(custom.control)&&!disabled(input.control)&&input.checked===custom.checked)match={...custom,clickTarget:custom.clickTarget||custom.control};
    }
    if(match&&match.checked!==null&&!disabled(match.control)&&match.clickTarget)return match;
    // Recorded locators are fallbacks only. Resolve one locator to one
    // checkbox and stop there, even when another fallback points to the same
    // control, so a retry cannot toggle twice.
    for(const target of Array.isArray(fallbackTargets)?fallbackTargets:[]) {
      if(typeof target!=='string'||target.length>4000)continue;
      const located=findAll(target);
      if(located.length!==1)continue;
      const node=located[0];
      const related=[
        ...(checkable(node)?[node]:[]),
        ...(checkable(node?.control)?[node.control]:[]),
        ...(node?.querySelectorAll?[...node.querySelectorAll(selector)].filter(checkable):[]),
      ];
      const unique=[...new Set(related)];
      if(unique.length!==1)continue;
      const control=unique[0];
      if(disabled(control))continue;
      const labels=[...new Set([...(control.labels||[]),...roots.flatMap(root=>[...root.querySelectorAll('label')].filter(label=>label.control===control||(control.id&&label.htmlFor===control.id)))])];
      const label=labels.find(item=>clickable(item)&&cleanLabel(item.innerText||item.textContent)===wanted)||labels.find(clickable);
      const clickTarget=label||(clickable(control)?control:null);
      const checked=state(control);
      if(checked!==null&&clickTarget)return {control,row:null,clickTarget,checked};
    }
    return null;

    function checkable(el){return !!el&&(native(el)||['checkbox','switch'].includes(el.getAttribute?.('role'))||el.tagName==='BUTTON'&&(el.hasAttribute?.('aria-checked')||el.hasAttribute?.('aria-pressed')||['checked','unchecked'].includes(el.getAttribute?.('data-state'))));}
  }
  function betterLaunchTargets(kind,fallbackTargets=[]){
    if(!['betterlaunch.co','betterlaunch.app'].includes(location.hostname.replace(/^www\./,'').toLowerCase()))return [];
    const visible=el=>isVisible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&!el.closest('[hidden],[inert],[aria-hidden="true"]');
    const label=el=>text(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||el.textContent);
    const controls=[...document.querySelectorAll('button,a,[role="button"],[role="link"]')].filter(visible);
    const productButtons=controls.filter(el=>/^submit a product$/i.test(text(el.innerText||el.textContent)));
    const productHeading=[...document.querySelectorAll('h1,h2,h3,[role="heading"]')].filter(visible).find(el=>/^your products$/i.test(text(el.innerText||el.textContent)));
    const profile=controls.filter(el=>/account|profile|user menu|avatar|sign out|log out/i.test([el.getAttribute('aria-label'),el.getAttribute('title'),el.innerText,el.textContent].join(' '))||
      /(?:avatar|profile|user-menu|account-menu)/i.test(`${el.getAttribute('data-testid')||''} ${el.getAttribute('data-slot')||''}`)||
      Boolean(el.querySelector('img[alt*="avatar" i],img[alt*="profile" i],[data-slot="avatar"],[data-testid*="avatar" i]')));
    if(kind==='products'){
      if(!/^\/dashboard\/products\/?$/i.test(location.pathname))return [];
      return productHeading?[productHeading]:productButtons.length===1?productButtons:profile.length===1?profile:[];
    }
    if(kind==='product-form'){
      const forms=[...document.querySelectorAll('main form,form')].filter(visible);
      const candidates=forms.filter(form=>Boolean(form.querySelector('#logo-upload,input[type="file"]'))&&
        Boolean(form.querySelector('input:not([type="file"]),textarea,select')));
      return candidates.length===1?candidates:[];
    }
    if(kind==='submit-product'){
      if(/^\/dashboard\/products\/?$/i.test(location.pathname))return productButtons.length===1?productButtons:[];
      return [];
    }
    if(kind==='login-entry'){
      const loginPath=/\/(?:login|log-in|sign-in|signin|signup|sign-up|register|auth)(?:\/|$)/i.test(location.pathname);
      const dialogs=[...new Set(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open],[id^="headlessui-dialog-panel-"]'))].filter(visible);
      const authDialog=dialogs.some(dialog=>/\b(?:sign in|log in|sign up|create account|continue with google)\b/i.test(text(dialog.innerText||dialog.textContent))&&
        [...dialog.querySelectorAll('button,[role="button"],input[type="email"],input[type="password"]')].some(visible));
      const authForm=[...document.querySelectorAll('form')].some(form=>visible(form)&&
        [...form.querySelectorAll('input[type="email"],input[type="password"],button,[role="button"],input[type="submit"]')].some(visible)&&
        /\b(?:sign in|log in|sign up|continue with google)\b/i.test(text(form.innerText||form.textContent)));
      if(!loginPath&&!authDialog&&!authForm)return [];
      const pattern=/^(?:log ?in|sign ?in|sign ?up|create account|register|continue with google|sign in with google|sign up with google)$/i;
      const semantic=controls.filter(el=>pattern.test(label(el)));
      if(semantic.length===1)return semantic;
      const references=[...(Array.isArray(fallbackTargets)?fallbackTargets:[]),'xpath=/html/body/main/div/div/div/div[2]/div[3]/div[2]/div/div/div[2]/div/div/button'];
      for(const target of [...new Set(references)]) {
        if(typeof target!=='string'||target.length>4000)continue;
        const located=findAll(target);
        if(located.length!==1)continue;
        const node=located[0],button=node.matches?.('button,[role="button"],a,[role="link"]')?node:node.closest?.('button,[role="button"],a,[role="link"]');
        if(button&&visible(button))return [button];
      }
      return [];
    }
    if(kind==='logo-confirm'){
      const state=betterLaunchLogoState();
      return state.dialogVisible&&state.previewVisible&&state.confirmButton?[state.confirmButton]:[];
    }
    if(kind==='google-signup'){
    const dialogs=[...new Set(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open],[id^="headlessui-dialog-panel-"]'))].filter(isVisible);
    const roots=dialogs.filter(el=>!dialogs.some(other=>other!==el&&other.contains(el)));
    if(roots.length!==1)return [];
    const dialog=roots[0],isGoogle=el=>{
      const labels=[label(el),...[...el.querySelectorAll('[aria-label],[title],img[alt],svg title')].map(node=>node.getAttribute('aria-label')||node.getAttribute('title')||node.getAttribute('alt')||node.textContent)];
      return labels.some(value=>/(?:google.*(?:sign ?in|sign ?up|continue)|(?:sign ?in|sign ?up|continue).*google)/i.test(text(value)));
    };
    // Keep the exact recorded selector as a verified fallback. Its generated
    // Headless UI ID may change; the active-dialog semantic locator is primary.
    const recorded=document.evaluate('//*[@id="headlessui-dialog-panel-_r_e_"]/div[3]/div[3]/div[2]/div/div/div[2]/div/div/button',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
    if(recorded&&dialog.contains(recorded)&&recorded.tagName==='BUTTON'&&visible(recorded)&&isGoogle(recorded))return [recorded];
    const buttons=[...dialog.querySelectorAll('button,[role="button"]')].filter(visible).filter(isGoogle);
    return buttons.length===1?buttons:[];
    }
    return [];
  }
  function betterLaunchLogoState(){
    if(!['betterlaunch.co','betterlaunch.app'].includes(location.hostname.replace(/^www\./,'').toLowerCase()))return {ok:false};
    const visible=el=>isVisible(el)&&!el.closest('[hidden],[inert],[aria-hidden="true"]');
    const dialogs=[...new Set(document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open],[id^="headlessui-dialog-panel-"]'))].filter(visible);
    const roots=dialogs.filter(el=>!dialogs.some(other=>other!==el&&other.contains(el)));
    const dialog=roots.length===1?roots[0]:null;
    const imageReady=el=>visible(el)&&(el.tagName==='IMG'?el.complete&&el.naturalWidth>0:el.tagName==='CANVAS'?el.width>0&&el.height>0:el.getAttribute('role')==='img');
    const previewNodes=root=>root?[...root.querySelectorAll('img,canvas,[role="img"]')].filter(imageReady):[];
    const dialogPreviews=previewNodes(dialog);
    const input=document.getElementById('logo-upload');
    const logoRoots=[];
    if(input){
      for(let node=input.parentElement,depth=0;node&&node!==document.body&&depth<6;node=node.parentElement,depth++){
        logoRoots.push(node);
        if(node.tagName==='FORM')break;
      }
      for(const label of input.labels||[])if(label)logoRoots.push(label.parentElement||label);
    }
    for(const label of [...document.querySelectorAll('label')].filter(el=>/^(?:product )?logo$/i.test(text(el.innerText||el.textContent)))){
      for(let node=label,depth=0;node&&node!==document.body&&depth<5;node=node.parentElement,depth++){
        logoRoots.push(node);
        if(node.tagName==='FORM')break;
      }
    }
    const logoImages=[...new Set(logoRoots.flatMap(previewNodes))];
    const buttons=dialog?[...dialog.querySelectorAll('button,[role="button"]')].filter(el=>visible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'):[];
    const positive=/^(?:confirm|apply|save|use (?:this )?(?:image|logo)|crop(?: and save)?|done|continue|add logo|upload)$/i;
    let confirmButtons=buttons.filter(el=>positive.test(text(el.getAttribute('aria-label')||el.innerText||el.textContent)));
    if(!confirmButtons.length)confirmButtons=buttons.filter(el=>el.type==='submit');
    // The recorded control was the second of a Cancel/Confirm pair. Keep that
    // relationship as a fallback when the dialog's copy changes, while still
    // requiring one unique visible dialog and exactly two enabled actions.
    if(!confirmButtons.length&&buttons.length===2&&/^(?:cancel|close|back|keep editing)$/i.test(text(buttons[0].getAttribute('aria-label')||buttons[0].innerText||buttons[0].textContent))&&
      !/^(?:cancel|close|back|keep editing)$/i.test(text(buttons[1].getAttribute('aria-label')||buttons[1].innerText||buttons[1].textContent)))confirmButtons=[buttons[1]];
    const alerts=dialog?[...dialog.querySelectorAll('[role="alert"],[data-error],.text-destructive,.error')].filter(visible):[];
    const files=input?.files?[...input.files].map(file=>({name:String(file.name||''),size:Number(file.size)||0,type:String(file.type||'')})):[];
    return {ok:true,inputFound:Boolean(input),dialogVisible:Boolean(dialog),previewVisible:dialogPreviews.length>0,confirmVisible:confirmButtons.length===1,
      confirmButton:confirmButtons.length===1?confirmButtons[0]:null,logoApplied:!dialog&&logoImages.length>0,
      previewLabel:logoImages.map(image=>text(image.getAttribute('alt')||image.getAttribute('title')||'')).find(Boolean)||'',files,
      error:alerts.map(el=>text(el.innerText||el.textContent)).join(' ').slice(0,500)};
  }
  function shipgrowthTargets(target) {
    if(location.hostname!=='shipgrowth.dev'&&location.hostname!=='www.shipgrowth.dev')return [];
    const visible=(el)=>isVisible(el)&&!el.closest('[hidden],[aria-hidden="true"],[inert]');
    const enabled=el=>visible(el)&&!el.disabled&&!el.closest('[aria-disabled="true"],[data-disabled]');
    if(target==='shipgrowth=session'){
      const header=document.querySelector('header');if(!header)return [];
      const controls=[...header.querySelectorAll('button,a,[role="button"]')].filter(enabled);
      const signedOut=controls.some(e=>/^(?:log in|login|sign in|sign up|register)$/i.test(text(e.getAttribute('aria-label')||e.innerText||e.textContent)));
      if(signedOut)return [];
      return controls.filter(e=>/account|profile|user menu|avatar|sign out|log out/i.test([e.getAttribute('aria-label'),e.getAttribute('title'),e.innerText].join(' '))||e.querySelector('img[alt*="avatar" i],img[alt*="profile" i],[data-slot="avatar"],[data-slot="avatar-fallback"]')|| (e.getAttribute('aria-haspopup')==='menu'&&/^[A-Z]$/.test(text(e.innerText))));
    }
    if(target==='shipgrowth=analyze'){
      if(location.pathname!=='/submit/free-submit')return [];
      const label=e=>/^Analyze My Website$/i.test(text(e.innerText||e.textContent));
      const recorded=document.evaluate('/html/body/div[2]/div[3]/section/div/button',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
      if(recorded&&recorded.tagName==='BUTTON'&&enabled(recorded)&&label(recorded))return [recorded];
      const candidates=[...document.querySelectorAll('button,[role="button"]')].filter(e=>enabled(e)&&label(e));
      return candidates.length===1?candidates:[];
    }
    if(target==='shipgrowth=login'||target==='shipgrowth=google'){const re=target.endsWith('=login')?/^(?:log in|login|sign in|sign up|register)$/i:/^(?:continue with google|sign in with google|sign up with google|google)$/i;const candidates=[...document.querySelectorAll('button,a,[role="button"]')].filter(e=>enabled(e)&&re.test(text(e.getAttribute('aria-label')||e.innerText||e.textContent)));if(candidates.length===1)return candidates;if(candidates.length===0&&target==='shipgrowth=login'&&!shipgrowthTargets('shipgrowth=session').length){const recorded=document.evaluate('/html/body/div[2]/header/div/div/div/div[2]/div/div[2]/span',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;if(recorded&&enabled(recorded)&&recorded.closest('header')&&!/^[A-Z]$/.test(text(recorded.innerText)))return [recorded];}return [];}
    const freeAction=e=>/^(?:publish free|publish for free|queue(?: for free| submission)?|schedule(?: publication| submission| launch)?|submit(?: for free)?|publish|join (?:the )?queue)(?:\s*[–—-]\s*\$0)?$/i.test(text(e.innerText||e.textContent));
    const triggers=[...document.querySelectorAll('[role="combobox"],[aria-haspopup="listbox"]')].filter(e=>isVisible(e)&&!e.disabled);
    const free=triggers.map(el=>{let card=el.parentElement;while(card&&(!/Free\s*[–—-]\s*Queue/i.test(card.innerText||'')||![...card.querySelectorAll('button')].some(b=>b!==el&&freeAction(b))))card=card.parentElement;return {el,card};}).filter(x=>x.card&&!/Publish Basic|Publish Pro/i.test(x.card.innerText||''));
    if(free.length!==1)return [];
    const {el,card}=free[0];
    if(target==='shipgrowth=queue-dropdown')return [el];
    const parse=v=>{const m=text(v).match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?\s*[–—-]\s*\((\d+)\s*\/\s*(\d+)\)$/);if(!m)return null;const month=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[1].slice(0,3).toLowerCase());const now=new Date();now.setHours(0,0,0,0);const year=m[3]?Number(m[3]):now.getFullYear();const day=Number(m[2]);const date=new Date(year,month,day);if(month<0||date.getMonth()!==month||(m[3]&&date<now)||Number(m[4])>=Number(m[5])||Number(m[5])!==3)return null;return {date:+date,label:text(v),explicitYear:Boolean(m[3])};};
    if(target==='shipgrowth=available-slot'){
      const menuId=el.getAttribute('aria-controls');const menu=menuId?document.getElementById(menuId):null;
      const menus=menu&&visible(menu)?[menu]:[...document.querySelectorAll('[role="listbox"]')].filter(visible);
      if(menus.length!==1)return [];
      const options=[...menus[0].querySelectorAll('[role="option"]')].filter(node=>!node.disabled&&!node.closest('[aria-disabled="true"],[data-disabled],[hidden]')).map(node=>({node,slot:parse(node.innerText||node.textContent)})).filter(x=>x.slot);
      // The queue is supplied in site order. A yearless label is not a calendar timestamp.
      // Trust the enabled state and capacity rather than guessing its year.
      if(options.every(x=>x.slot.explicitYear))options.sort((a,b)=>a.slot.date-b.slot.date);
      return options.length?[options[0].node]:[];
    }
    if(target==='shipgrowth=free-publish'){
      if(!parse(el.innerText||el.textContent)||el.getAttribute('aria-expanded')==='true')return [];
      const buttons=[...card.querySelectorAll('button')].filter(b=>b!==el&&enabled(b)&&freeAction(b));
      return buttons.length===1?buttons:[];
    }
    return [];
  }
  function findAll(target, fallbackTargets=[]) {
    if (!target) return document.activeElement ? [document.activeElement] : [];
    if(target.startsWith('openhunts=')){
      if(location.hostname.replace(/^www\./,'')!=='openhunts.com')return [];
      const kind=target.slice('openhunts='.length);
      if(['categories','platforms','pricing'].includes(kind))return openHuntsGroup(`openhunts-${kind==='categories'?'category':kind==='platforms'?'platform':'pricing'}`)?.controls.slice(0,1)||[];
      if(kind==='validated-next')return [...document.querySelectorAll('main form button,main form [role="button"]')].filter(el=>isVisible(el)&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&/^next(?: step)?$/i.test(text(el.innerText||el.textContent)));
      if(kind==='advance-scheduling')return [...document.querySelectorAll('main button,main [role="button"]')].filter(el=>isVisible(el)&&!el.disabled&&/^(?:launch\s*&\s*submit|launch and submit|next)$/i.test(text(el.innerText||el.textContent)));
      if(kind==='free-package')return openHuntsFreePackage();
      if(kind==='free-week-trigger')return [...document.querySelectorAll('main button,main [role="combobox"],main [aria-haspopup="listbox"]')].filter(el=>isVisible(el)&&!el.disabled&&/select week|choose week|launch week/i.test(text(el.getAttribute('aria-label')||el.innerText||el.textContent)));
      if(kind.startsWith('free-option:')){let label='';try{label=decodeURIComponent(kind.slice(12));}catch{return [];}const info=openHuntsFreeWeeks();if(!info.ok)return [];const boxes=[...document.querySelectorAll('[role="listbox"],[role="menu"],[data-radix-popper-content-wrapper]')].filter(isVisible);if(boxes.length!==1)return [];return [...boxes[0].querySelectorAll('[role="option"],[role="menuitem"],button,[data-value]')].filter(el=>isVisible(el)&&text(el.innerText||el.textContent)===label&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&!el.hasAttribute('data-disabled')&&!/\bfull\b|sold\s*out|unavailable|closed/i.test(text(el.innerText||el.textContent)));}
      return [];
    }
    if (target.startsWith('any=')) {
      for (const selector of target.slice(4).split('||')) {
        const matches=findAll(selector).filter(el=>isVisible(el)||el.type==='file');
        if (matches.length) return matches;
      }
      return [];
    }
    if (target.startsWith('role=')) {
      const [role,...label]=target.slice(5).split(':');
      const selector={button:'button,[role="button"],input[type="submit"]',link:'a[href],[role="link"]',heading:'h1,h2,h3,h4,h5,h6,[role="heading"]',option:'[role="option"]'}[role];
      return selector && label.length ? roots.flatMap(root=>namedControls(root,selector,label.join(':'))) : [];
    }
    if (target.startsWith('input=')) {
      const names=target.slice(6);
      return roots.flatMap(root=>[...root.querySelectorAll('input:not([type="file"]):not([type="hidden"]),textarea,select,[contenteditable="true"],[role="combobox"]')].filter(el=>isVisible(el)&&
        [accessibleLabel(el),el.getAttribute('placeholder'),el.getAttribute('name'),el.id].some(v=>v&&captionMatches(v,names))));
    }
    if(target.startsWith('boolean=')){
      const match=booleanControl(target.slice('boolean='.length),fallbackTargets);return match?[match.clickTarget]:[];
    }
    if(target.startsWith('betterlaunch='))return betterLaunchTargets(target.slice('betterlaunch='.length),fallbackTargets);
    if (target.startsWith('upload=')) {
      const names=target.slice(7);
      const files=[...document.querySelectorAll('input[type="file"]')];
      return files.filter(el=>{
        if ([accessibleLabel(el),el.id,el.name].some(v=>v&&captionMatches(v,names))) return true;
        for (let group=el.parentElement;group && group!==document.body;group=group.parentElement) {
          if(group.querySelectorAll('input[type="file"]').length!==1) break;
          if([...group.querySelectorAll('label,legend,h2,h3,h4,button')].some(label=>captionMatches(accessibleLabel(label),names)))return true;
        }
        return false;
      });
    }
    if (target.startsWith('platform=')) {
      const key=target.slice(9);
      const selector='button,a[href],[role="button"],[role="link"]';
      const body=text(document.body?.innerText).slice(0,16000);
      const main=document.querySelector('main')||document;
      if(key==='receipt')return /(?:your (?:app|product|tool|project|listing|startup|launch) (?:has been |was |is )?(?:submitted|created|scheduled|received)|submission (?:has been )?received|thank(?:s| you) for (?:your )?submit(?:ting|tal)|thank you for (?:your )?submission)/i.test(body)?[document.body]:[];
      if(key==='try-receipt')return location.pathname==='/my-products'&&new URLSearchParams(location.search).get('success')==='true'?[document.body]:[];
      if(key==='tiny-product-created')return /^\/dashboard\/products\/\d+(?:\/|$)/.test(location.pathname)?[document.body]:[];
      if(key==='tiny-launch-created')return /launch (?:scheduled|confirmed)|successfully scheduled/i.test(body)?[document.body]:[];
      if(key==='tiny-launch-config')return [...main.querySelectorAll('a[href]')].filter(e=>isVisible(e)&&/\/dashboard\/products\/\d+\/launch$/.test(new URL(e.href).pathname));
      if(key==='llama-session') {
        const website=document.getElementById('website');
        return website&&isVisible(website)&&!findAll('platform=google').length?[website]:[];
      }
      if(key==='tinystartups-session') {
        const account=[...document.querySelectorAll('header button,header a,header [role="button"]')].filter(e=>isVisible(e)&&/^(?:account|profile|menu for .+|sign out|log out|[A-Z])$/i.test(accessibleLabel(e)));
        return !findAll('platform=login').length&&account.length?[account[0]]:[];
      }
      if(key==='side-type')return location.pathname==='/submit/type'?[...document.querySelectorAll('a[href^="/submit/shortcut/"]')].filter(isVisible).slice(0,1):[];
      if(key.startsWith('side-')){
        const labels={'side-name':'Project name','side-tagline':'Please pitch your project in one sentence','side-homepage':'Project homepage','side-markets':'Select up to 5 markets related to this project','side-project-type':'Project type|What type of project is it?'};
        const captions=[...main.querySelectorAll('label,legend,div,span')].filter(e=>isVisible(e)&&captionMatches(e.textContent,labels[key]||'')&&!Array.from(e.children).some(child=>captionMatches(child.textContent,labels[key]||'')));
        for(const caption of captions){
          for(let group=caption.parentElement;group&&group!==main;group=group.parentElement){
            const controls=[...group.querySelectorAll(key==='side-markets'?'[role="combobox"],.multiselect__select,.multiselect__tags':key==='side-project-type'?'select':'input:not([type="hidden"]),textarea')].filter(isVisible);
            if(controls.length===1)return controls;
            if(controls.length>1)break;
          }
        }
        return [];
      }
      const names={google:'Continue with Google|Login with Google|Log in with Google|Sign in with Google|Sign up with Google|Google',login:'Login|Log in|Sign in|Log in / Sign up',signup:'Sign up|Register|Create an account|Create account'};
      if (key==='google') {
        const exact=namedControls(document,selector,names.google);
        if(exact.length)return exact;
        const provider=[...document.querySelectorAll('button[title],button[data-provider]')].filter(e=>isVisible(e)&&/google/i.test(e.title||e.dataset.provider||''));
        if(provider.length)return provider;
        return [...document.querySelectorAll('a[href^="/auth/google"],a[href*="/oauth2/authorization/google"],button[data-provider="google"]')].filter(isVisible);
      }
      return names[key]?namedControls(document,selector,names[key]):[];
    }
    if(target.startsWith('curateclick=')){
      if(location.hostname.replace(/^www\./,'')!=='curateclick.com'||(!location.pathname.startsWith('/submit')&&target!=='curateclick=confirm'))return [];
      const key=target.split('=')[1];
      const labels={website:/^product url$/i,title:/^product title$/i,summary:/^product summary$/i,description:/^product description$/i,category:/^category$/i,pricing:/^product pricing$/i,tags:/^tags$/i};
      const form=[...document.querySelectorAll('form')].filter(f=>isVisible(f)&&/product summary/i.test(f.innerText));
      const root=form.length===1?form[0]:document;
      if(key==='confirm'){
        const dialogs=[...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open]')].filter(isVisible);
        if(dialogs.length!==1)return [];
        const dialog=dialogs[0];
        if(!/submit|listing|product|confirm/i.test(dialog.innerText))return [];
        if(/\b(?:pay|purchase|checkout)\b|\$[1-9]/i.test(dialog.innerText))return [];
        const buttons=[...dialog.querySelectorAll('button')].filter(e=>isVisible(e)&&!e.disabled);
        const recorded=document.evaluate('//*[@id="radix-_r_j_"]/div[4]/button',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
        if(recorded&&buttons.includes(recorded)&&!/cancel|back|pay|purchase/i.test(text(recorded.innerText)))return [recorded];
        const primary=buttons.filter(e=>/^(?:confirm(?: submission)?|submit(?: product)?|continue)$/i.test(text(e.innerText)));
        if(primary.length)return primary;
        return buttons.filter(e=>/^(?:done|okay|ok|got it|close)$/i.test(text(e.innerText))); 
      }
      if(key==='submit')return [...root.querySelectorAll('button')].filter(e=>isVisible(e)&&!e.disabled&&/^submit product$/i.test(text(e.innerText)));
      if(!labels[key])return [];
      const fields=[...root.querySelectorAll('input,select,textarea,[contenteditable="true"]')].filter(e=>isVisible(e)&&(labels[key].test(text(labelFor(e)).replace(/\s*\*\s*$/,''))||[...root.querySelectorAll('label')].some(l=>labels[key].test(text(l.innerText).replace(/\s*\*\s*$/,''))&&(l.control===e||l.contains(e)))));
      if(fields.length===1)return fields;
      if(fields.length>1)return [];
      if(key==='description')return [...root.querySelectorAll('textarea')].filter(e=>isVisible(e)&&/describe your product/i.test(e.placeholder||''));
      if(['category','pricing','tags'].includes(key)){const matches=[...root.querySelectorAll(key==='tags'?'input[id]':'select[id]')].filter(e=>isVisible(e)&&e.id.endsWith('-'+key));if(matches.length)return matches;}
      const suffix={website:'_r_e_-form-item',title:'_r_f_-form-item',summary:'_r_g_-form-item',category:'_r_h_-category',pricing:'_r_h_-pricing',tags:'_r_h_-tags'}[key];
      const old=suffix&&document.getElementById(suffix);return old&&isVisible(old)?[old]:[];
    }
    if(target.startsWith('noonlaunch=')){
      if(location.hostname.replace(/^www\./,'')!=='noonlaunch.com')return [];
      const launchReady=()=>{const main=document.querySelector('main');if(!main)return false;const first=main.querySelector('input[type=url]');const firstLabels=[...main.querySelectorAll('label')].some(e=>isVisible(e)&&/^website(?: url)?(?: autofill from site)?$/i.test(text(e.innerText)));return !(first&&isVisible(first))&&!firstLabels&&/\b(?:launch date|launch plan|choose.*launch|pricing|free launch|step 2 of 2)\b/i.test(main.innerText||'');};
      const root=document.querySelector('main') || document;
      const key=target.slice(11);
      if(key==='login')return findAll('platform=login');
      if(key==='product-logo')return location.pathname==='/submit'&&!launchReady()?findAll('upload=Logo|Product logo|logo'):[];
      if(key==='categories')return location.pathname==='/submit'&&!launchReady()?namedControls(root,'legend,label,h2,h3,h4,p,span','Categories|Category').slice(0,1):[];
      if(key==='product-next')return location.pathname==='/submit'&&!launchReady()?namedControls(root,'button','Next|Continue'):[];
      if(key==='plan')return launchReady()?optionChoices('noon-plan','Free',null):[];
      if(key==='launch-next')return launchReady()?namedControls(root,'button','Continue|Next|Review launch|Schedule launch|Submit product'):[];
      if(key==='review'||key==='confirm') {
        const dialogs=[...document.querySelectorAll('[role="dialog"],dialog[open], [role="alertdialog"]')].filter(isVisible);
        const region=dialogs.length===1 ? dialogs[0] : root;
        return namedControls(region,'button',key==='review'?'Continue|Review|Schedule launch|Submit product':'Confirm|Confirm launch|Confirm submission|Launch product|Publish product');
      }
      if(target==='noonlaunch=session'){
        const controls=[...document.querySelectorAll('header button,nav button,header a,nav a,header [role=button],nav [role=button],header [aria-haspopup],nav [aria-haspopup]')].filter(e=>isVisible(e)&&!e.disabled);
        if(controls.some(e=>/^(?:login|log in|sign in|sign up|register)$/i.test(text(e.getAttribute('aria-label')||e.innerText))))return [];
        const profile=controls.filter(e=>/account|profile|avatar|log out/i.test([e.getAttribute('aria-label'),e.title,e.innerText].join(' '))||/^[A-Z]$/.test(text(e.innerText))||e.querySelector('img[alt*="avatar" i]'));
        if(profile.length)return [profile[0]];
        const avatars=[...document.querySelectorAll('header [data-slot=avatar],nav [data-slot=avatar],header [data-slot=avatar-fallback],nav [data-slot=avatar-fallback],header img[alt*=avatar i],nav img[alt*=avatar i],header [aria-label*=profile i],nav [aria-label*=profile i]')].filter(isVisible);
        if(avatars.length)return [avatars[0]];
        const initials=[...document.querySelectorAll('header span,nav span,header div,nav div')].filter(e=>isVisible(e)&&e.children.length===0&&/^[A-Z]$/.test(text(e.innerText)));
        return initials.length===1?initials:[];
      }
      if(target==='noonlaunch=submit-link'){
        if(!findAll('noonlaunch=session').length)return [];
        return [...document.querySelectorAll('a,button,[role=link],[role=button]')].filter(e=>isVisible(e)&&!e.disabled&&/^submit product$/i.test(text(e.innerText||e.textContent))&&(e.tagName!=='A'||new URL(e.href,location.href).pathname==='/submit'));
      }
      if(target.startsWith('noonlaunch=product-')){
        if(location.pathname!=='/submit'||launchReady())return [];
        const key=target.split('product-')[1];const re={website:/^website(?: url)?(?: autofill from site)?$/i,name:/^product name$/i,tagline:/^tagline(?: \d+ \/ \d+)?$/i,description:/^description(?: \d+ \/ \d+)?$/i}[key];
        if(!re)return [];
        const fields=[...document.querySelectorAll('main input:not([type=file]),main textarea')].filter(e=>isVisible(e)&&!e.readOnly&&!e.disabled&&(re.test(text(labelFor(e)))||[...(e.labels||[])].some(l=>re.test(text(l.innerText)))));
        if(fields.length===1)return fields;
        if(fields.length>1)return [];
        const names={website:'website|websiteUrl|url|Website URL',name:'name|productName|Product name',tagline:'tagline',description:'description'};
        return findAll('input='+names[key]).filter(el=>root.contains(el)&&!el.readOnly&&!el.disabled);
      }
      if(target==='noonlaunch=free-plan')return launchReady()?[...document.querySelectorAll('main button,main label,main [role="radio"]')].filter(e=>isVisible(e)&&/^free(?: launch| plan)?$/i.test(text(e.innerText))):[];
      if(target.startsWith('noonlaunch=launch:'))return launchReady()?findAll(target.slice('noonlaunch=launch:'.length)):[];
    }
    if(target==='xpath=/html/body/main/div/div[2]/div[6]/button/span'&&location.hostname?.replace(/^www\./,'')==='directree.io'){
      const old=document.evaluate('/html/body/main/div/div[2]/div[6]/button/span',document,null,XPathResult.FIRST_ORDERED_NODE_TYPE,null).singleNodeValue;
      if(old&&isVisible(old)&&!old.closest('button')?.disabled)return [old];
      const candidates=[...document.querySelectorAll('main button,main a')].filter(e=>isVisible(e)&&!e.disabled&&/^(?:claim listing|claim tool|claim this listing|claim this tool)$/i.test(text(e.innerText)));
      return candidates.length===1?candidates:[];
    }
    if(target.startsWith('shipgrowth='))return shipgrowthTargets(target);
    if(target.startsWith('findasaas='))return findasaasTargets(target);
    let kind = 'css', body = target;
    const prefix = /^(css|id|name|xpath|linkText|link|label|role)=(.*)$/s.exec(target);
    if (prefix) [, kind, body] = prefix;
    const out = [];
    if (kind === 'xpath') {
      const list = document.evaluate(body, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < list.snapshotLength; i++) {
        const el = list.snapshotItem(i);
        if (el?.nodeType === Node.ELEMENT_NODE) out.push(el);
      }
      // Some React Select renders replace option subtrees after focus. The
      // fallback still identifies the *same* recorded group and ordinal, not
      // a similar-looking option in an unrelated dropdown.
      if (!out.length) {
        const recorded = reactOption(target);
        if (recorded) {
          const box = reactListbox(recorded.group);
          const options = box ? [...box.querySelectorAll('[role="option"]')] : [];
          const exact = box?.querySelector(`[id="react-select-${recorded.group}-option-${recorded.index}"]`);
          const option = exact || options[recorded.index];
          if (option && isVisible(box) && isVisible(option)) {
            const child = /\/div\/span$/.test(body) ? option.querySelector('div span') || option.querySelector('span') : null;
            out.push(child || option);
          }
        }
      }
    } else for (const root of roots) {
      if (kind === 'css') out.push(...root.querySelectorAll(body));
      if (kind === 'id') out.push(...root.querySelectorAll('[id]'));
      if (kind === 'name') out.push(...root.querySelectorAll('[name]'));
      if (kind === 'linkText' || kind === 'link') {
        out.push(...[...root.querySelectorAll('a,[role="link"]')].filter(el => text(el.textContent) === text(body)));
      }
      if (kind === 'label') {
        for (const label of root.querySelectorAll('label')) {
          if (text(label.textContent) !== text(body)) continue;
          const el = label.control || label.querySelector('input,select,textarea,[contenteditable="true"]');
          if (el) out.push(el);
        }
        out.push(...[...root.querySelectorAll('[aria-label]')].filter(el => text(el.getAttribute('aria-label')) === text(body)));
      }
      if (kind === 'role') {
        const match=/^(button|link):(.+)$/is.exec(body);
        if(match){
          const [,role,name]=match,selector=role.toLowerCase()==='button'?'button,[role="button"]':'a,[role="link"]';
          out.push(...[...root.querySelectorAll(selector)].filter(el=>text(el.getAttribute('aria-label')||el.innerText||el.textContent)===text(name)));
        }
      }
    }
    const unique = [...new Set(out)];
    return kind === 'id' ? unique.filter(el => el.id === body) : kind === 'name' ? unique.filter(el => el.name === body) : unique;
  }
  function isVisible(el) {
    if (!el?.isConnected) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && s.visibility !== 'collapse' && r.width > 0 && r.height > 0;
  }
  function labelFor(el) {
    return text(el.getAttribute('aria-label') || [...(el.labels || [])].map(l => l.textContent).join(' ') || el.placeholder || el.name || el.id || el.textContent).slice(0, 160);
  }
  function inputEvent(el, type, value) {
    if (type === 'input') el.dispatchEvent(new InputEvent(type, {bubbles: true, composed: true, inputType: 'insertText', data: String(value ?? '')}));
    else el.dispatchEvent(new Event(type, {bubbles: true, composed: true}));
  }
  function nativeSet(el, property, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, property)?.set;
    if (setter) setter.call(el, value); else el[property] = value;
  }
  function meta(el) {
    const nativeOption = el.tagName?.toLowerCase() === 'option';
    const ownerSelect = nativeOption ? el.closest('select') : null;
    const ariaOption = el.closest?.('[role="option"]');
    const box = ownerSelect || el;
    const r = box.getBoundingClientRect();
    return {tag: el.tagName.toLowerCase(), type: el.type || '', label: labelFor(el),
      visible: isVisible(box), disabled: Boolean(el.disabled || ownerSelect?.disabled || ariaOption?.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-disabled') === 'true'),
      editable: Boolean(el.isContentEditable), multiple: Boolean(el.multiple),
      selectSize: el instanceof HTMLSelectElement ? Number(el.size) || 0 : undefined,
      nativeSelect: el instanceof HTMLSelectElement, nativeOption,
      optionLabel: nativeOption ? text(el.textContent) : ariaOption ? text(ariaOption.textContent) : undefined,
      optionValue: nativeOption ? el.value : undefined,
      ariaOption: Boolean(ariaOption), ariaSelected: ariaOption?.getAttribute('aria-selected'),
      x: r.x + r.width / 2, y: r.y + r.height / 2,
      width: r.width, height: r.height, url: location.href};
  }
  function choose(select, values) {
    const wanted = Array.isArray(values) ? values.map(String) : [String(values)];
    const options = [...select.options];
    const chosen = wanted.map(v => options.find(o => o.value === v) || options.find(o => text(o.textContent) === text(v)));
    if (chosen.some(o => !o)) return {ok: false, reason: 'A recorded option is absent.', options: options.map(o => ({value: o.value, label: text(o.textContent)}))};
    if (chosen.some(o => o.disabled || o.closest?.('optgroup')?.disabled)) return {ok: false, reason: 'A recorded option is disabled.'};
    if (!select.multiple && chosen.length > 1) return {ok: false, reason: 'This select accepts one value.'};
    select.focus();
    if (!select.multiple && chosen.length === 1) nativeSet(select, 'value', chosen[0].value);
    else for (const option of options) option.selected = chosen.includes(option);
    inputEvent(select, 'input', ''); inputEvent(select, 'change', '');
    return {ok: chosen.every(o => o.selected), selected: chosen.map(o => text(o.textContent)), selectedValues: chosen.map(o => o.value), control: 'native-select'};
  }
  function sameInputValue(el, value) {
    const expected=String(value??''), actual=String(el.isContentEditable?el.textContent:el.value);
    // Numeric formatting is not a change of meaning (29 vs 29.00).
    // Empty and zero are intentionally distinct.
    if(el.type==='number' && expected!=='' && actual!=='') {
      return /^\d+(?:\.\d+)?$/.test(expected) && Number.isFinite(Number(expected)) && Number(expected)===Number(actual);
    }
    if((el.type==='url'||p.type==='url')&&expected.trim()&&actual.trim()){
      const normalize=value=>{
        const candidate=/^[a-z][a-z\d+.-]*:\/\//i.test(value.trim())?value.trim():`https://${value.trim()}`;
        try{const url=new URL(candidate);if(!['http:','https:'].includes(url.protocol))return null;return url.href;}catch{return null;}
      };
      const wanted=normalize(expected),observed=normalize(actual);
      if(wanted&&observed)return wanted===observed;
    }
    return actual===expected;
  }
  function featureGroup(el) {
    if (!(el instanceof HTMLInputElement) || el.type!=='text' || el.placeholder!=='Enter a feature and press Enter' || !isVisible(el))return null;
    for(let group=el.parentElement,depth=0;group&&depth<7;group=group.parentElement,depth++) {
      if(group.tagName==='FORM'||group.tagName==='BODY')break;
      const inputs=[...group.querySelectorAll('input,textarea,select')].filter(isVisible);
      if(inputs.length!==1||inputs[0]!==el)break;
      if([...group.querySelectorAll('label,legend,h2,h3,h4,span,p')].some(n=>text(n.textContent)==='Key Features'))return group;
    }
    return null;
  }
  function choiceResult(nodes) {
    if(nodes.length!==1)return p.element ? null : {found:false,ambiguous:nodes.length>1};
    const node=nodes[0];
    const control=node.control || node;
    const checked=control.checked ?? control.getAttribute('aria-checked') ?? control.getAttribute('aria-selected') ?? control.getAttribute('aria-pressed');
    const state=control.getAttribute('data-state');
    const selected=checked===true || checked==='true' || ['checked','selected','on','active'].includes(state);
    const disabled=control.disabled || control.closest('[aria-disabled="true"],[data-disabled]');
    if(p.element) {
      if(disabled)return null;
      node.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
      const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return hit&&(node===hit||node.contains(hit)||hit.contains(node)) ? node : null;
    }
    return {found:true,selected,disabled:!!disabled,stateKnown:checked!=null||state!=null};
  }
  function loginCandidates(signup=false,selectors={}) {
    const passwordInputs = roots.flatMap(root => [...root.querySelectorAll('input[type="password"]')]).filter(el => isVisible(el) && !el.disabled && !el.readOnly);
    const forms = [...new Set(passwordInputs.map(el => el.closest('form')).filter(Boolean))];
    const candidates = [];
    const inside=(form,selector,fallback)=>{
      if(typeof selector!=='string'||!selector.trim())return fallback();
      try{return [...form.querySelectorAll(selector)].filter(el=>isVisible(el)&&!el.disabled&&!el.readOnly);}catch{return [];}
    };
    for (const form of forms) {
      let actionOrigin;
      try { actionOrigin = new URL(form.action || location.href, location.href).origin; } catch { continue; }
      if (actionOrigin !== new URL(location.href).origin) continue;
      const genericPasswords=()=>[...form.querySelectorAll('input[type="password"]')].filter(el=>isVisible(el)&&!el.disabled&&!el.readOnly);
      const passwords=inside(form,selectors.passwordInput,genericPasswords);
      if (passwords.length<1 || passwords.length>(signup?2:1)) continue;
      const genericEmails=()=>[...form.querySelectorAll('input')].filter(el => isVisible(el) && !el.disabled && !el.readOnly &&
        el.type !== 'password' && (el.type === 'email' || ['username','email'].includes(el.autocomplete) || /^(?:email|username|login[-_]?email)$/i.test(el.name || el.id || '')));
      const emails=inside(form,selectors.emailInput,genericEmails);
      const genericButtons=()=>[...form.querySelectorAll('button,input[type="submit"]')].filter(el=>isVisible(el)&&!el.disabled&&
        (signup?/^(?:sign\s?up|register|create (?:an )?account)$/i:/^(?:log\s?in|sign\s?in)(?:\s+now)?$/i).test(accessibleLabel(el)));
      const buttons=inside(form,signup?selectors.signupButton:selectors.loginButton,genericButtons);
      const confirmations=inside(form,selectors.confirmationInput,()=>passwords.slice(1));
      if (emails.length === 1 && buttons.length === 1 && confirmations.length<=1) candidates.push({email:emails[0],password:passwords[0],confirmation:confirmations[0]||passwords[1],button:buttons[0]});
    }
    return {found: passwordInputs.length > 0, candidates};
  }
  try {
    if(p.mode==='findasaasSession') {
      if(!['https://findasaas.com','https://www.findasaas.com'].includes(location.origin))return {ok:false};
      const ready=findasaasTargets('findasaas=new-listing').length===1;
      const form=Boolean(findasaasForm());
      const login=/^\/(?:login|signup|sign-in|sign-up)\/?$/.test(location.pathname);
      const account=findasaasTargets('findasaas=account-session').length===1;
      return {ok:true,authenticated:ready||form||account,listingReady:ready,formReady:form,account,login,url:location.href};
    }
    if(p.mode==='authSessionState') {
      const visible=el=>isVisible(el)&&!el.closest('[hidden],[inert],[aria-hidden="true"]');
      const controls=[...document.querySelectorAll('a,button,[role="button"],[role="link"],[role="menuitem"]')].filter(visible);
      const label=el=>text(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||el.textContent);
      const logout=controls.filter(el=>/^(?:log ?out|sign ?out|logout|end session)$/i.test(label(el))||/\b(?:log ?out|sign ?out|logout)\b/i.test(`${el.getAttribute('aria-label')||''} ${el.getAttribute('title')||''}`));
      const profile=controls.filter(el=>/^(?:my account|account menu|profile menu|user menu|open profile|open account)$/i.test(label(el))||
        /(?:avatar|profile|user-menu|account-menu)/i.test(`${el.getAttribute('data-testid')||''} ${el.getAttribute('data-slot')||''}`)||
        Boolean(el.querySelector('img[alt*="avatar" i],img[alt*="profile" i],[data-slot="avatar"],[data-testid*="avatar" i]')));
      const formPasswords=[...document.querySelectorAll('input[type="password"]')].filter(el=>visible(el)&&!el.disabled);
      const pathIsAuth=/\/(?:login|log-in|sign-in|signin|signup|sign-up|register|authentication)(?:\/|$)/i.test(location.pathname);
      const host=location.hostname.replace(/^www\./,'').toLowerCase();
      const providedLogin=(p.loginTargets||[]).some(target=>typeof target==='string'&&findAll(target).some(visible));
      let platformSession=false,platformLoggedOut=false;
      if(host==='findasaas.com') {
        platformSession=findasaasTargets('findasaas=new-listing').length===1||Boolean(findasaasForm())||findasaasTargets('findasaas=account-session').length===1;
        platformLoggedOut=/^\/(?:login|signup|sign-in|sign-up|register)\/?$/i.test(location.pathname);
      } else if(host==='shipgrowth.dev') platformSession=shipgrowthTargets('shipgrowth=session').length>0;
      else if(host==='noonlaunch.com') platformSession=findAll('noonlaunch=session').length>0;
      else if(host==='tinystartups.com') platformSession=findAll('platform=tinystartups-session').length>0;
      else if(host==='launchllama.com') platformSession=findAll('platform=llama-session').length>0;
      else if(host==='betterlaunch.co'||host==='betterlaunch.app') platformSession=betterLaunchTargets('products').length===1;
      if(platformSession||logout.length||profile.length) return {status:'authenticated',evidence:platformSession?'platform-session-indicator':logout.length?'sign-out-control':'account-control',url:location.href};
      if(platformLoggedOut||pathIsAuth||formPasswords.length||providedLogin) return {status:'logged-out',evidence:platformLoggedOut||pathIsAuth?'authentication-page':formPasswords.length?'password-form':'sign-in-control',url:location.href};
      return {status:'uncertain',evidence:'no-reliable-session-indicator',url:location.href};
    }
    if(p.mode==='authIdentity'){
      const emailPattern=/[^\s<>@]+@[^\s<>@]+\.[a-z0-9.-]+/gi,found=new Set();
      const collect=value=>{for(const email of String(value||'').match(emailPattern)||[])found.add(email.toLowerCase())};
      for(const el of document.querySelectorAll('[data-email],[data-identifier],[data-account-email]')){
        if(!isVisible(el))continue;
        collect(el.getAttribute('data-email'));collect(el.getAttribute('data-identifier'));collect(el.getAttribute('data-account-email'));collect(el.innerText);
      }
      for(const el of document.querySelectorAll('button[aria-label],button[title],[role="button"][aria-label],[role="button"][title],a[aria-label],a[title]')){
        if(!isVisible(el)||!/account|profile|signed\s*in|logged\s*in/i.test(`${el.getAttribute('aria-label')||''} ${el.getAttribute('title')||''}`))continue;
        collect(el.getAttribute('aria-label'));collect(el.getAttribute('title'));collect(el.innerText);
      }
      return {emails:[...found]};
    }
    if (p.mode === 'authPageReady') return {ready:document.readyState==='complete',url:location.href};
    if (p.mode === 'ready') return {ready: document.readyState !== 'loading', url: location.href};
    if (p.mode === 'reactMenuState' || p.mode === 'reactFocus') {
      const key = reactOption(p.target);
      if (!key) return {ok:false,reason:'The recorded target is not a React Select option.'};
      const box = reactListbox(key.group);
      const input = reactInput(key.group);
      const open = Boolean(box && isVisible(box));
      if (p.mode === 'reactMenuState') return {ok:true,group:key.group,open,hasInput:Boolean(input && isVisible(input)),url:location.href};
      if (open) return {ok:true,alreadyOpen:true,group:key.group};
      if (!input || !isVisible(input) || input.disabled) return {ok:false,reason:`React Select ${key.group} has no visible input for opening the recorded menu.`};
      input.focus();
      return {ok:true,focused:true,group:key.group};
    }
    if (p.mode === 'challenge') {
      const body = text(document.body?.innerText || '').slice(0, 9000);
      const verification=[...document.querySelectorAll('input[autocomplete="one-time-code"],iframe[src*="recaptcha/api2/bframe"],iframe[src*="hcaptcha.com"]')].some(isVisible) ||
        (/verify (?:your )?email|enter (?:the |your )?(?:verification|security) code|check your (?:inbox|email) to (?:continue|verify)/i.test(body)&&
          [...document.querySelectorAll('h1,h2,[role="dialog"],form')].some(e=>isVisible(e)&&/verif|code|check your email/i.test(e.innerText||'')));
      const blocking = verification || /^(just a moment|verify you are human|checking your browser|security verification|are you a robot)/i.test(text(document.title)) ||
        (/verify you are human|complete the security check|confirm you are not a robot/i.test(body) &&
          Boolean(document.querySelector('[id*="challenge"],iframe[src*="challenges.cloudflare.com"],iframe[src*="captcha"],.g-recaptcha')));
      return {blocking, title: text(document.title), url: location.href};
    }
    if (p.mode === 'receipt') {
      // Capture only known confirmation phrases, never arbitrary page text or
      // the client's entered product details.
      const body = text(document.body?.innerText || '').slice(0,16000);
      const thanks = /thanks for submitting your app!?/i.test(body);
      const email = /please check your email to verify your submission\.?/i.test(body);
      if (thanks && email) return {found:true,status:'pending_verification',receiptType:'email_verification',
        confirmationText:'Thanks for submitting your app! Please check your email to verify your submission.',url:location.href};
      const shipReceipt=location.hostname.replace(/^www\./,'')==='shipgrowth.dev'&&/\b(?:successfully (?:scheduled|queued|submitted)|(?:your (?:listing|submission|product) (?:has been|is) (?:scheduled|queued))|(?:your (?:listing|submission|product) (?:has been|was) )added to (?:the |our )?(?:publication |publishing )?queue)\b/i.test(body);
      const approved = /(?:your (?:app|product|tool) has been submitted|submission (?:has been )?received|thank you for (?:your )?submission)/i.test(body);
      if (thanks || approved || shipReceipt) return {found:true,status:'received',receiptType:'submission_received',
        confirmationText:thanks?'Thanks for submitting your app!':'The website indicates that the submission was received.',url:location.href};
      return {found:false,url:location.href};
    }
    if(p.mode==='betterlaunchOutcome'){
      const host=location.hostname.replace(/^www\./,'').toLowerCase();
      if(!['betterlaunch.co','betterlaunch.app'].includes(host))return {outcome:'unknown',url:location.href};
      const body=text(document.body?.innerText||'').slice(0,16000),lower=body.toLowerCase(),url=new URL(location.href);
      const alerts=[...document.querySelectorAll('[role="alert"],[data-error],.text-destructive,.error')].filter(isVisible).map(el=>text(el.innerText||el.textContent||'')).join(' ').slice(0,1000);
      if(/(?:\/checkout|\/payment|\/billing)(?:\/|$)/i.test(url.pathname)||/payment (?:is )?required|continue to checkout|complete (?:your )?payment|enter payment details/i.test(lower))
        return {outcome:'payment_required',requiredAction:'review_payment',url:location.href};
      if(/choose (?:a|your) plan|select (?:a|your) plan|pick (?:a|your) plan/i.test(lower))
        return {outcome:'plan_selection_required',requiredAction:'choose_plan',url:location.href};
      if(/saved as draft|draft (?:created|saved)|product (?:was |has been )?created as a draft/i.test(lower))
        return {outcome:'product_created_draft',requiredAction:'review_draft',url:location.href};
      if(/submission (?:failed|was rejected)|could not submit|unable to submit|website (?:url )?already submitted|domain already (?:exists|submitted)/i.test(alerts+' '+lower))
        return {outcome:'confirmed_failure',requiredAction:'review_failure',url:location.href};
      if(/(?:your product|your submission) (?:has been |was )?(?:submitted|received|accepted)|submission (?:has been )?(?:received|accepted)/i.test(lower))
        return {outcome:'submission_accepted',requiredAction:'none',url:location.href};
      const published=(/\bpublished\b|\blive\b/i.test(alerts)&&/^\/p\/[^/]+(?:\/|$)/i.test(url.pathname));
      if(published)return {outcome:'published_listing_visible',requiredAction:'none',url:location.href};
      return {outcome:'unknown',requiredAction:'inspect_website',url:location.href};
    }
    if(p.mode==='betterlaunchLogoState')return betterLaunchLogoState();
    if (p.mode === 'success') {
      const checks = [];
      if (p.success?.target) checks.push(findAll(p.success.target).some(isVisible));
      if (p.success?.text) checks.push(text(document.body?.innerText || '').includes(text(p.success.text)));
      if (p.success?.urlIncludes) checks.push(location.href.includes(p.success.urlIncludes));
      return {verified: checks.length > 0 && checks.every(Boolean), checks, url: location.href};
    }
    if (['loginForm','fillLogin','loginButton'].includes(p.mode)) {
      const {found,candidates} = loginCandidates(p.signup,p.selectors||{});
      if (p.mode === 'loginForm') return {found,unambiguous:candidates.length === 1,url:location.href,
        reason:candidates.length === 1 ? 'One visible email/password sign-in form.' : 'No single visible email/password form with an explicit Sign in or Log in button.'};
      if (candidates.length !== 1) return {ok:false,reason:'The sign-in form is absent or ambiguous. No credentials were entered.'};
      const form = candidates[0];
      if (p.mode === 'loginButton') return form.button;
      if (typeof p.email !== 'string' || !p.email.trim() || typeof p.password !== 'string' || !p.password) return {ok:false,reason:'Email and password are required for this sign-in.'};
      for (const [el,value] of [[form.email,p.email],[form.password,p.password],[form.confirmation,p.password]]) {
        if(!el)continue;
        nativeSet(el,'value',value); inputEvent(el,'input',value); inputEvent(el,'change',value);
      }
      return {ok:form.email.value===p.email && form.password.value===p.password,filled:true};
    }
    if(p.mode==='findasaasGroupState') {
      const group=findasaasGroup(p.kind);if(!group)return {ok:false,reason:'The FindASaaS category/tag group is not uniquely identifiable.'};
      const expanded=group.input.getAttribute('aria-expanded')||group.input.closest('[role="combobox"]')?.getAttribute('aria-expanded');
      return {ok:true,added:hasFindasaasChip(group,p.value),empty:String(group.input.value??'')==='',value:String(group.input.value??''),expanded:expanded==='true'};
    }
    if(p.mode==='findasaasSaveState') {
      const form=findasaasForm();if(!form)return {ok:false,rejected:false,reason:'The original new-listing form is no longer visible.'};
      // A second save is allowed only after an observed validation rejection.
      // A toast or absent form alone is not evidence of failure.
      const invalid=[...form.querySelectorAll('input,textarea,select,[aria-invalid="true"]')].some(e=>e.getAttribute('aria-invalid')==='true'||(!form.noValidate&&isVisible(e)&&e.willValidate&&e.validity?.valid===false&&e.matches(':user-invalid')));
      const error=[...form.querySelectorAll('[role="alert"],[data-error],.text-destructive')].some(e=>isVisible(e)&&/required|invalid|please (?:enter|select|provide)|must (?:be|contain)|minimum/i.test(text(e.textContent)));
      const body=text(document.body?.innerText||'');
      const receipt=/listing (?:has been )?(?:created|submitted|published)|successfully (?:created|submitted|published)|thank you for (?:your )?submission/i.test(body);
      return {ok:!receipt,rejected:!receipt&&(invalid||error),receipt};
    }
    if(p.mode==='findasaasImageState'){
      const form=findasaasForm(), slot=form && findasaasImageGroup(form,p.kind);
      if(!slot)return {ok:false};
      const images=[...slot.group.querySelectorAll('img')].filter(e=>isVisible(e)&&e.complete&&e.naturalWidth>0).map(e=>e.currentSrc||e.src).filter(Boolean);
      const pending=slot.anchor.disabled || /uploading/i.test(text(slot.anchor.textContent));
      const error=[...slot.group.querySelectorAll('[role="alert"],[data-error],.text-kumo-danger,.text-destructive')].some(isVisible);
      return {ok:true,images,pending,error};
    }
    if(p.mode==='tinyCalendar')return {page:text(document.querySelector('main')?.innerText).match(/Page \d+/i)?.[0]};
    if(p.mode==='platformChoice'){
      const anchor=p.target ? findAll(p.target).find(isVisible) : null;
      if(String(p.kind||'').startsWith('openhunts-'))return choiceResult(openHuntsOptions(p.kind,p.value));
      if(p.kind==='noon-categories'&&anchor){
        let group=anchor.parentElement;
        while(group&&group!==document.body&&!group.querySelector('button,[role="checkbox"]'))group=group.parentElement;
        if(!group||group===document.body)return {found:false};
        const nodes=namedControls(group,'button,label,[role="checkbox"]',p.value);
        return choiceResult(nodes);
      }
      return choiceResult(optionChoices(p.kind,p.value,anchor,p.scope));
    }
    if(p.mode==='openhuntsGroupState'){
      const group=openHuntsGroup(p.kind);if(!group)return {ok:false};
      const controls=[...new Set(group.controls.map(el=>el.control||el))];
      const selected=controls.filter(node=>node.checked===true||node.getAttribute('aria-checked')==='true'||node.getAttribute('aria-pressed')==='true'||['checked','on','active','selected'].includes(node.getAttribute('data-state')));
      return {ok:true,count:selected.length,labels:selected.map(el=>accessibleLabel(el))};
    }
    if(p.mode==='openhuntsFreeSlotState'){
      const packages=openHuntsFreePackage();
      if(packages.length!==1)return {ok:false,reason:packages.length?'ambiguous_free_package':'free_package_missing'};
      const pkg=packages[0],control=pkg.control||pkg;
      const packageSelected=control.checked===true||control.getAttribute('aria-checked')==='true'||control.getAttribute('aria-pressed')==='true'||control.getAttribute('data-state')==='checked';
      const trigger=findAll('openhunts=free-week-trigger');
      const weekState=openHuntsFreeWeeks();
      if(p.action==='scroll'&&weekState.ok){const box=[...document.querySelectorAll('[role="listbox"],[role="menu"],[data-radix-popper-content-wrapper]')].filter(isVisible)[0];const scroll=box?.querySelector('[role="listbox"],[data-radix-scroll-area-viewport]')||box;if(scroll)scroll.scrollTop=Math.min(scroll.scrollTop+Math.max(180,scroll.clientHeight*.8),scroll.scrollHeight);}
      const selected=weekState.ok?weekState.options.find(option=>option.selected)||null:null;
      return {ok:true,packageSelected,triggerOpen:weekState.ok,triggerCount:trigger.length,weekState,selectedWeek:selected};
    }
    if(p.mode==='openhuntsSubmitGate'){
      const packages=openHuntsFreePackage();if(packages.length!==1)return {ok:false,reason:'free_package_missing_or_ambiguous'};
      const pkg=packages[0],control=pkg.control||pkg,packageSelected=control.checked===true||control.getAttribute('aria-checked')==='true'||control.getAttribute('aria-pressed')==='true'||control.getAttribute('data-state')==='checked';
      const weekState=openHuntsFreeWeeks();
      const form=pkg.closest('form')||document.querySelector('main form');
      const requiredValid=!!form&&[...form.elements].filter(el=>isVisible(el)&&el.willValidate).every(el=>el.validity.valid&&el.getAttribute('aria-invalid')!=='true');
      const selected=weekState.ok?weekState.options.find(option=>option.selected):null;
      return {ok:!!form&&weekState.ok,requiredValid,freePackageSelected:packageSelected,weekSelected:!!selected,weekAvailable:!!selected&&!selected.disabled&&!selected.full};
    }
    if(p.mode==='formValidation'){
      const control=findAll(p.target).filter(isVisible);
      const form=control.length===1?control[0].closest('form'):null;
      if(!form)return {ok:false};
      const invalid=[...form.elements].filter(e=>isVisible(e)&&
        (e.getAttribute('aria-invalid')==='true'||(!form.noValidate&&e.willValidate&&e.validity?.valid===false)));
      const flags=[...form.querySelectorAll('[role="alert"],[data-error],.text-kumo-danger,.text-destructive')].filter(e=>isVisible(e)&&/required|invalid|error|failed|must|minimum/i.test(text(e.textContent)));
      return {ok:true,invalid:invalid.map(e=>e.id||e.name||e.type),error:flags.length>0};
    }
    let all = findAll(p.target,p.fallbackTargets);
    if(/^(?:findasaas|shipgrowth|noonlaunch|curateclick|role|input|upload|platform|any)=/.test(String(p.target||''))&&all.length!==1)return {ok:false,found:false,reason:'The scoped website target is absent or ambiguous.'};
    let el = all[0];
    // A radio group is a value input. Select the requested value inside that
    // exact recorded locator group; normal click steps remain literal clicks.
    if (el?.type === 'radio' && p.mode === 'fill' && all.length > 1) {
      el = all.find(n => String(n.value) === String(p.value));
      if (!el) return {ok: false, reason: 'No radio option has the requested value.', options: all.map(n => n.value)};
    }
    if (!el) return {ok: false, found: false, matches:all.length, reason: 'Recorded target was not found.', url: location.href};
    if (p.mode === 'featureState') {
      if(all.length!==1 || el.disabled || el.readOnly)return {ok:false,reason:'Key Features input is absent, ambiguous, or disabled.'};
      const group=featureGroup(el);
      if(!group)return {ok:false,reason:'Could not verify the Key Features group in the form.'};
      const value=text(p.value);
      const added=value!==''&&[...group.querySelectorAll('span,div,li,p,button')].some(n=>isVisible(n)&&text(n.textContent)===value&&!n.contains(el));
      return {ok:true,added,empty:el.value==='',focused:document.activeElement===el};
    }
    if (p.mode === 'booleanState') {
      const semanticLabel=p.controlLabel||(String(p.target||'').startsWith('boolean=')?String(p.target).slice('boolean='.length):'');
      if(semanticLabel){const match=booleanControl(semanticLabel,p.fallbackTargets);return match?{ok:true,checked:match.checked}:{ok:false,found:false,reason:'The labeled checkbox or switch is missing, disabled, ambiguous, or has no readable state.'};}
      if(all.length!==1 || el.disabled)return {ok:false,reason:'The recorded checkbox is ambiguous or disabled.'};
      const control=el.type==='checkbox'?el:el.control?.type==='checkbox'?el.control:el.closest?.('[role="checkbox"],[role="switch"]')||el.querySelector?.('input[type="checkbox"],[role="checkbox"],[role="switch"]');
      if(!control||control.disabled||control.getAttribute('aria-disabled')==='true')return {ok:false,reason:'The recorded target is not an enabled checkbox.'};
      const state=control.type==='checkbox'?control.checked:control.getAttribute('aria-checked');
      if(![true,false,'true','false'].includes(state))return {ok:false,reason:'The checkbox state could not be determined.'};
      return {ok:true,checked:state===true||state==='true'};
    }
    if (p.mode === 'element') {
      if (p.guardClick) {
        if (!isVisible(el) || el.disabled || el.closest('[aria-disabled="true"],[inert]')) return null;
        const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if (!hit || (hit!==el && !el.contains(hit))) return null;
      }
      return el;
    }
    if (p.mode === 'resolve') {
      if (p.scroll) el.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'});
      const m = meta(el);
      if(p.target==='shipgrowth=queue-dropdown'){m.slotText=text(el.innerText||el.textContent);m.expanded=el.getAttribute('aria-expanded')==='true'||el.getAttribute('data-state')==='open';}
      if (m.visible) {
        const hitTarget = m.nativeOption ? el.closest('select') : el;
        let hit = document.elementFromPoint(m.x, m.y);
        while (hit?.shadowRoot?.elementFromPoint(m.x, m.y)) {
          const next = hit.shadowRoot.elementFromPoint(m.x, m.y);
          if (next === hit) break;
          hit = next;
        }
        m.covered = Boolean(hit && hit !== hitTarget && !hitTarget.contains(hit) && !hit.contains(hitTarget));
      }
      return {ok: true, found: true, matches: all.length, ...m};
    }
    if(p.mode==='readValue')return {ok:true,value:typeof el?.value==='string'?el.value:''};
    if (p.mode === 'focus') {
      if (el.disabled || el.readOnly) return {ok: false, reason: 'The recorded input is disabled or read-only.'};
      el.focus();
      if (p.selectAll) {
        if (el.isContentEditable) {
          const range = document.createRange(); range.selectNodeContents(el);
          const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
        } else if (typeof el.select === 'function') el.select();
      }
      return {ok: true, ...meta(el)};
    }
    if (p.mode === 'clickHiddenFile') {
      if (el.type !== 'file') return {ok: false, reason: 'Only a file input can be activated while hidden.'};
      el.click();
      return {ok: true, fileChooser: true};
    }
    if (p.mode === 'fill') {
      if (el.disabled || el.readOnly) return {ok: false, reason: 'The recorded input is disabled or read-only.'};
      if (el.type === 'file') return {ok: false, reason: 'File inputs require uploaded bytes, not a filename.'};
      if (el.type === 'checkbox' || el.type === 'radio') {
        const checked = el.type === 'radio' ? true : ![false, 'false', 'off', 0, '0', ''].includes(p.value);
        nativeSet(el, 'checked', checked);
        inputEvent(el, 'input', ''); inputEvent(el, 'change', '');
        return {ok: el.checked === checked, checked, control: el.type};
      }
      if (el instanceof HTMLSelectElement) return {ok: false, reason: 'This target is a select; use a recorded selectOption step.'};
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !el.isContentEditable) {
        return {ok: false, reason: 'The recorded target is not an editable input.'};
      }
      el.focus();
      if (el.isContentEditable) el.textContent = String(p.value ?? '');
      else nativeSet(el, 'value', String(p.value ?? ''));
      inputEvent(el, 'input', p.value); inputEvent(el, 'change', p.value);
      return {ok: sameInputValue(el,p.value), control: el.isContentEditable ? 'richtext' : el.type || 'textarea'};
    }
    if (p.mode === 'verifyValue') {
      if (el.type === 'checkbox') return {ok: el.checked === ![false, 'false', 'off', 0, '0', ''].includes(p.value)};
      if (el.type === 'radio') return {ok: all.some(n => n.checked && String(n.value) === String(p.value))};
      if (el instanceof HTMLSelectElement) {
        const wanted = Array.isArray(p.value) ? p.value.map(String) : [String(p.value)];
        return {ok: el.selectedOptions.length === wanted.length && wanted.every(v => [...el.selectedOptions].some(o => o.value === v || text(o.textContent) === text(v)))};
      }
      return {ok: sameInputValue(el,p.value)};
    }
    if (p.mode === 'select') {
      if (!(el instanceof HTMLSelectElement)) return {ok: false, reason: 'The recorded selectOption target is not a native select.'};
      if (el.disabled) return {ok: false, reason: 'The recorded select is disabled.'};
      return choose(el,p.value);
    }
    if (p.mode === 'clickOption' || p.mode === 'verifyOption') {
      if (el.tagName?.toLowerCase() !== 'option') return {ok:false,reason:'The recorded option target changed type.'};
      const select=el.closest('select');
      if (!select || select.disabled || el.disabled) return {ok:false,reason:'The recorded native option is unavailable.'};
      if (p.mode === 'verifyOption') return {ok:el.selected,selected:el.selected,optionLabel:text(el.textContent)};
      return choose(select,el.value);
    }
    if (p.mode === 'optionObservation') {
      const option=el.closest?.('[role="option"]');
      return {ok:true,found:true,roleOption:Boolean(option),selected:option?.getAttribute('aria-selected'),optionLabel:option?text(option.textContent):undefined};
    }
    if (p.mode === 'check') {
      if (!['checkbox', 'radio'].includes(el.type)) return {ok: false, reason: 'The recorded target is not a checkbox or radio input.'};
      return {ok: true, checked: el.checked, shouldClick: el.checked !== Boolean(p.checked), ...meta(el)};
    }
    if (p.mode === 'upload') {
      if (el.type !== 'file') return {ok: false, reason: 'The recorded upload target is not a file input.'};
      if (el.disabled) return {ok: false, reason: 'The recorded file input is disabled.'};
      if (!el.multiple && p.files.length > 1) return {ok: false, reason: 'This file input only accepts one file.'};
      const transfer = new DataTransfer();
      for (const f of p.files) {
        if(typeof f.data!=='string'||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(f.data))throw new Error('File bytes are not valid Base64.');
        const raw = atob(f.data); const bytes = new Uint8Array(raw.length);
        if(btoa(raw)!==f.data)throw new Error('File bytes are not valid Base64.');
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        transfer.items.add(new File([bytes], f.name, {type: f.type || 'application/octet-stream', lastModified: Date.now()}));
      }
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files').set;
      setter.call(el, transfer.files);
      const assigned = [...el.files].map(f => ({name: f.name, size: f.size, type: f.type}));
      inputEvent(el, 'input', ''); inputEvent(el, 'change', '');
      return {ok: assigned.length === p.files.length, files: assigned, connected: el.isConnected};
    }
    if (p.mode === 'verifyFiles') {
      const files = [...(el.files || [])].map(f => ({name: f.name, size: f.size, type: f.type}));
      return {ok: files.length === p.files.length && p.files.every((f, i) => files[i]?.name === f.name && files[i]?.size === f.size), files};
    }
    return {ok: false, reason: 'Unknown packaged DOM operation.'};
  } catch (error) {
    return {ok: false, found: false, reason: error.message, invalidSelector: /selector|XPath|expression/i.test(error.message), url: location.href};
  }
}
