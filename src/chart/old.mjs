// Which people the chart keeps out of sight until asked: those who left, and those only an old or doubtful page still names.
const OLD = /newest source is over 12 months old|might say they left/;

/**
 * Anyone with a part in the deal, or that the rep has touched, always shows. So does somebody's known manager. A guessed line is no reason to stay.
 * When pages disagree, someone is leaving but not gone, or a page has no date, the person shows with their mark: that is for the rep to settle.
 */
export function oldNames(v) {
  const old = new Set(v.people.filter((p) => (p.status === 'left' || (p.status === 'check' && OLD.test(p.statusReason ?? '')))
    && !v.roles[p.id].length && !v.champions[p.id] && !p.edited && p.origin !== 'rep' && v.lines[p.id] !== 'rep').map((p) => p.id));
  for (let again = true; again;) {
    again = false;
    for (const p of v.people) { const boss = v.managers[p.id]; if (!old.has(p.id) && old.has(boss) && v.lines[p.id] !== 'guess') { old.delete(boss); again = true; } }
  }
  return old;
}

/** The same view without those people, and without the lines to them. */
export function withoutOld(v) {
  const old = oldNames(v); if (!old.size) return v; const keep = ([id, boss]) => !old.has(id) && !old.has(boss);
  const managers = Object.fromEntries(Object.entries(v.managers).filter(keep));
  return { ...v, people: v.people.filter((p) => !old.has(p.id)), managers, lines: Object.fromEntries(Object.entries(v.lines).filter(([id]) => id in managers)) };
}
