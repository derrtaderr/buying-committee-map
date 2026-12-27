// Turns a page into words we can check a quote against. Everything on a page is data.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', middot: '·', bull: '•', copy: '©', reg: '®', trade: '™', shy: '', eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', szlig: 'ß', oslash: 'ø', aring: 'å', Eacute: 'É', Ouml: 'Ö', Uuml: 'Ü', Auml: 'Ä' };
export function decode(s) {
  return String(s ?? '').replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (all, hex, dec, name) => {
    if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
    const n = hex ? parseInt(hex, 16) : Number(dec);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ';
  });
}

/** One spelling for things that look the same: spaces, quotes, dashes, entities, invisible marks. Case is kept. */
export function tidy(s) {
  return decode(s).normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/[‘’‚‛′`´]/g, "'").replace(/[“”„‟″«»]/g, '"').replace(/[‐-―−]/g, '-')
    .replace(/\s+/g, ' ').replace(/ ([,.;:!?)\]])/g, '$1').trim();
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every place `phrase` stands in `text` as whole words, in any case. Both must be tidy. */
export function findAll(text, phrase) {
  if (!phrase) return [];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(phrase)}(?![\\p{L}\\p{N}])`, 'giu');
  return [...text.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}
export const holds = (text, phrase) => findAll(text, phrase).length > 0;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const DROP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'select', 'textarea', 'canvas', 'object']);
const TIGHT = new Set(['b', 'i', 'em', 'strong', 'u', 'sup', 'sub', 'mark', 'small', 'abbr', 'wbr', 'font']);
const INLINE = new Set(['span', 'a', 'label', 'time', 'cite', 'q', 'code', 'button', 'img', 'input']);
const RAW = new Set(['script', 'style', 'textarea']);
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? decode(m[1] ?? m[2] ?? m[3]) : ''; };
const isHidden = (tag) => /\shidden(?=[\s=>/])/i.test(tag) || /^true$/i.test(attr(tag, 'aria-hidden')) || /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])/i.test(attr(tag, 'style'));

/** HTML to blocks of words. Text nobody would see on the page is left out. */
export function readHtml(html) {
  const src = String(html).replace(/<!--[\s\S]*?(?:-->|$)/g, ' ');
  const blocks = []; const links = []; const meta = {}; const times = [];
  let title = ''; let words = ''; let level = 0; let link = null; let inTitle = false; let jsonLd = '';
  let hidden = null; // { name, depth } while inside something not shown
  const flush = () => { const t = tidy(words); if (t) blocks.push({ text: t, level }); words = ''; };
  const re = /<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  let at = 0; let m;
  const say = (raw) => { if (hidden) return; if (inTitle) title += raw; else { words += raw; if (link) link.text += raw; } };
  while ((m = re.exec(src))) {
    say(src.slice(at, m.index)); at = re.lastIndex;
    const [tag, close, rawName] = m; const name = rawName.toLowerCase();
    if (!close && RAW.has(name)) { // its content is not HTML
      const end = src.slice(at).search(new RegExp(`</${name}\\b`, 'i'));
      const body = end < 0 ? src.slice(at) : src.slice(at, at + end);
      if (name === 'script' && /ld\+json/i.test(attr(tag, 'type'))) jsonLd += body;
      at = end < 0 ? src.length : src.indexOf('>', at + end) + 1 || src.length; re.lastIndex = at;
      continue;
    }
    if (hidden) {
      if (name === hidden.name && !tag.endsWith('/>')) hidden.depth += close ? -1 : 1;
      if (hidden.depth <= 0) hidden = null;
      continue;
    }
    if (!close && !VOID.has(name) && !tag.endsWith('/>') && (DROP.has(name) || isHidden(tag))) { hidden = { name, depth: 1 }; continue; }
    if (name === 'title') { inTitle = !close; continue; }
    if (name === 'meta') { const k = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop')).toLowerCase(); if (k) meta[k] ??= attr(tag, 'content'); continue; }
    if (name === 'time' && !close) times.push(attr(tag, 'datetime'));
    if (name === 'a') {
      if (close) { if (link) { link.text = tidy(link.text); links.push(link); } link = null; } else link = { url: attr(tag, 'href'), text: '' };
    }
    if (TIGHT.has(name)) continue;
    if (INLINE.has(name)) { words += ' '; continue; }
    if (name === 'td' || name === 'th') { words += ' '; continue; }
    flush();
    const h = name.match(/^h([1-6])$/); if (h) level = close ? 0 : Number(h[1]);
  }
  say(src.slice(at)); flush();
  return { title: tidy(title), blocks, links, meta, times, jsonLd };
}
export const readPlain = (text) => ({ title: '', blocks: String(text).split(/\n\s*\n/).map((t) => ({ text: tidy(t), level: 0 })).filter((b) => b.text), links: [], meta: {}, times: [], jsonLd: '' });

const ABBR = /(?:\b(?:mr|mrs|ms|dr|prof|st|jr|sr|inc|corp|co|ltd|vs|no|dept|u\.s|e\.g|i\.e|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)|\b\p{Lu})\.$/iu;
/** Sentences with their place in the text. */
export function sentences(text) {
  const out = []; let start = 0;
  for (const m of text.matchAll(/[.!?]["')\]]?\s+(?=["'(]?[\p{Lu}\p{N}])/gu)) {
    const end = m.index + m[0].trimEnd().length;
    if (ABBR.test(text.slice(start, m.index + 1)) && m[0][0] === '.') continue;
    out.push({ start, end, text: text.slice(start, end) }); start = m.index + m[0].length;
  }
  if (start < text.length) out.push({ start, end: text.length, text: text.slice(start) });
  return out;
}
