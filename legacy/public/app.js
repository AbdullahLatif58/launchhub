'use strict';

const main = document.querySelector('#main');
const drafts = new Map();
const ui = { state: { recipes: [], runs: [], runner: {} }, serverOnline: false, bridgeAt: 0, bridgePing: 0, routeVersion: 0, runFingerprint: '', listFingerprint: '', polling: false };
const statusLabels = { ready: 'Ready to start', running: 'In progress', paused: 'Needs your attention', failed: 'Could not finish', cancelled: 'Cancelled', completed: 'Steps completed', verified: 'Submission verified', pending_verification: 'Check your email to verify' };
const actionLabels = { goto: 'Opening the website', switchTab: 'Opening the next tab', click: 'Continuing on the website', fill: 'Adding your product details', type: 'Adding your product details', upload: 'Uploading your files', select: 'Applying platform choices', check: 'Applying platform choices', uncheck: 'Applying platform choices', hover: 'Continuing on the website', wait: 'Waiting for the website', log: 'Checking progress', auth: 'Website sign-in', setBoolean:'Setting pricing options', featureList:'Adding key features' };
const iconPaths = {
  play: ['m9 5 11 7-11 7z'],
  platform: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2', 'm10 8 6 4-6 4z'],
  check: ['m5 12 4 4L19 6'],
  clock: ['M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9', 'M12 7v5l3 2'],
  field: ['M3 5h18v14H3z', 'M7 9h6', 'M7 13h10'],
  arrow: ['M5 12h14', 'm14 7 5 5-5 5'],
  back: ['M19 12H5', 'm10 7-5 5 5 5'],
  info: ['M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9', 'M12 11v5', 'M12 7h.01'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'],
  browser: ['M3 4h18v16H3z', 'M3 9h18', 'M6 6.5h.01', 'M9 6.5h.01'],
  stop: ['M6 6h12v12H6z'],
  pause: ['M8 5v14', 'M16 5v14'],
};
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag); let value;
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'class') node.className = val;
    else if (key === 'value') value = val;
    else if (key === 'text') node.textContent = String(val);
    else if (key.startsWith('on') && typeof val === 'function') node.addEventListener(key.slice(2).toLowerCase(), val);
    else if (['checked', 'disabled', 'required', 'multiple', 'hidden'].includes(key)) node[key] = !!val;
    else node.setAttribute(key, String(val));
  }
  for (const child of children.flat(Infinity)) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  if (value !== undefined) node.value = String(value);
  return node;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  for (const d of iconPaths[name] || iconPaths.platform) { const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', d); svg.append(path); }
  return svg;
}
function button(label, handler, kind = '', attrs = {}) { return h('button', { type: 'button', class: `button ${kind}`, onClick: handler, ...attrs }, label); }
function link(label, href, kind = '') { return h('a', { class: `button ${kind}`, href }, label); }
function badge(text, color = '') { return h('span', { class: `badge ${color}` }, text); }
function statusBadge(status) { return h('span', { class: `status-badge ${status || 'ready'}` }, statusLabels[status] || 'Ready to start'); }
function busy(target, label) { target.disabled = true; target.dataset.busy = '1'; target.replaceChildren(h('span', { class: 'spinner small-spinner' }), document.createTextNode(label)); }
function idle(target, label) { target.disabled = false; delete target.dataset.busy; target.textContent = label; }
function safeUrl(value) { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } }
function host(value) { try { return new URL(value).hostname.replace(/^www\./, ''); } catch { return value || 'Website'; } }
function errorText(error) { return typeof error === 'string' ? error : error?.message || (typeof error?.error === 'string' ? error.error : 'The request could not be completed.'); }
function runtimeErrorText(error) {
  const text = errorText(error);
  const failedStep = text.match(/\bstep\s+(\d+)\s+(?:failed|could not|did not|timed out)/i);
  if (failedStep) return `Step ${failedStep[1]} could not finish. Open the website tab and check the submission status in LaunchHub.`;
  if (/credential|password|sign.in|login/i.test(text)) return 'Website sign-in needs attention. Open the website tab or start a new submission with your sign-in details.';
  if (/already.*(running|starting)|another.*(recording|submission).*progress/i.test(text)) return 'Another submission is in progress. Finish or cancel it before starting another.';
  if (/ended|cancelled/i.test(text)) return 'This submission has ended. Open the platform to start a new one.';
  if (/connect|fetch|server|token|dashboard|context invalidated/i.test(text)) return 'The browser connection needs attention. Open the extension and refresh LaunchHub to reconnect.';
  return 'The browser could not complete this action. Open the submission status to see where it stopped.';
}
function dateLabel(value) { if (!value) return 'Just now'; const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
function timeLabel(value) { if (!value) return ''; const d = new Date(value); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }); }
function sizeLabel(n) { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`; }
function stepCount(run) { return run.stepCount ?? run.totalSteps ?? 0; }
function productFields(platform) { return (platform.fields || []).filter(field => ['text', 'textarea', 'url', 'file', 'list','number','email','boolean','fixed'].includes(field.type)); }
function clone(value) { return JSON.parse(JSON.stringify(value || {})); }
function route() { return (location.hash.replace(/^#\/?/, '') || 'platforms').split('/').map(part => { try { return decodeURIComponent(part); } catch { return part; } }); }
function go(path) { location.hash = `#/${path}`; }
function connected() { return ui.serverOnline && Date.now() - ui.bridgeAt < 22000; }
function bridge(type, data = {}) { window.postMessage({ source: 'launchhub-dashboard', type, ...data }, location.origin); }
function connectBridge(force = false) { if (!ui.state.bridgeToken || (!force && Date.now() - ui.bridgePing < 7000)) return; ui.bridgePing = Date.now(); bridge('CONNECT', { baseUrl: location.origin, token: ui.state.bridgeToken }); }
async function api(path, method = 'GET', body) {
  const headers = { 'X-LaunchHub': '1' }; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  let data; try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) throw Object.assign(new Error(errorText(data.error || data.message || `Request failed (${res.status}).`)), { status: res.status });
  return data;
}
function toast(message, tone = '') { const item = h('div', { class: `toast ${tone}`, role: tone === 'error' ? 'alert' : 'status' }, h('span', {}, message)); item.append(h('button', { type: 'button', 'aria-label': 'Dismiss message', onClick: () => item.remove() }, '×')); document.querySelector('#toasts').append(item); setTimeout(() => item.remove(), tone === 'error' ? 12000 : 6500); }
function setPage(title, nav = 'platforms') { document.title = `LaunchHub · ${title}`; document.querySelector('#breadcrumb-current').textContent = title; document.querySelectorAll('[data-nav]').forEach(el => { const active = el.dataset.nav === nav; el.classList.toggle('active', active); if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); }); }
function heading(title, description, actions) { return h('section', { class: 'page-heading' }, h('div', {}, h('h1', {}, title), description ? h('p', {}, description) : null), actions ? h('div', { class: 'heading-actions' }, actions) : null); }
function backLink(label = 'All platforms', path = 'platforms') { return h('a', { class: 'back-link', href: `#/${path}` }, icon('back'), label); }
function notice(message, tone = '', extra) { return h('div', { class: `notice ${tone}` }, h('p', {}, message), extra); }
function empty(title, message, action, iconName = 'platform') { return h('div', { class: 'empty-state' }, h('div', { class: 'empty-icon' }, icon(iconName)), h('h2', {}, title), h('p', {}, message), action); }
function loading(message = 'Loading…') { return h('div', { class: 'loading-panel' }, h('span', { class: 'spinner' }), message); }
function updateConnection() {
  const el = document.querySelector('#connection'); const label = document.querySelector('#connection-label');
  if (!ui.serverOnline) { el.className = 'connection error'; label.textContent = 'Server unavailable'; }
  else if (connected()) { el.className = 'connection connected'; label.textContent = 'Chrome connected'; }
  else { el.className = 'connection'; label.textContent = 'Connect Chrome'; }
  document.querySelector('#platform-count').textContent = ui.state.recipes?.length || 0;
  document.querySelector('#run-count').textContent = ui.state.runs?.length || 0;
  document.querySelector('#server-version').textContent = ui.state.version ? `LaunchHub ${ui.state.version}` : 'Server connected';
  const runButton = document.querySelector('#run-submission-button');
  if (runButton && !runButton.dataset.busy) runButton.disabled = !connected() || !!drafts.get(runButton.dataset.platform)?.uploads;
  document.querySelectorAll('[data-connection-hint]').forEach(el => { el.textContent = connected() ? 'Ready to start in your connected Chrome browser.' : 'Connect the Chrome extension to start your submission.'; });
}
async function syncState() { try { ui.state = await api('/api/state'); ui.state.recipes ||= []; ui.state.runs ||= []; ui.serverOnline = true; connectBridge(); updateConnection(); return ui.state; } catch (error) { ui.serverOnline = false; updateConnection(); throw error; } }
window.addEventListener('message', event => {
  if (event.source !== window || event.origin !== location.origin || event.data?.source !== 'launchhub-extension') return;
  if (event.data.type === 'CONNECTED') { ui.bridgeAt = Date.now(); updateConnection(); }
  else if (event.data.type === 'ERROR') toast(runtimeErrorText(event.data.error), 'error');
  else if (event.data.type === 'RUN_STARTED' || event.data.type === 'CONTROLLED') poll().catch(() => {});
});

