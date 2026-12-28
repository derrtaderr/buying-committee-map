import test from 'node:test';
import assert from 'node:assert/strict';
import { oldNames, withoutOld } from '../src/chart/old.mjs';
import { readFileSync } from 'node:fs';

const P = (id, status = 'current', statusReason = '', more = {}) => ({ id, name: id, title: 'VP', status, statusReason, origin: 'research', edited: false, ...more });
const V = (people, { roles = {}, champions = {}, managers = {}, lines = {} } = {}) => ({ people, roles: Object.fromEntries(people.map((p) => [p.id, roles[p.id] ?? []])), champions, managers, lines });
const OLD = 'the newest source is over 12 months old (2020-01-31)'; const DOUBT = 'the reader thought a page might say they left';
const hid = (v) => [...oldNames(v)].sort();

test('people who left, and those only an old or doubtful page names, are kept out of sight', () => {
  assert.deepEqual(hid(V([P('now'), P('gone', 'left', 'a page says they left'), P('old', 'check', OLD), P('doubt', 'check', DOUBT)])), ['doubt', 'gone', 'old']);
});
test('a person the pages disagree about, one still leaving, and one with no date stay in view', () => {
  assert.deepEqual(hid(V([P('a', 'check', 'a page says they left (2026-05-11), but a newer page (2026-06-22) still names them here'), P('b', 'check', 'a page says they are leaving'), P('c', 'check', 'the only source has no date'), P('d', 'check', 'another source gives a different job: CTO')])), []);
});
test('a part in the deal, a champion, and anything the rep did keep an old name in view', () => {
  const v = V([P('part', 'check', OLD), P('champ', 'check', OLD), P('note', 'check', OLD, { edited: true }), P('moved', 'left'), P('boss')], { roles: { part: [{ role: 'signs' }] }, champions: { champ: { by: 'you' } }, managers: { moved: 'boss' }, lines: { moved: 'rep' } });
  assert.deepEqual(hid(v), []);
});
test('a known manager stays, up the whole line; a guessed one goes and takes the guess along', () => {
  const people = [P('top', 'left'), P('mid', 'check', OLD), P('ann'), P('gone', 'left'), P('ray')];
  const v = V(people, { managers: { mid: 'top', ann: 'mid', ray: 'gone' }, lines: { mid: 'source', ann: 'source', ray: 'guess' } }); assert.deepEqual(hid(v), ['gone']);
  const w = withoutOld(v); assert.deepEqual(w.people.map((p) => p.id), ['top', 'mid', 'ann', 'ray']); assert.deepEqual(w.managers, { mid: 'top', ann: 'mid' }); assert.deepEqual(w.lines, { mid: 'source', ann: 'source' }); assert.equal(v.people.length, 5);
});
test('the reasons it looks for are the ones the research writes', () => {
  const src = readFileSync(new URL('../src/checks/people.mjs', import.meta.url), 'utf8'); assert.match(src, /the newest source is over 12 months old/); assert.match(src, /the reader thought a page might say they left/);
});
