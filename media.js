/*
  MediaAsset API
  Supports saving exported assets (e.g., trimmed video) as private media assets for the current user.

  MediaAsset fields:
  - createdBy: Pointer<_User>
  - kind: String (e.g. "video")
  - status: String (e.g. "ready")
  - file: File
  - mimeType: String
  - durationSec: Number
  - width: Number
  - height: Number
  - source: Object (where it came from)
  - meta: Object (extra metadata)

  Security:
  - Objects are saved with private ACL (owner read/write).
*/

function assertAuthed(req) {
  if (!req.user) {
    throw new Parse.Error(Parse.Error.SESSION_MISSING, 'Authentication required.');
  }
}

function clampNumber(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}

Parse.Cloud.define('mediaAssetCreate', async (req) => {
  assertAuthed(req);

  const kind = String(req.params.kind || '').trim();
  if (!kind) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'kind is required.');

  const file = req.params.file;
  if (!file) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'file is required.');

  const mimeType = String(req.params.mimeType || '').trim().slice(0, 120);
  const durationSec = clampNumber(req.params.durationSec, 0, 3600);
  const width = clampNumber(req.params.width, 0, 10000);
  const height = clampNumber(req.params.height, 0, 10000);

  const source = req.params.source && typeof req.params.source === 'object' ? req.params.source : {};
  const meta = req.params.meta && typeof req.params.meta === 'object' ? req.params.meta : {};

  const MediaAsset = Parse.Object.extend('MediaAsset');
  const asset = new MediaAsset();
  asset.set('createdBy', req.user);
  asset.set('kind', kind);
  asset.set('status', 'ready');
  asset.set('file', file);
  asset.set('mimeType', mimeType);
  if (durationSec !== null) asset.set('durationSec', durationSec);
  if (width !== null) asset.set('width', width);
  if (height !== null) asset.set('height', height);
  asset.set('source', source);
  asset.set('meta', meta);

  const acl = new Parse.ACL(req.user);
  acl.setPublicReadAccess(false);
  acl.setPublicWriteAccess(false);
  asset.setACL(acl);

  await asset.save(null, { useMasterKey: true });

  return {
    mediaAsset: {
      objectId: asset.id,
      kind: asset.get('kind'),
      status: asset.get('status'),
      mimeType: asset.get('mimeType'),
      durationSec: asset.get('durationSec') ?? null,
      width: asset.get('width') ?? null,
      height: asset.get('height') ?? null,
      url: asset.get('file')?.url?.() || null,
      createdAt: asset.createdAt,
    },
  };
});

Parse.Cloud.define('mediaAssetListMine', async (req) => {
  assertAuthed(req);

  const kind = String(req.params.kind || '').trim();
  const limit = Math.max(1, Math.min(50, Number(req.params.limit || 20)));

  const MediaAsset = Parse.Object.extend('MediaAsset');
  const q = new Parse.Query(MediaAsset);
  q.equalTo('createdBy', req.user);
  if (kind) q.equalTo('kind', kind);
  q.descending('createdAt');
  q.limit(limit);
  q.select(['kind', 'status', 'mimeType', 'durationSec', 'width', 'height', 'file', 'createdAt']);

  const items = await q.find({ useMasterKey: true });
  return {
    mediaAssets: items.map((a) => ({
      objectId: a.id,
      kind: a.get('kind'),
      status: a.get('status'),
      mimeType: a.get('mimeType') || null,
      durationSec: a.get('durationSec') ?? null,
      width: a.get('width') ?? null,
      height: a.get('height') ?? null,
      url: a.get('file')?.url?.() || null,
      createdAt: a.createdAt,
    })),
  };
});
