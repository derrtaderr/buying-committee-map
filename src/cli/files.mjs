// Account files on disk. A write is whole or it does not happen.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mergeRun, problems } from '../account-file.mjs';
import { cleanDomain } from '../checks/company.mjs';
import { PlainError } from '../research/secrets.mjs';

export function readAccount(file) {
  if (!existsSync(file)) throw new PlainError(`${file} does not exist`);
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new PlainError(`${file} is not a readable account file: ${e.message}`); }
}
export function writeAccount(file, account) {
  const wrong = problems(account); if (wrong.length) throw new PlainError(`the result was not saved, because it has problems:\n  ${wrong.join('\n  ')}`);
  const tmp = join(dirname(file), `.${basename(file)}.${randomUUID().slice(0, 8)}.tmp`);
  try { const fd = openSync(tmp, 'wx'); try { writeFileSync(fd, `${JSON.stringify(account, null, 2)}\n`); fsyncSync(fd); } finally { closeSync(fd); } renameSync(tmp, file); } catch (e) { rmSync(tmp, { force: true }); throw new PlainError(`could not write ${file}: ${e.code ?? e.message}`); }
}
/** The file a rerun adds to. Throws before any money is spent when it is broken or about another company. */
export function previousRun(file, domain) {
  if (!existsSync(file)) return null;
  const a = readAccount(file); const wrong = problems(a);
  if (wrong.length) throw new PlainError(`${file} has problems, so nothing was changed. Run "check" on it:\n  ${wrong.slice(0, 5).join('\n  ')}`);
  if (cleanDomain(a.company.domain) !== cleanDomain(domain)) throw new PlainError(`${file} is about ${a.company.name} (${a.company.domain}). Choose another --out`);
  return a;
}
/** Puts a run on top of the file as it is now, so edits made while research ran are kept. */
export function mergeInto(previous, fresh) {
  if (!previous) return fresh;
  const m = mergeRun(previous, fresh); const leftOut = new Set(fresh.run.leftOut); if (fresh.run.complete && !leftOut.size) return m;
  // Part of the looking did not happen, so nobody is marked as missing. Someone past --max-people was found, so they are not missing either.
  const found = new Set(fresh.people.map((p) => p.id)); const spare = (id) => !found.has(id) && (!fresh.run.complete || leftOut.has(id)); const old = new Map(previous.people.map((p) => [p.id, p]));
  return { ...m, people: m.people.map((p) => (spare(p.id) ? old.get(p.id) : p)), changes: m.changes.filter((c) => !(c.kind === 'missing' && c.at === fresh.generatedAt && spare(c.personId))) };
}
