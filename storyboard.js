/*
  Storyboard generation stub.
  - Creates a Storyboard object with prompt + up to 5 reference image pointers/urls (client-managed).
  - Generates an ordered list of StoryboardScene objects for preview.

  Notes:
  - This is a stub: it does NOT call any AI provider.
  - It produces deterministic-ish scenes from the prompt for UI wiring.
*/

function assertAuthed(req) {
  if (!req.user) {
    const err = new Parse.Error(Parse.Error.SESSION_MISSING, 'Authentication required.');
    err.code = 'AUTH_REQUIRED';
    throw err;
  }
}

function normalizePrompt(prompt) {
  if (typeof prompt !== 'string') return '';
  return prompt.trim();
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function buildScenesFromPrompt(prompt, opts = {}) {
  const sceneCount = Math.max(2, Math.min(8, Number(opts.sceneCount || 6)));
  const base = prompt || 'A cinematic 15-second clip.';

  const beats = [
    'Establishing shot',
    'Character enters',
    'Action beat',
    'Reaction beat',
    'Detail insert',
    'Transition',
    'Climax moment',
    'Closing shot',
  ];

  const scenes = [];
  for (let i = 0; i < sceneCount; i++) {
    const order = i + 1;
    const beat = beats[i % beats.length];

    // Identity consistency emphasis (stub text; real system will use character/identity modules later).
    const scenePrompt = [
      base,
      `Scene ${order}: ${beat}.`,
      'Keep the same character identity, face, clothing, and physical features consistent across all scenes.',
      'No changes to the main avatar appearance; match reference images precisely.',
    ].join(' ');

    scenes.push({
      order,
      title: `Scene ${order}: ${beat}`,
      prompt: scenePrompt,
      durationSec: 2,
      notes: 'Generated stub scene for preview. Replace with AI output later.',
      seed: Math.floor(Math.random() * 1_000_000),
    });
  }

  return scenes;
}

Parse.Cloud.define('storyboardCreateAndGenerate', async (req) => {
  assertAuthed(req);

  const prompt = normalizePrompt(req.params.prompt);
  if (!prompt) {
    throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'Prompt is required.');
  }

  const referenceImages = safeArray(req.params.referenceImages).slice(0, 5);
  const requestedSceneCount = req.params.sceneCount;

  // Create Storyboard
  const Storyboard = Parse.Object.extend('Storyboard');
  const storyboard = new Storyboard();
  storyboard.set('prompt', prompt);
  storyboard.set('referenceImages', referenceImages);
  storyboard.set('status', 'generated');
  storyboard.set('generatedAt', new Date());
  storyboard.set('createdBy', req.user);

  const acl = new Parse.ACL(req.user);
  acl.setPublicReadAccess(false);
  acl.setPublicWriteAccess(false);
  storyboard.setACL(acl);

  const scenesPayload = buildScenesFromPrompt(prompt, { sceneCount: requestedSceneCount });
  storyboard.set('sceneCount', scenesPayload.length);

  await storyboard.save(null, { useMasterKey: true });

  // Create StoryboardScene rows
  const StoryboardScene = Parse.Object.extend('StoryboardScene');
  const sceneObjs = scenesPayload.map((s) => {
    const obj = new StoryboardScene();
    obj.set('storyboard', storyboard);
    obj.set('order', s.order);
    obj.set('title', s.title);
    obj.set('prompt', s.prompt);
    obj.set('durationSec', s.durationSec);
    obj.set('notes', s.notes);
    obj.set('seed', s.seed);
    obj.set('createdBy', req.user);
    obj.setACL(acl);
    return obj;
  });

  await Parse.Object.saveAll(sceneObjs, { useMasterKey: true });

  return {
    storyboard: {
      objectId: storyboard.id,
      prompt: storyboard.get('prompt'),
      status: storyboard.get('status'),
      generatedAt: storyboard.get('generatedAt'),
      sceneCount: storyboard.get('sceneCount'),
      referenceImagesCount: referenceImages.length,
    },
    scenes: sceneObjs
      .sort((a, b) => (a.get('order') || 0) - (b.get('order') || 0))
      .map((o) => ({
        objectId: o.id,
        order: o.get('order'),
        title: o.get('title'),
        prompt: o.get('prompt'),
        durationSec: o.get('durationSec'),
        notes: o.get('notes'),
        seed: o.get('seed'),
        videoAssetId: o.get('videoAsset')?.id || null,
      })),
  };
});

Parse.Cloud.define('storyboardListMine', async (req) => {
  assertAuthed(req);

  const limit = Math.max(1, Math.min(50, Number(req.params.limit || 20)));

  const Storyboard = Parse.Object.extend('Storyboard');
  const q = new Parse.Query(Storyboard);
  q.equalTo('createdBy', req.user);
  q.descending('createdAt');
  q.limit(limit);
  q.select(['prompt', 'status', 'sceneCount', 'generatedAt', 'createdAt', 'timelineUpdatedAt']);

  const items = await q.find({ useMasterKey: true });

  return {
    storyboards: items.map((sb) => ({
      objectId: sb.id,
      prompt: sb.get('prompt'),
      status: sb.get('status'),
      sceneCount: sb.get('sceneCount') ?? null,
      generatedAt: sb.get('generatedAt') || null,
      timelineUpdatedAt: sb.get('timelineUpdatedAt') || null,
      createdAt: sb.createdAt,
    })),
  };
});

