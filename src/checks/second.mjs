// The second check. A different model reads every passage about a person and answers in fixed fields.
// It never sees what the first model said. Code checks its quotes too, and anything short of a clear yes fails closed.
//
// What this protects against, and what it does not: neither model has tools, and nothing either one says can give a part in
// the deal, a champion, an email or a solid line. A page that fooled both could still add a person, but only one whose name
// and title are printed on that page beside this company's name. That person then gets the part their title gets by the
// title rules. A page can also print false news that somebody left. Both show the page's link.
import { findAll, sentences, tidy } from '../research/text.mjs';
import { headingsOver } from '../research/page.mjs';
import { titleKey } from '../roles/titles.mjs';

export const EMPLOYERS = ['this_company', 'another_company', 'related_company', 'unclear'];
export const TENURE = ['yes', 'leaving', 'left', 'unclear'];
/**
 * The same title, or one person's two jobs with ours among them: "Board Chair & CEO" holds "Chief Executive Officer", and
 * "Chief Legal Officer and Corporate Secretary" holds "Chief Legal Officer". Only for chiefs, and everything left over has to be
 * a job of its own: "Chief Revenue Officer, EMEA" is a smaller job than "Chief Revenue Officer", so it is refused.
 */
const TOP = /^chief [a-z ]+ officer$/; const NOT_THEIRS = /\b(?:assistant|office of|deputy|vice|interim|acting|former|advis\w+|staff|to the)\b/i;
const A_JOB = /\b(?:officer|secretary|treasurer|president|chair(?:man|woman|person)?|counsel|(?:co-?)?founder|director|c[a-z]o)$/i;
function sameJob(read, claimed) {
  const want = titleKey(claimed); if (titleKey(read) === want) return true; if (!TOP.test(want) || NOT_THEIRS.test(read)) return false;
  const parts = read.split(/ ?& ?| and |\/|, /).map((x) => x.trim()).filter(Boolean);
  for (let a = 0; a < parts.length; a++) for (let b = a + 1; b <= parts.length; b++) if (titleKey(parts.slice(a, b).join(' ')) === want && [...parts.slice(0, a), ...parts.slice(b)].every((x) => A_JOB.test(x))) return true;
  return false;
}
const MAX_CHARS = 20_000; const LONG = 700;

/** Every place the pages mention this person, newest page first. `cut` is true when there was too much to send. */
export function passagesFor(person, pages) {
  const all = []; const variants = person.variants ?? [person.name];
  for (const page of pages) {
    const spots = variants.flatMap((v) => findAll(page.flat, v)); if (!spots.length) continue;
    const take = new Map(); // block number -> the part of it to send
    page.blocks.forEach((b, i) => {
      const inside = spots.filter((s) => s.start >= b.start && s.start < b.end); if (!inside.length) return;
      // The line before and the two after belong to the same card or the same story.
      // A bigger heading below starts the next section: "Acorn Mills Nordic" under the last card is not that person's employer.
      const over = b.level || (page.blocks.slice(0, i).findLast((x) => x.level)?.level ?? 0) + 1;
      const ends = [i + 1, i + 2].find((j) => page.blocks[j]?.level && page.blocks[j].level < over) ?? Infinity;
      for (const j of [i - 1, i + 1, i + 2]) if (page.blocks[j] && j < ends && !take.has(j)) take.set(j, page.blocks[j].text.slice(0, 300));
      if (b.text.length <= LONG) { take.set(i, b.text); return; }
      const list = sentences(b.text); const near = new Set(); list.forEach((s, n) => { if (inside.some((x) => x.start - b.start >= s.start && x.start - b.start < s.end)) for (const k of [n - 1, n, n + 1, n + 2]) near.add(k); });
      take.set(i, list.filter((_, n) => near.has(n)).map((s) => s.text).join(' '));
    });
    all.push({ url: page.url, published: page.published, read: page.fetchedAt, company_site: page.own, page_title: page.title, headings: [...new Set(spots.flatMap((s) => headingsOver(page, s.start)))].slice(0, 6), text: [...take].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join('\n') });
  }
  all.sort((a, b) => String(b.published ?? '').localeCompare(String(a.published ?? ''))); const passages = []; let size = 0;
  for (const p of all) { size += p.text.length; if (size <= MAX_CHARS) passages.push(p); }
  return { passages, cut: passages.length < all.length };
}

