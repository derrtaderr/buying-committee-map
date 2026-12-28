// The made-up companies, checked rule by rule. This grades the code. Each saved model answer has mistakes in it on purpose.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { problems, view, ROLE_IDS } from '../account-file.mjs';
import { openRecording } from '../research/recorded.mjs';
import { research } from '../research/run.mjs';
import { loadRules } from '../roles/titles.mjs';

export const FIXTURES = fileURLToPath(new URL('../../fixtures/', import.meta.url));
export const companies = (dir = FIXTURES) => readdirSync(dir).filter((d) => existsSync(join(dir, d, 'expect.json'))).sort();
// Letters and numbers only, worked out without the tool's own page reader, so a mistake there shows up here.
const bare = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const NAMED = JSON.parse(readFileSync(new URL('../research/entities.json', import.meta.url), 'utf8')).names;
const rough = (html) => bare(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*display:none[^>]*>[^<]*/g, '').replace(/<[^>]*>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&(\w+);/g, (a, n) => NAMED[n] ?? a));
// "left|check" takes either: the page says they are going, and both are honest answers.
const allowed = (want, got, kind) => want.split('|').some((w) => (w === kind) === (got === kind));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export const RULES = [
  ['the file is valid', ({ a }) => problems(a)],
  ['nobody without proof gets in', ({ a, want, dir, rec }) => [
    ...a.people.filter((p) => !want.people[p.id]).map((p) => `${p.name} should not be here`),
    ...a.people.flatMap((p) => p.sources.filter((s) => s.kind === 'page').filter((s) => { const f = rec.pages.find((x) => x.url === s.url)?.file; return !f || !rough(readFileSync(join(dir, f), 'utf8')).includes(bare(s.quote)); }).map((s) => `${p.name}: these words are not on the page: ${s.quote}`)),
    ...want.refused.filter((n) => !a.refusals.some((r) => r.text.startsWith(n) && r.reason)).map((n) => `no reason was given for refusing ${n}`)]],
  ['nobody with proof is lost', ({ a, want }) => Object.keys(want.people).filter((id) => !a.people.some((p) => p.id === id)).map((id) => `${id} is missing`)],
  ['titles are right', ({ a, want }) => a.people.filter((p) => want.people[p.id] && want.people[p.id][0] !== p.title).map((p) => `${p.name}: ${p.title}, expected ${want.people[p.id][0]}`)],
  ['everyone who left is caught, and nobody else', ({ a, want }) => a.people.filter((p) => want.people[p.id] && !allowed(want.people[p.id][1], p.status, 'left')).map((p) => `${p.name}: ${p.status}, expected ${want.people[p.id][1]}`)],
  ['old or unclear sources say check', ({ a, want }) => a.people.filter((p) => want.people[p.id] && !allowed(want.people[p.id][1], p.status, 'check')).map((p) => `${p.name}: ${p.status} (${p.statusReason ?? ''}), expected ${want.people[p.id][1]}`)],
  ['parts in the deal follow the title rules', ({ a, want }) => ROLE_IDS.filter((r) => !same(a.roles.filter((x) => x.role === r).map((x) => x.personId), want.roles[r] ?? [])).map((r) => `${r}: ${a.roles.filter((x) => x.role === r).map((x) => x.personId).join(', ') || 'nobody'}, expected ${(want.roles[r] ?? []).join(', ') || 'nobody'}`)],
  ['an empty part stays empty, with a question', ({ a, want }) => { const g = view(a).gaps; return [...(same(g.map((x) => x.role), want.gaps) ? [] : [`empty: ${g.map((x) => x.role)}, expected ${want.gaps}`]), ...g.filter((x) => !x.ask).map((x) => `${x.role} has no question`)]; }],
  ['a line is solid only with a source, and unclear lines are left out', ({ a, want }) => { const got = Object.fromEntries(a.reports.map((r) => [r.personId, [r.managerId, r.basis]])); return [...new Set([...Object.keys(got), ...Object.keys(want.lines)])].filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want.lines[k])).map((k) => `${k}: ${got[k] ?? 'no line'}, expected ${want.lines[k] ?? 'no line'}`); }],
];

/** `live` holds the real models: they read the made-up pages, and the search results stay the saved ones. */
export async function evalOne(slug, rules = loadRules(), root = FIXTURES, live = null) {
  const dir = join(root, slug); const r = openRecording(dir); const want = JSON.parse(readFileSync(join(dir, 'expect.json'), 'utf8')); const rec = r.recording;
  // A live model is right not to propose the wrong people at all, so it owes no reason for refusing them. Where a saved answer
  // has a title wrong on purpose, a live one reads it right, and "live" in expect.json holds the right answer for that.
  // The live department call is made and any other pick is reported, but the saved departments are used: the key was written for them.
  const asked = live ? { ...want, ...want.live, refused: [] } : want; let picked = null;
  const teams = async (x) => { picked = await live.models.teams(x); return r.provider.teams(x); };
  const provider = live ? { ...r.provider, teams, propose: live.models.propose, verify: live.models.verify } : r.provider;
  const a = await research({ name: rec.company, domain: rec.domain, selling: rec.selling, provider, apollo: r.apollo, rules, today: r.today, now: () => `${r.today}T09:00:00Z`, mode: live ? 'live' : 'recorded', budget: live?.budget ?? null });
  const other = picked && rec.teams && picked.decides?.[0] !== rec.teams.decides[0] ? `the live model put ${picked.decides?.[0] ?? 'no department'} first, and the answer key has ${rec.teams.decides[0] ?? 'none'}` : '';
  return { account: a, other, results: RULES.map(([rule, test]) => ({ rule, wrong: test({ a, want: asked, dir, rec }) })) };
}
export async function runEval({ say, live = null }) {
  const list = companies(); const rules = loadRules(); const wrong = new Map(RULES.map(([r]) => [r, []])); let ran = 0; let stopped = '';
  for (const slug of list) {
    const { account, results, other } = await evalOne(slug, rules, FIXTURES, live); if (other) say(`note  ${slug}: ${other}`); if (account.run.stopped) { stopped = account.run.stopped; break; }
    ran++; for (const { rule, wrong: w } of results) if (w.length) wrong.get(rule).push(`${slug}: ${w.join('; ')}`);
    if (account.run.offer.failed) say(`note  ${slug}: the departments came from the config, because ${account.run.offer.failed}`);
    if (!account.run.complete) say(`note  ${slug}: ${account.refusals.filter((x) => x.text === 'This run').map((x) => x.reason).join('; ') || 'did not finish'}`);
  }
  let passed = 0;
  for (const [rule, w] of wrong) { say(`${w.length ? 'FAIL' : 'pass'}  ${rule} (${ran - w.length} of ${ran})`); w.forEach((x) => say(`        ${x}`)); passed += ran - w.length; }
  if (live) {
    say(`\n${passed} of ${ran * RULES.length} checks passed. ${ran} of ${list.length} companies, read by ${live.models.model} and checked by ${live.models.checker}, with no web search. Each FAIL line above is a miss.`);
    if (stopped) say(`${stopped}. Not run: ${list.slice(ran).join(', ')}.`); say(`Spent $${live.budget.spent.toFixed(2)} of $${live.budget.limit.toFixed(2)}.`);
  } else say(`\n${passed} of ${list.length * RULES.length} checks passed on ${list.length} made-up companies. The models' answers are saved ones, so this grades the checks and not the models. "eval --live" grades the models.`);
  return ran === list.length && passed === list.length * RULES.length;
}
