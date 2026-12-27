// Runs api/'s own server tests against the Worker:  npm run test:api
//
// Those tests start `node server.js` on a DATA_DIR they fill and read. Loaded with --import, this
// takes that process over: the same server runs in workerd, DATA_DIR is copied both ways around
// every request, and the port is announced the way server.js does.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

if (path.basename(process.argv[1] || '') === 'server.js') {
  const { Miniflare, convertV4MiniflareOptions } = await import('miniflare');
  const env = process.env, dir = env.DATA_DIR;
  // The settings api/ reads, by the names in its bundle; the runner's own environment stays out.
  const code = fs.readFileSync(new URL('../dist/api.js', import.meta.url), 'utf8');
  const OWN = new Set(['DATA_DIR', 'PORT', 'HOME', 'PATH', 'NODE_ENV', 'NODE_OPTIONS']);
  const NAMES = new Set([...code.matchAll(/\benv\d*\.([A-Z][A-Z0-9_]+)/g)].map(m => m[1]).filter(k => !OWN.has(k)));
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [{ type: 'ESModule', path: 'worker.js', contents: fs.readFileSync(new URL('../dist/test-worker.js', import.meta.url), 'utf8') }],
    compatibilityDate: '2026-12-17', compatibilityFlags: ['nodejs_compat'],
    durableObjects: { API: { className: 'TestApi', useSQLite: true } },
    // An empty TRUST_PROXY: the tests set it themselves where they mean it.
    bindings: { TRUST_PROXY: '', COACH_DISABLED: '', ...Object.fromEntries(Object.entries(env).filter(([k]) => NAMES.has(k) || /^(MEDIA|SHARE)_/.test(k))) },
    handleStructuredLogs: ({ level, message }) => /^gym-api on :/.test(message) || (/warn|error/.test(level) ? process.stderr : process.stdout).write(message + '\n'),
  }));
  const base = await mf.ready;
  // The tests end the server with SIGKILL, which would leave its workerd running: a shell waits for that.
  spawn('sh', ['-c', 'kids=$(pgrep -P $0); while kill -0 $0 2>/dev/null; do sleep 0.3; done; kill $kids', String(process.pid)], { detached: true, stdio: 'ignore' }).unref();
  const seen = new Map();       // file -> hash of what both sides hold
  const hash = b => createHash('sha1').update(b).digest('hex');
  const walk = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const push = async () => {
    const body = {}, now = new Set();
    for (const f of walk(dir)) {
      const key = '/data/' + path.relative(dir, f), data = fs.readFileSync(f), h = hash(data);
      now.add(key);
      if (seen.get(key) !== h) { body[key] = { data: data.toString('base64'), mode: fs.statSync(f).mode & 0o777 }; seen.set(key, h); }
    }
    for (const key of [...seen.keys()]) if (!now.has(key)) { body[key] = null; seen.delete(key); }
    if (Object.keys(body).length) await (await fetch(new URL('/__put', base), { method: 'POST', body: JSON.stringify(body) })).text();
  };
  const pull = async () => {
    const files = await (await fetch(new URL('/__get', base))).json();
    for (const [key, { data, mode }] of Object.entries(files)) {
      const f = path.join(dir, path.relative('/data', key)), buf = Buffer.from(data, 'base64'), h = hash(buf);
      if (seen.get(key) === h) continue;
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, buf); fs.chmodSync(f, mode); seen.set(key, h);
    }
    for (const key of [...seen.keys()]) if (!(key in files)) { fs.rmSync(path.join(dir, path.relative('/data', key)), { force: true }); seen.delete(key); }
  };
  let queue = Promise.resolve();
  const sync = () => (queue = queue.then(push).then(pull).catch(e => console.error('sync:', e.message)));
  await sync();
  // An api that refuses to start throws in the object's constructor: every request then fails.
  const up = await fetch(new URL('/api/health', base));
  const said = await up.text();
  if (up.status >= 500 && !said.startsWith('{')) { console.error(said); await sync(); await mf.dispose(); process.exit(1); }
  await sync();
  setInterval(sync, 100);
  const server = http.createServer(async (req, res) => {
    await sync();
    let answered = false;
    const fwd = http.request({ host: base.hostname, port: base.port, method: req.method, path: req.url, headers: req.headers }, r => {
      const parts = [];
      answered = true;
      r.on('data', d => parts.push(d));
      r.on('end', async () => { await sync(); res.writeHead(r.statusCode, r.rawHeaders); res.end(Buffer.concat(parts)); });
    });
    // An answer sent before the whole upload was read closes the inner connection; ours stays.
    fwd.on('error', () => { if (answered) { req.unpipe(fwd); req.resume(); } else res.destroy(); });
    req.on('close', () => { if (!req.complete) fwd.destroy(); });
    req.pipe(fwd);
  });
  server.listen(+env.PORT || 0, '127.0.0.1', () => console.log(`gym-api on :${server.address().port}`));
  await new Promise(() => {});   // never reach server.js itself
}