/** @param o.asked [{ person, passages, cut }], where person n was sent as number n + 1. Returns { kept, refusals }. */
export function applySecond({ asked, answers, company, today }) {
  const kept = []; const refusals = []; const list = (Array.isArray(answers) ? answers : []).filter((a) => a && typeof a === 'object');
  asked.forEach(({ person, passages, cut }, i) => {
    const no = (reason) => refusals.push({ text: `${person.name}, ${person.title}`, reason }); const mine = list.filter((a) => a.person === i + 1);
    if (!mine.length) return no('the second check did not answer about them'); if (mine.length > 1) return no('the second check gave two answers about them');
    const a = mine[0]; // The passage shows headings joined as "Team < Company", so a quote may be that join. Then it has to be the join of one passage, word for word.
    const where = (q) => { const t = tidy(q); return t ? passages.find((p) => [p.text, p.page_title, ...p.headings, p.headings.join(' < ')].some((x) => findAll(tidy(x), t).length)) : null; };
    if (!EMPLOYERS.includes(a.employer)) return no('the second check did not answer in the agreed form');

    const title = tidy(a.title).replace(/[,.;:]+$/, ''); const proof = tidy(a.title_quote);
    if (!title || !sameJob(title, person.title)) return no(title ? `the second check read a different title: ${title}` : 'the second check found no title for them');
    if (!where(proof)) return no('the words the second check gave for the title are not on the pages');
    if (!person.variants.some((v) => findAll(proof, v).length) || !(findAll(proof, title).length || findAll(proof, person.title).length)) return no('the words the second check gave do not hold both the name and the title');

    const named = tidy(a.employer_name);
    if (a.employer === 'another_company') return no(`the second check says the title is at another company${named ? `: ${named}` : ''}`);
    if (a.employer === 'related_company') return no(`the second check says the title is at a related company${named ? `: ${named}` : ''}`);
    if (a.employer === 'unclear') return no('the second check could not tell where they work');
    if (named && !company.is(named) && !company.alone(named)) return no(`the second check puts them at ${named}`);
    if (!where(a.employer_quote)) return no('the words the second check gave for the employer are not on the pages');

    const p = person; const words = tidy(a.now_quote).slice(0, 400); const page = where(a.now_quote);
    const check = (why) => { if (p.status === 'current') { p.status = 'check'; p.statusReason = why; } };
    if (p.status !== 'left') {
      if (a.now === 'left' && page) {
        const newer = p.sources.map((s) => s.publishedAt).filter((d) => d && page.published && d > page.published).sort().at(-1);
        if (newer) { p.status = 'check'; p.statusReason = `a page says they left (${page.published}), but a newer page (${newer}) still names them here`; } else { p.status = 'left'; p.statusReason = `a page says they left: "${words}"${page.published ? ` (${page.published})` : ''}`; }
      } else if (a.now === 'leaving' && page) check(`a page says they are leaving: "${words}"`);
      else if (a.now !== 'yes' || !page) check('the second check could not tell if they still work there');
      if ((a.now === 'left' || a.now === 'leaving') && page) p.sources = [{ kind: 'page', url: page.url, title: page.page_title, quote: words, fetchedAt: page.read, ...(page.published ? { publishedAt: page.published } : {}) }, ...p.sources.filter((s) => s.quote !== words)].slice(0, 6);
      if (cut) check('there were too many mentions of them to check every one');
    }
    kept.push(p);
  });
  return { kept, refusals };
}
