import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadRules, readTitle, titleKey } from '../src/roles/titles.mjs';
import { assignRoles, guessReports, readOffer } from '../src/roles/roles.mjs';
const rules = loadRules(); const P = (id, title, status = 'current') => ({ id, name: id, title, status });
for (const [t, rank, dept] of [
  ['Chief Executive Officer', 9, 'executive'], ['Co-Founder & CEO', 9, 'executive'], ['President and CEO', 9, 'executive'], ['CFO', 7, 'finance'], ['Founder & CTO', 7, 'engineering'], ['VP, Finance', 5, 'finance'], ['SVP Revenue Operations', 6, 'revops'],
  ['Head of Information Security Engineering', 4, 'security'], ['Executive Assistant to the CEO', 1, ''], ['Chief of Staff', 3, ''], ['Independent Director', 0, ''], ['Chair of the Board', 0, ''], ['Chairman & CEO', 9, 'executive'], ['Product Marketing Manager', 2, 'product'],
  ['Director of Happiness', 3, ''], ['Sr. Dir. of Sales Ops', 3, 'revops'], ['General Counsel', 7, 'legal'], ['Vice President of People Operations', 5, 'people'], ['Italian Pastry Chef', 1, '']]) test(`title: ${t}`, () => { const r = readTitle(t, rules); assert.deepEqual([r.rank, r.dept], [rank, dept]); });
test('short and long titles are the same job', () => { assert.equal(titleKey('VP of Sales'), titleKey('Vice President, Sales')); assert.equal(titleKey('CFO'), titleKey('Chief Financial Officer')); });
test('an offer the rules do not know names no owner', () => { assert.equal(readOffer('artisanal candles', rules), null); const r = assignRoles([P('a', 'VP Sales'), P('b', 'CFO')], 'artisanal candles', rules); assert.deepEqual(r.roles.map((x) => x.role), ['signs']); assert.ok(r.gaps.some((g) => g.role === 'decides' && g.ask)); });
test('someone who left and a board member hold no part', () => assert.deepEqual(assignRoles([P('a', 'VP Sales', 'left'), P('b', 'Independent Director'), P('c', 'CFO', 'left')], 'sales tools', rules).roles, []));
test('one clear boss or no line', () => {
  const g = (...l) => guessReports(l, rules).map((r) => `${r.personId}>${r.managerId}`);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales'), P('c', 'CEO')), ['m>v', 'v>c']);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales'), P('w', 'VP Sales')), []);
  assert.deepEqual(g(P('m', 'Sales Manager'), P('v', 'VP Sales', 'left'), P('c', 'CEO')), []);
  assert.deepEqual(g(P('x', 'Wizard'), P('c', 'CEO')), []); assert.deepEqual(g(P('f', 'CFO'), P('c', 'CEO'), P('d', 'CEO')), []);
});
test('a broken rules file says what is wrong', () => { const f = join(mkdtempSync(join(tmpdir(), 'bcm-')), 'r.json'); writeFileSync(f, JSON.stringify({ ...rules, alwaysStops: ['lawyers'] })); assert.throws(() => loadRules(f), /does not exist: lawyers/); writeFileSync(f, '{'); assert.throws(() => loadRules(f), /cannot read the title rules/); });
