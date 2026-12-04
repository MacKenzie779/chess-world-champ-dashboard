// Live viewer counter for the dashboard: how many browsers have the page open right now.
//
// Every open browser (one tab per browser: the tabs elect a leader) POSTs a random id, generated in memory
// when the page loads, to /api/presence every 25 s and gets the current count back. An id counts until it
// has not been seen for 75 s, or until the page sends `?leave=1` as it closes. Nothing is written to disk
// and no cookies are used. The client address is only held in memory, next to the id, to cap how many
// ids one address can register (so the number cannot be pumped up from one machine).
//
// No dependencies: `node server/presence.mjs` (PORT, default 8081).
import http from 'node:http';

const PORT = Number(process.env.PORT) || 8081;
const TTL_MS = 75_000;
const IDS_PER_ADDRESS = 20; // households, offices and chess clubs share an address
const MAX_IDS = 200_000;
const ID_RE = /^[0-9a-f]{32}$/;

/** id -> { seen: ms, addr } */
const sessions = new Map();
/** addr -> number of live ids */
const perAddress = new Map();

function drop(id) {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  const n = (perAddress.get(s.addr) ?? 1) - 1;
  if (n > 0) perAddress.set(s.addr, n);
  else perAddress.delete(s.addr);
}

function touch(id, addr, now) {
  const s = sessions.get(id);
  if (s) {
    s.seen = now;
    return;
  }
  if (sessions.size >= MAX_IDS || (perAddress.get(addr) ?? 0) >= IDS_PER_ADDRESS) return;
  sessions.set(id, { seen: now, addr });
  perAddress.set(addr, (perAddress.get(addr) ?? 0) + 1);
}

setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) if (now - s.seen > TTL_MS) drop(id);
}, 5_000).unref();

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname === '/api/health') return send(res, 200, { ok: true });
  if (url.pathname !== '/api/presence') return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });

  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 64) req.destroy();
  });
  req.on('end', () => {
    const id = body.trim();
    if (!ID_RE.test(id)) return send(res, 400, { error: 'bad id' });
    // behind the reverse proxies, X-Real-IP carries the visitor's address (set by our own nginx)
    const addr = String(req.headers['x-real-ip'] || req.socket.remoteAddress || '');
    if (url.searchParams.has('leave')) drop(id);
    else touch(id, addr, Date.now());
    send(res, 200, { viewers: sessions.size });
  });
});

server.requestTimeout = 5_000;
server.listen(PORT, () => console.log(`presence listening on :${PORT}`));
for (const sig of ['SIGTERM', 'SIGINT'])
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2_000).unref();
  });
