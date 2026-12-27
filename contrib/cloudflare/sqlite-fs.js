// The part of node:fs that api/ uses, kept in a Durable Object's SQLite database.
//
// api/ writes plain files (temp, fsync, rename) and a Durable Object has no disk, so this is the
// disk. Every call is synchronous, as ctx.storage.sql is. fsync is a no-op: the runtime holds the
// response back until the writes behind it are durable (output gate).
import { Readable, Writable } from 'node:stream';
import path from 'node:path';

const CHUNK = 1024 * 1024;        // a SQLite row holds at most 8 MB here
const CAPACITY = 1_000_000_000;   // one Durable Object on the Workers Free plan

const fail = (code, call, p) => Object.assign(new Error(`${code}: ${call} '${p}'`), { code, syscall: call, path: p });
const bytes = (data, enc) => (typeof data === 'string' ? Buffer.from(data, enc) : Buffer.from(data.buffer, data.byteOffset, data.byteLength));
const encodingOf = o => (typeof o === 'string' ? o : o?.encoding);

export function createFs(storage) {
  const sql = storage.sql;
  sql.exec(`CREATE TABLE IF NOT EXISTS inode (ino INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL UNIQUE,
    dir INTEGER NOT NULL, mode INTEGER NOT NULL, size INTEGER NOT NULL, mtime INTEGER NOT NULL)`);
  sql.exec('CREATE TABLE IF NOT EXISTS chunk (ino INTEGER NOT NULL, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (ino, n)) WITHOUT ROWID');

  const norm = p => path.posix.resolve('/', String(p));
  const row = p => sql.exec('SELECT * FROM inode WHERE path = ?', p).toArray()[0];
  const must = (p, call) => row(p) || (() => { throw fail('ENOENT', call, p); })();
  // The clock stands still while a request computes, and api/ tells versions of a file apart by
  // mtime and size: two writes in one tick must still get two times.
  let last = sql.exec('SELECT MAX(mtime) AS m FROM inode').one().m || 0;
  const tick = () => (last = Math.max(Date.now(), last + 1));
  const parentOf = (p, call) => {
    const d = path.posix.dirname(p);
    if (d !== '/' && !row(d)?.dir) throw fail('ENOENT', call, p);
  };
  const drop = ino => { sql.exec('DELETE FROM chunk WHERE ino = ?', ino); sql.exec('DELETE FROM inode WHERE ino = ?', ino); };
  const make = (p, dir, mode) => sql.exec('INSERT INTO inode (path, dir, mode, size, mtime) VALUES (?, ?, ?, 0, ?) RETURNING *', p, dir, mode, tick()).one();
  // Children by range, not LIKE: '0' is the character after '/'.
  const under = p => (p === '/' ? sql.exec('SELECT * FROM inode') : sql.exec('SELECT * FROM inode WHERE path > ? AND path < ?', p + '/', p + '0')).toArray();

  const read = (ino, size, pos, len) => {
    len = Math.max(0, Math.min(len, size - pos));
    const out = Buffer.alloc(len);
    if (!len) return out;
    for (const c of sql.exec('SELECT n, data FROM chunk WHERE ino = ? AND n BETWEEN ? AND ?', ino, Math.floor(pos / CHUNK), Math.floor((pos + len - 1) / CHUNK))) {
      const at = c.n * CHUNK, data = new Uint8Array(c.data);
      const from = Math.max(pos, at), to = Math.min(pos + len, at + data.length);
      if (to > from) out.set(data.subarray(from - at, to - at), from - pos);
    }
    return out;
  };
  // Appends only: nothing in api/ writes into the middle of a file.
  const append = (ino, buf) => storage.transactionSync(() => {
    let { size } = sql.exec('SELECT size FROM inode WHERE ino = ?', ino).one();
    for (let off = 0; off < buf.length;) {
      const n = Math.floor(size / CHUNK), used = size % CHUNK;
      const part = buf.subarray(off, off + CHUNK - used);
      const data = used ? Buffer.concat([read(ino, size, n * CHUNK, used), part]) : part;
      sql.exec('INSERT OR REPLACE INTO chunk (ino, n, data) VALUES (?, ?, ?)', ino, n, Uint8Array.from(data).buffer);
      size += part.length; off += part.length;
    }
    sql.exec('UPDATE inode SET size = ?, mtime = ? WHERE ino = ?', size, tick(), ino);
  });

  const stat = r => ({
    size: r.size, mode: r.mode, mtimeMs: r.mtime, mtime: new Date(r.mtime), uid: 0, gid: 0, ino: r.ino,
    isDirectory: () => !!r.dir, isFile: () => !r.dir, isSymbolicLink: () => false, isSocket: () => false,
  });
  const fds = new Map();
  let nextFd = 100;
  const open = (fd, call) => fds.get(fd) || (() => { throw fail('EBADF', call, fd); })();

  const fs = {
    existsSync: p => norm(p) === '/' || !!row(norm(p)),
    statSync: p => stat(norm(p) === '/' ? { dir: 1, size: 0, mode: 0o755, mtime: 0, ino: 0 } : must(norm(p), 'stat')),
    fstatSync: fd => stat(sql.exec('SELECT * FROM inode WHERE ino = ?', open(fd, 'fstat').ino).one()),
    statfsSync: () => ({ bsize: 1, bavail: Math.max(0, CAPACITY - sql.databaseSize), blocks: CAPACITY }),
    chmodSync(p, mode) { sql.exec('UPDATE inode SET mode = ? WHERE ino = ?', mode, must(norm(p), 'chmod').ino); },
    chownSync() {},
    mkdirSync(p, opts) {
      p = norm(p);
      const mode = (typeof opts === 'number' ? opts : opts?.mode) ?? 0o777;
      const had = p === '/' || row(p);
      if (had) { if (opts?.recursive && (p === '/' || had.dir)) return undefined; throw fail('EEXIST', 'mkdir', p); }
      if (opts?.recursive) fs.mkdirSync(path.posix.dirname(p), opts);
      parentOf(p, 'mkdir');
      make(p, 1, mode);
      return p;
    },
    mkdtempSync(prefix) { const p = prefix + Math.random().toString(36).slice(2, 8).padEnd(6, '0'); fs.mkdirSync(p, 0o700); return p; },
    readdirSync(p, opts) {
      p = norm(p);
      if (p !== '/' && !must(p, 'scandir').dir) throw fail('ENOTDIR', 'scandir', p);
      const kids = under(p).filter(r => path.posix.dirname(r.path) === p).sort((a, b) => (a.path < b.path ? -1 : 1));
      return kids.map(r => (opts?.withFileTypes ? { ...stat(r), name: path.posix.basename(r.path) } : path.posix.basename(r.path)));
    },
    openSync(p, flags = 'r', mode = 0o666) {
      p = norm(p);
      let r = row(p);
      if (!/^(r|r\+|w|wx|a)$/.test(flags)) throw fail('EINVAL', 'open', p);
      if (flags[0] === 'r') r = must(p, 'open');
      else {
        if (r && flags === 'wx') throw fail('EEXIST', 'open', p);
        if (r?.dir) throw fail('EISDIR', 'open', p);
        if (!r) { parentOf(p, 'open'); r = make(p, 0, mode ?? 0o666); }
        else if (flags === 'w') { sql.exec('DELETE FROM chunk WHERE ino = ?', r.ino); sql.exec('UPDATE inode SET size = 0, mtime = ? WHERE ino = ?', tick(), r.ino); }
      }
      fds.set(++nextFd, { ino: r.ino, pos: 0 });
      return nextFd;
    },
    closeSync(fd) { open(fd, 'close'); fds.delete(fd); },
    fsyncSync(fd) { open(fd, 'fsync'); },
    readSync(fd, buf, offset, length, position) {
      const f = open(fd, 'read');
      const got = read(f.ino, fs.fstatSync(fd).size, position ?? f.pos, length);
      buf.set(got, offset);
      if (position == null) f.pos += got.length;
      return got.length;
    },
    readFileSync(p, opts) {
      const r = typeof p === 'number' ? sql.exec('SELECT * FROM inode WHERE ino = ?', open(p, 'read').ino).one() : must(norm(p), 'open');
      if (r.dir) throw fail('EISDIR', 'read', p);
      const out = read(r.ino, r.size, 0, r.size), enc = encodingOf(opts);
      return enc ? out.toString(enc) : out;
    },
    // One transaction, so a write that fails half way (storage full) leaves the old bytes.
    writeFileSync(p, data, opts) {
      const buf = bytes(data, encodingOf(opts));
      if (typeof p === 'number') return append(open(p, 'write').ino, buf);
      storage.transactionSync(() => {
        const fd = fs.openSync(p, opts?.flag || 'w', opts?.mode);
        try { append(open(fd, 'write').ino, buf); } finally { fs.closeSync(fd); }
      });
    },
    appendFileSync(p, data, opts) { fs.writeFileSync(p, data, { ...(typeof opts === 'object' ? opts : {}), flag: 'a' }); },
    copyFileSync(from, to) { fs.writeFileSync(to, fs.readFileSync(from)); },
    renameSync(from, to) {
      from = norm(from); to = norm(to);
      const src = must(from, 'rename'), dst = row(to);
      if (from === to) return;
      if (src.dir) throw fail('ENOSYS', 'rename', from);   // nothing in api/ moves a directory
      if (dst?.dir) throw fail('EISDIR', 'rename', to);
      parentOf(to, 'rename');
      storage.transactionSync(() => {
        if (dst) drop(dst.ino);
        sql.exec('UPDATE inode SET path = ? WHERE ino = ?', to, src.ino);
      });
    },
    unlinkSync(p) { const r = must(norm(p), 'unlink'); if (r.dir) throw fail('EPERM', 'unlink', p); storage.transactionSync(() => drop(r.ino)); },
    rmSync(p, opts) {
      p = norm(p);
      const r = row(p);
      if (!r) { if (opts?.force) return; throw fail('ENOENT', 'rm', p); }
      if (r.dir && !opts?.recursive) throw fail('ERR_FS_EISDIR', 'rm', p);
      storage.transactionSync(() => { if (r.dir) for (const k of under(p)) drop(k.ino); drop(r.ino); });
    },
    createReadStream(p, opts) {
      const fd = opts?.fd ?? fs.openSync(p, 'r');
      return Readable.from((function* () {
        try {
          const { size } = fs.fstatSync(fd), { ino } = open(fd, 'read');
          for (let at = 0; at < size; at += CHUNK) yield read(ino, size, at, CHUNK);
        } finally { fs.closeSync(fd); }
      })(), { objectMode: false });
    },
    // Whole chunks are collected first: appending 64 KB at a time would rewrite the row each time.
    createWriteStream(p, { flags = 'w', mode, highWaterMark } = {}) {
      let fd = null, held = [], size = 0;
      const flush = () => { if (size) append(open(fd, 'write').ino, Buffer.concat(held)); held = []; size = 0; };
      const attempt = (fn, cb) => { try { fn(); cb(); } catch (e) { cb(/SQLITE_FULL/.test(e.message) ? Object.assign(e, { code: 'ENOSPC' }) : e); } };
      return new Writable({
        highWaterMark,
        construct: cb => attempt(() => { fd = fs.openSync(p, flags, mode); }, cb),
        write: (chunk, _, cb) => attempt(() => { held.push(Buffer.from(chunk)); size += chunk.length; if (size >= CHUNK) flush(); }, cb),
        final: cb => attempt(flush, cb),
        destroy: (err, cb) => { if (fd != null) { try { fs.closeSync(fd); } catch { /* closed */ } } cb(err); },
      });
    },
  };
  fs.lstatSync = fs.statSync;
  return fs;
}
