// A fetched page, ready for checking: its words, its date, and whether it is the company's own.
import { readHtml, readPlain, sentences, tidy } from './text.mjs';
import { isInstruction } from '../checks/instructions.mjs';

export const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
export const within = (host, domain) => !!domain && (host === domain || host.endsWith(`.${domain}`));

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const NUM = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y, m, d) => { const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const t = Date.parse(s); return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s ? null : s; };
/** Every written date, as YYYY-MM-DD. 03/04/2026 is left out: it means two different days. */
export function datesIn(text) {
  const out = []; const add = (at, d) => { if (d) out.push({ at, d }); };
  for (const m of text.matchAll(new RegExp(`\\b(${MONTHS})\\.? (\\d{1,2})(?:st|nd|rd|th)?,? ((?:19|20)\\d\\d)\\b`, 'gi'))) add(m.index, iso(m[3], NUM[m[1].slice(0, 3).toLowerCase()], m[2]));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (${MONTHS})\\.?,? ((?:19|20)\\d\\d)\\b`, 'gi'))) add(m.index, iso(m[3], NUM[m[2].slice(0, 3).toLowerCase()], m[1]));
  for (const m of text.matchAll(/\b((?:19|20)\d\d)-(\d\d)-(\d\d)(?!\d)/g)) add(m.index, iso(m[1], m[2], m[3]));
  for (const m of text.matchAll(new RegExp(`(?<!\\d )\\b(${MONTHS})\\.? ((?:19|20)\\d\\d)\\b`, 'gi'))) add(m.index, iso(m[2], NUM[m[1].slice(0, 3).toLowerCase()], 1));
  return out.sort((a, b) => a.at - b.at).map((x) => x.d);
}
const NEWSY = /\/(news|newsroom|press|press-releases?|blog|blogs|posts?|articles?|stories|events?|media|insights|resources|announcements?|investors?|filings?|webinars?|podcasts?|conference|speakers?)(\/|$)|\/(19|20)\d\d(\/|-|$)/i;
const NEWS_INDEX = /\/(news|newsroom|press|press-releases?|blog|events?|media|insights|investors?)\/?$/i;

function dateOf(doc, flat, url, standing, today) {
  const past = (d) => (d && d <= today ? d : null);
  // A page that stands all year can carry its first publish date for ever, so only its own words count.
  const stated = flat.match(/\b(?:last updated|updated on|last reviewed|last modified|page updated|as of):? (.{0,40})/i);
  if (standing) return stated ? past(datesIn(stated[1])[0]) : null;
  const ld = doc.jsonLd.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1];
  for (const v of [doc.meta['article:published_time'], ld, doc.meta.datepublished, doc.meta['og:published_time'], doc.meta.date, doc.meta.pubdate, doc.meta['dc.date']]) {
    const d = past(datesIn(String(v ?? '').slice(0, 10))[0] ?? datesIn(tidy(v))[0]); if (d) return d;
  }
  const inUrl = url.match(/\/((?:19|20)\d\d)[/-](\d\d)[/-](\d\d)(?!\d)/); if (inUrl) { const d = past(iso(inUrl[1], inUrl[2], inUrl[3])); if (d) return d; }
  const top = past(datesIn(flat.slice(0, 700))[0]); if (top) return top;
  for (const t of doc.times) { const d = past(datesIn(String(t).slice(0, 10))[0]); if (d) return d; }
  return stated ? past(datesIn(stated[1])[0]) : null;
}

/** @param got { url, finalUrl, contentType, body, fetchedAt } */
export function makePage(got, { domain, today }) {
  const url = got.finalUrl ?? got.url; const own = within(hostOf(url), domain);
  const doc = /text\/plain/i.test(got.contentType ?? '') ? readPlain(got.body) : readHtml(got.body);
  const path = (() => { try { return new URL(url).pathname; } catch { return '/'; } })();
  const standing = own && !NEWSY.test(path);
  const whole = doc.blocks.map((b) => b.text).join(' ');
  const published = dateOf(doc, whole, url, standing, today);
  // Words written to steer a tool are taken out before the model or any check sees them.
  let removed = 0; const kept = [];
  for (const b of doc.blocks) {
    if (!isInstruction(b.text)) { kept.push(b); continue; }
    removed++;
    if (b.text.length <= 1200) continue;
    const s = sentences(b.text); const bad = new Set();
    s.forEach((x, i) => { if (isInstruction(x.text)) for (let j = 0; j < 4; j++) bad.add(i + j); });
    const rest = s.filter((_, i) => !bad.has(i)).map((x) => x.text).join(' ');
    if (rest && !isInstruction(rest)) kept.push({ ...b, text: rest });
  }
  let flat = ''; const blocks = [];
  for (const b of kept) { if (flat) flat += ' '; blocks.push({ ...b, start: flat.length, end: flat.length + b.text.length }); flat += b.text; }
  const links = own ? doc.links.map((l) => { try { return { url: new URL(l.url, url).href.split('#')[0], text: l.text }; } catch { return null; } }).filter(Boolean) : [];
  return { url, asked: got.url, title: doc.title, fetchedAt: got.fetchedAt, published, own, standing, index: NEWS_INDEX.test(path), flat, blocks, links, removed };
}

export const blockAt = (page, i) => page.blocks.findIndex((b) => i >= b.start && i <= b.end);
/** The headings a place on the page sits under, nearest first. */
export function headingsOver(page, i) {
  const out = []; let below = 7; const at = blockAt(page, i); const own = page.blocks[at]; if (own?.level) below = own.level;
  for (let k = at - 1; k >= 0 && below > 1; k--) { const b = page.blocks[k]; if (b.level && b.level < below) { out.push(b.text); below = b.level; } }
  return out;
}

const PEOPLE_WORDS = /\b(chief|officer|president|vp|director|head of|manager|counsel|appoint|named|joins?|joined|reports? to|former|founder|c[efimort]o)\b/i;
/** The parts of a long page worth reading. Checks still run on the whole page. */
export function focus(page, cap) {
  if (page.flat.length <= cap) return page.blocks.map((b) => b.text).join('\n');
  const out = []; let size = 0;
  page.blocks.forEach((b, i) => {
    const near = [-1, 0, 1].some((d) => PEOPLE_WORDS.test(page.blocks[i + d]?.text ?? ''));
    if (near && size < cap) { const t = b.text.slice(0, cap - size); out.push(t); size += t.length + 1; }
  });
  return out.join('\n');
}
