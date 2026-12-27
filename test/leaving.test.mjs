import test from 'node:test';
import assert from 'node:assert/strict';
import { leavingSigns } from '../src/checks/leaving.mjs';
import { makeCompany } from '../src/checks/company.mjs';
import { makePage } from '../src/research/page.mjs';

const today = '2026-12-27'; const company = makeCompany('Acorn Mills', 'acorn.example');
const read = (html, url = 'https://trade.example/story', name = 'Dana Reyes', others = ['Ravi Shah']) => {
  const page = makePage({ url, body: html, contentType: 'text/html', fetchedAt: `${today}T09:00:00Z` }, { domain: 'acorn.example', today });
  return leavingSigns(page, [name], company, others, { today }).map((s) => s.kind)[0] ?? 'nothing';
};
const LEFT = [
  'Dana Reyes, former CFO of Acorn Mills, spoke next.', 'Former Acorn Mills CFO Dana Reyes spoke next.', 'Dana Reyes has left Acorn Mills.', 'Dana Reyes left Acorn Mills in May.',
  'Dana Reyes, CFO at Acorn Mills, resigned on Monday.', 'Dana Reyes, who ran finance at Acorn Mills, has joined Birch Foods as CFO.', 'Acorn Mills finance chief Dana Reyes joins Birch Foods.',
  'Birch Foods grew. Dana Reyes was named CFO of Birch Foods. She came from Acorn Mills.', 'Dana Reyes no longer works at Acorn Mills.', 'Dana Reyes stepped down as CFO of Acorn Mills.',
  'Dana Reyes, ex-CFO of Acorn Mills, agrees.', 'Dana Reyes, CFO, Acorn Mills (2019-2023)', 'Dana Reyes served as CFO of Acorn Mills until March 2024.', 'Dana Reyes was CFO of Acorn Mills. She has since joined Birch Foods.',
  'Acorn Mills said Ravi Shah will replace Dana Reyes, who has left.', 'Dana Reyes, formerly of Acorn Mills, is now at Birch Foods.', 'Dana Reyes, now with Birch Foods, was CFO at Acorn Mills.',
];
const STAYED = [
  'Dana Reyes joined Acorn Mills as CFO.', 'Dana Reyes, formerly of Birch Foods, is CFO of Acorn Mills.', 'Former Birch Foods CFO Dana Reyes has joined Acorn Mills.', 'Before Acorn Mills, Dana Reyes joined Birch Foods as an analyst.',
  'Dana Reyes left Birch Foods to join Acorn Mills.', 'Dana Reyes, CFO of Acorn Mills, replaced Ravi Shah, who left.', 'Dana Reyes became CFO of Acorn Mills after Ravi Shah left.', 'Dana Reyes, formerly VP Finance, is now CFO of Acorn Mills.',
  'Dana Reyes joined the board of Birch Foods and is CFO of Acorn Mills.', 'Dana Reyes (left) and Ravi Shah of Acorn Mills.', 'Dana Reyes, CFO of Acorn Mills since 2019.', 'Dana Reyes, CFO (2019-present), Acorn Mills', 'Dana Reyes, CFO of Acorn Mills, spoke at Birch Summit.',
  'Dana Reyes, CFO of Acorn Mills, said the plant left its old site.', 'Dana Reyes previously led finance teams for ten years. She is CFO of Acorn Mills.', 'Dana Reyes, CFO of Acorn Mills, joined Ravi Shah on stage.',
];
for (const s of LEFT) test(`left: ${s}`, () => assert.equal(read(`<p>${s}</p>`), 'left'));
for (const s of STAYED) test(`not left: ${s}`, () => assert.equal(read(`<p>${s}</p>`), 'nothing'));
for (const s of ['Dana Reyes will retire in March.', 'Dana Reyes, CFO of Acorn Mills, is leaving in June.', 'Dana Reyes stepped down as chair of Acorn Mills but remains CFO.', 'Dana Reyes plans to step down next year.']) test(`check: ${s}`, () => assert.equal(read(`<p>Acorn Mills news.</p><p>${s}</p>`), 'unsure'));
test('a page that never names the company is not proof of leaving it', () => assert.equal(read('<p>Dana Reyes has joined Birch Foods.</p>'), 'unsure'));
test('a card with the word on the next line', () => assert.equal(read('<h3>Dana Reyes</h3><p>Former CFO</p><p>Acorn Mills</p>'), 'left'));
test('the next card\'s word is not theirs', () => assert.equal(read('<p>Acorn Mills</p><h3>Dana Reyes</h3><p>CFO</p><h3>Ravi Shah</h3><p>Former COO</p>'), 'nothing'));
test('a heading that says they are former', () => assert.equal(read('<h2>Former leadership</h2><h3>Dana Reyes</h3><p>CFO</p>', 'https://acorn.example/history'), 'left'));
