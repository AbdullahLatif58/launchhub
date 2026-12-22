export const CONNECTION_KEY='launchhubConnection';
export const CHECKPOINT_KEY='launchhubCheckpoint';
export const USER_KEY='launchhubUser';
export function validConnection(value,isLocalServer){return Boolean(value&&isLocalServer(value.baseUrl)&&typeof value.token==='string'&&value.token.length>=16);}
export function connectionFor(baseUrl,token,refreshToken='',runnerId='',expiresAt=null,userId=null){
  let canonical=baseUrl;
  try{
    const parsed=new URL(baseUrl);
    if(parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname)&&!parsed.username&&!parsed.password&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash)
      canonical=`http://127.0.0.1${parsed.port?`:${parsed.port}`:''}`;
  }catch{}
  return {baseUrl:canonical,token,...(refreshToken?{refreshToken}:{}),...(runnerId?{runnerId}:{}),...(expiresAt?{expiresAt}:{}),...(typeof userId==='string'&&userId?{userId}:{})};
}
export async function loadConnection(localStorage){
  const saved=(await localStorage.get(CONNECTION_KEY))[CONNECTION_KEY]||{};
  const connection=connectionFor(saved.baseUrl||'',typeof saved.token==='string'?saved.token:'',typeof saved.refreshToken==='string'?saved.refreshToken:'',typeof saved.runnerId==='string'?saved.runnerId:'',saved.expiresAt||null,typeof saved.userId==='string'?saved.userId:null);
  if(saved.baseUrl&&connection.baseUrl!==saved.baseUrl)await saveConnection(localStorage,connection);
  return connection;
}
export async function saveConnection(localStorage,config){
  const connection=connectionFor(config.baseUrl,config.token,config.refreshToken||'',config.runnerId||'',config.expiresAt||null,config.userId||null);
  await localStorage.set({[CONNECTION_KEY]:connection});
  return connection;
}
export async function clearConnection(localStorage){await localStorage.remove(CONNECTION_KEY);}
