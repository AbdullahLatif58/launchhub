'use client';

import {useEffect,useMemo,useRef,useState} from 'react';
import Link from 'next/link';
import {api,groupSites,safeUrl} from '../../lib/client-api.js';
import {products} from '../../lib/workspace-api';
import {useWorkspace} from '../shared/WorkspaceProvider';
import type {Product,PageResult} from '../../../types/workspace';
import type {AccountPlatform,PlatformAccountSummary,PlatformRequirementAnalysis,WorkflowBatch} from '../../../types/platform';
import {Heading,Notice,Panel} from '../shared/ui/Primitives';

type AccountResponse={items:PlatformAccountSummary[];platforms:AccountPlatform[]};
type CategoryChoice={category?:string;value:string;label:string};
type PlatformOverride={fieldKey:string;label:string;kind:'select'|'text'|'list';inputType?:'text'|'textarea'|'url'|'email'|'list';choices?:CategoryChoice[];required?:boolean;help?:string};
type ValidationReport=PlatformRequirementAnalysis&{productId:string;platformIds:string[];platforms:Array<{platformId:string;platformName:string;valid:boolean;errors:string[];missing:Array<{fieldKey:string;label:string;reason:string;platformNames?:string[]}>;overridesRequired?:PlatformOverride[];optionalOverrides?:PlatformOverride[];unresolvedMappings?:Array<{fieldKey:string;label:string;reason:string}>;authRequired:boolean;googleSupported:boolean}>;overrideKey?:string};
type Site={domain:string;name:string;attempts:Array<{id:string;origin:string;startUrl:string;stepCount:number;revision:number;freeSlots?:'yes'|'no'|null;freeSlotsMessage?:string|null}>};

