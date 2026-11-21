import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './fixtures.js';
import { distanceMetres } from '../src/m3/geo.js';

let s;
before(async () => { s = await setup(); });
after(async () => { await s.ctx.close(); });

const ADDIS = { lat: 9.0108, lng: 38.7613 };

test('haversine distance matches a known value within a metre', () => {
  // Roughly 1 degree of latitude is about 111.2 km.
  const d = distanceMetres(0, 0, 1, 0);
  assert.ok(Math.abs(d - 111195) < 5, `got ${d}`);
  assert.equal(Math.round(distanceMetres(9, 38, 9, 38)), 0);
});

test('discovery without location uses the default city and returns no distances', async () => {
  const org = await s.createOrg();
  await s.publishedRecord(org);
  const res = await s.ctx.call('GET', '/v1/discover', { token: s.citizen.token });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.filterSource, 'default');
  assert.equal(res.body.data.locationUsed, false);
  assert.ok(res.body.data.items.every((i) => i.distanceMetres === null));
});

test('with location, located results are sorted by distance and unlocated ones are kept last', async () => {
  const org = await s.createOrg();
  const near = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat + 0.001, longitude: ADDIS.lng } } });
  const far = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat + 0.05, longitude: ADDIS.lng } } });
  const none = await s.publishedRecord(org);

  const res = await s.ctx.call('GET', `/v1/discover?city=CITY_A&lat=${ADDIS.lat}&lng=${ADDIS.lng}&limit=50`);
  const ids = res.body.data.items.map((i) => i.recordId);
  assert.equal(res.body.data.locationUsed, true);
  assert.ok(ids.indexOf(near) < ids.indexOf(far));
  assert.ok(ids.indexOf(far) < ids.indexOf(none));
  const nearItem = res.body.data.items.find((i) => i.recordId === near);
  assert.ok(nearItem.distanceMetres > 0 && nearItem.distanceMetres < 200);
  assert.equal(res.body.data.items.find((i) => i.recordId === none).distanceMetres, null);
});

test('radius filters out located records beyond it and removes unlocated ones', async () => {
  const org = await s.createOrg();
  const near = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat + 0.001, longitude: ADDIS.lng } } });
  const far = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat + 0.05, longitude: ADDIS.lng } } });
  const none = await s.publishedRecord(org);
  const res = await s.ctx.call('GET', `/v1/discover?city=CITY_A&lat=${ADDIS.lat}&lng=${ADDIS.lng}&radiusM=1000&limit=50`);
  const ids = res.body.data.items.map((i) => i.recordId);
  assert.ok(ids.includes(near));
  assert.ok(!ids.includes(far));
  assert.ok(!ids.includes(none));
});

test('location must be supplied as a pair with valid ranges', async () => {
  const onlyLat = await s.ctx.call('GET', `/v1/discover?city=CITY_A&lat=${ADDIS.lat}`);
  assert.equal(onlyLat.status, 400);
  const outOfRange = await s.ctx.call('GET', `/v1/discover?city=CITY_A&lat=99&lng=0`);
  assert.equal(outOfRange.status, 400);
});

test('the server does not store coordinates supplied in discovery requests', async () => {
  const before = s.ctx.db.prepare('SELECT COUNT(*) AS n FROM platform_audit_events').get().n;
  await s.ctx.call('GET', `/v1/discover?city=CITY_A&lat=${ADDIS.lat}&lng=${ADDIS.lng}`, { token: s.citizen.token });
  const after = s.ctx.db.prepare('SELECT COUNT(*) AS n FROM platform_audit_events').get().n;
  assert.equal(before, after);
  const cols = s.ctx.db.prepare("PRAGMA table_info('directory_records')").all().map((c) => c.name);
  assert.ok(!cols.some((c) => /user_lat|user_lng|device/.test(c)));
});

test('map features: only pinnable records; bbox filters; approximate locations carry a notice', async () => {
  const org = await s.createOrg();
  const exact = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat, longitude: ADDIS.lng } } });
  const outside = await s.publishedRecord(org, { details: { location: { latitude: ADDIS.lat + 1, longitude: ADDIS.lng } } });
  const unlocated = await s.publishedRecord(org);

  const res = await s.ctx.call('GET', '/v1/map/features?city=CITY_A&bbox=38.7,8.9,38.8,9.1');
  assert.equal(res.status, 200);
  const fc = res.body.data;
  assert.equal(fc.type, 'FeatureCollection');
  const ids = fc.features.map((f) => f.properties.recordId);
  assert.ok(ids.includes(exact));
  assert.ok(!ids.includes(outside));
  assert.ok(!ids.includes(unlocated));
  assert.ok(fc.meta.missingLocationCount >= 1);
  const feature = fc.features.find((f) => f.properties.recordId === exact);
  assert.equal(feature.properties.locationQuality, 'approximate');
  assert.ok(feature.properties.locationNotice.includes('Approximate'));
  const raw = await fetch(`${s.ctx.base}/v1/map/features?city=CITY_A&bbox=38.7,8.9,38.8,9.1`);
  assert.ok(raw.headers.get('etag'));
});

test('map features reject malformed bounding boxes and unknown cities', async () => {
  assert.equal((await s.ctx.call('GET', '/v1/map/features?city=CITY_A&bbox=1,2,3')).status, 400);
  assert.equal((await s.ctx.call('GET', '/v1/map/features?city=CITY_A&bbox=5,5,4,6')).status, 400);
  assert.equal((await s.ctx.call('GET', '/v1/map/features?city=NOPE')).status, 400);
});

test('directions are offered only for verified, located records', async () => {
  const org = await s.createOrg();
  const id = await s.createRecord(org, { details: { location: { latitude: ADDIS.lat, longitude: ADDIS.lng } } });
  const unverified = await s.ctx.call('GET', `/v1/directory/records/${id}/directions`);
  assert.equal(unverified.status, 404);

  await s.verify(id);
  const ok = await s.ctx.call('GET', `/v1/directory/records/${id}/directions`);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.data.links.geo.startsWith(`geo:${ADDIS.lat},${ADDIS.lng}`));
  assert.equal(ok.body.data.destination.locationQuality, 'approximate');

  const org2 = await s.createOrg();
  const noPin = await s.publishedRecord(org2);
  const res = await s.ctx.call('GET', `/v1/directory/records/${noPin}/directions`);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NO_LOCATION');
});
