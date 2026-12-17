'use client';
import Link from 'next/link';
import {useWorkspace} from '@/frontend/components/shared/WorkspaceProvider';
import {Heading,Panel} from '@/frontend/components/shared/ui/Primitives';

export default function Setup(){
  const ws=useWorkspace();
  const steps=[
    ['Sign in to LaunchHub','Your LaunchHub login protects your workspace and connects the extension to your user account.'],
    ['Open LaunchHub in Chrome','Keep the local server running and use the same LaunchHub login.'],
    ['Load the extension','Open chrome://extensions, enable Developer mode, disable older LaunchHub extensions, and load this project’s extension/dist folder.'],
    ['Refresh this page','The extension receives a short-lived token for your LaunchHub user.'],
    ['Configure platform accounts','Set a separate account or existing browser session for each website you plan to use.'],
    ['Choose a platform','Select the account and login, signup, or existing-session flow before submitting.'],
  ];
  return <><Heading title="Connect your browser" description="Sign in to LaunchHub, connect Chrome, then configure each website account separately."/><div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
    <Panel title="Browser setup"><div className="space-y-5">{steps.map(([title,description],i)=><div className="flex gap-3" key={title}><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-sm font-bold text-indigo-700">{i+1}</span><div><h3 className="font-semibold">{title}</h3><p className="help mt-1">{description}</p></div></div>)}</div><div className="mt-5 flex gap-2"><button className="btn" onClick={()=>{ws.connect(true);ws.refresh()}}>Check connection</button><Link href="/platform-accounts" className="btn">Platform accounts</Link><Link href="/platforms" className="btn btn-primary">Open platforms</Link></div></Panel>
    <Panel title="Keep the accounts separate"><p className="help">LaunchHub login controls access to this workspace. Platform accounts belong to you and are selected separately for each workflow. Passwords stay encrypted and are sent to the extension only as a one-time encrypted handoff.</p></Panel>
  </div></>;
}
