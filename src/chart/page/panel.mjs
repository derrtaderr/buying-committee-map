// The side panel: one person, a new person, what changed, or what was left out.
import { ROLES, ROLE_IDS } from '/account-file.mjs';
import * as ed from '/chart/edits.mjs';
import { safeUrl } from '/chart/safe.mjs';
import { COLORS } from './draw.mjs';
import { h, s, day } from './dom.mjs';

const today = () => new Date().toLocaleDateString('en-CA');
const onDay = (d) => (d && day(d) ? ` on ${day(d)}` : '');
const swatch = (role) => s('svg', { width: 10, height: 10, 'aria-hidden': 'true', class: 'swatch' }, s('rect', { width: 10, height: 10, rx: 2, fill: COLORS[role][0] }));
const link = (url, words) => { const u = safeUrl(url); return u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, words || u) : h('span', null, words || String(url ?? '')); };
const section = (title, ...kids) => h('section', null, h('h3', null, title), ...kids);
const head = (app, title, sub) => h('div', { class: 'head' }, h('div', null, h('h2', { tabindex: -1 }, title), sub && h('p', null, sub)), h('button', { type: 'button', class: 'plain', onclick: () => app.closePanel() }, 'Close'));
const people = (v, except) => v.people.filter((p) => p.id !== except).sort((a, b) => a.name.localeCompare(b.name));

function parts(app, v, p) {
  const confirming = app.confirming;
  return section('Part in the deal', ROLE_IDS.map((role) => {
    const r = v.roles[p.id].find((x) => x.role === role); const key = `part-${role}`;
    const row = [h('label', { class: 'check' }, h('input', { type: 'checkbox', id: key, checked: Boolean(r), onchange: (e) => app.commit((e2, now) => ed.setRole(e2, now, p.id, role, e.target.checked)) }), swatch(role), ROLES[role].name)];
    if (r?.label === 'confirmed') row.push(h('p', { class: 'why' }, `Confirmed by ${r.confirmedBy}${onDay(r.confirmedOn)}. `, h('button', { type: 'button', class: 'plain', id: `un-${role}`, onclick: () => app.commit((e, now) => ed.unconfirmRole(e, now, p.id, role)) }, 'Undo confirm')));
    else if (r) {
      row.push(h('p', { class: 'why' }, `Likely: ${r.why || 'no reason given'}. `, confirming !== role && h('button', { type: 'button', class: 'plain', id: `confirm-${role}`, onclick: () => { app.confirming = role; app.showPanel(`by-${role}`); } }, 'Mark confirmed')));
      if (confirming === role) {
        const by = h('input', { id: `by-${role}`, type: 'text', autocomplete: 'off', maxlength: 200 }); const on = h('input', { id: `on-${role}`, type: 'date', value: today(), max: today() }); const say = h('p', { class: 'error', role: 'alert' });
        row.push(h('form', { class: 'confirm', onsubmit: (e) => { e.preventDefault(); const [a, b] = [by.value, on.value]; try { ed.confirmRole(app.edits(), v, p.id, role, a, b); } catch (x) { say.textContent = x.message; return; } app.confirming = null; app.commit((e2, now) => ed.confirmRole(e2, now, p.id, role, a, b)); } },
          h('label', null, 'Who told you', by), h('label', null, 'When', on), say, h('div', { class: 'row' }, h('button', { type: 'submit', class: 'main' }, 'Confirm'), h('button', { type: 'button', onclick: () => { app.confirming = null; app.showPanel(`confirm-${role}`); } }, 'Cancel'))));
      }
    }
    return h('div', { class: 'part' }, row);
  }));
}

