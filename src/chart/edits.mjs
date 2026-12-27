// Every change a rep can make, as a function from old edits to new edits. The page applies them and
// the server checks the result. What the edits mean is decided only by view() in the account file.
import { ROLES, ROLE_IDS, STATUSES, emptyEdits, personId, wouldCircle } from '../account-file.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const copy = (e) => structuredClone({ ...emptyEdits(), ...e });
const need = (v, what) => { const s = String(v ?? '').trim(); if (!s) throw new Error(what); return s; };
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v));

/** Why this person can't report to that one, or null when they can. */
export function moveProblem(v, id, managerId) {
  const name = (x) => v.people.find((p) => p.id === x)?.name ?? 'This person';
  if (id === managerId) return `${name(id)} can't report to themselves.`;
  if (!wouldCircle(v.managers, id, managerId)) return null;
  const chain = [managerId]; while (chain.at(-1) !== id) chain.push(v.managers[chain.at(-1)]);
  const between = chain.slice(1, -1).map(name);
  return `${name(id)} can't report to ${name(managerId)}, because ${name(managerId)} already reports up to ${name(id)}${between.length ? ` through ${between.join(', then ')}` : ''}. Move ${name(managerId)} first.`;
}

export function setManager(e, id, managerId) { const n = copy(e); n.reports[id] = managerId || null; return n; }

export function setField(e, id, key, value) {
  const n = copy(e); const p = { ...n.people[id] };
  if (value === '' || value == null) delete p[key]; else p[key] = value;
  if (Object.keys(p).length) n.people[id] = p; else delete n.people[id];
  return n;
}

const asSet = (v, id) => (v.roles[id] ?? []).map((r) => ({ role: r.role, ...(r.why && { why: r.why }), ...(r.confirmedBy && { saidBy: r.confirmedBy, on: r.confirmedOn }) }));
function putSet(e, id, set) { const n = copy(e); n.roles[id] = { ...n.roles[id], set }; return n; }

export function setRole(e, v, id, role, on) {
  const set = asSet(v, id).filter((r) => r.role !== role);
  return putSet(e, id, on ? [...set, { role, why: 'set by you' }].sort((a, b) => ROLE_IDS.indexOf(a.role) - ROLE_IDS.indexOf(b.role)) : set);
}
export function confirmRole(e, v, id, role, saidBy, on) {
  const by = need(saidBy, 'Say who told you.'); if (!isDate(on)) throw new Error('Pick the date they told you.');
  return putSet(e, id, asSet(v, id).map((r) => (r.role === role ? { ...r, saidBy: by, on } : r)));
}
export function unconfirmRole(e, v, id, role) {
  return putSet(e, id, asSet(v, id).map(({ saidBy, on, ...r }) => (r.role === role || !saidBy ? r : { ...r, saidBy, on })));
}
export function setChampion(e, id, champion) {
  const n = copy(e); const r = { ...n.roles[id] };
  if (champion) r.champion = champion; else delete r.champion;
  if (Object.keys(r).length) n.roles[id] = r; else delete n.roles[id];
  return n;
}

export function addPerson(e, account, { name, title, managerId, role }) {
  const n = copy(e); const who = need(name, 'Type a name.'); const what = need(title, 'Type a job title.');
  const taken = new Set([...account.people, ...n.added].map((p) => p.id).concat(n.removed));
  let id = personId(who); if (taken.has(id)) id = personId(who, `${what} added`);
  for (let i = 2, base = id; taken.has(id); i++) id = `${base}-${i}`;
  n.added.push({ id, name: who, title: what });
  if (managerId) n.reports[id] = managerId;
  if (role) n.roles[id] = { set: [{ role, why: 'set by you' }] };
  return { edits: n, id };
}
export function removePerson(e, id) {
  const n = copy(e);
  if (!n.added.some((p) => p.id === id)) { if (!n.removed.includes(id)) n.removed.push(id); return n; }
  n.added = n.added.filter((p) => p.id !== id);
  for (const k of ['people', 'roles', 'reports']) delete n[k][id];
  for (const [who, boss] of Object.entries(n.reports)) if (boss === id) delete n.reports[who];
  return n;
}
export function putBack(e, id) { const n = copy(e); n.removed = n.removed.filter((x) => x !== id); return n; }

/**
 * Problems in edits about to be saved. problems() in the account file does not look inside edits, so
 * this does. Ids that match nobody are fine: a rerun may have dropped the person, and the rep's work stays.
 */
export function editProblems(e) {
  if (!isObj(e)) return ['edits is not an object'];
  const out = []; const bad = (m) => out.push(m); const str = (v) => typeof v === 'string' && v.length <= 20000;
  for (const k of ['people', 'roles', 'reports']) if (!isObj(e[k])) bad(`edits.${k} is not an object`);
  for (const k of ['added', 'removed']) if (!Array.isArray(e[k])) bad(`edits.${k} is not a list`);
  if (out.length) return out;
  for (const [id, p] of Object.entries(e.people)) {
    if (!isObj(p)) { bad(`${id}: the change is not an object`); continue; }
    for (const k of ['id', 'sources', 'origin', 'edited']) if (k in p) bad(`${id}: ${k} can't be edited`);
    for (const k of ['name', 'title', 'team', 'note', 'email', 'statusReason']) if (k in p && p[k] !== null && !str(p[k])) bad(`${id}: ${k} is not text`);
    for (const k of ['name', 'title']) if (k in p && !p[k]?.trim?.()) bad(`${id}: ${k} is empty`);
    if ('status' in p && !STATUSES.includes(p.status)) bad(`${id}: status is ${p.status}`);
  }
  for (const p of e.added) if (!isObj(p) || !['id', 'name', 'title'].every((k) => str(p[k]) && p[k].trim())) bad('an added person needs an id, a name and a title');
  if (!e.removed.every(str)) bad('edits.removed must hold ids');
  for (const [id, r] of Object.entries(e.roles)) {
    if (!isObj(r)) { bad(`${id}: parts is not an object`); continue; }
    if (r.set !== undefined && !(Array.isArray(r.set) && r.set.every((x) => isObj(x) && Object.hasOwn(ROLES, x.role) && (x.saidBy === undefined || str(x.saidBy))))) bad(`${id}: a part is not one of ${ROLE_IDS.join(', ')}`);
    if (r.champion !== undefined && !(isObj(r.champion) && str(r.champion.by))) bad(`${id}: champion needs who said so`);
  }
  for (const [id, boss] of Object.entries(e.reports)) {
    if (boss !== null && !str(boss)) bad(`${id}: the manager is not an id`);
    else if (boss && wouldCircle(e.reports, id, boss)) bad(`${id}: that reporting line makes a circle`);
  }
  return out;
}
