'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {actionLabels,safeUrl,terminal,api} from '../../lib/client-api.js';
import type {RunSummary} from '../../../types/workspace';
import {Heading,Notice,Panel,Status} from '../shared/ui/Primitives';
import {useWorkspace} from '../shared/WorkspaceProvider';
import {SkipStepButton} from './SkipStepButton';

function message(run:RunSummary){
  const authMessages:Record<string,string>={AUTH_INITIALIZING:'Preparing website sign-in checks.',AUTH_CHECKING_SESSION:'Checking the website session.',AUTH_ALREADY_AUTHENTICATED:'Signed-in session found.',AUTH_REQUIRED:'Website sign-in is required.',AUTH_LOGIN_STARTED:'Opening website sign-in.',AUTH_PROVIDER_DETECTED:'Google sign-in detected.',AUTH_WAITING_FOR_ACCOUNT:'Waiting for you to choose the Google account.',AUTH_WAITING_FOR_CONSENT:'Waiting for you to review Google access.',AUTH_WAITING_FOR_VERIFICATION:'Waiting for security verification.',AUTH_WAITING_FOR_REDIRECT:'Waiting for the platform to return from Google.',AUTH_VERIFYING_SESSION:'Verifying the platform session.',AUTH_TIMEOUT:'Website sign-in timed out. Resume after checking the platform tab.',AUTH_CANCELLED:'Website sign-in was cancelled.',AUTH_FAILED:'Website sign-in could not be verified.'};
  if(run.authState&&run.authState.state!=='AUTH_SUCCESS'&&run.status==='running')return authMessages[run.authState.state]||'Website sign-in is in progress.';
  if(run.requiresRestart)return 'This submission uses an older platform configuration. Check for an existing listing before starting a new submission.';
  if(run.status==='failed')return run.lastError||`Step ${run.currentStep?.number||run.cursor+1} could not finish. Inspect the website before retrying.`;
  if(run.status==='paused')return run.lastError||(['auth','credentials','verification'].includes(run.pauseReason||'')?'Complete website sign-in or verification in the opened tab. Progress is saved.':'Submission paused. Inspect the website before continuing.');
  if(run.status==='pending_verification')return run.confirmationText||'The website received your submission. Check your email to verify it.';
  if(run.status==='completed')return run.skippedCount?'Recording ended with skipped steps. Check the website for the actual result.':'Recorded steps completed. Check the website for publication.';
  if(run.status==='verified')return 'The website confirmed the configured result.';
  if(run.status==='cancelled')return 'Cancelled. Progress remains saved.';
  return 'The submission runs from the persistent queue.';
}

export default function RunPage({id}:{id:string}){
  const ws=useWorkspace();const [run,setRun]=useState<RunSummary|null>(null),[error,setError]=useState(''),[opening,setOpening]=useState(false),[skipping,setSkipping]=useState(false),requesting=useRef(false);
  const reload=useCallback(async()=>{
    if(requesting.current)return;
    requesting.current=true;
    try{const result=await api('/api/runs/'+encodeURIComponent(id));setRun(result.run||result);setError('');}
    catch(e){setError((e as Error).message);}
    finally{requesting.current=false;}
  },[id]);
  useEffect(()=>{void reload();const timer=setInterval(()=>void reload(),2200);return()=>clearInterval(timer);},[reload]);
  async function openWebsite(){if(opening)return;setOpening(true);setError('');try{await ws.command('FOCUS_RUN',{runId:id});}catch(e){setError((e as Error).message||'Chrome could not open the website tab. Check the extension connection and try again.');}finally{setOpening(false);}}
  async function skipStep(){
    if(!run?.canSkip||skipping)return;
    if(!await ws.confirm({title:'Skip current step?',description:'The step will be recorded as skipped. Authentication will still be checked before protected form actions.',confirmLabel:'Skip step',danger:true}))return;
    setSkipping(true);setError('');
    try{
      const expectedIndex=run.cursor;
      await api(`/api/runs/${encodeURIComponent(id)}/control`,'POST',{action:'resume',resolution:'skip',expectedIndex});
      await api('/api/workspace/queue/control','POST',{action:'resume'});
      await ws.command('CONTROL',{runId:id,action:'resume',resolution:'skip',expectedIndex,serverApplied:true});
      await ws.command('QUEUE_WAKE');await ws.refresh();await reload();
    }catch(e){setError((e as Error).message||'The current step could not be skipped.');await ws.refresh().catch(()=>{});}
    finally{setSkipping(false);}
  }
  if(!run)return <p className="help">{error||'Loading submission…'}</p>;
  const total=run.stepCount||run.totalSteps||0,completed=Math.min(run.cursor||0,total),percent=total?Math.round(completed/total*100):0,finished=terminal(run.status);
  return <>
    <Link href="/runs" className="mb-4 inline-block text-sm font-semibold text-indigo-700">← Recent submissions</Link>
    <Heading title={run.recipeName||'Submission'} description="Review submission progress and the recorded result.">
      <div className="mt-3"><Status status={run.status}/></div>
    </Heading>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
      <Panel title="Submission progress" action={<span className="font-semibold tabular-nums">{percent}%</span>}>
        <div className="mb-2 text-sm text-slate-600">{completed-(run.skippedCount||0)} completed{run.skippedCount?`, ${run.skippedCount} skipped`:''} / {total} steps</div>
        <progress className="h-3 w-full accent-indigo-600" value={completed} max={total||1} aria-label="Submission progress"/>
        <div className="my-4"><Notice error={run.status==='failed'}>{message(run)}</Notice></div>
        {!finished&&!run.requiresRestart&&completed<total&&<div className="mb-4 rounded-lg border border-slate-200 p-4"><p className="help">Step {run.currentStep?.number||completed+1}</p><p className="mt-1 text-sm font-semibold">{actionLabels[run.currentStep?.action||'']||'Continuing submission'}</p></div>}
        {run.signin&&<p className="help mb-4">{run.signin.alreadyLoggedIn?'Using existing website session':run.signin.method==='google'?'Google sign-in':'Website sign-in'}</p>}
        {run.authState&&<p className="help mb-4">Authentication: {run.authState.state.replace(/^AUTH_/,'').toLowerCase().replaceAll('_',' ')}</p>}
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-primary" href="/queue">Open submission queue</Link>
          {(run.tabId||!finished)&&<button className="btn" type="button" disabled={opening} onClick={openWebsite}>{opening?'Opening…':'Open Website'}</button>}
          {run.canSkip&&<SkipStepButton disabled={skipping} onSkip={()=>void skipStep()}/>}
          {run.recipeId&&<Link className="btn" href={'/platforms/'+encodeURIComponent(run.recipeId)}>Open platform</Link>}
          {run.status==='verified'&&safeUrl(run.resultUrl)&&<a className="btn" href={safeUrl(run.resultUrl)!} target="_blank" rel="noreferrer">Open result ↗</a>}
        </div>
        {error&&<div className="mt-4"><Notice error>{error}</Notice></div>}
      </Panel>
      <Panel title="Recent progress">
        <div className="space-y-3">{(run.events||[]).filter(e=>e.kind!=='info'||e.message==='Already signed in. Continuing to submission.').slice(-15).reverse().map((e,i)=><div key={e.eventId||i} className="border-b border-slate-100 pb-3"><p className="help">{e.at?new Date(e.at).toLocaleTimeString():''}</p><p className="mt-1 text-sm">{e.message||e.kind}</p></div>)}</div>
      </Panel>
    </div>
  </>;
}
