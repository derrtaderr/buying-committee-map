import { view } from '/account-file.mjs';
import * as ed from '/chart/edits.mjs';
import { toCsv } from '/chart/csv.mjs';
import { oldNames, withoutOld } from '/chart/old.mjs';
import { drawChart, legend, toPng } from './draw.mjs';
import { panelFor } from './panel.mjs';
import { h, s, day } from './dom.mjs';

const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name=token]').content;
const svg = $('chart'), stage = $('stage'), panel = $('panel');

// What is on disk, the changes still on their way there, and what Undo goes back to.
let saved; let waiting = []; const undo = []; let stuck = null; let running = null;
let v, drawn, open = null, showOld = false; const shown = () => (showOld ? v : withoutOld(v)); // the panel knows everyone; the chart and what is saved from it follow the button
const cam = { x: 0, y: 0, k: 1 }; let root;

async function call(method, path, body) {
  let r; try { r = await fetch(path, { method, headers: { 'x-token': token, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) }); } catch { throw Object.assign(new Error("Not saved. The program behind this page isn't running."), { offline: true }); }
  const b = await r.json(); if (!r.ok) throw Object.assign(new Error(b.error), { status: r.status }); return b;
}
const edits = () => waiting.reduce((e, w) => w(e), saved.account.edits);
const account = () => ({ ...saved.account, edits: edits() });

// ---- saving

/** One change. `fn(edits, view)` is run again on whatever is on disk, so a waiting change can't undo a newer one. */
function commit(fn, { quiet = false, noUndo = false } = {}) {
  const before = edits(); const step = (e) => fn(e, view({ ...saved.account, edits: e }));
  if (JSON.stringify(step(before)) === JSON.stringify(before)) return;
  if (!noUndo) undo.push(before); waiting.push(step); render({ panel: !quiet }); push();
}
function push() {
  if (running || stuck || !waiting.length) return running;
  running = (async () => {
    while (waiting.length && !stuck) {
      $('saved').textContent = 'Saving…';
      try { saved = await call('PUT', '/api/edits', { revision: saved.revision, edits: waiting[0](saved.account.edits) }); waiting.shift(); } catch (e) {
        // Our own email search may just have saved. Take what it wrote and try the same change again.
        if (e.status === 409 && emailJob) { await emailJob; saved = await call('GET', '/api/account').catch(() => saved); continue; }
        stuck = e;
      }
    }
    running = null; $('saved').textContent = stuck ? 'Not saved' : 'Saved'; showStuck(); buttons();
  })();
  return running;
}
function showStuck() {
  const box = $('notice'); box.hidden = !stuck; if (!stuck) return box.replaceChildren();
  const retry = stuck.offline; const act = async () => {
    if (!retry) { try { saved = await call('GET', '/api/account'); } catch (e) { stuck = e; return showStuck(); } waiting = []; undo.length = 0; }
    stuck = null; showStuck(); $('saved').textContent = 'Saved'; render(); push();
  };
  box.replaceChildren(h('span', null, stuck.status === 409 ? 'The file changed on disk, maybe from a new research run. Your last change was not saved.' : stuck.message), h('button', { type: 'button', onclick: act }, retry ? 'Try again' : 'Load the file again'));
}

// ---- email

let emailJob = null;
async function findEmail(id) {
  if (app.lookingFor) return; app.lookingFor = id; app.emailSays = null; showPanel();
  const name = v.people.find((p) => p.id === id).name;
  await push();
  emailJob = call('POST', '/api/email', { personId: id }).then((r) => ({ r }), (e) => ({ e }));
  const { r, e } = await emailJob; if (running) await running; emailJob = null; app.lookingFor = null;
  if (r) { undo.push(edits()); try { saved = await call('GET', '/api/account'); } catch (x) { stuck = x; showStuck(); } toast(`Found an email for ${name}${r.spent ? `. It cost $${r.spent.toFixed(4)}` : ''}.`); } else app.emailSays = { id, text: e.offline ? "The search didn't run. The program behind this page isn't running." : e.message };
  render();
}

// ---- drawing

