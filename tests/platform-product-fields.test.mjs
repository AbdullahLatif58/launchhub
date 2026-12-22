import test from 'node:test';
import assert from 'node:assert/strict';
import { CANONICAL_PRODUCT_FORM_FIELDS } from '../server/src/config/product-fields/index.mjs';
import {
  SIDEPROJECTORS_LISTING_PURPOSES,
  SIDEPROJECTORS_PROJECT_TYPES,
  TRYLAUNCH_LAUNCH_TYPES,
  productFormValues,
} from '../server/src/config/platform-product-fields/index.mjs';
import { configureSubmissionPlatform, submissionPlatforms } from '../server/platforms/adapters/sites/submission-platforms.mjs';
import { createPlatformAdapter } from '../server/platforms/adapters/registry.mjs';

const productField = key => CANONICAL_PRODUCT_FORM_FIELDS.find(field => field.key === key);
const platformSpec = id => submissionPlatforms.find(platform => platform.id === id);

function configuredRecipe(id) {
  const spec = platformSpec(id);
  const recipe = { id, name: spec.name, revision: 1 };
  configureSubmissionPlatform(recipe, spec);
  return recipe;
}

test('product form choices match the existing TryLaunch and SideProjectors recordings', () => {
  assert.deepEqual(productField('launchType').options.map(option => option.value), TRYLAUNCH_LAUNCH_TYPES);
  assert.deepEqual(productField('listingPurpose').options.map(option => option.value), SIDEPROJECTORS_LISTING_PURPOSES);
  assert.deepEqual(productField('projectType').options.map(option => option.value), SIDEPROJECTORS_PROJECT_TYPES);
  assert.deepEqual(platformSpec('trylaunch').fields.find(field => field.id === 'submissionType').options.map(option => option.value), TRYLAUNCH_LAUNCH_TYPES);
  assert.deepEqual(platformSpec('sideprojectors').fields.find(field => field.id === 'projectPurpose').options.map(option => option.value), SIDEPROJECTORS_LISTING_PURPOSES);
  assert.deepEqual(platformSpec('sideprojectors').fields.find(field => field.id === 'projectType').options.map(option => option.value), SIDEPROJECTORS_PROJECT_TYPES);
});

test('the canonical product form reuses the AlternativeTo LinkedIn URL and saves searchable market tags', () => {
  assert.equal(productField('socialLinkedIn').component, 'url');
  assert.match(productField('socialLinkedIn').help, /AlternativeTo.*LinkedIn/i);
  assert.equal(productField('markets').component, 'multiselect');
  assert.equal(productField('markets').searchable, true);
  assert.equal(productField('markets').allowCustom, true);
  assert.equal(productField('markets').maxItems, platformSpec('sideprojectors').fields.find(field => field.id === 'markets').maxItems);
  assert.deepEqual(productFormValues({ socialLinks: { linkedin: 'https://linkedin.com/company/launchhub' }, markets: 'Healthcare, Education' }), {
    socialLinks: { linkedin: 'https://linkedin.com/company/launchhub' },
    socialLinkedIn: 'https://linkedin.com/company/launchhub',
    markets: ['Healthcare', 'Education'],
  });
});

test('saved product values resolve to the recorded destination fields for all requested platforms', () => {
  const product = {
    id: 'product-one',
    name: 'LaunchHub Example',
    website: 'https://example.test',
    details: {
      tagline: 'Build and launch faster',
      description: 'A useful product description for supported directories.',
      socialLinks: { linkedin: 'https://linkedin.com/company/launchhub-example' },
      launchType: 'Community Launch',
      listingPurpose: SIDEPROJECTORS_LISTING_PURPOSES[0],
      projectType: 'SaaS Business',
      markets: ['Healthcare', 'Education'],
      makerHandle: 'launchhubmaker',
    },
  };

  const alternative = { id: 'alternative', name: 'AlternativeTo', origin: 'https://alternativeto.net', fields: [
    { id: 'f007', label: 'Social Links.10.url', target: 'id=socialLinks.10.url', type: 'url', required: true },
  ] };
  assert.equal(createPlatformAdapter(alternative).mapProduct(product).values.f007, product.details.socialLinks.linkedin);

  const trylaunch = createPlatformAdapter(configuredRecipe('trylaunch')).validateProduct(product);
  assert.equal(trylaunch.values.submissionType, product.details.launchType);
  assert.equal(trylaunch.missing.some(item => item.fieldKey === 'submissionType'), false);
  assert.equal(trylaunch.overridesRequired.some(item => item.fieldKey === 'submissionType'), false);

  const sideprojectors = createPlatformAdapter(configuredRecipe('sideprojectors')).validateProduct(product);
  assert.equal(sideprojectors.values.projectPurpose, product.details.listingPurpose);
  assert.equal(sideprojectors.values.projectType, product.details.projectType);
  assert.deepEqual(sideprojectors.values.markets, product.details.markets);
  assert.equal(sideprojectors.missing.some(item => ['projectPurpose', 'projectType', 'markets'].includes(item.fieldKey)), false);

  const tinylaunch = createPlatformAdapter(configuredRecipe('tinylaunch')).validateProduct(product);
  assert.equal(tinylaunch.values.handle, product.details.makerHandle);
  assert.equal(tinylaunch.optionalOverrides.some(item => item.fieldKey === 'handle'), false);

  const legacy = createPlatformAdapter(configuredRecipe('sideprojectors')).mapProduct({
    ...product,
    details: { ...product.details, listingPurpose: undefined, projectPurpose: SIDEPROJECTORS_LISTING_PURPOSES[1] },
  });
  assert.equal(legacy.values.projectPurpose, SIDEPROJECTORS_LISTING_PURPOSES[1]);
});

test('optional TinyLaunch maker handle does not make product validation fail', () => {
  const product = { name: 'Example', website: 'https://example.test', details: { name: 'Example', website: 'https://example.test' } };
  const validation = createPlatformAdapter(configuredRecipe('tinylaunch')).validateProduct(product);
  assert.equal(validation.missing.some(item => item.fieldKey === 'handle'), false);
  assert.equal(validation.overridesRequired.some(item => item.fieldKey === 'handle'), false);
});
