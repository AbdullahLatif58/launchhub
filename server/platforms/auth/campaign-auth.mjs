const preferences = new Set(['already_logged_in','login_first','signup_first','auto_detect']);
const preferenceModes = Object.freeze({
  already_logged_in:'login',
  login_first:'login',
  signup_first:'signup',
  auto_detect:'auto',
});

export function platformSupportsGoogle(recipe) {
  if (!recipe || recipe.signinRequired === false) return false;
  if ((recipe.signinMethods || []).includes('google')) return true;
  return Boolean((recipe.steps || []).some(step =>
    step?.auth?.google || step?.auth?.provider === 'google' || step?.auth?.method === 'google' ||
    step?.authBlockId || step?.op === 'auth' || step?.siteAction === 'platform-auth'));
}

export function normalizeCampaignAuth(value = {}, {requireEmail = true} = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('Choose the campaign authentication settings.'),{status:422});
  const googleEmail = typeof value.googleEmail === 'string' ? value.googleEmail.trim().toLowerCase() : '';
  if (googleEmail.length > 320 || (googleEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(googleEmail))) {
    throw Object.assign(new Error('Enter a valid Google account email.'),{status:422});
  }
  if (requireEmail && !googleEmail) throw Object.assign(new Error('Enter your Google account email once to run this campaign.'),{status:422});
  const preference = value.preference || value.authPreference || 'auto_detect';
  if (!preferences.has(preference)) throw Object.assign(new Error('Choose Already Logged In, Login First, Signup First, or Auto Detect.'),{status:422});
  const rawOverrides = value.overrides || value.platformOverrides || {};
  if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) throw Object.assign(new Error('Platform authentication overrides must be a map.'),{status:422});
  const overrides = Object.create(null);
  for (const [platformId, mode] of Object.entries(rawOverrides)) {
    if (!/^[a-zA-Z0-9_-]{1,160}$/.test(platformId) || !preferences.has(mode)) throw Object.assign(new Error('A platform authentication override is invalid.'),{status:422});
    overrides[platformId] = mode;
  }
  return {googleEmail,preference,overrides};
}

export function campaignSigninForPlatform(recipe, authentication, platformId = recipe?.id) {
  if (recipe?.signinRequired === false) return {mode:'session',alreadyLoggedIn:true,method:'existing',email:''};
  if (!platformSupportsGoogle(recipe)) throw Object.assign(new Error(`${recipe?.name || 'This platform'} needs an account configured under Settings → Platform Accounts.`),{status:422});
  if (!authentication?.googleEmail) throw Object.assign(new Error('Enter your Google account email once to run this campaign.'),{status:422});
  const preference = authentication.overrides?.[platformId] || authentication.preference || 'auto_detect';
  if (!preferences.has(preference)) throw Object.assign(new Error('A platform authentication preference is invalid.'),{status:422});
  return {
    mode:preferenceModes[preference],
    alreadyLoggedIn:false,
    method:'google',
    email:authentication.googleEmail,
    authPreference:preference,
    firstTime:preference==='signup_first',
  };
}

export const campaignAuthPreferences = Object.freeze([...preferences]);
