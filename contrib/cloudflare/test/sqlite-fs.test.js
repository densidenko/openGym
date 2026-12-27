// The same calls against the real node:fs and against sqlite-fs.js have to answer the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import real from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';
import { createFs } from '../sqlite-fs.js';

// ctx.storage as far as sqlite-fs.js uses it.
function storage() {
  const db = new DatabaseSync(':memory:');
  let depth = 0;
  return {
    sql: {
      databaseSize: 0,
      exec(q, ...args) {
        const st = db.prepare(q), rows = st.all(...args.map(a => (a instanceof ArrayBuffer ? new Uint8Array(a) : a)));
        return { toArray: () => rows, one: () => { assert.equal(rows.length, 1); return rows[0]; }, [Symbol.iterator]: () => rows[Symbol.iterator]() };
      },
    },
    transactionSync(fn) {
      const sp = `s${depth++}`;
      db.exec(`SAVEPOINT ${sp}`);
      try { const r = fn(); db.exec(`RELEASE ${sp}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${sp}`); db.exec(`RELEASE ${sp}`); throw e; } finally { depth--; }
    },
  };
}
const BIG = crypto.randomBytes(2.5 * 1024 * 1024);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

async function script(fs, d) {
  const out = [], p = (...a) => path.join(d, ...a);
  const say = (label, fn) => { let v; try { v = fn(); } catch (e) { v = 'throws ' + e.code; } out.push([label, v === undefined ? null : v]); };
  say('read missing', () => fs.readFileSync(p('no'), 'utf8'));
  say('stat missing', () => fs.statSync(p('no')));
  say('unlink missing', () => fs.unlinkSync(p('no')));
  say('rename missing', () => fs.renameSync(p('no'), p('x')));
  say('write without a parent', () => fs.writeFileSync(p('a/b/c'), 'x'));
  say('mkdir deep', () => { fs.mkdirSync(p('a/b'), { recursive: true, mode: 0o700 }); return [fs.statSync(p('a/b')).isDirectory(), fs.statSync(p('a')).mode & 0o777]; });
  say('mkdir again', () => fs.mkdirSync(p('a')));
  say('mkdir again, recursive', () => { fs.mkdirSync(p('a/b'), { recursive: true }); });
  say('write, read', () => { fs.writeFileSync(p('a/t'), 'привіт', { mode: 0o600 }); return [fs.readFileSync(p('a/t'), 'utf8'), fs.statSync(p('a/t')).size, fs.statSync(p('a/t')).mode & 0o777]; });
  say('append', () => { fs.appendFileSync(p('a/t'), '\nдва'); fs.appendFileSync(p('a/new'), '1'); return [fs.readFileSync(p('a/t'), 'utf8'), fs.readFileSync(p('a/new'), 'utf8')]; });
  say('overwrite with less', () => { fs.writeFileSync(p('a/t'), 'z'); return fs.readFileSync(p('a/t'), 'utf8'); });
  say('fd write, rename over', () => {
    const fd = fs.openSync(p('a/t.tmp'), 'w', 0o600);
    fs.writeFileSync(fd, 'one '); fs.writeFileSync(fd, 'two'); fs.fsyncSync(fd); fs.closeSync(fd);
    fs.renameSync(p('a/t.tmp'), p('a/t'));
    return [fs.readFileSync(p('a/t'), 'utf8'), fs.existsSync(p('a/t.tmp'))];
  });
  say('closed fd', () => { const fd = fs.openSync(p('a/t'), 'r'); fs.closeSync(fd); fs.closeSync(fd); });
  say('wx on a file', () => fs.openSync(p('a/t'), 'wx'));
  say('directory fd', () => { const fd = fs.openSync(p('a'), 'r'); fs.fsyncSync(fd); fs.closeSync(fd); });
  say('big', () => { fs.writeFileSync(p('a/big'), BIG); fs.appendFileSync(p('a/big'), BIG); fs.copyFileSync(p('a/big'), p('a/copy')); return [sha(fs.readFileSync(p('a/big'))), sha(fs.readFileSync(p('a/copy'))), fs.statSync(p('a/big')).size]; });
  say('readSync across a chunk', () => { const fd = fs.openSync(p('a/big'), 'r'), b = Buffer.alloc(300); const n = fs.readSync(fd, b, 10, 200, 1024 * 1024 - 100); const m = fs.readSync(fd, b, 0, 50, 5 * 1024 * 1024 - 20); fs.closeSync(fd); return [n, m, sha(b)]; });
  say('readdir', () => [fs.readdirSync(p('a')).sort(), fs.readdirSync(p('a'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name), fs.readdirSync(d)]);
  say('readdir missing', () => fs.readdirSync(p('zz')));
  say('chmod', () => { fs.chmodSync(p('a/t'), 0o640); return fs.statSync(p('a/t')).mode & 0o777; });
  await pipeline(fs.createReadStream(null, { fd: fs.openSync(p('a/big'), 'r') }), fs.createWriteStream(p('a/str'), { flags: 'wx', mode: 0o600 }));
  say('streams', () => sha(fs.readFileSync(p('a/str'))));
  out.push(['wx stream on a file', await new Promise(r => { const w = fs.createWriteStream(p('a/str'), { flags: 'wx' }); w.on('error', e => w.once('close', () => r(e.code))); })]);
  say('rm a directory without recursive', () => { try { fs.rmSync(p('a')); } catch (e) { return !!e.code; } });
  say('a sibling with the same prefix stays', () => { fs.writeFileSync(p('ab'), '1'); fs.rmSync(p('a'), { recursive: true, force: true }); return fs.readdirSync(d); });
  say('rm missing', () => [fs.rmSync(p('q'), { force: true }) ?? null]);
  return out;
}

test('answers as node:fs does', async t => {
  const dir = real.mkdtempSync(path.join(os.tmpdir(), 'sqlite-fs-'));
  t.after(() => real.rmSync(dir, { recursive: true, force: true }));
  const fake = createFs(storage());
  fake.mkdirSync('/data');
  const want = await script(real, dir), got = await script(fake, '/data');
  for (const [i, [label, v]] of want.entries()) assert.deepEqual(got[i], [label, v]);
});

test('two writes in one tick have two mtimes', () => {
  const fs = createFs(storage()), seen = new Set();
  for (let i = 0; i < 50; i++) { fs.writeFileSync('/f', 'same'); seen.add(fs.statSync('/f').mtimeMs); }
  assert.equal(seen.size, 50);
});

test('a write that fails half way leaves the old file', () => {
  const s = storage(), fs = createFs(s), exec = s.sql.exec;
  fs.writeFileSync('/f', 'old');
  let n = 0;
  s.sql.exec = (q, ...a) => { if (/INTO chunk/.test(q) && ++n === 2) throw new Error('database or disk is full: SQLITE_FULL'); return exec(q, ...a); };
  assert.throws(() => fs.writeFileSync('/f', BIG), /SQLITE_FULL/);
  s.sql.exec = exec;
  assert.equal(fs.readFileSync('/f', 'utf8'), 'old');
});
