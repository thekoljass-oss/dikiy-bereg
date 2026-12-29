// Сервер игры «Дикий берег». Нужен только Node.js, без дополнительных пакетов.
// Отдаёт страницу игры и пересылает данные между игроками одной комнаты.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), zlib = require('zlib');
const { exec } = require('child_process');
const PORT = +process.env.PORT || 8080, MAX_CLIENTS = 64, MAX_MSG = 8192;
const at = f => path.join(__dirname, f), GAME = ['index.html', 'Дикий берег.html'].map(at).find(f => fs.existsSync(f)) || at('index.html');
const FILES = { '/three.min.js': 'text/javascript', '/fonts.css': 'text/css' }, cache = new Map();

// Эта часть выполняется в браузере: даёт игре те же «комнаты», что и страница в Claude.
function client() {
  let ws, me = '', key = '', on = false, first, gone; const ready = new Promise(r => first = r), rooms = new Map();
  const send = o => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)) };
  const make = name => {
    const peers = new Map(), hs = new Set(), cs = new Set(); let mine = {}, last = {};
    const obj = (p, q) => Object.freeze({ peer: p, presence: q, sameTab: p === me, isMe: p === me, kind: 'viewer', by: null, guest: false, updatedAt: Date.now() });
    const fire = (joined, updated, left) => hs.forEach(h => h({ peers: [...peers.values()], joined, updated, left }));
    const self = {
      name, peers: () => [...peers.values()], connected: () => on, emit: async () => {}, on: () => () => {},
      presence: async x => { for (const k in x) x[k] === null ? delete mine[k] : mine[k] = x[k]; if (on) { peers.set(me, obj(me, { ...mine })); const d = {}; for (const k in x) { const j = JSON.stringify(x[k]); if (last[k] !== j) { last[k] = j; d[k] = x[k] } } if (Object.keys(d).length) send({ t: 'p', r: name, q: d }) } },
      onPeers: h => { hs.add(h); queueMicrotask(() => hs.has(h) && h({ peers: [...peers.values()], joined: [...peers.values()], updated: [], left: [] })); return () => hs.delete(h) },
      onConnection: h => { cs.add(h); queueMicrotask(() => cs.has(h) && h(on)); return () => cs.delete(h) },
      leave: async () => { send({ t: 'l', r: name }); rooms.delete(name); hs.clear(); cs.clear() },
      _up() { last = {}; const n0 = !peers.has(me), o = obj(me, { ...mine }); peers.set(me, o); send({ t: 'j', r: name, q: mine }); if (n0) fire([o], [], []); cs.forEach(h => h(true)) },
      _drop(id) { peers.delete(id) },
      _off() { cs.forEach(h => h(false)) },
      _keep(ids) { const l = [...peers.values()].filter(p => p.peer !== me && !ids.includes(p.peer)); l.forEach(p => peers.delete(p.peer)); if (l.length) fire([], [], l) },
      _msg(m) { if (m.t === 'a') return self._keep(m.ids); if (m.t === 'l') { const o = peers.get(m.p); peers.delete(m.p); if (o) fire([], [], [o]); return } const n = !peers.has(m.p), q = n ? {} : { ...peers.get(m.p).presence }; for (const k in m.q) m.q[k] === null ? delete q[k] : q[k] = m.q[k]; const o = obj(m.p, q); peers.set(m.p, o); fire(n ? [o] : [], n ? [] : [o], []) }
    };
    rooms.set(name, self); if (on) self._up(); return self;
  };
  const lobby = make('lobby'); lobby.join = async n => { if (!on) throw { code: 'upstream_error' }; return rooms.get(n) || make(n) };
  const open = () => {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', k: key }));
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'hi') { clearTimeout(gone); if (me && me !== m.p) rooms.forEach(r => { r._keep([]); r._drop(me) }); me = m.p; key = m.k; on = true; rooms.forEach(r => r._up()); first(lobby); return }
      const r = rooms.get(m.r); if (r) r._msg(m);
    };
    // короткий обрыв не заметен: номер игрока и соседи по комнате сохраняются
    ws.onclose = () => { if (on) { on = false; rooms.forEach(r => r._off()); gone = setTimeout(() => rooms.forEach(r => r._keep([])), 12000) } setTimeout(open, 400 + Math.random() * 600) };
  };
  open(); window.claude = { use: n => n === 'room' ? ready : Promise.resolve(null) };
}

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0], page = url === '/' || url === '/index.html';
  if ((req.method !== 'GET' && req.method !== 'HEAD') || !(page || FILES[url])) { res.writeHead(404); res.end(); return }
  try {
    const file = page ? GAME : at(url.slice(1)), time = fs.statSync(file).mtimeMs; let c = cache.get(file);
    if (!c || c.time !== time) {
      let body = fs.readFileSync(file, 'utf8'); if (page) body = body.replace('<head>', () => '<head><script>(' + client + ')()</' + 'script>');
      c = { time, raw: Buffer.from(body), zip: zlib.gzipSync(body, { level: 9 }) }; cache.set(file, c);
    }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), out = gz ? c.zip : c.raw;
    const h = { 'content-type': (page ? 'text/html' : FILES[url]) + '; charset=utf-8', 'content-length': out.length, 'cache-control': page ? 'no-cache' : 'public, max-age=86400', vary: 'accept-encoding', 'x-content-type-options': 'nosniff' };
    if (gz) h['content-encoding'] = 'gzip'; res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : out);
  } catch (e) { res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Не найден файл игры рядом с server.js.') }
});

