// A small server on this machine only. It shows the page, reads the account file and saves `edits`.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';
import { closeSync, fsyncSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { basename, dirname, join } from 'node:path';
import { emptyEdits, problems, view } from '../account-file.mjs';
import { editProblems, setField } from './edits.mjs';
import { EmailProblem, findEmail } from './email.mjs';

const MAX_BODY = 2_000_000;
const JS = 'text/javascript; charset=utf-8';
const at = (p) => new URL(p, import.meta.url);
// The only files that can be served. Paths mirror src/ so the page's imports work in tests too.
const FILES = {
  '/account-file.mjs': [at('../account-file.mjs'), JS],
  ...Object.fromEntries(['layout', 'edits', 'csv', 'safe', 'old'].map((n) => [`/chart/${n}.mjs`, [at(`./${n}.mjs`), JS]])),
  ...Object.fromEntries(['app', 'draw', 'panel', 'dom'].map((n) => [`/chart/page/${n}.mjs`, [at(`./page/${n}.mjs`), JS]])),
  '/chart/page/style.css': [at('./page/style.css'), 'text/css; charset=utf-8'],
};
const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'cross-origin-resource-policy': 'same-origin',
};

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }

function load(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) { throw new Refused(422, e.code === 'ENOENT' ? `Can't find the account file ${file}` : `Can't read the account file ${file} (${e.code})`); }
  let account;
  try { account = JSON.parse(raw); } catch { throw new Refused(422, `${basename(file)} is not valid JSON`); }
  const wrong = problems(account); if (!wrong.length) wrong.push(...editProblems({ ...emptyEdits(), ...account.edits }));
  if (wrong.length) throw new Refused(422, `${basename(file)} has a problem: ${wrong.slice(0, 3).join('; ')}`);
  account.edits = { ...emptyEdits(), ...account.edits };
  return { account, revision: createHash('sha256').update(raw).digest('hex') };
}

/** Puts `edits` in the file. Nothing in here waits, so no other request can slip between the check and the write. */
function save(file, revision, edits) {
  const now = load(file);
  if (revision !== now.revision) throw new Refused(409, 'The file changed since this page loaded it, so nothing was saved.');
  const wrong = editProblems(edits); if (wrong.length) throw new Refused(400, wrong.slice(0, 3).join('; '));
  const account = { ...now.account, edits };
  try { view(account); } catch { throw new Refused(400, 'These changes would break the chart.'); }
  const real = realpathSync(file); const temp = join(dirname(real), `.${basename(real)}.${randomBytes(6).toString('hex')}.tmp`);
  try {
    const fd = openSync(temp, 'wx', statSync(real).mode & 0o777);
    try { writeFileSync(fd, `${JSON.stringify(account, null, 2)}\n`); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp, real);
  } catch (e) { rmSync(temp, { force: true }); throw new Refused(500, `Couldn't write the file (${e.code ?? 'unknown error'}).`); }
  return load(file);
}

async function body(req) {
  const parts = []; let size = 0;
  // Read past the limit without keeping it, so the browser gets the answer and not a dropped connection.
  for await (const c of req) { size += c.length; if (size <= MAX_BODY) parts.push(c); else if (size > MAX_BODY * 10) break; }
  if (size > MAX_BODY) throw new Refused(413, 'That is too much to save at once.');
  try { const b = JSON.parse(Buffer.concat(parts).toString('utf8')); if (b && typeof b === 'object') return b; } catch { /* below */ }
  throw new Refused(400, 'The request was not valid JSON.');
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['explorer.exe', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

/**
 * Starts the chart. `emailCommand` is the program that finds emails: a name, or a list with fixed first arguments.
 * Returns { url, close }.
 */
export async function serve({ file, port = 0, open = false, emailCommand = 'verified-email-finder' }) {
  load(file); // a bad file should stop here, not in the browser
  const token = randomBytes(32).toString('hex');
  const page = readFileSync(at('./page/index.html'), 'utf8').replace('{{token}}', token);
  const quit = new AbortController(); let looking = false; let hosts;

  const sameToken = (t) => typeof t === 'string' && t.length === token.length && timingSafeEqual(Buffer.from(t.padEnd(64).slice(0, 64)), Buffer.from(token));
  const send = (res, status, type, data) => { res.writeHead(status, { ...HEADERS, 'content-type': type }); res.end(data); };
  const json = (res, status, data) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(data));

  async function email({ personId }) {
    const { account } = load(file); const p = view(account).people.find((x) => x.id === personId);
    if (!p) throw new Refused(422, 'This person is not on the chart.');
    if (p.status === 'left') throw new Refused(422, `${p.name} has left the company, so there is no work email to find.`);
    if (looking) throw new Refused(409, 'Another email search is running. Wait for it to finish.');
    looking = true;
    try {
      const found = await findEmail({ name: p.name, domain: account.company.domain, command: emailCommand, signal: quit.signal });
      // The file may have moved on while we waited, so the email goes into what is there now.
      const now = load(file); return { ...found, ...save(file, now.revision, setField(now.account.edits, personId, 'email', found.email)) };
    } catch (e) { if (e instanceof EmailProblem) throw new Refused(422, e.message); throw e; } finally { looking = false; }
  }

  const server = http.createServer(async (req, res) => {
    try {
      // Host stops a website that points its own name at 127.0.0.1. Origin and the token stop one that posts here.
      if (!hosts.includes(req.headers.host)) throw new Refused(403, 'Refused.');
      const write = !['GET', 'HEAD'].includes(req.method); const from = req.headers.origin;
      if ((write || from !== undefined) && from !== `http://${req.headers.host}`) throw new Refused(403, 'Refused.');
      const path = req.url.split('?')[0];
      if (write || path.startsWith('/api/')) if (!sameToken(req.headers['x-token'])) throw new Refused(403, 'This page is out of date. Reload it.');
      const route = `${req.method} ${path}`;
      if (route === 'GET /') return send(res, 200, 'text/html; charset=utf-8', page);
      if (route === 'GET /api/account') return json(res, 200, load(file));
      if (route === 'PUT /api/edits') { const b = await body(req); return json(res, 200, save(file, b.revision, b.edits)); }
      if (route === 'POST /api/email') return json(res, 200, await email(await body(req)));
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) return send(res, 200, FILES[path][1], readFileSync(FILES[path][0]));
      throw new Refused(404, 'Not found.');
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      if (!res.headersSent) json(res, e.status ?? 500, { error: e instanceof Refused ? e.message : 'Something went wrong. The terminal has the details.' });
    }
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
  const n = server.address().port; hosts = [`127.0.0.1:${n}`, `localhost:${n}`];
  const url = `http://127.0.0.1:${n}/`;
  if (open) openBrowser(url);
  return { url, close: () => new Promise((ok) => { quit.abort(); server.close(() => ok()); server.closeAllConnections(); }) };
}
