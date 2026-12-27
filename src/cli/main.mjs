import { parseArgs } from 'node:util';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { problems, view, ROLES, ROLE_IDS } from '../account-file.mjs';
import { cleanDomain } from '../checks/company.mjs';
import { makeApollo } from '../research/apollo.mjs';
import { makeBudget } from '../research/budget.mjs';
import { makeClaude, READER, SEARCH_NOTE } from '../research/claude.mjs';
import { makeFetcher } from '../research/net.mjs';
import { openRecording } from '../research/recorded.mjs';
import { research } from '../research/run.mjs';
import { PlainError, scrubber } from '../research/secrets.mjs';
import { fromTeams, sayTeams } from '../roles/offer.mjs';
import { loadRules } from '../roles/titles.mjs';
import { mergeInto, previousRun, readAccount, writeAccount } from './files.mjs';
import { runEval } from './eval.mjs';

const FIXTURES = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const CHART = new URL('../chart/server.mjs', import.meta.url);
export const HELP = `buying-committee-map: who has to say yes at a company, with a source for every person

  map "<company>" --domain <d> --selling "<text>"    make or update an account file
      --out <f.account.json>    where to save it (default: <company>.account.json)
      --teams "<a>, <b>"        the departments that buy it, if you know them, like "Operations, IT"
      --live --max-cost <usd>   read the web with your ANTHROPIC_API_KEY, and stop before this amount
      --apollo                  also ask Apollo with your APOLLO_API_KEY (needs --live)
      --recorded <dir>          replay a saved run instead; no keys, no cost
      --max-people <n>          stop at this many people (default 30)
      --model <id>              the model that reads pages (default ${READER}); another one checks it
  open <file>                   open the chart (--port <n>, --no-open, --email-command <cmd>)
  check <file>                  list every problem in an account file
  eval                          run the made-up companies and show pass or fail for each rule
      --live --max-cost <usd>   have the real models read the made-up pages, with no web search
  demo                          map a made-up company and open it; needs no keys

About --max-cost: ${SEARCH_NOTE}
`;
const OPTIONS = { domain: { type: 'string' }, selling: { type: 'string' }, teams: { type: 'string' }, out: { type: 'string' }, recorded: { type: 'string' }, live: { type: 'boolean' }, 'max-cost': { type: 'string' }, apollo: { type: 'boolean' }, 'max-people': { type: 'string' }, model: { type: 'string' }, port: { type: 'string' }, 'no-open': { type: 'boolean' }, 'email-command': { type: 'string' }, help: { type: 'boolean', short: 'h' } };
const ALLOWED = { map: ['domain', 'selling', 'teams', 'out', 'recorded', 'live', 'max-cost', 'apollo', 'max-people', 'model'], open: ['port', 'no-open', 'email-command'], check: [], eval: ['live', 'max-cost', 'model'], demo: ['out', 'port', 'no-open', 'email-command'] };
const whole = (v, name, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new PlainError(`--${name} needs a whole number from ${min} to ${max}`); return n; };

