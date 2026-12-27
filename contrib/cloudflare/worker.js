// openGym on Cloudflare Workers: static assets for the app, one Durable Object for api/.
import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { boot, modules } from './dist/api.js';
import { ranged } from './range.js';
import { createFs } from './sqlite-fs.js';

// api/ keeps rest timers and the reminder tick in memory, and an idle object is dropped after
// about a minute. While someone is active the alarm keeps it loaded; otherwise it only wakes it
// inside the reminder's 15 minute window, to stay well under the free plan's daily duration.
const ACTIVE_MS = 60 * 60000;      // the longest rest timer api/ accepts
const KEEP_LOADED_MS = 45000;
const WAKE_MS = 5 * 60000;

let ports = 1024;                   // handleAsNodeRequest finds a server by port, per isolate

export class Api extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.port = ++ports;
    this.lastRequest = 0;
    const vars = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string'));
    const proc = Object.create(process, {
      env: { value: { TRUST_PROXY: '1', COACH_DISABLED: '1', ...vars, DATA_DIR: '/data', PORT: String(this.port) } },
      exit: { value: code => { throw new Error(`api exited with ${code}`); } },
    });
    const fs = createFs(ctx.storage);
    // A public address is found within minutes, and the first profile becomes the owner. So the
    // instance can start invite-only, with one code that only whoever deployed it knows.
    if (vars.FIRST_INVITE && !fs.existsSync('/data/db.json')) {
      fs.mkdirSync('/data', { recursive: true });
      fs.writeFileSync('/data/db.json', JSON.stringify({ invites: [{ code: vars.FIRST_INVITE.toUpperCase(), created: new Date().toISOString() }] }), { mode: 0o600 });
    }
    boot({ process: proc, modules: { ...modules, fs } });
    ctx.blockConcurrencyWhile(async () => { if (await ctx.storage.getAlarm() == null) await ctx.storage.setAlarm(Date.now() + KEEP_LOADED_MS); });
  }

  async fetch(request) {
    const now = Date.now();
    // Coming out of a quiet spell: the pending alarm may be minutes away, too late to keep a timer.
    if (now - this.lastRequest > KEEP_LOADED_MS) await this.ctx.storage.setAlarm(now + KEEP_LOADED_MS);
    this.lastRequest = now;
    const res = await handleAsNodeRequest(this.port, request);
    // The runtime drops Content-Length from a streamed answer, and the paired phone reads it to
    // refuse an oversized file before the body arrives.
    const length = res.headers.get('Content-Length');
    return length && res.body ? new Response(res.body.pipeThrough(new FixedLengthStream(+length)), res) : res;
  }

  async alarm() {
    const active = Date.now() - this.lastRequest < ACTIVE_MS;
    await this.ctx.storage.setAlarm(Date.now() + (active ? KEEP_LOADED_MS : WAKE_MS));
    // The reminder tick runs every 10 s: stay long enough for one.
    if (!active) await scheduler.wait(12000);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Passkeys, the session cookie and the origin check all need https.
    if (url.protocol === 'http:' && env.ORIGIN === 'https://' + url.host) return Response.redirect(env.ORIGIN + url.pathname + url.search, 301);
    if (url.pathname === '/') return env.ASSETS.fetch(request);
    if (url.pathname.startsWith('/exercise-media/clip/')) {
      // The whole file, whatever part was asked for; validators only matter without a Range.
      const plain = new Request(request);
      if (plain.headers.has('Range')) for (const h of ['Range', 'If-Range', 'If-None-Match', 'If-Modified-Since']) plain.headers.delete(h);
      return ranged(request, await env.ASSETS.fetch(plain));
    }
    // Not a file and not the api: the app, as web/nginx.conf.template answers it.
    if (!url.pathname.startsWith('/api/')) return Response.redirect(new URL('/' + url.search, url), 302);
    // The address headers api/ trusts are Cloudflare's alone, never the caller's.
    const headers = new Headers(request.headers);
    const ip = headers.get('CF-Connecting-IP') || '';
    headers.set('X-Forwarded-For', ip);
    headers.set('X-Real-IP', ip);
    const answer = await env.API.getByName('main').fetch(new Request(request, { headers }));
    const res = new Response(answer.body, answer);
    // A file's own policy (GET /api/media) is stricter and stays.
    for (const [k, v] of [['X-Frame-Options', 'DENY'], ['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'same-origin']]) if (!res.headers.has(k)) res.headers.set(k, v);
    return res;
  },
};
