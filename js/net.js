// Brasa: peer-to-peer transport. The host's browser is the server; PeerJS cloud only brokers the connection.
export const peerId = (code) => 'brasa-' + String(code).toLowerCase();
export const mkCode = () => [...Array(4)].map(() => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
export const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f<>&"]/g, '').trim().slice(0, 16);

export class Host {
  constructor(h) {
    this.h = h; this.conns = new Map(); this.peer = null; this.code = null; this.closed = false; this.seq = 0; this.seen = new Map();
    // A tab closed without saying goodbye is noticed by silence.
    this.hb = setInterval(() => {
      const now = performance.now();
      for (const [c, pid] of this.conns) if (now - (this.seen.get(c) || now) > 7000) { this.drop(c); try { c.close(); } catch (e) { /* ok */ } }
    }, 1000);
  }
  start() {
    if (!window.Peer) { this.h.onStatus('Não consegui carregar o modo online. Recarregue a página.', true); return; }
    const open = () => {
      this.code = mkCode();
      const me = (this.peer = new window.Peer(peerId(this.code), { debug: 0 }));
      me.on('open', () => { if (this.peer === me) this.h.onReady(this.code); });
      me.on('error', (e) => {
        if (this.peer !== me || this.closed) return;
        if (e.type === 'unavailable-id') { me.destroy(); open(); }
        else if (e.type !== 'peer-unavailable') this.h.onStatus('Problema com o servidor de salas (' + e.type + ').', false);
      });
      me.on('disconnected', () => {
        if (this.peer === me && !this.closed && !me.destroyed) setTimeout(() => { try { if (this.peer === me && !me.destroyed) me.reconnect(); } catch (x) { /* retry later */ } }, 1500);
      });
      me.on('connection', (c) => {
        c.on('data', (d) => this.data(c, d));
        c.on('close', () => this.drop(c));
        c.on('error', () => this.drop(c));
      });
    };
    open();
  }
  data(c, d) {
    if (this.closed || !d || typeof d !== 'object') return;
    this.seen.set(c, performance.now());
    const pid = this.conns.get(c);
    if (d.t === 'bye') { this.drop(c); return; }
    if (d.t === 'hb') return;
    if (d.t === 'hello') {
      if (pid) { this.send(pid, { t: 'welcome', id: pid, code: this.code }); return; }
      const res = this.h.onHello(cleanName(d.name) || 'Jogador', d);
      if (!res) { try { c.send({ t: 'full' }); } catch (e) { /* closed */ } setTimeout(() => c.close(), 400); return; }
      this.conns.set(c, res);
      this.send(res, { t: 'welcome', id: res, code: this.code });
      return;
    }
    if (pid) this.h.onData(pid, d);
  }
  drop(c) {
    const pid = this.conns.get(c);
    if (!pid) return;
    this.conns.delete(c); this.seen.delete(c);
    this.h.onClose(pid);
  }
  connOf(pid) { for (const [c, p] of this.conns) if (p === pid) return c; return null; }
  send(pid, msg) {
    const c = this.connOf(pid);
    if (!c || !c.open) return;
    const dc = c.dataChannel;
    if (dc && dc.bufferedAmount > 262144 && msg.t === 's') return; // drop snapshots for a slow link
    try { c.send(msg); } catch (e) { /* closed */ }
  }
  pids() { return [...this.conns.values()]; }
  close() { this.closed = true; clearInterval(this.hb); for (const c of this.conns.keys()) try { c.close(); } catch (e) { /* ok */ } if (this.peer) try { this.peer.destroy(); } catch (e) { /* ok */ } }
}

export class Client {
  constructor(h) { this.h = h; this.peer = null; this.conn = null; this.joined = false; this.closed = false; }
  join(code, hello) {
    if (!window.Peer) { this.h.onLost('Não consegui carregar o modo online. Recarregue a página.'); return; }
    this.code = code;
    const me = (this.peer = new window.Peer({ debug: 0 }));
    me.on('open', () => {
      if (this.peer !== me) return;
      const cn = (this.conn = me.connect(peerId(code), { serialization: 'json', reliable: false }));
      cn.on('open', () => {
        if (this.conn !== cn) return;
        const say = () => { try { cn.send({ t: 'hello', ...hello() }); } catch (e) { /* retry */ } };
        say();
        this.helloT = setInterval(() => { if (!this.joined) say(); }, 800);
      });
      cn.on('data', (d) => {
        if (this.conn !== cn || !d || typeof d !== 'object') return;
        if (d.t === 'welcome' && !this.joined) {
          this.joined = true; clearInterval(this.helloT); clearTimeout(this.joinT);
          this.hbT = setInterval(() => this.send({ t: 'hb' }), 1000);
          this.h.onWelcome(String(d.id)); return;
        }
        if (d.t === 'full') { this.fail('A sala está cheia.'); return; }
        if (this.joined) this.h.onData(d);
      });
      cn.on('close', () => { if (this.conn === cn) this.fail('A sala fechou.'); });
      cn.on('error', () => { if (this.conn === cn) this.fail('A conexão caiu.'); });
    });
    me.on('error', (e) => {
      if (this.peer !== me || this.joined) return;
      this.fail(e.type === 'peer-unavailable' ? 'Sala ' + code + ' não encontrada. Confira o código.' : 'Erro de conexão (' + e.type + '). Tente de novo.');
    });
    me.on('disconnected', () => { if (this.peer === me && this.joined && !this.closed) try { me.reconnect(); } catch (x) { /* ignore */ } });
    this.joinT = setTimeout(() => { if (!this.joined) this.fail('Não consegui entrar na sala ' + code + '. Tente de novo.'); }, 15000);
  }
  send(msg) { if (this.conn && this.conn.open) try { this.conn.send(msg); } catch (e) { /* closed */ } }
  fail(reason) {
    if (this.closed) return;
    this.close();
    this.h.onLost(reason);
  }
  close() {
    if (this.conn && this.conn.open && !this.closed) try { this.conn.send({ t: 'bye' }); } catch (e) { /* closed */ }
    this.closed = true; clearInterval(this.helloT); clearTimeout(this.joinT); clearInterval(this.hbT);
    if (this.conn) try { this.conn.close(); } catch (e) { /* ok */ }
    if (this.peer) try { this.peer.destroy(); } catch (e) { /* ok */ }
  }
}