export async function main(argv, { env = process.env, out = (s) => process.stdout.write(`${s}\n`), err = (s) => process.stderr.write(`${s}\n`), fetchImpl = fetch, fetchPage, chart = CHART } = {}) {
  const clean = scrubber([env.ANTHROPIC_API_KEY, env.APOLLO_API_KEY]); const say = (s) => out(clean(s));
  try {
    let a; try { a = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true }); } catch (e) { throw new PlainError(`${e.message.split('. ')[0]}. Run with --help to see the commands`); }
    const [command, ...rest] = a.positionals; const o = a.values;
    if (o.help || !command) { out(HELP); return o.help ? 0 : 1; }
    if (!Object.hasOwn(ALLOWED, command)) throw new PlainError(`there is no command "${command}". Run with --help to see them`);
    for (const k of Object.keys(o)) if (!ALLOWED[command].includes(k)) throw new PlainError(`${command} does not take --${k}`);
    const needs = { map: 'a company name', open: 'a file', check: 'a file' }[command];
    if (needs ? rest.length !== 1 || !rest[0].trim() : rest.length) throw new PlainError(needs ? `${command} needs ${needs}${rest.length > 1 ? ', in quotes' : ''}` : `${command} takes no other words`);
    if (command === 'map') return await map(rest[0], o, { env, say, warn: (s) => err(clean(s)), fetchImpl, fetchPage });
    if (command === 'check') { const w = problems(readAccount(rest[0])); say(w.length ? `${w.length} problem${w.length > 1 ? 's' : ''}:\n  ${w.join('\n  ')}` : 'no problems'); return w.length ? 1 : 0; }
    if (command === 'open') return await open(resolve(rest[0]), o, say, chart);
    if (command === 'eval') {
      if (!o.live && (o['max-cost'] || o.model)) throw new PlainError(`eval ${o.model ? '--model' : '--max-cost'} needs --live`); if (o.live && o['max-cost'] === undefined) throw new PlainError('--live needs --max-cost, the most this run may spend in dollars');
      let live = null; if (o.live) { const budget = makeBudget(Number(o['max-cost'])); live = { budget, models: makeClaude({ key: env.ANTHROPIC_API_KEY, budget, fetchImpl, model: o.model }) }; }
      try { return (await runEval({ say, live })) ? 0 : 1; } catch (e) { if (live?.budget.spent) err(clean(`Spent about $${live.budget.spent.toFixed(2)} before it stopped.`)); throw e; }
    }
    const dir = join(FIXTURES, 'copperline'); const file = resolve(o.out ?? join(mkdtempSync(join(tmpdir(), 'buying-committee-map-')), 'demo.account.json'));
    const { recording: r } = openRecording(dir);
    await map(r.company, { domain: r.domain, selling: r.selling, recorded: dir, out: file }, { env, say });
    return await open(file, o, say, chart);
  } catch (e) {
    // Anything unplanned is shown without its stack: a stack can carry an address or a key.
    err(clean(e instanceof PlainError ? e.message : `something went wrong: ${e.message}`)); return 1;
  }
}

async function open(file, o, say, chart) {
  const wrong = problems(readAccount(file)); if (wrong.length) throw new PlainError(`${file} has problems, so it was not opened:\n  ${wrong.join('\n  ')}`);
  const port = o.port === undefined ? undefined : whole(o.port, 'port', 0, 65535);
  if (!existsSync(chart)) throw new PlainError(`the chart is not in this copy of the tool (src/chart/server.mjs is missing). The account file is fine: ${file}`);
  const { serve } = await import(chart instanceof URL ? chart.href : pathToFileURL(chart).href);
  const { url } = await serve({ file, port, open: !o['no-open'], emailCommand: o['email-command'] });
  say(`The chart is at ${url}\nPress Ctrl+C to stop.`); return 0;
}

