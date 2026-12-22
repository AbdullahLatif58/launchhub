import nextEnv from '@next/env';
import { readFile, writeFile, rename, chmod } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPrisma, disconnectPrisma, isPostgresConfigured } from '../../server/db/prisma.mjs';
import { computeChecksum, verifyRecordingsInPrisma } from '../../server/recordings/prisma-recordings.mjs';
import { isSyntheticPlatformRecipe } from '../../server/platforms/is-synthetic.mjs';
import { cleanProductName, normalizeProductName, normalizeProductWebsite } from '../../server/workspace/normalize.mjs';

const root = resolve(join(fileURLToPath(import.meta.url), '../../..'));
nextEnv.loadEnvConfig(join(root, 'server'));

if (!isPostgresConfigured()) {
  throw new Error('RWLA_DATABASE_URL is required.');
}

const prisma = await getPrisma();

async function getCounts() {
  const [
    users,
    platformAccounts,
    products,
    campaigns,
    jobs,
    workflowBatches,
    workflowExecutions,
    queueControls,
    recordings,
    recordingSources,
    recordingSteps,
    recordingRuns,
    revisions,
    savedValues,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.platformAccount.count(),
    prisma.product.count(),
    prisma.campaign.count(),
    prisma.workspaceJob.count(),
    prisma.workflowBatch.count(),
    prisma.workflowExecution.count(),
    prisma.queueControl.count(),
    prisma.recording.count(),
    prisma.recordingSource.count(),
    prisma.recordingStep.count(),
    prisma.recordingRun.count(),
    prisma.recordingRevision.count(),
    prisma.savedValue.count(),
  ]);
  return {
    users,
    platformAccounts,
    products,
    campaigns,
    jobs,
    workflowBatches,
    workflowExecutions,
    queueControls,
    recordings,
    recordingSources,
    recordingSteps,
    recordingRuns,
    revisions,
    savedValues,
  };
}

