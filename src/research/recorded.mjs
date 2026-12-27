// A saved run: pages as HTML files, the search results, and what both models said. No network and no keys.
// The checks run on it exactly as they do live, so a saved model answer that is wrong still gets refused.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { PlainError } from './secrets.mjs';

export function openRecording(dir) {
  const file = join(dir, 'recording.json'); let r;
  if (!existsSync(file)) throw new PlainError(`${dir} has no recording.json, so there is nothing to replay`);
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new PlainError(`${file} cannot be read: ${e.message}`); }
  if (!r.company || !r.domain || !r.today || !Array.isArray(r.pages)) throw new PlainError(`${file} needs company, domain, today and pages`);
  const at = `${r.today}T09:00:00Z`; const pages = new Map(r.pages.map((p) => [p.url, p])); let asked = false;
  return {
    recording: r, today: r.today,
    provider: {
      search: async () => r.search ?? [],
      async fetchPage(url) {
        const p = pages.get(url); if (!p) throw new PlainError('it answered 404');
        if (p.error) throw new PlainError(p.error);
        const path = resolve(dir, p.file); if (!path.startsWith(resolve(dir) + sep)) throw new PlainError('the recording points outside its folder');
        return { url, finalUrl: p.finalUrl ?? url, contentType: p.contentType ?? 'text/html; charset=utf-8', body: readFileSync(path, 'utf8'), fetchedAt: at };
      },
      // The whole saved answer comes back once, with items for pages that were never read. The checks have to refuse those.
      async propose() { const a = r.answer ?? {}; const first = !asked; asked = true; return { people: (first && a.people) || [], reports: (first && a.reports) || [] }; },
      // The saved answer about departments belongs to the saved offer only.
      teams: async ({ selling }) => (r.selling?.trim().toLowerCase() === selling.trim().toLowerCase() ? r.teams : undefined),
      // The second model's saved answers, found by name. "for" picks one of two people who share a name.
      async verify({ people }) { return people.flatMap((p) => (r.second ?? []).filter((s) => s.name === p.name && (!s.for || s.for === p.title)).map(({ name, for: _, ...s }) => ({ ...s, person: p.person }))); },
    },
    apollo: r.apollo ? { list: async () => r.apollo.map((p, i) => ({ id: i })), record: async ({ id }) => r.apollo[id] } : null,
  };
}
