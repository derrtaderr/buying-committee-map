// Is this person at this company, or at its parent, its sister, a customer or a partner?
import { tidy, findAll, sentences } from '../research/text.mjs';
import { blockAt, headingsOver } from '../research/page.mjs';
import { BUTTON, LABEL, NOT_A_COMPANY, PLACE, TITLE_WORD } from './words.mjs';

const LEGAL = new Set(['inc', 'incorporated', 'llc', 'llp', 'ltd', 'limited', 'corp', 'corporation', 'co', 'company', 'plc', 'gmbh', 'ag', 'sa', 'bv', 'ab', 'as', 'oy', 'pty', 'srl', 'the']);
// A word that turns one company's name into another company's: Halden is not Halden Group.
const ANOTHER = 'Group|Holdings?|Partners|Capital|Ventures|Foundation|International|Global|Insurance|Bank|Energy|Labs|Technologies|Systems|Industries|Media|Realty|Properties|Services|Health|Foods|Europe|Asia|Pacific|Americas|Canada|UK|Nordics?|Retail|Solutions';
const words = (s) => tidy(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const legal = (s) => { let w = words(s); if (w[0] === 'the') w = w.slice(1); while (w.length > 1 && LEGAL.has(w.at(-1))) w.pop(); return w; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const CAP = "(?:\\p{Lu}|\\d+\\p{Lu})[\\p{L}\\p{N}&'.-]*(?: (?:(?:of|and|&|the|de) )?\\p{Lu}[\\p{L}\\p{N}&'-]*){0,4}";
// Words a contract or a filing uses for the parties: "the Company" is whoever the filing is about, never another business.
const PARTY = /^(?:the )?(?:company|corporation|registrant|issuer|purchaser|buyer|seller|employer|employee|subsidiar(?:y|ies)|affiliated?|holder|investor|parent|agreement|shares?|partnership)s?(?: group)?$/i;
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
  // "Acorn Mills Nordic" is not Acorn Mills. Gives the longer name, or '' when our name stands alone somewhere in the text.
  const longerName = (text, people = []) => {
    let first = '';
    for (const m of text.matchAll(mention)) {
      const more = text.slice(m.index + m[0].length).match(new RegExp(`^ (${CAP})`, 'u'))?.[1]; const extra = [];
      if (more && !people.some((n) => more.startsWith(n))) for (const w of more.split(' ')) { if (TITLE_WORD.test(w) ? !new RegExp(`^(?:${ANOTHER})$`).test(w) : LABEL.test(w)) break; extra.push(w); }
      if (!extra.length) return ''; first ||= `${m[0]} ${extra.join(' ')}`.replace(/(?:'s|[.'])+$/, '');
    }
    return first;
  };
  return {
    longerName, alone: (text, people) => text.search(mention) >= 0 && !longerName(text, people),
    name: said, domain: cleanDomain(domain), bare, key,
    find, in: (text) => find(text).length > 0,
    is: (other) => legal(other).join(' ') === key,
  };
}

/** Companies these pages tie to ours: the parent, sisters, and anything that shares our first word. */
export function relatedCompanies(pages, company, names = []) {
  const found = new Map(); const people = new Set(names.map((n) => tidy(n)));
  const add = (s) => { const n = trimEnd(tidy(s)); if (n && legal(n).length && !company.is(n) && !company.in(n) && n.length < 60 && !NOT_A_COMPANY.test(n) && !PARTY.test(n) && !people.has(n)) found.set(legal(n).join(' '), n); };
  const REL = '(?:(?:parent|holding|sister|affiliated) (?:company|firm|business)|parent)';
  const ours = esc(company.bare); const first = esc(company.bare.split(' ')[0]);
  const list = [
    new RegExp(`(${CAP}),? (?:is )?(?:our|its|the|their|${ours}'s) ${REL}`, 'gu'),
    new RegExp(`${REL}(?: of ${ours})?,?(?: is)? (${CAP})`, 'gu'),
    new RegExp(`(?:subsidiary|division|part|unit|member|portfolio company|affiliate) of (?:the )?(${CAP})`, 'gu'),
    new RegExp(`(${CAP}), an? (?:\\w+ )?${ours} (?:company|business|brand|firm|subsidiary|unit)`, 'gu'),
    new RegExp(`(?:owned|acquired|bought) by (?:the )?(${CAP})`, 'gu'),
    new RegExp(`(${CAP}),? (?:is |are )?(?:an? )?(?:\\w+ )?(?:subsidiary|division|unit|affiliate|sister company) of ${ours}`, 'gu'),
    new RegExp(`(?<![\\p{L}\\p{N}])(${first} (?:${ANOTHER}))\\b`, 'gu'),
  ];
  for (const p of pages) for (const re of list) for (const m of p.flat.matchAll(re)) add(m[1]);
  return [...found.values()];
}

