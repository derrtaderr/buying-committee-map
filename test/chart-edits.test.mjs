import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { view, emptyEdits } from '../src/account-file.mjs';
import * as ed from '../src/chart/edits.mjs';
import { toCsv } from '../src/chart/csv.mjs';
import { safeUrl } from '../src/chart/safe.mjs';

const load = () => JSON.parse(readFileSync(new URL('../fixtures/northwind.account.json', import.meta.url)));
const after = (fn) => { const a = load(); a.edits = fn(a.edits, a); return view(a); };

test('setting a manager makes a rep line and changes nothing it was given', () => {
  const a = load(); const before = JSON.stringify(a.edits); const e = ed.setManager(a.edits, 'elena-voss', 'marcus-oyelaran');
  assert.equal(JSON.stringify(a.edits), before); const v = view({ ...a, edits: e });
  assert.equal(v.managers['elena-voss'], 'marcus-oyelaran'); assert.equal(v.lines['elena-voss'], 'rep');
});
test('a circle is refused and the reason names the people', () => {
  const v = view(load()); const why = ed.moveProblem(v, 'dana-whitfield', 'priya-raman');
  assert.match(why, /Priya Raman/); assert.match(why, /Marcus Oyelaran/); assert.match(why, /Dana Whitfield/);
  assert.equal(ed.moveProblem(v, 'elena-voss', 'marcus-oyelaran'), null);
  assert.match(ed.moveProblem(v, 'elena-voss', 'elena-voss'), /themselves/);
});
test('changing one part keeps the others and their reasons', () => {
  const v = after((e, a) => ed.setRole(e, view(a), 'marcus-oyelaran', 'signs', true));
  assert.deepEqual(v.roles['marcus-oyelaran'].map((r) => [r.role, r.label]), [['decides', 'likely'], ['signs', 'likely']]);
  assert.match(v.roles['marcus-oyelaran'][0].why, /budget/);
  assert.deepEqual(after((e, a) => ed.setRole(e, view(a), 'marcus-oyelaran', 'decides', false)).roles['marcus-oyelaran'], []);
});
test('confirming needs who said it and when, and can be taken back', () => {
  const a = load(); assert.throws(() => ed.confirmRole(a.edits, view(a), 'marcus-oyelaran', 'decides', ' ', '2026-12-01'), /who/i);
  assert.throws(() => ed.confirmRole(a.edits, view(a), 'marcus-oyelaran', 'decides', 'Dana', 'soon'), /date/i);
  a.edits = ed.confirmRole(a.edits, view(a), 'marcus-oyelaran', 'decides', 'Dana', '2026-12-01');
  const r = view(a).roles['marcus-oyelaran'][0]; assert.deepEqual([r.label, r.confirmedBy, r.confirmedOn], ['confirmed', 'Dana', '2026-12-01']);
  a.edits = ed.unconfirmRole(a.edits, view(a), 'marcus-oyelaran', 'decides'); assert.equal(view(a).roles['marcus-oyelaran'][0].label, 'likely');
});
test('champion on and off leaves the parts alone', () => {
  const a = load(); a.edits = ed.setChampion(a.edits, 'priya-raman', { by: 'you', on: '2026-12-01' });
  assert.ok(view(a).champions['priya-raman']); assert.equal(view(a).roles['priya-raman'][0].role, 'runs');
  a.edits = ed.setChampion(a.edits, 'priya-raman', null); assert.deepEqual(a.edits.roles, {});
});
test('adding someone with a name already there gives a new id', () => {
  const a = load(); const one = ed.addPerson(a.edits, a, { name: 'Dana Whitfield', title: 'Buyer', managerId: 'grace-lindqvist', role: 'signs' });
  assert.notEqual(one.id, 'dana-whitfield'); const v = view({ ...a, edits: one.edits });
  assert.equal(v.people.length, 7); assert.equal(v.managers[one.id], 'grace-lindqvist'); assert.deepEqual(v.gaps, []);
  const two = ed.addPerson(one.edits, a, { name: 'Dana Whitfield', title: 'Buyer' }); assert.notEqual(two.id, one.id);
  assert.throws(() => ed.addPerson(a.edits, a, { name: '  ', title: 'x' }), /name/); assert.throws(() => ed.addPerson(a.edits, a, { name: 'A B', title: '' }), /title/);
});
test('removing and putting back', () => {
  const a = load(); a.edits = ed.removePerson(a.edits, 'marcus-oyelaran'); assert.equal(view(a).people.length, 5);
  a.edits = ed.putBack(a.edits, 'marcus-oyelaran'); assert.equal(view(a).people.length, 6);
  const r = ed.addPerson(a.edits, a, { name: 'Sam Ortiz', title: 'Buyer', role: 'signs', managerId: 'dana-whitfield' });
  assert.deepEqual(ed.removePerson(r.edits, r.id), { ...emptyEdits(), removed: [] });
});
test('a note and an email go to the person; clearing them leaves nothing behind', () => {
  let e = ed.setField(emptyEdits(), 'a', 'note', 'hi'); assert.equal(e.people.a.note, 'hi');
  e = ed.setField(e, 'a', 'note', ''); assert.deepEqual(e.people, {});
});
test('the check on saved edits catches bad shapes and circles', () => {
  assert.deepEqual(ed.editProblems(emptyEdits()), []);
  assert.deepEqual(ed.editProblems({ ...emptyEdits(), people: { gone: { note: 'x', custom: 1 } } }), []);
  for (const bad of [null, [], { people: [] }, { ...emptyEdits(), added: [{ name: 'x' }] }, { ...emptyEdits(), people: { a: { email: { x: 1 } } } }, { ...emptyEdits(), people: { a: { sources: [] } } },
    { ...emptyEdits(), roles: { a: { set: [{ role: 'boss' }] } } }, { ...emptyEdits(), roles: { a: { champion: 'yes' } } }, { ...emptyEdits(), removed: [3] },
    { ...emptyEdits(), reports: { a: 'b', b: 'a' } }, { ...emptyEdits(), reports: { a: 5 } }]) assert.ok(ed.editProblems(bad).length, JSON.stringify(bad));
});

test('the CSV has a row per person and disarms spreadsheet formulas', () => {
  const a = load(); a.people[0].name = '=HYPERLINK("http://bad.example","x")'; a.people[1].title = '+1'; a.edits.people['elena-voss'] = { note: '\t@SUM(1)\nsecond "line"' };
  const csv = toCsv(view(a)); assert.ok(csv.startsWith('\uFEFFName,Title,'));
  assert.match(csv, /"'=HYPERLINK\(""http/); assert.match(csv, /,'\+1,/); assert.match(csv, /"'\t@SUM\(1\)\nsecond ""line"""/);
  assert.match(csv, /Priya Raman,Director of Revenue Operations,Revenue Operations,Runs it \(likely\),/); assert.ok(!/(^|,)"?[=+@]/m.test(csv.slice(1)));
});
test('only web links are links', () => {
  assert.equal(safeUrl('https://a.example/x'), 'https://a.example/x');
  for (const u of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//a.example', '', null, 7, 'http://']) assert.equal(safeUrl(u), null);
});
