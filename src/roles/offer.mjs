// Which departments an offer belongs to. The user's own word comes first, then one small model call that sees only the
// offer and the department list, then the words in config/title-rules.json. Every plan says which of these it came from.
import { LimitReached } from '../research/budget.mjs';
import { PlainError } from '../research/secrets.mjs';
import { findAll, tidy } from '../research/text.mjs';

export const PARTS = ['decides', 'runs', 'uses', 'stops'];
const nameOf = (id, rules) => rules.departments.find((d) => d.id === id)?.name ?? id;

/** The words in the config. Says 'none' when they match nothing, and then nobody is guessed as the owner. */
export function fromWords(selling, rules) {
  const t = tidy(selling); let best = null;
  for (const o of rules.offers) { const hits = o.words.filter((w) => findAll(t, w).length).length; if (hits && (!best || hits > best.hits)) best = { o, hits }; }
  if (!best) return { source: 'none', decides: [], runs: [], uses: [], stops: [], why: '' };
  return { source: 'words', ...Object.fromEntries(PARTS.map((k) => [k, best.o[k]])), why: `the words in the offer match "${best.o.id}" in config/title-rules.json` };
}
/** --teams "Operations, IT". Takes the names or ids in the config. */
export function fromTeams(text, rules) {
  const ids = []; for (const said of String(text).split(',').map((s) => s.trim()).filter(Boolean)) {
    const d = rules.departments.find((x) => [x.id, x.name].some((n) => n.toLowerCase() === said.toLowerCase())); if (!d) throw new PlainError(`--teams does not know "${said}". Use: ${rules.departments.map((x) => x.name).join(', ')}`);
    if (!ids.includes(d.id)) ids.push(d.id);
  }
  if (!ids.length) throw new PlainError('--teams needs at least one department, like --teams "Operations, IT"');
  return { source: 'you', decides: ids, runs: ids, uses: ids, stops: [], why: `you said ${ids.map((i) => nameOf(i, rules)).join(' and ')} would buy this` };
}
/** A model's answer, held to the departments in the config. Null when nothing usable is left of it. */
export function checkTeams(answer, rules) {
  if (!answer || typeof answer !== 'object' || !PARTS.some((k) => Array.isArray(answer[k]))) return null;
  const known = new Set(rules.departments.map((d) => d.id)); const plan = { source: 'model' };
  for (const k of PARTS) plan[k] = [...new Set((Array.isArray(answer[k]) ? answer[k] : []).filter((x) => known.has(x)))];
  if (!PARTS.some((k) => plan[k].length) && PARTS.some((k) => answer[k]?.length)) return null;
  plan.why = tidy(typeof answer.why === 'string' ? answer.why : '').slice(0, 240); return plan;
}
/** The offer's plan for this run. A limit is passed on; any other failure falls back to the words and is noted in `failed`. */
export async function askTeams({ selling, teams, provider, rules }) {
  if (teams) return teams; const words = fromWords(selling, rules); if (!provider.teams) return words;
  try {
    const answer = await provider.teams({ selling, departments: rules.departments }); if (answer === undefined) return words; // a recording without one
    return checkTeams(answer, rules) ?? { ...words, failed: 'its answer named no department we know' };
  } catch (e) { if (e instanceof LimitReached) throw e; return { ...words, failed: e.message }; }
}
export function sayTeams(plan, rules) {
  const names = plan.decides.map((d) => nameOf(d, rules)).join(', then '); const how = { you: 'from --teams', model: `chosen by a model from what you sell${plan.why ? `: ${plan.why}` : ''}`, words: 'from the words in config/title-rules.json', none: '' }[plan.source];
  return `Who buys it: ${names ? `${names} (${how})` : `not known${plan.source === 'model' ? ` (${how})` : ', because the words in config/title-rules.json do not cover this offer'}. Say it yourself with --teams "Operations, IT"`}${plan.failed ? `. The model's answer could not be used: ${plan.failed}` : ''}`;
}
