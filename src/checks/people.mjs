// The gate. The model proposes a person with a quote; this decides whether they get in, and whether they are still there.
import { personId } from '../account-file.mjs';
import { tidy, findAll } from '../research/text.mjs';
import { readTitle, titleKey } from '../roles/titles.mjs';
import { cleanName, looksLikeName, nameParts, samePerson } from './names.mjs';
import { employerAt, relatedCompanies } from './company.mjs';
import { leavingSigns } from './leaving.mjs';
import { isInstruction } from './instructions.mjs';

const MAX_QUOTE = 600;
const NOT_A_JOB = /^(?:(?:keynote|guest|featured|panel) )?(?:speaker|panelist|moderator|author|guest|host|customer|client|attendee|contributor|winner|alumn\w+|student|employee|team member|staff)s?$/i;
// Between a name and a title, these say the title is somebody else's.
const SOMEONE_ELSE = /\b(reports? to|reporting to|works? (?:with|for|alongside)|alongside|replac\w+|succeed\w*|together with|assistant to|on behalf of|under (?:the|our)|hired by|led by|managed by|said (?:the|our))\b/i;
const yearBefore = (today) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() - 1); return d.toISOString().slice(0, 10); };
const plainDay = (d) => String(d).slice(0, 10);

/** Where the title belongs to the name, or '' with a reason. */
function bind(quote, name, title, others) {
  const names = findAll(quote, name); const titles = findAll(quote, title);
  let best = null;
  for (const n of names) for (const t of titles) {
    if (t.start < n.end && n.start < t.end) continue;
    const [a, b] = n.end <= t.start ? [n.end, t.start] : [t.end, n.start];
    const gap = quote.slice(a, b); const other = others.find((o) => findAll(gap, o).length);
    const why = other ? `in those words the title belongs to ${other}` : SOMEONE_ELSE.test(gap) ? 'in those words the title belongs to somebody else' : gap.length > 160 ? 'the name and the title are too far apart to belong together' : '';
    if (!best || (best.why && !why) || (!!best.why === !!why && gap.length < best.size)) best = { why, size: gap.length, title: t, name: n };
  }
  return best ?? { why: 'the name and the title are the same words' };
}

function gate(raw, { byUrl, pages, company, related, names }) {
  const name = cleanName(raw?.name ?? ''); const title = tidy(raw?.title).replace(/[,.;:]+$/, ''); const quote = tidy(raw?.quote);
  const text = [name || '(no name)', title].filter(Boolean).join(', '); const no = (reason) => ({ refusal: { text, reason } });
  if (!looksLikeName(name)) return no('that is not a person\'s name');
  if (!title || title.length > 140) return no('no job title was given');
  if (NOT_A_JOB.test(title)) return no(`"${title}" is not a job at the company`);
  if (!quote) return no('no words from a page were given');
  if (quote.length > MAX_QUOTE) return no('the quote is too long to be proof of one person');
  if (isInstruction(quote)) return no('the words are an instruction to a tool, not a statement about a person');
  const page = byUrl.get(raw.url); if (!page) return no('the page it names was not read in this run');
  if (!holds2(quote, name)) return no('the name is not in the quote');
  if (!holds2(quote, title)) return no('the title is not in the quote');
  const spots = findAll(page.flat, quote);
  if (!spots.length) return no('the quote was not on the page it named');
  if (!company.in(page.flat) && !company.in(page.title)) return no(`${company.name} is not named on that page`);
  const said = tidy(raw.company);
  if (said && !company.is(said) && !company.in(said)) return no(`the page puts them at ${said}, not ${company.name}`);
  const others = names.filter((n) => !samePerson(n, name));
  const tie = bind(quote, name, title, others); if (tie.why) return no(tie.why);
  let where = null; let at = null;
  for (const s of spots) { where = employerAt(page, s, s.start + tie.title.end, company, related, others); at = s; if (where.ours) break; }
  if (!where.ours) return no(where.why);
  return { claim: { kind: 'page', name, title, quote, page, at, doubt: raw.status === 'left' || raw.status === 'unsure' } };
}
const holds2 = (quote, phrase) => findAll(quote, phrase).length > 0;

