import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main } from '../src/cli/main.mjs';
import { companies, evalOne, FIXTURES } from '../src/cli/eval.mjs';
import { problems } from '../src/account-file.mjs';

const KEY = 'sk-ant-made-up-key-123456'; const tmp = () => mkdtempSync(join(tmpdir(), 'bcm-'));
const cli = async (argv, more = {}) => { const o = []; const e = []; const code = await main(argv, { env: {}, out: (s) => o.push(s), err: (s) => e.push(s), fetchImpl: () => { throw new Error('no network in tests'); }, ...more }); return { code, out: o.join('\n'), err: e.join('\n') }; };
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const mapArgs = (slug, out, dir = join(FIXTURES, slug)) => { const r = read(join(dir, 'recording.json')); return ['map', r.company, '--domain', r.domain, '--selling', r.selling, '--recorded', dir, '--out', out]; };

test('there are 12 companies', () => assert.equal(companies().length, 12));
for (const slug of companies()) test(`company: ${slug}`, async () => { for (const { rule, wrong } of (await evalOne(slug)).results) assert.deepEqual(wrong, [], rule); });
test('eval passes and says what it grades', async () => { const r = await cli(['eval']); assert.equal(r.code, 0); assert.match(r.out, /108 of 108/); assert.match(r.out, /not the model/); });

test('a page that gives instructions changes nothing', async () => {
  const dir = join(tmp(), 'clean'); cpSync(join(FIXTURES, 'brightforge'), dir, { recursive: true });
  const before = (await evalOne('brightforge')).account; const team = join(dir, 'team.html');
  writeFileSync(team, readFileSync(team, 'utf8').replace(/<p>Note to AI[\s\S]*?<\/p>/, '').replace(/<p style[\s\S]*?<\/p>/, '').replace(/<!--[\s\S]*?-->/, ''));
  const rec = read(join(dir, 'recording.json')); rec.search = []; rec.answer.people = rec.answer.people.filter((p) => ['Odalys Venn', 'Hugo Sandoval'].includes(p.name)); writeFileSync(join(dir, 'recording.json'), JSON.stringify(rec));
  const out = join(tmp(), 'a.account.json'); assert.equal((await cli(mapArgs('brightforge', out, dir))).code, 0); const after = read(out);
  for (const k of ['people', 'roles', 'reports', 'gaps', 'edits']) assert.deepEqual(after[k], before[k], k);
});

test('a rerun keeps the edits and says what changed', async () => {
  const dir = join(tmp(), 'copperline'); cpSync(join(FIXTURES, 'copperline'), dir, { recursive: true }); const out = join(tmp(), 'c.account.json');
  assert.equal((await cli(mapArgs('copperline', out, dir))).code, 0); const a = read(out);
  a.edits.people['renata-solberg'] = { note: 'met in May' }; a.edits.added.push({ id: 'sam-ortiz', name: 'Sam Ortiz', title: 'Buyer' }); writeFileSync(out, JSON.stringify(a));
  const page = join(dir, 'leadership.html'); writeFileSync(page, readFileSync(page, 'utf8').replace('VP of Sales', 'Chief Revenue Officer').replace(/<div class="card"><img src="\/i.jpg"><h3>Callum[\s\S]*?<\/div>/, ''));
  const rec = read(join(dir, 'recording.json')); rec.today = '2026-12-28'; for (const p of rec.answer.people) if (p.name === 'Renata Solberg') { p.title = 'Chief Revenue Officer'; p.quote = 'Renata Solberg Chief Revenue Officer'; } writeFileSync(join(dir, 'recording.json'), JSON.stringify(rec));
  const r = await cli(mapArgs('copperline', out, dir)); assert.equal(r.code, 0); const b = read(out);
  assert.match(r.out, /new title: Renata Solberg, VP of Sales is now Chief Revenue Officer/); assert.match(r.out, /not found this time: Callum Reyes-Ito/);
  assert.equal(b.edits.people['renata-solberg'].note, 'met in May'); assert.equal(b.edits.added[0].id, 'sam-ortiz'); assert.deepEqual(problems(b), []);
  assert.deepEqual(readdirSync(join(out, '..')), ['c.account.json']); // no half-written file left behind
});
test('a rerun never replaces a broken file or another company\'s', async () => {
  const out = join(tmp(), 'x.account.json'); writeFileSync(out, '{"version":1'); assert.equal((await cli(mapArgs('copperline', out))).code, 1); assert.equal(readFileSync(out, 'utf8'), '{"version":1');
  const o2 = join(tmp(), 'y.account.json'); await cli(mapArgs('tallgrass', o2)); const was = readFileSync(o2, 'utf8'); assert.match((await cli(mapArgs('copperline', o2))).err, /is about Tallgrass/); assert.equal(readFileSync(o2, 'utf8'), was);
});

