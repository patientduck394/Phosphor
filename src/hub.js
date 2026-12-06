// The live connection hub: a Durable Object that holds every open WebSocket.
// The Worker sends it events to hand out ("publish"), and asks it who is online. It remembers nothing on disk:
// each socket carries its own little note (who it belongs to, who to tell about it going online or offline).

export class Hub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  sockets(uid) {
    return this.state.getWebSockets('u:' + uid);
  }
  send(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch (e) {
      /* a socket that is closing */
    }
  }
  statusOf(uid) {
    const list = this.sockets(uid);
    if (!list.length) return 'offline';
    // the most "present" status wins (online beats idle beats dnd)
    const order = { online: 0, relaxing: 1, gaming: 1, listening: 1, focusing: 1, idle: 2, dnd: 3, invisible: 4 };
    let best = 'invisible';
    for (const ws of list) {
      const a = ws.deserializeAttachment() || {};
      const s = a.status || 'online';
      if ((order[s] ?? 0) < (order[best] ?? 4)) best = s;
    }
    return best;
  }
  announce(uid, audience) {
    const s = this.statusOf(uid);
    const shown = s === 'invisible' ? 'offline' : s;
    for (const other of audience || []) {
      if (other === uid) continue;
      for (const ws of this.sockets(other)) this.send(ws, { t: 'presence', d: { user_id: uid, status: shown } });
    }
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/connect') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const uid = Number(req.headers.get('x-uid'));
      let audience = [];
      try {
        audience = JSON.parse(req.headers.get('x-audience') || '[]');
      } catch (e) {
        /* none */
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const first = this.sockets(uid).length === 0;
      this.state.acceptWebSocket(server, ['u:' + uid]);
      server.serializeAttachment({ uid, audience, status: 'online' });
      this.send(server, { t: 'hello', d: { user_id: uid } });
      if (first) this.announce(uid, audience);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/publish' && req.method === 'POST') {
      const { to, event } = await req.json();
      const text = JSON.stringify(event);
      let n = 0;
      for (const uid of to || []) {
        for (const ws of this.sockets(uid)) {
          try {
            ws.send(text);
            n++;
          } catch (e) {
            /* closing */
          }
        }
      }
      return Response.json({ sent: n });
    }
    if (url.pathname === '/online' && req.method === 'POST') {
      const { ids } = await req.json();
      const out = {};
      for (const id of ids || []) {
        const s = this.statusOf(id);
        out[id] = s === 'invisible' ? 'offline' : s;
      }
      return Response.json(out);
    }
    if (url.pathname === '/kick' && req.method === 'POST') {
      const { uid } = await req.json();
      for (const ws of this.sockets(uid)) {
        try {
          ws.close(4001, 'signed out');
        } catch (e) {
          /* ignore */
        }
      }
      return Response.json({ ok: true });
    }
    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    let m;
    try {
      m = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch (e) {
      return;
    }
    const a = ws.deserializeAttachment() || {};
    if (m.op === 'ping') this.send(ws, { t: 'pong', d: {} });
    else if (m.op === 'status' && ['online', 'idle', 'dnd', 'invisible', 'relaxing', 'gaming', 'listening', 'focusing'].includes(m.status)) {
      a.status = m.status;
      ws.serializeAttachment(a);
      this.announce(a.uid, a.audience);
    }
  }
  async webSocketClose(ws) {
    const a = ws.deserializeAttachment() || {};
    // (the closing socket may still be in the list for a moment, so look again after it is gone)
    setTimeout(() => {}, 0);
    if (a.uid && !this.sockets(a.uid).filter((s) => s !== ws).length) {
      this.dropVoice(a.uid);
      const shown = 'offline';
      for (const other of a.audience || []) for (const w of this.sockets(other)) this.send(w, { t: 'presence', d: { user_id: a.uid, status: shown } });
    }
  }
  // someone's last tab closed while they were in a voice channel: take them out of it and tell the server
  async dropVoice(uid) {
    try {
      const v = await this.env.DB.prepare('SELECT * FROM voice_states WHERE user_id=?').bind(uid).first();
      if (!v) return;
      await this.env.DB.prepare('DELETE FROM voice_states WHERE user_id=?').bind(uid).run();
      const mem = (await this.env.DB.prepare('SELECT user_id FROM members WHERE server_id=?').bind(v.server_id).all()).results;
      for (const r of mem) for (const w of this.sockets(r.user_id)) this.send(w, { t: 'voice_state', d: { channel_id: v.channel_id, server_id: v.server_id, user_id: uid, left: true } });
    } catch (e) {
      console.error('dropVoice', e && e.message);
    }
  }
  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
