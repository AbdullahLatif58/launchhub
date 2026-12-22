import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';

async function appFor(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'launchhub-integration-'));
  const app = await createApp({ dataDir: directory, seed: false, ...options });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.store.settled();
    app.server.closeAllConnections();
    await new Promise(resolve => app.server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const request = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-LaunchHub': '1', 'X-LaunchHub-Operator': app.operatorToken },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, data: await res.json() };
  };
  const save = async source => {
    const result = await request('/api/recordings', { name: 'Integration recording', source });
    assert.equal(result.status, 201, JSON.stringify(result.data));
    return result.data.recipes;
  };
  return { ...app, request, save };
}

test('server seeds exact immutable source and every recorded attempt from the real supplied file', async t => {
  const app = await appFor(t, { seed: true });
  const source = await readFile(new URL('../recordings/archive/source.uiv.txt', import.meta.url), 'utf8');
  const additionalSource = await readFile(new URL('../recordings/archive/additional-sites.uiv.txt', import.meta.url), 'utf8');
  const newSource = await readFile(new URL('../recordings/archive/new-sites.uiv.txt', import.meta.url), 'utf8');
  const newHash = createHash('sha256').update(newSource).digest('hex');
  const hash = createHash('sha256').update(source).digest('hex');
  const additionalHash = createHash('sha256').update(additionalSource).digest('hex');
  const state = await app.request('/api/state');
  assert.equal(state.status, 200);
  assert.equal(state.data.recipes.length, 18);
  const allRecipes = await Promise.all(state.data.recipes.map(async summary => (await app.request(`/api/recordings/${summary.id}`)).data));
  const recipes = allRecipes.filter(recipe => recipe.sourceHash === hash);
  assert.equal(recipes.reduce((sum, recipe) => sum + recipe.steps.length, 0), 214);
  assert.equal(new Set(recipes.map(recipe => recipe.id)).size, 5);
  for (const recipe of recipes) {
    assert.equal(recipe.source, source);
    assert.equal(recipe.normalizedSource, source);
    assert.equal(recipe.sourceHash, hash);
    assert.equal(recipe.audit.length, 261);
    assert.equal(recipe.actionCount, 214);
    assert.deepEqual(recipe.savedValues, {});
  }
  const additional = allRecipes.filter(recipe => recipe.sourceHash === additionalHash);
  assert.equal(additional.length, 1);
  assert.equal(additional.reduce((sum, recipe) => sum + recipe.steps.length, 0), 86);
  for (const recipe of additional) {
    assert.equal(recipe.source, additionalSource);
    assert.equal(recipe.actionCount, 130);
    assert.deepEqual(recipe.savedValues, {});
    assert.ok(recipe.fields.every(field => field.required));
  }
    const added = allRecipes.filter(recipe => recipe.sourceHash === newHash);
  assert.equal(added.length, 1);
  assert.equal(added.reduce((sum, recipe) => sum + recipe.steps.length, 0), 25);
  assert.deepEqual(new Set(added.map(recipe=>new URL(recipe.origin).hostname)), new Set(['www.aipulse.fyi']));
  const archivedFind=Object.values(app.store.data.recipes).find(r=>r.archived&&r.origin==='https://findasaas.com');
  assert.equal(archivedFind.steps.length,35);
  assert.equal(archivedFind.sourceHash,newHash);
  assert.equal(app.store.data.sources[archivedFind.sourceId].source,newSource);
  assert.deepEqual(archivedFind.steps.filter(step=>step.op==='switchTab').map(step=>step.tabIndex),[-1]);
  for(const recipe of added){assert.equal(recipe.source,newSource);assert.deepEqual(recipe.savedValues,{});}
  assert.equal(Object.keys(app.store.data.sources).length, 14);
  const alternative = additional.find(recipe => recipe.origin === 'https://alternativeto.net');
  assert.equal(alternative.fields.length, 7);
  assert.deepEqual(alternative.steps.filter(step => step.op === 'switchTab').map(step => step.tabIndex), [1, 0]);
  const missing = await app.request('/api/runs', { recipeId: alternative.id, values: {} });
  assert.equal(missing.status, 422);
  assert.equal(missing.data.details.fields.length, 7);
});

