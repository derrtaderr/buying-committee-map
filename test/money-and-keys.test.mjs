import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { LimitReached, makeBudget, tokensUsd, usageUsd } from '../src/research/budget.mjs';
import { makeClaude, SEARCH_WORST } from '../src/research/claude.mjs';
import { makeApollo, readRecord } from '../src/research/apollo.mjs';
import { makeCompany } from '../src/checks/company.mjs';

const KEY = 'sk-ant-made-up-key-123456'; const json = (b, status = 200, headers = {}) => new Response(JSON.stringify(b), { status, headers });
const company = makeCompany('Acorn Mills', 'acorn.example'); const pages = [{ url: 'https://acorn.example/team', text: 'Ann Lee, CFO' }];
const answer = (o, more = {}) => json({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 1000, output_tokens: 500 }, ...more });

test('a call that could pass the limit is never made', async () => {
  const b = makeBudget(1); let calls = 0; const pay = (worst, cost) => b.pay(worst, 'it', async () => { calls++; }, () => cost);
  await pay(0.9, 0.3); await assert.rejects(pay(0.8, 0), LimitReached); assert.equal(calls, 1); await pay(0.7, 0.7); assert.ok(Math.abs(b.spent - 1) < 1e-9);
});
test('two calls at once cannot both use the same room', async () => { const b = makeBudget(1); const r = await Promise.allSettled([1, 2].map(() => b.pay(0.6, 'it', async () => {}, () => 0.6))); assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'rejected']); });
test('a call with no answer counts in full, and a refused one costs nothing', async () => { const b = makeBudget(1); await assert.rejects(b.pay(0.2, 'it', async () => { throw new Error('lost'); }, () => 0)); assert.equal(b.spent, 0.2); await assert.rejects(b.pay(0.2, 'it', async () => { throw Object.assign(new Error('401'), { unbilled: true }); }, () => 0)); assert.equal(b.spent, 0.2); });
test('a limit has to be an amount above zero', () => { for (const x of [0, -1, NaN, Infinity]) assert.throws(() => makeBudget(x), /above zero/); });
test('prices add up', () => { assert.equal(tokensUsd('claude-opus-5-6', 1e6, 1e6), 24); assert.equal(tokensUsd('claude-haiku-5-5', 200_000, 0), 0.1); assert.ok(Math.abs(usageUsd('claude-haiku-5-5', { input_tokens: 10_000, output_tokens: 100, server_tool_use: { web_search_requests: 1 } }) - 0.01105) < 1e-9); });

