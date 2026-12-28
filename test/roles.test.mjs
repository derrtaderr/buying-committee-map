import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRules, readTitle, titleKey } from '../src/roles/titles.mjs';
import { assignRoles, guessReports, replaced } from '../src/roles/roles.mjs';
import { fromWords } from '../src/roles/offer.mjs';
const rules = loadRules(); const P = (id, title, status = 'current') => ({ id, name: id, title, status });
for (const [t, rank, dept] of [
  ['Chief Executive Officer', 9, 'executive'], ['Co-Founder & CEO', 9, 'executive'], ['President and CEO', 9, 'executive'], ['CFO', 7, 'finance'], ['Founder & CTO', 7, 'engineering'], ['VP, Finance', 5, 'finance'], ['SVP Revenue Operations', 6, 'revops'],
  ['Head of Information Security Engineering', 4, 'security'], ['Executive Assistant to the CEO', 1, ''], ['Chief of Staff', 3, ''], ['Independent Director', 0, ''], ['Chair of the Board', 0, ''], ['Chairman & CEO', 9, 'executive'], ['Product Marketing Manager', 2, 'product'],
  ['Director of Happiness', 3, ''], ['Sr. Dir. of Sales Ops', 3, 'revops'], ['General Counsel', 7, 'legal'], ['Vice President of People Operations', 5, 'people'], ['Italian Pastry Chef', 1, '']]) test(`title: ${t}`, () => { const r = readTitle(t, rules); assert.deepEqual([r.rank, r.dept], [rank, dept]); });
test('short and long titles are the same job', () => { assert.equal(titleKey('VP of Sales'), titleKey('Vice President, Sales')); assert.equal(titleKey('CFO'), titleKey('Chief Financial Officer')); });
test('an offer the rules do not know names no owner', () => { assert.equal(fromWords('artisanal candles', rules).source, 'none'); const r = assignRoles([P('a', 'VP Sales'), P('b', 'CFO')], 'artisanal candles', rules); assert.deepEqual(r.roles.map((x) => x.role), ['signs']); assert.ok(r.gaps.some((g) => g.role === 'decides' && g.ask)); });
test('someone who left and a board member hold no part', () => assert.deepEqual(assignRoles([P('a', 'VP Sales', 'left'), P('b', 'Independent Director'), P('c', 'CFO', 'left')], 'sales tools', rules).roles, []));
test('one clear boss or no line', () => {
  const g = (...l) => guessReports(l, rules).map((r) => `${r.personId}>${r.managerId}`);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales'), P('c', 'CEO')), ['m>v', 'v>c']);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales'), P('w', 'VP Sales')), []);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales', 'left'), P('c', 'CEO')), []);
  assert.deepEqual(g(P('x', 'Wizard'), P('c', 'CEO')), []); assert.deepEqual(g(P('f', 'CFO'), P('c', 'CEO'), P('d', 'CEO')), []);
});
test('a broken rules file says what is wrong', () => { const f = join(mkdtempSync(join(tmpdir(), 'bcm-')), 'r.json'); writeFileSync(f, JSON.stringify({ ...rules, alwaysStops: ['lawyers'] })); assert.throws(() => loadRules(f), /does not exist: lawyers/); writeFileSync(f, '{'); assert.throws(() => loadRules(f), /cannot read the title rules/); });
for (const [t, rank, dept] of [
  ['Chief Talent Officer', 7, 'people'], ['HRIS Manager', 2, 'people'], ['Director of Total Rewards', 3, 'people'], ['SOC Manager', 2, 'security'], ['Director, GRC', 3, 'security'], ['Head of Physical Security', 4, 'operations'], ['Social Security Specialist', 1, 'people'], ['IT Sourcing Manager', 2, 'procurement'],
  ['Deputy General Counsel', 4, 'legal'], ['Deputy Chief Information Security Officer', 5, 'security'], ['Associate General Counsel', 4, 'legal'], ['CEO, Canada', 5, 'executive'], ['Chief Executive Officer - North America', 5, 'executive'], ['Managing Director, Asia Pacific', 5, 'executive'], ['Group Chief Executive', 9, 'executive'], ['Finance Director', 7, 'finance'], ['Director of Finance', 3, 'finance'], ['Regional Finance Director, EMEA', 3, 'finance'], ['Vice President, Sales, Canada', 5, 'sales']]) test(`title: ${t}`, () => { const r = readTitle(t, rules); assert.deepEqual([r.rank, r.dept], [rank, dept]); });
