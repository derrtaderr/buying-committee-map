import test from 'node:test';
import assert from 'node:assert/strict';
import { makeApollo } from '../src/research/apollo.mjs';
import { makeBudget } from '../src/research/budget.mjs';
import { loadRules } from '../src/roles/titles.mjs';

const rules = loadRules(); const plan = { decides: ['revops', 'sales'], runs: ['revops', 'sales'], uses: ['sales', 'revops'], stops: [] };
function fake(byTitle) {
  const calls = []; const fetchImpl = async (u) => { const url = new URL(u); const q = url.searchParams; calls.push({ path: url.pathname, q });
    const body = url.pathname.endsWith('/match') ? { person: { id: q.get('id') } } : { people: byTitle(q) }; return { ok: true, json: async () => body }; };
  return { calls, budget: makeBudget(1), get apollo() { return makeApollo({ key: 'made-up-key', budget: this.budget, fetchImpl }); } };
}
const P = (id, title) => ({ id, title });

test('it asks for the jobs that would run it and use it, and spends nothing to look', async () => {
  const f = fake((q) => (q.getAll('person_titles[]').includes('revenue operations')
    ? [P('mgr', 'Manager, Sales Operations'), P('emea', 'VP, Revenue Operations, EMEA'), P('cook', 'Head of Catering'), P('vp', 'VP of Revenue Operations'), P('rep', 'Sales Operations Analyst'), ...Array.from({ length: 9 }, (_, i) => P(`d${i}`, 'Director, Revenue Operations'))]
    : [P('m1', 'Regional Sales Manager'), P('m2', 'Sales Manager'), P('m3', 'Sales Development Manager'), P('m4', 'Sales Manager'), P('boss', 'VP of Sales'), P('mgr', 'Manager, Sales Operations')]));
  const got = (await f.apollo.list('acorn.example', 30, { plan, rules })).map((p) => p.id);
  assert.equal(got.length, 11); assert.deepEqual(got.slice(0, 2), ['vp', 'emea']); assert.ok(got.slice(2, 8).every((x) => /^d\d$/.test(x))); assert.deepEqual(got.slice(8), ['m2', 'm3', 'm4']);
  assert.equal(f.budget.spent, 0); assert.ok(f.calls.every((c) => c.path.endsWith('/api_search')));
});
test('one team that both runs and uses it is asked about once, and an unknown offer falls back to the senior list', async () => {
  const f = fake(() => [P('a', 'Marketing Manager')]); assert.equal((await f.apollo.list('acorn.example', 30, { plan: { runs: ['marketing'], uses: ['marketing'] }, rules })).length, 1); assert.equal(f.calls.length, 1);
  const g = fake(() => [P('a', 'CEO')]); assert.equal((await g.apollo.list('acorn.example', 5, { plan: { runs: [], uses: [] }, rules })).length, 1); assert.equal(g.calls[0].q.get('per_page'), '5'); assert.equal(g.calls[0].q.has('person_titles[]'), false);
});
test('a record never asks for a personal email or a phone, which would cost more', async () => {
  const f = fake(() => []); await f.apollo.record({ id: 'x' }); assert.equal(f.calls[0].q.get('reveal_phone_number'), 'false'); assert.equal(f.calls[0].q.get('reveal_personal_emails'), 'false'); assert.equal(f.budget.spent, 0.02);
});
