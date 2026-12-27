// What code refuses by itself, whatever any model says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPeople } from '../src/checks/people.mjs';
import { makeCompany } from '../src/checks/company.mjs';
import { makePage } from '../src/research/page.mjs';
import { loadRules } from '../src/roles/titles.mjs';

const rules = loadRules(); const today = '2026-12-27'; const company = makeCompany('Acorn Mills', 'acorn.example'); const T = 'https://acorn.example/team'; const N = 'https://trade.example/story';
const go = (html, name, title, quote, url = T, more = []) => checkPeople({ proposals: [{ name, title, url, quote, status: 'here', company: 'Acorn Mills' }], pages: [[url, html], ...more].map(([u, b]) => makePage({ url: u, body: `<title>Acorn Mills</title>${b}`, contentType: 'text/html', fetchedAt: `${today}T09:00:00Z` }, { domain: 'acorn.example', today })), company, rules, today });
const out = (re, ...a) => { const r = go(...a); assert.equal(r.people.length, 0, `${a[0]} got in`); assert.match(r.refusals[0].reason, re, a[0]); };
const ok = (...a) => { const r = go(...a); assert.equal(r.people.length, 1, `${a[0]}: ${JSON.stringify(r.refusals)}`); };

test('a title with a word cut off its front is another title', () => {
  for (const [full, cut] of [['Deputy Chief Information Security Officer', 'Chief Information Security Officer'], ['Vice President, Human Resources', 'President'], ['Vice President', 'President'], ['Interim CFO', 'CFO'], ['Assistant General Counsel', 'General Counsel'], ['Sales Operations Manager', 'Operations Manager'], ['Regional Sales Manager', 'Sales Manager']]) out(/longer title/, `<h3>Ann Lee</h3><p>${full}</p>`, 'Ann Lee', cut, `Ann Lee ${full}`);
  out(/longer title/, '<p>Deputy CFO Ann Lee spoke.</p>', 'Ann Lee', 'CFO', 'CFO Ann Lee');
});
test('a title with its end cut off is another title', () => {
  for (const [full, cut] of [['Vice President of Sales', 'Vice President'], ['Director of Sales Operations', 'Director of Sales'], ['Chief Executive Officer, Canada', 'Chief Executive Officer'], ['CFO Emeritus', 'CFO'], ['Vice President, Fleet', 'Vice President']]) out(/longer title/, `<p>Ann Lee, ${full}</p>`, 'Ann Lee', cut, `Ann Lee, ${cut}`);
});
test('somebody else\'s office is not their title', () => {
  for (const s of ['Ann Lee, Executive Assistant, Office of the CFO', 'Ann Lee, Assistant to the CFO', 'Ann Lee, advisor to the CFO', 'Ann Lee, Executive Assistant to our CFO']) out(/somebody else|longer title/, `<p>${s}</p>`, 'Ann Lee', 'CFO', s);
});
test('a title that belongs to another person, even one the model never named', () => {
  out(/belongs to/, '<p>Ann Lee and CTO Ray Poe led it.</p>', 'Ann Lee', 'CTO', 'Ann Lee and CTO Ray Poe'); out(/belongs to/, '<p>Ann Lee thanked CTO Ray Poe.</p>', 'Ann Lee', 'CTO', 'Ann Lee thanked CTO'); out(/belongs to/, '<p>Ann Lee, Ray Poe, CTO</p>', 'Ann Lee', 'CTO', 'Ann Lee, Ray Poe, CTO'); out(/belongs? /, '<p>Ann Lee and the CTO met.</p>', 'Ann Lee', 'CTO', 'Ann Lee and the CTO');
});
test('whole titles still get in', () => {
  for (const [s, t, q] of [['Ann Lee, 44, was promoted to CFO in 2025.', 'CFO'], ['Our new CFO Ann Lee spoke.', 'CFO', 'CFO Ann Lee'], ['Acorn Mills CFO Ann Lee spoke.', 'CFO', 'CFO Ann Lee'], ['Ann Lee has taken the reins as CFO at Acorn Mills.', 'CFO'], ['Ann Lee joined Acorn Mills from Birch Foods in 2023 as CFO.', 'CFO'], ['Ann Lee, founder and CEO', 'CEO'], ['Ann Lee, CFO, Acorn Mills', 'CFO'], ['Ann Lee, CFO of Acorn Mills', 'CFO'], ['Ann Lee, CFO, New York', 'CFO'], ['Ann Lee, Head of Sales for North America', 'Head of Sales for North America'], ['Ann Lee CFO Leeds', 'CFO'], ['Acorn Mills has named Ann Lee CFO.', 'CFO']]) ok(`<p>${s}</p>`, 'Ann Lee', t, q ?? s.slice(s.indexOf('Ann Lee'), s.lastIndexOf(t) + t.length));
  ok('<h3>Ann Lee</h3><p>CFO</p><p>Read More</p><h3>Ray Poe</h3><p>CTO</p>', 'Ann Lee', 'CFO', 'Ann Lee CFO'); ok('<p>Ann Lee</p><p>CFO</p><p>Ray Poe</p><p>Chief Technology Officer</p>', 'Ann Lee', 'CFO', 'Ann Lee CFO');
});
test('the company\'s name with extra words is another company', () => {
  const news = '<p>October 1, 2026</p>';
  for (const s of ['Ann Lee, CFO, Acorn Mills Retail Solutions', 'Ann Lee, CFO at Acorn Mills Nordic', 'Ann Lee, CFO, Acorn Mills Ohio']) { out(/puts them at Acorn Mills/, `${news}<p>${s}</p>`, 'Ann Lee', 'CFO', 'Ann Lee, CFO', N); out(/puts them at Acorn Mills/, `<p>${s}</p>`, 'Ann Lee', 'CFO', 'Ann Lee, CFO'); }
  out(/listed under Acorn Mills Nordic/, '<h2>Acorn Mills Nordic</h2><h3>Ann Lee</h3><p>CFO</p>', 'Ann Lee', 'CFO', 'Ann Lee CFO');
  for (const h of ['Acorn Mills', 'Acorn Mills Leadership', 'Acorn Mills Executive Team', 'Acorn Mills Names CFO', 'Acorn Mills Announces New Leaders']) ok(`<h2>${h}</h2><h3>Ann Lee</h3><p>CFO</p>`, 'Ann Lee', 'CFO', 'Ann Lee CFO');
});
test('unless the company\'s own page says the longer name is the same company', () => ok('<p>Acorn Mills Ohio is the legal name of Acorn Mills.</p><p>Ann Lee, CFO, Acorn Mills Ohio</p>', 'Ann Lee', 'CFO', 'Ann Lee, CFO'));
test('a sister company that hires someone keeps them', () => out(/Tilia Pay/, '<p>October 1, 2026</p><p>Tilia Pay, an Acorn Mills company, has hired Ann Lee as CFO.</p>', 'Ann Lee', 'CFO', 'hired Ann Lee as CFO', N));
test('any other employer beside the person is a refusal', () => {
  out(/Birch Foods/, '<p>Ann Lee, CFO, Birch Foods</p>', 'Ann Lee', 'CFO', 'Ann Lee, CFO'); out(/Birch Foods/, '<p>Ann Lee, CFO for Birch Foods, joins us.</p>', 'Ann Lee', 'CFO', 'Ann Lee, CFO');
  out(/Birch Foods/, '<blockquote>Good flour.</blockquote><p>Ann Lee</p><p>CFO</p><p>Birch Foods</p><p>We ship in two days.</p>', 'Ann Lee', 'CFO', 'Ann Lee CFO'); out(/Advisory Board/, '<h2>Advisory Board</h2><h3>Ann Lee</h3><p>CFO</p>', 'Ann Lee', 'CFO', 'Ann Lee CFO');
  out(/host/, '<p>May 1, 2026</p><p>Ann Lee, CFO, with Acorn Mills as host.</p>', 'Ann Lee', 'CFO', 'Ann Lee, CFO', N);
});
test('an employer in front of the title, or a customer of ours, is another employer', () => { out(/Birch Foods/, '<p>May 1, 2026</p><p>Birch Foods CFO Ann Lee praised Acorn Mills.</p>', 'Ann Lee', 'CFO', 'CFO Ann Lee', N); out(/customer/, '<p>Ann Lee, CFO at our customer Birch, said so.</p>', 'Ann Lee', 'CFO', 'Ann Lee, CFO'); });
test('a person\'s own name after the title is not an employer', () => { ok('<p>As CFO, Ann Lee leads finance.</p>', 'Ann Lee', 'CFO', 'As CFO, Ann Lee'); ok('<p>Our CFO Ann Lee leads finance.</p>', 'Ann Lee', 'CFO', 'CFO Ann Lee'); });
