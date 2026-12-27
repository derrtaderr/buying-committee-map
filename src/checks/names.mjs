// Names: what counts as one, and when two spellings are one person.
import { tidy } from '../research/text.mjs';
const AFTER = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md', 'mba', 'cpa', 'cfa', 'pmp', 'jd', 'esq', 'ma', 'ms', 'msc', 'cissp', 'shrm', 'sphr', 'cism', 'cisa', 'pe', 'rn']);
const BEFORE = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'mx', 'prof', 'professor', 'sir']);
const NICK = ['robert bob rob bobby', 'william bill will billy liam', 'elizabeth liz beth lizzie eliza betsy', 'michael mike mick', 'richard rick dick rich', 'james jim jimmy jamie', 'john jack johnny', 'jonathan jon', 'joseph joe joey', 'margaret maggie meg peggy', 'katherine catherine kathryn kate katie kathy cathy', 'edward ed eddie ted', 'theodore ted theo', 'anthony tony', 'charles charlie chuck', 'thomas tom tommy', 'daniel dan danny', 'david dave', 'matthew matt', 'christopher chris', 'steven stephen steve', 'andrew andy drew', 'jennifer jen jenny', 'patricia pat patty tricia', 'susan sue suzy', 'deborah deb debbie', 'gregory greg', 'samuel samantha sam', 'alexander alexandra alex', 'nicholas nick', 'benjamin ben', 'timothy tim', 'rebecca becky', 'victoria vicky tori'].map((s) => new Set(s.split(' ')));
const plain = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['.]/g, '').normalize('NFC');
export const nameParts = (name) => {
  const w = plain(tidy(name).split(',')[0]).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  while (w.length > 1 && BEFORE.has(w[0])) w.shift();
  while (w.length > 2 && AFTER.has(w.at(-1))) w.pop();
  return w;
};
/** The name without titles and credentials, as written: "Dr. Ana Ruiz, CPA" is "Ana Ruiz". */
export function cleanName(name) {
  const w = tidy(name).split(',')[0].split(' ').filter(Boolean);
  while (w.length > 1 && BEFORE.has(plain(w[0]))) w.shift();
  while (w.length > 2 && AFTER.has(plain(w.at(-1)))) w.pop();
  return w.join(' ');
}
export function samePerson(a, b) {
  const [x, y] = [nameParts(a), nameParts(b)];
  if (x.join(' ') === y.join(' ')) return true;
  if (x.length < 2 || y.length < 2) return false;
  const mid = [x.slice(1, -1), y.slice(1, -1)];
  // A middle name that both give and that differs means two people.
  if (mid[0].length && mid[1].length && mid[0][0][0] !== mid[1][0][0]) return false;
  return x.at(-1) === y.at(-1) && (x[0] === y[0] || NICK.some((n) => n.has(x[0]) && n.has(y[0])));
}
const NOT_A_NAME = /\b(team|officer|director|manager|president|vice|chief|head|leadership|board|staff|department|office|company|our|the|sales|marketing|finance|support|customer|contact|careers|group|inc|llc|ltd|unknown|anonymous|tbd|n\/a|hiring|vacant|open)\b/i;
export function looksLikeName(name) {
  const n = cleanName(name); const w = n.split(' ');
  if (!n || n.length > 60 || /[\d@/<>{}|=]|https?:/.test(n) || NOT_A_NAME.test(n)) return false;
  if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,8}$/u.test(n.replace(/ /g, ''))) return true;
  return w.length >= 2 && w.length <= 6 && w.filter((x) => /^\p{Lu}/u.test(x)).length >= 2;
}
