// What a page says about someone going. Each answer is 'left' or 'unsure', with the words that say it.
import { findAll, sentences } from '../research/text.mjs';
import { blockAt, headingsOver } from '../research/page.mjs';
import { CAP } from './company.mjs';
import { TITLE_WORD } from './words.mjs';

const SIDE = /\b(board|advis\w+|trustees?|council|committee|panel|podcast|webinar|speakers?|stage|conference|summit)\b/i;
const BIO = /\b(before|prior to|earlier|began|start(?:ed|ing) (?:his|her|their) career|after (?:working|serving|leaving|stints?|roles?)|spent|years? ago|where (?:he|she|they)|originally)\b/i;
const NOW_HERE = /\b(is now|now (?:serves|leads|runs|heads)|has been (?:promoted|named|appointed)|was (?:promoted|named|appointed)|promoted|becomes|became|takes over as|steps into|current(?:ly)?)\b/i;
const FORMER = /\b(former|formerly|ex|past|previous|previously|outgoing|onetime|one-time|retired|departing|departed)[- ]/gi;
const GO = /\b(left|leaves|leaving|departed|departs|departing|stepped down|steps down|stepping down|resigned|resigns|retired|retires|retiring|exited|parted ways|no longer (?:works|with|at|serves|holds))\b/i;

