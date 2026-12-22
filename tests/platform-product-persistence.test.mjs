import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaWorkspaceDatabase } from '../server/workspace/prisma-database.mjs';

function matches(row, where = {}) {
  if (where.AND && !where.AND.every(clause => matches(row, clause))) return false;
  if (where.OR && !where.OR.some(clause => matches(row, clause))) return false;
  for (const [key, expected] of Object.entries(where)) {
    if (key === 'AND' || key === 'OR') continue;
    if (expected && typeof expected === 'object' && Object.hasOwn(expected, 'not')) {
      if (row[key] === expected.not) return false;
    } else if (row[key] !== expected) return false;
  }
  return true;
}

function fakePrisma() {
  const rows = new Map();
  const prisma = {
    product: {
      findUnique: async ({ where }) => rows.get(where.id) || null,
      findFirst: async ({ where }) => [...rows.values()].find(row => matches(row, where)) || null,
      findMany: async ({ where = {}, take = 100, skip = 0 }) => [...rows.values()].filter(row => matches(row, where)).slice(skip, skip + take),
      count: async ({ where = {} }) => [...rows.values()].filter(row => matches(row, where)).length,
      upsert: async ({ where, create, update }) => {
        const row = rows.has(where.id) ? { ...rows.get(where.id), ...update } : { ...create };
        rows.set(where.id, row);
        return row;
      },
    },
    $queryRaw: async () => [],
    $transaction: async operation => operation(prisma),
  };
  return prisma;
}

test('Prisma product JSON details persist through edits and stay isolated by user', async () => {
  const prisma = fakePrisma();
  const database = new PrismaWorkspaceDatabase(prisma);
  const productA = await database.saveProduct({
    name: 'User A Product',
    website: 'https://user-a.example',
    details: {
      launchType: 'Founder Launch',
      listingPurpose: 'I want to promote / showcase my project',
      projectType: 'SaaS Business',
      markets: ['Healthcare'],
      makerHandle: 'maker-a',
    },
  }, undefined, 'user-a');
  const productA2 = await database.saveProduct({
    name: 'User A Second Product',
    website: 'https://user-a-second.example',
    details: { launchType: 'Community Launch' },
  }, undefined, 'user-a');
  const productB = await database.saveProduct({
    name: 'User B Product',
    website: 'https://user-b.example',
    details: { listingPurpose: 'I’d like to sell my project' },
  }, undefined, 'user-b');

  const editedA = await database.saveProduct({
    name: productA.name,
    website: productA.website,
    details: { ...productA.details, launchType: 'Community Launch', markets: ['Healthcare', 'Education'] },
  }, productA.id, 'user-a');
  assert.deepEqual({ ...editedA.details }, {
    name: productA.name,
    website: productA.website,
    launchType: 'Community Launch',
    listingPurpose: 'I want to promote / showcase my project',
    projectType: 'SaaS Business',
    markets: ['Healthcare', 'Education'],
    makerHandle: 'maker-a',
  });
  assert.deepEqual({ ...(await database.getProduct(productA.id, 'user-a')).details }, { ...editedA.details });
  assert.deepEqual((await database.listProducts(new URL('http://localhost/api/workspace/products'), 'user-a')).items.map(item => item.id).sort(), [productA.id, productA2.id].sort());
  assert.deepEqual((await database.listProducts(new URL('http://localhost/api/workspace/products'), 'user-b')).items.map(item => item.id), [productB.id]);
  await assert.rejects(database.getProduct(productA.id, 'user-b'), error => error.status === 404);
  await assert.rejects(database.saveProduct({ name: 'Wrong owner edit', website: 'https://wrong-owner.example', details: {} }, productA.id, 'user-b'), error => error.status === 404);
});
