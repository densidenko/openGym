// The real Api object, plus two routes that copy its files in and out, for test/on-workerd.mjs.
import { DurableObject } from 'cloudflare:workers';
import path from 'node:path';
import { Api } from '../worker.js';
import { createFs } from '../sqlite-fs.js';

export class TestApi extends DurableObject {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    this.fs ??= createFs(this.ctx.storage);
    if (pathname === '/__put') {
      for (const [p, v] of Object.entries(await request.json())) {
        if (v === null) { this.fs.rmSync(p, { force: true, recursive: true }); continue; }
        this.fs.mkdirSync(path.posix.dirname(p), { recursive: true });
        this.fs.writeFileSync(p, Buffer.from(v.data, 'base64'), { mode: v.mode });
      }
      return new Response('ok');
    }
    if (pathname === '/__get') {
      const out = {};
      for (const { path: p, mode } of this.ctx.storage.sql.exec('SELECT path, mode FROM inode WHERE dir = 0')) {
        out[p] = { mode, data: this.fs.readFileSync(p).toString('base64') };
      }
      return Response.json(out);
    }
    this.api ??= new Api(this.ctx, this.env);
    // Miniflare adds an address of its own; the tests send theirs in X-Forwarded-For.
    const headers = new Headers(request.headers);
    headers.delete('CF-Connecting-IP');
    return this.api.fetch(new Request(request, { headers }));
  }
  alarm() { return this.api?.alarm(); }
}
export default { fetch: (request, env) => env.API.getByName('main').fetch(request) };