function stat(label, value, symbol, color) { return h('div', { class: 'stat' }, h('div', { class: `stat-icon ${color}` }, icon(symbol)), h('div', {}, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value))); }
const displayNames = Object.freeze({
  'nxgntools.com':'NXGN Tools','tinylaunch.com':'TinyLaunch','directree.io':'Directree',
  'alternativeto.net':'AlternativeTo','findasaas.com':'FindASaaS','aipulse.fyi':'AI Pulse'
});
function siteGroups(recipes = ui.state.recipes) {
  const groups = new Map();
  for (const recipe of recipes) {
    const domain = host(recipe.origin || recipe.startUrl).toLowerCase();
    if (!groups.has(domain)) groups.set(domain, {domain,name:displayNames[domain]||domain,attempts:[]});
    groups.get(domain).attempts.push(recipe);
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
function renderPlatforms() {
  setPage('Platforms');
  const sites = siteGroups(); const runs = ui.state.runs;
  const resultBody = h('tbody');
  const search = h('input', {type:'search',class:'search-input',placeholder:'Search platforms or website URL…','aria-label':'Search platforms',onInput:()=>paint(search.value)});
  function paint(query='') {
    const matching=sites.filter(site=>`${site.name} ${site.domain}`.toLowerCase().includes(query.toLowerCase()));
    resultBody.replaceChildren(...matching.map(site=>{
      const primary=site.attempts.at(-1);
      return h('tr',{},h('td',{},h('div',{class:'site-table-name'},
        h('span',{class:'site-table-icon'},site.name.slice(0,1).toUpperCase()),
        h('div',{},h('strong',{},site.name),h('small',{},site.domain)))),
        h('td',{},h('a',{href:safeUrl(primary.origin||primary.startUrl),target:'_blank',rel:'noopener noreferrer',class:'site-url'},safeUrl(primary.origin||primary.startUrl)||site.domain)),
        h('td',{},`${site.attempts.length} recording${site.attempts.length===1?'':'s'}`),
        h('td',{},'Available'),
        h('td',{},link('Submit product',`#/platforms/${encodeURIComponent(primary.id)}`,'small primary')));
    }));
    if(!matching.length) resultBody.append(h('tr',{},h('td',{colspan:'5',class:'site-table-empty'},'No matching websites.')));
  }
  paint();
  const table=h('div',{class:'site-table-wrap'},h('table',{class:'site-table'},
    h('thead',{},h('tr',{},h('th',{},'Website'),h('th',{},'URL'),h('th',{},'Recordings'),h('th',{},'Status'),h('th',{},'Actions'))),resultBody));
  main.replaceChildren(heading('Platforms','Choose a website, enter that website’s product details, and submit in Chrome.'),
    h('div',{class:'stats-row'},stat('Unique websites',sites.length,'platform',''),stat('Recorded workflows',ui.state.recipes.length,'field','green'),stat('Submissions',runs.length,'check','amber')),
    sites.length ? h('div',{class:'section-bar'},h('h2',{},'Available websites'),search) : null,
    sites.length ? table : empty('No platforms available yet','The operator can add recordings to the backend.',button('Refresh',async()=>{await syncState();renderPlatforms();},'primary')),
    h('div',{class:'helper-banner'},icon('info'),h('div',{},h('strong',{},'One website, multiple recordings. '),'When a website has multiple recording attempts, you can choose one before submitting. Your text and images are saved per attempt.')));
  ui.listFingerprint=JSON.stringify(ui.state.recipes.map(r=>[r.id,r.name,r.revision]));
}
async function loadPlatform(id) {
  const result = await api(`/api/recordings/${encodeURIComponent(id)}`); const platform = result.recipe || result;
  platform.fields = productFields(platform);
  id=platform.id;
  if (!drafts.has(id)) {
    const values = {}; const saved = platform.savedValues || {};
    for (const field of platform.fields) {
      if (saved[field.id] !== undefined) values[field.id] = clone({ value: saved[field.id] }).value;
      else if(field.type==='boolean')values[field.id]=field.defaultValue??false;
      if(field.type==='list'&&field.allowBlankRows){const items=Array.isArray(values[field.id])?values[field.id].slice(0,10):[];values[field.id]=Array.from({length:10},(_,i)=>items[i]||'');}
    }
    drafts.set(id, { values, revision: 0, savedRevision: 0, savedAt: platform.valuesSavedAt, uploads: 0, error: null, saving: null, timer: null });
  }
  return platform;
}
function saveIndicator(id) { const indicator = h('span', { class: 'saved-indicator', 'data-save-platform': id }, h('span', { class: 'status-dot' }), h('span')); setTimeout(() => paintSaved(id), 0); return indicator; }
function paintSaved(id) {
  const draft = drafts.get(id); if (!draft) return;
  let label = 'Enter your details'; let tone = '';
  if (draft.uploads) label = 'Uploading files…';
  else if (draft.error) { label = 'Could not save'; tone = 'error'; }
  else if (draft.saving || draft.revision > draft.savedRevision) label = 'Saving…';
  else if (draft.savedAt) { label = 'Saved on server'; tone = 'saved'; }
  document.querySelectorAll('[data-save-platform]').forEach(node => { if (node.dataset.savePlatform === id) { node.className = `saved-indicator ${tone}`; node.lastElementChild.textContent = label; } });
  updateConnection();
}
function saveSoon(id) { const draft = drafts.get(id); draft.revision++; draft.error = null; clearTimeout(draft.timer); draft.timer = setTimeout(() => persistDraft(id).catch(() => {}), 550); paintSaved(id); }
async function persistDraft(id) {
  const draft = drafts.get(id); if (!draft) return; clearTimeout(draft.timer);
  if (draft.saving) { await draft.saving; if (draft.revision > draft.savedRevision) return persistDraft(id); return; }
  if (draft.revision <= draft.savedRevision) return;
  const revision = draft.revision; const values = clone(draft.values);
  draft.saving = api(`/api/recordings/${encodeURIComponent(id)}/values`, 'PUT', { values }).then(result => { draft.savedRevision = revision; draft.savedAt = result.savedAt || new Date().toISOString(); draft.error = null; }).catch(error => { draft.error = errorText(error); throw error; }).finally(() => { draft.saving = null; paintSaved(id); });
  paintSaved(id); await draft.saving; if (draft.revision > draft.savedRevision) return persistDraft(id);
}
function fileBase64(file) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onerror = () => reject(new Error('This file could not be read.')); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file); }); }
function makeProductField(platform, field) {
  const draft = drafts.get(platform.id); const inputId = `data-${field.id}`;
  const block = h('div', { class: `field ${['textarea', 'file','list'].includes(field.type) ? 'full' : ''}`, 'data-field': field.id }, h('label', { for: inputId }, field.label || 'Product detail', field.required ? h('span', { class: 'required-mark', title: 'Required' }, '*') : null));
  const update = value => { draft.values[field.id] = value; saveSoon(platform.id); block.classList.remove('error'); block.querySelector('.field-error')?.remove(); };
  if(field.type==='boolean') {
    const checkbox=h('input',{id:inputId,type:'checkbox',checked:draft.values[field.id]??field.defaultValue??false,onChange:e=>update(e.currentTarget.checked)});
    block.replaceChildren(h('label',{class:'pricing-checkbox',for:inputId},checkbox,h('span',{},field.label)));
    return block;
  }
  if(field.type==='fixed') {
    block.append(h('input',{id:inputId,value:field.fixedValue||'',readonly:'readonly'}));
    if(field.help)block.append(h('small',{},field.help));return block;
  }
  if (field.type === 'list') {
    const max=Math.min(10,field.maxItems||10);
    const entries=Array.isArray(draft.values[field.id])?draft.values[field.id]:[''];
    const container=h('div',{class:'repeatable-entries'});
    const tally=h('small',{class:'repeatable-count'});
    function draw(){
      const list=Array.isArray(draft.values[field.id])?draft.values[field.id]:entries;
      tally.textContent=`${list.filter(v=>String(v||'').trim()).length}/${max} features`;
      container.replaceChildren(...list.map((entry,index)=>h('div',{class:'repeatable-row'},
        h('span',{},`${index+1}.`),h('input',{type:'text',value:entry,placeholder:`Feature ${index+1}`,onInput:e=>{
          const next=[...(Array.isArray(draft.values[field.id])?draft.values[field.id]:list)];next[index]=e.currentTarget.value;update(next);tally.textContent=`${next.filter(v=>String(v||'').trim()).length}/${max} features`;
        }}),field.allowBlankRows?null:button('Remove',()=>{const next=(draft.values[field.id]||list).filter((_,i)=>i!==index);update(next.length?next:['']);draw();},'ghost small'))));
      more.disabled=list.length>=max;
    }
    const more=button('Add another feature',()=>{const list=Array.isArray(draft.values[field.id])?draft.values[field.id]:entries;if(list.length<max){update([...list,'']);draw();}},'small');
    block.append(h('p',{class:'muted tiny'},field.help||'Enter one feature per row. During submission, LaunchHub types each one and performs the recorded Add click before the next.'),container,h('div',{class:'flex-row'},field.allowBlankRows?null:more,tally));
    draw();return block;
  }
  if (field.type === 'file') {
    const filesList = h('div', { class: 'file-list' }); const message = h('small', {}, 'Your files are saved on the server and attached automatically.');
    const input = h('input', { id: inputId, type: 'file', multiple: field.multiple !== false, 'aria-label': field.label || 'Choose files', onChange: async () => {
      const selected = [...input.files]; if (!selected.length) return;
      if (selected.some(file => file.size > 20_000_000)) { toast('Each file must be 20 MB or smaller.', 'error'); input.value = ''; return; }
      draft.uploads++; paintSaved(platform.id); input.disabled = true; message.textContent = `Uploading ${selected.length} file${selected.length === 1 ? '' : 's'}…`;
      try {
        const uploaded = [];
        for (const file of selected) { const data = await fileBase64(file); const result = await api('/api/assets', 'POST', { name: file.name, type: file.type || 'application/octet-stream', data }); const asset = result.asset || result; uploaded.push({ assetId: asset.id, name: asset.name || file.name, type: asset.type || file.type, size: asset.size ?? file.size }); }
        update(uploaded.length === 1 ? uploaded[0] : uploaded); paintFiles(); message.textContent = 'Files saved. They will be attached during your submission.';
      } catch (error) { message.textContent = errorText(error); toast(errorText(error), 'error'); }
      finally { input.disabled = false; input.value = ''; draft.uploads--; paintSaved(platform.id); }
    } });
    function paintFiles() { const value = draft.values[field.id]; const files = Array.isArray(value) ? value : value?.assetId ? [value] : []; filesList.replaceChildren(...files.map((file, index) => h('div', { class: 'file-chip' }, icon('file'), h('span', { title: file.name || 'Saved file' }, file.name || 'Saved file'), h('span', { class: 'file-size' }, file.size ? sizeLabel(file.size) : 'Saved'), h('button', { type: 'button', 'aria-label': `Remove ${file.name || 'file'}`, onClick: () => { const next = files.filter((_, i) => i !== index); update(next.length === 1 ? next[0] : next); paintFiles(); } }, '×')))); }
    paintFiles(); block.append(h('div', { class: 'file-drop' }, input, filesList), message); return block;
  }
  const current = draft.values[field.id] ?? ''; let input;
  if (field.type === 'textarea') input = h('textarea', { id: inputId, rows: '4', value: current, required: field.required, placeholder: `Enter ${String(field.label || 'your text').toLowerCase()}`, onInput: () => update(input.value) });
  else input = h('input', { id: inputId, type: ['url','email','number'].includes(field.type)?field.type:'text', ...(field.type==='number'?{min:'0',step:'0.01',inputmode:'decimal'}:{}), value: current, required: field.required, autocomplete: 'off', placeholder: field.type==='number'?'0.00':field.type==='email'?'you@example.com':field.type === 'url' ? 'https://your-product.com' : `Enter ${String(field.label || 'your value').toLowerCase()}`, onInput: () => update(input.value) });
  block.append(input);if(field.help)block.append(h('small',{},field.help));return block;
}