const buttons = () => { $('undo').disabled = !undo.length || Boolean(stuck); };
function render({ panel: withPanel = true } = {}) {
  v = view(account());
  document.title = `${v.company.name}: buying committee`; $('company').textContent = v.company.name;
  $('selling').textContent = `Buying committee for ${v.selling}. Researched ${day(v.generatedAt)}${v.mode === 'recorded' ? ' from saved pages' : ''}.`;
  const fresh = v.changes.filter((c) => c.at === v.generatedAt).length;
  $('changes').textContent = fresh ? `What changed (${fresh})` : 'What changed'; $('refused').textContent = v.refusals.length ? `Left out (${v.refusals.length})` : 'Left out';
  const on = document.activeElement?.closest?.('.card, .seat'); const key = on?.dataset.id ?? on?.dataset.role;
  const old = oldNames(v).size; $('old').hidden = !old; $('old').textContent = `${showOld ? 'Hide' : 'Show'} old names (${old})`; $('old').setAttribute('aria-pressed', String(showOld));
  drawn = drawChart(shown(), open?.kind === 'person' ? open.id : null); root = drawn.g; svg.replaceChildren(root); move();
  if (key) [...svg.querySelectorAll('.card, .seat')].find((c) => (c.dataset.id ?? c.dataset.role) === key)?.focus({ preventScroll: true });
  if (withPanel) showPanel(); buttons();
}
function showPanel(focusId) {
  const had = focusId ?? (panel.contains(document.activeElement) ? document.activeElement.id : null); const top = panel.scrollTop;
  const kids = open && panelFor(app, v, open); if (open && !kids) open = null;
  const was = panel.hidden; panel.hidden = !open; panel.replaceChildren(...(kids ?? []).flat().filter(Boolean)); panel.scrollTop = top;
  if (had) $(had)?.focus(); if (was && open) makeRoom();
}
function openPanel(what) { open = what; app.confirming = null; render(); panel.scrollTop = 0; if (what.kind === 'person') reveal(what.id); (panel.querySelector('form input') ?? panel.querySelector('h2'))?.focus(); }
const openPerson = (id) => openPanel({ kind: 'person', id });
function closePanel() { const id = open?.id ?? open?.role; const kind = open?.kind; open = null; app.confirming = null; render(); (cardOf(id) ?? $(kind))?.focus({ preventScroll: true }); }
const cardOf = (id) => id && [...svg.querySelectorAll('.card, .seat')].find((c) => (c.dataset.id ?? c.dataset.role) === id);
let toastTimer; function toast(words, bad) { const t = $('toast'); t.textContent = words; t.className = bad ? 'bad' : ''; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 7000); }
function remove(p) { open = null; commit((e) => ed.removePerson(e, p.id)); toast(`${p.name} was removed. Undo brings them back.`); $('undo').focus(); }

// ---- zoom and pan

function move() { root.setAttribute('transform', `translate(${cam.x} ${cam.y}) scale(${cam.k})`); $('level').textContent = `${Math.round(cam.k * 100)}%`; }
/** The panel takes the right side. When the chart still fits, slide it over instead of hiding people behind the panel. */
function makeRoom() { const w = drawn.layout.width * cam.k, W = stage.clientWidth; if (w <= W - 48 && cam.x + w > W - 24) { cam.x = W - 24 - w; move(); } }
function zoom(by, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) { const k = Math.min(2.5, Math.max(0.15, cam.k * by)); cam.x = cx - ((cx - cam.x) * k) / cam.k; cam.y = cy - ((cy - cam.y) * k) / cam.k; cam.k = k; move(); }
function fit() { const { width: w, height: t } = drawn.layout; const W = stage.clientWidth, H = stage.clientHeight - 56; cam.k = Math.min(1, Math.max(0.15, Math.min((W - 48) / Math.max(w, 1), (H - 56) / Math.max(t, 1)))); cam.x = Math.max(24, (W - w * cam.k) / 2); cam.y = Math.max(28, Math.min(72, (H - t * cam.k) / 2)); move(); }
/** The first look fits the width only when fitting everything would make the names too small to read. */
function firstLook() { fit(); if (cam.k < 0.7) { cam.k = Math.min(1, Math.max(0.7, (stage.clientWidth - 48) / drawn.layout.width)); cam.x = Math.max(24, (stage.clientWidth - drawn.layout.width * cam.k) / 2); cam.y = 28; move(); } }
function reveal(id) {
  const n = drawn.layout.nodes[id] ?? drawn.layout.seats.find((x) => x.role === id); if (!n) return; const W = stage.clientWidth, H = stage.clientHeight - 56, m = 24;
  const [l, t, r, b] = [n.x * cam.k + cam.x, n.y * cam.k + cam.y, (n.x + n.w) * cam.k + cam.x, (n.y + n.h) * cam.k + cam.y];
  if (l < m) cam.x += m - l; else if (r > W - m) cam.x -= r - W + m; if (t < m) cam.y += m - t; else if (b > H - m) cam.y -= b - H + m; move();
}
stage.addEventListener('wheel', (e) => { if (!e.target.closest('#chart')) return; e.preventDefault(); const u = e.deltaMode === 1 ? 16 : 1; const r = stage.getBoundingClientRect(); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * u * 0.008), e.clientX - r.left, e.clientY - r.top); else { cam.x -= e.deltaX * u; cam.y -= e.deltaY * u; move(); } }, { passive: false });

