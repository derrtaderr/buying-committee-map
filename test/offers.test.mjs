// Grades the saved answers to the department call. Offers without an answer yet are skipped, not passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkTeams } from '../src/roles/offer.mjs';
import { loadRules } from '../src/roles/titles.mjs';

const rules = loadRules(); const { offers } = JSON.parse(readFileSync(new URL('../fixtures/offers.json', import.meta.url), 'utf8'));
test('25 different offers, and every expected department is in the config', () => { assert.equal(new Set(offers.map((o) => o.selling)).size, 25); const ids = rules.departments.map((d) => d.id); for (const o of offers) for (const d of Object.values(o.expect).flat()) assert.ok(ids.includes(d), `${o.id}: ${d}`); });
for (const o of offers) test(`offer ${o.id}: ${o.selling}`, { skip: o.answer ? false : 'no model answer saved yet' }, () => {
  const p = checkTeams(o.answer, rules); assert.ok(p, 'the answer names no known department');
  for (const k of ['decides', 'runs']) assert.ok(o.expect[k].length ? o.expect[k].includes(p[k][0]) : !p[k].length, `${k}: got ${p[k].join(', ') || 'nobody'}, expected ${o.expect[k].join(' or ') || 'nobody'}`);
  for (const d of o.expect.not_stops) assert.ok(!p.stops.includes(d), `${d} buys it, so it cannot also stop it`);
});