function websiteSignin(platform) {
  if(platform.signinRequired===false)return {card:null,disable:()=>{},plan:()=>({alreadyLoggedIn:true,method:'existing',email:''}),needsPassword:()=>false,password:()=>'',clear:()=>{}};
  const preferences = platform.signinPreferences || {};
  const already = h('select', { id: 'signin-already', required: true, value: preferences.alreadyLoggedIn === false ? 'false' : 'true' }, h('option', { value: 'true' }, 'Yes — use my current session'), h('option', { value: 'false' }, 'No — sign in for this submission'));
  const method = h('select', { id: 'signin-method', required: true });
  const email = h('input', { id: 'signin-email', type: 'email', autocomplete: 'username', value: preferences.email || '', placeholder: 'you@example.com' });
  const password = h('input', { id: 'signin-password', type: 'password', autocomplete: 'current-password', value: '', placeholder: 'Your password for this website' });
  const emailLabel = h('label', { for: 'signin-email' }, 'Account email (optional)');
  const explanation = h('small', {}, '');
  const hasFirstTimeChoice=platform.formProfile==='findasaas-v150';
  const firstTime=h('select',{id:'signin-first-time',value:preferences.firstTime===true?'true':'false'},h('option',{value:'false'},'No — I have used this website before'),h('option',{value:'true'},'Yes — create my website account with Google'));
  const firstTimeField=h('div',{class:'field',hidden:true},h('label',{for:'signin-first-time'},'First time signing in to this website?'),firstTime,h('small',{},'First-time sign-in can share your basic Google name, profile picture and email with this website. Additional permissions and security checks need your approval.'));
  const passwordField = h('div', { class: 'field', hidden: true }, h('label', { for: 'signin-password' }, 'Website password', h('span', { class: 'required-mark' }, '*')), password, h('small', {}, 'Used for this submission only. It is not saved with your product details.'));
  let previousMethod = ['existing', 'google', 'email-password'].includes(preferences.method) ? preferences.method : 'existing';
  function update(changed = false) {
    if (changed) password.value = '';
    const signedIn = already.value === 'true';
    const current = method.value || previousMethod;
    const options = signedIn ? [['existing', 'Use the existing website session'], ['google', 'Google'], ['email-password', 'Email and password']] : [['google', 'Google'], ['email-password', 'Email and password']];
    method.replaceChildren(...options.map(([value, label]) => h('option', { value }, label)));
    method.value = options.some(([value]) => value === current) ? current : options[0][0]; previousMethod = method.value;
    const needsPassword = !signedIn && method.value === 'email-password';
    firstTimeField.hidden=!hasFirstTimeChoice||signedIn||method.value!=='google';firstTime.disabled=firstTimeField.hidden;
    passwordField.hidden = !needsPassword; password.required = needsPassword; password.disabled = !needsPassword;
    email.required = needsPassword || method.value === 'google'; emailLabel.textContent = email.required ? 'Account email *' : 'Account email (optional)';
    explanation.textContent = method.value === 'google' ? 'LaunchHub will use your existing site session if you confirmed you are signed in, or select the exact email on Google and continue basic sign-in where verified. If Google requests a password, permissions or verification, complete that in its tab. No Google password is requested here.' : signedIn ? 'Your current Chrome session will be used. No password is needed.' : 'Enter the email and password you use for this website.';
  }
  already.addEventListener('change', () => update(true)); method.addEventListener('change', () => update(true)); update();
  const card = h('section', { class: 'card signin-card' }, h('div', { class: 'card-heading' }, h('div', {}, h('h2', {}, 'Website sign-in'), h('p', {}, `Use your account on ${host(platform.origin || platform.startUrl)}.`))), h('div', { class: 'card-body fields-grid' },
    h('div', { class: 'field' }, h('label', { for: 'signin-already' }, 'Are you already signed in to this website?'), already),
    h('div', { class: 'field' }, h('label', { for: 'signin-method' }, 'Sign-in method'), method),
    h('div', { class: 'field' }, emailLabel, email), passwordField, hasFirstTimeChoice?firstTimeField:null,
    h('div', { class: 'field full' }, explanation)));
  return { card, disable: value => { already.disabled = value; method.disabled = value; email.disabled = value; firstTime.disabled=value||firstTimeField.hidden; password.disabled = value || !(already.value === 'false' && method.value === 'email-password'); }, plan: () => ({ alreadyLoggedIn: already.value === 'true', method: method.value, ...(hasFirstTimeChoice?{firstTime:!firstTimeField.hidden&&firstTime.value==='true'}:{}), ...(email.value.trim() ? { email: email.value.trim() } : {}) }), needsPassword: () => already.value === 'false' && method.value === 'email-password', password: () => password.value, clear: () => { password.value = ''; } };
}
function renderPlatform(platform) {
  setPage(platform.name || 'Product details'); const draft = drafts.get(platform.id);
  const headingNode = heading(platform.formProfile==='aipulse-v140'?'AI Pulse — Submit your app':platform.name || host(platform.origin), platform.signinRequired===false?'Enter the same details requested by the website. Email verification may be required after submission.':'Add the details for your product, choose how to sign in and start the submission.');
  const origin = safeUrl(platform.origin || platform.startUrl); if (origin) headingNode.firstElementChild.append(h('div', { class: 'meta-line' }, h('a', { href: origin, target: '_blank', rel: 'noopener noreferrer' }, host(origin), ' ↗')));
  const form = h('form', { class: `client-product-form ${platform.formProfile==='aipulse-v140'?'aipulse-form':''}`, novalidate: true });
  const attempts = siteGroups().find(site=>site.domain===host(platform.origin).toLowerCase())?.attempts||[];
  if (attempts.length>1) {
    const select=h('select',{id:'recording-attempt',value:platform.id,onChange:()=>go(`platforms/${select.value}`)},
      ...attempts.map((attempt,index)=>h('option',{value:attempt.id},`Recording ${index+1} · ${attempt.stepCount} steps`)));
    form.append(h('div',{class:'card attempt-picker'},h('label',{for:'recording-attempt'},'Choose recording attempt'),select,
      h('p',{},'Each attempt has its own saved data and recorded actions. Selecting one never changes the others.')));
  }

  const signin = websiteSignin(platform); const errorArea = h('div', { 'aria-live': 'polite' });
  const runButton = button([icon('play'), 'Run submission'], null, 'primary', { id: 'run-submission-button', type: 'submit', 'data-platform': platform.id, disabled: !connected() });
  const fields = productFields(platform);
  const dataCard = h('section', { class: 'card' }, h('div', { class: 'card-heading data-heading' }, h('div', {}, h('h2', {}, 'Your product details'), h('p', {}, 'Text and images are saved for this platform.')), saveIndicator(platform.id)), h('div', { class: 'card-body' }, fields.length ? h('div', { class: 'fields-grid' }, fields.map(field => makeProductField(platform, field))) : h('p', { class: 'muted tiny' }, 'This platform does not need any additional product details.')));
  form.append(dataCard, ...(signin.card?[signin.card]:[]), errorArea, h('div', { class: 'run-bar client-run-bar' }, h('div', { class: 'run-hint' }, h('span', { 'data-connection-hint': 'true' }), h('br'), 'Your submission starts immediately when you click Run.'), runButton));
  form.addEventListener('submit', async event => {
    event.preventDefault(); errorArea.replaceChildren();
    if (!connected()) { toast('Connect the Chrome extension and refresh this page to run.', 'error'); return; }
    if (draft.uploads) { toast('Wait for your files to finish uploading.'); return; }
    const missing = fields.filter(field => { if (!field.required) return false; const value = draft.values[field.id]; return field.type === 'file' ? Array.isArray(value) ? !value.length || value.some(item => !item?.assetId) : !value?.assetId : field.type === 'list' ? !Array.isArray(value) || !value.some(v => String(v||'').trim()) || value.length>10 || value.some(v=>!String(v||'').trim()) : value == null || !String(value).trim(); });
    if (missing.length) {
      for (const field of missing) { const block = form.querySelector(`[data-field="${CSS.escape(field.id)}"]`); block?.classList.add('error'); block?.querySelector('.field-error')?.remove(); block?.append(h('small', { class: 'field-error' }, 'Add this detail before starting.')); }
      errorArea.append(notice(`Add ${missing.map(field => field.label).join(', ')} before starting.`, 'warning')); form.querySelector(`#data-${CSS.escape(missing[0].id)}`)?.focus(); return;
    }
    if (!form.reportValidity()) return;
    const signinPlan = signin.plan(); const needsPassword = signin.needsPassword();
    if (needsPassword && !signin.password()) { document.querySelector('#signin-password')?.focus(); return; }
    busy(runButton, 'Starting your submission…'); signin.disable(true); let createdRun = null; let credentialsSent = !needsPassword;
    try {
      await persistDraft(platform.id);
      if (!connected()) throw new Error('Chrome disconnected. Refresh this page before starting.');
      const result = await api('/api/runs', 'POST', { recipeId: platform.id, values: clone(draft.values), signin: signinPlan }); createdRun = result.run || result;
      if (needsPassword) {
        try { await api(`/api/runs/${encodeURIComponent(createdRun.id)}/credentials`, 'POST', { password: signin.password() }); credentialsSent = true; }
        finally { signin.clear(); }
      }
      connectBridge(true); bridge('RUN', { runId: createdRun.id }); go(`runs/${createdRun.id}`); await syncState();
    } catch (error) {
      if (createdRun && !credentialsSent) { try { await api(`/api/runs/${encodeURIComponent(createdRun.id)}/control`, 'POST', { action: 'cancel' }); } catch { /* The run remains unstarted; no automatic retry. */ } }
      errorArea.replaceChildren(notice(errorText(error), 'error')); signin.disable(false); idle(runButton, 'Run submission'); updateConnection();
    }
  });
  const summary = h('aside', { class: 'summary-card' }, h('h3', {}, 'Ready to submit'), h('p', {}, 'Enter your product text and upload your images. The platform’s configured choices are applied automatically.'), h('div', { class: 'summary-rule' }), h('p', {}, 'The submission uses your own Chrome browser and website account.'), h('p', { class: 'summary-footnote' }, 'If the website needs a verification step, open its tab to complete it. Your progress stays saved.'));
  main.replaceChildren(backLink(), headingNode, h('div', { class: 'recording-layout' }, form, summary)); updateConnection();
}

