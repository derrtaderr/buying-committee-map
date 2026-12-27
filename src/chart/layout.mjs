// Where every card and line goes. No page here: ids and heights in, boxes and line pieces out.
export const CARD_W = 204;
const GAP = 16, LAYER = 48, INDENT = 28, RAIL = 12, STACK_GAP = 12, COLUMN = 6, LABEL = 34, SECTION = 40;
const WIDE = 1300;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

/**
 * One tree. Reports sit in a row under their manager. When `stack` is on, people with no reports of
 * their own are stacked down a side rail, which is what keeps 30 people readable.
 */
function tree(root, kids, heights, lines, stack) {
  const tall = []; // the height of each layer
  const block = (id, depth) => {
    tall[depth] = Math.max(tall[depth] ?? 0, heights[id]);
    const all = kids[id] ?? []; const leaves = all.filter((k) => !kids[k]?.length);
    const stacked = stack && leaves.length >= (depth === 0 ? 6 : 2); const items = [];
    for (const k of all) if (!stacked || kids[k]?.length) items.push(block(k, depth + 1));
    if (stacked) for (let i = 0; i < leaves.length; i += COLUMN) items.push({ column: leaves.slice(i, i + COLUMN), w: INDENT + CARD_W });
    const inner = sum(items.map((i) => i.w)) + GAP * Math.max(0, items.length - 1);
    return { id, depth, items, w: Math.max(CARD_W, inner), inner };
  };
  const top = block(root, 0);
  const layerY = [0]; for (let d = 0; d < tall.length; d++) layerY.push(layerY[d] + tall[d] + LAYER);

  const nodes = {}, edges = []; let height = 0;
  const style = (id) => (lines[id] === 'guess' ? 'guess' : 'solid');
  const line = (st, a, b, to) => { if (to || a[0] !== b[0] || a[1] !== b[1]) edges.push({ style: st, points: [a, b], ...(to && { to }) }); };
  const card = (id, x, y) => { nodes[id] = { x, y, w: CARD_W, h: heights[id] }; height = Math.max(height, y + heights[id]); };

  // Down a rail: solid as far as the last known line, dotted past it, and one short piece into each card.
  const rail = (x, from, column, y0) => {
    let y = y0; const at = column.map((id) => { card(id, x - RAIL + INDENT, y); const mid = y + Math.round(heights[id] / 2); y += heights[id] + STACK_GAP; return { id, mid }; });
    const solid = at.filter((a) => style(a.id) === 'solid').at(-1)?.mid ?? from;
    line('solid', [x, from], [x, solid]); line('guess', [x, solid], [x, at.at(-1).mid]);
    for (const a of at) line(style(a.id), [x, a.mid], [x - RAIL + INDENT, a.mid], a.id);
  };

  // Returns the middle of the card it placed.
  const put = (b, x) => {
    const y = layerY[b.depth]; const below = y + heights[b.id]; const next = layerY[b.depth + 1];
    if (b.items.length === 1 && b.items[0].column) { card(b.id, x, y); rail(x + RAIL, below, b.items[0].column, next); return x + CARD_W / 2; }
    let cx = x + (b.w - b.inner) / 2; const bus = next - LAYER / 2;
    const ends = b.items.map((i) => {
      const left = cx; cx += i.w + GAP;
      if (!i.column) return { i, x: put(i, left), style: style(i.id) };
      return { i, x: left + RAIL, style: i.column.some((id) => style(id) === 'solid') ? 'solid' : 'guess' };
    });
    const mid = ends.length ? (ends[0].i.column || ends.at(-1).i.column ? x + b.w / 2 : (ends[0].x + ends.at(-1).x) / 2) : x + CARD_W / 2;
    card(b.id, mid - CARD_W / 2, y);
    if (!ends.length) return mid;
    line(ends.some((e) => e.style === 'solid') ? 'solid' : 'guess', [mid, below], [mid, bus]);
    // The shared crossbar: solid out to the furthest known line on each side, dotted beyond it.
    for (const side of [-1, 1]) {
      const far = (es) => es.reduce((m, e) => (side * (e.x - m) > 0 ? e.x : m), mid);
      const s = far(ends.filter((e) => e.style === 'solid')); line('solid', [mid, bus], [s, bus]); line('guess', [s, bus], [far(ends), bus]);
    }
    for (const e of ends) { if (e.i.column) rail(e.x, bus, e.i.column, next); else line(e.style, [e.x, bus], [e.x, next], e.i.id); }
    return mid;
  };
  put(top, 0);
  return { nodes, edges, w: top.w, h: height };
}

