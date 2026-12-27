// Who buys it: the user's word, then a model that sees only the offer, then the words in the config.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { askTeams, fromTeams, fromWords, checkTeams } from '../src/roles/offer.mjs';
import { assignRoles } from '../src/roles/roles.mjs';
import { loadRules, readTitle } from '../src/roles/titles.mjs';
import { makeClaude } from '../src/research/claude.mjs';
import { LimitReached, makeBudget } from '../src/research/budget.mjs';
import { main } from '../src/cli/main.mjs';
import { FIXTURES } from '../src/cli/eval.mjs';

const rules = loadRules(); const P = (id, title, status = 'current') => ({ id, name: id, title, status });
const said = (more = {}) => ({ decides: ['operations'], runs: ['logistics', 'operations'], uses: ['logistics'], stops: ['it'], why: 'Vans belong to operations.', ...more });
const parts = (people, plan) => { const r = assignRoles(people, plan, rules); return { got: r.roles.map((x) => `${x.personId}:${x.role}`).sort(), gaps: r.gaps.map((g) => g.role), roles: r.roles }; };

test('unknown departments are dropped, and an answer with none left is no answer', () => {
  const p = checkTeams(said({ decides: ['wizardry', 'operations', 'operations'], runs: 'x' }), rules); assert.deepEqual(p.decides, ['operations']); assert.deepEqual(p.runs, []); assert.equal(p.source, 'model');
  assert.equal(checkTeams(said({ decides: ['wizardry'], runs: ['x'], uses: ['y'], stops: [] }), rules), null); for (const x of [null, 3, [], {}]) assert.equal(checkTeams(x, rules), null);
  const none = checkTeams({ decides: [], runs: [], uses: [], stops: [], why: 'No department buys candles.' }, rules); assert.equal(none.source, 'model'); assert.deepEqual(none.decides, []);
});
test('the user\'s teams beat the model, and the model is not asked', async () => {
  let asked = 0; const p = await askTeams({ selling: 'fleet telematics', teams: fromTeams('Operations, it', rules), provider: { teams: async () => { asked++; return said(); } }, rules }); assert.equal(asked, 0); assert.equal(p.source, 'you'); assert.deepEqual([p.decides, p.runs, p.uses], [['operations', 'it'], ['operations', 'it'], ['operations', 'it']]);
  assert.throws(() => fromTeams('Operations, Wizards', rules), /Wizards.*Operations/s); assert.throws(() => fromTeams(' , ', rules), /--teams/);
});
test('the model beats the words, and the words step in when it fails or is not there', async () => {
  const go = (provider) => askTeams({ selling: 'payroll', teams: null, provider, rules }); assert.deepEqual((await go({ teams: async () => said() })).decides, ['operations']);
  for (const f of [async () => { throw new Error('busy'); }, async () => said({ decides: ['x'], runs: [], uses: [], stops: [] })]) { const p = await go({ teams: f }); assert.equal(p.source, 'words'); assert.deepEqual(p.decides, ['people']); assert.ok(p.failed); }
  const p = await go({}); assert.equal(p.source, 'words'); assert.equal(p.failed, undefined); assert.equal(fromWords('artisanal candles', rules).source, 'none'); await assert.rejects(go({ teams: async () => { throw new LimitReached('limit'); } }), LimitReached);
});
test('the call holds the offer and the departments, and nothing about the company', async () => {
  const sent = []; const c = makeClaude({ key: 'k', budget: makeBudget(1), fetchImpl: async (u, o) => { sent.push(o.body); return new Response(JSON.stringify(u.endsWith('count_tokens') ? { input_tokens: 900 } : { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(said()) }], usage: { input_tokens: 900, output_tokens: 200 } })); } });
  assert.deepEqual(await c.teams({ selling: 'fleet telematics', departments: rules.departments, company: { name: 'Acorn Mills' }, pages: ['SECRET'] }), said()); const b = JSON.parse(sent.at(-1)); assert.match(b.model, /haiku/); assert.ok(!('tools' in b)); assert.ok(!sent.join().includes('Acorn') && !sent.join().includes('SECRET')); assert.match(b.messages[0].content, /fleet telematics/);
  assert.deepEqual(b.output_config.format.schema.properties.decides.items.enum, rules.departments.map((d) => d.id));
  const poor = makeClaude({ key: 'k', budget: makeBudget(0.001), fetchImpl: async (u) => { assert.ok(u.endsWith('count_tokens')); return new Response('{"input_tokens":900}'); } }); await assert.rejects(poor.teams({ selling: 'x', departments: rules.departments }), LimitReached);
});

