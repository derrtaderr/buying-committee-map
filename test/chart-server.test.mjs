import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../src/chart/server.mjs';

const SAMPLE = new URL('../fixtures/northwind.account.json', import.meta.url);
const KEYS = ['LEADMAGIC_API_KEY', 'HUNTER_API_KEY', 'APOLLO_API_KEY', 'MILLIONVERIFIER_API_KEY'];
const KEEP = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const setKeys = (on) => { for (const k of KEYS) delete process.env[k]; if (on) { process.env.HUNTER_API_KEY = 'fake'; process.env.MILLIONVERIFIER_API_KEY = 'fake'; } };
test.after(() => { for (const k of KEYS) if (KEEP[k] === undefined) delete process.env[k]; else process.env[k] = KEEP[k]; });

async function start(t, opts = {}, change = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bcm-')); const file = join(dir, 'a.json');
  const a = JSON.parse(readFileSync(SAMPLE)); change(a); writeFileSync(file, JSON.stringify(a));
  const s = await serve({ file, port: 0, open: false, ...opts }); t.after(async () => { await s.close(); rmSync(dir, { recursive: true, force: true }); });
  const html = await (await fetch(s.url)).text(); const token = html.match(/name="token" content="([0-9a-f]+)"/)[1];
  const origin = new URL(s.url).origin;
  const call = (method, path, body, headers = {}) => fetch(origin + path, { method, headers: { 'x-token': token, origin, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const read = () => JSON.parse(readFileSync(file)); const get = async () => (await call('GET', '/api/account')).json();
  return { ...s, dir, file, html, token, origin, call, read, get };
}
// fetch will not let a test forge Host, so this one goes lower.
const raw = (url, { method = 'GET', path = '/', headers = {}, body } = {}) => new Promise((ok, no) => {
  const u = new URL(url); const r = http.request({ host: '127.0.0.1', port: u.port, method, path, headers }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => ok({ status: res.statusCode, body: b })); });
  r.on('error', no); r.end(body);
});

test('it listens on 127.0.0.1 only and sends a strict page policy', async (t) => {
  const s = await start(t); assert.equal(new URL(s.url).hostname, '127.0.0.1');
  const r = await fetch(s.url); const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/); assert.match(csp, /frame-ancestors 'none'/); assert.ok(!/unsafe/.test(csp)); assert.ok(s.token.length >= 32);
});
test('a save writes edits and leaves every other byte of meaning alone', async (t) => {
  const s = await start(t, {}, (a) => { a.somethingNew = { kept: true }; }); const before = s.read(); const { revision, account } = await s.get();
  const r = await s.call('PUT', '/api/edits', { revision, edits: { ...account.edits, people: { 'dana-whitfield': { note: 'met in May' } } } }); assert.equal(r.status, 200);
  const now = s.read(); assert.equal(now.edits.people['dana-whitfield'].note, 'met in May');
  assert.deepEqual({ ...now, edits: 0 }, { ...before, edits: 0 }); assert.deepEqual(readdirSync(s.dir), ['a.json']);
  assert.notEqual((await r.json()).revision, revision);
});
test('a file that changed underneath is not overwritten', async (t) => {
  const s = await start(t); const { revision, account } = await s.get(); const a = s.read(); a.people[0].title = 'Chair'; writeFileSync(s.file, JSON.stringify(a)); const bytes = readFileSync(s.file, 'utf8');
  const r = await s.call('PUT', '/api/edits', { revision, edits: { ...account.edits, removed: ['tom-achebe'] } });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /changed/); assert.equal(readFileSync(s.file, 'utf8'), bytes);
});
test('of two saves from the same version only one wins', async (t) => {
  const s = await start(t); const { revision, account } = await s.get();
  const rs = await Promise.all(['tom-achebe', 'elena-voss'].map((id) => s.call('PUT', '/api/edits', { revision, edits: { ...account.edits, removed: [id] } })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]); assert.equal(s.read().edits.removed.length, 1);
});
test('a symlink stays a symlink and the mode is kept', async (t) => {
  const s = await start(t); const link = join(s.dir, 'link.json'); symlinkSync(s.file, link); chmodSync(s.file, 0o600);
  const l = await serve({ file: link, port: 0, open: false }); t.after(() => l.close()); const o = new URL(l.url).origin; const token = (await (await fetch(l.url)).text()).match(/content="([0-9a-f]{32,})"/)[1];
  const h = { 'x-token': token, origin: o }; const { revision, account } = await (await fetch(`${o}/api/account`, { headers: h })).json();
  assert.equal((await fetch(`${o}/api/edits`, { method: 'PUT', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ revision, edits: account.edits }) })).status, 200);
  assert.ok(lstatSync(link).isSymbolicLink()); assert.equal(statSync(s.file).mode & 0o777, 0o600);
});
test('writes from anywhere else are refused', async (t) => {
  const s = await start(t); const { revision, account } = await s.get(); const body = { revision, edits: { ...account.edits, removed: ['tom-achebe'] } }; const before = readFileSync(s.file, 'utf8');
  assert.equal((await s.call('PUT', '/api/edits', body, { 'x-token': 'x' })).status, 403);
  assert.equal((await s.call('PUT', '/api/edits', body, { origin: 'http://evil.example' })).status, 403);
  assert.equal((await s.call('PUT', '/api/edits', body, { origin: 'null' })).status, 403);
  const host = new URL(s.url).host; const j = JSON.stringify(body);
  assert.equal((await raw(s.url, { method: 'PUT', path: '/api/edits', headers: { 'x-token': s.token }, body: j })).status, 403, 'no Origin');
  for (const h of ['evil.example', `evil.example:${new URL(s.url).port}`, '127.0.0.1:1']) assert.equal((await raw(s.url, { method: 'PUT', path: '/api/edits', headers: { host: h, origin: `http://${host}`, 'x-token': s.token }, body: j })).status, 403, h);
  const page = await raw(s.url, { headers: { host: 'evil.example' } }); assert.equal(page.status, 403); assert.ok(!page.body.includes(s.token));
  assert.equal((await s.call('GET', '/api/account', undefined, { 'x-token': '' })).status, 403);
  assert.equal(readFileSync(s.file, 'utf8'), before);
});
test('bad bodies, bad edits, bad paths', async (t) => {
  const s = await start(t); const { revision, account } = await s.get();
  assert.equal((await s.call('PUT', '/api/edits', { revision, edits: { ...account.edits, reports: { 'dana-whitfield': 'elena-voss', 'elena-voss': 'dana-whitfield' } } })).status, 400);
  assert.equal((await s.call('PUT', '/api/edits', { revision })).status, 400);
  assert.equal((await raw(s.url, { method: 'PUT', path: '/api/edits', headers: { origin: s.origin, 'x-token': s.token }, body: '{nope' })).status, 400);
  assert.equal((await s.call('PUT', '/api/edits', { revision, edits: account.edits, pad: 'x'.repeat(3e6) })).status, 413);
  for (const p of ['/../package.json', '/%2e%2e/%2e%2e/package.json', '/server.mjs', '/a.json', '/api/none']) assert.ok([403, 404].includes((await raw(s.url, { path: p, headers: { 'x-token': s.token } })).status), p);
});
test('names in the file never reach the page as HTML', async (t) => {
  const s = await start(t, {}, (a) => { a.people[0].name = '<img src=x onerror=alert(1)>'; a.company.name = '</title><script>alert(1)</script>'; });
  assert.ok(!s.html.includes('alert(1)'));
});
test('a broken file is a clear error at start', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bcm-')); const f = join(dir, 'x.json');
  await assert.rejects(serve({ file: f, port: 0 }), /can't find/i); writeFileSync(f, '{'); await assert.rejects(serve({ file: f, port: 0 }), /not valid JSON/); writeFileSync(f, '{}'); await assert.rejects(serve({ file: f, port: 0 }), /version/);
  rmSync(dir, { recursive: true });
});

// A stand-in for verified-email-finder. It records what it was asked and answers from the env.
const FAKE = `import{readFileSync,writeFileSync}from'node:fs';import{join}from'node:path';
const a=process.argv.slice(2);const out=a[a.indexOf('--out')+1];const csv=readFileSync(a[1],'utf8');
writeFileSync(process.env.FAKE_LOG,JSON.stringify({a,csv}));const m=process.env.FAKE_MODE;
if(m==='refuse'){console.error('refused: missing key(s), nothing was spent: HUNTER_API_KEY (for hunter)');process.exit(2)}
if(m==='slow')await new Promise(r=>setTimeout(r,600));
const h='First Name,Last Name,Company Domain';const row=csv.trim().split('\\n')[1];
if(m==='none')writeFileSync(join(out,'unresolved.csv'),h+',reason\\n'+row+',no-verified-address\\n');
else writeFileSync(join(out,'enriched.csv'),h+',email,email_source\\n'+row+','+(m==='junk'?'"=cmd|x"':'priya@northwind.example')+',hunter\\n');
writeFileSync(join(out,'ledger.json'),JSON.stringify({totals:{spent:0.0308}}));`;
async function emailStart(t, mode, change) {
  const d = mkdtempSync(join(tmpdir(), 'bcm-fake-')); const cmd = join(d, 'fake.mjs'); writeFileSync(cmd, FAKE); process.env.FAKE_LOG = join(d, 'log.json'); process.env.FAKE_MODE = mode;
  t.after(() => rmSync(d, { recursive: true, force: true })); setKeys(true);
  const s = await start(t, { emailCommand: [process.execPath, cmd] }, change); return { ...s, log: () => existsSync(join(d, 'log.json')) && JSON.parse(readFileSync(join(d, 'log.json'))) };
}
test('a found email is saved for that one person', async (t) => {
  const s = await emailStart(t, 'ok'); const r = await s.call('POST', '/api/email', { personId: 'priya-raman' }); const b = await r.json();
  assert.equal(r.status, 200); assert.equal(b.email, 'priya@northwind.example'); assert.equal(b.spent, 0.0308); assert.equal(s.read().edits.people['priya-raman'].email, 'priya@northwind.example');
  const { a, csv } = s.log(); assert.equal(a[0], 'enrich'); assert.equal(a[a.indexOf('--providers') + 1], 'hunter'); assert.ok(Number(a[a.indexOf('--max-cost') + 1]) <= 0.1);
  assert.equal(csv, 'First Name,Last Name,Company Domain\nPriya,Raman,northwind.example\n'); assert.equal((await s.get()).revision, b.revision);
});
test('a name full of shell characters is only ever text', async (t) => {
  const s = await emailStart(t, 'ok', (a) => { a.people[0].name = 'Eve $(touch pwned);"`x`'; }); await s.call('POST', '/api/email', { personId: 'dana-whitfield' });
  const { a, csv } = s.log(); assert.ok(!a.join(' ').includes('Eve')); assert.match(csv, /\$\(touch|x/);
});
test('an edit made during the lookup is kept', async (t) => {
  const s = await emailStart(t, 'slow'); const { revision, account } = await s.get(); const look = s.call('POST', '/api/email', { personId: 'priya-raman' });
  await new Promise((r) => setTimeout(r, 200)); assert.equal((await s.call('POST', '/api/email', { personId: 'elena-voss' })).status, 409);
  assert.equal((await s.call('PUT', '/api/edits', { revision, edits: { ...account.edits, removed: ['tom-achebe'] } })).status, 200); assert.equal((await look).status, 200);
  assert.deepEqual(s.read().edits.removed, ['tom-achebe']); assert.ok(s.read().edits.people['priya-raman'].email);
});
for (const [mode, say] of [['none', /no verified/i], ['refuse', /HUNTER_API_KEY/], ['junk', /not an email/i]]) test(`email ${mode}: says so and saves nothing`, async (t) => {
  const s = await emailStart(t, mode); const r = await s.call('POST', '/api/email', { personId: 'priya-raman' }); assert.equal(r.status, 422); assert.match((await r.json()).error, say); assert.deepEqual(s.read().edits.people, {});
});
test('not installed, no keys, no domain, one name, left, unknown', async (t) => {
  setKeys(true); const s = await start(t, { emailCommand: '/nowhere/verified-email-finder' }, (a) => { a.people[0].name = 'Cher'; a.people[1].status = 'left'; a.people[1].statusReason = 'x'; });
  const say = async (id) => (await (await s.call('POST', '/api/email', { personId: id })).json()).error;
  assert.match(await say('priya-raman'), /isn't installed/); assert.match(await say('dana-whitfield'), /first and last name/); assert.match(await say('marcus-oyelaran'), /left/); assert.match(await say('nobody'), /not on the chart/);
  setKeys(false); assert.match(await say('priya-raman'), /MILLIONVERIFIER_API_KEY/);
  setKeys(true); const n = await start(t, {}, (a) => { delete a.company.domain; }); assert.match((await (await n.call('POST', '/api/email', { personId: 'priya-raman' })).json()).error, /web address/);
});
