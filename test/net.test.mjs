import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { isPrivate, isSkipped, makeFetcher } from '../src/research/net.mjs';

test('private, loopback, link-local and disguised addresses are inside', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '224.0.0.1', 'nonsense']) assert.ok(isPrivate(ip), ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.ok(!isPrivate(ip), ip);
});
test('addresses that are refused before anything is sent', async () => {
  const get = makeFetcher({ resolve: () => { throw new Error('should not look up'); } });
  for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://169.254.169.254/latest/meta-data']) await assert.rejects(get(u), /not a public address/, u);
  await assert.rejects(get('file:///etc/passwd'), /not read/); await assert.rejects(get('http://a:b@acorn.example/'), /password/); await assert.rejects(get('http://acorn.example:22/'), /port 22/); await assert.rejects(get('https://www.linkedin.com/in/x'), /does not read/);
  assert.ok(isSkipped('https://uk.linkedin.com/in/a')); assert.ok(!isSkipped('https://notlinkedin.com/'));
});
test('a name that points inside is refused, even when one of its addresses is public', async () => {
  const to = (...l) => (h, o, done) => done(null, l.map((address) => ({ address, family: 4 })));
  await assert.rejects(makeFetcher({ resolve: to('10.0.0.5') })('http://acorn.example/'), /not a public address/);
  await assert.rejects(makeFetcher({ resolve: to('8.8.8.8', '127.0.0.1') })('http://acorn.example/'), /not a public address/);
});
test('real requests: forwards, size, time, kind and packing', async (t) => {
  const hits = [];
  const server = http.createServer((q, s) => {
    hits.push(q.url); const html = { 'content-type': 'text/html' };
    if (q.url === '/ok') s.writeHead(200, html).end('<p>caf\u00e9</p>'); else if (q.url === '/hop') s.writeHead(302, { location: '/ok' }).end();
    else if (q.url === '/inside') s.writeHead(302, { location: 'http://10.0.0.1/secret' }).end(); else if (q.url === '/inside-name') s.writeHead(302, { location: `http://inner.example:${server.address().port}/ok` }).end();
    else if (q.url === '/loop') s.writeHead(302, { location: '/loop' }).end(); else if (q.url === '/big') s.writeHead(200, html).end('x'.repeat(5000)); else if (q.url === '/bomb') s.writeHead(200, { ...html, 'content-encoding': 'gzip' }).end(gzipSync('x'.repeat(100000)));
    else if (q.url === '/gz') s.writeHead(200, { ...html, 'content-encoding': 'gzip' }).end(gzipSync('hello')); else if (q.url === '/pdf') s.writeHead(200, { 'content-type': 'application/pdf' }).end('x'); else if (q.url === '/slow') { s.writeHead(200, html); s.write('a'); } else s.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => { server.closeAllConnections(); server.close(); });
  const port = String(server.address().port); const base = `http://acorn.example:${port}`;
  // For this test the local server stands in for a public one. inner.example resolves to a really private address.
  const get = makeFetcher({ ports: [port, ''], maxBytes: 2000, timeoutMs: 400, blocked: (ip) => ip !== '127.0.0.1' && isPrivate(ip), resolve: (h, o, done) => done(null, [{ address: h === 'inner.example' ? '192.168.0.9' : '127.0.0.1', family: 4 }]) });
  const ok = await get(`${base}/hop`); assert.equal(ok.body, '<p>café</p>'); assert.equal(ok.finalUrl, `${base}/ok`); assert.equal(ok.url, `${base}/hop`); assert.equal((await get(`${base}/gz`)).body, 'hello');
  await assert.rejects(get(`${base}/inside`), /not a public address/); await assert.rejects(get(`${base}/inside-name`), /not a public address/); await assert.rejects(get(`${base}/loop`), /too many times/);
  await assert.rejects(get(`${base}/big`), /too big/); await assert.rejects(get(`${base}/bomb`), /too big/); await assert.rejects(get(`${base}/pdf`), /not a web page/); await assert.rejects(get(`${base}/slow`), /too long/); await assert.rejects(get(`${base}/gone`), /answered 404/);
  assert.equal(hits.filter((h) => h === '/loop').length, 6);
});
test('a trailing dot does not get round the list of sites', async () => { for (const h of ['linkedin.com.', 'www.linkedin.com.', 'x.com.']) assert.ok(isSkipped(`https://${h}/in/a`), h); await assert.rejects(makeFetcher({ resolve: () => { throw new Error('should not look up'); } })('https://linkedin.com./in/a'), /does not read/); });