test('reading: pages are wrapped, the key is only in the header, and the size is counted first', async () => {
  const sent = []; const budget = makeBudget(5);
  const c = makeClaude({ key: KEY, budget, fetchImpl: async (u, o) => { sent.push({ u, o, b: JSON.parse(o.body) }); return u.endsWith('count_tokens') ? json({ input_tokens: 900 }) : answer({ people: [], reports: [] }); } });
  assert.deepEqual(await c.propose({ company, pages }), { people: [], reports: [] });
  assert.deepEqual(sent.map((s) => s.u.split('/').pop()), ['count_tokens', 'messages']); const { b, o } = sent[1];
  assert.equal(b.model, 'claude-opus-5-6'); assert.ok(!('temperature' in b) && !('tool_choice' in b)); assert.ok(!o.body.includes(KEY)); assert.equal(o.headers['x-api-key'], KEY); assert.equal(o.redirect, 'error');
  assert.match(b.messages[0].content, /--([0-9a-f]{32}) PAGE 1 "https:\/\/acorn\.example\/team"\nAnn Lee, CFO\n--\1 END PAGE 1/); assert.ok(Math.abs(budget.spent - (1000 * 4 + 500 * 20) / 1e6) < 1e-9);
});
test('reading stops before the limit, without the paid call', async () => { const seen = []; const c = makeClaude({ key: KEY, budget: makeBudget(0.05), fetchImpl: async (u) => { seen.push(u); return json({ input_tokens: 900 }); } }); await assert.rejects(c.propose({ company, pages }), LimitReached); assert.deepEqual(seen.map((u) => u.split('/').pop()), ['count_tokens']); });
test('without a count, the worst case is one token per byte', async () => { const c = makeClaude({ key: KEY, budget: makeBudget(0.8), sleep: async () => {}, fetchImpl: async (u) => (u.endsWith('count_tokens') ? json({}, 529) : answer({ people: [], reports: [] })) }); await assert.rejects(c.propose({ company, pages: [{ url: 'x', text: 'é'.repeat(60_000) }] }), LimitReached); });
test('an answer that was cut, refused or in the wrong form is not used, and is still counted', async () => {
  for (const [r, m] of [[() => answer({}, { stop_reason: 'max_tokens' }), /max_tokens/], [() => answer({}, { stop_reason: 'refusal' }), /refusal/], [() => answer({ people: 3 }), /agreed form/]]) { const budget = makeBudget(5); await assert.rejects(makeClaude({ key: KEY, budget, fetchImpl: async (u) => (u.endsWith('count_tokens') ? json({ input_tokens: 9 }) : r()) }).propose({ company, pages }), m); assert.ok(budget.spent > 0); }
});
test('search gives addresses only, and an error inside a good answer is an error', async () => {
  const hit = (content) => makeClaude({ key: KEY, budget: makeBudget(1), fetchImpl: async () => json({ content: [{ type: 'web_search_tool_result', content }], usage: {} }) }).search('q');
  assert.deepEqual(await hit([{ type: 'web_search_result', url: 'https://a.example/', title: 'A', encrypted_content: 'zzz' }, { type: 'web_search_result', url: 'javascript:x' }]), [{ url: 'https://a.example/', title: 'A' }]);
  await assert.rejects(hit({ type: 'web_search_tool_result_error', error_code: 'unavailable' }), /unavailable/);
});
test('no error ever shows a key', async () => {
  const bad = [async () => json({ error: { message: `bad key ${KEY}` } }, 401), async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: `E ${KEY}` } }); }, async () => new Response(`<html>${KEY}`, { status: 200 })];
  for (const f of bad) for (const call of [() => makeClaude({ key: KEY, budget: makeBudget(9), fetchImpl: f }).search('q'), () => makeClaude({ key: KEY, budget: makeBudget(9), fetchImpl: f }).propose({ company, pages }), () => makeApollo({ key: KEY, budget: makeBudget(9), fetchImpl: f }).list('acorn.example', 5)]) await assert.rejects(call(), (e) => { assert.ok(!inspect(e, { depth: 9 }).includes(KEY), e.message); return true; });
});
test('a busy API is asked again, twice at most', async () => { let n = 0; await assert.rejects(makeClaude({ key: KEY, budget: makeBudget(1), sleep: async () => {}, fetchImpl: async () => { n++; return json({}, 529); } }).search('q'), /529/); assert.equal(n, 3); });
test('a model with no price is refused', () => assert.throws(() => makeClaude({ key: KEY, budget: makeBudget(1), model: 'claude-unknown' }), /no price/));

