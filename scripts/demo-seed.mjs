// Creates demo data through the public API, for trying the app locally. Never run against production.
// Requires the server to be running with AUTH_DEV_CODES=true and the same DB_PATH as this script.
//   AUTH_DEV_CODES=true PORT=8080 node src/server.js
//   BASE=http://localhost:8080 node scripts/demo-seed.mjs
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE ?? 'http://localhost:8080';
const DB_PATH = process.env.DB_PATH ?? 'data/super-app.db';

async function api(method, path, { token, body } = {}) {
  const res = await fetch(BASE + path, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json?.error?.code} ${json?.error?.message}`);
  return json?.data;
}

async function user(name, email) {
  const data = await api('POST', '/v1/auth/signup', { body: {
    displayName: name, email, registration: { regionCode: 'ET-AA', cityCode: 'ADDIS_ABABA' },
    consents: [{ purpose: 'directory_personalization', policyVersion: '2026-11-01', decision: 'granted' }] } });
  return { token: data.token, userId: data.user.userId, email };
}

function grant(email, role) {
  execFileSync(process.execPath, ['src/cli/grant-role.js', email, role], { env: { ...process.env, DB_PATH }, stdio: 'pipe' });
}

const tag = Date.now().toString(36);
const admin = await user('Demo Admin', `admin-${tag}@example.test`);
const verifier = await user('Demo Verifier', `verifier-${tag}@example.test`);
const reviewer = await user('Demo Reviewer', `reviewer-${tag}@example.test`);
const owner = await user('Clinic Manager', `owner-${tag}@example.test`);
const citizen = await user('Demo Citizen', `citizen-${tag}@example.test`);
grant(admin.email, 'admin'); grant(verifier.email, 'verifier'); grant(reviewer.email, 'reviewer');

const org = (await api('POST', '/v1/admin/organizations', { token: admin.token,
  body: { displayName: 'Sample General Hospital', organizationType: 'health_facility' } })).organizationId;

const places = [
  { name: 'Sample General Hospital', category: 'HEALTH_FACILITY', city: 'ADDIS_ABABA', subcity: 'AA_BOLE', details: { publicPhone: '+251 11 000 0100', landmark: 'Next to the central bus station',
    location: { latitude: 9.0108, longitude: 38.7613 }, openingHours: [1,2,3,4,5].map((d) => ({ day: d, opens: '08:00', closes: '17:00' })),
    services: [{ name: 'Emergency care', requiredDocumentsNote: 'Bring an ID if you have one' }, { name: 'Outpatient clinic', availabilityNote: 'Weekdays' }] } },
  { name: 'Sample Pharmacy Central', category: 'PHARMACY', city: 'ADDIS_ABABA', subcity: 'AA_KIRKOS', details: { landmark: 'Opposite the market', location: { latitude: 9.0152, longitude: 38.7589 } } },
  { name: 'Sample Civil Registry Office', category: 'GOVERNMENT_OFFICE', city: 'ADDIS_ABABA', subcity: 'AA_ARADA', details: { publicPhone: '+251 11 000 0200', location: { latitude: 9.0061, longitude: 38.7702 } } },
  { name: 'Sample Lakeside Hotel', category: 'HOTEL', city: 'HAWASSA', details: { landmark: 'On the lake shore road', location: { latitude: 7.0504, longitude: 38.4955 } } },
  { name: 'Sample Referral Hospital', category: 'HEALTH_FACILITY', city: 'BAHIR_DAR', details: { publicPhone: '+251 58 000 0300', location: { latitude: 11.5936, longitude: 37.3908 } } },
  { name: 'Sample City Museum', category: 'ATTRACTION', city: 'GONDAR', details: { landmark: 'Near the castle compound', location: { latitude: 12.6075, longitude: 37.4692 } } },
];
const ids = [];
for (const p of places) {
  const r = await api('POST', `/v1/admin/organizations/${org}/records`, { token: admin.token,
    body: { recordName: p.name, categoryCode: p.category, cityCode: p.city, ...(p.subcity ? { subcityCode: p.subcity } : {}), details: p.details } });
  await api('POST', `/v1/verify/records/${r.recordId}`, { token: verifier.token, body: { outcome: 'verified',
    evidenceSummary: 'Visited the site, confirmed the address and contact details.', sourceType: 'verifier_visit', locationVerified: false } });
  ids.push(r.recordId);
}

const claim = await api('POST', '/v1/directory/claims', { token: owner.token, body: { recordId: ids[0],
  evidenceNote: 'I am the clinic manager. Appointment letter attached to the request.' } });
await api('POST', `/v1/verify/claims/${claim.claimId}`, { token: verifier.token, body: { decision: 'approve' } });

const app = await api('POST', '/v1/operator/mini-apps', { token: owner.token, body: {
  displayName: 'Clinic Booking Helper', shortDescription: 'See clinic hours and book a visit', linkedRecordId: ids[0],
  operatorContact: '+251 11 000 0100', supportRoute: 'support@sample-hospital.example',
  manifest: { serviceAreas: [{ cityCode: 'ADDIS_ABABA' }], permissions: [
    { code: 'profile.name', purpose: 'Show your name on your booking' },
    { code: 'directory.record', purpose: 'Show the hospital details inside the app' }] },
  dataRetentionStatement: 'Booking details are kept for 30 days after your visit, then deleted.' } });
await api('POST', `/v1/review/mini-apps/${app.miniAppId}/versions/${app.versionId}`, { token: reviewer.token, body: { decision: 'approve' } });

const moreApps = [
  { displayName: 'Medicine Finder', shortDescription: 'Check which medicines the pharmacy has in stock', linkedRecordId: ids[1],
    permissions: [{ code: 'city.default', purpose: 'Show pharmacies in your default city first' }] },
  { displayName: 'Registry Queue', shortDescription: 'See the queue and the documents to bring for birth and marriage certificates', linkedRecordId: ids[2],
    permissions: [{ code: 'profile.name', purpose: 'Put your name on your queue ticket' }, { code: 'notifications.send', purpose: 'Tell you when your turn is close' }] },
];
for (const m of moreApps) {
  const a = await api('POST', '/v1/operator/mini-apps', { token: owner.token, body: {
    displayName: m.displayName, shortDescription: m.shortDescription, linkedRecordId: m.linkedRecordId,
    operatorContact: '+251 11 000 0100', supportRoute: 'support@sample-hospital.example',
    manifest: { serviceAreas: [{ cityCode: 'ADDIS_ABABA' }], permissions: m.permissions },
    dataRetentionStatement: 'Data is kept only while you use the app and deleted 30 days after your last visit.' } });
  await api('POST', `/v1/review/mini-apps/${a.miniAppId}/versions/${a.versionId}`, { token: reviewer.token, body: { decision: 'approve' } });
}

console.log(JSON.stringify({
  base: BASE,
  accounts: {
    citizen: citizen.email, owner: owner.email, verifier: verifier.email, reviewer: reviewer.email, admin: admin.email,
  },
  note: 'Sign in at the web app with an account email. The code is shown on screen in development mode.',
  places: ids,
  miniApp: app.miniAppId,
}, null, 2));
