// Reads a job title: how senior, and which department. Every word it knows is in config/title-rules.json.
import { readFileSync } from 'node:fs';
import { ROLE_IDS } from '../account-file.mjs';
import { tidy, findAll } from '../research/text.mjs';

export const RULES_FILE = new URL('../../config/title-rules.json', import.meta.url);
export function loadRules(file = RULES_FILE) {
  let r; const where = file instanceof URL ? file.pathname : file;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`cannot read the title rules in ${where}: ${e.message}`); }
  const bad = (m) => { throw new Error(`the title rules in ${where} have a problem: ${m}`); };
  const list = (v, what) => (Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim()) ? v : bad(`${what} should be a list of words`));
  for (const k of ['levels', 'departments', 'offers']) if (!Array.isArray(r[k]) || !r[k].length) bad(`"${k}" is missing`);
  for (const l of r.levels) { list(l.words, `level ${l.id}`); if (!Number.isInteger(l.rank)) bad(`level ${l.id} needs a whole-number rank`); }
  list(r.regions, 'regions');
  const ids = new Set(r.departments.map((d) => { list(d.words, `department ${d.id}`); if (!d.name) bad(`department ${d.id} needs a name`); return d.id; }));
  const known = (v, what) => { for (const d of list(v, what)) if (!ids.has(d)) bad(`${what} names a department that does not exist: ${d}`); };
  for (const o of r.offers) { list(o.words, `offer ${o.id}`); for (const role of ROLE_IDS.filter((x) => x !== 'signs')) known(o[role], `offer ${o.id}, ${role}`); }
  known(r.alwaysStops, 'alwaysStops'); known([r.signs?.department ?? ''], 'signs');
  return r;
}

const SHORT = [[/\bsr\.? /gi, 'senior '], [/\bdir\.(?= |$)/gi, 'director'], [/\bmgr\.?(?= |$)/gi, 'manager'], [/\bv\.p\.?(?= |$|,)/gi, 'vp'], [/\bc\.([a-z])\.o\.?/gi, 'c$1o'], [/\bops\b/gi, 'operations'], [/\binfosec\b/gi, 'information security']];
const plain = (t) => SHORT.reduce((s, [re, to]) => s.replace(re, to), tidy(t));
const FULL = { ceo: 'chief executive officer', cfo: 'chief financial officer', cto: 'chief technology officer', cio: 'chief information officer', ciso: 'chief information security officer', cmo: 'chief marketing officer', cro: 'chief revenue officer', coo: 'chief operating officer', chro: 'chief human resources officer', vp: 'vice president', svp: 'senior vice president', evp: 'executive vice president', hr: 'human resources', it: 'information technology' };
/** One spelling per title, so "CFO" and "Chief Financial Officer" are the same job. */
export const titleKey = (t) => plain(t).toLowerCase().split(/[^\p{L}\p{N}&]+/u).filter((w) => w && !['of', 'the', 'and', '&', 'for'].includes(w)).map((w) => FULL[w] ?? w).join(' ');

export const isRegional = (t, rules) => rules.regions.some((w) => findAll(t, w).length);

/** @returns {{ rank: number, level: string, dept: string, team: string }} dept is '' when the title does not say. */
export function readTitle(title, rules) {
  const t = plain(title);
  let rank = null; let level = 'staff'; const parts = t.split(/[,;&/|+]| and | - /i).map((s) => s.trim()).filter(Boolean);
  let outside = false;
  for (const p of parts) {
    const l = rules.levels.find((x) => x.words.some((w) => findAll(p, w).length)); if (!l) continue;
    if (l.rank === 0) { outside = true; continue; }
    if (rank === null || l.rank > rank) { rank = l.rank; level = l.id; }
  }
  if (rank === null && outside) return { rank: 0, level: 'outside', dept: '', team: 'Outside' };
  // The most words win, then the earliest: "Head of Information Security Engineering" is security.
  let best = null;
  for (const d of rules.departments) for (const w of d.words) for (const m of findAll(t, w)) {
    const size = w.split(' ').length;
    if (!best || size > best.size || (size === best.size && m.start < best.at)) best = { d, size, at: m.start };
  }
  // "Founder & CTO" leads engineering; the founder part only says how senior.
  if (best?.d.id === 'executive' && rank !== 9) {
    for (const d of rules.departments) if (d.id !== 'executive') for (const w of d.words) { const m = findAll(t, w)[0]; if (m && (best.d.id === 'executive' || m.start < best.at)) best = { d, size: 1, at: m.start }; }
  }
  // "CEO, Canada" runs Canada. Whoever leads one region is not the company's own chief.
  if (rank >= 7 && isRegional(t, rules)) { const small = /(?<!managing )\bdirector\b/i.test(t); if (rank >= 8) best = { d: rules.departments.find((d) => d.id === 'executive') ?? best?.d }; rank = small ? 3 : 5; level = small ? 'director' : 'vp'; }
  if (rank === 9) best = { d: rules.departments.find((d) => d.id === 'executive') ?? best?.d };
  // Someone's assistant works for that office and does not run it.
  if (level === 'staff' && /assistant to|executive assistant|office of the/i.test(t)) return { rank: 1, level, dept: '', team: 'Executive' };
  return { rank: rank ?? 1, level, dept: best?.d?.id ?? '', team: best?.d?.name ?? '' };
}
