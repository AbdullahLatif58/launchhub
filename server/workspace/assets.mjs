import { statSync } from 'node:fs';
import { extname, join } from 'node:path';

const fail = (message) => { throw Object.assign(new Error(message), { status: 422 }); };
const assetIdPattern = /^asset_[a-zA-Z0-9-]{1,150}$/;

export function assetIdFrom(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return typeof value.assetId === 'string' ? value.assetId : typeof value.id === 'string' ? value.id : '';
}

export function hasAssetReference(value, assetId) {
  if (assetIdFrom(value) === assetId) return true;
  if (Array.isArray(value)) return value.some(item => hasAssetReference(item, assetId));
  if (value && typeof value === 'object') return Object.values(value).some(item => hasAssetReference(item, assetId));
  return false;
}

function safeAssetName(value) {
  const cleaned = String(value || 'upload').replaceAll('\\', '/').split('/').at(-1).replace(/[\r\n\u0000]/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned.slice(0, 240) : 'upload';
}

function matchesAcceptedType(field, asset) {
  const accepted = field.accept || field.acceptedTypes || field.mimeTypes || field.allowedTypes;
  if (!accepted) return true;
  const types = Array.isArray(accepted) ? accepted : String(accepted).split(',');
  const mime = String(asset.type || '').toLowerCase();
  const extension = extname(asset.name || '').toLowerCase();
  return types.some(raw => {
    const type = String(raw).trim().toLowerCase();
    if (!type) return false;
    if (type.startsWith('.')) return extension === type;
    if (type.endsWith('/*')) return mime.startsWith(type.slice(0, -1));
    return mime === type;
  });
}

/** Resolve a product's durable asset reference to a verified stored file record. */
export function resolveAssetReference(data, value, { directory, field, userId, allowAnyOwner = false } = {}) {
  const assetId = assetIdFrom(value);
  if (!assetIdPattern.test(assetId)) fail(`Choose a saved file for ${field?.label || 'this field'}.`);
  const asset = data?.assets?.[assetId];
  if (!asset) fail(`The saved file for ${field?.label || 'this field'} is missing. Upload it again.`);
  if (!allowAnyOwner && asset.ownerUserId && asset.ownerUserId !== userId) fail(`The saved file for ${field?.label || 'this field'} is unavailable to this account.`);

  let metadata;
  try { metadata = statSync(join(directory || '', 'assets', assetId)); }
  catch { fail(`The stored file for ${field?.label || 'this field'} is missing. Upload it again.`); }
  if (!metadata.isFile() || metadata.size <= 0) fail(`The stored file for ${field?.label || 'this field'} is not usable. Upload it again.`);
  if (metadata.size > 20_000_000) fail(`The stored file for ${field?.label || 'this field'} exceeds the 20 MB upload limit.`);
  if (field?.maxFileBytes && metadata.size > field.maxFileBytes) fail(`A file for ${field.label} exceeds ${field.maxFileBytes / 1000} KB.`);

  const resolved = {
    assetId,
    name: safeAssetName(asset.name),
    type: /^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(asset.type || '') ? asset.type : 'application/octet-stream',
    size: metadata.size,
  };
  if (!matchesAcceptedType(field || {}, resolved)) fail(`The saved file type is not accepted for ${field.label}.`);
  return resolved;
}
