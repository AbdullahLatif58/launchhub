'use client';
import {useEffect,useState} from 'react';
import {api} from '../../lib/client-api.js';
import {useWorkspace} from '../shared/WorkspaceProvider';
import {Heading,Notice,Panel} from '../shared/ui/Primitives';

export default function ProfilePage(){
  const {state,refresh}=useWorkspace(),[username,setUsername]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState('');
  useEffect(()=>{setUsername(state.user?.username||'')},[state.user?.username]);
  async function submit(event:React.FormEvent){event.preventDefault();if(busy)return;setBusy(true);setError('');setSaved('');try{await api('/api/auth/profile','PUT',{username});await refresh();setSaved('Profile updated.');}catch(err){setError((err as Error).message)}finally{setBusy(false)}}
  return <><Heading title="Profile settings" description="Manage the LaunchHub name shown in your dashboard and Chrome extension."/>{error&&<div className="mb-4"><Notice error>{error}</Notice></div>}<div className="max-w-xl"><Panel title="Your account"><form onSubmit={submit} className="space-y-4"><label className="block space-y-2"><span className="field-label">Full name or username</span><input className="control" autoComplete="name" required minLength={2} maxLength={80} value={username} onChange={event=>setUsername(event.target.value)}/></label><label className="block space-y-2"><span className="field-label">Email</span><input className="control bg-slate-50" type="email" value={state.user?.email||''} readOnly/></label>{saved&&<p role="status" className="text-sm text-emerald-700">{saved}</p>}<button className="btn btn-primary" disabled={busy}>{busy?'Saving…':'Save profile'}</button></form></Panel></div></>
}
