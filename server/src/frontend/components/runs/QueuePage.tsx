'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {jobs} from '../../lib/workspace-api';
import {api} from '../../lib/client-api.js';
import {useWorkspace} from '../shared/WorkspaceProvider';
import type {PageResult,QueueJob} from '../../../types/workspace';
import {Heading,Notice,Status} from '../shared/ui/Primitives';
import Pagination from '../shared/ui/Pagination';
import {SkipStepButton} from './SkipStepButton';

type QueueState={status:'running'|'paused';effectiveStatus?:'running'|'paused'|'needs_attention'|'idle';counts:Record<string,number>};
export default function QueuePage({campaignId=''}:{campaignId?:string}){
  const ws=useWorkspace();const [data,setData]=useState<PageResult<QueueJob>>({items:[],page:1,limit:25,total:0});const refreshSequence=useRef(0);
  const [queue,setQueue]=useState<QueueState>({status:'paused',counts:{}}),[page,setPage]=useState(1),[q,setQ]=useState(''),[filter,setFilter]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const refresh=useCallback(async()=>{const sequence=++refreshSequence.current;const [listing,state]=await Promise.all([jobs({page,limit:100,q,status:filter,campaignId}),api('/api/workspace/queue/state')]);if(sequence===refreshSequence.current){setData(listing);setQueue(state);}},[page,q,filter,campaignId]);
  useEffect(()=>{let stale=false;const load=()=>refresh().catch(e=>{if(!stale)setError(e.message)});void load();const timer=setInterval(load,3500);return()=>{stale=true;clearInterval(timer)};},[refresh,revision]);
  const active=data.items.find(job=>['active','dispatching','attention'].includes(job.status)&&job.runId);
  async function controlQueue(action:'start'|'pause'|'resume'){
    if(busy)return;setBusy(true);setError('');
    let serverConfirmed=false;
    try{
      if(action!=='pause'&&!ws.connected)ws.connect(true);
      if(action!=='pause'&&active?.runId&&['paused','failed'].includes(active.runStatus||'')){
        const run=ws.state.runs.find(item=>item.id===active.runId),resolution=run?.activeStep?'retry':undefined;
        if(resolution&&!await ws.confirm({title:'Review before retrying',description:'This step may already have changed the website. Inspect the platform page before retrying this step.',confirmLabel:'Retry once'}))return;
        await api(`/api/runs/${encodeURIComponent(active.runId)}/control`,'POST',{action:'resume',...(resolution?{resolution}:{})});
        const next=await api('/api/workspace/queue/control','POST',{action});serverConfirmed=true;setQueue(next);
        await ws.command('CONTROL',{runId:active.runId,action:'resume',...(resolution?{resolution}:{}),serverApplied:true});
        await ws.command('QUEUE_WAKE');
      }else if(action==='pause'){
        const next=await api('/api/workspace/queue/control','POST',{action});serverConfirmed=true;setQueue(next);
        if(active?.runStatus==='running'){
        await api(`/api/runs/${encodeURIComponent(active.runId!)}/control`,'POST',{action:'pause'});
        await ws.command('CONTROL',{runId:active.runId,action:'pause',serverApplied:true});
        }
      }else{
        const next=await api('/api/workspace/queue/control','POST',{action});serverConfirmed=true;setQueue(next);
        await ws.command('QUEUE_WAKE');
      }
      await ws.refresh();await refresh();
      setRevision(value=>value+1);
    }catch(e){await ws.refresh();await refresh().catch(()=>{});setError(serverConfirmed?'Queue state was saved. Chrome has not confirmed the update yet; keep the extension open while it reconnects.':(e as Error).message)}finally{setBusy(false)}
  }
  async function action(id:string,op:'cancel'|'retry'|'skip-platform'){
    if(busy)return;
    if(op==='skip-platform'&&!await ws.confirm({title:'Skip this platform?',description:'LaunchHub will stop this platform submission and record that it was skipped. It will not be marked verified.',confirmLabel:'Skip Platform',danger:true}))return;
    if(op==='cancel'&&!await ws.confirm({title:'Cancel submission?',description:'The saved run history will remain available.',confirmLabel:'Cancel submission',danger:true}))return;
    let serverConfirmed=false;setBusy(true);setError('');try{const result=await api(`/api/workspace/jobs/${encodeURIComponent(id)}/${op}`,'POST',{});serverConfirmed=true;if(result.runId)await ws.command('CONTROL',{runId:result.runId,action:'cancel',serverApplied:true});await ws.command('QUEUE_WAKE');await ws.refresh();await refresh();setRevision(value=>value+1)}catch(e){await ws.refresh();await refresh().catch(()=>{});setError(serverConfirmed?'The action was saved. Chrome has not confirmed stopping or refreshing yet; it will reconcile when the extension reconnects.':(e as Error).message)}finally{setBusy(false)}
  }
  async function runAction(job:QueueJob,action:'pause'|'resume'|'cancel',resolution?:'retry'|'done'|'skip'){
    if(busy||!job.runId)return;
    if(action==='cancel'&&!await ws.confirm({title:'Cancel submission?',description:'The saved run history will remain available.',confirmLabel:'Cancel submission',danger:true}))return;
    if(action==='resume'&&resolution==='retry'&&!await ws.confirm({title:'Retry this step?',description:'Inspect the website before retrying. LaunchHub will make one explicit retry.',confirmLabel:'Retry once'}))return;
    if(action==='resume'&&resolution==='done'&&!await ws.confirm({title:'Mark this step handled?',description:'The current step will not run again. Continue with the remaining steps?',confirmLabel:'Mark handled'}))return;
    if(action==='resume'&&resolution==='skip'&&!await ws.confirm({title:'Skip current step?',description:'LaunchHub will record the omission and will not mark this submission verified.',confirmLabel:'Skip step',danger:true}))return;
    let serverConfirmed=false;setBusy(true);setError('');try{
      if(action==='resume'){
        if(!ws.connected)ws.connect(true);
      }
      const run=ws.state.runs.find(item=>item.id===job.runId);
      await api(`/api/runs/${encodeURIComponent(job.runId)}/control`,'POST',{action,...(resolution?{resolution}:{}),...(resolution==='skip'&&run?{expectedIndex:run.cursor}:{})});
      serverConfirmed=true;
      if(action==='resume')await api('/api/workspace/queue/control','POST',{action:'resume'});
      await ws.command('CONTROL',{runId:job.runId,action,...(resolution?{resolution}:{}),...(resolution==='skip'&&run?{expectedIndex:run.cursor}:{}),serverApplied:true});
      if(action==='resume')await ws.command('QUEUE_WAKE');
      await ws.refresh();await refresh();
      setRevision(value=>value+1);
    }catch(e){await ws.refresh();await refresh().catch(()=>{});setError(serverConfirmed?'The action was saved. Chrome has not confirmed it yet; keep the extension open while it reconnects.':(e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <Heading title="Submission queue" description="The queue owns submission execution. Jobs continue from the backend while this page is closed and pause for review when an outcome is uncertain."/>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <input className="control max-w-xs" value={q} aria-label="Search queue" placeholder="Search platform" onChange={e=>{setQ(e.target.value);setPage(1)}}/>
      <select className="control max-w-[180px]" value={filter} aria-label="Filter status" onChange={e=>{setFilter(e.target.value);setPage(1)}}>{['','queued','dispatching','active','paused','attention','failed','interrupted','finished','skipped','cancelled'].map(s=><option key={s} value={s}>{s||'All statuses'}</option>)}</select>
      {!campaignId&&<><Status status={queue.effectiveStatus||queue.status}/>{queue.effectiveStatus==='idle'&&<span className="help">Queue is enabled and waiting for jobs.</span>}{queue.effectiveStatus==='needs_attention'&&<span className="help">Review, skip, or cancel the submissions that need attention.</span>}{queue.effectiveStatus!=='needs_attention'&&(queue.status==='running'?<button className="btn" disabled={busy} onClick={()=>controlQueue('pause')}>Pause queue</button>:<button className="btn btn-primary" disabled={busy} onClick={()=>controlQueue(queue.counts.queued?'start':'resume')}>{queue.counts.queued?'Start queue':'Resume queue'}</button>)}</>}
      <button className="btn" onClick={()=>setRevision(value=>value+1)}>Refresh</button>
    </div>
    {campaignId&&<Link className="mb-3 block text-sm text-indigo-700" href="/queue">Show all queue jobs</Link>}
    {error&&<div className="mb-4"><Notice error>{error}</Notice></div>}
    <div className="surface overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-4">Platform</th><th className="p-4">Status</th><th className="p-4">Progress</th><th className="p-4">Attempts</th><th className="p-4">Actions</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{data.items.map(job=>{
        const run=ws.state.runs.find(item=>item.id===job.runId),total=run?.totalSteps||0;
        const needsAttention=['attention','paused','failed','interrupted'].includes(job.status)||['paused','failed'].includes(job.runStatus||'');
        const running=['active','dispatching','running'].includes(job.status)&&!needsAttention;
        return <tr key={job.id}>
          <td className="p-4 font-semibold">{job.recipeName}{job.error&&<p className="help max-w-sm">{job.error}</p>}</td>
          <td className="p-4"><Status status={job.status}/>{job.run?.authState&&job.run.authState.state!=='AUTH_SUCCESS'&&<p className="help">{job.run.authState.state.replace(/^AUTH_/,'').toLowerCase().replaceAll('_',' ')}</p>}{job.runStatus&&<p className="help">Run: {job.runStatus}</p>}</td>
          <td className="p-4">{total?`${Math.min(job.currentStep,total)} / ${total} steps`:'—'}{job.heartbeatAt&&<p className="help">Last heartbeat {new Date(job.heartbeatAt).toLocaleTimeString()}</p>}</td>
          <td className="p-4">{job.attemptCount}</td>
          <td className="p-4"><div className="flex flex-wrap gap-2">
            {job.status==='queued'&&<><button className="btn" disabled={busy} onClick={()=>action(job.id,'skip-platform')}>Skip Platform</button><button className="btn" disabled={busy} onClick={()=>action(job.id,'cancel')}>Cancel</button></>}
            {running&&<>{job.runId&&<><button className="btn" disabled={busy} onClick={()=>runAction(job,'pause')}>Pause</button>{run?.canSkip&&<SkipStepButton disabled={busy} onSkip={()=>runAction(job,'resume','skip')}/>}</>}<button className="btn" disabled={busy} onClick={()=>action(job.id,'skip-platform')}>Skip Platform</button><button className="btn" disabled={busy} onClick={()=>action(job.id,'cancel')}>Cancel</button></>}
            {needsAttention&&<>{job.runId&&<><button className="btn" disabled={busy||!run} title="Review the website before retrying the current step." onClick={()=>runAction(job,'resume','retry')}>Retry Step</button>{run?.canSkip&&<SkipStepButton disabled={busy} onSkip={()=>runAction(job,'resume','skip')}/>}<button className="btn btn-primary" disabled={busy||Boolean(run?.activeStep)} title={run?.activeStep?'Retry or skip the interrupted step before resuming.':''} onClick={()=>runAction(job,'resume')}>Resume</button></>}<button className="btn" disabled={busy} onClick={()=>action(job.id,'skip-platform')}>Skip Platform</button><button className="btn" disabled={busy} onClick={()=>action(job.id,'cancel')}>Cancel</button></>}
            {job.runId&&(running||needsAttention)&&<button className="btn" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await ws.command('FOCUS_RUN',{runId:job.runId});}catch(e){setError((e as Error).message||'Chrome could not open the website tab. Check the extension connection and try again.');}finally{setBusy(false)}}}>Open Website</button>}
            {job.runId&&<Link className="btn" href={'/runs/'+encodeURIComponent(job.runId)}>View run</Link>}
          </div></td>
        </tr>;
      })}{!data.items.length&&<tr><td colSpan={5} className="p-8 text-center text-slate-500">No matching queue jobs.</td></tr>}</tbody>
    </table><Pagination {...data} onPage={setPage}/></div>
    <p className="help mt-4">A job with a run history cannot be retried automatically. Review the website and its run before taking action.</p>
  </>;
}
