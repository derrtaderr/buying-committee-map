import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { view, problems } from '../src/account-file.mjs';
import { layout, topPeople, CARD_W } from '../src/chart/layout.mjs';

const load = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}.account.json`, import.meta.url)));
const place = (v, h = () => 90) => layout({
  ids: v.people.map((p) => p.id), managers: v.managers, lines: v.lines,
  heights: Object.fromEntries(v.people.map((p, i) => [p.id, h(i)])), seats: v.gaps.map((g) => ({ role: g.role, h: 80 })),
});
const boxes = (l) => [...Object.values(l.nodes), ...l.seats];
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const noOverlap = (l) => { const b = boxes(l); for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(!overlap(b[i], b[j]), `box ${i} covers box ${j}`); };
const inside = (l) => { for (const b of boxes(l)) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= l.width && b.y + b.h <= l.height); };

test('the 30-person sample is valid', () => { const a = load('harborline'); assert.deepEqual(problems(a), []); assert.ok(a.people.length >= 28 && a.people.length <= 32); });
for (const f of ['northwind', 'harborline']) test(`${f}: everyone is placed once, nothing overlaps, nothing is outside`, () => {
  const v = view(load(f)); const l = place(v, (i) => 80 + (i * 17) % 60);
  assert.deepEqual(Object.keys(l.nodes).sort(), v.people.map((p) => p.id).sort()); noOverlap(l); inside(l);
});
test('people on one layer share a top edge, and a manager is always above', () => {
  const v = view(load('northwind')); const l = place(v);
  assert.equal(l.nodes['marcus-oyelaran'].y, l.nodes['elena-voss'].y);
  for (const f of ['northwind', 'harborline']) { const w = view(load(f)); const m = place(w); for (const [id, b] of Object.entries(w.managers)) assert.ok(m.nodes[id].y >= m.nodes[b].y + m.nodes[b].h); }
});
test('30 people fit a laptop at a readable size', () => assert.ok(place(view(load('harborline'))).width <= 1980));
test('nobody without a known manager gets a line, and they sit under a label', () => {
  const l = layout({ ids: ['a', 'b', 'c'], managers: { b: 'a' }, lines: { b: 'source' }, heights: { a: 90, b: 90, c: 90 } });
  const label = l.labels.find((x) => x.text === 'No known manager');
  assert.ok(label && l.nodes.c.y > label.y && label.y > l.nodes.b.y + 90);
  assert.ok(!l.edges.some((e) => e.to === 'c'));
});
test('with no lines at all everyone is in the labeled row', () => {
  const l = layout({ ids: ['a', 'b'], managers: {}, lines: {}, heights: { a: 90, b: 90 } });
  assert.equal(l.edges.length, 0); assert.equal(l.main, null); assert.equal(l.labels[0].text, 'No known manager');
});
test('a second team whose top person has no known manager keeps its own lines in that row', () => {
  const l = layout({ ids: ['a', 'b', 'c', 'x', 'y'], managers: { b: 'a', c: 'a', y: 'x' }, lines: { b: 'guess', c: 'guess', y: 'rep' }, heights: { a: 90, b: 90, c: 90, x: 90, y: 90 } });
  assert.equal(l.main, 'a'); assert.ok(l.nodes.x.y > l.labels[0].y); assert.equal(l.edges.find((e) => e.to === 'y').style, 'solid');
});
test('the piece of line touching a person is dotted for a guess and solid otherwise', () => {
  for (const f of ['northwind', 'harborline']) {
    const v = view(load(f)); const l = place(v);
    for (const id of Object.keys(v.managers)) {
      const mine = l.edges.filter((e) => e.to === id); assert.equal(mine.length, 1, id);
      assert.equal(mine[0].style, v.lines[id] === 'guess' ? 'guess' : 'solid', id);
      const [x, y] = mine[0].points.at(-1); const n = l.nodes[id];
      assert.ok((y === n.y && x === n.x + n.w / 2) || (x === n.x && y > n.y && y < n.y + n.h), `${id}: the line misses the card`);
    }
  }
});
test('two pieces of line never lie on top of each other, so dots stay dots', () => {
  const l = place(view(load('harborline'))); const seg = l.edges.map((e) => e.points);
  for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) for (const k of [0, 1]) {
    const [a, b] = [seg[i], seg[j]]; const o = 1 - k;
    if (a[0][k] === a[1][k] && b[0][k] === b[1][k] && a[0][k] === b[0][k]) {
      const r = (s) => [Math.min(s[0][o], s[1][o]), Math.max(s[0][o], s[1][o])];
      const [p, q] = [r(a), r(b)]; assert.ok(Math.min(p[1], q[1]) - Math.max(p[0], q[0]) <= 0, `pieces ${i} and ${j}`);
    }
  }
});
test('no line crosses a card', () => {
  const l = place(view(load('harborline')), (i) => 80 + (i * 17) % 60);
  for (const e of l.edges) for (const [id, n] of Object.entries(l.nodes)) {
    const xs = e.points.map((p) => p[0]); const ys = e.points.map((p) => p[1]);
    const hit = Math.max(...xs) > n.x && Math.min(...xs) < n.x + n.w && Math.max(...ys) > n.y && Math.min(...ys) < n.y + n.h;
    assert.ok(!hit, `a line runs through ${id}`);
  }
});
test('a deep chain and a manager with 14 reports still place cleanly', () => {
  const ids = Array.from({ length: 24 }, (_, i) => `p${i}`); const managers = {};
  for (let i = 1; i < 10; i++) managers[`p${i}`] = `p${i - 1}`;
  for (let i = 10; i < 24; i++) managers[`p${i}`] = 'p3';
  const l = layout({ ids, managers, lines: Object.fromEntries(Object.keys(managers).map((k) => [k, 'guess'])), heights: Object.fromEntries(ids.map((i) => [i, 100])) });
  noOverlap(l); inside(l); assert.equal(l.nodes.p0.w, CARD_W);
});
test('an empty chart does not break', () => assert.ok(layout({ ids: [], managers: {}, lines: {}, heights: {} }).width >= 0));

const who = (...titles) => titles.map((t, i) => ({ id: `p${i}`, title: t, status: 'current' }));
const tops = (people, managers = {}) => topPeople({ people, managers, company: { name: 'Northwind Robotics' } });
test('the top job is known by its title', () => {
  for (const t of ['CEO', 'C.E.O.', 'Chief Executive Officer', 'chief executive', 'President', 'Managing Director', 'Owner', 'Founder and CEO', 'Co-Founder & CEO', 'President and Chief Executive Officer', 'Chairman, CEO', 'Interim CEO', 'CEO of Northwind Robotics', 'President and COO']) assert.deepEqual(tops(who('Buyer', t)), ['p1'], t);
  for (const t of ['Vice President', 'Senior Vice President, Sales', 'Office of the CEO', 'Chief of Staff, Office of the CEO', 'Executive Assistant to the CEO', 'Chief of Staff, CEO', 'Product Owner', 'President, Europe', 'Managing Director, EMEA', 'Founder', 'Chief Financial Officer']) assert.deepEqual(tops(who(t)), [], t);
});
test('a president is the top job only when there is no CEO, and someone who left only when nobody current is', () => {
  assert.deepEqual(tops(who('President', 'CEO')), ['p1']); assert.deepEqual(tops(who('Co-CEO', 'CEO')), ['p0', 'p1']);
  const p = who('CEO', 'CEO'); p[0].status = 'left'; assert.deepEqual(tops(p), ['p1']); assert.deepEqual(tops([p[0]]), ['p0']);
});
test('a CEO the chart says reports to someone stays under them', () => assert.deepEqual(tops(who('CEO', 'Chair'), { p0: 'p1' }), ['p1']));
test('a CEO with no known reports is at the top, with no line drawn, and never under "No known manager"', () => {
  const a = load('northwind'); a.reports = a.reports.filter((r) => r.managerId !== 'dana-whitfield'); const v = view(a);
  const l = layout({ ids: v.people.map((p) => p.id), managers: v.managers, lines: v.lines, heights: Object.fromEntries(v.people.map((p) => [p.id, 90])), top: topPeople(v) });
  const label = l.labels.find((x) => x.text === 'No known manager'); assert.equal(l.nodes['dana-whitfield'].y, 0); assert.ok(l.nodes['marcus-oyelaran'].y > label.y && l.nodes['elena-voss'].y > label.y);
  assert.deepEqual(l.edges.filter((e) => e.to).map((e) => e.to).sort(), Object.keys(v.managers).sort()); noOverlap(l); inside(l);
});
test('two people in the top job are side by side at the top', () => {
  const l = layout({ ids: ['a', 'b', 'c'], managers: { c: 'a' }, lines: { c: 'guess' }, heights: { a: 90, b: 90, c: 90 }, top: ['a', 'b'] });
  assert.equal(l.nodes.a.y, 0); assert.equal(l.nodes.b.y, 0); assert.deepEqual(l.labels, []); noOverlap(l); inside(l);
});
