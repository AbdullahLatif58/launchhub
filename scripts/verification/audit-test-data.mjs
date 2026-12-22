import nextEnv from '@next/env';
import {readFile,writeFile,chmod,rename} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {getPrisma,isPostgresConfigured,disconnectPrisma} from '../../server/db/prisma.mjs';
import {computeChecksum,verifyRecordingsInPrisma} from '../../server/recordings/prisma-recordings.mjs';
import {isSyntheticPlatformRecipe} from '../../server/platforms/is-synthetic.mjs';

const root=resolve(join(fileURLToPath(import.meta.url),'../../..'));
nextEnv.loadEnvConfig(join(root,'server'));
const dataDir=resolve(process.env.LAUNCHHUB_DATA_DIR||join(root,'data'));
const apply=process.argv.includes('--apply');
const backupArg=process.argv.findIndex(value=>value==='--backup');
const backupDir=backupArg>=0?resolve(process.argv[backupArg+1]||''):'';
const reportPath=join(root,'docs','test-data-audit-2026-12-17.json');

function fixtureUrl(value){try{const url=new URL(value||'');const host=url.hostname.toLowerCase();return ['localhost','127.0.0.1','::1'].includes(host)||host.endsWith('.test')||host.endsWith('.example');}catch{return false;}}
function recipesFrom(data){return Object.values(data?.recipes||{});}
function fixtureProducts(products){return products.filter(product=>fixtureUrl(product.website));}
function parse(value){return typeof value==='string'?JSON.parse(value):value;}
function sqliteSnapshot(db){return {products:db.prepare('SELECT * FROM products ORDER BY id').all().map(row=>({...row,details:parse(row.details)})),jobs:db.prepare('SELECT * FROM jobs ORDER BY id').all().map(row=>({...row,payload:parse(row.payload)})),workflowBatches:db.prepare('SELECT * FROM workflow_batches ORDER BY id').all(),workflowExecutions:db.prepare('SELECT * FROM workflow_executions ORDER BY id').all()};}
function placeholders(ids){return ids.length?ids.map(()=>'?').join(','):'NULL';}

