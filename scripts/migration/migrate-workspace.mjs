import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import nextEnv from '@next/env';
import {createApp,ROOT} from '../../server/app.mjs';
import {isPostgresConfigured,verifyPostgres} from '../../server/db/prisma.mjs';
import {PrismaWorkspaceDatabase} from '../../server/workspace/prisma-database.mjs';
import {migrateRecordingsToPrisma,verifyRecordingsInPrisma} from '../../server/recordings/prisma-recordings.mjs';

const {loadEnvConfig}=nextEnv;
loadEnvConfig(join(ROOT,'server'));
if(!isPostgresConfigured())throw new Error('Set RWLA_DATABASE_URL in .env.local or the process environment before running the PostgreSQL migration.');
execFileSync(join(ROOT,'node_modules','.bin','prisma'),['migrate','deploy','--config',join(ROOT,'server','prisma.config.ts')],{cwd:ROOT,env:process.env,stdio:'inherit'});
const app=await createApp({seed:false});
let workspace;
try {
  await verifyPostgres();
  workspace=await PrismaWorkspaceDatabase.open(app.store.directory,ROOT,{importLegacy:true});
  await workspace.importDrafts(app.store.data.recipes);
  await workspace.recover(app.store.data.runs);
  const recordingReport=await migrateRecordingsToPrisma(workspace.db,app.store.data);
  const verified=await verifyRecordingsInPrisma(workspace.db,app.store.data);
  const recorder=await workspace.db.recorderSnapshot.findUnique({where:{id:'launchhub'},select:{id:true,updatedAt:true}});
  const marker=await workspace.db.migrationCheckpoint.findUnique({where:{id:'legacy-workspace-sqlite-v1'}});
  if(!recorder||!marker)throw new Error('PostgreSQL migration verification did not find the imported recorder and workspace checkpoints.');
  const noon=Object.values(app.store.data.recipes).find(r=>r.origin==='https://noonlaunch.com'&&!r.archived);
  if(noon&&noon.steps.length!==27)throw new Error('NoonLaunch recording verification expected its existing 27 steps.');
  console.log(JSON.stringify({
    ok:true,
    database:'RWLA PostgreSQL',
    recorderSnapshot:recorder.id,
    recordings:verified,
    migrationReport:recordingReport,
    workspace:marker.recordCounts,
    updatedAt:recorder.updatedAt.toISOString(),
  },null,2));
} finally {
  await workspace?.close();
}
