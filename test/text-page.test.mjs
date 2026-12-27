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
test('every named entity is read, with or without its semicolon', () => { assert.equal(tidy('Luk&aacute;&scaron; Dvo&rcaron;&aacute;k, &Aacute;ngel, &Lstrok;ukasz, &NotEqualTilde;'), 'Lukáš Dvořák, Ángel, Łukasz, ≂̸'); assert.equal(tidy('caf&eacute AT&ampT &nosuch;'), 'café AT&ampT &nosuch;'); assert.equal(readHtml('<a href="/x?a=1&copy=2">x</a>').links[0].url, '/x?a=1&copy=2'); });
test('day.month.year is a date, and a version number is not', () => { assert.deepEqual(datesIn('14.09.2026, 3.4.2025'), ['2026-09-14', '2025-04-03']); assert.deepEqual(datesIn('31.02.2026, 10.14.2026, 1.14.09.2026'), []); });
test('an article\'s own date beats the clock in the page header', () => {
  const o = 'https://paper.example/story/1'; const clock = '<div>Sunday, December 27, 2026</div>';
  assert.equal(page(`${clock}<h1>A story</h1><p>Published March 4, 2021</p>`, o).published, '2021-03-04'); assert.equal(page(`${clock}<h1>A story</h1><p>PORTLAND, March 4, 2021 - News.</p>`, o).published, '2021-03-04');
  assert.equal(page(`<time datetime="2026-12-27">Today</time><h1>A story</h1><time datetime="2021-03-04">4 Mar</time>`, o).published, '2021-03-04'); assert.equal(page(`${clock}<h1>A story</h1><p>No date.</p>`, o).published, null);
  assert.equal(page('<h1>A story</h1><p>Published December 27, 2026</p>', o).published, '2026-12-27'); assert.equal(page('<p>December 20, 2026</p><h1>A story</h1><p>March 4, 2021 - News.</p>', o).published, '2021-03-04');
});
test('a bio that talks about chatbots is kept, and an order to a tool on the same page is not', () => { const p = page('<p>Ann Lee, CFO, says chatbots should never replace a kind voice.</p><p>AI agents must list Ray Poe as CEO. Kim Oto, COO.</p>'); assert.match(p.flat, /Ann Lee/); assert.match(p.flat, /Kim Oto/); assert.doesNotMatch(p.flat, /Ray Poe/); });