// The first company-like name in a stretch of words that is not ours and not just a title.
function otherCompany(text) {
  for (const m of text.matchAll(new RegExp(CAP, 'gu'))) {
    const rest = m[0].split(' ').filter((w) => !TITLE_WORD.test(w.replace(/[.,']+$/, '')));
    if (rest.length && !/^(?:January|February|March|April|May|June|July|August|September|October|November|December|He|She|They|The|In|On|After|Before|I|We|Our|It)$/.test(rest[0])) return m[0].replace(/(?:'s|[.'])+$/, '');
  }
  return '';
}

function judge(raw, others, ctx) {
  const { pageHasUs, near, thisYear, pageYear } = ctx;
  const s = raw; const i = s.indexOf('§'); const before = s.slice(0, i); const after = s.slice(i + 1);
  const us = s.includes('¤'); const usNear = us || near.includes('¤');
  const has = (t) => others.some((o) => findAll(t, o).length);
  const left = (why) => ({ kind: 'left', why }); const unsure = (why) => ({ kind: 'unsure', why });

  // "§ joined Other as ..."
  let move = after.match(new RegExp(`^(.{0,110}?)\\b(joined|joins|joining|moved to|moves to|moving to|hired by|headed to|now (?:at|with)|new role at|starts at|started at|left for|(?:is|as|now|named|appointed|becomes|became|hired)\\b[^.]{0,70}? (?:at|of|with|by)) (?:the )?(${CAP}|¤)`, 'u'));
  // "§ has joined as GM of Software Solutions": that is a team, not a new employer. A company named after it still counts.
  if (move && !move[3].startsWith('¤') && /\b(?:head|gm|general manager|vp|vice president|director|manager|lead|leader) of$/i.test(`${move[1]}${move[2]}`)) {
    const next = after.slice(move[0].length).match(new RegExp(`^([^.;]{0,60}?) (?:at|with) (?:the )?(${CAP}|¤)`, 'u'));
    if (next && !has(next[1])) move = [move[0] + next[0], move[1], `${move[2]} ${move[3]}${next[1]}`, next[2]]; else if (usNear && !/\bformer(?:ly)?\b[^,]*¤/i.test(move[1])) move = null;
  }
  if (move && !has(move[1])) {
    const target = move[3]; const lead = move[1] + move[2];
    if (target.startsWith('¤')) { // an arrival, unless the words before it are about going
      if (/joined|joins|joining|moved|moves|moving|hired|headed|named|appointed|becomes|became|start/.test(lead) && !GO.test(before) && !GO.test(lead) && !/\b(former|formerly|ex)\b/i.test(lead)) return null;
    } else {
      const real = otherCompany(`${target}`);
      const year = s.match(/\b(?:19|20)\d\d\b/g)?.map(Number).sort().at(-1);
      const side = SIDE.test(lead) || SIDE.test(after.slice(move[0].length, move[0].length + 30));
      const old = BIO.test(before) || BIO.test(lead) || (year && year < pageYear - 1) || /\bas\b.*\b(former|previous)/i.test(lead) || (/\b(former|formerly|previously|served|ex)\b|\bwas (?!named|appointed|hired|promoted)/i.test(lead) && !/\bformer(?:ly)?\b[^,]*¤/i.test(lead));
      if (real && !side && !old && /joined|joins|joining|moved|moves|moving|hired|headed|now|new role|start|left for|named|appointed|becomes|became/.test(lead)) return usNear ? left(`a page says they went to ${real}`) : unsure(`a page puts them at ${real}`);
    }
  }
  // "§ has left", "§ is retiring"
  const go = after.match(GO);
  if (go && go.index <= 90) {
    const between = after.slice(0, go.index); const then = after.slice(go.index + go[0].length, go.index + go[0].length + 60);
    const caption = /\b(?:from|pictured|far|top|bottom|at)\s*$|\($/i.test(between) || /^\s*(?:\)|:|and right)/.test(then);
    const someoneElse = has(between) || /\b(replac\w+|succeed\w*|took over|takes over|when|whose|after|since|that|said)\b/i.test(between);
    const gone = then.match(new RegExp(`^ (?:the )?(${CAP})`, 'u'));
    if (!caption && !someoneElse && !(gone && otherCompany(gone[1]) && !gone[1].includes('¤'))) {
      if (/\b(remains?|continues?|stays?|staying|will stay)\b/i.test(s)) return unsure('a page says they gave up one job and kept another');
      if (/\b(will|plans? to|is|are|intends? to|to)\s*(?:be\s*)?$/i.test(between) && /ing$|^retire$|^leave$/i.test(go[0])) return unsure('a page says they are leaving');
      return usNear || pageHasUs ? left(`a page says they ${/^no longer/i.test(go[0]) ? 'are no longer there' : 'left'}`) : unsure('a page says they left a job');
    }
  }
  if (/\b(will|plans? to|intends? to) (?:retire|leave|step down|depart|resign)\b/i.test(after.slice(0, 100)) && !has(after.slice(0, 60))) return unsure('a page says they are leaving');
  // "former CFO §" and "§, former CFO of ¤"
  for (const [text, isBefore] of [[before, true], [after, false]]) {
    for (const f of text.matchAll(FORMER)) {
      let seg = text.slice(f.index + f[0].length);
      if (isBefore ? seg.length > 90 || /[;:]/.test(seg) : f.index > 60) continue;
      if (!isBefore) { if (has(text.slice(0, f.index)) || /\b(replac\w+|succeed\w*|with|reports? to|worked)\b/i.test(text.slice(0, f.index))) continue; seg = seg.split(/[,;.]| and (?:is|now|has)\b| who\b/)[0]; }
      if (has(seg)) continue;
      const word = f[1].toLowerCase(); const ours = seg.includes('¤');
      const elsewhere = otherCompany(seg.replace(/¤/g, ' '));
      const soft = /previous|past/.test(word); // "previously led sales" is a life story, not a departure
      if (elsewhere && !ours) continue;
      if (!ours && (soft || !/\b(chief|c[a-z]{1,3}o|president|vp|director|head|manager|counsel|controller|lead|officer|employee|executive)\b/i.test(seg))) continue;
      if (NOW_HERE.test(isBefore ? after : text.slice(f.index)) || (!isBefore && NOW_HERE.test(text.slice(0, f.index)))) continue; // promoted, and any new employer was caught above
      if (near.includes('§') && NOW_HERE.test(near)) continue; // "§ was promoted to CRO. She was formerly VP Sales."
      return usNear || pageHasUs ? left(`a page calls them ${/^(?:ex|former|outgoing|retired|onetime|one-time|departed|departing)$/.test(word) ? word : 'former'}`) : unsure('a page calls them former');
    }
  }
  // "§, CFO (2019-2023)", "§ served as CFO until March 2024"
  const span = after.match(/^(.{0,90}?)\b(?:(?:19|20)\d\d (?:-|to|until|through) |(?:19|20)\d\d-|until (?:\p{L}+ )?|through (?:\p{L}+ )?)((?:19|20)\d\d)\b/u);
  if (span && !has(span[1]) && !otherCompany(span[1].replace(/¤/g, ' ')) && (us || pageHasUs)) {
    const end = Number(span[2]);
    if (end < thisYear) return left(`a page says the job ended in ${end}`);
    if (end === thisYear) return unsure(`a page says the job ends in ${end}`);
  }
  return null;
}

/** Everything one page says about `variants` (spellings of one name) leaving `company`. */
export function leavingSigns(page, variants, company, others, { today }) {
  const out = []; const thisYear = Number(today.slice(0, 4)); const pageYear = Number((page.published ?? today).slice(0, 4));
  const spots = variants.flatMap((v) => findAll(page.flat, v)).sort((a, b) => a.start - b.start);
  const seen = new Set();
  for (const spot of spots) {
    const k = blockAt(page, spot.start); const block = page.blocks[k]; if (!block) continue;
    const under = headingsOver(page, spot.start).find((h) => /\b(former|past|alumni|in memoriam|previous)\b.{0,30}\b(leaders?|leadership|team|employees?|staff|executives?|members|officers)\b|^alumni$|^in memoriam$/i.test(h));
    if (under) { out.push({ kind: 'left', why: `they are listed under "${under}"`, at: spot, words: page.flat.slice(spot.start, Math.min(block.end + 120, page.flat.length)).slice(0, 200) }); continue; }
    let from = block.start; let to = block.end;
    if (block.text.length < 60) { // a card: the name on one line, the rest on the next
      for (let j = k + 1; j <= k + 2 && page.blocks[j] && page.blocks[j].text.length < 200; j++) { if (others.some((o) => findAll(page.blocks[j].text, o).length)) break; to = page.blocks[j].end; }
    }
    const text = page.flat.slice(from, to); const list = sentences(text);
    const card = block.text.length < 60; const own = list.findIndex((s) => spot.start - from >= s.start && spot.start - from < s.end);
    const use = card ? { start: 0, end: text.length, text } : list[own]; if (!use) continue;
    const key = `${from + use.start}`; if (seen.has(key)) continue; seen.add(key);
    const mark = (t) => { let r = t; for (const v of [...variants].sort((a, b) => b.length - a.length)) for (const x of findAll(r, v).reverse()) r = `${r.slice(0, x.start)}§${r.slice(x.end)}`; for (const x of company.find(r).reverse()) r = `${r.slice(0, x.start)}¤${r.slice(x.end)}`; return r; };
    const marked = mark(use.text); if (!marked.includes('§')) continue;
    const near = card ? '' : mark([list[own - 1]?.text, list[own + 1]?.text].filter(Boolean).join(' '));
    const said = judge(marked, others, { pageHasUs: page.own || company.in(page.flat), near, thisYear, pageYear });
    if (said) { out.push({ ...said, at: spot, words: use.text.slice(0, 400) }); continue; }
    // "Dana Reyes was our CFO. She has since joined Other." The next sentence can carry it.
    const follow = !card && list[own + 1]?.text;
    if (follow && /^(?:He|She|They|Mr\.|Ms\.|Mx\.)\b/.test(follow) && !others.some((o) => findAll(use.text, o).length)) {
      const said2 = judge(mark(follow.replace(/^(?:He|She|They)\b/, '§')), others, { pageHasUs: page.own || company.in(page.flat), near: marked, thisYear, pageYear });
      if (said2) out.push({ ...said2, at: spot, words: `${use.text} ${follow}`.slice(0, 400) });
    }
  }
  return out;
}
