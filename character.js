/*
  Character API
  Stores per-user character identity assets for later avatar/voice cloning.

  Fields (Character):
  - atName: String (e.g. "@alex")
  - displayName: String
  - frontImage: File (required)
  - sideImage: File (required)
  - downImage: File (required)
  - voiceSample: File (required)
  - voiceText: String (required)
  - createdBy: Pointer<_User>
  - status: String

  Security:
  - Objects are saved with private ACL (owner read/write).
  - Functions enforce authenticated user and ownership.
*/

function assertAuthed(req) {
  if (!req.user) {
    throw new Parse.Error(Parse.Error.SESSION_MISSING, 'Authentication required.');
  }
}

function normalizeAtName(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const withAt = raw.startsWith('@') ? raw : `@${raw}`;
  // allow letters, numbers, underscore, dot; keep short.
  const cleaned = withAt.replace(/[^@a-zA-Z0-9._]/g, '').slice(0, 32);
  return cleaned;
}

function mustBeFile(obj, fieldName) {
  const f = obj.get(fieldName);
  if (!f) {
    throw new Parse.Error(Parse.Error.VALIDATION_ERROR, `${fieldName} is required.`);
  }
  return f;
}

async function ensureUniqueAtNamePerUser({ atName, user, existingId }) {
  const Character = Parse.Object.extend('Character');
  const q = new Parse.Query(Character);
  q.equalTo('createdBy', user);
  q.equalTo('atName', atName);
  q.select(['objectId']);
  const found = await q.first({ useMasterKey: true });
  if (found && found.id !== existingId) {
    throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'That @name is already used in your account.');
  }
}

Parse.Cloud.define('characterSave', async (req) => {
  assertAuthed(req);

  const atName = normalizeAtName(req.params.atName);
  const displayName = String(req.params.displayName || '').trim().slice(0, 80);
  const voiceText = String(req.params.voiceText || '').trim().slice(0, 2000);

  if (!atName) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, '@name is required.');
  if (!voiceText) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'voiceText is required.');

  const Character = Parse.Object.extend('Character');
  const character = new Character();

  character.set('atName', atName);
  character.set('displayName', displayName || atName.replace(/^@/, ''));
  character.set('voiceText', voiceText);
  character.set('status', 'ready');
  character.set('createdBy', req.user);

  // Required assets (uploaded by client as Parse.File and passed as pointer-like objects)
  if (req.params.frontImage) character.set('frontImage', req.params.frontImage);
  if (req.params.sideImage) character.set('sideImage', req.params.sideImage);
  if (req.params.downImage) character.set('downImage', req.params.downImage);
  if (req.params.voiceSample) character.set('voiceSample', req.params.voiceSample);

  mustBeFile(character, 'frontImage');
  mustBeFile(character, 'sideImage');
  mustBeFile(character, 'downImage');
  mustBeFile(character, 'voiceSample');

  await ensureUniqueAtNamePerUser({ atName, user: req.user, existingId: null });

  const acl = new Parse.ACL(req.user);
  acl.setPublicReadAccess(false);
  acl.setPublicWriteAccess(false);
  character.setACL(acl);

  await character.save(null, { useMasterKey: true });

  return {
    character: {
      objectId: character.id,
      atName: character.get('atName'),
      displayName: character.get('displayName'),
      status: character.get('status'),
      hasFrontImage: true,
      hasSideImage: true,
      hasDownImage: true,
      hasVoiceSample: true,
    },
  };
});

Parse.Cloud.define('characterListMine', async (req) => {
  assertAuthed(req);

  const Character = Parse.Object.extend('Character');
  const q = new Parse.Query(Character);
  q.equalTo('createdBy', req.user);
  q.descending('createdAt');
  q.limit(50);
  q.select(['atName', 'displayName', 'status', 'createdAt', 'updatedAt']);

  const items = await q.find({ useMasterKey: true });
  return {
    characters: items.map((c) => ({
      objectId: c.id,
      atName: c.get('atName'),
      displayName: c.get('displayName'),
      status: c.get('status'),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    })),
  };
});
