// Multiplayer Room Client for FreeCity
// Uses WebSocket /ws when served via node server.js, and gracefully falls back
// to same-browser multi-tab BroadcastChannel room sync if opened on a static HTTP server.

export function createMultiplayerClient(handlers = {}) {
  let ws = null;
  let bc = null;
  let mode = 'offline'; // 'ws' | 'local' | 'offline'
  let roomCode = '';
  let selfId = 'local-' + Math.random().toString(36).slice(2, 8);
  let hostId = '';
  let pvp = false;
  let pingMs = 0;
  let pingTimer = null;
  let heartbeatTimer = null;
  let lastProfile = { name: 'Player', avatar: {} };
  let lastState = null;

  const emit = (fn, ...args) => { try { handlers[fn]?.(...args); } catch {} };

  function getWsUrl(customUrl = '') {
    if (customUrl && /^wss?:\/\//i.test(customUrl)) return customUrl;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/ws`;
  }

  function closeLocalChannel() {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    if (bc) {
      try { bc.postMessage({ type: 'player_left', id: selfId, name: lastProfile.name }); } catch {}
      try { bc.close(); } catch {}
      bc = null;
    }
  }

  function disconnectWs() {
    clearInterval(pingTimer);
    pingTimer = null;
    if (ws) {
      try { ws.onclose = null; ws.close(); } catch {}
      ws = null;
    }
  }

  function startLocalRoom(code, isCreate, pvpOpt = false) {
    closeLocalChannel();
    mode = 'local';
    roomCode = code;
    hostId = isCreate ? selfId : '';
    pvp = !!pvpOpt;

    const regKey = 'freecity_local_room_' + code;
    if (isCreate) {
      try { localStorage.setItem(regKey, JSON.stringify({ hostId: selfId, pvp, createdAt: Date.now() })); } catch {}
    } else {
      try {
        const meta = JSON.parse(localStorage.getItem(regKey) || 'null');
        if (!meta) {
          mode = 'offline';
          roomCode = '';
          emit('onError', `No local room "${code}" found. Start "node server.js" for online play, or Create Room in another tab.`);
          return;
        }
        hostId = meta.hostId || '';
        pvp = !!meta.pvp;
      } catch {}
    }

    bc = new BroadcastChannel('freecity_mp_' + code);
    const localPeers = new Map();

    bc.onmessage = e => {
      const m = e.data;
      if (!m || m.id === selfId) return;
      if (m.type === 'hello') {
        const isNew = !localPeers.has(m.id);
        localPeers.set(m.id, { id: m.id, name: m.name, avatar: m.avatar, state: m.state });
        if (isNew) {
          emit('onPlayerJoined', { id: m.id, name: m.name, avatar: m.avatar, state: m.state });
        }
        // Reply with own info so the newcomer gets full roster
        if (!m.reply) {
          bc.postMessage({
            type: 'hello', reply: true, id: selfId,
            name: lastProfile.name, avatar: lastProfile.avatar, state: lastState,
          });
        }
      } else if (m.type === 'state') {
        emit('onState', m.id, m.state);
      } else if (m.type === 'profile') {
        emit('onPlayerProfile', m.id, m.name, m.avatar);
      } else if (m.type === 'shoot') {
        emit('onShoot', m);
      } else if (m.type === 'world_state') {
        emit('onWorldState', m.world);
      } else if (m.type === 'event') {
        emit('onEvent', m.id, m.ev);
      } else if (m.type === 'chat') {
        emit('onChat', m);
      } else if (m.type === 'room_settings') {
        pvp = !!m.pvp;
        emit('onSettings', { pvp });
      } else if (m.type === 'player_left') {
        localPeers.delete(m.id);
        emit('onPlayerLeft', m.id, m.name);
      }
    };

    emit('onJoined', {
      roomCode,
      selfId,
      hostId,
      pvp,
      mode: 'local',
      players: [{ id: selfId, name: lastProfile.name, avatar: lastProfile.avatar, state: lastState }],
    });

    bc.postMessage({
      type: 'hello', reply: false, id: selfId,
      name: lastProfile.name, avatar: lastProfile.avatar, state: lastState,
    });
    heartbeatTimer = setInterval(() => {
      if (bc && mode === 'local') {
        bc.postMessage({ type: 'hello', reply: true, id: selfId, name: lastProfile.name, avatar: lastProfile.avatar, state: lastState });
      }
    }, 3000);
  }

  function connectWs(customUrl = '') {
    return new Promise((resolve, reject) => {
      if (ws && ws.readyState === WebSocket.OPEN) { resolve(ws); return; }
      disconnectWs();
      let settled = false;
      let sock;
      try {
        sock = new WebSocket(getWsUrl(customUrl));
      } catch (err) {
        reject(err);
        return;
      }
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { sock.close(); } catch {}
          reject(new Error('WebSocket timeout'));
        }
      }, 2000);

      sock.onopen = () => {
        clearTimeout(timeout);
        settled = true;
        ws = sock;
        mode = 'ws';
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', t: performance.now() }));
        }, 2500);
        resolve(ws);
      };

      sock.onerror = () => {
        clearTimeout(timeout);
        if (!settled) { settled = true; reject(new Error('WebSocket error')); }
      };

      sock.onclose = () => {
        clearTimeout(timeout);
        const wasOpen = mode === 'ws';
        ws = null;
        clearInterval(pingTimer);
        pingTimer = null;
        if (wasOpen && roomCode) {
          mode = 'offline';
          roomCode = '';
          emit('onDisconnected');
        }
      };

      sock.onmessage = ev => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        switch (m.type) {
          case 'pong':
            pingMs = Math.max(1, Math.round(performance.now() - m.t));
            emit('onPing', pingMs);
            break;
          case 'room_joined':
            roomCode = m.roomCode;
            selfId = m.selfId;
            hostId = m.hostId;
            pvp = !!m.pvp;
            emit('onJoined', { ...m, mode: 'ws' });
            break;
          case 'room_error':
            emit('onError', m.message);
            break;
          case 'room_left':
            roomCode = '';
            emit('onLeft');
            break;
          case 'player_joined':
            emit('onPlayerJoined', m.player);
            break;
          case 'player_left':
            emit('onPlayerLeft', m.id, m.name);
            break;
          case 'host_changed':
            hostId = m.hostId;
            emit('onHostChanged', m.hostId, m.hostName);
            break;
          case 'room_settings':
            pvp = !!m.pvp;
            emit('onSettings', { pvp });
            break;
          case 'player_profile':
            emit('onPlayerProfile', m.id, m.name, m.avatar);
            break;
          case 'state':
            emit('onState', m.id, m.state);
            break;
          case 'shoot':
            emit('onShoot', m);
            break;
          case 'world_state':
            emit('onWorldState', m.world);
            break;
          case 'event':
            emit('onEvent', m.id, m.ev);
            break;
          case 'chat':
            emit('onChat', m);
            break;
        }
      };
    });
  }

  function makeLocalCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  addEventListener('beforeunload', () => { closeLocalChannel(); disconnectWs(); });

  return {
    get status() { return { mode, roomCode, selfId, hostId, pvp, pingMs, isHost: !!selfId && selfId === hostId }; },
    async createRoom({ name, avatar, state, pvp: pvpOpt = false, serverUrl = '' }) {
      lastProfile = { name, avatar };
      lastState = state;
      try {
        await connectWs(serverUrl);
        ws.send(JSON.stringify({ type: 'create_room', name, avatar, state, pvp: pvpOpt }));
      } catch {
        startLocalRoom(makeLocalCode(), true, pvpOpt);
      }
    },
    async joinRoom({ roomCode: code, name, avatar, state, serverUrl = '' }) {
      const clean = String(code || '').trim().toUpperCase();
      if (!clean) { emit('onError', 'Enter a Room Code first.'); return; }
      lastProfile = { name, avatar };
      lastState = state;
      try {
        await connectWs(serverUrl);
        ws.send(JSON.stringify({ type: 'join_room', roomCode: clean, name, avatar, state }));
      } catch {
        startLocalRoom(clean, false);
      }
    },
    leaveRoom() {
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'leave_room' }));
      }
      closeLocalChannel();
      roomCode = '';
      hostId = '';
      mode = 'offline';
      emit('onLeft');
    },
    sendProfile(name, avatar) {
      lastProfile = { name, avatar };
      if (!roomCode) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'profile', name, avatar }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'profile', id: selfId, name, avatar });
      }
    },
    sendState(state) {
      lastState = state;
      if (!roomCode) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'state', state }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'state', id: selfId, state });
      }
    },
    sendShoot(shot) {
      if (!roomCode) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'shoot', ...shot }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'shoot', id: selfId, ...shot });
      }
    },
    sendWorld(world) {
      if (!roomCode || selfId !== hostId) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'world_state', world }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'world_state', id: selfId, world });
      }
    },
    sendEvent(ev) {
      if (!roomCode || !ev) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'event', ev }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'event', id: selfId, ev });
      }
    },
    sendChat(text) {
      if (!roomCode) return;
      const clean = String(text || '').trim().slice(0, 120);
      if (!clean) return;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'chat', text: clean }));
      } else if (mode === 'local' && bc) {
        bc.postMessage({ type: 'chat', id: selfId, name: lastProfile.name, text: clean });
        emit('onChat', { id: selfId, name: lastProfile.name, text: clean });
      }
    },
    setPvp(val) {
      if (!roomCode || selfId !== hostId) return;
      pvp = !!val;
      if (mode === 'ws' && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'room_settings', pvp }));
      } else if (mode === 'local' && bc) {
        try { localStorage.setItem('freecity_local_room_' + roomCode, JSON.stringify({ hostId, pvp })); } catch {}
        bc.postMessage({ type: 'room_settings', id: selfId, pvp });
        emit('onSettings', { pvp });
      }
    },
  };
}