test('a deciding department led by a director or manager: they run it, and "decides" stays empty; a "Head of" with nobody above decides', () => {
  assert.deepEqual(parts([P('h', 'Head of Operations'), P('c', 'CFO')], checkTeams(said({ stops: [] }), rules)).got, ['c:signs', 'h:decides']);
  assert.deepEqual(parts([P('h', 'Head of Operations'), P('v', 'VP Operations')], checkTeams(said({ stops: [] }), rules)).got.filter((x) => x.endsWith('decides')), ['v:decides']);
  for (const t of ['Director of Operations', 'Operations Manager']) { const r = parts([P('a', t), P('c', 'CFO')], checkTeams(said({ stops: [] }), rules)); assert.deepEqual(r.got, ['a:runs', 'c:signs'], t); assert.ok(r.gaps.includes('decides')); }
  assert.deepEqual(parts([P('v', 'VP Operations'), P('a', 'Fleet Manager')], checkTeams(said(), rules)).got, ['a:runs', 'v:decides']);
  assert.deepEqual(parts([P('a', 'Director of Procurement'), P('c', 'CFO')], checkTeams(said({ decides: ['procurement', 'finance'], runs: ['procurement'], uses: [] }), rules)).got, ['a:runs', 'c:signs']); // the next department is not pulled in
  assert.deepEqual(parts([P('x', 'Operations Analyst')], checkTeams(said({ uses: [] }), rules)).got, []);
});
test('a department that buys it cannot also stop it', () => {
  assert.deepEqual(parts([P('a', 'Director of Procurement'), P('g', 'General Counsel')], checkTeams(said({ decides: ['procurement'], runs: ['procurement'], uses: [], stops: ['procurement'] }), rules)).got, ['a:runs', 'g:stops']);
  assert.deepEqual(parts([P('c', 'CISO'), P('d', 'Director of Security')], checkTeams(said({ decides: ['security'], runs: ['it'], uses: [], stops: [] }), rules)).got, ['c:decides']);
  assert.deepEqual(parts([P('c', 'CISO'), P('i', 'IT Director')], checkTeams(said({ decides: ['security'], runs: ['it'], uses: [], stops: ['it'] }), rules)).got, ['c:decides', 'i:runs']);
});
test('the reason on a part says why that department', () => { const r = parts([P('v', 'VP Operations'), P('g', 'General Counsel')], checkTeams(said(), rules)).roles; assert.match(r.find((x) => x.role === 'decides').why, /Vans belong to operations/); assert.doesNotMatch(r.find((x) => x.role === 'stops').why, /Vans/); assert.match(parts([P('v', 'VP Operations')], fromTeams('operations', rules)).roles[0].why, /you said/i); });
test('the president signs when nobody else runs the company', () => { assert.deepEqual(parts([P('p', 'President')], fromWords('candles', rules)).got, ['p:signs']); assert.deepEqual(parts([P('p', 'President'), P('e', 'CEO')], fromWords('candles', rules)).got, ['e:signs']); assert.deepEqual(parts([P('k', 'EVP and Chief Financial Officer'), P('a', 'Vice President and Chief Accounting Officer')], fromWords('spend', rules)).got, ['a:runs', 'k:decides', 'k:signs']); });
for (const [t, rank, dept] of [['Director of Quality', 3, 'quality'], ['VP of Field Operations', 5, 'field service'], ['Field Service Manager', 2, 'field service'], ['Customer Service Manager', 2, 'success'], ['Director of Development', 3, 'fundraising'], ['Business Development Manager', 2, 'sales'], ['Software Development Manager', 2, 'engineering'], ['Grants Manager', 2, 'fundraising'], ['Leiterin Qualitätssicherung', 4, 'quality'], ['Leiter Einkauf', 4, 'procurement'], ['Geschäftsführerin', 9, 'executive']]) test(`title: ${t}`, () => { const r = readTitle(t, rules); assert.deepEqual([r.rank, r.dept], [rank, dept]); });
test('the words know the offers that used to match nothing', () => { for (const [s, d] of [['field service management', 'field service'], ['workforce scheduling software', 'people'], ['supplier quality software', 'quality'], ['compliance automation', 'legal'], ['donor management software', 'fundraising'], ['procurement software', 'procurement'], ['fleet telematics', 'logistics'], ['inventory management software', 'logistics'], ['spend management platform', 'finance']]) assert.equal(fromWords(s, rules).decides[0], d, s); });

