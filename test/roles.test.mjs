import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRules, readTitle, titleKey } from '../src/roles/titles.mjs';
import { assignRoles, guessReports } from '../src/roles/roles.mjs';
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
