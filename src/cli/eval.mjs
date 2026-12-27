// The 12 made-up companies, checked rule by rule. This grades the code. Each saved model answer has mistakes in it on purpose.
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
const NAMED = { nbsp: ' ', amp: '&', ndash: '-', eacute: 'e', iacute: 'i', aacute: 'a' };
const rough = (html) => bare(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*display:none[^>]*>[^<]*/g, '').replace(/<[^>]*>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&(\w+);/g, (a, n) => NAMED[n] ?? a));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export const RULES = [
  ['the file is valid', ({ a }) => problems(a)],
  ['nobody without proof gets in', ({ a, want, dir, rec }) => [
    ...a.people.filter((p) => !want.people[p.id]).map((p) => `${p.name} should not be here`),
    ...a.people.flatMap((p) => p.sources.filter((s) => s.kind === 'page').filter((s) => { const f = rec.pages.find((x) => x.url === s.url)?.file; return !f || !rough(readFileSync(join(dir, f), 'utf8')).includes(bare(s.quote)); }).map((s) => `${p.name}: these words are not on the page: ${s.quote}`)),
    ...want.refused.filter((n) => !a.refusals.some((r) => r.text.startsWith(n) && r.reason)).map((n) => `no reason was given for refusing ${n}`)]],
  ['nobody with proof is lost', ({ a, want }) => Object.keys(want.people).filter((id) => !a.people.some((p) => p.id === id)).map((id) => `${id} is missing`)],
  ['titles are right', ({ a, want }) => a.people.filter((p) => want.people[p.id] && want.people[p.id][0] !== p.title).map((p) => `${p.name}: ${p.title}, expected ${want.people[p.id][0]}`)],
  ['everyone who left is caught, and nobody else', ({ a, want }) => a.people.filter((p) => want.people[p.id] && (p.status === 'left') !== (want.people[p.id][1] === 'left')).map((p) => `${p.name}: ${p.status}, expected ${want.people[p.id][1]}`)],
  ['old or unclear sources say check', ({ a, want }) => a.people.filter((p) => want.people[p.id] && (p.status === 'check') !== (want.people[p.id][1] === 'check')).map((p) => `${p.name}: ${p.status} (${p.statusReason ?? ''}), expected ${want.people[p.id][1]}`)],
  ['parts in the deal follow the title rules', ({ a, want }) => ROLE_IDS.filter((r) => !same(a.roles.filter((x) => x.role === r).map((x) => x.personId), want.roles[r] ?? [])).map((r) => `${r}: ${a.roles.filter((x) => x.role === r).map((x) => x.personId).join(', ') || 'nobody'}, expected ${(want.roles[r] ?? []).join(', ') || 'nobody'}`)],
  ['an empty part stays empty, with a question', ({ a, want }) => { const g = view(a).gaps; return [...(same(g.map((x) => x.role), want.gaps) ? [] : [`empty: ${g.map((x) => x.role)}, expected ${want.gaps}`]), ...g.filter((x) => !x.ask).map((x) => `${x.role} has no question`)]; }],
  ['a line is solid only with a source, and unclear lines are left out', ({ a, want }) => { const got = Object.fromEntries(a.reports.map((r) => [r.personId, [r.managerId, r.basis]])); return [...new Set([...Object.keys(got), ...Object.keys(want.lines)])].filter((k) => JSON.stringify(got[k]) !== JSON.stringify(want.lines[k])).map((k) => `${k}: ${got[k] ?? 'no line'}, expected ${want.lines[k] ?? 'no line'}`); }],
];

export async function evalOne(slug, rules = loadRules(), root = FIXTURES) {
  const dir = join(root, slug); const r = openRecording(dir); const want = JSON.parse(readFileSync(join(dir, 'expect.json'), 'utf8')); const rec = r.recording;
  const a = await research({ name: rec.company, domain: rec.domain, selling: rec.selling, provider: r.provider, apollo: r.apollo, rules, today: r.today, now: () => `${r.today}T09:00:00Z`, mode: 'recorded' });
  return { account: a, results: RULES.map(([rule, test]) => ({ rule, wrong: test({ a, want, dir, rec }) })) };
}
export async function runEval({ say }) {
  const list = companies(); const rules = loadRules(); const wrong = new Map(RULES.map(([r]) => [r, []]));
  for (const slug of list) for (const { rule, wrong: w } of (await evalOne(slug, rules)).results) if (w.length) wrong.get(rule).push(`${slug}: ${w.join('; ')}`);
  let passed = 0;
  for (const [rule, w] of wrong) { say(`${w.length ? 'FAIL' : 'pass'}  ${rule} (${list.length - w.length} of ${list.length})`); w.forEach((x) => say(`        ${x}`)); passed += list.length - w.length; }
  say(`\n${passed} of ${list.length * RULES.length} checks passed on ${list.length} made-up companies. The model's answers are saved ones, so this grades the checks and not the model.`);
  return list.length === 12 && passed === list.length * RULES.length;
}
