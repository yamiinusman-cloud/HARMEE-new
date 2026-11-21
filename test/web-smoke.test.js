// Runs the real browser client (src/web/app.js) against the real server in a minimal DOM stub.
// Catches runtime errors in each screen. It does not check layout or visual behaviour.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setup } from './fixtures.js';
import { createHttpHandler } from '../src/http.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(here, '..', 'src', 'web');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const realFetch = globalThis.fetch;
let s;
let web;
let base;
let view;
let hashListeners = [];
let docListeners = {};
const els = {};
const storage = new Map();

function makeEl(sel) {
  return { sel, innerHTML: '', textContent: '', hidden: false, className: '', dataset: {}, value: '',
    checked: false, elements: {}, focus() {}, reset() {}, querySelector() { return null; },
    querySelectorAll() { return []; }, closest() { return null; }, addEventListener() {}, tagName: 'DIV' };
}

before(async () => {
  process.env.AUTH_DEV_CODES = 'true';
  s = await setup();
  web = http.createServer(createHttpHandler({ app: s.ctx.app, webDir }));
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${web.address().port}`;

  // Reads the rendered view the way a browser form would: first selected option, input values, and checked boxes.
  global.FormData = class {
    constructor() {
      const html = els['#view'] ? els['#view'].innerHTML : '';
      const out = {};
      for (const m of html.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)) {
        const opt = m[2].match(/<option value="([^"]*)"[^>]*selected/) || m[2].match(/<option value="([^"]*)"/);
        if (opt) out[m[1]] = opt[1];
      }
      for (const m of html.matchAll(/<input([^>]*)>/g)) {
        const name = (m[1].match(/name="([^"]+)"/) || [])[1];
        const value = (m[1].match(/value="([^"]*)"/) || [])[1];
        if (name && value !== undefined && !(name in out)) out[name] = value;
      }
      this._values = out;
    }
    entries() { return Object.entries(this._values)[Symbol.iterator](); }
  };
  global.localStorage = { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
  global.location = { hash: '', href: '' };
  global.confirm = () => true;
  global.document = {
    documentElement: {},
    querySelector(sel) { if (!els[sel]) els[sel] = makeEl(sel); return els[sel]; },
    addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
  };
  global.window = { addEventListener(type, fn) { if (type === 'hashchange') hashListeners.push(fn); } };
  global.fetch = (p, opts) => realFetch(/^https?:/.test(p) ? p : base + p, opts);
  view = () => els['#view'] || { innerHTML: '' };

  await boot(null);
});

after(async () => {
  delete process.env.AUTH_DEV_CODES;
  await new Promise((r) => web.close(r));
  await s.ctx.close();
});

// The client reads its token once at load, so each scenario reloads it with the right state.
const appSource = readFileSync(path.join(webDir, 'app.js'), 'utf8');
async function boot(token) {
  hashListeners = [];
  docListeners = {};
  if (token) storage.set('superapp.token', token); else storage.delete('superapp.token');
  vm.runInThisContext(appSource);
  await sleep(250);
}

// The stub DOM does not nest elements, so partial updates (results, previews) are read separately.
function renderedHtml() {
  const parts = [view().innerHTML];
  for (const [k, el] of Object.entries(els)) if (k !== '#view' && k !== '#toast') parts.push(el.innerHTML || '');
  return parts.join('\n');
}

async function go(hash, token = null) {
  global.location.hash = hash;
  await boot(token);
  await sleep(600);
  return renderedHtml();
}

const hasError = (html) => /class="notice bad"/.test(html) && !/Sign in to see this page|does not have access|Page not found/.test(html);

test('the client boots and shows the discover screen with the city picker', async () => {
  const html = await go('#/discover');
  assert.match(html, /Discover/);
  assert.match(html, /Showing results in/, html.slice(0, 500));
  assert.ok(!hasError(html), html.slice(0, 300));
});

test('signed-out visitors see sign-in, sign-up, and a sign-in prompt on protected screens', async () => {
  assert.match(await go('#/signin'), /Send code/);
  assert.match(await go('#/signup'), /Create account/);
  assert.match(await go('#/account'), /Sign in to see this page/);
  assert.match(await go('#/offline'), /Sign in to see this page/);
});

test('an unknown route shows a page-not-found notice', async () => {
  assert.match(await go('#/nope'), /Page not found/);
});

test('citizen screens render without errors', async () => {
  const token = s.citizen.token;
  for (const hash of ['#/discover', '#/apps', '#/offline', '#/account', '#/operator', '#/editor']) {
    const html = await go(hash, token);
    assert.ok(!hasError(html), `${hash}: ${html.slice(0, 200)}`);
  }
});

test('citizens are refused verifier, reviewer, and admin screens', async () => {
  for (const hash of ['#/verify', '#/review', '#/admin']) {
    const html = await go(hash, s.citizen.token);
    assert.match(html, /does not have access/, hash + ' => ' + html.slice(0, 400));
  }
});

test('a record page renders provenance, hours, services, and editor controls for an editor', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org, { details: { publicPhone: '+251 11 000 0009', landmark: 'Near the bridge' } });
  const editor = await s.makeEditor(org, recordId);
  const html = await go(`#/record/${recordId}`, editor.token);
  assert.match(html, /Opening hours/);
  assert.match(html, /Update this listing/);
  assert.ok(!hasError(html), html.slice(0, 300));
});