async function map(name, o, { env, say, warn = () => {}, fetchImpl, fetchPage }) {
  const domain = cleanDomain(o.domain); if (!domain) throw new PlainError('map needs the company\'s website, like --domain acme.example');
  if (!o.selling?.trim()) throw new PlainError('map needs what you sell, like --selling "payroll software"');
  if (!o.recorded && !o.live) throw new PlainError('nothing is looked up by default. Add --live --max-cost <usd> to read the web, or --recorded <dir> to replay a saved run');
  if (o.recorded && (o.live || o['max-cost'] || o.model)) throw new PlainError('--recorded costs nothing and cannot be used with --live, --max-cost or --model');
  if (o.live && o['max-cost'] === undefined) throw new PlainError('--live needs --max-cost, the most this run may spend in dollars');
  const maxPeople = whole(o['max-people'] ?? 30, 'max-people', 1, 200); const rules = loadRules(); const teams = o.teams === undefined ? null : fromTeams(o.teams, rules);
  const slug = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'company';
  const file = resolve(o.out ?? `${slug}.account.json`); const before = previousRun(file, domain);
  const base = { name, domain, selling: o.selling.trim(), teams, rules, previous: before, maxPeople }; let fresh; let budget = null;
  if (o.recorded) {
    const r = openRecording(resolve(o.recorded));
    if (cleanDomain(r.recording.domain) !== domain) throw new PlainError(`that saved run is about ${r.recording.domain}, not ${domain}`);
    if (o.apollo && !r.apollo) throw new PlainError('that saved run has no Apollo answers in it');
    fresh = await research({ ...base, provider: r.provider, apollo: r.apollo, today: r.today, now: () => `${r.today}T09:00:00Z`, mode: 'recorded' });
  } else {
    budget = makeBudget(Number(o['max-cost'])); const claude = makeClaude({ key: env.ANTHROPIC_API_KEY, budget, fetchImpl, model: o.model });
    const apollo = o.apollo ? makeApollo({ key: env.APOLLO_API_KEY, budget, fetchImpl }) : null;
    try {
      fresh = await research({ ...base, provider: { ...claude, fetchPage: fetchPage ?? makeFetcher() }, apollo, today: new Date().toISOString().slice(0, 10), mode: 'live', budget, log: warn });
    } catch (e) { if (budget.spent) warn(`Spent about $${budget.spent.toFixed(2)} before it stopped.`); throw e; }
  }
  const now = previousRun(file, domain); // read again: the chart may have saved edits meanwhile
  if (now && !fresh.people.length && !fresh.run.complete) throw new PlainError(`this run found nobody and did not finish, so ${file} was left as it was.\n  ${fresh.refusals.map((r) => `${r.text}: ${r.reason}`).slice(-5).join('\n  ')}`);
  const merged = mergeInto(now, fresh); writeAccount(file, merged); say(summary(merged, now, fresh, file)); return 0;
}

export function summary(a, before, fresh, file) {
  const v = view(a); const name = (id) => a.people.find((p) => p.id === id)?.name ?? id; const lines = [`${a.company.name}: ${v.people.length} ${v.people.length === 1 ? 'person' : 'people'}`, sayTeams(fresh.run.offer, loadRules()), ''];
  for (const r of ROLE_IDS) {
    const who = v.people.filter((p) => v.roles[p.id].some((x) => x.role === r)).map((p) => `${p.name}, ${p.title} (${v.roles[p.id].find((x) => x.role === r).label}${p.status === 'check' ? ', check' : ''})`);
    lines.push(`  ${ROLES[r].name.padEnd(12)} ${who.join('; ') || `empty. Ask: ${v.gaps.find((g) => g.role === r)?.ask}`}`);
  }
  const off = v.people.filter((p) => p.status !== 'current' && p.statusReason); if (off.length) lines.push('', ...off.map((p) => `  ${p.status === 'left' ? 'Left' : 'Check'}: ${p.name}, ${p.title}: ${p.statusReason}`));
  if (before) {
    const say = { new: (c) => `new: ${name(c.personId)}, ${c.to}`, left: (c) => `left: ${name(c.personId)}`, title: (c) => `new title: ${name(c.personId)}, ${c.from} is now ${c.to}`, missing: (c) => `not found this time: ${name(c.personId)}` };
    const news = a.changes.slice(0, a.changes.length - before.changes.length || a.changes.length).filter((c) => c.at === fresh.generatedAt);
    lines.push('', 'What changed since the last run:', ...(news.length ? news.map((c) => `  ${say[c.kind](c)}`) : ['  nothing']));
  }
  if (a.refusals.length) lines.push('', `Not used (${a.refusals.length}):`, ...a.refusals.slice(0, 15).map((r) => `  ${r.text}: ${r.reason}`), ...(a.refusals.length > 15 ? [`  and ${a.refusals.length - 15} more in the file`] : []));
  if (a.mode === 'live') lines.push('', `Spent about $${a.spend.usd.toFixed(2)} of $${a.spend.limitUsd.toFixed(2)}.`, SEARCH_NOTE);
  if (!fresh.run.complete) lines.push('This run did not finish. The lines above say why.');
  return [...lines, '', `Saved to ${file}`].join('\n');
}