/** Longer names that the company's own pages say are the company itself. */
export function otherNames(pages, company) {
  const ours = esc(company.bare); const out = [];
  for (const p of pages) if (p.own) for (const re of [new RegExp(`(${CAP}),? (?:is )?(?:the (?:legal|full|registered|former|trading) name of|(?:is )?(?:doing business|trading|also known) as) ${ours}(?! \\p{Lu})`, 'gu'), new RegExp(`${ours},? (?:(?:is )?(?:the trading name of|legally|formerly|also known as)|trades as) (${CAP})`, 'gu')]) for (const m of p.flat.matchAll(re)) out.push(trimEnd(m[1]));
  return out;
}

const DOING = /\b(speak\w*|spoke|talk\w*|present\w*|appear\w*|keynote\w*|panel|session|join\w*|live|lives|based|stud\w*|graduat\w*|degree|worked|served|previously|formerly|was|event|booth|meet)\b/i;

const HIRED = '(?:hired|named|appointed|promoted|tapped|recruited|elected|welcomed|poached|added)';
const ORG = /\b(?:Inc|LLC|Ltd|Corp|Group|Partners|Company|Co|Bank|Hospitals?|Clinics?|Foods|Stores|University|Holdings|Labs|Systems|Solutions|Services|Industries)\b/;
/**
 * Whose person is this? `at` is where the quote sits; `names` are the other people on the page; `also` are other names we go by.
 * Returns { ours: true } or { ours: false, why }. Any other employer beside the person is a refusal.
 */
