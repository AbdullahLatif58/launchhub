import nextEnv from '@next/env';
import {join} from 'node:path';
import {verifyRecordingsInPrisma,computeChecksum} from '../../server/recordings/prisma-recordings.mjs';
import {getPrisma,isPostgresConfigured,disconnectPrisma} from '../../server/db/prisma.mjs';
import {isSyntheticPlatformRecipe} from '../../server/platforms/is-synthetic.mjs';

nextEnv.loadEnvConfig(join(process.cwd(),'server'));
if(!isPostgresConfigured())throw new Error('Set RWLA_DATABASE_URL in .env.local or the process environment before verifying PostgreSQL.');
const noonChecksum='8fd26cc44b8d8e8dc46e3beba064d8e4785dda5a60104d87bfc8f4d208626013';
try{
  const db=await getPrisma();await db.$queryRaw`SELECT 1`;
  const snapshot=await db.recorderSnapshot.findUnique({where:{id:'launchhub'}});
  const [migrationCheckpoints,products,campaigns,accounts,jobs,jobStatuses,workflowBatches,workflowExecutions,queueControls,recordings,recordingSources,recordingSteps,scenarios,recordingRuns,revisions,savedValues,recordingReport,unvalidatedForeignKeys,orphanLinks]=await Promise.all([
    db.migrationCheckpoint.count(),db.product.count(),db.campaign.count(),db.platformAccount.count(),db.workspaceJob.count(),db.workspaceJob.groupBy({by:['status'],_count:{_all:true}}),db.workflowBatch.count(),db.workflowExecution.count(),db.queueControl.count(),db.recording.count(),db.recordingSource.count(),db.recordingStep.count(),db.scenario.count(),db.recordingRun.count(),db.recordingRevision.count(),db.savedValue.count(),verifyRecordingsInPrisma(db,snapshot?.payload||null),
    db.$queryRaw`SELECT COUNT(*)::int AS count FROM pg_constraint WHERE contype='f' AND NOT convalidated`,
    db.$queryRaw`SELECT
      (SELECT COUNT(*) FROM recording_steps s LEFT JOIN recordings r ON r.id=s.recording_id WHERE r.id IS NULL) +
      (SELECT COUNT(*) FROM recording_revisions v LEFT JOIN recordings r ON r.id=v.recording_id WHERE r.id IS NULL) +
      (SELECT COUNT(*) FROM saved_values v LEFT JOIN recordings r ON r.id=v.recording_id WHERE r.id IS NULL) +
      (SELECT COUNT(*) FROM jobs j LEFT JOIN products p ON p.id=j.product_id WHERE j.product_id IS NOT NULL AND p.id IS NULL) +
      (SELECT COUNT(*) FROM workflow_executions e LEFT JOIN workflow_batches b ON b.id=e.batch_id WHERE b.id IS NULL) AS count`
  ]);
  if(!snapshot||migrationCheckpoints<1)throw new Error('The RWLA database is reachable but LaunchHub recorder migrations have not been applied.');
  const noon=Object.values(snapshot.payload.recipes||{}).find(recipe=>recipe.origin==='https://noonlaunch.com'&&!recipe.archived);
  const exactNoon={id:noon?.id||null,steps:noon?.steps?.length||0,checksum:noon?computeChecksum(noon.steps):null};
  if(!noon||exactNoon.steps!==27||exactNoon.checksum!==noonChecksum||recordingReport.noonLaunchChecksum!==noonChecksum)throw new Error(`NoonLaunch verification failed: ${JSON.stringify({exactNoon,normalizedChecksum:recordingReport.noonLaunchChecksum,expected:noonChecksum})}`);
  const synthetic=Object.values(snapshot.payload.recipes||{}).filter(isSyntheticPlatformRecipe).map(recipe=>({id:recipe.id,origin:recipe.origin}));
  if(synthetic.length)throw new Error(`Confirmed fixture recordings remain in the active PostgreSQL snapshot: ${synthetic.length}.`);
  const integrity={unvalidatedForeignKeys:unvalidatedForeignKeys[0]?.count||0,orphanLinks:Number(orphanLinks[0]?.count||0),duplicateSteps:recordingReport.duplicateStepCount};
  if(integrity.unvalidatedForeignKeys||integrity.orphanLinks||integrity.duplicateSteps)throw new Error('PostgreSQL integrity checks found unvalidated constraints, orphan references or duplicate steps.');
  console.log(JSON.stringify({ok:true,database:'RWLA PostgreSQL',migrationCheckpoints,products,campaigns,platformAccounts:accounts,jobs,jobStatuses:Object.fromEntries(jobStatuses.map(row=>[row.status,row._count._all])),workflowBatches,workflowExecutions,queueControls,recordings,recordingSources,recordingSteps,scenarios,recordingRuns,revisions,savedValues,recordingReport,noonLaunch:exactNoon,syntheticRecordings:synthetic,integrity},null,2));
}finally{await disconnectPrisma();}
