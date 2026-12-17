const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeGoogleEmail(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function isValidEmail(value) {
  const normalized = normalizeGoogleEmail(value);
  return Boolean(normalized && normalized.length <= 320 && EMAIL_PATTERN.test(normalized));
}

export function cleanProductName(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeProductName(value) {
  return cleanProductName(value).toLowerCase();
}

/**
 * Policy for website URL uniqueness:
 * - Only http:// and https:// URLs without embedded credentials are allowed.
 * - Scheme http:// and https:// are treated as equivalent for uniqueness.
 * - Hostname is lowercased and leading "www." is stripped.
 * - Default ports (:80 for http, :443 for https) are stripped.
 * - Equivalent trailing slashes on the path are normalized (/app/ -> /app, / -> "").
 * - URL fragments (#...) are ignored for uniqueness.
 * - Meaningful path segments and query parameters are preserved.
 */
export function normalizeProductWebsite(raw) {
  const display = typeof raw === 'string' ? raw.trim() : '';
  if (!display) return { display: '', normalized: '', valid: true };
  let parsed;
  try {
    parsed = new URL(display);
  } catch {
    return { display, normalized: '', valid: false };
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return { display, normalized: '', valid: false };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let port = parsed.port;
  if ((parsed.protocol === 'http:' && port === '80') || (parsed.protocol === 'https:' && port === '443')) {
    port = '';
  }
  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname === '/') pathname = '';
  const params = new URLSearchParams(parsed.search);
  params.sort();
  const query = params.toString();
  const normalized = `https://${hostname}${port ? `:${port}` : ''}${pathname}${query ? `?${query}` : ''}`;
  return { display, normalized, valid: true };
}
