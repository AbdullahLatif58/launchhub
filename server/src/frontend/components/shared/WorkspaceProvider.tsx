'use client';
import {createContext,useContext,useEffect,useCallback,useRef,useState} from 'react';
import {useRouter,usePathname} from 'next/navigation';
import {api,bridge} from '../../lib/client-api.js';
import {encryptExtensionToken} from '../../lib/extension-token';
import {ConfirmDialog,type ConfirmOptions} from './ui/ConfirmDialog';
import type {ReactNode} from 'react';
import type {WorkspaceState} from '../../../types/workspace';
type Context={state:WorkspaceState;online:boolean;connected:boolean;refresh:()=>Promise<void>;connect:(force?:boolean)=>void;bridge:(type:string,data?:Record<string,unknown>)=>void;command:(type:string,data?:Record<string,unknown>)=>Promise<unknown>;toast:(text:string)=>void;confirm:(options:ConfirmOptions)=>Promise<boolean>};
const Workspace=createContext<Context|null>(null);
function canonicalLocalOrigin(value:string){try{const url=new URL(value);if(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))return `http://127.0.0.1:${url.port||'80'}`;return url.origin}catch{return value}}
export function useWorkspace(){const value=useContext(Workspace);if(!value)throw new Error('Workspace provider is required.');return value}
export default function WorkspaceProvider({children}:{children:ReactNode}){
  const router=useRouter(),pathname=usePathname();const [state,setState]=useState<WorkspaceState>({recipes:[],runs:[],runner:{}}),[online,setOnline]=useState(false),[toast,setToast]=useState(''),[dialog,setDialog]=useState<ConfirmOptions|null>(null);
  const extensionCredentials=useRef<{token:string;refreshToken?:string;runnerId:string;userId?:string;expiresAt?:string}|null>(null),tokenIssuedAt=useRef(0),lastPing=useRef(0),connectionRequestedAt=useRef(0),dashboardScope=useRef<{userId:string|null;runnerId:string|null}>({userId:null,runnerId:null}),refreshTask=useRef<Promise<void>|null>(null),refreshPending=useRef(false),connectionRequested=useRef(false);
  const pendingCommands=useRef(new Map<string,{resolve:(value:unknown)=>void;reject:(error:Error)=>void}>());
  const pendingConfirm=useRef<((answer:boolean)=>void)|null>(null);
  const confirm=useCallback((options:ConfirmOptions)=>new Promise<boolean>(resolve=>{pendingConfirm.current?.(false);pendingConfirm.current=resolve;setDialog(options)}),[]);
  const answerConfirm=useCallback((answer:boolean)=>{const resolve=pendingConfirm.current;pendingConfirm.current=null;setDialog(null);resolve?.(answer)},[]);
  const connect=useCallback((force=false)=>{const time=Date.now();if(!extensionCredentials.current||connectionRequested.current&&!force&&time-connectionRequestedAt.current<10000||!force&&time-lastPing.current<7000)return;connectionRequested.current=true;connectionRequestedAt.current=time;lastPing.current=time;bridge('CONNECT_REQUEST',{baseUrl:canonicalLocalOrigin(location.origin)})},[]);
  const refresh=useCallback(()=>{
    if(pathname==='/login'||pathname==='/signup')return Promise.resolve();
    if(refreshTask.current){refreshPending.current=true;return refreshTask.current;}
    const task=(async()=>{
      do{
        refreshPending.current=false;
        try{
          const next=await api('/api/state'),userId=(next as typeof next&{user?:{id?:string}}).user?.id;
          if(next.bridgeToken)extensionCredentials.current={token:next.bridgeToken,refreshToken:'',runnerId:'local-runner',...(userId?{userId}:{})};
          dashboardScope.current={userId:userId||null,runnerId:(next.runner as {runnerId?:string}|undefined)?.runnerId||null};
          setState(next);setOnline(true);
          if(!next.runner?.connected){
            if(!next.bridgeToken&&(!extensionCredentials.current||extensionCredentials.current.userId!==userId||Date.now()-tokenIssuedAt.current>6*86400000)){
              const issued=await api('/api/auth/extension','POST',{});
              extensionCredentials.current={...issued,...(userId?{userId}:{})};tokenIssuedAt.current=Date.now();
            }
            connect();
          }
          bridge('STATUS');
        }catch(error){setOnline(false);if((error as {status?:number}).status===401&&pathname!=='/login'&&pathname!=='/signup')router.replace('/login');}
      }while(refreshPending.current);
    })();
    refreshTask.current=task;
    return task.finally(()=>{if(refreshTask.current===task)refreshTask.current=null;});
  },[connect,pathname,router]);
  useEffect(()=>{async function onMessage(e:MessageEvent){if(e.source!==window||e.origin!==location.origin||e.data?.source!=='launchhub-extension')return;if(e.data.type==='COMMAND_RESULT'){
      const pending=pendingCommands.current.get(String(e.data.requestId||''));
      if(pending){pendingCommands.current.delete(String(e.data.requestId));if(e.data.ok)pending.resolve(e.data.result);else pending.reject(new Error(String(e.data.error||'Chrome could not confirm the command.')));}
      if(e.data.ok)void refresh();
    }else if(e.data.type==='CONNECT_KEY'){
      try{if(!extensionCredentials.current)throw new Error('Sign in to LaunchHub before connecting Chrome.');const encryptedToken=await encryptExtensionToken(e.data.publicKey,JSON.stringify(extensionCredentials.current));bridge('CONNECT',{baseUrl:canonicalLocalOrigin(location.origin),encryptedToken});}
      catch(error){connectionRequested.current=false;setToast((error as Error).message||'Chrome needs attention.');}
    }else if(e.data.type==='CONNECTED'){
      connectionRequested.current=false;
      console.info('[LaunchHub dispatch]',JSON.stringify({event:'extension_connected',backendOrigin:e.data.baseUrl||null,userId:e.data.userId||null,workspaceId:e.data.userId||null,runnerId:e.data.runnerId||null}));
      void refresh();
    }else if(e.data.type==='ERROR'){
      connectionRequested.current=false;
      console.warn('[LaunchHub dispatch]',JSON.stringify({event:'extension_bridge_error',backendOrigin:canonicalLocalOrigin(location.origin),userId:dashboardScope.current.userId,workspaceId:dashboardScope.current.userId,runnerId:dashboardScope.current.runnerId,requestType:e.data.requestType||null,reason:String(e.data.error||'Chrome needs attention.')}));
      setToast(String(e.data.error||'Chrome needs attention.'));
    }else if(e.data.type==='STATUS'){
      const expected=dashboardScope.current,originMismatch=canonicalLocalOrigin(String(e.data.baseUrl||''))!==canonicalLocalOrigin(location.origin),userMismatch=Boolean(expected.userId&&e.data.userId&&expected.userId!==e.data.userId),runnerMismatch=Boolean(expected.runnerId&&e.data.runnerId&&expected.runnerId!==e.data.runnerId);
      if(originMismatch||userMismatch||runnerMismatch){
        console.warn('[LaunchHub dispatch]',JSON.stringify({event:'extension_scope_mismatch',dashboardOrigin:canonicalLocalOrigin(location.origin),extensionOrigin:e.data.baseUrl||null,dashboardUserId:expected.userId,extensionUserId:e.data.userId||null,dashboardWorkspaceId:expected.userId,extensionWorkspaceId:e.data.userId||null,dashboardRunnerId:expected.runnerId,extensionRunnerId:e.data.runnerId||null}));
        if(connectionRequested.current&&Date.now()-connectionRequestedAt.current>=10000)connectionRequested.current=false;
        if(!connectionRequested.current&&expected.userId){
          connectionRequested.current=true;connectionRequestedAt.current=Date.now();lastPing.current=Date.now();
          try{const issued=await api('/api/auth/extension','POST',{});extensionCredentials.current={...issued,userId:expected.userId};tokenIssuedAt.current=Date.now();connect(true);}
          catch(error){connectionRequested.current=false;setToast((error as Error).message||'Chrome needs attention.');}
        }
      }
    }else if(e.data.type==='CONTROLLED')void refresh()}
    function focus(){void refresh()}
    function hash(){const route=location.hash.replace(/^#\/?/,'');if(/^(platforms|runs|setup)(?:\/[\w%-]+)?$/.test(route))router.replace('/'+route)}
    window.addEventListener('message',onMessage);window.addEventListener('focus',focus);window.addEventListener('hashchange',hash);hash();refresh();const interval=setInterval(refresh,2200);
    return()=>{clearInterval(interval);window.removeEventListener('message',onMessage);window.removeEventListener('focus',focus);window.removeEventListener('hashchange',hash)};
  },[refresh,connect,router]);
  const runnerConnected=Boolean((state.runner as {connected?:boolean})?.connected);
  const connected=online&&runnerConnected;
  const command=useCallback((type:string,data:Record<string,unknown>={})=>new Promise<unknown>((resolve,reject)=>{
    const requestId=crypto.randomUUID(),timer=setTimeout(()=>{pendingCommands.current.delete(requestId);reject(new Error('Chrome did not confirm the command. Check that the extension is connected, then retry.'));},12000);
    pendingCommands.current.set(requestId,{resolve:value=>{clearTimeout(timer);resolve(value)},reject:error=>{clearTimeout(timer);reject(error)}});
    bridge(type,{...data,requestId});
  }),[]);
  return <Workspace.Provider value={{state,online,connected,refresh,connect,bridge,command,toast:setToast,confirm}}>{children}<ConfirmDialog options={dialog} onAnswer={answerConfirm}/>{toast&&<div role="alert" className="fixed bottom-5 right-5 z-50 flex max-w-sm gap-4 rounded-xl bg-slate-900 p-4 text-sm text-white shadow-xl"><span>{toast}</span><button aria-label="Dismiss message" onClick={()=>setToast('')}>×</button></div>}</Workspace.Provider>
}