/** Two people, or one person described twice? Splits only on proof: both jobs held at the same time in different teams. */
function split(claims, rules) {
  const live = (c) => c.kind === 'page' && c.page.own && c.page.standing;
  const team = (c) => readTitle(c.title, rules).dept;
  const groups = [];
  for (const c of claims) {
    const apart = (g) => g.some((d) => {
      if (titleKey(c.title) === titleKey(d.title) || !team(c) || !team(d) || team(c) === team(d)) return false;
      if (c.kind !== 'page' || d.kind !== 'page') return false;
      if (c.page === d.page) return c.at.end <= d.at.start || d.at.end <= c.at.start; // listed twice on one page
      return live(c) && live(d);
    });
    const same = groups.find((g) => g.some((d) => titleKey(d.title) === titleKey(c.title))) ?? groups.find((g) => g.some((d) => team(d) && team(d) === team(c)) && !apart(g));
    const open = same ?? groups.find((g) => !apart(g));
    if (open) open.push(c); else groups.push([c]);
  }
  return groups;
}

const asOf = (c) => (c.kind === 'provider' ? c.date : c.page.published ?? (c.page.standing ? plainDay(c.page.fetchedAt) : null));
const source = (c, words) => (c.kind === 'provider'
  ? { kind: 'provider', provider: c.provider, quote: c.quote, fetchedAt: c.fetchedAt, ...(c.date ? { publishedAt: c.date } : {}) }
  : { kind: 'page', url: c.page.url, title: c.page.title, quote: words ?? c.quote, fetchedAt: c.page.fetchedAt, ...(c.page.published ? { publishedAt: c.page.published } : {}) });

function settle(claims, namesakes, { company, names, today, rules }) {
  const variants = [...new Set(claims.map((c) => c.name))]; const others = names.filter((n) => !variants.some((v) => samePerson(n, v)));
  const signs = [];
  for (const page of new Set(claims.pages)) {
    for (const s of leavingSigns(page, variants, company, others, { today })) {
      if (namesakes.length) { // whose news is it?
        const fits = (list) => list.some((c) => findAll(s.words, c.title).length || (c.page === page && c.at.start <= s.at.start && c.at.end >= s.at.start) || (readTitle(c.title, rules).dept && readTitle(c.title, rules).dept === readTitle(s.words, rules).dept));
        if (!fits(claims)) { if (namesakes.some(fits)) continue; signs.push({ ...s, kind: 'unsure', why: 'a page says someone with this name left, and two people here share it', page }); continue; }
      }
      signs.push({ ...s, page });
    }
  }
  const gone = new Set(signs.filter((s) => s.kind === 'left').map((s) => s.page));
  const here = claims.filter((c) => c.kind === 'provider' ? c.says === 'here' : !gone.has(c.page));
  const left = [...signs.filter((s) => s.kind === 'left').map((s) => ({ date: s.page.published, why: s.why, src: source({ kind: 'page', page: s.page }, s.words) })),
    ...claims.filter((c) => c.kind === 'provider' && c.says === 'left').map((c) => ({ date: c.since, why: c.why, src: source(c) }))];
  const order = (a, b) => String(asOf(b) ?? '').localeCompare(String(asOf(a) ?? '')) || Number(b.kind === 'page' && b.page.own) - Number(a.kind === 'page' && a.page.own);
  const ranked = [...here].sort(order); const main = ranked[0] ?? [...claims].sort(order)[0];
  const person = { name: main.name, title: main.title, team: readTitle(main.title, rules).team || 'Unknown', status: 'current' };
  const set = (status, statusReason) => { person.status = status; person.statusReason = statusReason; };
  const unsure = signs.find((s) => s.kind === 'unsure') ?? claims.find((c) => c.kind === 'provider' && c.says === 'unsure');
  if (left.length) {
    const last = left.map((l) => l.date).filter(Boolean).sort().at(-1); const e = left.find((l) => l.date === last) ?? left[0];
    const newer = last && here.find((c) => c.kind === 'page' && c.page.published && c.page.published > last);
    if (newer) set('check', `${e.why} (${last}), but a newer page (${newer.page.published}) still names them here`);
    else set('left', `${e.why}${e.date ? ` (${e.date})` : ''}`);
  } else if (unsure) set('check', unsure.why);
  else if (claims.some((c) => c.doubt)) set('check', 'the reader thought a page might say they left');
  else {
    const newest = asOf(ranked[0]);
    const rival = ranked.find((c) => { const [a, b] = [readTitle(c.title, rules).dept, readTitle(main.title, rules).dept]; return a && b && a !== b && (asOf(c) ?? '') >= yearBefore(today); });
    if (!newest) set('check', 'the only source has no date');
    else if (newest < yearBefore(today)) set('check', `the newest source is over 12 months old (${newest})`);
    else if (rival) set('check', `another source gives a different job: ${rival.title}`);
  }
  const srcs = person.status === 'left' ? [...left.map((l) => l.src), ...ranked.map((c) => source(c))] : [...ranked.map((c) => source(c)), ...left.map((l) => l.src)];
  if (!srcs.length) srcs.push(...claims.map((c) => source(c)));
  if (unsure?.page) srcs.push(source({ kind: 'page', page: unsure.page }, unsure.words));
  const seen = new Set();
  person.sources = srcs.filter((s) => { const k = `${s.url ?? s.provider}|${s.quote}`; return !seen.has(k) && seen.add(k); }).slice(0, 6);
  person.links = Object.assign({}, ...claims.map((c) => c.links ?? {})); person.email = null;
  return person;
}