const rooms = new Map(), clients = new Set(); // комната → Map(игрок → данные)
const NAME = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
function frame(text) {
  const b = Buffer.from(text), n = b.length, h = n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]);
  return Buffer.concat([h, b]);
}
const tell = (c, o) => { if (c.sock && !c.sock.destroyed && c.sock.writableLength < 262144) c.sock.write(frame(JSON.stringify(o))) };
function leave(c, r) {
  const m = rooms.get(r); if (!m || !m.delete(c)) return; c.rooms.delete(r);
  if (!m.size) rooms.delete(r); else for (const o of m.keys()) tell(o, { t: 'l', r, p: c.id });
}
function handle(c, m) {
  if (!m || typeof m.r !== 'string' || !NAME.test(m.r)) return;
  if (m.t === 'l') return leave(c, m.r);
  const q = m.q && typeof m.q === 'object' && !Array.isArray(m.q) ? m.q : {};
  if (m.t === 'j') {
    if (c.rooms.size >= 4 && !c.rooms.has(m.r)) return;
    const x = rooms.get(m.r) || rooms.set(m.r, new Map()).get(m.r);
    tell(c, { t: 'a', r: m.r, ids: [...x.keys()].map(o => o.id) });
    for (const [o, oq] of x) if (o !== c) tell(c, { t: 'p', r: m.r, p: o.id, q: oq });
    x.set(c, q); c.rooms.add(m.r);
  }
  const x = rooms.get(m.r); if (!x || !x.has(c)) return;
  let all = q; if (m.t === 'p') { all = { ...x.get(c) }; for (const k of Object.keys(q)) q[k] === null ? delete all[k] : all[k] = q[k]; if (Object.keys(all).length > 32) return }
  x.set(c, all); const f = { t: 'p', r: m.r, p: c.id, q }; for (const o of x.keys()) if (o !== c) tell(o, f);
}
server.on('upgrade', (req, sock, head) => {
  const key = req.headers['sec-websocket-key']; let same = false;
  try { same = new URL(req.headers.origin).host === req.headers.host } catch (e) {}
  if (req.url !== '/ws' || !key || !same || clients.size >= MAX_CLIENTS) { sock.destroy(); return }
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
  sock.setNoDelay(true); sock.setTimeout(0);
  let c = null, buf = Buffer.alloc(0), parts = null, size = 0, closed = false;
  const hello = k => {
    if (c || closed) return;
    c = typeof k === 'string' && k && [...clients].find(x => x.key === k);
    if (c) { clearTimeout(c.wait); const old = c.sock; c.sock = sock; if (old) old.destroy() }
    else { c = { sock, id: crypto.randomBytes(8).toString('hex'), key: crypto.randomBytes(16).toString('hex'), rooms: new Set(), wait: 0 }; clients.add(c) }
    c.alive = true; tell(c, { t: 'hi', p: c.id, k: c.key });
  };
  const late = setTimeout(hello, 3000);
  const bye = () => {
    if (closed) return; closed = true; clearTimeout(late); sock.destroy();
    if (!c || c.sock !== sock) return; const x = c; x.sock = null; // ждём возвращения игрока
    x.wait = setTimeout(() => { clients.delete(x); for (const r of [...x.rooms]) leave(x, r) }, x.quit ? 0 : 8000);
  };
  sock.on('close', bye); sock.on('error', bye);
  const read = d => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (!closed) {
      if (buf.length < 2) return;
      const op = buf[0] & 15, fin = buf[0] & 128, len = buf[1] & 127; let n = len, o = 2;
      if (!(buf[1] & 128) || len === 127) return bye();
      if (len === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); o = 4 }
      if (n > MAX_MSG) return bye();
      if (buf.length < o + 4 + n) return;
      const k = buf.subarray(o, o + 4), p = Buffer.from(buf.subarray(o + 4, o + 4 + n)); for (let i = 0; i < n; i++) p[i] ^= k[i & 3];
      buf = buf.subarray(o + 4 + n); if (c) c.alive = true;
      if (op === 8) { if (c && n >= 2 && p.readUInt16BE(0) === 1001) c.quit = true; return bye() } // 1001: вкладку закрыли
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, Math.min(n, 125)]), p.subarray(0, 125)])); continue }
      if (op > 2) continue;
      if (op) { parts = []; size = 0 } else if (!parts) return bye();
      parts.push(p); size += n; if (size > MAX_MSG) return bye();
      if (!fin) continue;
      const text = Buffer.concat(parts).toString('utf8'); parts = null;
      let m; try { m = JSON.parse(text) } catch (e) { return bye() }
      if (m && m.t === 'hello') { clearTimeout(late); hello(m.k) } else if (c) handle(c, m);
    }
  };
  sock.on('data', read); if (head && head.length) read(head);
});
setInterval(() => { for (const c of clients) { if (!c.sock) continue; if (!c.alive) { c.sock.destroy(); continue } c.alive = false; c.sock.write(Buffer.from([0x89, 0])) } }, 15000);

server.on('error', e => { console.log(e.code === 'EADDRINUSE' ? `Порт ${PORT} уже занят. Возможно, сервер игры уже запущен в другом окне.` : 'Ошибка: ' + e.message); process.exitCode = 1; setTimeout(() => process.exit(), 100) });
server.listen(PORT, () => {
  console.log('\n  ДИКИЙ БЕРЕГ: сервер работает. Не закрывайте это окно, пока играете.\n');
  console.log(`  Вы играете здесь:       http://localhost:${PORT}`);
  for (const l of Object.values(os.networkInterfaces())) for (const a of l) if (a.family === 'IPv4' && !a.internal) console.log(`  Друзьям в вашей сети:   http://${a.address}:${PORT}`);
  console.log('\n  Если адресов несколько, обычно нужен тот, что начинается с 192.168.\n  Остановить сервер: закройте окно.\n');
  if (process.platform === 'win32' && !process.env.NO_OPEN) exec(`start "" http://localhost:${PORT}`);
});
