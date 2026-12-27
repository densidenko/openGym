// Static assets answer a Range request with the whole file, and Safari then refuses to play a
// video. This cuts the asked part out of a whole answer. The clips are small enough to hold.
export async function ranged(request, res) {
  const headers = new Headers(res.headers);
  headers.set('Accept-Ranges', 'bytes');
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
  // If-Range: the caller holds a part of some version, and this may be another one.
  const other = request.headers.has('If-Range') && request.headers.get('If-Range') !== res.headers.get('ETag');
  if (request.method !== 'GET' || res.status !== 200 || !m || (!m[1] && !m[2]) || other) return new Response(res.body, { status: res.status, headers });
  const all = await res.arrayBuffer(), size = all.byteLength;
  const from = m[1] ? +m[1] : Math.max(0, size - +m[2]);
  const to = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  headers.delete('Content-Length');
  if (from > to) { headers.set('Content-Range', `bytes */${size}`); return new Response(null, { status: 416, headers }); }
  headers.set('Content-Range', `bytes ${from}-${to}/${size}`);
  return new Response(all.slice(from, to + 1), { status: 206, headers });
}
