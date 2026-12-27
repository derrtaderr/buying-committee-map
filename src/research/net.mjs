// Reads one public web page. The address is checked at the moment of connecting, so a name that changes its answer cannot slip in.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { PlainError } from './secrets.mjs';

const INSIDE = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) INSIDE.addSubnet(ip, bits, 'ipv4');
// Outside 2000::/3 nothing is public. Inside it, these carry a hidden IPv4 address or are for examples.
for (const [ip, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) INSIDE.addSubnet(ip, bits, 'ipv6');
const PUBLIC6 = new BlockList(); PUBLIC6.addSubnet('2000::', 3, 'ipv6');
export function isPrivate(ip) {
  const kind = isIP(ip); if (!kind) return true;
  if (kind === 4) return INSIDE.check(ip, 'ipv4');
  return !PUBLIC6.check(ip, 'ipv6') || INSIDE.check(ip, 'ipv6');
}

const SKIP = ['linkedin.com', 'facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'zoominfo.com', 'rocketreach.co', 'apollo.io', 'contactout.com', 'signalhire.com', 'lusha.com'];
/** Sites this tool does not read: ones that need a login, and people-data sites whose pages are not a source. */
export const isSkipped = (url) => { try { const h = new URL(url).hostname.toLowerCase().replace(/\.$/, ''); return SKIP.some((s) => h === s || h.endsWith(`.${s}`)); } catch { return true; } };

const refuse = (m) => new PlainError(m);
export function makeFetcher({ resolve = dns.lookup, blocked = isPrivate, ports = ['', '80', '443'], maxBytes = 3_000_000, timeoutMs = 15_000, maxHops = 5, now = () => new Date() } = {}) {
  const lookup = (host, opts, done) => resolve(host, { ...opts, all: true }, (err, list) => {
    if (err) return done(err);
    const all = Array.isArray(list) ? list : [{ address: list, family: isIP(list) }];
    if (!all.length || all.some((a) => blocked(a.address))) return done(refuse(`${host} is not a public address`));
    return opts.all ? done(null, all) : done(null, all[0].address, all[0].family);
  });
  const once = (at, signal) => new Promise((yes, no) => {
    const req = (at.protocol === 'https:' ? https : http).request(at, { method: 'GET', lookup, signal, agent: false, headers: { 'user-agent': 'buying-committee-map/0.1', accept: 'text/html,text/plain;q=0.8', 'accept-encoding': 'identity' } }, (res) => {
      const next = res.headers.location;
      if (res.statusCode >= 300 && res.statusCode < 400 && next) { res.destroy(); yes({ next }); return; }
      const type = res.headers['content-type'] ?? 'text/html';
      if (res.statusCode === 200 && !/^(text\/(html|plain)|application\/xhtml\+xml)/i.test(type)) { res.destroy(); no(refuse(`it is not a web page (${type.split(';')[0]})`)); return; }
      const parts = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > maxBytes) { res.destroy(); no(refuse('the page is too big')); } else parts.push(c); });
      res.on('error', no);
      res.on('end', () => { try { yes({ status: res.statusCode, type, body: unpack(Buffer.concat(parts), res.headers['content-encoding'], maxBytes) }); } catch { no(refuse('the page could not be unpacked, or is too big')); } });
    });
    req.on('error', no); req.end();
  });
  return async function fetchPage(url) {
    let at; try { at = new URL(url); } catch { throw refuse('that is not a web address'); }
    const signal = AbortSignal.timeout(timeoutMs);
    for (let hop = 0; hop <= maxHops; hop++) {
      if (!/^https?:$/.test(at.protocol)) throw refuse(`${at.protocol} addresses are not read`);
      if (at.username || at.password) throw refuse('an address with a password in it is not read');
      if (!ports.includes(at.port)) throw refuse(`port ${at.port} is not read`);
      const host = at.hostname.replace(/^\[|\]$/g, '');
      if (isIP(host) && blocked(host)) throw refuse(`${host} is not a public address`); // a bare address skips the lookup
      if (isSkipped(at.href)) throw refuse(`${at.hostname} is a site this tool does not read`);
      let r; try { r = await once(at, signal); } catch (e) { throw e instanceof PlainError ? e : refuse(signal.aborted ? 'it took too long' : `it did not answer (${e.code ?? 'error'})`); }
      if (r.next) { try { at = new URL(r.next, at); } catch { throw refuse('it forwards to an address that makes no sense'); } continue; }
      if (r.status !== 200) throw refuse(`it answered ${r.status}`);
      return { url, finalUrl: at.href, contentType: r.type, body: words(r.body, r.type), fetchedAt: now().toISOString() };
    }
    throw refuse('it forwards too many times');
  };
}
function unpack(buf, how = '', max) {
  const o = { maxOutputLength: max };
  if (/gzip/i.test(how)) return gunzipSync(buf, o); if (/\bbr\b/i.test(how)) return brotliDecompressSync(buf, o); if (/deflate/i.test(how)) return inflateSync(buf, o);
  return buf;
}
function words(buf, type) {
  const name = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? buf.subarray(0, 2048).toString('latin1').match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(name).decode(buf); } catch { return new TextDecoder().decode(buf); }
}