test('server preserves fixed multiselect choices and requests no client override', async t => {
  const app = await appFor(t);
  const [recipe] = await app.save("uiv.goto('https://second-site.example/submit');\nuiv.page.selectOption('id=platforms', ['Mac', 'Windows']);\nuiv.page.click('id=submit');");
  assert.equal(recipe.fields.length, 0);
  const result = await app.request('/api/runs', { recipeId: recipe.id, values: { f001: ['Linux', 'Web'] } });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.deepEqual(result.data.run.values, {});
  assert.deepEqual(result.data.run.steps[1].value, ['Mac', 'Windows']);
  assert.equal(result.data.run.steps[1].fieldId, undefined);
});

test('a ready run contains a value for every bound step, including optional empty controls', async t => {
  const app = await appFor(t);
  const [recipe] = await app.save([
    "uiv.goto('https://example.com/submit');",
    "uiv.page.fill('id=name', 'Sample');",
    "uiv.page.fill('id=terms', 'on');",
    "uiv.page.selectOption('id=features', ['One', 'Two']);",
    "uiv.page.fill('id=logo', 'C:\\\\fakepath\\\\sample.png');"
  ].join('\n'));
  const patched = await app.request(`/api/recordings/${recipe.id}`, { fields: recipe.fields.map(field => ({ id: field.id, required: false })) }, 'PATCH');
  assert.equal(patched.status, 200);
  const result = await app.request('/api/runs', { recipeId: recipe.id, values: {} });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  for (const step of result.data.run.steps.filter(step => step.fieldId)) assert.ok(Object.hasOwn(result.data.run.values, step.fieldId));
  assert.deepEqual(Object.values(result.data.run.values), ['', []]);
});

test('two recorded local origins sharing a hostname remain separate recipes and keep all steps', async t => {
  const app = await appFor(t);
  const recipes = await app.save([
    "uiv.goto('http://127.0.0.1:3911/form');",
    "uiv.page.fill('id=name', 'A');",
    "uiv.goto('http://127.0.0.1:3912/form');",
    "uiv.page.fill('id=name', 'B');"
  ].join('\n'));
  assert.equal(recipes.length, 2);
  assert.equal(new Set(recipes.map(recipe => recipe.id)).size, 2);
  assert.equal(new Set(recipes.map(recipe => recipe.candidateId)).size, 2);
  assert.equal(new Set(recipes.map(recipe => recipe.origin)).size, 2);
  assert.equal(recipes.reduce((sum, recipe) => sum + recipe.steps.length, 0), 4);
});

test('adding a new recording does not inherit the previous recording’s supplied form data', async t => {
  const app = await appFor(t);
  const [first] = await app.save("uiv.goto('https://first.example/');\nuiv.page.fill('id=name','First sample');");
  const [second] = await app.save("uiv.goto('https://second.example/');\nuiv.page.fill('id=name','Second sample');");
  assert.equal(first.fields[0].id, second.fields[0].id);
  const firstSavedValue=first.savedValues.f001,secondSavedValue=second.savedValues.f001;
  const a = await app.request('/api/runs', { recipeId: first.id, values: { f001: 'First user data' } });
  const b = await app.request('/api/runs', { recipeId: second.id, values: { f001: 'Second user data' } });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal((await app.request(`/api/runs/${a.data.run.id}`)).data.values.f001, 'First user data');
  assert.equal((await app.request(`/api/recordings/${first.id}`)).data.savedValues.f001, firstSavedValue);
  assert.equal((await app.request(`/api/recordings/${second.id}`)).data.savedValues.f001, secondSavedValue);
});

test('a partially supported recording never creates a partial saved recipe or source', async t => {
  const app = await appFor(t);
  const result = await app.request('/api/recordings', { source: "uiv.goto('https://example.com/');\nuiv.page.fill('id=name','A');\nuiv.ocr.findText('Submit');" });
  assert.equal(result.status, 422);
  assert.equal(result.data.details[0].line, 3);
  assert.equal(Object.keys(app.store.data.sources).length, 0);
  assert.equal(Object.keys(app.store.data.recipes).length, 0);
});
