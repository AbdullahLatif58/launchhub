import {randomUUID} from 'node:crypto';
import {encryptPlatformSecret,decryptPlatformSecret,credentialKeyConfigured} from './credential-vault.mjs';
import {normalizeGoogleEmail,isValidEmail} from '../../workspace/normalize.mjs';

const modes=new Set(['session','google','email-password']);
const statuses=new Set(['configured','verified','needs_attention']);
const bad=(status,message)=>{throw Object.assign(new Error(message),{status});};
const normalizeEmail=value=>{
  if(value==null||value==='')return null;
  if(typeof value!=='string'||!isValidEmail(value))bad(422,'Enter a valid email for this platform account.');
  return normalizeGoogleEmail(value);
};
const contextFor=row=>({userId:row.userId,platformId:row.platformId,accountId:row.id});
const publicAccount=row=>({
  id:row.id,
  platformId:row.platformId,
  label:row.label,
  email:row.email,
  authMode:row.authMode,
  status:statuses.has(row.status)?row.status:'configured',
  isDefault:Boolean(row.isDefault),
  configured:true,
  lastVerifiedAt:row.lastVerifiedAt?.toISOString?.()||null,
  updatedAt:row.updatedAt?.toISOString?.()||null,
});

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
    const rows=await this.db.platformAccount.findMany({
      where:{userId,...(platformId?{platformId}:{})},
      orderBy:[{platformId:'asc'},{isDefault:'desc'},{updatedAt:'desc'},{label:'asc'}],
    });
    return rows.map(publicAccount);
  }

  async get(userId,id,platformId){
    if(!id)return null;
    const row=await this.db.platformAccount.findFirst({where:{id,userId,...(platformId?{platformId}:{})}});
    return row?{...publicAccount(row),userId:row.userId}:null;
  }

  async getDefaultGoogleAccount(userId){
    if(!userId)return null;
    const row=await this.db.platformAccount.findFirst({
      where:{userId,platformId:'google',authMode:'google'},
      orderBy:[{isDefault:'desc'},{lastVerifiedAt:'desc'},{updatedAt:'desc'},{createdAt:'asc'}],
    });
    return row?{...publicAccount(row),userId:row.userId}:null;
  }

  async setDefault(userId,id){
    return this.db.$transaction(async tx=>{
      const target=await tx.platformAccount.findFirst({where:{id,userId,platformId:'google'}});
      if(!target)bad(404,'Google account not found.');
      await tx.platformAccount.updateMany({where:{userId,platformId:'google',id:{not:id}},data:{isDefault:false}});
      const updated=await tx.platformAccount.update({where:{id},data:{isDefault:true,updatedAt:new Date()}});
      return publicAccount(updated);
    });
  }

  async save(userId,platformId,body,id=null){
    if(typeof platformId!=='string'||!platformId||platformId.length>180)bad(422,'Choose a supported platform.');
    const input=validateInput(body,{partial:Boolean(id)});
    const existing=id?await this.db.platformAccount.findFirst({where:{id,userId,platformId}}):null;
    if(id&&!existing)bad(404,'Platform account not found.');
    const authMode=input.authMode??existing?.authMode;
    if(!authMode)bad(422,'Choose an authentication method.');
    const email=input.email===undefined?existing?.email??null:input.email;
    const normalizedEmail=email?normalizeGoogleEmail(email):null;
    if((authMode==='google'||authMode==='email-password')&&!normalizedEmail)bad(422,'Enter the email for this platform account.');
    const password=input.password===undefined||input.password===''?null:input.password;
    if(authMode==='email-password'&&!password&&!existing?.encryptedSecret)bad(422,'Enter the password for this platform account.');

    // Deduplicate saved Google accounts per (userId, normalizedEmail).
    if(!existing&&normalizedEmail){
      const match=await this.db.platformAccount.findFirst({
        where:{userId,platformId,normalizedEmail},
      });
      if(match){
        const updated=await this.db.platformAccount.update({
          where:{id:match.id},
          data:{
            label:input.label||match.label,
            email:normalizedEmail,
            normalizedEmail,
            updatedAt:new Date(),
          },
        });
        return publicAccount(updated);
      }
    }

    if(existing&&normalizedEmail&&normalizedEmail!==existing.normalizedEmail){
      const conflict=await this.db.platformAccount.findFirst({
        where:{userId,platformId,normalizedEmail,id:{not:existing.id}},
      });
      if(conflict)bad(409,`The email ${normalizedEmail} is already saved.`);
    }

    const accountId=id||randomUUID();
    const hasDefaultGoogle=platformId==='google'
      ?await this.db.platformAccount.findFirst({where:{userId,platformId:'google',isDefault:true},select:{id:true}})
      :null;

    const record={
      id:accountId,
      userId,
      platformId,
      label:input.label??existing?.label??normalizedEmail??platformId,
      email:normalizedEmail,
      normalizedEmail,
      authMode,
      status:existing? (existing.email===normalizedEmail ? existing.status : 'configured') : 'configured',
      isDefault:existing ? existing.isDefault : (platformId==='google' && !hasDefaultGoogle),
      lastVerifiedAt:existing ? (existing.email===normalizedEmail ? existing.lastVerifiedAt : null) : null,
      updatedAt:new Date(),
    };
    if(authMode==='email-password'&&password){
      if(!credentialKeyConfigured())bad(503,'Platform credential encryption is not configured. Set PLATFORM_CREDENTIALS_KEY before saving passwords.');
      record.encryptedSecret=encryptPlatformSecret({password},contextFor(record));
    }else if(authMode!=='email-password'){
      record.encryptedSecret=null;
    }else{
      record.encryptedSecret=existing.encryptedSecret;
    }

    if(existing){
      return publicAccount(await this.db.platformAccount.update({where:{id},data:record}));
    }
    record.createdAt=new Date();
    try{
      return publicAccount(await this.db.platformAccount.create({data:record}));
    }catch(error){
      if(error?.code==='P2002'&&normalizedEmail){
        const concurrent=await this.db.platformAccount.findFirst({where:{userId,platformId,normalizedEmail}});
        if(concurrent)return publicAccount(concurrent);
      }
      throw error;
    }
  }

  async remove(userId,id){
    return this.db.$transaction(async tx=>{
      const row=await tx.platformAccount.findFirst({where:{id,userId},select:{id:true,platformId:true,isDefault:true}});
      if(!row)bad(404,'Platform account not found.');
      await tx.platformAccount.delete({where:{id}});
      if(row.platformId==='google'&&row.isDefault){
        const next=await tx.platformAccount.findFirst({
          where:{userId,platformId:'google'},
          orderBy:[{lastVerifiedAt:'desc'},{updatedAt:'desc'}],
          select:{id:true},
        });
        if(next)await tx.platformAccount.update({where:{id:next.id},data:{isDefault:true}});
      }
      return {id,deleted:true};
    });
  }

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
    const result=await this.db.platformAccount.updateMany({
      where:{id,userId},
      data:{status,lastVerifiedAt:status==='verified'?new Date():undefined,updatedAt:new Date()},
    });
    if(!result.count)bad(404,'Platform account not found.');
    return {id,status};
  }
}

export {publicAccount as platformAccountSummary};