try {
  const before = await getCounts();
  const snapshotRow = await prisma.recorderSnapshot.findUnique({ where: { id: 'launchhub' } });
  if (!snapshotRow?.payload) throw new Error('recorderSnapshot launchhub missing');
  const snapshot = structuredClone(snapshotRow.payload);

  const storePath = join(root, 'data', 'store.json');
  const storeJson = JSON.parse(await readFile(storePath, 'utf8'));

  // Verify NoonLaunch pre-cleanup checksum
  const noonBefore = Object.values(snapshot.recipes || {}).find(
    (r) => r.origin === 'https://noonlaunch.com' && !r.archived,
  );
  const noonExpectedChecksum = '8fd26cc44b8d8e8dc46e3beba064d8e4785dda5a60104d87bfc8f4d208626013';
  if (!noonBefore || noonBefore.steps?.length !== 27 || computeChecksum(noonBefore.steps) !== noonExpectedChecksum) {
    throw new Error('NoonLaunch pre-cleanup checksum mismatch');
  }

  // Restore CurateClick from store.json into snapshot if missing
  const curateId = 'recipe_37f2e16e-2729-4d57-a4df-8e441107abc2';
  if (!snapshot.recipes[curateId] && storeJson.recipes?.[curateId] && !storeJson.recipes[curateId].archived) {
    snapshot.recipes[curateId] = structuredClone(storeJson.recipes[curateId]);
    if (storeJson.recipes[curateId].sourceId && storeJson.sources?.[storeJson.recipes[curateId].sourceId]) {
      snapshot.sources[storeJson.recipes[curateId].sourceId] ||= structuredClone(
        storeJson.sources[storeJson.recipes[curateId].sourceId],
      );
    }
  }

  // Audit synthetic recordings in Prisma & snapshot
  const allRecordings = await prisma.recording.findMany({
    select: { id: true, name: true, origin: true, sourceId: true, metadata: true },
  });
  const syntheticIds = new Set([
    ...allRecordings.filter(isSyntheticPlatformRecipe).map((r) => r.id),
    ...Object.values(snapshot.recipes || {}).filter(isSyntheticPlatformRecipe).map((r) => r.id),
  ]);

  const syntheticRunIds = new Set(['old-active', 'old-finished', 'old', 'live', 'test']);
  for (const run of Object.values(snapshot.runs || {})) {
    if (syntheticIds.has(run.recipeId) || syntheticRunIds.has(run.id)) {
      syntheticRunIds.add(run.id);
    }
  }

  const exclusiveSourceIds = [];
  for (const rec of allRecordings.filter((r) => syntheticIds.has(r.id))) {
    if (!rec.sourceId) continue;
    const otherRefs = allRecordings.filter((r) => !syntheticIds.has(r.id) && r.sourceId === rec.sourceId);
    if (otherRefs.length === 0) exclusiveSourceIds.push(rec.sourceId);
  }

  // Clean snapshot recipes, runs, revisions
  for (const id of syntheticIds) delete snapshot.recipes[id];
  for (const id of syntheticRunIds) delete snapshot.runs[id];
  for (const [key, rev] of Object.entries(snapshot.recipeVersions || {})) {
    const recId = rev?.recipeId || rev?.id || key.split(':')[0];
    if (syntheticIds.has(recId)) delete snapshot.recipeVersions[key];
  }
  for (const srcId of exclusiveSourceIds) delete snapshot.sources[srcId];

  // Normalize auth metadata on retained snapshot recipes without touching steps!
  for (const recipe of Object.values(snapshot.recipes || {})) {
    if (recipe.archived) continue;
    let host = '';
    try { host = new URL(recipe.origin || recipe.startUrl).hostname.replace(/^www\./, '').toLowerCase(); } catch {}
    if (host === 'aipulse.fyi') {
      recipe.signinRequired = false;
      recipe.signinMethods = ['session'];
    } else if (host === 'alternativeto.net') {
      recipe.signinRequired = true;
      recipe.signinMethods = ['session'];
    } else if (['findasaas.com', 'openhunts.com'].includes(host)) {
      recipe.signinRequired = true;
      recipe.signinMethods = ['google', 'email-password'];
    } else if ([
      'betterlaunch.co',
      'curateclick.com',
      'directree.io',
      'noonlaunch.com',
      'nxgntools.com',
      'shipgrowth.dev',
      'sideprojectors.com',
      'tinystartups.com',
      'tinylaunch.com',
      'trylaunch.ai',
      'tools.launchllama.co',
    ].includes(host)) {
      recipe.signinRequired = true;
      recipe.signinMethods = ['google'];
    }
  }

  // Execute all PostgreSQL updates transactionally
  await prisma.$transaction(async (tx) => {
    // 1. Backfill product normalization and ownership
    const products = await tx.product.findMany({ orderBy: { createdAt: 'asc' } });
    const ownerMap = {
      '553a831f-e6bf-441d-ac83-04420de945c9': '5bd1e644-82aa-42dd-be03-d8da5169677e',
      '83c3479e-fe9a-4fd2-bc7e-27a28c60d0a0': 'd7dbfebf-e44e-4ab7-b83a-2b1fb461fb3b',
    };
    for (const p of products) {
      const display = cleanProductName(p.name) || p.name;
      const normName = normalizeProductName(display);
      const web = normalizeProductWebsite(p.website);
      const userId = p.userId || ownerMap[p.id] || null;
      await tx.product.update({
        where: { id: p.id },
        data: {
          userId,
          name: display,
          normalizedName: normName,
          website: web.display,
          normalizedWebsite: web.normalized,
        },
      });
    }

    // 2. Delete synthetic test runs & recordings
    await tx.recordingRun.deleteMany({
      where: {
        OR: [
          { id: { in: [...syntheticRunIds] } },
          { recordingId: { in: [...syntheticIds] } },
        ],
      },
    });
    await tx.scenario.deleteMany({ where: { recordingId: { in: [...syntheticIds] } } });
    await tx.recording.deleteMany({ where: { id: { in: [...syntheticIds] } } });
    if (exclusiveSourceIds.length) {
      await tx.recordingSource.deleteMany({
        where: { id: { in: exclusiveSourceIds }, recordings: { none: {} } },
      });
    }

    // 3. Reset stale running queue_controls with 0 active/queued jobs
    const controls = await tx.queueControl.findMany({ where: { status: 'running' } });
    for (const qc of controls) {
      const pendingCount = await tx.workspaceJob.count({
        where: { userId: qc.userId, status: { in: ['queued', 'active', 'dispatching'] } },
      });
      if (pendingCount === 0) {
        await tx.queueControl.update({
          where: { userId: qc.userId },
          data: { status: 'paused', updatedAt: new Date() },
        });
      }
    }

    // 4. Update authoritative snapshot
    await tx.recorderSnapshot.update({
      where: { id: 'launchhub' },
      data: { payload: snapshot },
    });
  });

  // Update store.json cleanly as well
  for (const id of syntheticIds) delete storeJson.recipes[id];
  for (const id of syntheticRunIds) delete storeJson.runs[id];
  for (const srcId of exclusiveSourceIds) delete storeJson.sources[srcId];
  const tmpStore = `${storePath}.clean-next`;
  await writeFile(tmpStore, JSON.stringify(storeJson, null, 2), { mode: 0o600 });
  await chmod(tmpStore, 0o600);
  await rename(tmpStore, storePath);

  const after = await getCounts();
  const verification = await verifyRecordingsInPrisma(prisma, snapshot);

  console.log(JSON.stringify({
    ok: true,
    removedRecordings: [...syntheticIds],
    removedRuns: [...syntheticRunIds],
    removedSources: exclusiveSourceIds,
    before,
    after,
    verification,
  }, null, 2));
} finally {
  await disconnectPrisma();
}
