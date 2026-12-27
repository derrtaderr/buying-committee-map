import { ROLES } from '../account-file.mjs';

const LINE = { source: 'from a source', rep: 'set by you', guess: 'a guess' };
const STATUS = { current: 'Current', check: 'Needs a check', left: 'Left' };

/** One CSV cell. A leading quote mark stops a spreadsheet from running text as a formula. */
export function cell(v) {
  let s = v == null ? '' : String(v);
  if (/^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(v) {
  const name = new Map(v.people.map((p) => [p.id, p.name]));
  const head = ['Name', 'Title', 'Team', 'Part in the deal', 'Confirmed by', 'Confirmed on', 'Champion', 'Reports to', 'How we know', 'Status', 'Status reason', 'Email', 'Note', 'Source'];
  const rows = v.people.map((p) => {
    const parts = v.roles[p.id]; const sure = parts.filter((r) => r.label === 'confirmed');
    const src = p.sources?.[0];
    return [p.name, p.title, p.team, parts.map((r) => `${ROLES[r.role].name} (${r.label})`).join('; '), sure.map((r) => r.confirmedBy).join('; '), sure.map((r) => r.confirmedOn).join('; '),
      v.champions[p.id] ? 'Yes' : '', name.get(v.managers[p.id]), LINE[v.lines[p.id]], STATUS[p.status], p.statusReason, p.email, p.note, src ? src.url ?? src.provider : 'Added by you'];
  });
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
