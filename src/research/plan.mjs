// Where to look: the company's own pages first, since they are free to read, then searches for news.
import { findAll } from './text.mjs';
import { hostOf, within } from './page.mjs';

export const GUESSES = ['/leadership', '/team', '/about', '/about-us', '/about/leadership', '/company', '/company/leadership', '/our-team', '/management'];
const TEAM = /\b(leadership|team|management|executives?|who we are|our people|people|officers|board and management)\b/i;
const ABOUT = /\b(about|company|our story|governance)\b/i;
const NEWS = /\b(news|newsroom|press|blog|media)\b/i;
const MOVES = /\b(appoints?|appointed|names|named|hires?|joins?|welcomes?|promotes?|promoted|steps? down|departs?|departure|leaves|retires?|retirement|new (?:chief|vp|head|director|president)|chief|succession)\b/i;
export function rankLink(l) {
  const path = (() => { try { return new URL(l.url).pathname.replace(/[-_/]/g, ' '); } catch { return ''; } })(); const words = `${l.text} ${path}`;
  if (/\.(pdf|jpe?g|png|zip|mp4|docx?|xlsx?|ics|svg)$/i.test(l.url) || /\b(login|sign in|cart|privacy|terms|careers?|jobs?)\b/i.test(words)) return 0;
  return TEAM.test(words) ? 5 : MOVES.test(words) ? 4 : ABOUT.test(words) ? 3 : NEWS.test(words) ? 2 : 0;
}
export const ownLinks = (page, domain) => page.links.filter((l) => /^https?:/.test(l.url) && within(hostOf(l.url), domain)).map((l) => ({ ...l, rank: rankLink(l) })).filter((l) => l.rank).sort((a, b) => b.rank - a.rank);

export function queries({ company, selling, today, departments }) {
  const year = today.slice(0, 4); const name = `"${company.name}"`; const team = departments.join(' ') || selling;
  return [
    `${name} leadership team executives ${company.domain}`,
    `${name} appoints OR names OR promotes ${team} ${year}`,
    `${name} ${team} director OR head OR VP speaker conference ${year}`,
    `${name} former executive leaves OR joins new company ${year}`,
    `${name} chief financial officer OR general counsel OR security OR procurement`,
  ];
}
/** Search results worth reading: ones that name the company come first. */
export const orderHits = (hits, company) => hits.map((h, i) => ({ ...h, i, score: (within(hostOf(h.url), company.domain) ? 2 : 0) + (findAll(h.title, company.bare).length ? 1 : 0) + (MOVES.test(h.title) ? 1 : 0) })).sort((a, b) => b.score - a.score || a.i - b.i);