test('employee access management is a security tool', () => { assert.deepEqual(fromWords('employee access management', rules).decides, ['security']); assert.deepEqual(fromWords('employee onboarding software', rules).decides, ['people']); });
test('nobody at the normal level leaves the part empty', () => {
  const parts = (list, sell = 'expense tools') => assignRoles(list, sell, rules).roles.map((r) => `${r.personId}:${r.role}`);
  assert.deepEqual(parts([P('c', 'Controller')]), ['c:runs']); assert.deepEqual(parts([P('d', 'HR Director'), P('e', 'Director of Talent'), P('h', 'Head of People')], 'payroll').filter((x) => x.endsWith('uses')), []);
  assert.deepEqual(parts([P('m', 'CEO, Canada')]), []); assert.deepEqual(parts([P('f', 'Finance Director'), P('p', 'Chief People Officer')], 'payroll').sort(), ['f:signs', 'p:decides']);
});

// 2026-12-27, the first real company: three finance chiefs, two of them from pages years old.
const at = (d, own = false) => [{ kind: 'page', url: 'https://x.example/p', quote: 'q', fetchedAt: '2026-12-27T09:00:00Z', ...(own ? {} : { publishedAt: d }) }];
const who = (id, title, status, sources) => ({ id, name: id, title, status, sources });
test('someone known only from an old page gives way to someone current in the same department', () => {
  const people = [who('new-cfo', 'Chief Financial Officer', 'current', at('', true)), who('old-cfo', 'Chief Financial Officer', 'check', at('2019-05-29')), who('new-cco', 'Chief Commercial Officer', 'current', at('', true)), who('old-cro', 'Chief Revenue Officer', 'check', at('2023-08-02'))];
  const plan = { decides: ['sales'], runs: ['sales'], uses: [], stops: [] }; const { roles } = assignRoles(people, plan, loadRules()); const has = (r) => roles.filter((x) => x.role === r).map((x) => x.personId);
  assert.deepEqual(has('signs'), ['new-cfo']); assert.deepEqual(has('decides'), ['new-cco']);
});
test('with nobody current in the job, the old name still fills it, and stays marked', () => {
  const { roles } = assignRoles([who('old-cfo', 'Chief Financial Officer', 'check', at('2019-05-29')), who('ceo', 'Chief Executive Officer', 'current', at('', true))], { decides: [], runs: [], uses: [], stops: [] }, loadRules());
  assert.deepEqual(roles.filter((r) => r.role === 'signs').map((r) => r.personId), ['old-cfo']);
});
test('a "check" with a recent source keeps its part', () => {
  const { roles } = assignRoles([who('a', 'Chief Financial Officer', 'current', at('', true)), who('b', 'Chief Financial Officer', 'check', at('2026-11-02'))], { decides: [], runs: [], uses: [], stops: [] }, loadRules());
  assert.equal(roles.filter((r) => r.role === 'signs').length, 2);
});
test('an old name whose exact job has a current holder comes off the list, with the reason', () => {
  const people = [who('new-cfo', 'CFO', 'current', at('', true)), who('old-cfo', 'Chief Financial Officer', 'check', at('2019-05-29')), who('old-vp', 'VP of Sales', 'check', at('2023-01-01')), who('new-vp', 'VP of Sales', 'current', at('', true)), who('left-cfo', 'CFO', 'left', at('2019-01-01'))];
  const r = replaced(people, loadRules()); assert.deepEqual(r.people.map((p) => p.id), ['new-cfo', 'old-vp', 'new-vp', 'left-cfo']); // a company can have several VPs of Sales
  assert.match(r.refusals[0].reason, /2019-05-29/); assert.match(r.refusals[0].reason, /new-cfo/);
  assert.equal(replaced(people, loadRules(), new Set(['old-cfo'])).people.length, 5, 'someone the rep already has on the map stays');
});
// 2026-12-27, a real company: the outgoing chief revenue officer was put beside the new chief sales officer as the one who decides.
test('someone a recent page says is going gives way to the current person as senior, and holds the part when nobody else does', async () => {
  const { readFileSync } = await import('node:fs'); const { assignRoles: assign } = await import('../src/roles/roles.mjs');
  const rules = JSON.parse(readFileSync(new URL('../config/title-rules.json', import.meta.url), 'utf8')); const src = [{ kind: 'page', url: 'https://acorn.example/n', fetchedAt: '2026-12-27T09:00:00Z', publishedAt: '2026-06-29' }];
  const going = { id: 'ann', name: 'Ann Lee', title: 'Chief Revenue Officer', status: 'check', statusReason: 'the reader thought a page might say they left', sources: src }; const now = { id: 'ray', name: 'Ray Poe', title: 'Chief Sales Officer', status: 'current', sources: src };
  const plan = { decides: ['sales'], runs: ['sales'], uses: ['sales'], stops: [] }; const who = (l) => assign(l, plan, rules).roles.filter((r) => r.role === 'decides').map((r) => r.personId);
  assert.deepEqual(who([going, now]), ['ray']); assert.deepEqual(who([going]), ['ann']);
});
// 2026-12-27, a real company: its head of revenue was read as sales staff, so nobody was put down as the one who decides.
test('a revenue officer leads sales with or without the word chief; a compliance or security officer is still staff', () => {
  for (const t of ['Interim Global Revenue Officer', 'Global Revenue Officer', 'Chief Revenue Officer']) { const r = readTitle(t, rules); assert.deepEqual([r.rank, r.dept], [7, 'sales'], t); }
  assert.equal(readTitle('Deputy Chief Revenue Officer', rules).rank, 5); assert.equal(readTitle('Global Revenue Officer, EMEA', rules).rank, 5);
  for (const t of ['Compliance Officer', 'Security Officer', 'Marketing Officer']) assert.equal(readTitle(t, rules).rank, 1, t);
  assert.deepEqual(assignRoles([P('ann', 'Interim Global Revenue Officer')], { decides: ['sales'], runs: ['revops', 'sales'], uses: ['sales'], stops: [] }, rules).roles.map((r) => r.role), ['decides']);
});
// 2026-12-27, ten real companies: once their operations people were found, the sales chiefs lost the decision to them.
test('the sales chief decides over a revenue operations lead, who runs it; without a chief the lead still decides', () => {
  const plan = { decides: ['revops', 'sales'], runs: ['revops', 'sales'], uses: ['sales', 'revops'], stops: [] }; const parts = (l) => Object.fromEntries(['decides', 'runs'].map((k) => [k, assignRoles(l, plan, rules).roles.filter((r) => r.role === k).map((r) => r.personId)]));
  const cro = P('cro', 'Chief Revenue Officer'); const svp = P('svp', 'SVP, Revenue Operations'); const mgr = P('mgr', 'Manager, Revenue Operations');
  assert.deepEqual(parts([cro, svp, mgr]), { decides: ['cro'], runs: ['svp'] }); assert.deepEqual(parts([cro, mgr]), { decides: ['cro'], runs: ['mgr'] });
  assert.deepEqual(parts([svp, mgr]).decides, ['svp']); assert.deepEqual(parts([P('vp', 'VP of Sales'), svp]).decides, ['svp']);
});