export default function PlatformsPage({preselectedPlatformId=''}:{preselectedPlatformId?:string}){
  const {state,online,connected,refresh,command}=useWorkspace();
  const submissionBusy=useRef(false),submissionRequest=useRef<{key:string;id:string}|null>(null);
  const [search,setSearch]=useState(''),[page,setPage]=useState(0),[selectedIds,setSelectedIds]=useState<string[]>([]);
  const [productList,setProductList]=useState<PageResult<Product>>({items:[],total:0,page:1,limit:100});
  const [productId,setProductId]=useState(''),[accounts,setAccounts]=useState<PlatformAccountSummary[]>([]),[accountPlatforms,setAccountPlatforms]=useState<AccountPlatform[]>([]);
  const [googleAccountId,setGoogleAccountId]=useState(''),[newEmail,setNewEmail]=useState(''),[useNewEmail,setUseNewEmail]=useState(false);
  const [platformOverrides,setPlatformOverrides]=useState<Record<string,Record<string,unknown>>>({});
  const [validation,setValidation]=useState<ValidationReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
  const sites=useMemo(()=>groupSites(state.recipes).map(site=>({...site,attempts:[...site.attempts].sort((a,b)=>b.revision-a.revision)})) as Site[],[state.recipes]);
  const availableSites=sites.filter(site=>site.attempts.length>0);
  const filtered=availableSites.filter(site=>(site.name+' '+site.domain).toLowerCase().includes(search.trim().toLowerCase()));
  const size=20,last=Math.max(0,Math.ceil(filtered.length/size)-1),current=Math.min(page,last),shown=filtered.slice(current*size,(current+1)*size);
  const googleAccounts=accounts.filter(account=>account.platformId==='google');
  const selectedPlatforms=selectedIds.map(id=>sites.find(site=>site.attempts.at(-1)?.id===id)).filter((site):site is Site=>Boolean(site));
  const googleRequired=selectedPlatforms.some(site=>{
    const accountPlatform=accountPlatforms.find(item=>item.platformKey===site.domain);
    return accountPlatform?.authModes.includes('google');
  });
  const allSelected=availableSites.length>0&&availableSites.every(site=>selectedIds.includes(site.attempts.at(-1)?.id||''));

  useEffect(()=>{
    let stale=false;
    products({limit:100}).then(result=>{if(!stale){setProductList(result);if(!productId&&result.items[0])setProductId(result.items[0].id)}}).catch(e=>{if(!stale)setError(e.message)});
    api('/api/platform-accounts').then((result:AccountResponse)=>{if(stale)return;setAccounts(result.items||[]);setAccountPlatforms(result.platforms||[]);const saved=(result.items||[]).filter(item=>item.platformId==='google');if(saved.length===1)setGoogleAccountId(saved[0].id)}).catch(e=>{if(!stale)setError((e as Error).message)});
    return()=>{stale=true};
  },[]);
  useEffect(()=>{
    if(!preselectedPlatformId)return;
    const site=sites.find(item=>item.attempts.some(recipe=>recipe.id===preselectedPlatformId)||item.domain===preselectedPlatformId);
    const recipe=site?.attempts.at(-1);
    if(recipe){setSelectedIds([recipe.id]);setSearch('');setPage(0)}
  },[preselectedPlatformId,sites]);

  function toggle(site:Site,selected:boolean){
    const id=site.attempts.at(-1)?.id;if(!id)return;
    setSelectedIds(old=>selected?[...new Set([...old,id])]:old.filter(value=>value!==id));setValidation(null);setPlatformOverrides({});setSuccess('');
  }
  function selectAll(checked:boolean){setSelectedIds(checked?availableSites.map(site=>site.attempts.at(-1)!.id):[]);setValidation(null);setPlatformOverrides({});setSuccess('')}
  async function ensureGoogleAccount(){
    if(googleAccountId&&!useNewEmail)return googleAccountId;
    const normalized=newEmail.trim().toLowerCase();
    if(!normalized)return '';
    const existing=googleAccounts.find(account=>account.email?.toLowerCase()===normalized);
    if(existing){setGoogleAccountId(existing.id);setUseNewEmail(false);return existing.id}
    const saved=await api('/api/platform-accounts','POST',{platformId:'google',label:normalized,authMode:'google',email:normalized});
    setAccounts(old=>[saved,...old.filter(account=>account.id!==saved.id)]);setGoogleAccountId(saved.id);setUseNewEmail(false);setNewEmail('');return saved.id;
  }
  async function validateSelection(){
    if(busy)return;setError('');setSuccess('');setValidation(null);
    if(!productId){setError('Select a saved product first.');return}
    if(!selectedIds.length){setError('Select one or more platforms first.');return}
    setBusy(true);
    try{
      const selectedGoogle=googleRequired?await ensureGoogleAccount():googleAccountId;
      const result=await api('/api/workspace/workflows/validate','POST',{productId,platformIds:selectedIds,googleAccountId:selectedGoogle,platformOverrides});
      setValidation({...result,overrideKey:JSON.stringify(platformOverrides)});
    }catch(e){const err=e as Error&{details?:{validation?:ValidationReport}};setValidation(err.details?.validation?{...err.details.validation,overrideKey:JSON.stringify(platformOverrides)}:null);setError(err.message)}finally{setBusy(false)}
  }
  async function queueSubmissions(){
    if(busy||submissionBusy.current)return;submissionBusy.current=true;setBusy(true);setError('');setSuccess('');
    try{
      const selectedGoogle=googleRequired?await ensureGoogleAccount():googleAccountId;
      const input={productId,platformIds:selectedIds,googleAccountId:selectedGoogle,platformOverrides},key=JSON.stringify(input);
      if(!submissionRequest.current||submissionRequest.current.key!==key)submissionRequest.current={key,id:crypto.randomUUID()};
      const result:WorkflowBatch&{validation?:ValidationReport}=await api('/api/workspace/workflows','POST',{...input,requestId:submissionRequest.current.id});
      submissionRequest.current=null;
      let wake:{connected?:boolean}|null=null;
      try{wake=await command('QUEUE_WAKE') as {connected?:boolean};}catch{}
      const queued=result.entries.filter(entry=>['queued','dispatching','active'].includes(entry.status)).length;
      const failed=result.entries.filter(entry=>entry.status==='failed').length;
      const runnerConnected=wake?Boolean(wake.connected):connected;
      setSuccess(`${queued} platform submission${queued===1?'':'s'} ${runnerConnected?'sent to Chrome to start':'queued until Chrome reconnects'}.${failed?` ${failed} platform${failed===1?' was':'s were'} left out because of validation issues.`:''}`);
      setValidation(failed&&result.validation?{...result.validation,overrideKey:JSON.stringify(platformOverrides)}:null);await refresh();
    }catch(e){const err=e as Error&{details?:{validation?:ValidationReport}};setValidation(err.details?.validation||validation);setError(err.message)}finally{submissionBusy.current=false;setBusy(false)}
  }
  function statusFor(site:Site){
    const platform=accountPlatforms.find(item=>item.platformKey===site.domain),recipe=site.attempts.at(-1);
    if(!platform)return online?'Checking requirements':'Waiting for server';
    if(!platform.authModes.includes('google')&&platform.authModes.some(mode=>mode!=='session'))return `Requires ${platform.authModes.filter(mode=>mode!=='session').join(' or ')}`;
    if(platform.authModes.includes('google')&&!googleAccounts.length)return 'Google email needed';
    return platform.authModes.includes('google')?'Ready · Google sign-in':'Ready · no sign-in';
  }
  function setPlatformOverride(platformId:string,fieldKey:string,value:unknown){
    setPlatformOverrides(current=>({...current,[platformId]:{...current[platformId],[fieldKey]:value}}));setSuccess('');
  }
  const missing=validation?.missing||[];
  const currentOverrideKey=JSON.stringify(platformOverrides);
  const validPlatformCount=validation?.platforms.filter(item=>item.valid).length||0;
  const queueEnabled=Boolean(validation&&validation.overrideKey===currentOverrideKey&&validation.productId===productId&&validation.platformIds.join('|')===selectedIds.join('|')&&validPlatformCount>0);

  return <>
    <Heading title="Platforms" description="Select a saved product, choose a Google email and platforms, validate, then start submissions directly from here."/>
    {error&&<div className="mb-4"><Notice error>{error}</Notice></div>}
    {success&&<div className="mb-4"><div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{success} <Link className="font-semibold underline" href="/queue">Open Submission Queue</Link></div></div>}
    <Panel title="Prepare submissions" description="Product information comes from PostgreSQL. Each selected platform receives its own validated queue job.">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-sm font-medium">Saved product<select className="control mt-1" value={productId} onChange={event=>{setProductId(event.target.value);setValidation(null);setPlatformOverrides({});setSuccess('')}} required><option value="">Select a product</option>{productList.items.map(product=><option key={product.id} value={product.id}>{product.name}{product.website?` · ${product.website}`:''}</option>)}</select><Link className="help mt-1 inline-block text-indigo-700 underline" href="/products">Manage products</Link></label>
        <div className="space-y-1">
          <label className="block text-sm font-medium" htmlFor="google-account">Google account email</label>
          <select id="google-account" className="control" value={useNewEmail?'new':googleAccountId} onChange={event=>{setUseNewEmail(event.target.value==='new');setGoogleAccountId(event.target.value==='new'?'':event.target.value);setValidation(null)}}>
            <option value="">Select a saved email</option>{googleAccounts.map(account=><option key={account.id} value={account.id}>{account.email}</option>)}<option value="new">Enter a new Google email…</option>
          </select>
          {useNewEmail&&<input className="control" type="email" autoComplete="email" aria-label="New Google account email" placeholder="you@example.com" value={newEmail} onChange={event=>{setNewEmail(event.target.value);setValidation(null)}}/>}
          <Link className="help inline-block text-indigo-700 underline" href="/platform-accounts">Manage saved Google emails</Link>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={allSelected} onChange={event=>selectAll(event.target.checked)}/>Select all eligible platforms</label>
        <input className="control sm:max-w-sm" type="search" placeholder="Search platforms or website URL…" aria-label="Search platforms" value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}}/>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500"><tr><th className="w-12 px-4 py-3"><span className="sr-only">Select</span></th><th className="px-4 py-3">Platform</th><th className="px-4 py-3">Website</th><th className="px-4 py-3">Recording</th><th className="px-4 py-3">Free Slots</th><th className="px-4 py-3">Readiness</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{shown.map(site=>{
            const recipe=site.attempts.at(-1)!,href=safeUrl(recipe.origin||recipe.startUrl),selected=selectedIds.includes(recipe.id);
            return <tr key={site.domain} className="hover:bg-slate-50"><td className="px-4 py-4"><input type="checkbox" aria-label={`Select ${site.name}`} checked={selected} onChange={event=>toggle(site,event.target.checked)}/></td>
              <td className="px-4 py-4"><div className="font-semibold">{site.name}</div><div className="help">{site.domain}</div></td>
              <td className="px-4 py-4">{href?<a className="text-indigo-700 hover:underline" href={href} target="_blank" rel="noreferrer">{site.domain} ↗</a>:site.domain}</td>
              <td className="px-4 py-4 text-slate-600">{recipe.stepCount} steps · {site.attempts.length} recording{site.attempts.length===1?'':'s'}</td>
              <td className="px-4 py-4">{recipe.freeSlots==='yes'?<span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Yes</span>:recipe.freeSlots==='no'?<><span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-800">No</span>{recipe.freeSlotsMessage&&<p className="help mt-2 max-w-xs">{recipe.freeSlotsMessage}</p>}</>:<span className="text-slate-400">—</span>}</td>
              <td className="px-4 py-4 text-slate-600">{statusFor(site)}</td></tr>;
          })}{!shown.length&&<tr><td colSpan={6} className="p-8 text-center text-slate-500">{online?'No matching platforms with recordings.':'Connecting to LaunchHub…'} <button className="ml-2 text-indigo-600 underline" onClick={refresh}>Refresh</button></td></tr>}</tbody>
        </table>
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 p-3 text-xs text-slate-500"><span>{filtered.length?current*size+1:0}–{Math.min(filtered.length,(current+1)*size)} of {filtered.length} platforms</span><div className="flex gap-2"><button className="btn" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</button><button className="btn" disabled={current===last} onClick={()=>setPage(current+1)}>Next</button></div></div>
      </div>
      {validation&&<div className="mt-5 rounded-xl border border-slate-200 p-4" aria-live="polite"><h3 className="font-semibold">{validation.valid?'Validation passed':validPlatformCount?'Some platforms are ready':'Validation needs attention'}</h3>
        {validation.platforms?.flatMap(platform=>(platform.overridesRequired||[]).map(choice=><label key={`${platform.platformId}:${choice.fieldKey}`} className="mt-3 block rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm"><span className="font-semibold">{platform.platformName} · {choice.kind==='select'?'Choose':'Enter'} {choice.label}</span>{choice.kind==='select'?<select className="control mt-2" aria-label={`${platform.platformName} ${choice.label}`} value={String(platformOverrides[platform.platformId]?.[choice.fieldKey]||'')} onChange={event=>setPlatformOverride(platform.platformId,choice.fieldKey,event.target.value)}><option value="">Select a supported option</option>{(choice.choices||[]).map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select>:<input className="control mt-2" type={choice.inputType==='url'?'url':choice.inputType==='email'?'email':'text'} aria-label={`${platform.platformName} ${choice.label}`} value={Array.isArray(platformOverrides[platform.platformId]?.[choice.fieldKey])?((platformOverrides[platform.platformId]?.[choice.fieldKey] as string[]).join(', ')):String(platformOverrides[platform.platformId]?.[choice.fieldKey]||'')} placeholder={choice.kind==='list'?'Enter exact accepted values separated by commas':choice.inputType==='url'?'https://…':''} onChange={event=>setPlatformOverride(platform.platformId,choice.fieldKey,choice.kind==='list'?event.target.value.split(/[\n,]/).map(value=>value.trim()).filter(Boolean):event.target.value)}/>}<span className="help mt-1">{choice.help||'This value is saved only with the platform submission.'}</span></label>))}
        {validation.platforms?.flatMap(platform=>(platform.optionalOverrides||[]).map(choice=><label key={`${platform.platformId}:${choice.fieldKey}:optional`} className="mt-3 block rounded-lg border border-slate-200 p-3 text-sm"><span className="font-semibold">{platform.platformName} · Optional {choice.label}</span><input className="control mt-2" type="text" aria-label={`${platform.platformName} optional ${choice.label}`} value={String(platformOverrides[platform.platformId]?.[choice.fieldKey]||'')} onChange={event=>setPlatformOverride(platform.platformId,choice.fieldKey,event.target.value)}/><span className="help mt-1">{choice.help||'This value is used only when the platform asks for it.'}</span></label>))}
        {missing.length>0&&<ul className="mt-3 space-y-2">{missing.map(item=><li key={item.fieldKey} className="rounded-lg bg-amber-50 p-3 text-sm"><strong>{item.label}</strong><p>{item.reason}</p>{'platformNames' in item&&<p className="mt-1 text-xs text-slate-600">Used by: {(item as typeof item&{platformNames:string[]}).platformNames.join(', ')}</p>}</li>)}</ul>}
        {validation.platforms?.filter(item=>item.errors.length>0).map(item=><p key={item.platformId} className="mt-2 text-sm text-red-700"><strong>{item.platformName}:</strong> {item.errors.join(' ')}</p>)}
        {!validation.valid&&<p className="help mt-3">Complete any platform-specific choices, then validate again. Valid platforms can still be queued while other platforms need attention. <Link className="text-indigo-700 underline" href="/products">Edit saved product</Link></p>}
      </div>}
      <div className="mt-5 flex flex-wrap gap-3"><button type="button" className="btn" disabled={busy||!productId||!selectedIds.length} onClick={()=>void validateSelection()}>{busy?'Validating…':'Validate selection'}</button><button type="button" className="btn btn-primary" disabled={busy||!queueEnabled} onClick={()=>void queueSubmissions()}>{busy?'Starting…':'Run Selected Platforms'}</button></div>
      {googleRequired&&!googleAccounts.length&&!useNewEmail&&<p className="help mt-3">Select “Enter a new Google email…” or add one under Platform Accounts. Platforms without authentication skip sign-in automatically.</p>}
    </Panel>
  </>;
}
