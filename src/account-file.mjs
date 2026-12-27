// The account file: the one contract every part of this tool reads or writes.
//
// Research writes `people`, `roles`, `reports`, `gaps`, `changes`, `refusals`.
// The rep writes `edits`, and nothing else does. A new research run replaces the first group and
// never touches `edits`, so a rerun cannot lose the rep's work. `view()` puts the two together,
// and the rep always wins.

export const VERSION = 1;
export const ROLES = Object.freeze({
  runs: { name: 'Runs it', ask: 'Who would own this project day to day?' },
  decides: { name: 'Decides', ask: 'Who can say yes to the money?' },
  uses: { name: 'Uses it', ask: 'Whose day changes when this goes live?' },
  stops: { name: 'Can stop it', ask: 'Who in security, legal, finance or IT has to sign off?' },
  signs: { name: 'Signs', ask: 'Who signs the contract, and what do they need first?' },
});
export const ROLE_IDS = Object.freeze(Object.keys(ROLES));
export const STATUSES = Object.freeze(['current', 'check', 'left']);
export const SOURCE_KINDS = Object.freeze(['page', 'provider']);
export const REPORT_BASES = Object.freeze(['source', 'guess']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim() !== '';
const date = (v) => text(v) && !Number.isNaN(Date.parse(v));

/** Stable across runs for the same person at the same company, so edits stay attached. */
export function personId(name, qualifier = '') {
  const slug = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const id = slug(name);
  if (!id) throw new TypeError('a person needs a name');
  return qualifier ? `${id}--${slug(qualifier)}` : id;
}

export const emptyEdits = () => ({ people: {}, added: [], removed: [], roles: {}, reports: {} });

/** Every problem in the file, as plain sentences. An empty list means it is valid. */
export function problems(a) {
  const out = [];
  const bad = (m) => out.push(m);
  if (!isObj(a)) return ['the account file is not an object'];
  if (a.version !== VERSION) bad(`version is ${a.version}, expected ${VERSION}`);
  if (!text(a.company?.name)) bad('company.name is missing');
  if (!text(a.selling)) bad('selling is missing: say what is being sold');
  if (!date(a.generatedAt)) bad('generatedAt is not a date');
  if (!['live', 'recorded'].includes(a.mode)) bad(`mode is ${a.mode}`);
  for (const k of ['people', 'roles', 'reports', 'gaps', 'changes', 'refusals']) if (!Array.isArray(a[k])) bad(`${k} is not a list`);
  if (!isObj(a.edits)) bad('edits is missing');
  if (out.length) return out;

  const ids = new Set();
  for (const p of a.people) {
    if (!text(p.id) || !text(p.name) || !text(p.title)) { bad(`a person is missing an id, name or title: ${p.name ?? p.id ?? '?'}`); continue; }
    if (ids.has(p.id)) bad(`two people share the id ${p.id}`);
    ids.add(p.id);
    if (!STATUSES.includes(p.status)) bad(`${p.name}: status is ${p.status}`);
    if (p.status !== 'current' && !text(p.statusReason)) bad(`${p.name}: status ${p.status} needs a reason`);
    if (!Array.isArray(p.sources) || p.sources.length === 0) bad(`${p.name}: no source`);
    for (const s of p.sources ?? []) {
      if (!SOURCE_KINDS.includes(s.kind)) bad(`${p.name}: source kind is ${s.kind}`);
      if (s.kind === 'page' && !/^https?:\/\//.test(s.url ?? '')) bad(`${p.name}: a page source needs a link`);
      if (s.kind === 'page' && !text(s.quote)) bad(`${p.name}: a page source needs the words that prove it`);
      if (s.kind === 'provider' && !text(s.provider)) bad(`${p.name}: a provider source needs the provider's name`);
      if (!date(s.fetchedAt)) bad(`${p.name}: a source has no fetch date`);
    }
  }
  const knows = (id) => ids.has(id);
  for (const r of a.roles) {
    if (!knows(r.personId)) bad(`a role points at ${r.personId}, who is not in the file`);
    if (!ROLE_IDS.includes(r.role)) bad(`${r.personId}: role is ${r.role}`);
    if (!text(r.why)) bad(`${r.personId}: role ${r.role} needs a reason`);
  }
  for (const r of a.reports) {
    if (!knows(r.personId) || !knows(r.managerId)) bad(`a reporting line points at someone who is not in the file`);
    if (!REPORT_BASES.includes(r.basis)) bad(`${r.personId}: reporting line basis is ${r.basis}`);
    if (r.basis === 'source' && !text(r.quote)) bad(`${r.personId}: a sourced reporting line needs its quote`);
  }
  for (const g of a.gaps) if (!ROLE_IDS.includes(g.role) || !text(g.ask)) bad('an empty role needs its role and a question');
  return out;
}

/** Follows managers upward. True when making `managerId` the boss of `personId` would make a circle. */
export function wouldCircle(managers, personId, managerId) {
  for (let at = managerId, n = 0; at && n < 1000; at = managers[at], n++) if (at === personId) return true;
  return false;
}

/**
 * What the page shows: research with the rep's edits on top.
 * People: { ...person, origin: 'research'|'rep', edited }
 * roles[personId]: [{ role, label: 'likely'|'confirmed', why, confirmedBy?, confirmedOn? }]
 * champions: { [personId]: { by, on } }, only ever from the rep
 * managers[personId]: managerId; lines[personId]: 'source'|'rep'|'guess'
 */
export function view(a) {
  const e = { ...emptyEdits(), ...a.edits };
  const removed = new Set(e.removed);
  const people = [
    ...a.people.map((p) => ({ ...p, ...e.people[p.id], id: p.id, origin: 'research', edited: Boolean(e.people[p.id]) })),
    ...e.added.map((p) => ({ status: 'current', sources: [], ...p, ...e.people[p.id], id: p.id, origin: 'rep', edited: true })),
  ].filter((p) => !removed.has(p.id));
  const here = new Set(people.map((p) => p.id));

  const roles = {}; const champions = {};
  for (const p of people) {
    const own = e.roles[p.id];
    roles[p.id] = own?.set
      ? own.set.filter((r) => ROLE_IDS.includes(r.role)).map((r) => (r.saidBy
        ? { role: r.role, label: 'confirmed', why: r.why ?? '', confirmedBy: r.saidBy, confirmedOn: r.on }
        : { role: r.role, label: 'likely', why: r.why ?? 'set by you' }))
      : p.status === 'left' ? [] : a.roles.filter((r) => r.personId === p.id).map((r) => ({ role: r.role, label: 'likely', why: r.why }));
    if (own?.champion) champions[p.id] = own.champion;
  }

  const managers = {}; const lines = {};
  const put = (id, boss, basis) => {
    if (here.has(id) && here.has(boss) && id !== boss && !wouldCircle(managers, id, boss)) { managers[id] = boss; lines[id] = basis; }
  };
  // The rep first, so a guess can never close a circle that blocks a line the rep drew.
  for (const [id, boss] of Object.entries(e.reports)) if (boss) put(id, boss, 'rep');
  for (const basis of REPORT_BASES) {
    for (const r of a.reports) if (r.basis === basis && !(r.personId in e.reports) && !managers[r.personId]) put(r.personId, r.managerId, basis);
  }

  const filled = new Set(people.filter((p) => p.status !== 'left').flatMap((p) => roles[p.id].map((r) => r.role)));
  const gaps = ROLE_IDS.filter((r) => !filled.has(r)).map((role) => ({ role, ask: a.gaps.find((g) => g.role === role)?.ask ?? ROLES[role].ask }));
  return { company: a.company, selling: a.selling, generatedAt: a.generatedAt, mode: a.mode, people, roles, champions, managers, lines, gaps, changes: a.changes, refusals: a.refusals };
}

/** A new run on an old file: fresh research, the rep's edits kept, and a list of what changed. */
export function mergeRun(previous, fresh) {
  if (!previous) return fresh;
  const before = new Map(previous.people.map((p) => [p.id, p]));
  const after = new Map(fresh.people.map((p) => [p.id, p]));
  const at = fresh.generatedAt; const changes = []; const kept = [];
  for (const [id, p] of after) {
    const old = before.get(id);
    if (!old) { if (p.status !== 'left') changes.push({ at, kind: 'new', personId: id, to: p.title }); }
    else if (p.status === 'left' && old.status !== 'left') changes.push({ at, kind: 'left', personId: id, from: old.title });
    else if (old.title !== p.title) changes.push({ at, kind: 'title', personId: id, from: old.title, to: p.title });
  }
  // Not found this time is not proof they left. Keep them and ask for a check.
  for (const [id, p] of before) {
    if (after.has(id)) continue;
    kept.push(p.status === 'left' ? p : { ...p, status: 'check', statusReason: 'not found in the latest run' });
    if (p.status === 'current') changes.push({ at, kind: 'missing', personId: id, from: p.title });
  }
  const keptIds = new Set(kept.map((p) => p.id));
  // The rep added someone by hand and research has now found them: keep one card, theirs.
  const found = new Set(after.keys());
  const edits = { ...emptyEdits(), ...previous.edits };
  // What the rep typed about someone they added stays on top of what research found.
  const typed = {};
  for (const { id, sources, status, statusReason, ...own } of edits.added) {
    if (found.has(id)) typed[id] = { ...Object.fromEntries(Object.entries(own).filter(([, v]) => v !== '' && v != null)), ...edits.people[id] };
  }
  // A part in the deal depends on what is being sold, so an old part is not carried to a new offer.
  const sameOffer = previous.selling.trim().toLowerCase() === fresh.selling.trim().toLowerCase();
  return {
    ...fresh,
    people: [...fresh.people, ...kept],
    roles: [...fresh.roles, ...(sameOffer ? previous.roles.filter((r) => keptIds.has(r.personId)) : [])],
    reports: [...fresh.reports, ...previous.reports.filter((r) => keptIds.has(r.personId) && (keptIds.has(r.managerId) || found.has(r.managerId)))],
    changes: [...changes, ...previous.changes].slice(0, 200),
    edits: { ...edits, people: { ...edits.people, ...typed }, added: edits.added.filter((p) => !found.has(p.id)) },
  };
}