function renderHistory() {
  setPage('Recent submissions', 'runs'); const runs = [...ui.state.runs].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  main.replaceChildren(heading('Recent submissions', 'See the progress and result of your submissions.', button('Refresh', async event => { const trigger = event.currentTarget; busy(trigger, 'Refreshing…'); try { await syncState(); renderHistory(); } catch (error) { toast(errorText(error), 'error'); idle(trigger, 'Refresh'); } }, 'small')),
    runs.length ? h('div', { class: 'history-list' }, runs.map(run => h('a', { class: 'history-item', href: `#/runs/${encodeURIComponent(run.id)}` }, h('div', { class: 'history-icon' }, icon(['verified','pending_verification'].includes(run.status) ? 'check' : run.status === 'running' ? 'play' : 'clock')), h('div', {}, h('div', { class: 'history-name' }, run.recipeName || run.platformName || 'Submission'), h('div', { class: 'history-date' }, dateLabel(run.createdAt))), h('span', { class: 'history-progress' }, progressLabel(run)), statusBadge(run.status), h('span', { class: 'history-arrow' }, '›')))) : empty('Your submissions will appear here', 'Choose a platform and add your product details to start.', link('Open platforms', '#/platforms', 'primary'), 'clock'));
  ui.listFingerprint = JSON.stringify(runs.map(run => [run.id, run.status, run.cursor]));
}
function progressLabel(run) { const completed = run.cursor || 0; const total = stepCount(run); if (run.status === 'failed' && completed < total) return `Step ${run.currentStep?.number || run.failedStepNumber || completed + 1} failed`; return total ? (run.skippedCount?`${completed-run.skippedCount} complete · ${run.skippedCount} skipped`:`${completed} / ${total} steps complete`) : 'Ready'; }
function clientRunMessage(run) {
  if(run.status==='completed'&&run.skippedCount)return `Recording ended with ${run.skippedCount} skipped step(s). Check the website before treating it as submitted.`;
  if (run.requiresRestart) return 'This submission uses an older platform configuration. Open the platform and start a new submission.';
  if (run.status === 'failed') {
    const completed = run.cursor || 0; const total = stepCount(run); if (total && completed >= total) return 'The website’s final result could not be checked. Open the website to review the outcome.';
    return `Step ${run.currentStep?.number || run.failedStepNumber || completed + 1} could not finish. ${completed-(run.skippedCount||0)} steps completed${run.skippedCount?`, ${run.skippedCount} skipped`:''}. Open the website tab to check what happened, then retry or contact your workspace operator.`;
  }
  if (run.status === 'paused') {
    if (['auth', 'credentials'].includes(run.pauseReason)) return 'Complete website sign-in in the opened tab. Your progress is saved.';
    if (run.pauseReason === 'verification') return 'The website needs you to complete verification in its tab.';
    return 'The submission is paused. Open the website tab before continuing.';
  }
  if (run.status === 'completed') return 'All submission steps completed. Check the website for its final result.';
  if (run.status === 'verified') return 'The website confirmed the configured submission result.';
  if (run.status === 'pending_verification') return run.confirmationText || 'The website received the submission and requires email verification before publication.';
  if (run.status === 'cancelled') return 'This submission was cancelled. Its progress remains saved.';
  return 'Ready to start directly in your connected Chrome browser.';
}
function signinLabel(plan) { if (!plan) return ''; if (plan.alreadyLoggedIn) return 'Using your existing website session'; return plan.method === 'google' ? 'Google sign-in' : plan.method === 'email-password' ? 'Email sign-in for this submission' : 'Website sign-in'; }
async function controlRun(run, action, resolution, trigger) {
  const label = trigger?.textContent; if (trigger) busy(trigger, 'Updating…');
  if(resolution==='skip') { if(!connected()){toast('Reconnect Chrome before skipping.','error');if(trigger)idle(trigger,label);return;} if(!window.confirm(`Skip step ${run.cursor+1} without executing it? This will be recorded as skipped.`)){if(trigger)idle(trigger,label);return;} bridge('CONTROL',{runId:run.id,action,resolution,expectedIndex:run.cursor});if(trigger)idle(trigger,label);return; }
  try { await api(`/api/runs/${encodeURIComponent(run.id)}/control`, 'POST', { action, ...(resolution ? { resolution } : {}) }); connectBridge(true); bridge('CONTROL', { runId: run.id, action, ...(resolution ? { resolution } : {}), serverApplied: true }); ui.runFingerprint = ''; await refreshCurrentRun(); }
  catch (error) { toast(errorText(error), 'error'); if (trigger) idle(trigger, label); }
}
function eventLabel(event) {
  const n = Number.isInteger(event.index) ? event.index + 1 : null;
  if (event.kind === 'step_started') return n ? `Step ${n} started` : 'Continuing submission';
  if (event.kind === 'step_skipped') return `Step ${n} skipped by user`;
  if (event.kind === 'step_completed') return n ? `Step ${n} completed` : 'Step completed';
  if (event.kind === 'failed') return n ? `Step ${n} needs attention` : 'Submission needs attention';
  if (event.kind === 'started') return 'Submission started in Chrome';
  if (event.kind === 'paused') return 'Submission paused';
  if (event.kind === 'cancelled') return 'Submission cancelled';
  if (event.kind === 'completed') return 'All submission steps completed';
  if (event.kind === 'verified') return 'Submission result verified';
  return 'Progress saved';
}
function renderRun(run) {
  setPage(run.recipeName || run.platformName || 'Submission', 'runs'); const total = stepCount(run); const completed = Math.min(run.cursor || 0, total || run.cursor || 0); const finished = ['completed', 'verified', 'pending_verification', 'cancelled'].includes(run.status); const current = run.currentStep || {};
  const title = heading(run.recipeName || run.platformName || 'Submission', `Started ${dateLabel(run.createdAt)}.`, statusBadge(run.status));
  const percent = total ? Math.round(completed / total * 100) : 0;
  const fill = h('div', { class: `progress-fill ${run.status === 'verified' ? 'verified' : run.status === 'completed' ? 'done' : ''}` }); fill.style.width = `${percent}%`;
  const progress = h('section', { class: 'progress-card' }, h('div', { class: 'progress-labels' }, h('strong', {}, run.skippedCount?`${completed-(run.skippedCount||0)} completed, ${run.skippedCount} skipped / ${total} steps`:`${completed} of ${total} steps completed`), `${percent}%`), h('div', { class: 'progress-track', role: 'progressbar', 'aria-valuenow': completed, 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-label': 'Submission progress' }, fill));
  if (run.status !== 'running' || run.requiresRestart) progress.append(notice(clientRunMessage(run), run.status === 'failed' ? 'error' : run.status === 'verified' ? 'success' : run.status === 'paused' ? 'warning' : '', run.status === 'verified' && safeUrl(run.resultUrl) ? h('a', { href: safeUrl(run.resultUrl), target: '_blank', rel: 'noopener noreferrer' }, 'Open result ↗') : null));
  if (!finished && !run.requiresRestart && completed < total) progress.append(h('div', { class: 'current-step' }, h('div', { class: 'eyebrow' }, run.status === 'failed' ? `Failed at step ${current.number || run.failedStepNumber || completed + 1}` : `Step ${current.number || completed + 1}`), h('p', {}, actionLabels[current.action || current.op] || 'Continuing your submission')));
  if (run.signin) progress.append(h('p', { class: 'muted tiny spaced' }, signinLabel(run.signin)));
  const actions = h('div', { class: 'run-actions' });
  if (!run.requiresRestart) {
    if (run.status === 'ready') actions.append(button([icon('play'), 'Start in Chrome'], () => { if (!connected()) { go('setup'); return; } bridge('RUN', { runId: run.id }); }, 'primary'));
    if (run.status === 'running') actions.append(button([icon('pause'), 'Pause'], event => controlRun(run, 'pause', undefined, event.currentTarget)));
    if (['paused', 'failed'].includes(run.status)) {
      const auth = ['auth', 'verification', 'credentials'].includes(run.pauseReason) || current.action === 'auth';
      actions.append(button(auth ? 'Continue' : 'Retry this step', event => controlRun(run, 'resume', 'retry', event.currentTarget), 'primary'));
      if (!auth && (run.activeStep || run.pendingIndex != null)) actions.append(button('I completed this step', event => controlRun(run, 'resume', 'done', event.currentTarget)));
      if (run.canSkip) actions.append(button('Skip this step', event=>controlRun(run,'resume','skip',event.currentTarget),'ghost'));
    }
    if (run.tabId) actions.append(button('Open website tab', () => bridge('FOCUS_RUN', { runId: run.id }), 'small'));
    if (!finished) actions.append(button([icon('stop'), 'Cancel'], event => controlRun(run, 'cancel', undefined, event.currentTarget), 'ghost'));
  }
  if (run.requiresRestart && !finished) actions.append(button('Cancel this older submission', event => controlRun(run, 'cancel', undefined, event.currentTarget), 'ghost'));
  if (run.recipeId) actions.append(link(run.requiresRestart ? 'Open platform to restart' : 'Open platform', `#/platforms/${encodeURIComponent(run.recipeId)}`, run.requiresRestart ? 'primary' : 'ghost'));
  progress.append(actions);
  if (['paused', 'failed'].includes(run.status) && !run.requiresRestart && run.pauseReason !== 'auth') progress.append(h('p', { class: 'muted tiny spaced' }, 'Check the website before retrying a step that may already have submitted your product.'));
  const events = [...(run.events || [])].filter(event => event.kind !== 'info').slice(-15).reverse();
  const activity = h('aside', { class: 'events-card' }, h('h3', {}, 'Recent progress'), h('div', { class: 'event-list' }, events.length ? events.map(event => h('div', { class: `event ${event.kind}` }, h('div', { class: 'event-time' }, timeLabel(event.at || event.createdAt || event.time)), h('div', { class: 'event-message' }, eventLabel(event)))) : h('p', { class: 'muted tiny vertical-gap' }, 'Your progress will appear here.')));
  main.replaceChildren(backLink('Recent submissions', 'runs'), title, h('div', { class: 'run-layout' }, progress, activity));
  ui.runFingerprint = JSON.stringify([run.id, run.status, run.cursor, run.events?.length, run.updatedAt, run.requiresRestart]);
}
function renderSetup() {
  setPage('Browser setup', 'setup');
  const step = (number, title, content) => h('section', { class: 'setup-step' }, h('span', { class: 'setup-number' }, number), h('div', {}, h('h3', {}, title), content));
  const steps = h('div', { class: 'card' },
    step(1, 'Open LaunchHub in Chrome', h('p', {}, 'Keep the local LaunchHub server running while you submit. Use the dashboard address shown in its terminal.')),
    step(2, 'Load the supplied Chrome extension', h('p', {}, 'Open chrome://extensions, enable Developer mode, choose Load unpacked and select extension/dist inside your LaunchHub folder. Disable any older LaunchHub extension.')),
    step(3, 'Refresh this page', [h('p', {}, 'The Chrome connection is automatic. You do not need to create a LaunchHub account.'), button('Check connection', async event => { const trigger = event.currentTarget; busy(trigger, 'Checking…'); try { await syncState(); connectBridge(true); setTimeout(() => { idle(trigger, 'Check connection'); toast(connected() ? 'Chrome is connected.' : 'Load the extension and refresh this page.', connected() ? 'success' : ''); }, 900); } catch (error) { toast(errorText(error), 'error'); idle(trigger, 'Check connection'); } }, 'small secondary top-gap')]),
    step(4, 'Choose a platform and add your details', [h('p', {}, 'Enter your product text, upload your images and select your website sign-in method. Click Run submission to start immediately.'), link('Open platforms', '#/platforms', 'small primary')]));
  const help = h('aside', { class: 'card setup-faq' }, h('section', {}, h('h3', {}, 'Your website account'), h('p', {}, 'Choose “already signed in” to use your existing Chrome session. For Google, enter the exact account email. LaunchHub selects it when visible and handles verified basic sign-in; finish any security checks in the website tab. For email sign-in, your password is used only for that submission.')), h('section', {}, h('h3', {}, 'When the website needs your help'), h('p', {}, 'Complete any verification in the website tab. The submission keeps its place, and you can return to LaunchHub to see progress.')), h('section', {}, h('h3', {}, 'A platform needs an update?'), h('p', {}, 'Tell your workspace operator which platform and step stopped. Your completed-step count is shown in the submission status.')), h('section', {}, h('h3', {}, 'Keep the browser connection open'), h('p', {}, 'Keep Chrome’s automation banner open during a submission. Closing it stops the browser connection.')));
  main.replaceChildren(heading('Connect your browser', 'Set up Chrome once, then submit using your own website accounts.'), h('div', { class: 'setup-layout' }, steps, help));
}
async function renderRoute() {
  const token = ++ui.routeVersion; const parts = route(); ui.runFingerprint = '';
  try {
    if (!ui.serverOnline) await syncState();
    if (parts[0] === 'setup') { renderSetup(); return; }
    if (parts[0] === 'runs' && parts[1]) { setPage('Submission', 'runs'); main.replaceChildren(loading('Loading your submission…')); const result = await api(`/api/runs/${encodeURIComponent(parts[1])}`); if (token === ui.routeVersion) renderRun(result.run || result); return; }
    if (parts[0] === 'runs') { renderHistory(); return; }
    if (parts[0] === 'platforms' && parts[1]) { setPage('Product details'); main.replaceChildren(loading('Opening the platform…')); const platform = await loadPlatform(parts[1]); if (token === ui.routeVersion) renderPlatform(platform); return; }
    if (parts[0] !== 'platforms') { history.replaceState(null, '', '#/platforms'); }
    renderPlatforms();
  } catch (error) { if (token === ui.routeVersion) main.replaceChildren(heading('Could not open this page', errorText(error)), button('Try again', () => renderRoute(), 'primary'), link('Back to platforms', '#/platforms', 'ghost')); }
}
async function refreshCurrentRun() { const parts = route(); if (parts[0] !== 'runs' || !parts[1]) return; const result = await api(`/api/runs/${encodeURIComponent(parts[1])}`); const run = result.run || result; if (route()[1] !== run.id) return; const fingerprint = JSON.stringify([run.id, run.status, run.cursor, run.events?.length, run.updatedAt, run.requiresRestart]); if (fingerprint !== ui.runFingerprint) renderRun(run); }
async function poll() {
  if (ui.polling) return; ui.polling = true;
  try { await syncState(); const parts = route(); if (parts[0] === 'runs' && parts[1]) await refreshCurrentRun(); else if (parts[0] === 'runs') { const fp = JSON.stringify([...ui.state.runs].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).map(run => [run.id, run.status, run.cursor])); if (fp !== ui.listFingerprint) renderHistory(); } else if (parts[0] === 'platforms' && !parts[1]) { const fp = JSON.stringify(ui.state.recipes.map(platform => [platform.id, platform.name, platform.revision])); if (fp !== ui.listFingerprint) renderPlatforms(); } }
  catch { updateConnection(); } finally { ui.polling = false; }
}
window.addEventListener('hashchange', () => { renderRoute(); window.scrollTo({ top: 0 }); });
window.addEventListener('focus', () => { connectBridge(true); poll(); });
window.addEventListener('beforeunload', event => { if ([...drafts.values()].some(draft => draft.uploads || draft.revision > draft.savedRevision)) { event.preventDefault(); event.returnValue = ''; } });
await renderRoute();
setInterval(poll, 2200);
