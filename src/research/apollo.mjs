// Apollo, asked two questions: who is at this website, and what jobs are on each one's record.
// Search is free and hides last names. A match costs a credit and gives the full record.
import { APOLLO_USD } from './budget.mjs';
import { PlainError, scrubber } from './secrets.mjs';
import { cleanDomain } from '../checks/company.mjs';
import { cleanName, looksLikeName } from '../checks/names.mjs';
import { isRegional, readTitle } from '../roles/titles.mjs';
import { tidy } from './text.mjs';

const API = 'https://api.apollo.io/api/v1/';
const LEADS = 8; const USERS = 3; // records paid for in one company: the team that would run it, and managers of the team that would use it
const SENIOR = ['owner', 'founder', 'c_suite', 'partner', 'vp', 'head', 'director', 'manager'];
export function makeApollo({ key, budget, fetchImpl = fetch, timeoutMs = 20_000 }) {
  if (!key?.trim()) throw new PlainError('--apollo needs APOLLO_API_KEY in your environment');
  const clean = scrubber([key]);
  async function post(path, params) {
    let res; const q = new URLSearchParams(); for (const [k, v] of Object.entries(params)) for (const x of [v].flat()) q.append(Array.isArray(v) ? `${k}[]` : k, String(x));
    try { res = await fetchImpl(`${API}${path}?${q}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json', 'content-type': 'application/json', 'x-api-key': key.trim() } }); } catch (e) { throw new PlainError(`Apollo did not answer (${clean(e.cause?.code ?? e.name)})`); }
    if (!res.ok) { let d = ''; try { const b = JSON.parse(await res.text()); d = b.error ?? b.message ?? ''; } catch { /* the status is enough */ } throw new PlainError(`Apollo answered ${res.status}. ${clean(typeof d === 'string' ? d : '').slice(0, 200)}`.trim(), { unbilled: true, fatal: true }); }
    try { return await res.json(); } catch { throw new PlainError('Apollo sent an answer that is not JSON'); }
  }
  return {
    /**
     * Whose records are worth paying for. The search is free and shows titles, so it is asked for the jobs a company's own
     * site rarely lists: whoever leads the team that would run this, and a few managers where it would be used.
     */
    async list(domain, max, { plan = null, rules = null } = {}) {
      const search = async (more) => {
        const b = await post('mixed_people/api_search', { q_organization_domains_list: [domain], person_seniorities: SENIOR, page: 1, per_page: 100, ...more });
        if (!Array.isArray(b.people)) throw new PlainError('Apollo sent an answer this tool does not know; its API may have changed');
        return b.people.filter((p) => p.id && p.title).map((p) => ({ id: p.id, refreshed: p.last_refreshed_at ?? null, title: p.title }));
      };
      const out = (l) => l.map(({ id, refreshed }) => ({ id, refreshed })); const runs = plan?.runs[0]; const uses = plan?.uses.find((d) => d !== runs);
      if (!runs && !uses) return out(await search({ per_page: Math.min(max, 100) }));
      const words = (d) => rules.departments.find((x) => x.id === d).words; const picked = new Map();
      const take = (found, dept, fits, n) => {
        const l = found.map((p) => ({ ...p, ...readTitle(p.title, rules), region: isRegional(p.title, rules) })).filter((p) => p.dept === dept && fits(p.rank) && !picked.has(p.id));
        for (const p of l.sort((a, b) => b.rank - a.rank || Number(a.region) - Number(b.region)).slice(0, n)) picked.set(p.id, p);
      };
      if (runs) take(await search({ person_titles: words(runs) }), runs, (r) => r >= 2, LEADS);
      if (uses) take(await search({ person_titles: words(uses).map((w) => `${w} manager`), person_seniorities: ['manager'] }), uses, (r) => r === 2, USERS);
      return out([...picked.values()].slice(0, max));
    },
    async record({ id, refreshed }) {
      const b = await budget.pay(APOLLO_USD, 'the next Apollo record', () => post('people/match', { id, reveal_personal_emails: false, reveal_phone_number: false }), () => APOLLO_USD);
      return b.person ? { ...b.person, last_refreshed_at: refreshed } : null;
    },
  };
}

const SIDE = /\b(board|trustees?|non[- ]?exec\w*|(?:independent|outside) director|chair(?:man|woman|person)?|volunteer|mentor|angel|limited partner|advis\w+|investor)\b/i;
const day = (d) => (d && !Number.isNaN(Date.parse(d)) ? new Date(d).toISOString().slice(0, 10) : null);
const month = (d) => String(d).slice(0, 7);
/** One record as a claim the checks can weigh, or a refusal when it says too little. */
export function readRecord(p, { company, today, fetchedAt }) {
  const name = cleanName([p.first_name, p.last_name].filter(Boolean).join(' ')); const text = [name || '(no name)', p.title].filter(Boolean).join(', ');
  const no = (reason) => ({ refusal: { text, reason } });
  if (!looksLikeName(name) || /\*/.test(p.last_name ?? '')) return no('Apollo did not give a full name');
  const org = p.organization ?? {}; const jobs = (Array.isArray(p.employment_history) ? p.employment_history : []).filter((j) => j.organization_name && j.title);
  if (!jobs.length) return no('Apollo\'s record has no job history, which is too thin to use');
  const orgIsOurs = cleanDomain(org.primary_domain) ? cleanDomain(org.primary_domain) === company.domain : company.is(org.name ?? '');
  // A company number says two spellings are one company. A name alone has to match in full.
  const ours = jobs.filter((j) => (j.organization_id && org.id && j.organization_id === org.id ? orgIsOurs : company.is(j.organization_name)));
  if (!ours.length) return no(`Apollo's record does not show a job at ${company.name}`);
  const late = (l) => [...l].sort((a, b) => String(b.start_date ?? '').localeCompare(String(a.start_date ?? '')))[0];
  const now = late(ours.filter((j) => j.current && !(j.end_date && day(j.end_date) < today))); const job = now ?? late(ours);
  const others = jobs.filter((j) => !ours.includes(j) && j.current && !SIDE.test(j.title) && !(day(j.start_date) > today));
  const title = tidy(job.title); const refreshed = day(p.last_refreshed_at);
  const link = /^https?:\/\/([a-z]{2,3}\.)?linkedin\.com\/in\//i.test(p.linkedin_url ?? '') ? { linkedin: p.linkedin_url } : {};
  const base = { kind: 'provider', provider: 'Apollo', name, title, fetchedAt, date: refreshed, links: link, quote: `${name}, ${title}, ${job.organization_name}${job.start_date ? `, since ${month(job.start_date)}` : ''}${now ? '' : job.end_date ? `, ended ${month(job.end_date)}` : ', ended'}` };
  if (!now) {
    const next = late(others.filter((j) => !job.end_date || !j.start_date || Date.parse(j.start_date) >= Date.parse(job.end_date) - 60 * 864e5));
    return { ...base, says: 'left', since: day(next?.start_date) ?? day(job.end_date), why: next ? `Apollo shows a newer job at ${next.organization_name}` : 'Apollo shows the job has ended' };
  }
  const newer = late(others.filter((j) => j.start_date && now.start_date && j.start_date > now.start_date));
  if (newer) return { ...base, says: 'unsure', why: `Apollo shows this job and a newer one at ${newer.organization_name}, both as current` };
  if (!now.start_date) return { ...base, says: 'unsure', why: 'Apollo lists the job with no dates, so it may be out of date' };
  return { ...base, says: 'here' };
}