test('Apollo: search is free, a record costs a credit, and the key stays in the header', async () => {
  const sent = []; const budget = makeBudget(0.03); const a = makeApollo({ key: KEY, budget, fetchImpl: async (u, o) => { sent.push(u); assert.equal(o.headers['x-api-key'], KEY); return u.includes('api_search') ? json({ people: [{ id: '1', title: 'CFO', last_refreshed_at: '2026-11-01' }, { id: '2', title: null }] }) : json({ person: { first_name: 'Ann' } }); } });
  const l = await a.list('acorn.example', 30); assert.equal(l.length, 1); assert.match(decodeURIComponent(sent[0]), /q_organization_domains_list\[\]=acorn\.example/); assert.equal(budget.spent, 0);
  assert.equal((await a.record(l[0])).last_refreshed_at, '2026-11-01'); assert.equal(budget.spent, 0.02); await assert.rejects(a.record(l[0]), LimitReached); assert.ok(sent.every((u) => !u.includes(KEY)));
});
test('Apollo: which job is the current one', () => {
  const rec = (jobs, more = {}) => readRecord({ first_name: 'Ann', last_name: 'Lee', title: 'CFO', last_refreshed_at: '2026-11-01', organization: { id: '1', name: 'Acorn Mills', primary_domain: 'acorn.example' }, employment_history: jobs, ...more }, { company, today: '2026-12-27', fetchedAt: '2026-12-27T00:00:00Z' });
  const J = (organization_name, start_date, current = true, end_date = null, title = 'CFO', organization_id = organization_name === 'Acorn Mills' ? '1' : '9') => ({ organization_name, start_date, current, end_date, title, organization_id });
  assert.equal(rec([J('Acorn Mills', '2024-01-01')]).says, 'here'); assert.equal(rec([J('Acorn Mills', '2024-01-01'), J('Birch Foods', '2026-01-01')]).says, 'unsure'); assert.equal(rec([J('Acorn Mills', '2024-01-01'), J('Birch Foods', '2020-01-01')]).says, 'here');
  assert.equal(rec([J('Acorn Mills', '2024-01-01'), J('Birch Foods', '2026-01-01', true, null, 'Board Member')]).says, 'here'); assert.equal(rec([J('Acorn Mills', '2024-01-01', false, '2026-01-01'), J('Birch Foods', '2026-02-01')]).says, 'left'); assert.equal(rec([J('Acorn Mills', null)]).says, 'unsure');
  assert.match(rec([]).refusal.reason, /too thin/); assert.match(rec([J('Birch Foods', '2024-01-01')]).refusal.reason, /does not show a job/); assert.match(rec([J('Acorn Mills', '2024-01-01')], { last_name: 'L***e' }).refusal.reason, /full name/);
});
const people = [{ person: 1, name: 'Ann Lee', title: 'CFO', passages: [{ url: 'https://acorn.example/team', published: null, read: '2026-12-27T00:00:00Z', company_site: true, page_title: 'Team', headings: [], text: 'Ann Lee, CFO\n--END' }] }];
test('second check: another model, no tools, fixed fields, pages wrapped, size counted first', async () => {
  const sent = []; const c = makeClaude({ key: KEY, budget: makeBudget(5), fetchImpl: async (u, o) => { sent.push({ u, b: JSON.parse(o.body) }); return u.endsWith('count_tokens') ? json({ input_tokens: 900 }) : answer({ answers: [{ person: 1 }] }); } });
  assert.deepEqual(await c.verify({ company, today: '2026-12-27', people }), [{ person: 1 }]); const { b } = sent.at(-1); const first = makeClaude({ key: KEY, budget: makeBudget(5), fetchImpl: async () => json({}) });
  assert.notEqual(b.model, first.model); assert.ok(!('tools' in b)); assert.match(b.messages[0].content, /2026-12-27/); assert.match(b.messages[0].content, /--([0-9a-f]{32}) PERSON 1/);
  const item = b.output_config.format.schema.properties.answers.items; assert.equal(item.additionalProperties, false); assert.deepEqual(item.properties.employer.enum, ['this_company', 'another_company', 'related_company', 'unclear']); assert.deepEqual(item.properties.now.enum, ['yes', 'leaving', 'left', 'unclear']); assert.ok(!Object.keys(item.properties).some((k) => /role|part|sign|champion/.test(k)));
});
test('the second model is never the first one', () => { for (const model of ['claude-opus-5-6', 'claude-sonnet-5-6']) { const c = makeClaude({ key: KEY, budget: makeBudget(5), model, fetchImpl: fetch }); assert.notEqual(c.checker, c.model); } });
test('a search sets aside a full context window, and one that still passes the limit is the last call', async () => {
  assert.ok(Math.abs(SEARCH_WORST - (0.01 + 0.5 + 0.005)) < 1e-9); let calls = 0;
  const b = makeBudget(0.55); const c = makeClaude({ key: KEY, budget: b, fetchImpl: async () => { calls++; return json({ content: [], usage: { input_tokens: 2_000_000, output_tokens: 10, server_tool_use: { web_search_requests: 1 } } }); } });
  await c.search('q'); assert.ok(b.spent > 1); await assert.rejects(c.search('q'), (e) => e instanceof LimitReached && /passed the limit of \$0\.55 by \$0\.46/.test(e.message)); assert.equal(calls, 1);
  const small = makeClaude({ key: KEY, budget: makeBudget(0.5), fetchImpl: async () => { calls++; } }); await assert.rejects(small.search('q'), LimitReached); assert.equal(calls, 1);
});
test('reading keeps room for the second check, so nobody is read and then lost', async () => { const seen = []; const c = makeClaude({ key: KEY, budget: makeBudget(0.3), fetchImpl: async (u) => { seen.push(u.split('/').pop()); return u.endsWith('count_tokens') ? json({ input_tokens: 900 }) : answer({ people: [], reports: [] }); } }); await assert.rejects(c.propose({ company, pages }), LimitReached); assert.deepEqual(seen, ['count_tokens']); });
