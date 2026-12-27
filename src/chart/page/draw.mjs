// Draws the chart as one SVG. The screen and the saved image use the same drawing, so they always match.
import { ROLES } from '/account-file.mjs';
import { layout, topPeople, CARD_W } from '/chart/layout.mjs';
import { s, day } from './dom.mjs';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const INK = '#1c2733', SOFT = '#566270', LINE = '#8492a2', EDGE = '#ccd4dd';
export const COLORS = {
  runs: ['#1f5fae', '#e7f0fa'], decides: ['#6a3da6', '#f0eaf8'], uses: ['#0c6b66', '#e0f2f0'], stops: ['#a8362b', '#fbeae8'], signs: ['#9a2a66', '#fae8f1'],
};
const NO_PART = ['#566270', '#eceff3'];
// "Likely" is part of the word, so a printed chart still says which parts are only likely.
export const partWords = (r) => (r.label === 'confirmed' ? ROLES[r.role].name : `Likely ${ROLES[r.role].name[0].toLowerCase()}${ROLES[r.role].name.slice(1)}`);

const pen = document.createElement('canvas').getContext('2d');
const wide = (t, size, weight = 400) => { pen.font = `${weight} ${size}px ${FONT}`; return pen.measureText(t).width; };
function clip(t, max, size, weight) {
  if (wide(t, size, weight) <= max) return t;
  const cs = [...t]; while (cs.length && wide(`${cs.join('')}…`, size, weight) > max) cs.pop();
  return `${cs.join('').trimEnd()}…`;
}
function wrap(t, max, size, rows, weight) {
  const out = ['']; const words = t.trim().split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const next = out.at(-1) ? `${out.at(-1)} ${words[i]}` : words[i];
    if (wide(next, size, weight) <= max || !out.at(-1)) out[out.length - 1] = next;
    else if (out.length === rows) { out[rows - 1] = `${out[rows - 1]} ${words.slice(i).join(' ')}`; break; } else out.push(words[i]);
  }
  return out.map((l) => clip(l, max, size, weight));
}
const text = (t, x, y, size, fill, weight, more) => s('text', { x, y, 'font-size': size, fill, ...(weight && { 'font-weight': weight }), ...more }, t);
const initials = (n) => { const w = n.trim().split(/\s+/).filter((x) => /^\p{L}/u.test(x)); return (w.length ? [w[0], w.length > 1 ? w.at(-1) : ''] : ['?']).map((x) => [...x][0] ?? '').join('').toUpperCase(); };

const PAD = 12, TX = 52, TW = CARD_W - TX - PAD, CHIP = 20;

/** Works out what a card says and how tall it is, before anything is placed. */
function card(p, v) {
  const title = wrap(p.title, TW, 12, 2); const chips = [];
  if (v.champions[p.id]) chips.push({ words: 'Champion', ink: '#fff', fill: INK, mark: 'star' });
  for (const r of v.roles[p.id]) { const [c, tint] = COLORS[r.role]; chips.push(r.label === 'confirmed' ? { words: partWords(r), ink: '#fff', fill: c, mark: 'tick' } : { words: partWords(r), ink: c, fill: tint }); }
  let x = PAD, row = 0;
  for (const c of chips) { c.w = Math.ceil(wide(c.words, 11, 600)) + 16 + (c.mark ? 14 : 0); if (x > PAD && x + c.w > CARD_W - PAD) { x = PAD; row++; } c.x = x; c.row = row; x += c.w + 6; }
  let y = 16 + 18 + title.length * 15; const chipY = y + 6; if (chips.length) y = chipY + (row + 1) * (CHIP + 5) - 5;
  const status = p.status === 'left' ? 'Left the company' : p.status === 'check' ? 'Needs a check' : null; const statusY = y + 8;
  if (status) y = statusY + 16;
  return { title, chips, chipY, status, statusY, h: Math.max(60, Math.ceil(y + 12)) };
}