function manager(app, v, p) {
  const now = v.managers[p.id] ?? ''; const say = h('p', { class: 'error', role: 'alert', id: 'manager-error' });
  const pick = h('select', { id: 'manager', onchange: () => { const why = pick.value && ed.moveProblem(v, p.id, pick.value); if (why) { say.textContent = why; pick.value = now; } else { const to = pick.value; app.commit((e) => ed.setManager(e, p.id, to)); } } },
    h('option', { value: '' }, 'No known manager'), people(v, p.id).map((o) => h('option', { value: o.id }, `${o.name}, ${o.title}`))); pick.value = now;
  const from = app.account().reports.find((r) => r.personId === p.id && r.managerId === now && r.basis === 'source');
  const how = { rep: ['You set this.'], source: ['From a source: ', from && h('q', null, from.quote), ' ', from?.url && link(from.url, 'Open the page')], guess: ['A guess from their job titles. ', h('button', { type: 'button', class: 'plain', id: 'yes-manager', onclick: () => app.commit((e) => ed.setManager(e, p.id, now)) }, 'This is right')] }[v.lines[p.id]];
  return section('Reports to', h('label', { class: 'hide', for: 'manager' }, 'Manager'), pick, how && h('p', { class: 'why' }, how), say);
}

function email(app, p) {
  const say = h('p', { class: 'error', role: 'alert', id: 'email-error' }, app.emailSays?.id === p.id ? app.emailSays.text : ''); const busy = app.lookingFor;
  const box = h('input', { id: 'email', type: 'email', value: p.email ?? '', maxlength: 320, autocomplete: 'off', placeholder: 'None yet', onchange: () => { const x = box.value.trim(); if (x && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)) { say.textContent = 'That is not an email address, so it was not saved.'; return; } say.textContent = ''; app.commit((e) => ed.setField(e, p.id, 'email', x), { quiet: true }); } });
  return section('Email', h('label', { class: 'hide', for: 'email' }, 'Email address'), box,
    p.status === 'left' ? h('p', { class: 'why' }, 'They left the company, so there is no work email to find.')
      : [h('button', { type: 'button', id: 'find', disabled: Boolean(busy), onclick: () => app.findEmail(p.id) }, busy === p.id ? 'Searching…' : p.email ? 'Search again' : 'Find email'), h('p', { class: 'why' }, 'Uses your own email provider accounts. Costs up to $0.10.')], say);
}

function person(app, v, p) {
  const note = h('textarea', { id: 'note', rows: 4, maxlength: 10000, onchange: () => app.commit((e) => ed.setField(e, p.id, 'note', note.value.trim()), { quiet: true }) }); note.value = p.note ?? '';
  const extra = Object.entries(p.links ?? {}).filter(([, u]) => safeUrl(u));
  return [head(app, p.name, [p.title, p.team].filter(Boolean).join(' · ')),
    p.status !== 'current' && h('p', { class: `status is-${p.status}` }, h('strong', null, p.status === 'left' ? 'Left the company. ' : 'Needs a check. '), p.statusReason ? `${p.statusReason[0].toUpperCase()}${p.statusReason.slice(1)}.` : ''),
    parts(app, v, p),
    section('Champion', h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'champion', checked: Boolean(v.champions[p.id]), onchange: (e) => { const on = e.target.checked ? { by: 'you', on: today() } : null; app.commit((x) => ed.setChampion(x, p.id, on)); } }), 'They are pushing for this inside the company'), v.champions[p.id] && h('p', { class: 'why' }, `Marked by ${v.champions[p.id].by}${onDay(v.champions[p.id].on)}.`)),
    manager(app, v, p), email(app, p), section('Note', h('label', { class: 'hide', for: 'note' }, 'Note'), note),
    section(p.sources?.length > 1 ? 'Sources' : 'Source', p.sources?.length ? p.sources.map((x) => h('div', { class: 'source' }, x.quote && h('blockquote', null, x.quote), h('p', null, x.kind === 'provider' ? `From ${x.provider}` : link(x.url, x.title), h('span', { class: 'when' }, [x.publishedAt && `Published ${day(x.publishedAt)}`, `Read ${day(x.fetchedAt)}`].filter(Boolean).join('. '))))) : h('p', { class: 'why' }, 'You added this person, so there is no source.')),
    extra.length > 0 && section('Links', extra.map(([k, u]) => h('p', null, link(u, k)))),
    h('section', null, h('button', { type: 'button', id: 'remove', class: 'danger', onclick: () => app.remove(p) }, 'Remove from chart'))];
}

