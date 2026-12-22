'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useState} from 'react';
import {useWorkspace} from './WorkspaceProvider';
import {groupSites,api} from '../../lib/client-api.js';

export default function Shell({children}:{children:import('react').ReactNode}){
  const {state,online,connected,connect}=useWorkspace(),path=usePathname(),router=useRouter();
  const [logoutBusy,setLogoutBusy]=useState(false);
  if(path==='/login'||path==='/signup')return <main className="min-h-screen bg-slate-50 p-5 md:p-10">{children}</main>;
  const active=['products','use-cases','platform-accounts','campaigns','queue','runs','setup','profile'].find(k=>path.startsWith('/'+k))||'platforms';
  const nav:[string,string,number|null][]=[['platforms','Platforms',groupSites(state.recipes).length],['platform-accounts','Google accounts',null],['products','Products',null],['use-cases','Use cases',null],['campaigns','Campaigns',null],['queue','Submission queue',null],['runs','Recent submissions',state.runs.length],['setup','Browser setup',null]];
  const user=state.user,displayName=user?.username||user?.email||'Your account',initials=displayName.trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join('')||'U';
  async function logout(){if(logoutBusy)return;setLogoutBusy(true);try{await api('/api/auth/logout','POST',{});router.replace('/login');}catch{setLogoutBusy(false)}}
  return <div className="min-h-screen lg:grid lg:grid-cols-[230px_minmax(0,1fr)]">
    <aside className="border-b border-slate-200 bg-white p-5 lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r">
      <Link href="/platforms" className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-indigo-600 text-xl font-bold text-white">L</span><span className="font-bold tracking-tight">LaunchHub<span className="block text-xs font-normal text-slate-500">Product submissions</span></span></Link>
      <p className="mb-2 mt-8 text-[10px] font-bold tracking-widest text-slate-400">YOUR WORKSPACE</p>
      <nav className="flex flex-wrap gap-1 lg:flex-col">{nav.map(([id,label,count])=><Link key={id} href={'/'+id} aria-current={active===id?'page':undefined} className={'flex items-center justify-between gap-3 rounded-lg px-3 py-3 text-sm font-medium '+(active===id?'bg-indigo-50 text-indigo-700':'text-slate-600 hover:bg-slate-50')}><span>{label}</span>{count!==null&&<span className="rounded bg-slate-100 px-2 py-0.5 text-xs">{count}</span>}</Link>)}</nav>
      <div className="mt-auto hidden border-t border-slate-200 pt-4 lg:block">
        <Link href="/profile" className="flex items-center gap-3 rounded-lg p-2 hover:bg-slate-50"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-indigo-100 text-sm font-bold text-indigo-700">{initials}</span><span className="min-w-0"><strong className="block truncate text-xs">{displayName}</strong><span className="block truncate text-xs text-slate-500">{user?.email||'Profile settings'}</span></span></Link>
        <div className="mt-2 flex items-center justify-between"><Link href="/profile" className="text-xs font-medium text-indigo-700">Profile settings</Link><button type="button" className="text-xs text-slate-600 hover:text-slate-900" disabled={logoutBusy} onClick={logout}>{logoutBusy?'Signing out…':'Log out'}</button></div>
        <p className="help mt-3">LaunchHub {state.version||'2.1.0'}</p>
      </div>
    </aside>
    <div className="min-w-0"><header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-5 py-4 backdrop-blur md:px-8"><div className="text-xs text-slate-500">Workspace <span className="px-2">/</span><strong className="text-slate-700">{active==='profile'?'Profile settings':nav.find(n=>n[0]===active)?.[1]||'Workspace'}</strong></div><div className="flex items-center gap-4"><Link href="/profile" className="flex items-center gap-2 text-xs font-medium text-slate-600"><span className="grid size-7 place-items-center rounded-full bg-indigo-100 font-bold text-indigo-700">{initials}</span><span className="hidden sm:inline">{displayName}</span></Link><Link href="/setup" onClick={()=>{if(!connected)connect(true)}} className={'flex items-center gap-2 text-xs font-semibold '+(connected?'text-emerald-700':'text-slate-500')}><span className={'size-2 rounded-full '+(connected?'bg-emerald-500':'bg-amber-500')}/>{connected?'Chrome connected':online?'Connect Chrome':'Server unavailable'}</Link></div></header><main className="mx-auto max-w-[1280px] p-5 md:p-8">{children}</main><footer className="px-8 pb-8 text-xs text-slate-400">LaunchHub · Local product submissions</footer></div>
  </div>
}
