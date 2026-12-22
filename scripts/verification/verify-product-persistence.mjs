import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import nextEnv from '@next/env';
import { createAdapterRegistry } from '../../server/platforms/adapters/registry.mjs';
import { getPrisma, disconnectPrisma, isPostgresConfigured } from '../../server/db/prisma.mjs';
import { PrismaWorkspaceDatabase } from '../../server/workspace/prisma-database.mjs';
import { CANONICAL_PRODUCT_FIELD_REGISTRY } from '../../server/src/config/product-fields/index.mjs';

nextEnv.loadEnvConfig(join(process.cwd(), 'server'));
if (!isPostgresConfigured()) throw new Error('RWLA_DATABASE_URL is required for PostgreSQL product persistence verification.');

const prisma = await getPrisma();
const workspace = new PrismaWorkspaceDatabase(prisma);
const suffix = randomUUID();
const productId = `persistence-check-${suffix}`;
const productName = `LaunchHub Persistence Check ${suffix}`;
const website = `https://persistence-${suffix}.example.invalid`;
const details = {
  name: productName,
  website,
  tagline: 'Product persistence regression fixture',
  shortDescription: 'A short summary for canonical product persistence.',
  longDescription: 'A longer description used to verify PostgreSQL JSONB product persistence and platform mapping.',
  email: 'persistence@example.invalid',
  category: ['developer_tools', 'analytics'],
  tags: ['saas', 'automation', 'developer-tools'],
  platformTypes: ['web', 'mobile'],
  markets: ['Technology'],
  pricingModel: 'free',
  price: '$12/mo',
  freePlan: true,
  freeTrial: true,
  targetUsers: 'SaaS founders',
  languages: ['en', 'ur'],
  techStack: ['typescript', 'nextjs', 'postgresql'],
  features: ['Automated launch workflows'],
  benefits: ['Less repetitive work'],
  useCases: ['Launch directory listings'],
  logo: { assetId: `asset-logo-${suffix}`, name: 'logo.png', type: 'image/png', size: 12 },
  cover: { assetId: `asset-cover-${suffix}`, name: 'cover.png', type: 'image/png', size: 12 },
  screenshots: [{ assetId: `asset-screen-${suffix}`, name: 'screen.png', type: 'image/png', size: 12 }],
  demoVideo: 'https://video.example.invalid/demo',
  twitter: 'https://x.com/persistence-check',
  socialLinkedIn: 'https://linkedin.com/company/persistence-check',
  facebook: 'https://facebook.com/persistence-check',
  instagram: 'https://instagram.com/persistence-check',
  youtube: 'https://youtube.com/@persistence-check',
  github: 'https://github.com/persistence-check',
  socialLinks: {
    linkedin: 'https://linkedin.com/company/persistence-check',
    twitter: 'https://x.com/persistence-check',
  },
  metaTitle: 'LaunchHub persistence check',
  metaDescription: 'A temporary fixture for verifying saved canonical product fields.',
};

let created = false;
try {
  for (const field of CANONICAL_PRODUCT_FIELD_REGISTRY) {
    assert.ok(Object.hasOwn(details, field.key), `fixture must cover canonical field ${field.key}`);
  }
  const body = { name: productName, website, details };
  const saved = await workspace.saveProduct(body, productId, null);
  created = true;
  assert.deepEqual(saved.details, details, 'create response preserves every canonical product field');

  const loaded = await workspace.getProduct(productId, null);
  assert.deepEqual(loaded.details, details, 'PostgreSQL JSONB reload preserves every canonical product field');

  const editedDetails = { ...details, name: `${productName} edited`, tagline: 'Edited persistence regression fixture' };
  const edited = await workspace.saveProduct({ name: editedDetails.name, website, details: editedDetails }, productId, null);
  assert.deepEqual(edited.details, editedDetails, 'edit response preserves canonical product fields');
  const reloaded = await workspace.getProduct(productId, null);
  assert.deepEqual(reloaded.details, editedDetails, 'edited canonical product fields survive a second PostgreSQL reload');

  const snapshot = await prisma.recorderSnapshot.findUnique({ where: { id: 'launchhub' }, select: { payload: true } });
  assert.ok(snapshot?.payload?.recipes, 'the existing recording snapshot remains available');
  const adapters = createAdapterRegistry(snapshot.payload.recipes);
  const mapped = [...adapters.values()].map(adapter => ({
    name: adapter.name,
    result: adapter.mapProduct(reloaded),
  }));
  const findasaas = mapped.find(item => item.name === 'FindASaaS');
  assert.ok(findasaas, 'FindASaaS adapter is active');
  assert.deepEqual(
    ['findasaas_tag_1', 'findasaas_tag_2', 'findasaas_tag_3'].map(key => findasaas.result.values[key]),
    details.tags,
    'FindASaaS receives all three canonical tags from the reloaded product',
  );
  const directree = mapped.find(item => item.name === 'Directree');
  assert.ok(directree, 'Directree adapter is active');
  assert.ok(Object.values(directree.result.values).includes(website), 'Directree receives the canonical Website URL');

  await workspace.deleteProduct(productId, null);
  created = false;
  assert.equal(await prisma.product.findUnique({ where: { id: productId }, select: { id: true } }), null, 'temporary fixture is removed');
  console.log(JSON.stringify({
    ok: true,
    database: 'RWLA PostgreSQL',
    canonicalFieldsRoundTripped: CANONICAL_PRODUCT_FIELD_REGISTRY.length,
    createReloadEditReload: 'passed',
    activePlatformsMapped: mapped.length,
    findASaaSTags: '3 distinct canonical tags mapped',
    directreeWebsite: 'canonical Website URL mapped',
    temporaryProductRemoved: true,
    queueAndRecordingRowsTouched: false,
  }, null, 2));
} finally {
  if (created) await workspace.deleteProduct(productId, null).catch(() => {});
  await disconnectPrisma();
}
