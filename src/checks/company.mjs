// Is this person at this company, or at its parent, its sister, a customer or a partner?
import { tidy, findAll, sentences } from '../research/text.mjs';
import { blockAt, headingsOver } from '../research/page.mjs';

const LEGAL = new Set(['inc', 'incorporated', 'llc', 'llp', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company', 'plc', 'gmbh', 'ag', 'sa', 'bv', 'ab', 'as', 'oy', 'pty', 'srl', 'the']);
// A word that turns one company's name into another company's: Halden is not Halden Group.
const ANOTHER = 'Group|Holdings?|Partners|Capital|Ventures|Foundation|International|Global|Insurance|Bank|Energy|Labs|Technologies|Systems|Industries|Media|Realty|Properties|Services|Health|Foods|Europe|Asia|Pacific|Americas|Canada|UK';
const words = (s) => tidy(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const legal = (s) => { let w = words(s); if (w[0] === 'the') w = w.slice(1); while (w.length > 1 && LEGAL.has(w.at(-1))) w.pop(); return w; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const CAP = "(?:\\p{Lu}|\\d+\\p{Lu})[\\p{L}\\p{N}&'.-]*(?: (?:(?:of|and|&|the|de) )?\\p{Lu}[\\p{L}\\p{N}&'-]*){0,4}";
const trimEnd = (s) => s.replace(/(?:'s|[.'])+$/, '').trim();

export function cleanDomain(s) {
  const d = String(s ?? '').trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0].replace(/\.$/, '');
  return /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u.test(d) && !/^[\d.]+$/.test(d) ? d : '';
}

export function makeCompany(name, domain) {
  const said = tidy(name); const bare = said.replace(/^the /i, '').replace(/,? (?:inc|incorporated|llc|llp|ltd|limited|corp|corporation|co|company|plc|gmbh|ag|sa|bv|ab|pty|srl)\.?$/i, '');
  const key = legal(name).join(' ');
  const mention = new RegExp(`(?<![\\p{L}\\p{N}])${esc(bare)}(?![\\p{L}\\p{N}])`, 'giu');
  const longer = new RegExp(`^ (?:${ANOTHER})\\b`); // capitals matter: "Halden Freight services trucks" is still ours
  const find = (text) => [...text.matchAll(mention)].map((m) => ({ start: m.index, end: m.index + m[0].length })).filter((m) => !longer.test(text.slice(m.end, m.end + 20)));
  return {
    name: said, domain: cleanDomain(domain), bare, key,
    find, in: (text) => find(text).length > 0,
    is: (other) => legal(other).join(' ') === key,
  };
}

/** Companies these pages tie to ours: the parent, sisters, and anything that shares our first word. */
const NOT_A_COMPANY = /\b(team|committee|board|council|leadership|management|department|office|executive|executives|staff|association|society|institute|university|college|programme?|community|faculty)\b/i;
export function relatedCompanies(pages, company, names = []) {
  const found = new Map(); const people = new Set(names.map((n) => tidy(n)));
  const add = (s) => { const n = trimEnd(tidy(s)); if (n && legal(n).length && !company.is(n) && !company.in(n) && n.length < 60 && !NOT_A_COMPANY.test(n) && !people.has(n)) found.set(legal(n).join(' '), n); };
  const REL = '(?:(?:parent|holding|sister|affiliated) (?:company|firm|business)|parent)';
  const ours = esc(company.bare); const first = esc(company.bare.split(' ')[0]);
  const list = [
    new RegExp(`(${CAP}),? (?:is )?(?:our|its|the|their|${ours}'s) ${REL}`, 'gu'),
    new RegExp(`${REL}(?: of ${ours})?,?(?: is)? (${CAP})`, 'gu'),
    new RegExp(`(?:subsidiary|division|part|unit|member|portfolio company|affiliate) of (?:the )?(${CAP})`, 'gu'),
    new RegExp(`(?:owned|acquired|bought) by (?:the )?(${CAP})`, 'gu'),
    new RegExp(`(${CAP}),? (?:is |are )?(?:an? )?(?:\\w+ )?(?:subsidiary|division|unit|affiliate|sister company) of ${ours}`, 'gu'),
    new RegExp(`(?<![\\p{L}\\p{N}])(${first} (?:${ANOTHER}))\\b`, 'gu'),
  ];
  for (const p of pages) for (const re of list) for (const m of p.flat.matchAll(re)) add(m[1]);
  return [...found.values()];
}

const DOING = /\b(speak\w*|spoke|talk\w*|present\w*|appear\w*|keynote\w*|panel|session|join\w*|live|lives|based|stud\w*|graduat\w*|degree|worked|served|previously|formerly|was|event|booth|meet)\b/i;
const PLACE = /^(?:North|South|East|West|Central|Latin|New|Greater|EMEA|APAC|LATAM|AMER|Americas?|Europe|Asia|Africa|US|USA|UK|Canada|Global|International|Enterprise|Commercial|Corporate|Strategic|Products?|Sales|Marketing|Finance|Engineering|Operations|People|Security|Legal|IT|HR|Customer|Revenue|Supply|Human|Information|Data|Technology|Growth|Our|The|Scale)\b/;
/**
 * Whose person is this? `at` is where the quote sits; `names` are the other people on the page.
 * Returns { ours: true } or { ours: false, why }.
 */
export function employerAt(page, at, titleEnd, company, related, names) {
  const block = page.blocks[blockAt(page, titleEnd)] ?? { end: page.flat.length };
  const next = names.flatMap((n) => findAll(page.flat, n)).filter((x) => x.start >= titleEnd).reduce((a, x) => Math.min(a, x.start), Infinity);
  // The rest of the line the title is on.
  const line = page.flat.slice(titleEnd, Math.min(block.end, next, titleEnd + 140)).split(/[;!?]|\.(?= |$)/)[0];
  const m = line.match(new RegExp(`^((?:(?! at | @ | with | of )[^.]){0,60}?)(?:^| )(?:at|@|with|of) (?:the )?(${CAP})`, 'u'));
  const place = m && !DOING.test(m[1]) && !company.in(m[1]) ? trimEnd(m[2]) : '';
  if (place && !company.in(place) && !company.is(place) && !PLACE.test(place) && !names.some((n) => findAll(place, n).length)) return { ours: false, why: `the page puts them at ${place}` };
  // "CFO of Halden Group", "Halden Group CFO"
  const sentence = sentences(page.flat.slice(block.start ?? 0, block.end)).map((s) => ({ ...s, start: s.start + (block.start ?? 0), end: s.end + (block.start ?? 0) })).find((s) => titleEnd >= s.start && titleEnd <= s.end)?.text ?? '';
  const near = `${page.flat.slice(at.start, at.end)} ${line}`;
  const other = related.find((r) => findAll(near, r).length);
  if (other && !company.in(page.flat.slice(at.start, at.end))) return { ours: false, why: `the page puts them at ${other}, a related company` };
  for (const h of headingsOver(page, at.start)) {
    if (company.in(h)) break;
    const under = related.find((r) => findAll(h, r).length);
    if (under) return { ours: false, why: `they are listed under ${under}, a related company` };
  }
  if (page.own) {
    const whose = headingsOver(page, at.start).find((h) => /\b(customers|clients|customer (?:stories|quotes|reviews)|testimonials?|what (?:people|others) say|case stud(?:y|ies)|guests?)\b/i.test(h) || (/\bpartners\b/i.test(h) && !/\bpartner\b/i.test(page.flat.slice(at.start, titleEnd))));
    if (whose && !company.in(sentence)) return { ours: false, why: `they are listed under "${whose}", so they may work somewhere else` };
    return { ours: true };
  }
  // On anyone else's page the company has to stand next to the person.
  const from = Math.min(at.start, blockAt(page, at.start) >= 0 ? page.blocks[blockAt(page, at.start)].start : at.start);
  const prior = names.flatMap((n) => findAll(page.flat, n)).filter((x) => x.end <= at.start && x.end > from).reduce((a, x) => Math.max(a, x.end), from);
  const beside = page.flat.slice(prior, Math.min(at.end + 120, next));
  if (company.in(beside) || company.in(sentence) || headingsOver(page, at.start).some((h) => company.in(h))) return { ours: true };
  // A filing or a story about this company names it once, at the top. Then a title with no other employer after it is ours.
  const about = company.in(page.title) || page.blocks.slice(0, 2).some((b) => company.in(b.text));
  if (about && !related.length && !new RegExp(`^, ${CAP}`, 'u').test(line)) return { ours: true };
  return { ours: false, why: `the page does not say they work at ${company.name}` };
}
