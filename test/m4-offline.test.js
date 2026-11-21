import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './fixtures.js';

let s;
before(async () => { s = await setup(); });
after(async () => { await s.ctx.close(); });

const uuid = () => `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;

test('estimate shows size, storage used, and cap before any download', async () => {
  const org = await s.createOrg();
  await s.publishedRecord(org, { cityCode: 'CITY_A' });
  const res = await s.ctx.call('POST', '/v1/offline/estimate', {
    token: s.citizen.token, body: { packageType: 'directory_subset', selection: { city: 'CITY_A' } },
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.estimatedSizeBytes > 0);
  assert.equal(res.body.data.storageCapBytes, 1610612736);
  assert.equal(res.body.data.wouldExceedCap, false);
});

test('map packages are refused while licensing is not confirmed (BR-018)', async () => {
  const res = await s.ctx.call('POST', '/v1/offline/packages', {
    token: s.citizen.token,
    body: { packageType: 'map_region', packageName: 'Centre', selection: { bbox: '38.7,8.9,38.8,9.1' } },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'OFFLINE_NOT_LICENSED');
});

test('a directory package is built, checksummed, listed with storage used, and deletable', async () => {
  const user = await s.newUser('offline-user');
  const org = await s.createOrg();
  await s.publishedRecord(org, { cityCode: 'CITY_A' });
  const created = await s.ctx.call('POST', '/v1/offline/packages', {
    token: user.token, body: { packageType: 'directory_subset', packageName: 'Addis health', selection: { city: 'CITY_A', category: 'HEALTH_FACILITY' } },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.data.packageId;

  const detail = await s.ctx.call('GET', `/v1/offline/packages/${id}`, { token: user.token });
  assert.equal(detail.body.data.manifest.schema, 'offline-package/1');
  assert.equal(detail.body.data.checksumSha256, created.body.data.checksumSha256);
  assert.ok(detail.body.data.manifest.offlineFeatures.includes('directory_detail'));

  const list = await s.ctx.call('GET', '/v1/offline/packages', { token: user.token });
  assert.ok(list.body.data.storageUsedBytes > 0);

  const del = await s.ctx.call('DELETE', `/v1/offline/packages/${id}`, { token: user.token });
  assert.equal(del.body.data.status, 'deleted');
  const after = await s.ctx.call('GET', '/v1/offline/packages', { token: user.token });
  assert.equal(after.body.data.storageUsedBytes, 0);
});

test('packages belong to their owner', async () => {
  const owner = await s.newUser('owner');
  const other = await s.newUser('other');
  const created = await s.ctx.call('POST', '/v1/offline/packages', {
    token: owner.token, body: { packageType: 'emergency', packageName: 'Emergency' },
  });
  const res = await s.ctx.call('GET', `/v1/offline/packages/${created.body.data.packageId}`, { token: other.token });
  assert.equal(res.status, 404);
});

test('emergency package reports that no verified contacts are configured', async () => {
  const user = await s.newUser('emergency-user');
  const res = await s.ctx.call('POST', '/v1/offline/packages', {
    token: user.token, body: { packageType: 'emergency', packageName: 'Emergency' },
  });
  const detail = await s.ctx.call('GET', `/v1/offline/packages/${res.body.data.packageId}`, { token: user.token });
  assert.ok(detail.body.data.manifest.caveats.some((c) => c.includes('No verified emergency contacts')));
});

test('a package that would exceed the storage cap is refused', async () => {
  const user = await s.newUser('capped');
  await s.ctx.db.prepare('UPDATE personal_user_preferences SET offline_storage_cap_bytes = 100 WHERE user_id = ?').run(user.userId);
  const org = await s.createOrg();
  await s.publishedRecord(org, { cityCode: 'CITY_A' });
  const res = await s.ctx.call('POST', '/v1/offline/packages', {
    token: user.token, body: { packageType: 'directory_subset', packageName: 'Too big', selection: { city: 'CITY_A' } },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STORAGE_CAP_EXCEEDED');
});

test('favorites are union-merged and only visible records can be saved', async () => {
  const user = await s.newUser('fav');
  const org = await s.createOrg();
  const id = await s.publishedRecord(org);
  const draft = await s.createRecord(org);
  assert.equal((await s.ctx.call('PUT', `/v1/me/favorites/${id}`, { token: user.token })).status, 201);
  assert.equal((await s.ctx.call('PUT', `/v1/me/favorites/${id}`, { token: user.token })).status, 200);
  assert.equal((await s.ctx.call('PUT', `/v1/me/favorites/${draft}`, { token: user.token })).status, 404);
  const list = await s.ctx.call('GET', '/v1/me/favorites', { token: user.token });
  assert.equal(list.body.data.favorites.length, 1);
  await s.ctx.call('DELETE', `/v1/me/favorites/${id}`, { token: user.token });
  assert.equal((await s.ctx.call('GET', '/v1/me/favorites', { token: user.token })).body.data.favorites.length, 0);
});

test('notes are private, versioned to their base record, and never change the directory', async () => {
  const user = await s.newUser('noter');
  const org = await s.createOrg();
  const id = await s.publishedRecord(org);
  const before = await s.ctx.call('GET', `/v1/directory/records/${id}`);
  const note = await s.ctx.call('POST', '/v1/me/notes', { token: user.token, body: { recordId: id, noteText: 'Ask for Dr. Abebe' } });
  assert.equal(note.status, 201);
  assert.equal(note.body.data.baseRecordVersion, before.body.data.version);
  const other = await s.newUser('nosy');
  const hidden = await s.ctx.call('GET', `/v1/me/notes?recordId=${id}`, { token: other.token });
  assert.equal(hidden.body.data.notes.length, 0);
  const after = await s.ctx.call('GET', `/v1/directory/records/${id}`);
  assert.deepEqual(after.body.data, before.body.data);
});

test('sync: a repeated client change ID is applied once', async () => {
  const user = await s.newUser('syncer');
  const org = await s.createOrg();
  const id = await s.publishedRecord(org);
  const device = 'install-' + uuid();
  const add = { clientChangeId: uuid(), entityType: 'favorite', operation: 'add', entityId: id };
  const first = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'android', appVersion: '1.0.0', lastSyncToken: 0, changes: [add] },
  });
  assert.equal(first.body.data.results[0].result, 'accepted');
  const second = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'android', appVersion: '1.0.0', lastSyncToken: 0, changes: [add] },
  });
  assert.equal(second.body.data.results[0].result, 'duplicate');
  assert.deepEqual(second.body.data.favorites, [id]);
});

test('sync: server copy of a directory record wins, and local notes survive', async () => {
  const user = await s.newUser('offline-editor-test');
  const org = await s.createOrg();
  const id = await s.publishedRecord(org);
  const device = 'install-' + uuid();
  const note = await s.ctx.call('POST', '/v1/me/notes', { token: user.token, body: { recordId: id, noteText: 'Local annotation' } });

  const local = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'android', appVersion: '1.0.0', lastSyncToken: 0,
      changes: [{ clientChangeId: uuid(), entityType: 'directory_record', operation: 'edit', entityId: id, payload: { publicPhone: '+251 99 999 9999' } }] },
  });
  assert.equal(local.body.data.results[0].result, 'conflict');
  assert.equal(local.body.data.results[0].code, 'SERVER_AUTHORITATIVE');
  assert.ok(local.body.data.results[0].serverState.record);

  const notes = await s.ctx.call('GET', `/v1/me/notes?recordId=${id}`, { token: user.token });
  assert.equal(notes.body.data.notes.length, 1);
  assert.equal(notes.body.data.notes[0].noteId, note.body.data.noteId);
});

test('sync: returns server changes since the token, then nothing once caught up', async () => {
  const user = await s.newUser('catchup');
  const org = await s.createOrg();
  const device = 'install-' + uuid();
  const first = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'web', appVersion: '1.0.0', lastSyncToken: 0, changes: [] },
  });
  const token = first.body.data.nextSyncToken;
  const id = await s.publishedRecord(org);
  const next = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'web', appVersion: '1.0.0', lastSyncToken: token, changes: [] },
  });
  assert.ok(next.body.data.serverChanges.some((c) => c.entityId === id && c.action === 'upsert'));
  const idle = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: device, platform: 'web', appVersion: '1.0.0', lastSyncToken: next.body.data.nextSyncToken, changes: [] },
  });
  assert.equal(idle.body.data.serverChanges.length, 0);
});

test('sync: default city is latest-timestamp-wins and the server reports the outcome', async () => {
  const user = await s.newUser('citysync');
  const device = 'install-' + uuid();
  const body = (changedAt, cityCode) => ({
    token: user.token,
    body: { deviceInstallationId: device, platform: 'android', appVersion: '1.0.0', lastSyncToken: 0,
      changes: [{ clientChangeId: uuid(), entityType: 'default_city', operation: 'set', payload: { cityCode, changedAt } }] },
  });
  const newer = await s.ctx.call('POST', '/v1/sync', body(new Date(Date.now() + 60_000).toISOString(), 'CITY_B'));
  assert.equal(newer.body.data.results[0].result, 'accepted');
  const stale = await s.ctx.call('POST', '/v1/sync', body('2020-01-01T00:00:00.000Z', 'CITY_A'));
  assert.equal(stale.body.data.results[0].result, 'conflict');
  assert.equal(stale.body.data.defaultCity.code, 'CITY_B');
});

test('sync: malformed changes are rejected individually without failing the batch', async () => {
  const user = await s.newUser('partial');
  const org = await s.createOrg();
  const id = await s.publishedRecord(org);
  const res = await s.ctx.call('POST', '/v1/sync', {
    token: user.token, body: { deviceInstallationId: 'install-' + uuid(), platform: 'android', appVersion: '1.0.0', lastSyncToken: 0,
      changes: [
        { clientChangeId: uuid(), entityType: 'favorite', operation: 'add', entityId: 'does-not-exist' },
        { clientChangeId: uuid(), entityType: 'favorite', operation: 'add', entityId: id },
      ] },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.results[0].result, 'rejected');
  assert.equal(res.body.data.results[1].result, 'accepted');
});

test('payment fields are rejected on offline endpoints', async () => {
  const res = await s.ctx.call('POST', '/v1/offline/estimate', {
    token: s.citizen.token, body: { packageType: 'emergency', paymentMethod: 'cash' },
  });
  assert.equal(res.status, 422);
});
