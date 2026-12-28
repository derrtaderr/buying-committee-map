// Drives the real page in headless Chrome. Off by default because it needs Chrome and Node 22:
//   CHART_BROWSER=1 node --test test/chart-browser.test.mjs      (SHOTS=<folder> also saves pictures)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from '../src/chart/server.mjs';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const skip = !process.env.CHART_BROWSER ? 'set CHART_BROWSER=1 to run' : !existsSync(CHROME) || typeof WebSocket === 'undefined' ? 'needs Chrome and Node 22' : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 100; i++) { const x = await fn(); if (x) return x; await wait(50); } throw new Error(`waited too long for ${what}`); };
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let chrome, profile, base;

test.before(async () => {
  if (skip) return; profile = mkdtempSync(join(tmpdir(), 'bcm-chrome-'));
  chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  base = await new Promise((ok, no) => { let b = ''; chrome.stderr.on('data', (d) => { b += d; const m = b.match(/ws:\/\/([^/]+)\//); if (m) ok(m[1]); }); chrome.on('exit', () => no(new Error(b))); });
});
test.after(async () => { if (!chrome) return; const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill(); await gone; rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); });

async function open(t, fixture, { change = () => {}, emailCommand, size = [1440, 900] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bcm-')); const file = join(dir, 'a.json'); const a = JSON.parse(readFileSync(new URL(`../fixtures/${fixture}.account.json`, import.meta.url))); change(a); writeFileSync(file, JSON.stringify(a));
  const srv = await serve({ file, port: 0, open: false, emailCommand });
  const tab = await (await fetch(`http://${base}/json/new?about:blank`, { method: 'PUT' })).json(); const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let n = 0; const waiting = new Map(); const errors = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)(d); waiting.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(`${d.params.entry.text} ${d.params.entry.url ?? ''}`); };
  const send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; waiting.set(id, (d) => (d.error ? no(new Error(d.error.message)) : ok(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (code) => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 2, mobile: false }); await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
  const ready = () => until(() => js("document.getElementById('saved')?.textContent === 'Saved'"), 'the page to be saved');
  const go = async () => { await send('Page.navigate', { url: srv.url }); await wait(150); await ready(); }; await go();
  const at = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const mouse = (type, [x, y], more) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
  const click = async (sel) => { await js(`document.querySelector(${JSON.stringify(sel)}).scrollIntoViewIfNeeded?.()`); const p = await at(sel); await mouse('mousePressed', p); await mouse('mouseReleased', p); await wait(60); };
  const drag = async (from, to, pause) => { const [a1, b1] = [await at(from), Array.isArray(to) ? to : await at(to)]; await mouse('mousePressed', a1); for (let i = 1; i <= 8; i++) await mouse('mouseMoved', [a1[0] + ((b1[0] - a1[0]) * i) / 8, a1[1] + ((b1[1] - a1[1]) * i) / 8]); if (pause) await pause(); await mouse('mouseReleased', b1); await wait(60); };
  const key = async (k, code = k, text) => { const vk = { Enter: 13, Escape: 27, Tab: 9, ' ': 32, ArrowDown: 40, ArrowUp: 38 }[k]; await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(text && { text }) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); await wait(40); };
  const type = (text) => send('Input.insertText', { text });
  const shot = async (name) => { if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
  const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? null`); const read = () => JSON.parse(readFileSync(file)); const file_ = (end) => until(() => readdirSync(dir).find((f) => f.endsWith(end)), `a ${end} file`).then((f) => join(dir, f));
  t.after(async () => { ws.close(); await srv.close(); rmSync(dir, { recursive: true, force: true }); });
  return { send, js, go, ready, click, drag, key, type, shot, text, read, at, mouse, errors, download: file_, file };
}
const card = (id) => `.card[data-id="${id}"]`;

test('drag sets the manager, survives a reload, and undo takes it back', { skip }, async (t) => {
  const p = await open(t, 'northwind'); await p.shot('chart-6-people');
  await p.drag(card('elena-voss'), card('marcus-oyelaran'), () => p.shot('drag')); await p.ready(); assert.equal(p.read().edits.reports['elena-voss'], 'marcus-oyelaran');
  await p.click('#undo'); await p.ready(); assert.deepEqual(p.read().edits.reports, {});
  await p.drag(card('elena-voss'), card('marcus-oyelaran')); await p.ready(); await p.go(); assert.equal(p.read().edits.reports['elena-voss'], 'marcus-oyelaran');
  await p.click(card('elena-voss')); assert.equal(await p.js("document.getElementById('manager').value"), 'marcus-oyelaran'); assert.match(await p.text('#panel'), /You set this/); assert.deepEqual(p.errors, []);
});
test('a circle is refused by drag and by the panel, with the reason', { skip }, async (t) => {
  const p = await open(t, 'northwind'); await p.drag(card('dana-whitfield'), card('priya-raman'), () => p.shot('drag-refused'));
  assert.match(await p.text('#toast'), /Dana Whitfield can't report to Priya Raman, because Priya Raman already reports up to Dana Whitfield through Marcus Oyelaran/);
  await p.click(card('dana-whitfield')); await p.js("(() => { const s = document.getElementById('manager'); s.value = 'priya-raman'; s.dispatchEvent(new Event('change')); })()");
  assert.match(await p.text('#manager-error'), /can't report to/); assert.equal(await p.js("document.getElementById('manager').value"), ''); assert.deepEqual(p.read().edits.reports, {});
});
test('the manager can be set with the keyboard alone', { skip }, async (t) => {
  const p = await open(t, 'northwind'); await p.js(`document.querySelector('${card('tom-achebe')}').focus()`); await p.key('Enter', 'Enter', '\r'); assert.equal(await p.text('#panel h2'), 'Tom Achebe');
  for (let i = 0; i < 30 && await p.js('document.activeElement.id') !== 'manager'; i++) await p.key('Tab'); assert.equal(await p.js('document.activeElement.id'), 'manager');
  await p.type(''); await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'E', code: 'KeyE', text: 'E', windowsVirtualKeyCode: 69 }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'E', code: 'KeyE', windowsVirtualKeyCode: 69 }); await wait(200);
  if (!Object.keys(p.read().edits.reports).length) await p.key('Enter', 'Enter', '\r');
  await until(() => p.read().edits.reports['tom-achebe'] === 'elena-voss', 'the keyboard change'); await p.key('Escape', 'Escape'); assert.equal(await p.js("document.getElementById('panel').hidden"), true); assert.equal(await p.js('document.activeElement.dataset.id'), 'tom-achebe');
});
test('parts, confirm, champion, note, add, remove, put back', { skip }, async (t) => {
  const p = await open(t, 'northwind'); await p.click(card('marcus-oyelaran')); await p.shot('panel');
  await p.click('#confirm-decides'); await p.type('Priya Raman'); await p.shot('panel-confirm'); await p.click('.confirm .main'); await p.ready(); assert.equal(p.read().edits.roles['marcus-oyelaran'].set[0].saidBy, 'Priya Raman'); assert.match(await p.text('#panel'), /Confirmed by Priya Raman on/);
  await p.click('#part-signs'); await p.click('#champion'); await p.ready(); assert.equal(p.read().edits.roles['marcus-oyelaran'].set.length, 2); assert.equal(p.read().edits.roles['marcus-oyelaran'].champion.by, 'you'); assert.equal(await p.js("document.querySelectorAll('.seat').length"), 0);
  // Typing a note and going straight to another control must keep both.
  await p.click('#note'); await p.type('Met in May'); await p.click('#part-uses'); await p.ready(); assert.equal(p.read().edits.people['marcus-oyelaran'].note, 'Met in May'); assert.equal(p.read().edits.roles['marcus-oyelaran'].set.length, 3); await p.shot('panel-edited');
  await p.click('#remove'); await p.ready(); assert.deepEqual(p.read().edits.removed, ['marcus-oyelaran']); await p.shot('no-known-manager');
  await p.click('#refused'); await p.shot('left-out'); assert.match(await p.text('#panel'), /Leo Marsh/); await p.click('#panel .list button'); await p.ready(); assert.deepEqual(p.read().edits.removed, []);
  await p.click('#add'); await p.type('Sam Ortiz'); await p.click('#new-title'); await p.type('Buyer'); await p.click('#panel .main'); await p.ready(); assert.equal(p.read().edits.added[0].id, 'sam-ortiz'); assert.equal(await p.text('#panel h2'), 'Sam Ortiz'); assert.deepEqual(p.errors, []);
});
test('30 people, what changed, zoom and pan', { skip }, async (t) => {
  const p = await open(t, 'harborline'); await p.click('#old'); await p.shot('chart-30-people'); assert.equal(await p.js("document.querySelectorAll('.card').length"), 30); assert.match(await p.text('#changes'), /\(4\)/);
  await p.click('#changes'); await p.shot('what-changed'); assert.match(await p.text('#panel'), /Director of Revenue Operations is now VP Revenue Operations/); await p.click('#changes');
  await p.click('#fit'); await p.shot('chart-30-fit'); const before = await p.at(card('ingrid-halvorsen')); await p.click('#in'); assert.notEqual(await p.text('#level'), '100%'); const mid = await p.at(card('ingrid-halvorsen'));
  await p.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 400, deltaX: 0, deltaY: 100 }); await wait(60); assert.notDeepEqual(await p.at(card('ingrid-halvorsen')), mid); assert.notDeepEqual(before, mid); assert.deepEqual(p.read().edits.reports, {}); assert.deepEqual(p.errors, []);
});
test('CSV and image come out as files, and the image is the whole chart', { skip }, async (t) => {
  const p = await open(t, 'harborline'); await p.click('#old'); await p.click('#csv'); assert.equal(readFileSync(await p.download('.csv'), 'utf8').trim().split('\r\n').length, 31);
  await p.click('#png'); const png = readFileSync(await p.download('.png')); assert.equal(png.subarray(1, 4).toString(), 'PNG'); assert.ok(png.readUInt32BE(16) > 3000, `width ${png.readUInt32BE(16)}`); if (SHOTS) writeFileSync(join(SHOTS, 'export-30.png'), png); assert.deepEqual(p.errors, []);
});
test('hostile text is only text, and a bad link is not a link', { skip }, async (t) => {
  const bad = '<img src=x onerror="window.owned=1"></text><script>window.owned=1</script>'; const p = await open(t, 'northwind', { change: (a) => {
    a.company.name = bad; a.selling = bad; a.people[1].name = bad; a.people[1].title = bad; a.people[1].team = bad; Object.assign(a.people[1], { status: 'check', statusReason: bad, links: { x: 'javascript:window.owned=1', [bad]: 'https://ok.example/' } });
    a.people[1].sources[0].quote = bad; a.people[1].sources[0].title = bad; a.roles[1].why = bad; a.refusals[0] = { text: bad, reason: bad }; a.changes = [{ at: a.generatedAt, kind: 'title', personId: a.people[1].id, from: bad, to: bad }]; a.edits.roles = { 'marcus-oyelaran': { set: [{ role: 'signs', saidBy: bad, on: bad }], champion: { by: bad, on: bad } } }; a.edits.people = { 'marcus-oyelaran': { note: bad, email: bad } };
  } });
  await p.click(card('marcus-oyelaran')); await p.shot('hostile'); const links = await p.js("[...document.querySelectorAll('#panel a')].map((a) => a.protocol)"); assert.ok(links.length && links.every((x) => /^https?:$/.test(x)));
  await p.click('#refused'); await p.click('#changes'); await p.click('#png'); assert.ok((await p.download('.png'))); assert.equal(await p.js("document.querySelectorAll('img, body script, #chart script').length"), 0); assert.equal(await p.js('window.owned'), undefined); assert.deepEqual(p.errors, []);
});
test('a file changed by someone else is never overwritten; the page says so and can load it', { skip }, async (t) => {
  const p = await open(t, 'northwind'); const a = p.read(); a.people[0].title = 'Chair'; writeFileSync(p.file, JSON.stringify(a)); await p.click(card('elena-voss')); await p.click('#champion');
  await until(() => p.js("!document.getElementById('notice').hidden"), 'the warning'); assert.deepEqual(p.read(), a); await p.shot('file-changed'); await p.click('#notice button'); await p.ready(); assert.match(await p.js(`document.querySelector('${card(a.people[0].id)}').getAttribute('aria-label')`), /Chair/); await p.click('#champion'); await p.ready(); assert.ok(p.read().edits.roles['elena-voss'].champion); assert.equal(p.read().people[0].title, 'Chair');
});
test('find email: missing program is said plainly, and an edit made meanwhile is kept', { skip }, async (t) => {
  const keep = { ...process.env }; Object.assign(process.env, { HUNTER_API_KEY: 'fake', MILLIONVERIFIER_API_KEY: 'fake' }); t.after(() => { for (const k of ['HUNTER_API_KEY', 'MILLIONVERIFIER_API_KEY']) if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; });
  const none = await open(t, 'northwind', { emailCommand: '/nowhere/finder' }); await none.click(card('priya-raman')); await none.click('#find'); await until(async () => /isn't installed/.test(await none.text('#email-error')), 'the message'); await none.shot('email-not-installed');
  const dir = mkdtempSync(join(tmpdir(), 'bcm-fake-')); const cmd = join(dir, 'f.mjs'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(cmd, "import{writeFileSync}from'node:fs';const a=process.argv;await new Promise(r=>setTimeout(r,500));writeFileSync(a[a.indexOf('--out')+1]+'/enriched.csv','First Name,email\\nP,priya@northwind.example\\n');");
  const p = await open(t, 'northwind', { emailCommand: [process.execPath, cmd] }); await p.click(card('priya-raman')); await p.click('#find'); assert.match(await p.text('#find'), /Searching/); await p.click('#champion');
  await until(() => p.js("document.getElementById('email').value === 'priya@northwind.example'"), 'the email'); await p.ready(); const e = p.read().edits; assert.equal(e.people['priya-raman'].email, 'priya@northwind.example'); assert.ok(e.roles['priya-raman'].champion);
});
test('a CEO with no known reports is drawn at the top', { skip }, async (t) => {
  const p = await open(t, 'northwind', { change: (a) => { a.reports = a.reports.filter((r) => r.managerId !== 'dana-whitfield'); } }); await p.shot('ceo-no-reports');
  const [, ceo] = await p.at(card('dana-whitfield')); const label = await p.js("[...document.querySelectorAll('#chart text')].find((x) => x.textContent === 'No known manager').getBoundingClientRect().y"); assert.ok(ceo < label); assert.ok((await p.at(card('marcus-oyelaran')))[1] > label); assert.deepEqual(p.errors, []);
});
test('old names stay hidden until asked for, and the saved list follows', { skip }, async (t) => {
  const p = await open(t, 'northwind', { change: (a) => { a.people.push({ ...a.people[0], id: 'old-name', name: 'Old Name', title: 'VP of Sales', status: 'check', statusReason: 'the newest source is over 12 months old (2020-01-31)' }); } });
  const there = () => p.js(`Boolean(document.querySelector('${card('old-name')}'))`); assert.equal(await there(), false); const n = Number((await p.text('#old')).match(/^Show old names \((\d+)\)$/)[1]); assert.ok(n >= 1); await p.shot('old-hidden');
  await p.click('#csv'); assert.doesNotMatch(readFileSync(await p.download('.csv'), 'utf8'), /Old Name/);
  await p.click('#old'); assert.equal(await there(), true); assert.equal(await p.text('#old'), `Hide old names (${n})`); await p.shot('old-shown'); await p.click('#old'); assert.equal(await there(), false); assert.deepEqual(p.errors, []);
});
