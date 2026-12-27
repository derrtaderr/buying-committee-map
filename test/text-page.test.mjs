import test from 'node:test';
import assert from 'node:assert/strict';
import { findAll, holds, readHtml, sentences, tidy } from '../src/research/text.mjs';
import { datesIn, focus, makePage } from '../src/research/page.mjs';
const page = (body, url = 'https://acorn.example/team', more = {}) => makePage({ url, body, contentType: 'text/html', fetchedAt: '2026-12-27T09:00:00Z', ...more }, { domain: 'acorn.example', today: '2026-12-27' });

test('entities, odd spaces, quotes and dashes all come out one way', () => assert.equal(tidy('Siobh&aacute;n\u00a0O&#8217;Dwyer &#x2014; VP &amp;  Head , Ops\u200b'), "Siobhán O'Dwyer - VP & Head, Ops"));
test('a name inside a longer word does not count', () => { assert.ok(!holds('Joann Leeds', 'Ann Lee')); assert.ok(holds('ANN LEE, CFO', 'Ann Lee')); assert.equal(findAll('Ann Lee and Ann Lee', 'Ann Lee').length, 2); });
test('hidden text, comments, scripts and nested hidden parts are left out', () => {
  const t = readHtml('<title>T</title><div hidden><div>one</div>two</div><p style="display: none">three</p><!-- four --><script>"<p>five</p>"</script><div aria-hidden="true"><div>six</div></div><p>seen</p><style>p{}</style>').blocks.map((b) => b.text);
  assert.deepEqual(t, ['seen']);
});
test('a script that never closes cannot leak its text', () => assert.deepEqual(readHtml('<p>a</p><script>Ann Lee, CEO').blocks.map((b) => b.text), ['a']));
test('a tag in the middle of a name does not split it, and two spans do not join', () => { assert.equal(readHtml('<p>J<b>ane</b> Roe</p>').blocks[0].text, 'Jane Roe'); assert.equal(readHtml('<p><span>Jane Roe</span><span>CFO</span></p>').blocks[0].text, 'Jane Roe CFO'); });
test('sentences survive initials and short forms', () => assert.equal(sentences('Dr. A. Ruiz of Acorn Inc. spoke. She left.').length, 2));
test('dates in words, and none from an unclear 03/04/2026', () => { assert.deepEqual(datesIn('March 3, 2026 and 4 Apr 2025, 2024-05-06, June 2023'), ['2026-03-03', '2025-04-04', '2024-05-06', '2023-06-01']); assert.deepEqual(datesIn('03/04/2026, February 31, 2026'), []); });
test('a news page is dated by its own date, never by a coming event', () => {
  assert.equal(page('<p>May 2, 2026</p><p>x</p>', 'https://acorn.example/news/x').published, '2026-05-02');
  assert.equal(page('<p>Join us June 9, 2027</p>', 'https://other.example/x').published, null);
});
test('a team page has no date unless it states one', () => { assert.equal(page('<p>Founded May 2, 1999</p>').published, null); assert.equal(page('<p>Last updated: May 2, 2024</p>').published, '2024-05-02'); });
test('a lookalike domain is not the company\'s own', () => { assert.ok(!page('x', 'https://notacorn.example/').own); assert.ok(!page('x', 'https://acorn.example.evil.example/').own); assert.ok(page('x', 'https://www.acorn.example/').own); });
test('a page that forwards elsewhere is judged by where it ended', () => assert.ok(!page('x', 'https://acorn.example/', { finalUrl: 'https://buyer.example/' }).own));
test('long pages are cut to the parts about people', () => { const p = page(`${'<p>filler words here</p>'.repeat(3000)}<p>Ann Lee, Chief Legal Officer</p>`); const f = focus(p, 5000); assert.ok(f.length <= 5100); assert.match(f, /Ann Lee/); });
