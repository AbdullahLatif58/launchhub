// Shared product-level values used by the saved-product form and the platform
// recordings. Keep platform choices in one place so validation and playback
// receive the exact labels supported by each recording.
export const TRYLAUNCH_LAUNCH_TYPES = Object.freeze([
  'Founder Launch',
  'Community Launch',
]);

export const SIDEPROJECTORS_LISTING_PURPOSES = Object.freeze([
  'I want to promote / showcase my project',
  'I’m seeking a co-founder / collaborator',
  'I’d like to sell my project',
]);

export const SIDEPROJECTORS_PROJECT_TYPES = Object.freeze([
  'SaaS Business',
  'E-Commerce Store',
  'Blog',
  'Website / Web Application',
  'Mobile App',
  'Desktop App',
  'Browser extension / Plugin',
  'Game',
  'Domain Name',
  'Other',
]);

export function productFormValues(details = {}) {
  const values = details && typeof details === 'object' && !Array.isArray(details)
    ? { ...details }
    : {};
  const useLegacy = (key, value) => {
    if (values[key] === undefined && value !== undefined) values[key] = value;
  };

  useLegacy('socialLinkedIn', values.socialLinks?.linkedin);
  useLegacy('launchType', values.submissionType);
  useLegacy('listingPurpose', values.projectPurpose);
  useLegacy('makerHandle', values.handle);
  if (typeof values.markets === 'string') {
    values.markets = values.markets.split(',').map(value => value.trim()).filter(Boolean);
  }
  return values;
}
