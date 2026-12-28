// Who likely plays which part, and who likely reports to whom. Both come from titles, and both leave a blank when titles do not say.
import { ROLES, ROLE_IDS } from '../account-file.mjs';
import { fromWords } from './offer.mjs';
import { isRegional, readTitle, titleKey } from './titles.mjs';

const day = (s) => String(s.publishedAt ?? s.fetchedAt ?? '').slice(0, 10);
const newest = (p) => (p.sources ?? []).map(day).sort().at(-1) ?? '';
/** Known only from pages more than a year older than this run. */
function oldOnly(people) {
  const run = people.flatMap((p) => p.sources ?? []).map((s) => String(s.fetchedAt ?? '').slice(0, 10)).sort().at(-1); if (!run) return () => false;
  const line = `${Number(run.slice(0, 4)) - 1}${run.slice(4)}`; return (p) => p.status === 'check' && !!newest(p) && newest(p) < line;
}
/**
 * An old page's CFO comes off the list when a current page names today's CFO. Only for jobs one person holds: a chief of something. Presidents and managing directors can be many.
 * `keep` holds the ids a rep already has on the map; those stay, marked.
 */
export function replaced(people, rules, keep = new Set()) {
  const old = oldOnly(people); const refusals = [];
  const kept = people.filter((p) => {
    if (!old(p) || keep.has(p.id) || ![7, 9].includes(readTitle(p.title, rules).rank) || isRegional(p.title, rules)) return true;
    const now = people.find((q) => q !== p && q.status === 'current' && titleKey(q.title) === titleKey(p.title)); if (!now) return true;
    refusals.push({ text: `${p.name}, ${p.title}`, reason: `only an old page names them (${newest(p)}), and ${now.name} has that job now` }); return false;
  });
  return { people: kept, refusals };
}

/** @param offer a plan from offer.mjs, or the text of what is being sold, read with the words in the config */
export function assignRoles(people, offer, rules) {
  const plan = typeof offer === 'string' ? fromWords(offer, rules) : offer; const roles = [];
  const team = (id) => rules.departments.find((d) => d.id === id).name.replace(/^(?!IT)./, (c) => c.toLowerCase());
  const here = people.filter((p) => p.status !== 'left').map((p) => ({ p, ...readTitle(p.title, rules) })).filter((x) => x.rank > 0);
  // Someone marked check because of an old page, or because a page says they are going, gives way to someone current, as senior or more, in the same department.
  const old = oldOnly(people); const going = (p) => p.status === 'check' && /might say they left|says they are leaving/.test(p.statusReason ?? '');
  for (let i = here.length - 1; i >= 0; i--) { const x = here[i]; if (x.dept && (old(x.p) || going(x.p)) && here.some((y) => y.p.status === 'current' && y.dept === x.dept && y.rank >= x.rank)) here.splice(i, 1); }
  const because = plan.why ? `. Why that team: ${plan.why}` : '';
  const add = (x, role, why) => { if (!roles.some((r) => r.personId === x.p.id && r.role === role)) roles.push({ personId: x.p.id, role, why }); };
  const top = (list) => { const m = Math.max(...list.map((x) => x.rank)); return list.filter((x) => x.rank === m); };
  const inside = (depts, min, max = 9) => here.filter((x) => depts.includes(x.dept) && x.rank >= min && x.rank <= max);
  const oneRegion = (x) => x.rank === 2 && isRegional(x.p.title, rules); // a manager for one region uses it, and does not run it for everyone
  // The first department in the list that has a lead decides. With nobody at "Head of" or above there, its most senior person runs
  // it and nobody is put down as the one who decides: a later department is not pulled in to fill the seat.
  let deciders = []; let runner = [];
  for (const d of plan.decides) { const l = inside([d], 2).filter((x) => !oneRegion(x)); if (!l.length) continue; const t = top(l); if (t[0].rank >= 4) deciders = t; else runner = t; break; }
  // Revenue operations works for the sales chief. When both could buy it, the chief decides and the operations lead runs it.
  if (plan.decides[0] === 'revops' && plan.decides.includes('sales')) {
    const chiefs = inside(['sales'], 7); const lead = inside(['revops'], 2, 6).filter((x) => !oneRegion(x));
    if (chiefs.length && !deciders.some((x) => x.rank >= 7 && x.dept === 'revops')) { deciders = top(chiefs); if (lead.length) runner = top(lead); }
  }
  for (const x of deciders) add(x, 'decides', `leads ${team(x.dept)}, whose budget this would likely come from${because}`);
  if (!runner.length) for (const d of plan.runs) { const l = inside([d], 2, 5).filter((x) => !deciders.includes(x) && !oneRegion(x)); if (l.length) { runner = top(l); break; } }
  for (const x of runner) add(x, 'runs', `${x.rank >= 4 ? 'leads' : 'works as a lead in'} ${team(x.dept)}, the team that would likely own this${because}`);
  for (const x of inside(plan.uses, 1, 2)) if (!runner.includes(x)) add(x, 'uses', `works in ${team(x.dept)}, where this would be used${because}`);
  const money = inside([rules.signs.department], rules.signs.minRank ?? 7); let boss = here.filter((x) => x.rank === 9);
  if (!boss.length) { const p = here.filter((x) => x.rank === 8 && /\bpresident\b/i.test(x.p.title)); if (p.length === 1) boss = p; }
  const signers = money.length ? top(money) : boss;
  // A department that buys it, or could, does not also review it.
  const buys = new Set([...plan.decides, ...[...deciders, ...runner].map((x) => x.dept)]);
  for (const d of new Set([...rules.alwaysStops, ...plan.stops])) {
    if (buys.has(d)) continue;
    const l = inside([d], 3).filter((x) => !signers.includes(x));
    if (l.length) for (const x of top(l)) add(x, 'stops', `leads ${team(d)}, which often reviews a new vendor`);
  }
  for (const x of signers) add(x, 'signs', money.length ? `leads ${team(x.dept)}, which often signs new contracts` : 'runs the company, and no finance chief was found');
  const filled = new Set(roles.map((r) => r.role));
  return { roles, gaps: ROLE_IDS.filter((r) => !filled.has(r)).map((role) => ({ role, ask: ROLES[role].ask })) };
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
