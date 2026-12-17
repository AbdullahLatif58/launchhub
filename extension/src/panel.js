const $ = id => document.getElementById(id);
const statuses = {ready:'Ready to start',running:'In progress',paused:'Needs attention',failed:'Could not finish',cancelled:'Cancelled',completed:'Steps completed',verified:'Submission verified',pending_verification:'Verify by email'};
let refreshing = false;
function friendlyError(value) {
  const text = typeof value === 'string' ? value : value?.message || '';
  if (/credential|password|sign.in|login/i.test(text)) return 'Website sign-in needs attention. Open the platform in LaunchHub to enter sign-in details for a new submission.';
  if (/already.*(running|starting)|another.*(recording|submission).*progress/i.test(text)) return 'Another submission is in progress. Finish or cancel it before starting another.';
  if (/ended|cancelled/i.test(text)) return 'This submission has ended. Start a new one from LaunchHub.';
  if (/connect|fetch|server|token|dashboard|context invalidated/i.test(text)) return 'Open LaunchHub and refresh its page to reconnect the browser.';
  return 'This action could not finish. Open LaunchHub to check the submission.';
}
async function send(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(friendlyError(result?.error));
  return result;
}
function notice(message) { $('notice').textContent = message || ''; $('notice').hidden = !message; }
function button(text, message, style = '') {
  const el = document.createElement('button'); el.textContent = text; el.className = style;
  el.addEventListener('click', async () => { if(message.resolution==='skip'&&!window.confirm(`Skip step ${message.expectedIndex+1} without executing it?`))return;el.disabled = true; try { await send(message); notice(''); await refresh(); } catch (error) { notice(friendlyError(error)); } finally { el.disabled = false; } });
  return el;
}
function appendText(parent, tag, text, className = '') { const el = document.createElement(tag); el.textContent = text; el.className = className; parent.append(el); return el; }
function renderRun(run) {
  const item = document.createElement('article'); item.className = 'run';
  appendText(item,'h3',run.recipeName || run.platformName || 'Submission');
  appendText(item,'div',statuses[run.status] || 'Ready to start',`state ${run.status || 'ready'}`);
  const total = run.stepCount ?? run.totalSteps ?? 0; const completed = run.cursor || 0;
  if (total) { const progress = document.createElement('progress'); progress.value = Math.min(completed,total); progress.max = total; item.append(progress); }
  appendText(item,'div',total ? (run.skippedCount?`${completed-run.skippedCount} completed, ${run.skippedCount} skipped / ${total}`:`${completed} of ${total} steps completed`) : 'Ready to start','meta');
  if (run.requiresRestart) appendText(item,'p','This submission uses an older platform configuration. Start a new submission from LaunchHub.');
  else if (run.status === 'failed') {
    if (total && completed >= total) appendText(item,'p','The final result could not be checked. Open the website to review its outcome.','run-error');
    else appendText(item,'p',`Step ${run.currentStep?.number || run.failedStepNumber || completed + 1} failed after ${completed-(run.skippedCount||0)} completed steps${run.skippedCount?` and ${run.skippedCount} skipped`:''}. Open the website tab to check before retrying.`,'run-error');
  } else if (run.status === 'paused') appendText(item,'p',['auth','credentials'].includes(run.pauseReason) ? (run.signin?.method==='google' ? 'Matching your Google account automatically when possible. Complete any required verification in the opened tab.' : 'Complete website sign-in in the opened tab.') : run.pauseReason === 'verification' ? 'Complete the website verification in its tab.' : 'Your submission is paused. Check the website before continuing.');
  else if (run.status === 'completed') appendText(item,'p',run.skippedCount?'Recording ended with skipped steps. Check the website for its final result.':'All steps completed. Check the website for its final result.');
  else if (run.status === 'verified') appendText(item,'p','The configured submission result was confirmed.');
  else if (run.status === 'pending_verification') appendText(item,'p',run.confirmationText || 'Please check your email to verify this submission.');
  if (run.signin) {
    const label = run.signin.alreadyLoggedIn ? 'Using your existing website session' : run.signin.method === 'google' ? 'Google sign-in' : run.signin.method === 'email-password' ? 'Email sign-in for this submission' : 'Website sign-in';
    appendText(item,'div',label,'signin-method');
  }
  const controls = document.createElement('div'); controls.className = 'controls';
  const control = (label,action,resolution,style) => button(label,{type:'CONTROL',runId:run.id,action,resolution},style);
  if (run.requiresRestart) {
    controls.append(button('Restart in LaunchHub',{type:'OPEN_DASHBOARD'},'primary'));
    if (['ready','running','paused','failed'].includes(run.status)) controls.append(control('Cancel older submission','cancel',undefined,'danger'));
  }
  else {
    if (run.status === 'ready') controls.append(button('Start submission',{type:'RUN',runId:run.id},'primary'));
    if (run.status === 'running') controls.append(control('Pause','pause'));
    if (['paused','failed'].includes(run.status)) {
      const auth = ['auth','verification','credentials'].includes(run.pauseReason) || run.currentStep?.action === 'auth';
      controls.append(control(auth ? 'Continue' : 'Retry this step','resume','retry','primary'));
      if (!auth && (run.activeStep || run.pendingIndex != null)) controls.append(control('I completed this step','resume','done'));
      if(run.canSkip)controls.append(button('Skip this step',{type:'CONTROL',runId:run.id,action:'resume',resolution:'skip',expectedIndex:run.cursor}));
    }
    if (run.tabId) controls.append(button('Open website tab',{type:'FOCUS_RUN',runId:run.id}));
    if (['ready','running','paused','failed'].includes(run.status)) controls.append(control('Cancel','cancel',undefined,'danger'));
  }
  item.append(controls); return item;
}
async function refresh() {
  if (refreshing) return; refreshing = true;
  try {
    const result = await send({type:'GET_STATE'});
    $('connection').textContent = result.connected ? 'Connected' : 'Offline'; $('connection').className = `pill${result.connected ? ' good' : ''}`;
    $('version').textContent = `LaunchHub ${result.version}`;
    const runs = [...(result.state?.runs || [])].slice(0,12); $('runs').replaceChildren(...runs.map(renderRun));
    if (!runs.length) appendText($('runs'),'p','Choose a platform in LaunchHub, enter your product details and start a submission.','empty');
    if (result.lastError) notice(friendlyError(result.lastError));
  } catch (error) { $('connection').textContent = 'Offline'; $('connection').className = 'pill'; notice(friendlyError(error)); }
  finally { refreshing = false; }
}
$('dashboard').addEventListener('click',async () => { try { await send({type:'OPEN_DASHBOARD'}); } catch (error) { notice(friendlyError(error)); } });
$('refresh').addEventListener('click',refresh);
refresh(); setInterval(refresh,3000);
