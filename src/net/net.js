import Peer from 'peerjs';

/**
 * Thin PeerJS wrapper. The host is authoritative for the session seed and for
 * the monster; clients only send their own transform and events.
 * Voice goes host <-> each client (participants do not hear each other).
 */
export class Net {
  constructor() {
    this.peer = null;
    this.isHost = false;
    this.roomId = '';
    this.hostConn = null;
    this.conns = [];
    this.micStream = null;
    this.remoteAudio = [];
    this.name = '탐사대원';
    this.cbs = {};
    this.connected = false;
  }

  on(event, fn) {
    this.cbs[event] = fn;
    return this;
  }

  _emit(event, ...args) {
    this.cbs[event]?.(...args);
  }

  _createPeer() {
    return new Promise((resolve, reject) => {
      try {
        this.peer = new Peer(undefined, { debug: 0 });
      } catch (e) {
        reject(e);
        return;
      }
      const timer = setTimeout(() => reject(new Error('timeout')), 15000);
      this.peer.on('open', (id) => {
        clearTimeout(timer);
        resolve(id);
      });
      this.peer.on('error', (err) => {
        clearTimeout(timer);
        this._emit('error', err);
        reject(err);
      });
      this.peer.on('call', (call) => {
        call.answer(this.micStream || undefined);
        call.on('stream', (stream) => this._playRemote(stream));
      });
      this.peer.on('disconnected', () => this._emit('status', '연결 끊김'));
    });
  }

  async host(name) {
    this.name = name;
    this.isHost = true;
    const id = await this._createPeer();
    this.roomId = id;
    this.connected = true;
    this.peer.on('connection', (conn) => this._accept(conn));
    return id;
  }

  _accept(conn) {
    this.conns.push(conn);
    conn.on('open', () => {
      this._emit('join', { id: conn.peer, name: '탐사대원' });
      if (this.micStream) this.peer.call(conn.peer, this.micStream);
    });
    conn.on('data', (data) => this._handle(data, conn));
    conn.on('close', () => {
      this.conns = this.conns.filter((c) => c !== conn);
      this._emit('leave', { id: conn.peer });
    });
    conn.on('error', () => {});
  }

  async join(code, name) {
    this.name = name;
    this.isHost = false;
    await this._createPeer();
    this.roomId = code.trim();
    this.connected = true;
    const conn = this.peer.connect(this.roomId, { reliable: true, serialization: 'json' });
    this.hostConn = conn;
    conn.on('open', () => {
      conn.send({ t: 'hello', name });
      if (this.micStream) this.peer.call(this.roomId, this.micStream);
      this._emit('joined');
    });
    conn.on('data', (data) => this._handle(data, conn));
    conn.on('close', () => this._emit('status', '호스트 연결 종료'));
    conn.on('error', (e) => this._emit('error', e));
  }

  _handle(data, conn) {
    if (!data || typeof data !== 'object') return;
    if (this.isHost && data.t === 'relay') {
      this._broadcast(data.payload, conn);
      return;
    }
    this._emit(data.t, data, conn);
  }

  send(data, conn = null) {
    const payload = conn ? data : data;
    if (this.isHost) {
      if (conn) conn.send(payload);
      else this._broadcast(payload, null);
    } else if (this.hostConn?.open) {
      this.hostConn.send(payload);
    }
  }

  _broadcast(data, exclude) {
    for (const c of this.conns) {
      if (c === exclude) continue;
      if (c.open) c.send(data);
    }
  }

  broadcast(data) {
    if (this.isHost) this._broadcast(data, null);
    else this.send(data);
  }

  /** Client -> everyone (host relays). */
  relay(data) {
    if (this.isHost) this._broadcast(data, null);
    else if (this.hostConn?.open) this.hostConn.send({ t: 'relay', payload: data });
  }

  playerCount() {
    return 1 + (this.isHost ? this.conns.length : this.hostConn?.open ? 1 : 0);
  }

  async enableMic() {
    if (this.micStream) return this.micStream;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      this.micStream = stream;
      if (this.peer) {
        const targets = this.isHost ? this.conns.map((c) => c.peer) : this.hostConn?.open ? [this.roomId] : [];
        targets.forEach((p) => {
          try {
            this.peer.call(p, stream);
          } catch (e) {
            /* ignore */
          }
        });
      }
      return stream;
    } catch (e) {
      this._emit('error', { type: 'mic' });
      return null;
    }
  }

  _playRemote(stream) {
    try {
      const el = new Audio();
      el.srcObject = stream;
      el.autoplay = true;
      el.playsInline = true;
      el.play().catch(() => {});
      this.remoteAudio.push(el);
      this._emit('voice', true);
    } catch (e) {
      /* ignore */
    }
  }

  destroy() {
    this.conns.forEach((c) => c.close());
    this.conns = [];
    this.hostConn?.close();
    this.hostConn = null;
    this.remoteAudio.forEach((a) => {
      a.srcObject = null;
    });
    this.remoteAudio = [];
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.peer?.destroy();
    this.peer = null;
    this.connected = false;
    this.roomId = '';
  }
}