if(!isPostgresConfigured())throw new Error('RWLA_DATABASE_URL is required to audit authoritative PostgreSQL data.');
if(apply){
  if(!backupDir)throw new Error('Apply requires --backup with the completed pre-refactor backup directory.');
  const manifest=JSON.parse(await readFile(join(backupDir,'manifest.json'),'utf8'));
  if(!manifest.postgres?.file||!manifest.legacyFiles?.some(item=>item.file==='data/store.json')||!manifest.legacyFiles?.some(item=>item.file==='data/workspace.sqlite'))throw new Error('The selected backup manifest does not contain PostgreSQL and both legacy data files.');
  const dump=await readFile(join(backupDir,manifest.postgres.file));
  if(createHash('sha256').update(dump).digest('hex')!==manifest.postgres.sha256)throw new Error('The selected PostgreSQL backup checksum is invalid.');
  for(const file of manifest.legacyFiles){const bytes=await readFile(join(backupDir,file.file));if(createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw new Error(`The selected legacy backup checksum is invalid: ${file.file}`);}
}

const prisma=await getPrisma();
let sqlite;
try{
  const snapshotRow=await prisma.recorderSnapshot.findUnique({where:{id:'launchhub'}});
  if(!snapshotRow?.payload)throw new Error('The authoritative recorder snapshot is missing.');
  const pgSnapshot=structuredClone(snapshotRow.payload);
  const legacyPath=join(dataDir,'store.json');
  const legacy=JSON.parse(await readFile(legacyPath,'utf8'));
  sqlite=new DatabaseSync(join(dataDir,'workspace.sqlite'),apply?{}:{readOnly:true});
  const sqlSnapshot=sqliteSnapshot(sqlite);

  const pgRecipes=recipesFrom(pgSnapshot),pgRecordingRows=await prisma.recording.findMany({select:{id:true,name:true,origin:true,revision:true,archived:true,sourceId:true,metadata:true,stepCount:true}});
  const snapshotSynthetic=pgRecipes.filter(isSyntheticPlatformRecipe),rowSynthetic=pgRecordingRows.filter(isSyntheticPlatformRecipe);
  const pgSynthetic=[...new Map([...snapshotSynthetic,...rowSynthetic].map(recipe=>[recipe.id,recipe])).values()],pgSyntheticIds=new Set(pgSynthetic.map(recipe=>recipe.id));
  const pgSyntheticStepCount=await prisma.recordingStep.count({where:{recordingId:{in:[...pgSyntheticIds]}}});
  const legacySynthetic=recipesFrom(legacy).filter(isSyntheticPlatformRecipe),legacySyntheticIds=new Set(legacySynthetic.map(recipe=>recipe.id));
  const pgRuns=Object.values(pgSnapshot.runs||{}).filter(run=>pgSyntheticIds.has(run.recipeId));
  const legacyRuns=Object.values(legacy.runs||{}).filter(run=>legacySyntheticIds.has(run.recipeId));
  const sourceRefs=new Map();for(const recipe of pgRecipes)if(recipe.sourceId)sourceRefs.set(recipe.sourceId,(sourceRefs.get(recipe.sourceId)||0)+1);
  const legacySourceRefs=new Map();for(const recipe of recipesFrom(legacy))if(recipe.sourceId)legacySourceRefs.set(recipe.sourceId,(legacySourceRefs.get(recipe.sourceId)||0)+1);
  const pgSourceCandidates=[...new Set(pgSynthetic.map(recipe=>recipe.sourceId).filter(Boolean))];
  const pgSourceRows=await prisma.recordingSource.findMany({where:{id:{in:pgSourceCandidates}},include:{recordings:{select:{id:true}}}});
  const pgSources=pgSourceRows.filter(source=>source.recordings.length?source.recordings.every(recording=>pgSyntheticIds.has(recording.id)):sourceRefs.get(source.id)===snapshotSynthetic.filter(recipe=>recipe.sourceId===source.id).length).map(source=>source.id);
  const legacySources=[...new Set(legacySynthetic.map(recipe=>recipe.sourceId).filter(Boolean))].filter(id=>legacySourceRefs.get(id)===legacySynthetic.filter(recipe=>recipe.sourceId===id).length);
  const pgJobRows=await prisma.workspaceJob.findMany({select:{id:true,recipeId:true,productId:true,campaignId:true,platformAccountId:true}});
  const pgJobIds=new Set(pgJobRows.filter(job=>pgSyntheticIds.has(job.recipeId)).map(job=>job.id));
  const pgProducts=await prisma.product.findMany({select:{id:true,name:true,website:true}});
  const pgProductCandidates=fixtureProducts(pgProducts).map(product=>product.id);
  const pgBatchRows=await prisma.workflowBatch.findMany({include:{entries:{select:{id:true,platformId:true,jobId:true}}}});
  const pgProductsWithHistory=new Set([...pgJobRows.map(job=>job.productId),...pgBatchRows.map(batch=>batch.productId)].filter(Boolean));
  const pgProductDeleteIds=pgProductCandidates.filter(id=>!pgProductsWithHistory.has(id));
  const pgBatchDeleteIds=pgBatchRows.filter(batch=>batch.entries.length>0&&batch.entries.every(entry=>pgSyntheticIds.has(entry.platformId)||pgJobIds.has(entry.jobId||''))).map(batch=>batch.id);
  const pgAccounts=await prisma.platformAccount.findMany({select:{id:true,email:true,jobs:{select:{id:true}}}});
  const pgAccountDeleteIds=pgAccounts.filter(account=>fixtureUrl(`https://${(account.email||'').split('@')[1]||''}/`)&&account.jobs.every(job=>pgJobIds.has(job.id))).map(account=>account.id);
  const pgScenarios=await prisma.scenario.findMany({where:{recordingId:{in:[...pgSyntheticIds]}},select:{id:true}});
  const pgRunRows=await prisma.recordingRun.findMany({where:{OR:[{recordingId:{in:[...pgSyntheticIds]}},{id:{in:pgRuns.map(run=>run.id)}}]},select:{id:true}});

  const sqlJobIds=new Set(sqlSnapshot.jobs.filter(job=>legacySyntheticIds.has(job.recipe_id)).map(job=>job.id));
  const sqlBatchDeleteIds=sqlSnapshot.workflowBatches.filter(batch=>{
    const entries=sqlSnapshot.workflowExecutions.filter(entry=>entry.batch_id===batch.id);
    return entries.length>0&&entries.every(entry=>legacySyntheticIds.has(entry.platform_id)||sqlJobIds.has(entry.job_id||''));
  }).map(batch=>batch.id);
  const sqlProducts=fixtureProducts(sqlSnapshot.products);
  const sqlProductHistory=new Set([...sqlSnapshot.jobs.map(job=>job.product_id),...sqlSnapshot.workflowBatches.map(batch=>batch.product_id)].filter(Boolean));
  const sqlProductDeleteIds=sqlProducts.filter(product=>!sqlProductHistory.has(product.id)).map(product=>product.id);

  const report={
    generatedAt:new Date().toISOString(),mode:apply?'apply':'dry-run',backup:backupDir||null,
    policy:{hosts:['localhost','127.0.0.1','::1','*.test','*.example'],exampleCom:'removed only for exact recording metadata match; no product name or generic test/demo text matching',sharedSources:'preserved whenever any non-fixture recording references them',products:'removed only for reserved fixture website hosts and no submission history',jobs:'removed only when their recording is a confirmed fixture',batches:'removed only when every entry references confirmed fixture recordings/jobs',accounts:'removed only when email domain is a reserved fixture host'},
    before:{postgres:{products:pgProducts.length,jobs:pgJobRows.length,batches:pgBatchRows.length,accounts:pgAccounts.length,recordings:pgRecordingRows.length,snapshotRecordings:pgRecipes.length,steps:(await prisma.recordingStep.count()),sources:(await prisma.recordingSource.count()),scenarios:(await prisma.scenario.count()),runs:(await prisma.recordingRun.count()),revisions:(await prisma.recordingRevision.count()),savedValues:(await prisma.savedValue.count())},legacyJson:{products:0,recordings:recipesFrom(legacy).length,steps:recipesFrom(legacy).reduce((n,r)=>n+(r.steps?.length||0),0),sources:Object.keys(legacy.sources||{}).length,runs:Object.keys(legacy.runs||{}).length,scenarios:Object.keys(legacy.scenarios||{}).length},sqlite:{products:sqlSnapshot.products.length,jobs:sqlSnapshot.jobs.length,batches:sqlSnapshot.workflowBatches.length,entries:sqlSnapshot.workflowExecutions.length}},
    candidates:{postgres:{recordings:pgSynthetic.map(r=>({id:r.id,origin:r.origin,name:r.name,recordingName:r.recordingName||r.metadata?.recordingName||null,candidateId:r.candidateId||r.metadata?.candidateId||null,steps:r.steps?.length||r.stepCount||0,inSnapshot:pgRecipes.some(item=>item.id===r.id)})),jobs:[...pgJobIds],batches:pgBatchDeleteIds,products:pgProductDeleteIds,accounts:pgAccountDeleteIds,scenarios:pgScenarios.map(row=>row.id),runs:pgRunRows.map(row=>row.id),exclusiveSources:pgSources},legacyJson:{recordings:legacySynthetic.map(r=>({id:r.id,origin:r.origin,name:r.name,recordingName:r.recordingName||null,candidateId:r.candidateId||null,steps:r.steps?.length||0})),runs:legacyRuns.map(run=>run.id),exclusiveSources:legacySources},sqlite:{jobs:[...sqlJobIds],batches:sqlBatchDeleteIds,products:sqlProductDeleteIds}},
    ambiguous:{postgresProducts:pgProductCandidates.filter(id=>!pgProductDeleteIds.includes(id)),postgresWorkflowBatches:pgBatchRows.filter(batch=>batch.entries.length>0&&!pgBatchDeleteIds.includes(batch.id)).map(batch=>({id:batch.id,entries:batch.entries.length})),postgresNonFixtureRecordingsMissingFromSnapshot:pgRecordingRows.filter(recording=>!pgRecipes.some(recipe=>recipe.id===recording.id)&&!isSyntheticPlatformRecipe(recording)).map(recording=>({id:recording.id,name:recording.name,origin:recording.origin,archived:recording.archived})),sqliteProducts:sqlProducts.filter(product=>!sqlProductDeleteIds.includes(product.id)).map(product=>({id:product.id,website:product.website}))},
    protected:{noonLaunch:null,sharedRecordingSources:[],productHistoryPreserved:pgProductsWithHistory.size}
  };
  const noon=pgRecipes.find(recipe=>recipe.origin==='https://noonlaunch.com'&&!recipe.archived);
  report.protected.noonLaunch=noon?{id:noon.id,steps:noon.steps?.length||0,checksum:computeChecksum(noon.steps)}:null;
  const pgSourceIds=new Set(pgSources);
  report.protected.sharedRecordingSources=pgSynthetic.map(r=>r.sourceId).filter(Boolean).filter(id=>!pgSourceIds.has(id));

  if(apply){
    if(!report.protected.noonLaunch||report.protected.noonLaunch.steps!==27||report.protected.noonLaunch.checksum!=='8fd26cc44b8d8e8dc46e3beba064d8e4785dda5a60104d87bfc8f4d208626013')throw new Error('NoonLaunch pre-cleanup checksum differs from the backed-up exact 27-step recording.');
    const pgRunIds=new Set([...pgRunRows.map(row=>row.id),...pgRuns.map(run=>run.id)]);
    await prisma.$transaction(async tx=>{
      await tx.workflowExecution.deleteMany({where:{OR:[{jobId:{in:[...pgJobIds]}},{platformId:{in:[...pgSyntheticIds]}}]}});
      await tx.workspaceJob.deleteMany({where:{id:{in:[...pgJobIds]}}});
      await tx.workflowBatch.deleteMany({where:{id:{in:pgBatchDeleteIds}}});
      await tx.campaign.deleteMany({where:{jobs:{none:{}} ,name:{in:['Fixture campaign','Synthetic fixture campaign','__test_fixture__']}}});
      await tx.platformAccount.deleteMany({where:{id:{in:pgAccountDeleteIds}}});
      await tx.scenario.deleteMany({where:{id:{in:pgScenarios.map(row=>row.id)}}});
      await tx.recordingRun.deleteMany({where:{id:{in:[...pgRunIds]}}});
      await tx.recording.deleteMany({where:{id:{in:[...pgSyntheticIds]}}});
      await tx.recordingSource.deleteMany({where:{id:{in:pgSources},recordings:{none:{}}}});
      await tx.product.deleteMany({where:{id:{in:pgProductDeleteIds},jobs:{none:{}},workflows:{none:{}}}});
      await tx.recorderSnapshot.update({where:{id:'launchhub'},data:{payload:cleanSnapshot(pgSnapshot,pgSyntheticIds,pgSources,pgRunIds)}});
    });
    sqlite.exec('BEGIN IMMEDIATE');
    try{
      sqlite.prepare(`DELETE FROM workflow_executions WHERE job_id IN (${placeholders([...sqlJobIds])}) OR platform_id IN (${placeholders([...legacySyntheticIds])})`).run(...sqlJobIds,...legacySyntheticIds);
      sqlite.prepare(`DELETE FROM jobs WHERE id IN (${placeholders([...sqlJobIds])})`).run(...sqlJobIds);
      sqlite.prepare(`DELETE FROM workflow_batches WHERE id IN (${placeholders(sqlBatchDeleteIds)})`).run(...sqlBatchDeleteIds);
      sqlite.prepare(`DELETE FROM imported_drafts WHERE recipe_id IN (${placeholders([...legacySyntheticIds])})`).run(...legacySyntheticIds);
      sqlite.prepare(`DELETE FROM products WHERE id IN (${placeholders(sqlProductDeleteIds)})`).run(...sqlProductDeleteIds);
      sqlite.exec('COMMIT');
    }catch(error){sqlite.exec('ROLLBACK');throw error;}
    cleanSnapshot(legacy,legacySyntheticIds,legacySources,new Set(legacyRuns.map(run=>run.id)));
    const temporary=`${join(dataDir,'store.json')}.cleanup-next`;
    await writeFile(temporary,JSON.stringify(legacy,null,2),{mode:0o600});await chmod(temporary,0o600);await rename(temporary,join(dataDir,'store.json'));
    report.after={postgres:{products:await prisma.product.count(),jobs:await prisma.workspaceJob.count(),batches:await prisma.workflowBatch.count(),accounts:await prisma.platformAccount.count(),recordings:await prisma.recording.count(),steps:await prisma.recordingStep.count(),sources:await prisma.recordingSource.count(),scenarios:await prisma.scenario.count(),runs:await prisma.recordingRun.count(),revisions:await prisma.recordingRevision.count(),savedValues:await prisma.savedValue.count()},legacyJson:{recordings:recipesFrom(legacy).length,steps:recipesFrom(legacy).reduce((n,r)=>n+(r.steps?.length||0),0),sources:Object.keys(legacy.sources||{}).length,runs:Object.keys(legacy.runs||{}).length},sqlite:{products:sqlite.prepare('SELECT COUNT(*) n FROM products').get().n,jobs:sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n,batches:sqlite.prepare('SELECT COUNT(*) n FROM workflow_batches').get().n}};
    report.recordCountsDeleted={postgres:{recordings:pgSynthetic.length,steps:pgSyntheticStepCount,jobs:pgJobIds.size,batches:pgBatchDeleteIds.length,products:pgProductDeleteIds.length,accounts:pgAccountDeleteIds.length,scenarios:pgScenarios.length,runs:pgRunIds.size,sources:pgSources.length},legacyJson:{recordings:legacySynthetic.length,runs:legacyRuns.length,sources:legacySources.length},sqlite:{jobs:sqlJobIds.size,batches:sqlBatchDeleteIds.length,products:sqlProductDeleteIds.length}};
    const persisted=await prisma.recorderSnapshot.findUnique({where:{id:'launchhub'}}),afterData=persisted.payload;
    const afterNoon=recipesFrom(afterData).find(recipe=>recipe.origin==='https://noonlaunch.com'&&!recipe.archived);
    if(!afterNoon||afterNoon.steps.length!==27||computeChecksum(afterNoon.steps)!==report.protected.noonLaunch.checksum)throw new Error('NoonLaunch recording changed during fixture cleanup.');
    report.integrity=await verifyIntegrity(prisma,afterData);
    if(report.integrity.duplicateSteps||report.integrity.orphanLinks||report.integrity.syntheticRecordings)throw new Error('Post-cleanup integrity verification found orphaned, duplicate or synthetic recordings.');
  }
  await writeFile(reportPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({report:reportPath,mode:report.mode,before:report.before,candidates:report.candidates,ambiguous:report.ambiguous,protected:report.protected,...(report.after?{after:report.after,recordCountsDeleted:report.recordCountsDeleted,integrity:report.integrity}:{})},null,2));
}finally{sqlite?.close();await disconnectPrisma();}

function cleanSnapshot(snapshot,recordingIds,sourceIds,runIds){
  for(const [id,recipe] of Object.entries(snapshot.recipes||{}))if(recordingIds.has(id))delete snapshot.recipes[id];
  for(const [id,run] of Object.entries(snapshot.runs||{}))if(runIds.has(id)||recordingIds.has(run.recipeId))delete snapshot.runs[id];
  for(const [id,scenario] of Object.entries(snapshot.scenarios||{}))if(recordingIds.has(scenario.recordingId))delete snapshot.scenarios[id];
  for(const [key,revision] of Object.entries(snapshot.recipeVersions||{})){const id=revision?.recipeId||revision?.id||key.split(':')[0];if(recordingIds.has(id))delete snapshot.recipeVersions[key];}
  for(const id of sourceIds)delete snapshot.sources[id];
  return snapshot;
}

async function verifyIntegrity(db,snapshot){
  const [duplicates,orphanSteps,orphanJobs,orphanEntries,recordings]=await Promise.all([
    db.$queryRaw`SELECT COUNT(*)::int AS count FROM (SELECT recording_id,step_order FROM recording_steps GROUP BY recording_id,step_order HAVING COUNT(*)>1) duplicate_steps`,
    db.$queryRaw`SELECT COUNT(*)::int AS count FROM recording_steps s LEFT JOIN recordings r ON r.id=s.recording_id WHERE r.id IS NULL`,
    db.$queryRaw`SELECT COUNT(*)::int AS count FROM jobs j LEFT JOIN products p ON p.id=j.product_id WHERE j.product_id IS NOT NULL AND p.id IS NULL`,
    db.$queryRaw`SELECT COUNT(*)::int AS count FROM workflow_executions e LEFT JOIN workflow_batches b ON b.id=e.batch_id WHERE b.id IS NULL`,
    verifyRecordingsInPrisma(db,snapshot)
  ]);
  const snapRecipes=recipesFrom(snapshot),normalized=await db.recording.findMany({select:{id:true,name:true,origin:true,archived:true,metadata:true}}),syntheticRecordings=new Set([...snapRecipes.filter(isSyntheticPlatformRecipe),...normalized.filter(isSyntheticPlatformRecipe)].map(recipe=>recipe.id)).size;
  return {duplicateSteps:duplicates[0]?.count||0,orphanLinks:(orphanSteps[0]?.count||0)+(orphanJobs[0]?.count||0)+(orphanEntries[0]?.count||0),syntheticRecordings,recordings};
}