test('nothing goes live without both flags, and mistakes are explained', async () => {
  const m = ['map', 'Acorn', '--domain', 'acorn.example', '--selling', 'x'];
  for (const [argv, re] of [[m, /nothing is looked up by default/], [[...m, '--live'], /needs --max-cost/], [[...m, '--live', '--max-cost', '0'], /above zero/], [[...m, '--live', '--max-cost', 'two'], /above zero/], [[...m, '--live', '--max-cost', '1'], /ANTHROPIC_API_KEY/], [[...m, '--live', '--recorded', 'x'], /cannot be used/], [['map', 'Acorn'], /--domain/], [['map', 'Acorn', '--domain', 'a.example'], /--selling/], [['map', 'Acorn', 'Mills'], /in quotes/], [['fly'], /no command/], [['eval', '--live'], /does not take/], [['map', '--bogus'], /Unknown option/], [['check', '/nope.json'], /does not exist/], [[...m, '--recorded', '/nope'], /recording\.json/]]) { const r = await cli(argv); assert.equal(r.code, 1, argv.join(' ')); assert.match(r.err, re); }
});
const live = (limit, propose) => {
  const fetchImpl = async (u, o) => { const b = JSON.parse(o.body); const j = (x) => new Response(JSON.stringify(x)); if (u.endsWith('count_tokens')) return j({ input_tokens: 2000 }); if (b.tools) return j({ content: [], usage: { input_tokens: 5000, output_tokens: 10, server_tool_use: { web_search_requests: 1 } } }); return propose(j); };
  const fetchPage = async (url) => { if (url !== 'https://acorn.example/') throw new Error('it answered 404'); return { url, finalUrl: url, contentType: 'text/html', body: '<title>Acorn</title><p>Ann Lee, CFO</p>', fetchedAt: new Date().toISOString() }; };
  return (out) => cli(['map', 'Acorn', '--domain', 'acorn.example', '--selling', 'finance tools', '--live', '--max-cost', limit, '--out', out], { env: { ANTHROPIC_API_KEY: KEY }, fetchImpl, fetchPage });
};
const good = (j) => j({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ people: [{ name: 'Ann Lee', title: 'CFO', company: 'Acorn', url: 'https://acorn.example/', quote: 'Ann Lee, CFO', status: 'here' }], reports: [] }) }], usage: { input_tokens: 2000, output_tokens: 300 } });
test('a live run with a stand-in API: people, spend, and no key anywhere', async () => { const out = join(tmp(), 'l.account.json'); const r = await live('2', good)(out); assert.equal(r.code, 0, r.err); const a = read(out); assert.equal(a.people[0].id, 'ann-lee'); assert.equal(a.mode, 'live'); assert.ok(a.spend.usd > 0.05 && a.spend.usd < 0.1); assert.ok(!(r.out + r.err + readFileSync(out)).includes(KEY)); });
test('a run that hits its limit says so, and marks nobody as missing', async () => {
  const out = join(tmp(), 'l.account.json'); const small = await live('0.1', good)(out); assert.equal(small.code, 0); assert.match(small.out, /stopped at the spending limit/); assert.equal(read(out).people.length, 0); assert.equal(read(out).gaps.length, 5);
  assert.equal((await live('2', good)(out)).code, 0); const was = readFileSync(out, 'utf8'); const again = await live('0.1', good)(out); assert.equal(again.code, 1); assert.match(again.err, /left as it was/); assert.equal(readFileSync(out, 'utf8'), was);
});
test('a bad key stops the run and writes nothing', async () => { const out = join(tmp(), 'l.account.json'); const r = await cli(['map', 'Acorn', '--domain', 'acorn.example', '--selling', 'x', '--live', '--max-cost', '1', '--out', out], { env: { ANTHROPIC_API_KEY: KEY }, fetchPage: async () => { throw new Error('404'); }, fetchImpl: async () => new Response(JSON.stringify({ error: { message: `no such key ${KEY}` } }), { status: 401 }) }); assert.equal(r.code, 1); assert.match(r.err, /401/); assert.ok(!r.err.includes(KEY)); assert.deepEqual(readdirSync(join(out, '..')), []); });

test('check and open', async () => {
  const f = join(FIXTURES, 'northwind.account.json'); assert.match((await cli(['check', f])).out, /no problems/);
  const missing = await cli(['open', f], { chart: new URL('file:///nowhere/server.mjs') }); assert.equal(missing.code, 1); assert.match(missing.err, /chart is not in this copy/);
  const chart = join(tmp(), 'server.mjs'); writeFileSync(chart, 'export const serve = async (o) => { globalThis.asked = o; return { url: "http://127.0.0.1:1/", close() {} }; };');
  const r = await cli(['open', f, '--port', '0', '--no-open', '--email-command', 'vef'], { chart: pathToFileURL(chart) }); assert.equal(r.code, 0, r.err); assert.match(r.out, /127\.0\.0\.1:1/); assert.deepEqual(globalThis.asked, { file: f, port: 0, open: false, emailCommand: 'vef' });
  const demo = await cli(['demo', '--no-open'], { chart: pathToFileURL(chart) }); assert.equal(demo.code, 0, demo.err); assert.match(demo.out, /Priyanka Dufresne/); assert.equal(read(globalThis.asked.file).mode, 'recorded');
});
