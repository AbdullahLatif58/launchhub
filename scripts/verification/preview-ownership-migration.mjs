import nextEnv from '@next/env';
import {Client} from 'pg';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

const root=process.cwd();
nextEnv.loadEnvConfig(join(root,'server'));
if(!process.env.RWLA_DATABASE_URL)throw new Error('Set RWLA_DATABASE_URL before previewing the migration.');
const sql=await readFile(join(root,'server/prisma/migrations/202612210001_google_workspace_ownership/migration.sql'),'utf8');
const client=new Client({connectionString:process.env.RWLA_DATABASE_URL});
await client.connect();
try{
  await client.query('BEGIN');
  await client.query(sql);
  const result=await client.query(`
    SELECT
      (SELECT count(*) FROM jobs WHERE user_id IS NULL)::int AS unowned_jobs,
      (SELECT count(*) FROM workflow_batches WHERE user_id IS NULL)::int AS unowned_workflows,
      (SELECT count(*) FROM platform_accounts WHERE platform_id='google' AND auth_mode='google' AND normalized_email IS NULL)::int AS unhashed_google_emails,
      (SELECT count(*) FROM (
        SELECT user_id, normalized_email FROM platform_accounts
        WHERE platform_id='google' AND auth_mode='google' AND normalized_email IS NOT NULL
        GROUP BY user_id, normalized_email HAVING count(*) > 1
      ) d)::int AS duplicate_google_emails,
      (SELECT count(*) FROM (
        SELECT user_id FROM platform_accounts
        WHERE platform_id='google' AND auth_mode='google' AND is_default
        GROUP BY user_id HAVING count(*) > 1
      ) d)::int AS duplicate_google_defaults,
      (SELECT count(*) FROM (
        SELECT run.value FROM recorder_snapshots s,
          LATERAL jsonb_each(COALESCE(s.payload->'runs','{}'::jsonb)) run
        WHERE run.value->>'ownerUserId' IS NULL
      ) d)::int AS unowned_runs
  `);
  const row=result.rows[0];console.log(JSON.stringify({preview:true,changesRolledBack:true,...row},null,2));
  if(Object.values(row).some(value=>Number(value)!==0))process.exitCode=2;
}finally{
  await client.query('ROLLBACK').catch(()=>{});
  await client.end();
}
