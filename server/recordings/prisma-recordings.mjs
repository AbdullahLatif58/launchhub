import { createHash } from 'node:crypto';

export function computeChecksum(value) {
  return createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex');
}

function asDate(value, fallback = new Date()) {
  if (!value) return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function extractStepFields(step, index) {
  const actionType = String(step?.command ?? step?.action ?? step?.type ?? 'unknown');
  const target = String(step?.target ?? step?.selector ?? '');
  const selectors = Array.isArray(step?.targets)
    ? step.targets
    : Array.isArray(step?.selectors)
      ? step.selectors
      : target
        ? [target]
        : [];
  const value = step?.value === undefined || step?.value === null ? null : String(step.value);
  const timingMs = typeof step?.timingMs === 'number'
    ? Math.trunc(step.timingMs)
    : typeof step?.timestamp === 'number'
      ? Math.trunc(step.timestamp)
      : null;
  const checksum = computeChecksum(step);
  return {
    stepOrder: index + 1,
    actionType,
    target,
    selector: target || null,
    selectors,
    value,
    timingMs,
    checksum,
    metadata: step ?? {},
  };
}

export async function syncRecordingToPrisma(prisma, recipe) {
  if (!prisma || !recipe?.id) return null;
  const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
  const stepsChecksum = computeChecksum(steps);
  const now = new Date();
  const metadata = {
    fields: recipe.fields ?? [],
    warnings: recipe.warnings ?? [],
    authBlocks: recipe.authBlocks ?? [],
    attempt: recipe.attempt ?? null,
    lineStart: recipe.lineStart ?? null,
    lineEnd: recipe.lineEnd ?? null,
    recordingName: recipe.recordingName ?? null,
    bindingVersion: recipe.bindingVersion ?? null,
    fixedChoiceCount: recipe.fixedChoiceCount ?? null,
    compilerVersion: recipe.compilerVersion ?? null,
    candidateId: recipe.candidateId ?? null,
    patches: recipe.patches ?? null,
    success: recipe.success ?? null,
    seeded: recipe.seeded ?? null,
    submissionPlatform: recipe.submissionPlatform ?? null,
    freeSlots: recipe.freeSlots ?? null,
    freeSlotsMessage: recipe.freeSlotsMessage ?? null,
  };

  let validSourceId = null;
  if (recipe.sourceId) {
    const existingSource = await prisma.recordingSource.findUnique({
      where: { id: recipe.sourceId },
      select: { id: true },
    });
    if (existingSource) validSourceId = existingSource.id;
  }

  const existing = await prisma.recording.findUnique({
    where: { id: recipe.id },
    select: { id: true, stepsChecksum: true, stepCount: true },
  });

  await prisma.recording.upsert({
    where: { id: recipe.id },
    create: {
      id: recipe.id,
      name: String(recipe.name || recipe.id),
      origin: String(recipe.origin || ''),
      startUrl: String(recipe.startUrl || ''),
      sourceId: validSourceId,
      sourceHash: recipe.sourceHash ? String(recipe.sourceHash) : null,
      revision: Number(recipe.revision || 1),
      archived: Boolean(recipe.archived),
      stepsChecksum,
      stepCount: steps.length,
      metadata,
      createdAt: asDate(recipe.createdAt, now),
      updatedAt: asDate(recipe.updatedAt, now),
    },
    update: {
      name: String(recipe.name || recipe.id),
      origin: String(recipe.origin || ''),
      startUrl: String(recipe.startUrl || ''),
      sourceId: validSourceId,
      sourceHash: recipe.sourceHash ? String(recipe.sourceHash) : null,
      revision: Number(recipe.revision || 1),
      archived: Boolean(recipe.archived),
      stepsChecksum,
      stepCount: steps.length,
      metadata,
      updatedAt: asDate(recipe.updatedAt, now),
    },
  });

  // Idempotent step sync: only rewrite steps if checksum or count changed
  if (!existing || existing.stepsChecksum !== stepsChecksum || existing.stepCount !== steps.length) {
    for (let i = 0; i < steps.length; i++) {
      const fields = extractStepFields(steps[i], i);
      const stepId = `${recipe.id}:step:${fields.stepOrder}`;
      await prisma.recordingStep.upsert({
        where: { recordingId_stepOrder: { recordingId: recipe.id, stepOrder: fields.stepOrder } },
        create: { id: stepId, recordingId: recipe.id, ...fields },
        update: fields,
      });
    }
    if (existing && existing.stepCount > steps.length) {
      await prisma.recordingStep.deleteMany({
        where: { recordingId: recipe.id, stepOrder: { gt: steps.length } },
      });
    }
  }

  // Sync saved values
  if (recipe.savedValues && typeof recipe.savedValues === 'object') {
    const savedAt = recipe.valuesSavedAt ? asDate(recipe.valuesSavedAt, now) : null;
    for (const [fieldKey, value] of Object.entries(recipe.savedValues)) {
      const id = `${recipe.id}:val:${fieldKey}`;
      await prisma.savedValue.upsert({
        where: { recordingId_fieldKey: { recordingId: recipe.id, fieldKey } },
        create: { id, recordingId: recipe.id, fieldKey, value: value ?? null, savedAt },
        update: { value: value ?? null, savedAt },
      });
    }
  }

  return { id: recipe.id, stepsChecksum, stepCount: steps.length };
}

export async function syncRevisionToPrisma(prisma, recordingId, revisionEntry) {
  if (!prisma || !recordingId || !revisionEntry) return null;
  const revNum = Number(revisionEntry.revision || 1);
  const steps = Array.isArray(revisionEntry.steps) ? revisionEntry.steps : [];
  const stepsChecksum = computeChecksum(steps);
  const id = `${recordingId}:rev:${revNum}`;
  await prisma.recordingRevision.upsert({
    where: { recordingId_revision: { recordingId, revision: revNum } },
    create: {
      id,
      recordingId,
      revision: revNum,
      stepsChecksum,
      snapshot: revisionEntry,
      createdAt: asDate(revisionEntry.createdAt || revisionEntry.savedAt, new Date()),
    },
    update: {
      stepsChecksum,
      snapshot: revisionEntry,
    },
  });
  return id;
}

export async function migrateRecordingsToPrisma(prisma, storeData) {
  const sources = Object.values(storeData?.sources || {});
  const recipes = Object.values(storeData?.recipes || {});
  const runs = Object.values(storeData?.runs || {});
  const scenarios = Object.values(storeData?.scenarios || {});
  const revisionsRaw = storeData?.recipeVersions || {};

  // 1. Sources
  for (const src of sources) {
    if (!src?.id) continue;
    await prisma.recordingSource.upsert({
      where: { id: src.id },
      create: {
        id: src.id,
        name: src.name ?? null,
        origin: src.origin ?? null,
        sourceHash: src.hash ?? src.sourceHash ?? null,
        content: typeof src.raw === 'string' ? src.raw : typeof src.content === 'string' ? src.content : null,
        metadata: src,
        createdAt: asDate(src.createdAt, new Date()),
      },
      update: {
        name: src.name ?? null,
        origin: src.origin ?? null,
        sourceHash: src.hash ?? src.sourceHash ?? null,
        metadata: src,
      },
    });
  }

  // 2. Recordings, steps, savedValues
  const recipeIds = new Set();
  for (const recipe of recipes) {
    if (!recipe?.id) continue;
    recipeIds.add(recipe.id);
    await syncRecordingToPrisma(prisma, recipe);
  }

  // 3. Revisions
  for (const [key, entry] of Object.entries(revisionsRaw)) {
    const list = Array.isArray(entry) ? entry : [entry];
    for (const rev of list) {
      const recId = rev?.recipeId || rev?.id || key;
      if (!recipeIds.has(recId)) continue;
      await syncRevisionToPrisma(prisma, recId, rev);
    }
  }

  // 4. Scenarios
  for (const sc of scenarios) {
    if (!sc?.id) continue;
    await prisma.scenario.upsert({
      where: { id: sc.id },
      create: {
        id: sc.id,
        recordingId: sc.recordingId && recipeIds.has(sc.recordingId) ? sc.recordingId : null,
        name: String(sc.name || sc.id),
        description: String(sc.description || ''),
        steps: Array.isArray(sc.steps) ? sc.steps : [],
        metadata: sc,
      },
      update: {
        name: String(sc.name || sc.id),
        description: String(sc.description || ''),
        steps: Array.isArray(sc.steps) ? sc.steps : [],
        metadata: sc,
      },
    });
  }

  // 5. Historical runs
  for (const run of runs) {
    if (!run?.id) continue;
    const recId = run.recipeId && recipeIds.has(run.recipeId) ? run.recipeId : null;
    await prisma.recordingRun.upsert({
      where: { id: run.id },
      create: {
        id: run.id,
        recordingId: recId,
        recipeName: String(run.recipeName || ''),
        status: String(run.status || 'unknown'),
        cursor: Number(run.cursor || 0),
        stepCount: Number(run.stepCount || run.totalSteps || 0),
        skippedCount: Number(run.skippedCount || 0),
        snapshot: run,
        createdAt: asDate(run.createdAt, new Date()),
      },
      update: {
        status: String(run.status || 'unknown'),
        cursor: Number(run.cursor || 0),
        stepCount: Number(run.stepCount || run.totalSteps || 0),
        skippedCount: Number(run.skippedCount || 0),
        snapshot: run,
      },
    });
  }

  const verification = await verifyRecordingsInPrisma(prisma, storeData);
  await prisma.migrationCheckpoint.upsert({
    where: { id: 'recordings-prisma-v1' },
    create: { id: 'recordings-prisma-v1', recordCounts: verification },
    update: { completedAt: new Date(), recordCounts: verification },
  });
  return verification;
}

export async function verifyRecordingsInPrisma(prisma, storeData = null) {
  const [
    recordingCount,
    recordingSourceCount,
    stepCount,
    scenarioCount,
    runCount,
    revisionCount,
    savedValueCount,
    duplicates,
    noonLaunch,
  ] = await Promise.all([
    prisma.recording.count(),
    prisma.recordingSource.count(),
    prisma.recordingStep.count(),
    prisma.scenario.count(),
    prisma.recordingRun.count(),
    prisma.recordingRevision.count(),
    prisma.savedValue.count(),
    prisma.$queryRaw`
      SELECT recording_id, step_order, COUNT(*)::int AS cnt
      FROM recording_steps
      GROUP BY recording_id, step_order
      HAVING COUNT(*) > 1
    `,
    prisma.recording.findFirst({
      where: { origin: 'https://noonlaunch.com', archived: false },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    }),
  ]);

  const duplicateStepCount = Array.isArray(duplicates) ? duplicates.length : 0;
  const noonLaunchStepCount = noonLaunch ? noonLaunch.steps.length : 0;
  const noonLaunchChecksum = noonLaunch ? noonLaunch.stepsChecksum : null;

  if (duplicateStepCount > 0) {
    throw new Error(`Found ${duplicateStepCount} duplicate recording step(s) in Prisma.`);
  }
  if (noonLaunch && noonLaunchStepCount !== 27) {
    throw new Error(`NoonLaunch expected 27 steps in Prisma, got ${noonLaunchStepCount}.`);
  }
  if (storeData) {
    const storeNoon = Object.values(storeData.recipes || {}).find(
      (r) => r.origin === 'https://noonlaunch.com' && !r.archived,
    );
    if (storeNoon) {
      const expectedChecksum = computeChecksum(storeNoon.steps);
      if (noonLaunchChecksum !== expectedChecksum) {
        throw new Error('NoonLaunch checksum mismatch between store.json and Prisma.');
      }
    }
  }

  return {
    recordingCount,
    recordingSourceCount,
    stepCount,
    scenarioCount,
    runCount,
    revisionCount,
    savedValueCount,
    duplicateStepCount,
    noonLaunchStepCount,
    noonLaunchChecksum,
  };
}
