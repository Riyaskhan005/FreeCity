// Zero-dependency HTTP + WebSocket Multiplayer Room Server for FreeCity
// Run with: node server.js   (default port 3000, or set PORT env var)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_ROOM_PLAYERS = 16;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const rooms = new Map(); // code -> { code, hostId, pvp, createdAt, clients: Map<id, client> }
let nextClientNum = 1;

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return 'FC' + String(Date.now()).slice(-4);
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function wsSend(client, obj) {
  if (!client || client.closed || client.socket.destroyed) return;
  try {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    client.socket.write(encodeFrame(0x1, buf));
  } catch {}
}

function broadcastRoom(room, obj, exceptId = null) {
  if (!room) return;
  for (const [id, peer] of room.clients) {
    if (id !== exceptId) wsSend(peer, obj);
  }
}

function serializePlayer(c) {
  return {
    id: c.id,
    name: c.name,
    avatar: c.avatar,
    state: c.state,
  };
}

function leaveCurrentRoom(client) {
  const code = client.roomCode;
  if (!code) return;
  client.roomCode = null;
  const room = rooms.get(code);
  if (!room) return;
  room.clients.delete(client.id);
  if (room.clients.size === 0) {
    rooms.delete(code);
    return;
  }
  broadcastRoom(room, { type: 'player_left', id: client.id, name: client.name });
  if (room.hostId === client.id) {
    const nextHost = room.clients.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.id;
      broadcastRoom(room, { type: 'host_changed', hostId: room.hostId, hostName: nextHost.name });
    }
  }
}

function handleMessage(client, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  switch (msg.type) {
    case 'ping':
      wsSend(client, { type: 'pong', t: msg.t });
      break;

    case 'create_room': {
      leaveCurrentRoom(client);
      const code = makeRoomCode();
      client.name = String(msg.name || client.name || 'Player').slice(0, 20);
      client.avatar = msg.avatar || client.avatar || {};
      if (msg.state) client.state = msg.state;
      const room = {
        code,
        hostId: client.id,
        pvp: !!msg.pvp,
        createdAt: Date.now(),
        clients: new Map([[client.id, client]]),
      };
      rooms.set(code, room);
      client.roomCode = code;
      wsSend(client, {
        type: 'room_joined',
        roomCode: code,
        selfId: client.id,
        hostId: room.hostId,
        pvp: room.pvp,
        players: [serializePlayer(client)],
      });
      break;
    }

    case 'join_room': {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        wsSend(client, { type: 'room_error', message: `Room "${code}" not found.` });
        return;
      }
      if (room.clients.size >= MAX_ROOM_PLAYERS && !room.clients.has(client.id)) {
        wsSend(client, { type: 'room_error', message: `Room "${code}" is full (${MAX_ROOM_PLAYERS} max).` });
        return;
      }
      leaveCurrentRoom(client);
      client.name = String(msg.name || client.name || 'Player').slice(0, 20);
      client.avatar = msg.avatar || client.avatar || {};
      if (msg.state) client.state = msg.state;
      room.clients.set(client.id, client);
      client.roomCode = code;
      wsSend(client, {
        type: 'room_joined',
        roomCode: code,
        selfId: client.id,
        hostId: room.hostId,
        pvp: room.pvp,
        players: [...room.clients.values()].map(serializePlayer),
      });
      broadcastRoom(room, { type: 'player_joined', player: serializePlayer(client) }, client.id);
      break;
    }

    case 'leave_room':
      leaveCurrentRoom(client);
      wsSend(client, { type: 'room_left' });
      break;

    case 'room_settings': {
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id) return;
      if (typeof msg.pvp === 'boolean') room.pvp = msg.pvp;
      broadcastRoom(room, { type: 'room_settings', pvp: room.pvp });
      break;
    }

    case 'profile': {
      const room = rooms.get(client.roomCode);
      client.name = String(msg.name || client.name || 'Player').slice(0, 20);
      if (msg.avatar) client.avatar = msg.avatar;
      if (room) {
        broadcastRoom(room, {
          type: 'player_profile',
          id: client.id,
          name: client.name,
          avatar: client.avatar,
        }, client.id);
      }
      break;
    }

    case 'state': {
      const room = rooms.get(client.roomCode);
      if (!room || !msg.state) return;
      client.state = msg.state;
      broadcastRoom(room, { type: 'state', id: client.id, state: msg.state }, client.id);
      break;
    }

    case 'shoot': {
      const room = rooms.get(client.roomCode);
      if (!room) return;
      broadcastRoom(room, {
        type: 'shoot',
        id: client.id,
        ox: msg.ox, oy: msg.oy, oz: msg.oz,
        hx: msg.hx, hy: msg.hy, hz: msg.hz,
        snd: typeof msg.snd === 'string' ? msg.snd.slice(0, 24) : null,
        hitVehIdx: typeof msg.hitVehIdx === 'number' ? msg.hitVehIdx : -1,
        hitId: room.pvp ? msg.hitId : null,
        dmg: room.pvp ? Math.min(40, Number(msg.dmg) || 20) : 0,
      }, client.id);
      break;
    }

    case 'world_state': {
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id || !msg.world) return;
      broadcastRoom(room, { type: 'world_state', world: msg.world }, client.id);
      break;
    }

    case 'event': {
      const room = rooms.get(client.roomCode);
      if (!room || !msg.ev || typeof msg.ev !== 'object') return;
      broadcastRoom(room, { type: 'event', id: client.id, ev: msg.ev }, client.id);
      break;
    }

    case 'chat': {
      const room = rooms.get(client.roomCode);
      if (!room) return;
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      broadcastRoom(room, { type: 'chat', id: client.id, name: client.name, text });
      break;
    }
  }
}

function getOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) }));
    return;
  }
  if (urlPath === '/robots.txt') {
    const body = `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${getOrigin(req)}/sitemap.xml\n`;
    res.writeHead(200, { 'Content-Type': MIME['.txt'], 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  if (urlPath === '/sitemap.xml') {
    const origin = getOrigin(req);
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${origin}/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`;
    res.writeHead(200, { 'Content-Type': MIME['.xml'], 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  if (urlPath === '/favicon.ico') {
    const fav = path.join(ROOT, 'favicon.svg');
    return fs.stat(fav, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(204); res.end(); return; }
      sendFile(req, res, fav, st);
    });
  }
  if (urlPath === '/api/rooms') {
    const summary = [...rooms.values()].map(r => ({
      code: r.code,
      players: r.clients.size,
      pvp: r.pvp,
    }));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ rooms: summary }));
    return;
  }

  let filePath = path.resolve(ROOT, '.' + (urlPath === '/' ? '/index.html' : urlPath));
  const rel = path.relative(ROOT, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, st) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (st.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      return fs.stat(filePath, (err2, st2) => {
        if (err2 || !st2.isFile()) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        sendFile(req, res, filePath, st2);
      });
    }
    if (!st.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    sendFile(req, res, filePath, st);
  });
});

const ASSET_CACHE_RE = /\.(glb|gltf|wav|mp3|png|jpg|jpeg|svg|webp)$/i;
function sendFile(req, res, filePath, st) {
  const ext = path.extname(filePath).toLowerCase();
  const cacheControl = ASSET_CACHE_RE.test(ext) ? 'public, max-age=86400' : 'no-cache';
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const client = {
    id: 'p' + (nextClientNum++),
    socket,
    closed: false,
    roomCode: null,
    name: 'Player',
    avatar: {},
    state: null,
  };
  let buf = Buffer.alloc(0);

  const cleanup = () => {
    if (client.closed) return;
    client.closed = true;
    leaveCurrentRoom(client);
    try { socket.destroy(); } catch {}
  };

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;
      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        payloadLen = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const need = offset + (masked ? 4 : 0) + payloadLen;
      if (buf.length < need) return;
      let payload = buf.subarray(offset + (masked ? 4 : 0), need);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const out = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) out[i] = payload[i] ^ mask[i & 3];
        payload = out;
      }
      buf = buf.subarray(need);

      if (opcode === 0x8) { cleanup(); return; }
      if (opcode === 0x9) { try { socket.write(encodeFrame(0xA, payload)); } catch {} continue; }
      if (opcode === 0x1 || opcode === 0x0) {
        try { handleMessage(client, JSON.parse(payload.toString('utf8'))); } catch {}
      }
    }
  });
  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`FreeCity Multiplayer Server running at http://localhost:${PORT}/`);
});