/** Keeps an id on the same person from run to run, even when a second person with the name turns up. */
function giveIds(groups, previous, rules) {
  const used = new Set();
  for (const people of groups) {
    const bases = new Set(people.flatMap((p) => p.variants).map((n) => personId(n)));
    const old = previous.filter((p) => bases.has(p.id.split('--')[0]) && !used.has(p.id)); const waiting = new Set(people);
    const take = (test) => { for (const p of waiting) { const o = old.find((x) => !used.has(x.id) && test(p, x)); if (o) { p.id = o.id; used.add(o.id); waiting.delete(p); } } };
    take((p, o) => titleKey(p.title) === titleKey(o.title)); take((p, o) => readTitle(p.title, rules).dept && readTitle(p.title, rules).dept === readTitle(o.title, rules).dept);
    if (people.length === 1 && old.length === 1) take(() => true);
    for (const p of waiting) {
      const tries = [...(people.length === 1 && !old.length ? [''] : []), ...(p.team !== 'Unknown' ? [p.team] : []), p.title];
      let id = tries.map((q) => personId(p.name, q)).find((x) => !used.has(x)); for (let n = 2; !id; n++) { const x = personId(p.name, `${p.title} ${n}`); if (!used.has(x)) id = x; }
      p.id = id; used.add(id);
    }
  }
}

/**
 * @param o.proposals what the model proposed; @param o.pages pages read in this run; @param o.records provider claims
 * @returns { people, refusals, lookup(name) }
 */
export function checkPeople({ proposals, pages, records = [], company, rules, today, previous = [] }) {
  const byUrl = new Map(pages.flatMap((p) => [[p.asked, p], [p.url, p]])); const refusals = []; const claims = [];
  const names = [...new Set([...proposals.map((p) => cleanName(p?.name ?? '')), ...records.map((r) => r.name)].filter(looksLikeName))];
  const related = relatedCompanies(pages, company, names);
  for (const p of proposals) { const r = gate(p, { byUrl, pages, company, related, names }); if (r.claim) claims.push(r.claim); else refusals.push(r.refusal); }
  for (const r of records) { if (r.refusal) refusals.push(r.refusal); else claims.push(r); }

  const byName = [];
  for (const c of claims) { const g = byName.find((x) => x.every((d) => samePerson(d.name, c.name))); if (g) g.push(c); else byName.push([c]); }
  const groups = byName.map((all) => {
    const parts = split(all, rules);
    return parts.map((part) => {
      part.pages = pages.filter((p) => all.some((c) => findAll(p.flat, c.name).length));
      const person = settle(part, parts.filter((x) => x !== part), { company, names, today, rules });
      return Object.defineProperty(person, 'variants', { value: [...new Set(all.map((c) => c.name))], enumerable: false });
    });
  });
  giveIds(groups, previous, rules);
  const people = groups.flat().map((p) => Object.defineProperty({ id: p.id, ...p }, 'variants', { value: p.variants, enumerable: false }));
  // Someone already known to have left does not come back on a page older than the news.
  for (const p of people) {
    const was = previous.find((o) => o.id === p.id && o.status === 'left'); if (!was || p.status === 'left') continue;
    const news = was.sources.map((s) => s.publishedAt ?? plainDay(s.fetchedAt)).sort().at(-1);
    if (!p.sources.some((s) => s.publishedAt && s.publishedAt > news)) { p.status = 'left'; p.statusReason = was.statusReason; p.sources = [...was.sources, ...p.sources].slice(0, 6); }
  }
  const seen = new Set();
  return { people, refusals: refusals.filter((r) => { const k = `${r.text}|${r.reason}`; return !seen.has(k) && seen.add(k); }), related,
    lookup: (name) => people.filter((p) => p.variants.some((v) => samePerson(v, name)) || nameParts(p.name).join(' ') === nameParts(name).join(' ')) };
}