const cli = async (argv, more = {}) => { const o = []; const e = []; const code = await main(argv, { env: {}, out: (s) => o.push(s), err: (s) => e.push(s), fetchImpl: () => { throw new Error('no network'); }, ...more }); return { code, out: o.join('\n'), err: e.join('\n') }; };
test('the run says which was used, and a saved answer counts only for its own offer', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'bcm-')), 'c'); cpSync(join(FIXTURES, 'copperline'), dir, { recursive: true }); const f = join(dir, 'recording.json'); const rec = JSON.parse(readFileSync(f)); rec.teams = said({ decides: ['sales'], runs: ['revops'], uses: ['sales'], why: 'Reps live in it.' }); writeFileSync(f, JSON.stringify(rec));
  const go = async (sell, ...more) => { const out = join(mkdtempSync(join(tmpdir(), 'bcm-')), 'a.account.json'); const r = await cli(['map', rec.company, '--domain', rec.domain, '--selling', sell, '--recorded', dir, '--out', out, ...more]); assert.equal(r.code, 0, r.err); return { ...r, a: JSON.parse(readFileSync(out)) }; };
  const m = await go(rec.selling); assert.equal(m.a.run.offer.source, 'model'); assert.equal(m.a.run.offer.why, 'Reps live in it.'); assert.match(m.out, /Who buys it: Sales.*model/s); assert.ok(m.a.roles.some((r) => /Reps live in it/.test(r.why)));
  const w = await go('payroll'); assert.equal(w.a.run.offer.source, 'words'); assert.match(w.out, /Who buys it: People.*title-rules\.json/s); const y = await go('payroll', '--teams', 'Finance'); assert.equal(y.a.run.offer.source, 'you'); assert.match(y.out, /Who buys it: Finance.*--teams/s); assert.match((await go('candles')).out, /Who buys it: not known.*--teams/s);
  const bad = await cli(['map', 'x', '--domain', 'x.example', '--selling', 'x', '--recorded', dir, '--teams', 'Wizards']); assert.equal(bad.code, 1); assert.match(bad.err, /Wizards/);
});
test('no department that may buy it is listed as one that can stop it, first choice or not', () => {
  assert.deepEqual(parts([P('v', 'VP Operations'), P('i', 'CIO'), P('g', 'General Counsel')], fromTeams('Operations, IT', rules)).got, ['g:stops', 'i:runs', 'v:decides'].filter((x) => x !== 'i:runs'));
  assert.ok(!parts([P('q', 'VP Quality'), P('p', 'Head of Procurement')], checkTeams(said({ decides: ['quality', 'procurement'], runs: ['quality'], uses: [], stops: ['procurement'] }), rules)).got.includes('p:stops'));
});
test('a manager for one region uses it and does not run it for the company', () => assert.deepEqual(parts([P('v', 'VP Operations'), P('r', 'Regional Operations Manager, Midwest')], fromTeams('operations', rules)).got, ['r:uses', 'v:decides']));
