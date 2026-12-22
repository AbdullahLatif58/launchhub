import nextEnv from '@next/env';
import {join} from 'node:path';
import {getPrisma,disconnectPrisma} from '../../server/db/prisma.mjs';
import {normalizeGoogleEmail,normalizeProductName,normalizeProductWebsite} from '../../server/workspace/normalize.mjs';

nextEnv.loadEnvConfig(join(process.cwd(),'server'));
const db=await getPrisma();
const duplicateGroups=(items,keyOf)=>{
  const groups=new Map();
  for(const item of items){const key=keyOf(item);if(!key)continue;const rows=groups.get(key)||[];rows.push(item);groups.set(key,rows);}
  return [...groups.entries()].filter(([,rows])=>rows.length>1).map(([key,rows])=>({key,ids:rows.map(row=>row.id),count:rows.length}));
};
try{
  const [users,products,accounts,jobs,campaigns,useCases,workflows,snapshots,jobRows,batchRows]=await Promise.all([
    db.user.findMany({select:{id:true,email:true,createdAt:true}}),
    db.product.findMany({select:{id:true,userId:true,name:true,normalizedName:true,website:true,normalizedWebsite:true}}),
    db.platformAccount.findMany({select:{id:true,userId:true,platformId:true,authMode:true,email:true,normalizedEmail:true,status:true,isDefault:true,lastVerifiedAt:true}}),
    db.workspaceJob.groupBy({by:['userId'],_count:{_all:true}}),
    db.campaign.groupBy({by:['userId'],_count:{_all:true}}),
    db.useCase.groupBy({by:['userId'],_count:{_all:true}}),
    db.workflowBatch.groupBy({by:['userId'],_count:{_all:true}}),
    db.recorderSnapshot.findMany({select:{id:true,payload:true}}),
    db.workspaceJob.findMany({select:{id:true,userId:true,productId:true,platformAccountId:true,runId:true,recipeName:true,status:true}}),
    db.workflowBatch.findMany({select:{id:true,userId:true,productId:true}}),
  ]);
  const normProducts=products.map(p=>({...p,normName:normalizeProductName(p.name),normWebsite:normalizeProductWebsite(p.website||'').normalized}));
  const normUsers=duplicateGroups(users.map(u=>({...u,norm:normalizeGoogleEmail(u.email)})),u=>u.norm);
  const emailGroups=new Map();for(const row of normUsers){const rows=emailGroups.get(row.key)||[];rows.push(...row.ids);emailGroups.set(row.key,rows);}
  const google=accounts.filter(a=>a.platformId==='google'&&a.authMode==='google'&&a.email);
  const googleGroups=duplicateGroups(google,a=>`${a.userId}:${normalizeGoogleEmail(a.email)}`);
  const nameGroups=duplicateGroups(normProducts,p=>`${p.userId||'__global__'}:${p.normName}`);
  const websiteGroups=duplicateGroups(normProducts,p=>p.normWebsite?`${p.userId||'__global__'}:${p.normWebsite}`:'');
  const productOwners=new Map(products.map(p=>[p.id,p.userId]));
  const productWebsites=products.filter(p=>p.userId&&p.website).map(p=>({owner:p.userId,host:(()=>{try{return new URL(p.website).hostname.replace(/^www\./,'').toLowerCase()}catch{return ''}})()})).filter(p=>p.host);
  const accountOwners=new Map(accounts.map(a=>[a.id,a.userId]));
  const jobsById=new Map(jobRows.map(j=>[j.id,j]));
  const unownedJobs=jobRows.filter(j=>!j.userId).map(j=>({id:j.id,productOwner:productOwners.get(j.productId)||null,accountOwner:accountOwners.get(j.platformAccountId)||null,productId:j.productId,platformAccountId:j.platformAccountId,runId:j.runId,recipeName:j.recipeName,status:j.status}));
  const unownedBatches=batchRows.filter(b=>!b.userId).map(b=>({id:b.id,productId:b.productId,productOwner:productOwners.get(b.productId)||null}));
  const legacyOwner=[...users].sort((a,b)=>a.createdAt-b.createdAt)[0]?.id||null;
  const latestUser=[...users].sort((a,b)=>a.createdAt-b.createdAt).at(-1);
  const unownedRuns=snapshots.flatMap(s=>Object.values(s.payload?.runs||{}).filter(run=>!run?.ownerUserId).map(run=>{
    const serialized=JSON.stringify(run).toLowerCase(),createdAt=run.createdAt?new Date(run.createdAt):null;
    const productMatch=productWebsites.find(product=>product.host&&serialized.includes(product.host));
    return {id:run.id,createdAt:createdAt?.toISOString()||null,queueJobId:run.queueJobId||null,platformAccountId:run.platformAccountId||null,productId:run.productId||null,queueOwner:jobsById.get(run.queueJobId)?.userId||null,accountOwner:accountOwners.get(run.platformAccountId)||null,productOwner:productOwners.get(run.productId)||productMatch?.owner||null,recipeName:run.recipeName||'',assignedByAge:createdAt&&latestUser&&createdAt<latestUser.createdAt?legacyOwner:null};
  }));
  const historicalRunOwnership=Object.fromEntries(['queueOwner','accountOwner','productOwner'].map(key=>[key,unownedRuns.filter(r=>r[key]).length]));
  const report={
    users:{total:users.length,caseInsensitiveEmailDuplicates:emailGroups.size,accounts:users.map(u=>({id:u.id,createdAt:u.createdAt.toISOString()}))},
    products:{total:products.length,owned:products.filter(p=>p.userId).length,unowned:products.filter(p=>!p.userId).length,owners:[...new Set(products.map(p=>p.userId).filter(Boolean))],duplicateNames:nameGroups,duplicateWebsites:websiteGroups,normalizationDrift:products.filter(p=>p.normalizedName!==normalizeProductName(p.name)||p.normalizedWebsite!==normalizeProductWebsite(p.website||'').normalized).map(p=>p.id)},
    googleAccounts:{total:google.length,unowned:google.filter(a=>!a.userId).length,duplicates:googleGroups.map(group=>({userId:group.key.split(':')[0],accountIds:group.ids,count:group.count}))},
    platformAccounts:{total:accounts.length,unowned:accounts.filter(a=>!a.userId).length},
    jobs:{total:jobs.reduce((n,r)=>n+r._count._all,0),unowned:jobs.find(r=>r.userId===null)?._count._all||0},
    campaigns:{total:campaigns.reduce((n,r)=>n+r._count._all,0),unowned:campaigns.find(r=>r.userId===null)?._count._all||0},
    useCases:{total:useCases.reduce((n,r)=>n+r._count._all,0),unowned:useCases.find(r=>r.userId===null)?._count._all||0},
    workflowBatches:{total:workflows.reduce((n,r)=>n+r._count._all,0),unowned:workflows.find(r=>r.userId===null)?._count._all||0},
    historicalRuns:{total:Object.values(snapshots.reduce((all,s)=>({...all,...(s.payload?.runs||{})}),{})).length,unowned:unownedRuns.length,ownershipSources:historicalRunOwnership,byProductOwner:unownedRuns.filter(r=>r.productOwner).length,byLegacyAge:unownedRuns.filter(r=>r.assignedByAge).length,byUserAge:{beforeLatestUser:unownedRuns.filter(r=>r.createdAt&&latestUser&&new Date(r.createdAt)<latestUser.createdAt).length,afterLatestUser:unownedRuns.filter(r=>r.createdAt&&latestUser&&new Date(r.createdAt)>=latestUser.createdAt).length,unknownTime:unownedRuns.filter(r=>!r.createdAt).length},sample:unownedRuns.slice(0,5)},
    unownedJobs,unownedWorkflowBatches:unownedBatches,
    defaultGoogleAccounts:accounts.filter(a=>a.platformId==='google'&&a.authMode==='google'&&a.isDefault).length,
  };
  console.log(JSON.stringify(report,null,2));
  if(report.products.duplicateNames.length||report.products.duplicateWebsites.length||report.users.caseInsensitiveEmailDuplicates)process.exitCode=2;
}finally{await disconnectPrisma();}
