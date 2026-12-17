const METHODS = new Set(['existing', 'google', 'email-password']);

export function normalizeSignin(value) {
  if (value === undefined || value === null) return {alreadyLoggedIn:false,method:'existing',email:''};
  const fail = message => { throw Object.assign(new Error(message),{status:400}); };
  if (typeof value !== 'object' || Array.isArray(value)) fail('Choose your website sign-in preference.');
  if ('password' in value || 'secret' in value) fail('Send a password only through the temporary credentials endpoint.');
  if(value.mode!==undefined) {
    if(!['session','login','signup','auto'].includes(value.mode))fail('Choose a website account mode.');
    const alreadyLoggedIn=value.mode==='session';
    const method=alreadyLoggedIn?'existing':value.method;
    if(!alreadyLoggedIn&&!['google','email-password'].includes(method))fail('Choose Google or email and password.');
    const email=alreadyLoggedIn?'':typeof value.email==='string'?value.email.trim():'';
    if(!alreadyLoggedIn&&(email.length>320||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))fail('Enter a valid sign-in email.');
    const authPreference=value.authPreference;
    if(authPreference!==undefined&&!['already_logged_in','login_first','signup_first','auto_detect'].includes(authPreference))fail('Choose a campaign authentication preference.');
    return {mode:value.mode,alreadyLoggedIn,method,email,...(authPreference?{authPreference}:{}),firstTime:value.mode==='signup'||authPreference==='signup_first'};
  }
  if (typeof value.alreadyLoggedIn !== 'boolean' || !METHODS.has(value.method)) fail('Choose whether you are signed in and the sign-in method.');
  const email = typeof value.email === 'string' ? value.email.trim() : '';
  if (email.length > 320 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) fail('Enter a valid sign-in email.');
  if ((value.method === 'google' || (!value.alreadyLoggedIn && value.method === 'email-password')) && !email) fail('Enter the email for website sign-in.');
  if(value.firstTime!==undefined&&typeof value.firstTime!=='boolean')fail('Choose whether this is your first time signing in to the website.');
  return {alreadyLoggedIn:value.alreadyLoggedIn,method:value.method,email,...(value.firstTime!==undefined?{firstTime:!value.alreadyLoggedIn&&value.method==='google'&&value.firstTime}:{})};
}

/** Passwords exist only in this process until consumed once or expired. */
export function temporaryCredentials({ttlMs=600_000,clock=Date.now}={}) {
  const entries = new Map();
  function clear(id) { const item=entries.get(id);if(item)clearTimeout(item.timer);entries.delete(id); }
  function purge() { for(const [id,item] of entries) if(item.expiresAt<=clock()) clear(id); }
  return {
    put(id,password) {
      purge();
      if(typeof password!=='string'||!password||password.length>1024) throw Object.assign(new Error('Enter a password of 1–1024 characters.'),{status:400});
      clear(id);
      const item={password,expiresAt:clock()+ttlMs,timer:null};
      item.timer=setTimeout(()=>{if(entries.get(id)===item)entries.delete(id);},ttlMs);
      item.timer.unref?.();
      entries.set(id,item);
      return {stored:true,expiresInSeconds:Math.floor(ttlMs/1000)};
    },
    take(id) { purge();const item=entries.get(id);clear(id);return item?{password:item.password}:null; },
    clear,
    close() { for(const id of entries.keys())clear(id); },
  };
}
