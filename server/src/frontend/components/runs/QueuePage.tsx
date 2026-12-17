'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {jobs} from '../../lib/workspace-api';
import {api} from '../../lib/client-api.js';
import {useWorkspace} from '../shared/WorkspaceProvider';
import type {PageResult,QueueJob} from '../../../types/workspace';
import {Heading,Notice,Status} from '../shared/ui/Primitives';
import Pagination from '../shared/ui/Pagination';

type QueueState={status:'running'|'paused';counts:Record<string,number>};
export default function QueuePage({campaignId=''}:{campaignId?:string}){
  const ws=useWorkspace();const [data,setData]=useState<PageResult<QueueJob>>({items:[],page:1,limit:25,total:0});
  const [queue,setQueue]=useState<QueueState>({status:'paused',counts:{}}),[page,setPage]=useState(1),[q,setQ]=useState(''),[filter,setFilter]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
  const refresh=useCallback(async()=>{const [listing,state]=await Promise.all([jobs({page,q,status:filter,campaignId}),api('/api/workspace/queue/state')]);setData(listing);setQueue(state);},[page,q,filter,campaignId]);
  useEffect(()=>{let stale=false;const load=()=>refresh().catch(e=>{if(!stale)setError(e.message)});void load();const timer=setInterval(load,3500);return()=>{stale=true;clearInterval(timer)};},[refresh,revision]);
  const active=data.items.find(job=>['active','dispatching','attention'].includes(job.status)&&job.runId);
  async function controlQueue(action:'start'|'pause'|'resume'){
    if(busy)return;setBusy(true);setError('');
    try{
      if(action!=='pause'&&!ws.connected)ws.connect(true);
      if(action!=='pause'&&active?.runId&&['paused','failed'].includes(active.runStatus||'')){
        const run=ws.state.runs.find(item=>item.id===active.runId),resolution=run?.activeStep?'retry':undefined;
        if(resolution&&!window.confirm('This step may already have changed the website. Inspect it before retrying. Continue?'))return;
        await api(`/api/runs/${encodeURIComponent(active.runId)}/control`,'POST',{action:'resume',...(resolution?{resolution}:{})});
        const next=await api('/api/workspace/queue/control','POST',{action});setQueue(next);
        ws.bridge('CONTROL',{runId:active.runId,action:'resume',...(resolution?{resolution}:{}),serverApplied:true});
        ws.bridge('QUEUE_WAKE');
      }else if(action==='pause'){
        const next=await api('/api/workspace/queue/control','POST',{action});setQueue(next);
        if(active?.runStatus==='running'){
        await api(`/api/runs/${encodeURIComponent(active.runId!)}/control`,'POST',{action:'pause'});
        ws.bridge('CONTROL',{runId:active.runId,action:'pause',serverApplied:true});
        }
      }else{
        const next=await api('/api/workspace/queue/control','POST',{action});setQueue(next);
        ws.bridge('QUEUE_WAKE');
      }
      setRevision(value=>value+1);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function action(id:string,op:'cancel'|'skip'|'retry'){
    if(busy)return;setBusy(true);setError('');try{await api(`/api/workspace/jobs/${encodeURIComponent(id)}/${op}`,'POST',{});setRevision(value=>value+1)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function runAction(job:QueueJob,action:'pause'|'resume'|'cancel',resolution?:'retry'|'done'|'skip'){
    if(busy||!job.runId)return;if(action==='cancel'&&!window.confirm('Cancel this submission? The saved run history will remain available.'))return;
    if(action==='resume'&&resolution==='retry'&&!window.confirm('Inspect the website before retrying this step. Continue with one explicit retry?'))return;
    if(action==='resume'&&resolution==='done'&&!window.confirm('Mark this step handled and continue without running it again?'))return;
    if(action==='resume'&&resolution==='skip'&&!window.confirm('Skip this step? LaunchHub will record the omission and will not mark the submission verified.'))return;
    setBusy(true);setError('');try{
      if(action==='resume'){
        if(!ws.connected)ws.connect(true);
      }
      const run=ws.state.runs.find(item=>item.id===job.runId);
      await api(`/api/runs/${encodeURIComponent(job.runId)}/control`,'POST',{action,...(resolution?{resolution}:{}),...(resolution==='skip'&&run?{expectedIndex:run.cursor}:{})});
      if(action==='resume')await api('/api/workspace/queue/control','POST',{action:'resume'});
      ws.bridge('CONTROL',{runId:job.runId,action,...(resolution?{resolution}:{}),...(resolution==='skip'&&run?{expectedIndex:run.cursor}:{}),serverApplied:true});
      if(action==='resume')ws.bridge('QUEUE_WAKE');
      setRevision(value=>value+1);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <Heading title="Submission queue" description="The queue owns submission execution. Jobs continue from the backend while this page is closed and pause for review when an outcome is uncertain."/>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <input className="control max-w-xs" value={q} aria-label="Search queue" placeholder="Search platform" onChange={e=>{setQ(e.target.value);setPage(1)}}/>
      <select className="control max-w-[180px]" value={filter} aria-label="Filter status" onChange={e=>{setFilter(e.target.value);setPage(1)}}>{['','queued','active','finished','attention','skipped','cancelled'].map(s=><option key={s} value={s}>{s||'All statuses'}</option>)}</select>
      {!campaignId&&<><Status status={queue.status}/>{queue.status==='running'?<button className="btn" disabled={busy} onClick={()=>controlQueue('pause')}>Pause queue</button>:<button className="btn btn-primary" disabled={busy} onClick={()=>controlQueue(queue.counts.queued?'start':'resume')}>{queue.counts.queued?'Start queue':'Resume queue'}</button>}</>}
      <button className="btn" onClick={()=>setRevision(value=>value+1)}>Refresh</button>
    </div>
    {campaignId&&<Link className="mb-3 block text-sm text-indigo-700" href="/queue">Show all queue jobs</Link>}
    {error&&<div className="mb-4"><Notice error>{error}</Notice></div>}
    <div className="surface overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-4">Platform</th><th className="p-4">Status</th><th className="p-4">Progress</th><th className="p-4">Attempts</th><th className="p-4">Actions</th></tr></thead>
      <tbody className="divide-y divide-slate-100">{data.items.map(job=>{
        const run=ws.state.runs.find(item=>item.id===job.runId),total=run?.totalSteps||0;
        return <tr key={job.id}>
          <td className="p-4 font-semibold">{job.recipeName}{job.error&&<p className="help max-w-sm">{job.error}</p>}</td>
          <td className="p-4"><Status status={job.status}/>{job.runStatus&&<p className="help">Run: {job.runStatus}</p>}</td>
          <td className="p-4">{total?`${Math.min(job.currentStep,total)} / ${total} steps`:'—'}{job.heartbeatAt&&<p className="help">Last heartbeat {new Date(job.heartbeatAt).toLocaleTimeString()}</p>}</td>
          <td className="p-4">{job.attemptCount}</td>
          <td className="p-4"><div className="flex flex-wrap gap-2">
            {job.status==='queued'&&<button className="btn" disabled={busy} onClick={()=>action(job.id,'skip')}>Skip</button>}
            {['queued','attention'].includes(job.status)&&!job.runId&&<><button className="btn" disabled={busy} onClick={()=>action(job.id,'cancel')}>Cancel</button>{job.status==='attention'&&<button className="btn" disabled={busy} onClick={()=>action(job.id,'retry')}>Retry safely</button>}</>}
            {job.runId&&job.runStatus==='running'&&<><button className="btn" disabled={busy} onClick={()=>runAction(job,'pause')}>Pause</button><button className="btn" disabled={busy} onClick={()=>runAction(job,'cancel')}>Cancel submission</button></>}
            {job.runId&&['paused','failed'].includes(job.runStatus||'')&&<><button className="btn btn-primary" disabled={busy} onClick={()=>runAction(job,'resume',ws.state.runs.find(item=>item.id===job.runId)?.activeStep?'retry':undefined)}>Resume after review</button>{ws.state.runs.find(item=>item.id===job.runId)?.activeStep&&<button className="btn" disabled={busy} onClick={()=>runAction(job,'resume','done')}>Mark step done</button>}{ws.state.runs.find(item=>item.id===job.runId)?.canSkip&&<button className="btn" disabled={busy} onClick={()=>runAction(job,'resume','skip')}>Skip current step</button>}<button className="btn" disabled={busy} onClick={()=>runAction(job,'cancel')}>Cancel submission</button></>}
            {job.runId&&<Link className="btn" href={'/runs/'+encodeURIComponent(job.runId)}>View run</Link>}
          </div></td>
        </tr>;
      })}{!data.items.length&&<tr><td colSpan={5} className="p-8 text-center text-slate-500">No matching queue jobs.</td></tr>}</tbody>
    </table><Pagination {...data} onPage={setPage}/></div>
    <p className="help mt-4">A job with a run history cannot be retried automatically. Review the website and its run before taking action.</p>
  </>;
}
