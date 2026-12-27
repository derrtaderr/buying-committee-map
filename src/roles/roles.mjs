// Who likely plays which part, and who likely reports to whom. Both come from titles, and both leave a blank when titles do not say.
import { ROLES, ROLE_IDS } from '../account-file.mjs';
import { findAll, tidy } from '../research/text.mjs';
import { readTitle } from './titles.mjs';

/** Which kind of thing is being sold. Null when the words match nothing, and then nobody is guessed as its owner. */
export function readOffer(selling, rules) {
  const t = tidy(selling); let best = null;
  for (const o of rules.offers) {
    const hits = o.words.filter((w) => findAll(t, w).length).length;
    if (hits && (!best || hits > best.hits)) best = { o, hits };
  }
  return best?.o ?? null;
}

export function assignRoles(people, selling, rules) {
  const offer = readOffer(selling, rules); const roles = [];
  const team = (id) => rules.departments.find((d) => d.id === id).name.replace(/^(?!IT)./, (c) => c.toLowerCase());
  const here = people.filter((p) => p.status !== 'left').map((p) => ({ p, ...readTitle(p.title, rules) })).filter((x) => x.rank > 0);
  const add = (x, role, why) => { if (!roles.some((r) => r.personId === x.p.id && r.role === role)) roles.push({ personId: x.p.id, role, why }); };
  const top = (list) => { const m = Math.max(...list.map((x) => x.rank)); return list.filter((x) => x.rank === m); };
  const inside = (depts, min, max = 9) => here.filter((x) => depts.includes(x.dept) && x.rank >= min && x.rank <= max);
  let deciders = [];
  if (offer) {
    // The departments are in order: a later one is used only when the first has nobody.
    for (const d of offer.decides) { const l = inside([d], 4); if (l.length) { deciders = top(l); break; } }
    for (const x of deciders) add(x, 'decides', `leads ${team(x.dept)}, whose budget this would likely come from`);
    let runner = [];
    for (const d of offer.runs) { const l = inside([d], 2, 5).filter((x) => !deciders.includes(x)); if (l.length) { runner = top(l); break; } }
    for (const x of runner) add(x, 'runs', `${x.rank >= 4 ? 'leads' : 'works as a lead in'} ${team(x.dept)}, the team that would likely own this`);
    for (const x of inside(offer.uses, 1, 2)) if (!runner.includes(x)) add(x, 'uses', `works in ${team(x.dept)}, where this would be used`);
  }
  const money = inside([rules.signs.department], rules.signs.minRank ?? 7); const signers = money.length ? top(money) : here.filter((x) => x.rank === 9);
  for (const d of new Set([...rules.alwaysStops, ...(offer?.stops ?? [])])) {
    const l = inside([d], 3).filter((x) => !deciders.includes(x) && !signers.includes(x) && !roles.some((r) => r.personId === x.p.id && r.role === 'runs'));
    if (l.length) for (const x of top(l)) add(x, 'stops', `leads ${team(d)}, which often reviews a new vendor`);
  }
  for (const x of signers) add(x, 'signs', money.length ? `leads ${team(x.dept)}, which often signs new contracts` : 'runs the company, and no finance chief was found');
  const filled = new Set(roles.map((r) => r.role));
  return { roles, offer: offer?.id ?? null, gaps: ROLE_IDS.filter((r) => !filled.has(r)).map((role) => ({ role, ask: ROLES[role].ask })) };
}

/** Dotted lines. One clear boss or no line at all. `taken` holds people whose line a source already gave. */
export function guessReports(people, rules, taken = new Set()) {
  const here = people.filter((p) => p.status !== 'left').map((p) => ({ p, ...readTitle(p.title, rules) })).filter((x) => x.rank > 0);
  const tops = here.filter((x) => x.rank === 9); const boss = tops.length === 1 ? tops[0] : null; const out = [];
  for (const x of here) {
    if (taken.has(x.p.id) || !x.dept || x === boss) continue;
    let above = null;
    if (x.dept !== 'executive') {
      const higher = here.filter((y) => y !== x && y.dept === x.dept && y.rank > x.rank);
      if (higher.length) {
        const next = Math.min(...higher.map((y) => y.rank)); const near = higher.filter((y) => y.rank === next);
        if (near.length !== 1) continue; // two possible bosses: not clear
        above = near[0];
      }
    }
    // Only chiefs and VPs who lead their team are guessed to report to the chief executive.
    if (!above && boss && x.rank >= 5) above = here.some((y) => y !== x && y.dept === x.dept && y.rank === x.rank && x.dept !== 'executive') ? null : boss;
    if (above) out.push({ personId: x.p.id, managerId: above.p.id, basis: 'guess' });
  }
  return out;
}
