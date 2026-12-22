import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
export const SESSION_COOKIE='launchhub_session';
export const hashToken=token=>createHash('sha256').update(token).digest('hex');

const cookieValue=(request,name)=>{
  const raw=request.headers.cookie||'';
  for(const part of raw.split(';')){
    const [key,...rest]=part.trim().split('=');
    if(key===name)return decodeURIComponent(rest.join('='));
  }
  return '';
};

const secure=request=>request.headers['x-forwarded-proto']==='https'||request.socket?.encrypted===true;
const formatUser=user=>({id:user.id,email:user.email,username:user.username||user.email?.split('@')[0]||'User'});

export function setCookie(response,request,name,value,{maxAge=60*60*24*30,sameSite='Lax'}={}){
  response.setHeader('Set-Cookie',`${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}${secure(request)?'; Secure':''}`);
}

export function clearCookie(response,request,name){
  setCookie(response,request,name,'',{maxAge:0});
}

export async function createAppSession(prisma,userId){
  const token=randomBytes(32).toString('base64url'),expiresAt=new Date(Date.now()+30*86400000);
  await prisma.appSession.create({data:{userId,tokenHash:hashToken(token),expiresAt}});
  return {token,expiresAt};
}

export async function currentUser(prisma,request){
  const token=cookieValue(request,SESSION_COOKIE);
  if(!token)return null;
  const session=await prisma.appSession.findUnique({where:{tokenHash:hashToken(token)},include:{user:true}});
  if(!session)return null;
  if(session.expiresAt<=new Date()){
    await prisma.appSession.delete({where:{id:session.id}}).catch(()=>{});
    return null;
  }
  return formatUser(session.user);
}

export async function revokeAppSession(prisma,request){
  const token=cookieValue(request,SESSION_COOKIE);
  if(!token)return false;
  await prisma.appSession.deleteMany({where:{tokenHash:hashToken(token)}});
  return true;
}

export async function createExtensionToken(prisma,userId){
  await prisma.extensionSession.deleteMany({where:{userId,expiresAt:{lte:new Date()}}});
  const token=randomBytes(32).toString('base64url'),refreshToken=randomBytes(48).toString('base64url'),runnerId=randomUUID();
  const expiresAt=new Date(Date.now()+30*60*1000),refreshExpiresAt=new Date(Date.now()+180*86400000);
  await prisma.extensionSession.create({data:{userId,tokenHash:hashToken(token),refreshTokenHash:hashToken(refreshToken),runnerId,expiresAt,refreshExpiresAt}});
  return {token,refreshToken,runnerId,expiresAt:expiresAt.toISOString()};
}

// Dashboard reconnects rotate only the access credential. Keep the existing
// runner identity and refresh hash so a reconnect cannot strand jobs assigned
// to this browser or force a fresh extension login after a dropped handoff.
export async function createExtensionHandoff(prisma,userId){
  const time=new Date(),session=await prisma.extensionSession.findFirst({where:{userId,refreshExpiresAt:{gt:time},runnerId:{not:null}},orderBy:[{lastSeen:'desc'},{createdAt:'desc'}],select:{id:true,runnerId:true}});
  if(!session?.runnerId)return createExtensionToken(prisma,userId);
  const token=randomBytes(32).toString('base64url'),expiresAt=new Date(Date.now()+30*60*1000);
  const rotated=await prisma.extensionSession.updateMany({where:{id:session.id,refreshExpiresAt:{gt:time}},data:{tokenHash:hashToken(token),expiresAt}});
  if(rotated.count!==1)return createExtensionToken(prisma,userId);
  return {token,runnerId:session.runnerId,expiresAt:expiresAt.toISOString()};
}

export async function refreshExtensionToken(prisma,refreshToken){
  if(typeof refreshToken!=='string'||refreshToken.length<32)return null;
  const session=await prisma.extensionSession.findUnique({where:{refreshTokenHash:hashToken(refreshToken)},include:{user:true}});
  if(!session)return null;
  if(!session.refreshExpiresAt||session.refreshExpiresAt<=new Date()){
    await prisma.extensionSession.delete({where:{id:session.id}}).catch(()=>{});
    return null;
  }
  const token=randomBytes(32).toString('base64url'),nextRefreshToken=randomBytes(48).toString('base64url');
  const expiresAt=new Date(Date.now()+30*60*1000),nextRefreshExpiresAt=new Date(Date.now()+180*86400000);
  const runnerId=session.runnerId||randomUUID();
  const rotated=await prisma.extensionSession.updateMany({
    where:{id:session.id,refreshTokenHash:hashToken(refreshToken),refreshExpiresAt:{gt:new Date()}},
    data:{tokenHash:hashToken(token),refreshTokenHash:hashToken(nextRefreshToken),runnerId,expiresAt,refreshExpiresAt:nextRefreshExpiresAt,lastSeen:new Date()},
  });
  if(rotated.count!==1)return null;
  return {token,refreshToken:nextRefreshToken,runnerId,expiresAt:expiresAt.toISOString(),user:formatUser(session.user)};
}

export async function extensionUser(prisma,token){
  if(!token)return null;
  const session=await prisma.extensionSession.findUnique({where:{tokenHash:hashToken(token)},include:{user:true}});
  if(!session)return null;
  if(session.refreshExpiresAt&&session.refreshExpiresAt<=new Date()){
    await prisma.extensionSession.delete({where:{id:session.id}}).catch(()=>{});
    return null;
  }
  if(session.expiresAt<=new Date())return null;
  if(!session.lastSeen||Date.now()-session.lastSeen.getTime()>60000){
    await prisma.extensionSession.update({where:{id:session.id},data:{lastSeen:new Date()}});
  }
  return {...formatUser(session.user),runnerId:session.runnerId||session.id};
}

export async function touchExtensionRunner(prisma,token,{extensionId,version,activeRunId}={}){
  if(!token)return false;
  const session=await prisma.extensionSession.findUnique({where:{tokenHash:hashToken(token)},select:{id:true,expiresAt:true,refreshExpiresAt:true}});
  const time=new Date();
  if(!session||session.expiresAt<=time||session.refreshExpiresAt&&session.refreshExpiresAt<=time)return false;
  await prisma.extensionSession.update({where:{id:session.id},data:{
    lastSeen:time,
    ...(typeof extensionId==='string'?{extensionId:extensionId.slice(0,64)}:{}),
    ...(typeof version==='string'?{version:version.slice(0,30)}:{}),
    activeRunId:typeof activeRunId==='string'?activeRunId.slice(0,100):null,
  }});
  return true;
}

export async function revokeExtensionToken(prisma,token){
  if(!token)return false;
  await prisma.extensionSession.deleteMany({where:{tokenHash:hashToken(token)}});
  return true;
}

export function signState(value){
  const secret=process.env.AUTH_SECRET;
  if(!secret||secret.length<32)throw Object.assign(new Error('Set AUTH_SECRET to at least 32 characters to enable Google login.'),{status:503});
  const body=Buffer.from(JSON.stringify(value)).toString('base64url');
  const sig=createHmac('sha256',secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyState(value){
  try{
    const [body,sig]=String(value||'').split('.'),secret=process.env.AUTH_SECRET;
    if(!body||!sig||!secret||secret.length<32)return null;
    const expected=createHmac('sha256',secret).update(body).digest(),actual=Buffer.from(sig,'base64url');
    if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;
    const parsed=JSON.parse(Buffer.from(body,'base64url').toString('utf8'));
    return parsed.expiresAt>Date.now()?parsed:null;
  }catch{return null;}
}

export function parseCookie(request,name){return cookieValue(request,name);}
