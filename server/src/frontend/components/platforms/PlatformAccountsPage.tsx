'use client';

import {useEffect,useState} from 'react';
import {api} from '../../lib/client-api.js';
import type {PlatformAccountSummary} from '../../../types/platform';
import {Heading,Notice,Panel} from '../shared/ui/Primitives';
import {useWorkspace} from '../shared/WorkspaceProvider';

export default function PlatformAccountsPage(){
  const {confirm}=useWorkspace();
  const [accounts,setAccounts]=useState<PlatformAccountSummary[]>([]),[accountId,setAccountId]=useState(''),[email,setEmail]=useState('');
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  async function refresh(){
    try{const result=await api('/api/platform-accounts');setAccounts((result.items||[]).filter((item:PlatformAccountSummary)=>item.platformId==='google'));setLoaded(true)}
    catch(e){setError((e as Error).message);setLoaded(true)}
  }
  useEffect(()=>{void refresh()},[]);
  function edit(account:PlatformAccountSummary){setAccountId(account.id);setEmail(account.email||'');setError('');setNotice('')}
  function reset(){setAccountId('');setEmail('');setError('');setNotice('')}
  async function submit(event:React.FormEvent){
    event.preventDefault();if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      const body={platformId:'google',label:email.trim(),authMode:'google',email:email.trim()};
      const saved=await api(accountId?`/api/platform-accounts/${encodeURIComponent(accountId)}`:'/api/platform-accounts',accountId?'PUT':'POST',body);
      setAccounts(old=>[saved,...old.filter(item=>item.id!==saved.id)]);reset();setNotice('Google account email saved. LaunchHub will reuse it on compatible platforms.');
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function remove(account:PlatformAccountSummary){
    if(busy)return;const accepted=await confirm({title:'Remove Google email?',description:`Remove ${account.email} from your saved Google account preferences? Existing submission history will remain available.`,confirmLabel:'Remove email',danger:true});if(!accepted)return;setBusy(true);setError('');
    try{await api(`/api/platform-accounts/${encodeURIComponent(account.id)}`,'DELETE');setAccounts(old=>old.filter(item=>item.id!==account.id));if(accountId===account.id)reset()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function setDefault(account:PlatformAccountSummary){
    if(busy||account.isDefault)return;setBusy(true);setError('');
    try{const saved=await api(`/api/platform-accounts/${encodeURIComponent(account.id)}/default`,'PATCH',{});setAccounts(old=>old.map(item=>({...item,isDefault:item.id===saved.id})));setNotice(`${account.email} is now your default Google account.`)}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <Heading title="Google account emails" description="Save Google email preferences once and reuse them across platforms that support Google sign-in. These are separate from product contact emails."/>
    {error&&<div className="mb-4"><Notice error>{error}</Notice></div>}
    {!loaded&&<div className="surface p-5 text-sm text-slate-500">Loading saved Google emails…</div>}
    {loaded&&<div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
      <Panel title="Saved Google emails" description="The browser runner matches the selected email when Google shows an account chooser.">
        <div className="space-y-3">{accounts.map(account=><article key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
          <div><strong>{account.email}</strong><p className="help">{account.isDefault?'Default · ':''}{account.status}{account.lastVerifiedAt?` · checked ${new Date(account.lastVerifiedAt).toLocaleString()}`:''}</p></div>
          <div className="flex gap-2"><button className="btn" type="button" disabled={busy||account.isDefault} onClick={()=>setDefault(account)}>{account.isDefault?'Default':'Set default'}</button><button className="btn" type="button" onClick={()=>edit(account)}>Edit</button><button className="btn" type="button" disabled={busy} onClick={()=>remove(account)}>Remove</button></div>
        </article>)}{!accounts.length&&<p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-600">No Google email saved yet. Add one to use Google-compatible platforms.</p>}</div>
      </Panel>
      <Panel title={accountId?'Edit Google email':'Add a Google email'} description="LaunchHub stores this email preference in PostgreSQL. Google passwords and browser sessions stay in Chrome.">
        <form className="space-y-4" onSubmit={submit}>
          <label className="block text-sm font-medium" htmlFor="google-email">Google account email<input id="google-email" className="control mt-1" type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
          {notice&&<p role="status" className="text-sm text-emerald-700">{notice}</p>}
          <div className="flex gap-2"><button className="btn btn-primary" disabled={busy}>{busy?'Saving…':accountId?'Save changes':'Save Google email'}</button>{accountId&&<button className="btn" type="button" onClick={reset}>Cancel</button>}</div>
        </form>
      </Panel>
    </div>}
  </>;
}