function add(app, v, role) {
  const name = h('input', { id: 'new-name', type: 'text', maxlength: 200, autocomplete: 'off' }); const title = h('input', { id: 'new-title', type: 'text', maxlength: 300, autocomplete: 'off' }); const say = h('p', { class: 'error', role: 'alert' });
  const boss = h('select', { id: 'new-manager' }, h('option', { value: '' }, 'No known manager'), people(v).map((o) => h('option', { value: o.id }, `${o.name}, ${o.title}`)));
  const part = h('select', { id: 'new-part' }, h('option', { value: '' }, 'Not sure yet'), ROLE_IDS.map((r) => h('option', { value: r }, ROLES[r].name))); part.value = role ?? '';
  return [head(app, 'Add a person', role ? v.gaps.find((g) => g.role === role)?.ask : null), h('form', { class: 'stack', onsubmit: (e) => {
    e.preventDefault(); const who = { name: name.value, title: title.value, managerId: boss.value, role: part.value }; let id;
    try { ({ id } = ed.addPerson(app.edits(), app.onDisk(), who)); } catch (x) { say.textContent = /needs a name/.test(x.message) ? 'Type a name with letters in it.' : x.message; return; }
    app.commit((x) => ed.addPerson(x, app.onDisk(), who).edits); app.openPerson(id);
  } }, h('label', null, 'Name', name), h('label', null, 'Job title', title), h('label', null, 'Reports to', boss), h('label', null, 'Part in the deal', part), say, h('button', { type: 'submit', class: 'main' }, 'Add to chart'))];
}

const KIND = { new: 'New', left: 'Left', title: 'New title', missing: 'Not found this time' };
function changes(app, v) {
  const all = new Map([...app.account().people, ...app.edits().added].map((p) => [p.id, p.name])); const here = new Set(v.people.map((p) => p.id)); const runs = [...new Set(v.changes.map((c) => c.at))];
  return [head(app, 'What changed', 'Compared with the run before.'), !runs.length && h('p', { class: 'why' }, 'Nothing yet. After you run the research again, new people, new titles and people who left show up here.'),
    runs.map((at) => section(day(at), h('ul', { class: 'list' }, v.changes.filter((c) => c.at === at).map((c) => { const who = all.get(c.personId) ?? c.personId;
      return h('li', null, h('strong', null, KIND[c.kind] ?? String(c.kind)), here.has(c.personId) ? h('button', { type: 'button', class: 'plain', onclick: () => app.openPerson(c.personId) }, who) : h('span', null, who), h('span', { class: 'when' }, c.kind === 'title' ? `${c.from} is now ${c.to}` : c.to ?? c.from ?? '')); }))))];
}
function refused(app, v) {
  const gone = app.account().people.filter((p) => app.edits().removed.includes(p.id));
  return [head(app, 'Left out', 'Names the research found but could not prove.'), v.refusals.length ? h('ul', { class: 'list' }, v.refusals.map((r) => h('li', null, h('strong', null, String(r.text ?? '')), h('span', { class: 'when' }, `Why: ${r.reason ?? 'no reason given'}`)))) : h('p', { class: 'why' }, 'Nothing was left out.'),
    gone.length > 0 && section('Removed by you', h('ul', { class: 'list' }, gone.map((p) => h('li', null, h('strong', null, p.name), h('span', { class: 'when' }, p.title), h('button', { type: 'button', class: 'plain', onclick: () => app.commit((e) => ed.putBack(e, p.id)) }, 'Put back')))))];
}

export function panelFor(app, v, open) {
  if (open.kind === 'person') { const p = v.people.find((x) => x.id === open.id); return p ? person(app, v, p) : null; }
  return { add, changes, refused }[open.kind](app, v, open.role);
}
