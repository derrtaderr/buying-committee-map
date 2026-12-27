// A solid line needs words on a page that name both people and say which one is the boss.
import { tidy, findAll } from '../research/text.mjs';
import { cleanName } from './names.mjs';

const UP = /\b(?:will report|reports?|reporting|reported) (?:directly |straight )?(?:in)?to\b|\bworks (?:directly )?(?:for|under)\b|\b(?:managed|supervised|overseen|led) by\b|\bdirect report of\b/i;
const DOWN = /\b(?:manages|supervises|oversees|to whom)\b|\bdirect reports?,? (?:include|are|is)\b|'s (?:direct reports?|team includes)\b/i;
const NOT = /\b(no longer|used to|previously|formerly|until|does not|doesn't|did not|won't|dotted[- ]line|instead of|rather than|former|reported)\b/i;

export function checkReports({ proposals, pages, lookup, company, today }) {
  const lines = []; const refusals = []; const byUrl = new Map(pages.flatMap((p) => [[p.asked, p], [p.url, p]]));
  const old = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  for (const raw of proposals) {
    const who = cleanName(raw?.person ?? ''); const boss = cleanName(raw?.manager ?? ''); const quote = tidy(raw?.quote);
    const no = (reason) => refusals.push({ text: `${who || '?'} reports to ${boss || '?'}`, reason });
    const page = byUrl.get(raw?.url);
    if (!page) { no('the page it names was not read in this run'); continue; }
    if (!quote || quote.length > 600 || !findAll(page.flat, quote).length) { no('the quote was not on the page it named'); continue; }
    const a = findAll(quote, who)[0]; const b = findAll(quote, boss)[0];
    if (!who || !boss || !a || !b) { no('the quote does not name both people'); continue; }
    const [first, last] = a.start < b.start ? [a, b] : [b, a]; const between = quote.slice(first.end, last.start);
    if (NOT.test(between)) { no('the quote says this is no longer so, or was never so'); continue; }
    // "A reports to B" or "B manages A". Anything else does not say who the boss is.
    const up = UP.test(between); const down = DOWN.test(between);
    if (up === down || (up && first !== a) || (down && first !== b)) { no('the quote does not say who reports to whom'); continue; }
    if (!page.own && !company.in(page.flat)) { no(`${company.name} is not named on that page`); continue; }
    if (page.published && page.published < old) { no(`the page is over 12 months old (${page.published})`); continue; }
    const [ps, ms] = [lookup(who), lookup(boss)];
    if (!ps.length || !ms.length) { no('one of them is not on the chart'); continue; }
    // With two people of one name, the title in the quote has to pick one.
    const pick = (l) => (l.length === 1 ? l[0] : l.filter((p) => findAll(quote, p.title).length).length === 1 ? l.find((p) => findAll(quote, p.title).length) : null);
    const [p, m] = [pick(ps), pick(ms)];
    if (!p || !m) { no('two people share that name, and the quote does not say which'); continue; }
    if (p.id === m.id || p.status === 'left' || m.status === 'left') { no('one of them has left'); continue; }
    if (lines.some((l) => l.personId === p.id)) { if (!lines.some((l) => l.personId === p.id && l.managerId === m.id)) no('another page names a different manager'); continue; }
    lines.push({ personId: p.id, managerId: m.id, basis: 'source', quote, url: page.url });
  }
  return { lines, refusals };
}