const TOP = /^(co-?)?(ceo|chief executive( officer)?|managing director|owner)$/;
const PRESIDENT = /^(co-?)?president$/;
const BESIDE = /^((co-?)?founder|(co-?|executive )?chair(man|woman|person)?( of the board)?|chief [a-z ]+ officer|c[a-z]o)$/;

/** Which top job a title names: 'ceo', 'president' or null. Every part must be a company-wide job, so "President, Europe" is not one. */
function topJob(title, company) {
  let t = title.toLowerCase().replace(/\./g, '').trim();
  for (const w of [' of ', ' at ', ', ']) { const end = w + company.toLowerCase().replace(/\./g, '').trim(); if (t.endsWith(end)) t = t.slice(0, -end.length); }
  const parts = t.split(/\s*(?:,|&|\/|\||\band\b)\s*/).filter(Boolean).map((p) => p.replace(/^(interim|acting|group|global) /, ''));
  if (!parts.every((p) => TOP.test(p) || PRESIDENT.test(p) || BESIDE.test(p))) return null;
  return parts.some((p) => TOP.test(p)) ? 'ceo' : parts.some((p) => PRESIDENT.test(p)) ? 'president' : null;
}

/** Who belongs at the top of the chart by title. When the chart says one of them has a manager, it is whoever they report up to. */
export function topPeople({ people, managers, company }) {
  const pick = (job, left) => people.filter((p) => (p.status === 'left') === left && topJob(p.title, company.name) === job);
  const found = [['ceo', false], ['president', false], ['ceo', true], ['president', true]].map(([j, l]) => pick(j, l)).find((x) => x.length) ?? [];
  const root = (id) => { while (managers[id]) id = managers[id]; return id; };
  return [...new Set(found.map((p) => root(p.id)))];
}

export function layout({ ids, managers, lines, heights, seats = [], top = [] }) {
  const kids = {}; for (const id of ids) if (managers[id]) (kids[managers[id]] ??= []).push(id);
  const size = (id) => 1 + sum((kids[id] ?? []).map(size));
  const tops = ids.filter((id) => !managers[id]);
  // The top job leads the chart. With no such title, the largest team does. Nobody is hung under them without a line that says so.
  const largest = tops.filter((id) => kids[id]?.length).reduce((best, id) => (best === null || size(id) > size(best) ? id : best), null);
  const lead = top.length ? top : largest ? [largest] : [];
  const out = { nodes: {}, edges: [], seats: [], labels: [], main: lead[0] ?? null, width: 0, height: 0 };
  const add = (t, x, y) => {
    for (const [id, n] of Object.entries(t.nodes)) out.nodes[id] = { ...n, x: n.x + x, y: n.y + y };
    for (const e of t.edges) out.edges.push({ ...e, points: e.points.map(([a, b]) => [a + x, b + y]) });
    out.width = Math.max(out.width, x + t.w); out.height = Math.max(out.height, y + t.h);
  };
  if (lead.length) {
    const draw = (stack) => lead.map((id) => tree(id, kids, heights, lines, stack)); let trees = draw(false);
    if (sum(trees.map((t) => t.w + GAP)) - GAP > WIDE) trees = draw(true);
    let x = 0; for (const t of trees) { add(t, x, 0); x += t.w + GAP; }
  }

  const rowW = Math.max(out.width, 4 * CARD_W + 3 * GAP);
  const row = (text, items, place) => {
    if (!items.length) return;
    let x = 0, y = out.height + (out.height ? SECTION : 0), h = 0; out.labels.push({ text, x: 0, y }); y += LABEL;
    for (const i of items) { if (x && x + i.w > rowW) { x = 0; y += h + GAP; h = 0; } place(i, x, y); x += i.w + GAP; h = Math.max(h, i.h); }
    out.width = Math.max(out.width, CARD_W);
  };
  row('No known manager', tops.filter((id) => !lead.includes(id)).map((id) => tree(id, kids, heights, lines, true)), add);
  row('Open seats', seats.map((s) => ({ ...s, w: CARD_W })), (s, x, y) => { out.seats.push({ ...s, x, y }); out.width = Math.max(out.width, x + s.w); out.height = Math.max(out.height, y + s.h); });
  return out;
}
