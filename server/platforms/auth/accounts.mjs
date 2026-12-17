import {randomUUID} from 'node:crypto';
import {encryptPlatformSecret,decryptPlatformSecret,credentialKeyConfigured} from './credential-vault.mjs';

const modes=new Set(['session','google','email-password']);
const statuses=new Set(['configured','verified','needs_attention']);
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bad=(status,message)=>{throw Object.assign(new Error(message),{status});};
const normalizeEmail=value=>{if(value==null||value==='')return null;if(typeof value!=='string'||value.length>320||!emailPattern.test(value.trim()))bad(422,'Enter a valid email for this platform account.');return value.trim().toLowerCase();};
const contextFor=row=>({userId:row.userId,platformId:row.platformId,accountId:row.id});
const publicAccount=row=>({id:row.id,platformId:row.platformId,label:row.label,email:row.email,authMode:row.authMode,status:statuses.has(row.status)?row.status:'configured',configured:true,lastVerifiedAt:row.lastVerifiedAt?.toISOString?.()||null,updatedAt:row.updatedAt?.toISOString?.()||null});

function validateInput(body,{partial=false}={}){
  if(!body||typeof body!=='object'||Array.isArray(body))bad(400,'Platform account details must be an object.');
  const label=body.label===undefined&&partial?undefined:typeof body.label==='string'?body.label.trim():'';
  if(label!==undefined&&(!label||label.length>100))bad(422,'Enter an account label under 100 characters.');
  const authMode=body.authMode===undefined&&partial?undefined:body.authMode;
  if(authMode!==undefined&&!modes.has(authMode))bad(422,'Choose an existing session, Google, or email/password account.');
  const email=body.email===undefined&&partial?undefined:normalizeEmail(body.email);
  if((authMode==='google'||authMode==='email-password')&&email===null)bad(422,'Enter the email for this platform account.');
  const password=body.password;
  if(password!==undefined&&password!==''&&(typeof password!=='string'||password.length<1||password.length>1024))bad(422,'Platform passwords must be 1–1024 characters.');
  if(authMode==='email-password'&&password===undefined&&!partial)bad(422,'Enter the password for this platform account.');
  if(authMode&&authMode!=='email-password'&&password)bad(422,'Only email/password accounts can store a platform password.');
  if(body.credentials!==undefined||body.secret!==undefined||body.token!==undefined)bad(400,'Send only the platform account email and password fields.');
  return {label,authMode,email,password};
}

export class PlatformAccountService{
  constructor(prisma){this.db=prisma;}
  async list(userId,platformId){
    const rows=await this.db.platformAccount.findMany({where:{userId,...(platformId?{platformId}:{})},orderBy:[{platformId:'asc'},{updatedAt:'desc'},{label:'asc'}]});
    return rows.map(publicAccount);
  }
  async get(userId,id,platformId){
    if(!id)return null;
    const row=await this.db.platformAccount.findFirst({where:{id,userId,...(platformId?{platformId}:{})}});
    return row?{...publicAccount(row),userId:row.userId}:null;
  }
  async save(userId,platformId,body,id=null){
    if(typeof platformId!=='string'||!platformId||platformId.length>180)bad(422,'Choose a supported platform.');
    const input=validateInput(body,{partial:Boolean(id)}),existing=id?await this.db.platformAccount.findFirst({where:{id,userId,platformId}}):null;
    if(id&&!existing)bad(404,'Platform account not found.');
    const authMode=input.authMode??existing?.authMode;
    if(!authMode)bad(422,'Choose an authentication method.');
    const email=input.email===undefined?existing?.email??null:input.email;
    if((authMode==='google'||authMode==='email-password')&&!email)bad(422,'Enter the email for this platform account.');
    const password=input.password===undefined||input.password===''?null:input.password;
    if(authMode==='email-password'&&!password&&!existing?.encryptedSecret)bad(422,'Enter the password for this platform account.');
    const accountId=id||randomUUID(),record={id:accountId,userId,platformId,label:input.label??existing?.label,email,authMode,status:'configured',lastVerifiedAt:null,updatedAt:new Date()};
    if(authMode==='email-password'&&password){if(!credentialKeyConfigured())bad(503,'Platform credential encryption is not configured. Set PLATFORM_CREDENTIALS_KEY before saving passwords.');record.encryptedSecret=encryptPlatformSecret({password},contextFor(record));}
    else if(authMode!=='email-password')record.encryptedSecret=null;
    else record.encryptedSecret=existing.encryptedSecret;
    if(existing)return publicAccount(await this.db.platformAccount.update({where:{id},data:record}));
    record.createdAt=new Date();return publicAccount(await this.db.platformAccount.create({data:record}));
  }
  async remove(userId,id){const row=await this.db.platformAccount.findFirst({where:{id,userId},select:{id:true}});if(!row)bad(404,'Platform account not found.');await this.db.platformAccount.delete({where:{id}});return {id,deleted:true};}
  async resolve(userId,id,platformId){
    const row=await this.db.platformAccount.findFirst({where:{id,userId,OR:[{platformId},{platformId:'google'}]}});
    if(!row)return null;
    return {...publicAccount(row),userId:row.userId};
  }
  async consumeSecret(userId,id,platformId){
    const row=await this.db.platformAccount.findFirst({where:{id,userId,platformId,authMode:'email-password'}});
    if(!row?.encryptedSecret)bad(404,'The saved password is unavailable. Re-enter it in platform account settings.');
    return decryptPlatformSecret(row.encryptedSecret,contextFor(row));
  }
  async setStatus(userId,id,status){
    if(!statuses.has(status))bad(422,'Unknown platform account status.');
    const result=await this.db.platformAccount.updateMany({where:{id,userId},data:{status,lastVerifiedAt:status==='verified'?new Date():undefined,updatedAt:new Date()}});
    if(!result.count)bad(404,'Platform account not found.');
    return {id,status};
  }
}

export {publicAccount as platformAccountSummary};
