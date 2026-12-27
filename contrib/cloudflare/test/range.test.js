import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ranged } from '../range.js';

const ask = async (range, extra = {}, method = 'GET') => {
  const r = await ranged(new Request('https://x/', { method, headers: { ...(range ? { Range: range } : {}), ...extra } }), new Response(method === 'HEAD' ? null : '0123456789', { headers: { ETag: '"a"', 'Content-Type': 'video/mp4' } }));
  return [r.status, await r.text(), r.headers.get('Content-Range')];
};
test('cuts out the part a player asks for', async () => {
  assert.deepEqual(await ask('bytes=0-1'), [206, '01', 'bytes 0-1/10']);
  assert.deepEqual(await ask('bytes=7-'), [206, '789', 'bytes 7-9/10']);
  assert.deepEqual(await ask('bytes=8-99'), [206, '89', 'bytes 8-9/10']);
  assert.deepEqual(await ask('bytes=-3'), [206, '789', 'bytes 7-9/10']);
  assert.deepEqual(await ask('bytes=-99'), [206, '0123456789', 'bytes 0-9/10']);
  assert.deepEqual(await ask('bytes=10-'), [416, '', 'bytes */10']);
});
test('answers whole when there is no range it serves', async () => {
  for (const r of [null, 'bytes=-', 'bytes=0-1,3-4', 'items=0-1']) assert.deepEqual(await ask(r), [200, '0123456789', null]);
  assert.deepEqual(await ask('bytes=0-1', { 'If-Range': '"b"' }), [200, '0123456789', null]);
  assert.deepEqual(await ask('bytes=0-1', { 'If-Range': '"a"' }), [206, '01', 'bytes 0-1/10']);
  assert.deepEqual(await ask('bytes=0-1', {}, 'HEAD'), [200, '', null]);
});
