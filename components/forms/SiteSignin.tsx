'use client';
import {Panel} from '../ui/Primitives';
import {host} from '../../lib/client-api.js';
import type {Recipe,Signin} from '../../types/workspace';

export function initialSignin(platform:Recipe):Signin {
  const saved=platform.signinPreferences;
  const mode=saved?.mode||(saved?.alreadyLoggedIn===false?(saved.firstTime?'signup':'login'):'session');
  const methods=platform.signinMethods||['google','email-password'];
  const method=mode==='session'?'existing':saved?.method&&saved.method!=='existing'&&methods.includes(saved.method)?saved.method:methods[0];
  return {mode,alreadyLoggedIn:mode==='session',method,email:saved?.email||'',firstTime:mode==='signup'};
}

export default function SiteSignin({platform,plan,onChange,password,onPassword,disabled}:{
  platform:Recipe;plan:Signin;onChange:(plan:Signin)=>void;password:string;onPassword:(password:string)=>void;disabled:boolean;
}) {
  if(platform.signinRequired===false)return null;
  const methods=platform.signinMethods||['google','email-password'];
  const mode=plan.mode||'session';
  const active=mode!=='session';
  const needsPassword=active&&plan.method==='email-password';
  return <Panel title="Website sign-in" description={host(platform.origin)}>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2">
        <label className="field-label" htmlFor="signin-mode">Account mode</label>
        <select id="signin-mode" className="control" disabled={disabled} value={mode} onChange={e=>{
          const next=e.target.value as NonNullable<Signin['mode']>;
          onChange({...plan,mode:next,alreadyLoggedIn:next==='session',method:next==='session'?'existing':plan.method==='existing'?methods[0]:plan.method,firstTime:next==='signup'});
          onPassword('');
        }}>
          <option value="session">Already logged in</option>
          <option value="login">Login required</option>
          <option value="signup">Signup required</option>
        </select>
      </div>
      {active&&<>
        <div className="space-y-2">
          <label className="field-label" htmlFor="signin-method">Sign-in method</label>
          <select id="signin-method" className="control" disabled={disabled} value={plan.method} onChange={e=>{
            onChange({...plan,method:e.target.value as Signin['method']});
            onPassword('');
          }}>
            {methods.map(method=><option value={method} key={method}>{method==='google'?'Google':'Email and password'}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor="signin-email" className="field-label">Account email *</label>
          <input id="signin-email" className="control" type="email" autoComplete="username" required disabled={disabled} value={plan.email} onChange={e=>onChange({...plan,email:e.target.value})}/>
        </div>
        {needsPassword&&<div className="space-y-2">
          <label htmlFor="signin-password" className="field-label">Website password *</label>
          <input id="signin-password" className="control" type="password" autoComplete={mode==='signup'?'new-password':'current-password'} required disabled={disabled} value={password} onChange={e=>onPassword(e.target.value)}/>
          <p className="help">Used for this submission only.</p>
        </div>}
      </>}
    </div>
  </Panel>;
}
