// Finds one person's email by running the user's own verified-email-finder. Arguments go as an array,
// never through a shell, and the person's name only ever travels inside a CSV file.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export const MAX_COST = 0.1; // dollars, for one person. Every finder plus every check is about $0.06.
const FINDERS = { leadmagic: 'LEADMAGIC_API_KEY', apollo: 'APOLLO_API_KEY', hunter: 'HUNTER_API_KEY' };
const VERIFIER = 'MILLIONVERIFIER_API_KEY';
const LIMIT_MS = 180_000;

export class EmailProblem extends Error {}

const REASONS = {
  'no-verified-address': 'No verified email was found for this person.',
  'finders-unavailable': 'The email providers did not answer. Try again later.',
  'verifier-unavailable': 'An address was found but could not be checked, so it was not used. Try again later.',
  ceiling: `The search stopped at its $${MAX_COST.toFixed(2)} limit.`,
  halted: 'The email checker refused the request. Look at your MillionVerifier key and credits.',
};

export function splitName(name) {
  const words = name.replace(/[\r\n\t]+/g, ' ').replace(/,.*$/, '').trim().split(/\s+/).filter((w) => !/^(dr|mr|mrs|ms|mx|prof|jr|sr|ii|iii|iv|phd|mba|cpa|esq)\.?$/i.test(w));
  if (words.length < 2) return null;
  let cut = words.length - 1; while (cut > 1 && /^(van|von|der|den|de|del|della|da|di|dos|la|le|bin|al|el|ter)$/i.test(words[cut - 1])) cut--;
  return { first: words[0], last: words.slice(cut).join(' ') };
}

const q = (s) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
function parseCsv(text) {
  const rows = [[]]; let f = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c !== '"') f += c; else if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else if (c === '"' && !f) inQ = true;
    else if (c === ',') { rows.at(-1).push(f); f = ''; } else if (c === '\n') { rows.at(-1).push(f.replace(/\r$/, '')); f = ''; rows.push([]); } else f += c;
  }
  if (f || rows.at(-1).length) rows.at(-1).push(f); else rows.pop();
  const [head = [], ...body] = rows; return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}
/** Takes out every secret-looking setting on this computer, longest first. */
function scrub(text, env) {
  const secrets = Object.entries(env).filter(([k, v]) => /KEY|TOKEN|SECRET|PASS|AUTH/i.test(k) && v && v.length >= 6).map(([, v]) => v).sort((x, y) => y.length - x.length);
  return secrets.flatMap((s) => [s, encodeURIComponent(s)]).reduce((out, s) => out.split(s).join('[key hidden]'), text ?? '');
}
const readRow = (path) => { try { return parseCsv(readFileSync(path, 'utf8'))[0]; } catch { return undefined; } };

function run([cmd, ...before], args, signal) {
  return new Promise((ok, no) => {
    const child = spawn(cmd, [...before, ...args], { shell: false, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let err = ''; let timedOut = false;
    // SIGINT lets the finder save what was paid for before it stops.
    const stop = () => { child.kill('SIGINT'); setTimeout(() => child.kill('SIGKILL'), 5000).unref(); };
    const timer = setTimeout(() => { timedOut = true; stop(); }, LIMIT_MS);
    signal?.addEventListener('abort', stop, { once: true });
    child.stderr.setEncoding('utf8').on('data', (d) => { if (err.length < 20000) err += d; });
    child.on('error', (e) => { clearTimeout(timer); no(e.code === 'ENOENT' ? new EmailProblem("The email finder isn't installed. Install verified-email-finder, then try again.") : new EmailProblem(`The email finder could not start (${e.code ?? 'unknown error'}).`)); });
    child.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); if (timedOut) no(new EmailProblem('The email search took over 3 minutes, so it was stopped.')); else ok({ code, err }); });
  });
}

/** Returns { email, spent } or throws an EmailProblem in plain words. Spends the user's credits. */
export async function findEmail({ name, domain, command = 'verified-email-finder', env = process.env, signal }) {
  const who = splitName(name);
  if (!who) throw new EmailProblem('A search needs a first and last name.');
  if (!domain) throw new EmailProblem("The company's web address isn't in this file, so there is nothing to search.");
  const finders = Object.keys(FINDERS).filter((f) => env[FINDERS[f]]);
  const wants = [!finders.length && `one of ${Object.values(FINDERS).join(', ')}`, !env[VERIFIER] && `${VERIFIER}, which checks each address`].filter(Boolean);
  if (wants.length) throw new EmailProblem(`Finding emails needs your own provider keys. Set ${wants.join(', and ')}. Then restart.`);

  const dir = mkdtempSync(join(tmpdir(), 'buying-committee-email-'));
  try {
    const list = join(dir, 'person.csv');
    writeFileSync(list, `First Name,Last Name,Company Domain\n${[who.first, who.last, domain].map(q).join(',')}\n`, { mode: 0o600 });
    // The finder's saved answers live outside the temporary folder, so asking twice is not paid for twice.
    const cache = join(homedir(), '.verified-email-finder', 'cache.json');
    const { code, err } = await run([command].flat(), ['enrich', list, '--providers', finders.join(','), '--verify', 'millionverifier', '--max-cost', String(MAX_COST), '--out', dir, '--cache', cache], signal);
    let spent = null; try { spent = JSON.parse(readFileSync(join(dir, 'ledger.json'), 'utf8')).totals.spent; } catch { /* it never started */ }
    const paid = spent ? ` It cost $${spent.toFixed(4)}.` : '';
    const found = readRow(join(dir, 'enriched.csv'))?.email?.trim();
    if (found) {
      if (!/^[^\s@"<>=,;]+@[^\s@"<>=,;]+\.[^\s@"<>=,;]+$/.test(found)) throw new EmailProblem(`The email finder's answer was not an email address, so it was not saved.${paid}`);
      return { email: found, spent };
    }
    const reason = readRow(join(dir, 'unresolved.csv'))?.reason;
    if (reason) throw new EmailProblem(`${REASONS[reason] ?? `No email was found (${reason}).`}${paid}`);
    const said = err.split('\n').find((l) => l.startsWith('refused:'))?.slice(8).trim() ?? err.trim().split('\n').at(-1);
    // Its words go on a page, so no key from this computer may be in them.
    const clean = scrub(said, env);
    throw new EmailProblem(`The email finder stopped${clean ? `: ${clean.slice(0, 300)}` : ` with code ${code}.`}${paid}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