Parse.Cloud.define('storyboardGet', async (req) => {
  assertAuthed(req);

  const storyboardId = String(req.params.storyboardId || '');
  if (!storyboardId) {
    throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'storyboardId is required.');
  }

  const Storyboard = Parse.Object.extend('Storyboard');
  const sbQuery = new Parse.Query(Storyboard);
  sbQuery.equalTo('objectId', storyboardId);
  sbQuery.equalTo('createdBy', req.user);
  sbQuery.select(['prompt', 'status', 'generatedAt', 'sceneCount', 'referenceImages', 'timeline', 'timelineUpdatedAt']);
  const storyboard = await sbQuery.first({ useMasterKey: true });

  if (!storyboard) {
    throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'Storyboard not found.');
  }

  const StoryboardScene = Parse.Object.extend('StoryboardScene');
  const sceneQuery = new Parse.Query(StoryboardScene);
  sceneQuery.equalTo('storyboard', storyboard);
  sceneQuery.ascending('order');
  sceneQuery.limit(200);
  sceneQuery.include('videoAsset');
  sceneQuery.select(['order', 'title', 'prompt', 'durationSec', 'notes', 'seed', 'videoAsset']);
  const scenes = await sceneQuery.find({ useMasterKey: true });

  return {
    storyboard: {
      objectId: storyboard.id,
      prompt: storyboard.get('prompt'),
      status: storyboard.get('status'),
      generatedAt: storyboard.get('generatedAt'),
      sceneCount: storyboard.get('sceneCount'),
      referenceImagesCount: safeArray(storyboard.get('referenceImages')).length,
      timeline: storyboard.get('timeline') || null,
      timelineUpdatedAt: storyboard.get('timelineUpdatedAt') || null,
    },
    scenes: scenes.map((o) => ({
      objectId: o.id,
      order: o.get('order'),
      title: o.get('title'),
      prompt: o.get('prompt'),
      durationSec: o.get('durationSec'),
      notes: o.get('notes'),
      seed: o.get('seed'),
      videoAsset: o.get('videoAsset')
        ? {
            objectId: o.get('videoAsset').id,
            url: o.get('videoAsset').get('file')?.url?.() || null,
            mimeType: o.get('videoAsset').get('mimeType') || null,
            durationSec: o.get('videoAsset').get('durationSec') ?? null,
            status: o.get('videoAsset').get('status') || null,
          }
        : null,
    })),
  };
});

Parse.Cloud.define('storyboardSceneAttachVideo', async (req) => {
  assertAuthed(req);

  const storyboardId = String(req.params.storyboardId || '');
  const sceneId = String(req.params.sceneId || '');
  const mediaAssetId = String(req.params.mediaAssetId || '');

  if (!storyboardId) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'storyboardId is required.');
  if (!sceneId) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'sceneId is required.');
  if (!mediaAssetId) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'mediaAssetId is required.');

  const Storyboard = Parse.Object.extend('Storyboard');
  const sb = await new Parse.Query(Storyboard)
    .equalTo('objectId', storyboardId)
    .equalTo('createdBy', req.user)
    .first({ useMasterKey: true });
  if (!sb) throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'Storyboard not found.');

  const StoryboardScene = Parse.Object.extend('StoryboardScene');
  const scene = await new Parse.Query(StoryboardScene)
    .equalTo('objectId', sceneId)
    .equalTo('storyboard', sb)
    .equalTo('createdBy', req.user)
    .first({ useMasterKey: true });
  if (!scene) throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'Scene not found.');

  const MediaAsset = Parse.Object.extend('MediaAsset');
  const asset = await new Parse.Query(MediaAsset)
    .equalTo('objectId', mediaAssetId)
    .equalTo('createdBy', req.user)
    .first({ useMasterKey: true });
  if (!asset) throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'MediaAsset not found.');

  scene.set('videoAsset', asset);
  await scene.save(null, { useMasterKey: true });

  return {
    ok: true,
    scene: {
      objectId: scene.id,
      videoAssetId: asset.id,
      videoUrl: asset.get('file')?.url?.() || null,
    },
  };
});

Parse.Cloud.define('storyboardTimelineSave', async (req) => {
  assertAuthed(req);

  const storyboardId = String(req.params.storyboardId || '');
  const timeline = req.params.timeline;

  if (!storyboardId) throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'storyboardId is required.');
  if (!timeline || typeof timeline !== 'object') {
    throw new Parse.Error(Parse.Error.VALIDATION_ERROR, 'timeline (object) is required.');
  }

  const Storyboard = Parse.Object.extend('Storyboard');
  const sb = await new Parse.Query(Storyboard)
    .equalTo('objectId', storyboardId)
    .equalTo('createdBy', req.user)
    .first({ useMasterKey: true });

  if (!sb) throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'Storyboard not found.');

  // Store raw timeline JSON (client-managed for now)
  sb.set('timeline', timeline);
  sb.set('timelineUpdatedAt', new Date());
  await sb.save(null, { useMasterKey: true });

  return {
    ok: true,
    storyboard: {
      objectId: sb.id,
      timelineUpdatedAt: sb.get('timelineUpdatedAt'),
    },
  };
});
