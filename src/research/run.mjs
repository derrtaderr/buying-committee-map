// One research run, start to finish. Returns the research half of an account file.
import { VERSION, emptyEdits } from '../account-file.mjs';
import { makeCompany } from '../checks/company.mjs';
import { checkPeople } from '../checks/people.mjs';
import { checkReports } from '../checks/reports.mjs';
import { applySecond, passagesFor } from '../checks/second.mjs';
import { askTeams, fromWords } from '../roles/offer.mjs';
import { assignRoles, guessReports, replaced } from '../roles/roles.mjs';
import { readTitle } from '../roles/titles.mjs';
import { readRecord } from './apollo.mjs';
import { LimitReached } from './budget.mjs';
import { focus, makePage } from './page.mjs';
import { isSkipped } from './net.mjs';
import { GUESSES, ownLinks, orderHits, queries } from './plan.mjs';

const MAX_PAGES = 16; const PAGE_CHARS = 24_000; const BATCH_CHARS = 60_000;
const SECOND_PEOPLE = 12; const SECOND_CHARS = 40_000; // how much one call of the second check holds

export async function research({ name, domain, selling, provider, apollo = null, rules, today, now = () => new Date().toISOString(), mode, previous = null, teams = null, maxPeople = 30, budget = null, log = () => {} }) {
  const company = makeCompany(name, domain); const notes = []; const pages = []; const tried = new Set(); let stopped = null;
  const note = (reason, text = 'This run') => notes.push({ text, reason });
  // A run that hits its limit keeps what it has and says so.
  const guard = async (work) => { try { await work(); } catch (e) { if (e instanceof LimitReached) { stopped ??= e.message; return; } throw e; } };

  async function read(url, quiet = false) {
    let key; try { const u = new URL(url); u.hash = ''; key = u.href.replace(/^http:/, 'https:').replace(/\/$/, ''); } catch { return null; }
    if (tried.has(key) || pages.length >= MAX_PAGES || isSkipped(url)) return null;
    tried.add(key); let page;
    try { page = makePage(await provider.fetchPage(url), { domain: company.domain, today }); } catch (e) { if (!quiet) note(`could not be read: ${e.message}`, url); return null; }
    if (pages.some((p) => p.url === page.url)) return null;
    if (page.removed) note(`has ${page.removed} passage${page.removed > 1 ? 's' : ''} written to steer a tool. ${page.own ? 'They were' : 'It is not the company\'s own page, so none of it was'} ${page.own ? 'left out' : 'used'}`, page.url);
    if (page.removed && !page.own) return null;
    pages.push(page); log(`read ${page.url}`); return page;
  }
  const readAll = async (urls, quiet) => { const out = []; for (let i = 0; i < urls.length; i += 4) out.push(...await Promise.all(urls.slice(i, i + 4).map((u) => read(u, quiet)))); return out.filter(Boolean); };

  // 1. The company's own site.
  const home = await read(`https://${company.domain}/`);
  let links = home ? ownLinks(home, company.domain) : [];
  if (!links.some((l) => l.rank === 5)) links = [...links, ...GUESSES.map((g) => ({ url: `https://${company.domain}${g}`, rank: 0, guess: true }))];
  const first = await readAll(links.filter((l) => !l.guess).slice(0, 6).map((l) => l.url));
  await readAll(links.filter((l) => l.guess).map((l) => l.url), true);
  await readAll(first.flatMap((p) => ownLinks(p, company.domain)).filter((l) => l.rank >= 4).slice(0, 5).map((l) => l.url));
  // 2. Pages that named someone last time, so a rerun checks the same people again.
  await readAll([...new Set((previous?.people ?? []).flatMap((p) => p.sources.map((s) => s.url)).filter(Boolean))].slice(0, 6), true);
  // 3. Searches.
  let plan = teams ?? fromWords(selling, rules); await guard(async () => { plan = await askTeams({ selling, teams, provider, rules }); });
  if (plan.failed) note(`the model's answer about which departments buy this could not be used (${plan.failed}), so the words in config/title-rules.json were used`);
  const searchFor = [...new Set([...plan.decides, ...plan.runs])].map((d) => rules.departments.find((x) => x.id === d).name.toLowerCase());
  const hits = new Map();
  await guard(async () => {
    for (const q of queries({ company, selling, today, departments: searchFor })) {
      try { for (const h of await provider.search(q)) if (!hits.has(h.url)) hits.set(h.url, h); } catch (e) { if (e instanceof LimitReached || e.fatal) throw e; note(`one search failed: ${e.message}`); }
    }
  });
  for (const h of orderHits([...hits.values()], company)) { if (pages.length >= MAX_PAGES) break; await read(h.url); }

  // 4. The model reads, best pages first, a few at a time, so a limit costs the least useful ones.
  const worth = (p) => (p.standing ? 3 : p.own ? 2 : 1) + (/\b(chief|president|director|officer|vp)\b/i.test(p.flat) ? 3 : 0);
  const useful = pages.filter((p) => company.in(p.flat) || company.in(p.title) || p.own).sort((a, b) => worth(b) - worth(a));
  const batches = []; let size = Infinity;
  for (const p of useful) { const text = focus(p, PAGE_CHARS); if (!text) continue; if (size + text.length > BATCH_CHARS) { batches.push([]); size = 0; } batches.at(-1).push({ url: p.url, text }); size += text.length; }
  const said = { people: [], reports: [] }; let failed = 0;
  await guard(async () => {
    for (const b of batches) {
      try { const a = await provider.propose({ company, pages: b }); said.people.push(...a.people); said.reports.push(...a.reports); } catch (e) { if (e instanceof LimitReached || e.fatal) throw e; failed++; note(`${b.length} page${b.length > 1 ? 's' : ''} could not be read for people: ${e.message}`); }
    }
  });
  // 5. Apollo, when asked for.
  const records = []; let apolloFailed = false; let stopped2 = false;
  if (apollo) await guard(async () => {
    try { for (const p of await apollo.list(company.domain, maxPeople, { plan, rules })) { const r = await apollo.record(p); if (r) records.push(readRecord(r, { company, today, fetchedAt: now() })); } } catch (e) { if (e instanceof LimitReached) throw e; apolloFailed = true; note(`Apollo stopped: ${e.message}`); }
  });

  const checked = checkPeople({ proposals: said.people, pages, records, company, rules, today, previous: previous?.people ?? [] });
  const rank = (p) => readTitle(p.title, rules).rank; const parts = new Set(assignRoles(checked.people, plan, rules).roles.map((r) => r.personId));
  const sorted = [...checked.people].sort((a, b) => Number(parts.has(b.id)) - Number(parts.has(a.id)) || rank(b) - rank(a) || a.name.localeCompare(b.name));
  // 6. A second model, one that never sees the first one's answer, has to agree about everyone who came from a page.
  let people = []; const refused = []; const queue = [...sorted];
  while (queue.length && people.length < maxPeople) {
    const group = []; let chars = 0; let room = maxPeople - people.length;
    while (queue.length && room > 0 && group.length < SECOND_PEOPLE) {
      if (!queue[0].fromPage) { people.push(queue.shift()); room--; continue; }
      const p = passagesFor(queue[0], pages); const n = JSON.stringify(p.passages).length; if (group.length && chars + n > SECOND_CHARS) break;
      group.push({ person: queue.shift(), ...p }); chars += n; room--;
    }
    if (!group.length) continue;
    let answers = null;
    if (!stopped2) await guard(async () => {
      try { answers = await provider.verify({ company: { name: company.name, domain: company.domain }, today, people: group.map((g, i) => ({ person: i + 1, name: g.person.name, title: g.person.title, passages: g.passages })) }); } catch (e) { if (e instanceof LimitReached) stopped2 = true; if (e instanceof LimitReached || e.fatal) throw e; failed++; note(`the second check failed: ${e.message}`); }
    });
    if (!answers) { for (const g of group) refused.push({ text: `${g.person.name}, ${g.person.title}`, reason: 'the second check did not run, so they were not added' }); continue; }
    const r = applySecond({ asked: group, answers, company, today }); people.push(...r.kept); refused.push(...r.refusals);
  }
  const cut = queue;
  for (const p of cut) note(`left out, because the list stops at ${maxPeople} people`, `${p.name}, ${p.title}`);
  // 7. Old names whose job a current person holds. After the second check, so the person who replaced them is checked too.
  const now2 = replaced(people, rules, new Set((previous?.people ?? []).map((p) => p.id))); people = now2.people; refused.push(...now2.refusals);
  const kept = new Set(people.map((p) => p.id));
  const sourced = checkReports({ proposals: said.reports, pages, lookup: (n) => checked.lookup(n).filter((p) => kept.has(p.id)), company, today });
  const guesses = guessReports(people, rules, new Set(sourced.lines.map((l) => l.personId)));
  const { roles, gaps } = assignRoles(people, plan, rules);
  if (!plan.decides.length && !plan.runs.length) note(`${plan.source === 'model' ? 'the model named no department that buys this' : 'what is being sold matched nothing in config/title-rules.json'}, so nobody was guessed as its owner. Say who buys it with --teams`);
  if (!pages.length && !records.length) note('no page could be read, so nobody could be checked');
  if (stopped) note(stopped);
  const spend = budget ? { usd: Number(budget.spent.toFixed(4)), limitUsd: budget.limit } : { usd: 0, limitUsd: 0 };
  return {
    version: VERSION, company: { name: company.name, domain: company.domain }, selling, generatedAt: now(), mode, spend,
    // complete is false when some of the looking did not happen. Then "not found" means nothing.
    run: { complete: !stopped && !failed && !apolloFailed && (pages.length > 0 || records.length > 0), pagesRead: pages.length, offer: plan, stopped,
      // Found, but past --max-people. A rerun must not call them missing.
      leftOut: cut.map((p) => p.id) },
    people, roles, reports: [...sourced.lines, ...guesses], gaps, changes: [], refusals: [...checked.refusals, ...refused, ...sourced.refusals, ...notes], edits: emptyEdits(),
  };
}