function drawCard(p, v, c, n, selected) {
  const gone = p.status === 'left'; const [ink, tint] = COLORS[v.roles[p.id][0]?.role] ?? NO_PART;
  const says = [p.name, p.title, ...c.chips.map((x) => x.words + (x.mark === 'tick' ? ', confirmed' : '')), c.status].filter(Boolean).join('. ');
  return s('g', { class: 'card', 'data-id': p.id, transform: `translate(${n.x} ${n.y})`, tabindex: 0, role: 'button', 'aria-label': says, 'aria-pressed': String(selected) },
    s('title', null, `${p.name}, ${p.title}`),
    s('rect', { class: 'face', width: n.w, height: n.h, rx: 6, fill: gone ? '#f3f5f7' : '#fff', stroke: selected ? '#1f5fae' : EDGE, 'stroke-width': selected ? 2 : 1 }),
    s('circle', { cx: PAD + 15, cy: 29, r: 15, fill: gone ? '#e2e6eb' : tint }),
    text(initials(p.name), PAD + 15, 33, 11, gone ? SOFT : ink, 600, { 'text-anchor': 'middle' }),
    text(clip(p.name, TW, 13.5, 600), TX, 26, 13.5, gone ? SOFT : INK, 600, gone && { 'text-decoration': 'line-through' }),
    c.title.map((t, i) => text(t, TX, 43 + i * 15, 12, SOFT)),
    c.chips.map((k) => {
      const y = c.chipY + k.row * (CHIP + 5); const tx = k.x + 8 + (k.mark ? 14 : 0);
      return [s('rect', { x: k.x, y, width: k.w, height: CHIP, rx: 4, fill: k.fill }),
        k.mark === 'tick' && s('path', { d: `M${k.x + 8} ${y + 10.5}l3 3 5.5-6.5`, fill: 'none', stroke: k.ink, 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
        k.mark === 'star' && s('path', { d: star(k.x + 12.5, y + 10, 5.2), fill: k.ink }),
        text(k.words, tx, y + 14, 11, k.ink, 600)];
    }).flat(),
    c.status && [s('circle', { cx: PAD + 6, cy: c.statusY + 7, r: 6, fill: gone ? '#77828f' : '#a05a00' }),
      s('path', { d: gone ? `M${PAD + 3.5} ${c.statusY + 4.5}l5 5m0-5l-5 5` : `M${PAD + 6} ${c.statusY + 3.5}v4m0 2.6v.1`, stroke: '#fff', 'stroke-width': 1.6, 'stroke-linecap': 'round', fill: 'none' }),
      text(c.status, PAD + 18, c.statusY + 11, 11.5, gone ? SOFT : '#8a4d00', 600)]);
}
function star(x, y, r) { let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const q = i % 2 ? r * 0.45 : r; d += `${i ? 'L' : 'M'}${(x + q * Math.cos(a)).toFixed(1)} ${(y + q * Math.sin(a)).toFixed(1)}`; } return `${d}Z`; }
const stroke = (style) => ({ stroke: LINE, 'stroke-width': style === 'guess' ? 2 : 1.6, fill: 'none', ...(style === 'guess' ? { 'stroke-dasharray': '0.1 5', 'stroke-linecap': 'round' } : { 'stroke-linecap': 'square' }) });

function seatText(g) { return wrap(g.ask, CARD_W - 2 * PAD, 12, 4); }
const HINTS = { 'No known manager': 'We don\'t know who these people report to.', 'Open seats': 'Nobody here fills these yet. Ask your contact.' };

/** The whole chart as one <g>, with its size. */
export function drawChart(v, selected) {
  const cards = Object.fromEntries(v.people.map((p) => [p.id, card(p, v)]));
  const l = layout({ ids: v.people.map((p) => p.id), managers: v.managers, lines: v.lines, top: topPeople(v), heights: Object.fromEntries(Object.entries(cards).map(([id, c]) => [id, c.h])),
    seats: v.gaps.map((g) => ({ role: g.role, h: 44 + seatText(g).length * 16 })) });
  const person = new Map(v.people.map((p) => [p.id, p]));
  const g = s('g', { 'font-family': FONT },
    l.edges.map((e) => s('path', { d: `M${e.points.map((p) => p.join(' ')).join('L')}`, ...stroke(e.style) })),
    l.labels.map((b) => [b.y > 0 && s('path', { d: `M0 ${b.y - 16}H${l.width}`, stroke: '#dde2e8', 'stroke-width': 1 }), text(b.text, 0, b.y + 14, 14, INK, 600), text(HINTS[b.text], wide(b.text, 14, 600) + 12, b.y + 14, 12, SOFT)]).flat(),
    // Top to bottom, left to right, so the Tab key follows the eye.
    Object.entries(l.nodes).sort(([, a], [, b]) => a.y - b.y || a.x - b.x).map(([id, n]) => drawCard(person.get(id), v, cards[id], n, id === selected)),
    l.seats.map((b) => { const gap = v.gaps.find((x) => x.role === b.role); const c = COLORS[b.role][0];
      return s('g', { class: 'seat', 'data-role': b.role, transform: `translate(${b.x} ${b.y})`, tabindex: 0, role: 'button', 'aria-label': `Open seat: ${ROLES[b.role].name}. ${gap.ask} Add a person.` },
        s('rect', { class: 'face', width: b.w, height: b.h, rx: 6, fill: '#fff', stroke: '#9aa6b3', 'stroke-dasharray': '6 4' }),
        text(ROLES[b.role].name, PAD, 25, 13, c, 600), seatText(gap).map((t, i) => text(t, PAD, 45 + i * 16, 12, SOFT))); }));
  return { g, layout: l };
}

/** The legend, drawn the same way on the page and in the saved image. */
export function legend() {
  let x = 0; const g = s('g', { 'font-family': FONT }); const say = (t, gap = 22) => { g.append(text(t, x, 14, 12, SOFT)); x += wide(t, 12) + gap; };
  g.append(s('path', { d: `M0 10H30`, ...stroke('solid') })); x = 38; say('Reports to, from a source or set by you');
  g.append(s('path', { d: `M${x} 10H${x + 30}`, ...stroke('guess') })); x += 38; say('Dotted line: a guess');
  g.append(s('rect', { x, y: 1, width: 18, height: 18, rx: 4, fill: SOFT }), s('path', { d: `M${x + 5} 10.5l3 3 5.5-6.5`, fill: 'none', stroke: '#fff', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })); x += 25; say('Confirmed by someone', 0);
  return { g, w: Math.ceil(x), h: 20 };
}

/** The whole chart as a PNG, with a title and the legend. */
export async function toPng(v) {
  const M = 40, TOP = 74; const { g, layout: l } = drawChart(v, null); const key = legend();
  const words = [v.company.name, `Buying committee for ${v.selling}. Researched ${day(v.generatedAt)}.`];
  const w = Math.ceil(Math.max(l.width, key.w, Math.min(1000, wide(words[1], 13)))) + 2 * M; const h = Math.ceil(l.height + TOP + 2 * M + 44);
  g.setAttribute('transform', `translate(${M} ${M + TOP - 14})`); key.g.setAttribute('transform', `translate(${M} ${h - M - 8})`);
  const svg = s('svg', { xmlns: 'http://www.w3.org/2000/svg', width: w, height: h, viewBox: `0 0 ${w} ${h}` }, s('rect', { width: w, height: h, fill: '#fff' }),
    s('g', { 'font-family': FONT }, text(clip(words[0], w - 2 * M, 22, 600), M, M + 16, 22, INK, 600), text(clip(words[1], w - 2 * M, 13), M, M + 38, 13, SOFT)), g, key.g);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    // Twice the size for a sharp slide, less when the browser could not hold it.
    const scale = Math.min(2, 16000 / w, 16000 / h, Math.sqrt(120e6 / (w * h))); const c = document.createElement('canvas'); c.width = Math.floor(w * scale); c.height = Math.floor(h * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('The image could not be made.'))), 'image/png'); });
  } finally { URL.revokeObjectURL(url); }
}
