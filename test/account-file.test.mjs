import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { problems, view, mergeRun, personId, emptyEdits } from '../src/account-file.mjs';

const load = () => JSON.parse(readFileSync(new URL('../fixtures/northwind.account.json', import.meta.url)));

test('the sample file is valid', () => assert.deepEqual(problems(load()), []));
test('a person with no source is a problem', () => { const a = load(); a.people[0].sources = []; assert.match(problems(a).join(), /no source/); });
test('a page source needs the words that prove it', () => { const a = load(); a.people[0].sources[0].quote = ' '; assert.match(problems(a).join(), /words that prove it/); });
test('the same name gives the same id, accents or not', () => { assert.equal(personId('José Pérez'), personId('Jose  Perez')); assert.notEqual(personId('A B', 'legal'), personId('A B')); });
test('an empty role shows with its question', () => assert.deepEqual(view(load()).gaps.map((g) => g.role), ['signs']));
test('someone who left holds no role and fills no seat', () => {
  const a = load(); const id = a.roles.find((r) => r.role === 'decides').personId;
  Object.assign(a.people.find((p) => p.id === id), { status: 'left', statusReason: 'newer job elsewhere' });
  assert.deepEqual(view(a).roles[id], []); assert.ok(view(a).gaps.some((g) => g.role === 'decides'));
});
test('research never makes a champion; only the rep does', () => {
  const a = load(); assert.deepEqual(view(a).champions, {});
  a.edits.roles[a.people[0].id] = { champion: { by: 'you', on: '2026-12-01' } };
  assert.ok(view(a).champions[a.people[0].id]);
});
test('a role is confirmed only with who said it', () => {
  const a = load(); const id = a.people[0].id;
  a.edits.roles[id] = { set: [{ role: 'signs' }, { role: 'decides', saidBy: 'Dana Whitfield', on: '2026-12-01' }] };
  assert.deepEqual(view(a).roles[id].map((r) => r.label), ['likely', 'confirmed']);
});
test('the rep\'s line beats the research line, and clearing it leaves none', () => {
  const a = load(); const { personId: id } = a.reports[0]; const other = a.people.find((p) => p.id !== id && p.id !== a.reports[0].managerId).id;
  a.edits.reports[id] = other; assert.equal(view(a).managers[id], other); assert.equal(view(a).lines[id], 'rep');
  a.edits.reports[id] = null; assert.equal(view(a).managers[id], undefined);
});
test('lines never make a circle', () => {
  const a = load(); const [x, y] = a.people; a.reports = []; a.edits.reports = { [x.id]: y.id, [y.id]: x.id };
  assert.equal(Object.keys(view(a).managers).length, 1);
});
test('a rerun keeps the rep\'s edits and lists what changed', () => {
  const old = load(); const [a0, a1, a2] = old.people.map((p) => p.id);
  old.edits = { ...emptyEdits(), people: { [a0]: { note: 'met in May' } }, added: [{ id: 'sam-ortiz', name: 'Sam Ortiz', title: 'Buyer' }] };
  const fresh = load(); fresh.generatedAt = '2027-01-10T00:00:00Z';
  fresh.people = fresh.people.filter((p) => p.id !== a2); fresh.roles = fresh.roles.filter((r) => r.personId !== a2);
  fresh.reports = fresh.reports.filter((r) => r.personId !== a2 && r.managerId !== a2);
  fresh.people.find((p) => p.id === a1).title = 'Chief Revenue Officer';
  const m = mergeRun(old, fresh);
  assert.deepEqual(problems(m), []);
  assert.equal(view(m).people.find((p) => p.id === a0).note, 'met in May');
  assert.ok(view(m).people.some((p) => p.id === 'sam-ortiz'));
  assert.equal(m.people.find((p) => p.id === a2).status, 'check');
  assert.deepEqual(m.changes.map((c) => c.kind).sort(), ['missing', 'title']);
});
test('the first run has nothing to merge with', () => { const a = load(); assert.equal(mergeRun(null, a), a); });
test('what the rep typed about someone they added survives research finding them', () => {
  const old = load(); const fresh = load(); const found = fresh.people[1]; old.people = old.people.filter((p) => p.id !== found.id);
  old.roles = old.roles.filter((r) => r.personId !== found.id); old.reports = old.reports.filter((r) => r.personId !== found.id && r.managerId !== found.id);
  old.edits = { ...emptyEdits(), added: [{ id: found.id, name: found.name, title: 'Head of Sales, West' }], people: { [found.id]: { note: 'met in May' } } };
  const p = view(mergeRun(old, fresh)).people.filter((x) => x.id === found.id);
  assert.equal(p.length, 1); assert.equal(p[0].title, 'Head of Sales, West'); assert.equal(p[0].note, 'met in May'); assert.ok(p[0].sources.length);
});
test('selling something else drops the old part of someone not found again', () => {
  const old = load(); const id = old.roles[0].personId; const fresh = load(); fresh.selling = 'payroll software';
  fresh.people = fresh.people.filter((p) => p.id !== id); fresh.roles = fresh.roles.filter((r) => r.personId !== id); fresh.reports = [];
  assert.deepEqual(view(mergeRun(old, fresh)).roles[id], []);
  fresh.selling = old.selling; assert.equal(view(mergeRun(old, fresh)).roles[id].length, 1);
});
test('someone first found as already gone is not listed as new', () => {
  const old = load(); const fresh = load(); fresh.people.push({ ...fresh.people[0], id: 'x-y', name: 'X Y', status: 'left', statusReason: 'has left' });
  assert.deepEqual(mergeRun(old, fresh).changes, []);
});