export function employerAt(page, at, titleEnd, company, related, names, also = [], { titleStart = titleEnd, self = '' } = {}) {
  const k = blockAt(page, titleEnd); const block = page.blocks[k] ?? { start: 0, end: page.flat.length }; const no = (why) => ({ ours: false, why });
  const next = names.flatMap((n) => findAll(page.flat, n)).filter((x) => x.start >= titleEnd).reduce((a, x) => Math.min(a, x.start), Infinity);
  /** 'ours', another company's name, or '' when it is no company. */
  const whose = (raw) => {
    const t = trimEnd(raw.replace(/^the /i, '')); if (also.some((n) => legal(n).join(' ') === legal(t).join(' '))) return 'ours';
    if (company.longerName(t, names)) return company.longerName(t, names); if (company.in(t) || company.is(t)) return 'ours';
    return PLACE.test(t) || TITLE_WORD.test(t.split(' ')[0]) || NOT_A_COMPANY.test(t) || PARTY.test(t) || [self, ...names].some((n) => n && findAll(t, n).length) ? '' : t;
  };
  // The rest of the line the title is on.
  const line = page.flat.slice(titleEnd, Math.min(block.end, next, titleEnd + 140)).split(/[;!?]|\.(?= |$)/)[0];
  const m = line.match(new RegExp(`^((?:(?! at | @ | with | of | for )[^.]){0,60}?)(?:^| )(at|@|with|of|for) (?:the )?(${CAP})(.{0,40})`, 'u'));
  let placed = ''; const guest = line.match(/^.{0,30}?\b(?:at|from|with|for|of) (?:our|a|the|one of our) (customers?|clients?|partners?|suppliers?|vendors?)\b/i); if (guest) return no(`the page puts them at a ${guest[1].toLowerCase()} of ${company.name}`);
  // "Birch Foods CFO Ann Lee"
  const front = page.flat.slice(block.start ?? 0, titleStart).match(new RegExp(`(?:^|[ "'(])(${CAP}) $`, 'u'))?.[1]; const theirs = front?.includes(' ') ? whose(front) : ''; if (theirs && theirs !== 'ours') return no(`the page puts them at ${theirs}`);
  if (m && !DOING.test(m[1]) && !company.in(m[1])) {
    placed = whose(m[3]); if (placed && placed !== 'ours') return no(`the page puts them at ${placed}`);
    if (placed && m[2] === 'with' && /^ as (?:the |an? )?(?:host|sponsor|partner|client|customer|guest|moderator|organi[sz]er)\b/i.test(m[4])) return no(`the page names ${company.name} as the host or partner, not as their employer`);
  }
  // "Ann Lee, CFO, Birch Foods". One capital word alone could be a town, so that is left to the second check.
  const after = line.match(new RegExp(`^, (${CAP})(.{0,30})`, 'u'));
  if (!placed && after && !/^, (?:Chief|VP|SVP|EVP|Vice|Head|Director|President|C[A-Z]{1,3}O)\b/.test(after[2])) { placed = whose(after[1]); if (placed && placed !== 'ours' && (placed.includes(' ') || ORG.test(placed))) return no(`the page puts them at ${placed}`); if (placed !== 'ours') placed = ''; }
  // A card: the employer has the line under the title to itself. A person's name there is followed by a title.
  const under1 = page.blocks[k + 1]; const card = under1 && titleEnd >= block.end - 1 && !under1.level && under1.text.length < 60 && new RegExp(`^${CAP}$`, 'u').test(under1.text) && !BUTTON.test(under1.text);
  if (!placed && card && !page.blocks[k + 2]?.text.split(' ').slice(0, 2).some((w) => TITLE_WORD.test(w) && /^\p{Lu}/u.test(w))) { placed = whose(under1.text); if (placed && placed !== 'ours' && (placed.includes(' ') || ORG.test(placed))) return no(`the page puts them at ${placed}`); }
  const base = block.start ?? 0; const own = sentences(page.flat.slice(base, block.end)).map((s) => ({ ...s, start: s.start + base, end: s.end + base })).find((s) => titleEnd >= s.start && titleEnd <= s.end); const sentence = own?.text ?? '';
  // "Tilia Pay, an Acorn Mills company, has hired Ann Lee as CFO"
  const lead = own ? page.flat.slice(own.start, Math.max(own.start, at.start)) + page.flat.slice(at.start, at.end) : '';
  const hire = lead.match(new RegExp(`(?:^|[^\\p{L}])(${CAP})(?:, [^,]{1,60},)?(?: (?!was |were |been |is |be )\\p{Ll}+){0,3} ${HIRED}\\b`, 'u'));
  const by = hire ? whose(hire[1]) : ''; if (by && by !== 'ours' && (related.some((r) => company.is(by) || legal(r).join(' ') === legal(by).join(' ')) || (!page.own && by.includes(' ') && !placed && !/\b(?:chief|president|officer|director|vp|c[a-z]{1,3}o) $/i.test(lead.slice(0, hire.index + 1))))) return no(`the page says ${by} hired them`);
  const near = `${page.flat.slice(at.start, at.end)} ${line}`;
  const other = related.find((r) => findAll(near, r).length);
  if (other && !company.in(page.flat.slice(at.start, at.end))) return no(`the page puts them at ${other}, a related company`);
  const over = headingsOver(page, at.start);
  for (const h of over) {
    const long = company.longerName(h, names); if (long && long.length >= h.length - 2 && !also.includes(long)) return no(`they are listed under ${long}, another company`);
    if (company.in(h)) break;
    const under = related.find((r) => findAll(h, r).length);
    if (under) return no(`they are listed under ${under}, a related company`);
  }
  const advice = over.find((h) => /\badvisory (?:board|council|committee|panel|group)\b|\bboard of advis[eo]rs\b|^(?:our )?(?:\w+ )?advis[eo]rs$/i.test(h)); if (advice) return no(`they are listed under "${advice}", which is not staff`);
  if (page.own) {
    const guests = over.find((h) => /\b(customers|clients|customer (?:stories|quotes|reviews)|testimonials?|what (?:people|others) say|case stud(?:y|ies)|guests?)\b/i.test(h) || (/\bpartners\b/i.test(h) && !/\bpartner\b/i.test(page.flat.slice(at.start, titleEnd))));
    if (guests && !company.in(sentence)) return no(`they are listed under "${guests}", so they may work somewhere else`);
    return { ours: true };
  }
  // On anyone else's page the company has to stand next to the person, under its own name and not a longer one.
  const from = Math.min(at.start, blockAt(page, at.start) >= 0 ? page.blocks[blockAt(page, at.start)].start : at.start);
  const prior = names.flatMap((n) => findAll(page.flat, n)).filter((x) => x.end <= at.start && x.end > from).reduce((a, x) => Math.max(a, x.end), from);
  const until = Math.min(at.end + 120, next); const ours = (t) => company.alone(t, names) || also.some((n) => findAll(t, n).length);
  // Line by line: run together, "Kestrel Payments" and the next card's "Mina Holloway" would read as one longer company name.
  const beside = page.blocks.filter((b) => b.end > prior && b.start < until).map((b) => page.flat.slice(Math.max(b.start, prior), Math.min(b.end, until)));
  if (beside.some(ours) || ours(sentence) || over.some(ours)) return { ours: true };
  // A filing or a story about this company names it once, at the top. Then a title with no other employer after it is ours.
  const about = ours(page.title) || page.blocks.slice(0, 2).some((b) => ours(b.text));
  if (about && /^,? (?:of|at|for) the Company\b/.test(line)) return { ours: true };
  if (about && !related.length && !new RegExp(`^, ${CAP}`, 'u').test(line)) return { ours: true };
  return no(`the page does not say they work at ${company.name}`);
}