// ---- drag a card onto its manager, or drag the background to move around

let drag = null;
svg.addEventListener('pointerdown', (e) => { if (e.button !== 0 || drag) return; const c = e.target.closest('.card, .seat'); drag = { p: e.pointerId, x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, id: c?.dataset.id, role: c?.dataset.role, on: false }; });
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.p) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.on) { if (Math.hypot(dx, dy) < 5) return; drag.on = true; svg.setPointerCapture(e.pointerId); if (drag.id) { drag.ghost = cardOf(drag.id).cloneNode(true); drag.ghost.setAttribute('class', 'ghost'); drag.ghost.removeAttribute('tabindex'); root.append(drag.ghost); } else svg.classList.add('panning'); }
  if (!drag.id) { cam.x = drag.cx + dx; cam.y = drag.cy + dy; return move(); }
  const n = drawn.layout.nodes[drag.id]; drag.ghost.setAttribute('transform', `translate(${n.x + dx / cam.k} ${n.y + dy / cam.k})`);
  const over = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest?.('.card')).find((c) => c && c.dataset.id !== drag.id);
  if (drag.over !== over) { drag.over?.classList.remove('yes', 'no'); drag.over = over; if (over) over.classList.add(ed.moveProblem(v, drag.id, over.dataset.id) ? 'no' : 'yes'); }
});
function drop(e, cancel) {
  if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.p)) return; const d = drag; drag = null; svg.classList.remove('panning'); d.ghost?.remove(); d.over?.classList.remove('yes', 'no');
  if (cancel) return; if (!d.on) { if (d.id) openPerson(d.id); else if (d.role) openPanel({ kind: 'add', role: d.role }); return; }
  if (!d.id || !d.over) return; const to = d.over.dataset.id; const why = ed.moveProblem(v, d.id, to); if (why) return toast(why, true);
  const name = (id) => v.people.find((p) => p.id === id).name; const say = `${name(d.id)} now reports to ${name(to)}.`; commit((x) => ed.setManager(x, d.id, to)); toast(say);
}
window.addEventListener('pointerup', (e) => drop(e, false)); window.addEventListener('pointercancel', (e) => drop(e, true));

// ---- keyboard

svg.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const c = e.target.closest('.card, .seat'); if (!c) return; e.preventDefault(); if (c.dataset.id) openPerson(c.dataset.id); else openPanel({ kind: 'add', role: c.dataset.role }); });
svg.addEventListener('focusin', (e) => { const c = e.target.closest('.card, .seat'); if (c?.matches(':focus-visible')) reveal(c.dataset.id ?? c.dataset.role); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (drag) drop({}, true); else if (open) closePanel(); return; }
  if (e.target.matches('input, textarea, select')) return;
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); goBack(); } else if (!e.metaKey && !e.ctrlKey && (e.key === '+' || e.key === '=')) zoom(1.2); else if (!e.metaKey && !e.ctrlKey && e.key === '-') zoom(1 / 1.2);
});

function goBack() { if (!undo.length || stuck) return; const to = undo.pop(); commit(() => to, { noUndo: true }); toast('Undone.'); }
function download(blob, end) { const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: `${v.company.name.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'company'}-buying-committee.${end}` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }

const app = { commit, edits, account, onDisk: () => saved.account, openPerson, closePanel, showPanel, findEmail, remove, confirming: null, lookingFor: null, emailSays: null };
$('undo').onclick = goBack; $('old').onclick = () => { showOld = !showOld; render(); fit(); }; $('add').onclick = () => openPanel({ kind: 'add' });
for (const k of ['changes', 'refused']) $(k).onclick = () => (open?.kind === k ? closePanel() : openPanel({ kind: k }));
$('csv').onclick = () => download(new Blob([toCsv(shown())], { type: 'text/csv;charset=utf-8' }), 'csv');
$('png').onclick = async () => { try { download(await toPng(shown()), 'png'); } catch { toast('The image could not be made in this browser.', true); } };
$('in').onclick = () => zoom(1.2); $('out').onclick = () => zoom(1 / 1.2); $('fit').onclick = fit;
{ const k = legend(); $('legend').append(s('svg', { width: k.w, height: k.h, role: 'img', 'aria-label': 'A solid line comes from a source or was set by you. A dotted line is a guess. A tick means someone confirmed it.' }, k.g)); }
window.addEventListener('beforeunload', (e) => { if (waiting.length) e.preventDefault(); });

try { saved = await call('GET', '/api/account'); render(); firstLook(); $('saved').textContent = 'Saved'; } catch (e) { $('notice').hidden = false; $('notice').textContent = e.offline ? "The program behind this page isn't running. Start it again, then reload." : e.message; }
