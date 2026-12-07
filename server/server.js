const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const W = 360, H = 640;      // размер поля
const SPEED = 140;           // скорость кубика (ед/сек)
const SIZE = 20;             // половина стороны кубика
const TICK = 30;             // тиков в секунду

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Arena server is running');
});

const wss = new WebSocketServer({ server });

let waiting = null; // игрок, ждущий соперника
const rooms = new Set();

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function cleanNick(n) {
  n = String(n || '').replace(/[<>]/g, '').trim().slice(0, 16);
  return n || 'Игрок';
}

function startRoom(a, b) {
  const room = {
    players: [a, b],
    pos: [{ x: W / 2, y: H - 80 }, { x: W / 2, y: 80 }],
    target: [{ x: W / 2, y: H - 80 }, { x: W / 2, y: 80 }],
  };
  a.room = room; a.idx = 0;
  b.room = room; b.idx = 1;
  rooms.add(room);
  const nicks = [a.nick, b.nick];
  send(a, { type: 'start', you: 0, W, H, size: SIZE, nicks });
  send(b, { type: 'start', you: 1, W, H, size: SIZE, nicks });
}

function leaveRoom(p) {
  if (waiting === p) waiting = null;
  const room = p.room;
  if (!room) return;
  rooms.delete(room);
  for (const o of room.players) {
    o.room = null;
    if (o !== p) send(o, { type: 'left' });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.nick = 'Игрок';
  ws.room = null;

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.type === 'join') {
      if (ws.room || waiting === ws) return;
      ws.nick = cleanNick(m.nick);
      if (waiting && waiting.readyState === 1) {
        const other = waiting;
        waiting = null;
        startRoom(other, ws);
      } else {
        waiting = ws;
        send(ws, { type: 'waiting' });
      }
    } else if (m.type === 'move' && ws.room) {
      const x = Number(m.x), y = Number(m.y);
      if (!isFinite(x) || !isFinite(y)) return;
      ws.room.target[ws.idx] = {
        x: Math.max(SIZE, Math.min(W - SIZE, x)),
        y: Math.max(SIZE, Math.min(H - SIZE, y)),
      };
    } else if (m.type === 'leave') {
      leaveRoom(ws);
    }
  });

  ws.on('close', () => leaveRoom(ws));
  ws.on('error', () => {});
});

// Игровой цикл
setInterval(() => {
  const dt = 1 / TICK;
  for (const room of rooms) {
    for (let i = 0; i < 2; i++) {
      const p = room.pos[i], t = room.target[i];
      const dx = t.x - p.x, dy = t.y - p.y;
      const d = Math.hypot(dx, dy);
      const step = SPEED * dt;
      if (d <= step) { p.x = t.x; p.y = t.y; }
      else { p.x += (dx / d) * step; p.y += (dy / d) * step; }
    }
    const msg = { type: 'state', p: room.pos.map(q => ({ x: +q.x.toFixed(1), y: +q.y.toFixed(1) })) };
    for (const pl of room.players) send(pl, msg);
  }
}, 1000 / TICK);

// Пинги, чтобы Render не рвал соединение
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

server.listen(PORT, () => console.log('Server on port ' + PORT));