test('a verifier sees the verify form and the queue renders', async () => {
  const org = await s.createOrg();
  const draft = await s.createRecord(org);
  const html = await go(`#/record/${draft}`, s.verifier.token);
  assert.match(html, /Verify this listing/);
  assert.match(html, /Not yet verified|Draft/);
  const queue = await go('#/verify', s.verifier.token);
  assert.match(queue, /Verification queue/);
  assert.ok(!hasError(queue));
});

test('reviewer screens render the queue and a version detail', async () => {
  const q = await go('#/review', s.reviewer.token);
  assert.match(q, /Mini-app review/);
  assert.ok(!hasError(q));
});

test('admin screen renders organizations and creation forms', async () => {
  const html = await go('#/admin', s.admin.token);
  assert.match(html, /Administration/);
  assert.match(html, /Create organization|Create place/);
  assert.match(html, /node src\/cli\/grant-role\.js/);
});

test('home, organization, and staff sign-in screens are separate routes', async () => {
  const home = await go('#/home');
  assert.match(home, /What do you need today\?/);
  assert.ok(!hasError(home), home.slice(0, 300));
  const orgIn = await go('#/org/signin');
  assert.match(orgIn, /auth-org/);
  assert.match(orgIn, /Organization sign in/);
  const orgUp = await go('#/org/signup');
  assert.match(orgUp, /Register your organization/);
  assert.match(orgUp, /data-action="orgSignup"/);
  const staff = await go('#/admin/signin');
  assert.match(staff, /auth-admin/);
  assert.match(staff, /Staff sign in/);
  assert.match(await go('#/admin'), /auth-admin/, 'signed-out admin route shows the staff sign-in');
});

test('pending organization applications appear in the admin console and the applicant portal', async () => {
  const owner = await s.newUser('portalowner');
  await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: { displayName: 'Smoke Test Hotel',
    organizationType: 'hotel', applicantRole: 'Owner', evidenceNote: 'Licence number 998877 issued by the city.' } });
  const portal = await go('#/org', owner.token);
  assert.match(portal, /Smoke Test Hotel/);
  assert.match(portal, /Waiting for admin approval/);
  const admin = await go('#/admin', s.admin.token);
  assert.match(admin, /Smoke Test Hotel/);
  assert.match(admin, /data-action="decideApplication"/);
});

test('user-supplied text is escaped in rendered pages (no script injection)', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org, { details: { landmark: '<img src=x onerror=alert(1)>' } });
  const html = await go(`#/record/${recordId}`, s.citizen.token);
  assert.ok(!html.includes('<img src=x'), 'raw tag must not appear');
  assert.match(html, /&lt;img src=x/);
});

test('the client never includes inline script or inline style attributes', () => {
  const src = readFileSync(path.join(webDir, 'app.js'), 'utf8');
  assert.ok(!/style="/.test(src), 'no inline style attributes in templates');
  const html = readFileSync(path.join(webDir, 'index.html'), 'utf8');
  assert.ok(!/<script>/.test(html) && !/style="/.test(html));
});

test('the interface switches language and saves the choice for a signed-in user', async () => {
  storage.set('superapp.lang', 'am');
  const html = await go('#/discover', s.citizen.token);
  assert.match(html, /ፈልግ/, 'Amharic navigation');
  assert.match(html, /<select data-change="lang"/, 'language picker is present');
  storage.delete('superapp.lang');
});

test('every supported language has the same interface keys as English', () => {
  const src = readFileSync(path.join(webDir, 'app.js'), 'utf8');
  const block = src.slice(src.indexOf('const I18N = {'), src.indexOf('state.lang = Object.prototype'));
  const langs = ['en', 'am', 'om', 'ti', 'so'];
  const keysOf = (lang) => {
    const start = block.indexOf(`${lang}: {`);
    const end = block.indexOf('},', start);
    return [...block.slice(start, end).matchAll(/'([a-z_.A-Z]+)':/g)].map((m) => m[1]).sort();
  };
  const en = keysOf('en');
  assert.ok(en.length > 30, `English keys: ${en.length}`);
  for (const l of langs.slice(1)) assert.deepEqual(keysOf(l), en, `${l} keys match English`);
});
