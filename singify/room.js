'use strict';
/* Rooms: phones meet on free public message relays. Everything is encrypted with a key made from the share code. */
class Relay {                                   // the small part of MQTT 3.1.1 this app needs
  constructor(url, topic, onData, onLink) { Object.assign(this, { url, topic, onData, onLink, up: false, dead: false, wait: 1000 }); this.open(); }
  open() {
    if (this.dead) return; let ws; this.buf = new Uint8Array(0);
    try { ws = this.ws = new WebSocket(this.url, 'mqtt'); } catch { return this.again(); }
    ws.binaryType = 'arraybuffer';
    const slow = setTimeout(() => ws.close(), 12000);
    ws.onopen = () => { const id = this.str('lo' + Math.random().toString(36).slice(2, 14)), open = this.url.includes('shiftr.io') ? this.str('public') : null; this.pkt(0x10, [...this.str('MQTT'), 4, open ? 0xc2 : 2, 0, 40, ...id, ...(open ? [...open, ...open] : [])]); };   // shiftr's public relay wants the name and password "public"
    ws.onmessage = e => {
      const n = new Uint8Array(e.data), b = new Uint8Array(this.buf.length + n.length); b.set(this.buf); b.set(n, this.buf.length); this.buf = b;
      for (;;) {
        const B = this.buf; let len = 0, mul = 1, i = 1, c; if (B.length < 2) return;
        do { if (i >= B.length) return; if (i > 4) return ws.close(); c = B[i++]; len += (c & 127) * mul; mul *= 128; } while (c & 128);
        if (B.length < i + len) return; const type = B[0] >> 4, body = B.slice(i, i + len); this.buf = B.slice(i + len);
        if (type === 2) { if (body[1]) return ws.close(); this.pkt(0x82, [0, 1, ...this.str(this.topic), 0]); }
        else if (type === 9) { clearTimeout(slow); this.up = true; this.wait = 1000; clearInterval(this.beat); this.beat = setInterval(() => this.pkt(0xc0, []), 25000); this.onLink(); }
        else if (type === 3) { const tl = body[0] << 8 | body[1]; this.onData(body.slice(2 + tl + ((B[0] & 6) ? 2 : 0))); }
      }
    };
    ws.onclose = () => { clearTimeout(slow); clearInterval(this.beat); const was = this.up; this.up = false; if (this.ws === ws) { if (was) this.onLink(); this.again(); } };
    ws.onerror = () => { };
  }
  again() { if (this.dead) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.open(), this.wait); this.wait = Math.min(20000, this.wait * 1.8); }
  str(s) { const b = new TextEncoder().encode(s); return [b.length >> 8, b.length & 255, ...b]; }
  pkt(head, body) { if (!this.ws || this.ws.readyState !== 1) return; let n = body.length; const L = []; do { let d = n % 128; n = Math.floor(n / 128); L.push(n ? d | 128 : d); } while (n); const o = new Uint8Array(1 + L.length + body.length); o[0] = head; o.set(L, 1); o.set(body, 1 + L.length); this.ws.send(o); }
  send(data) { if (!this.up) return; const t = this.str(this.topic), b = new Uint8Array(t.length + data.length); b.set(t); b.set(data, t.length); this.pkt(0x30, b); }
  close() { this.dead = true; clearTimeout(this.timer); clearInterval(this.beat); if (this.ws) this.ws.close(); }
}

class Link {
  static ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  static RELAYS = ['wss://public.cloud.shiftr.io', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
  static newCode() { let s = ''; while (s.length < 6) { const [v] = crypto.getRandomValues(new Uint8Array(1)); if (v < 248) s += Link.ALPHA[v % 31]; } return s; }
  static clean(s) { return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  constructor(onMsg, onLink) { this.onMsg = onMsg; this.onLink = onLink; this.me = Link.newCode() + Link.newCode(); this.seq = 0; this.seen = new Set(); this.relays = []; }
  async open(code) {
    const enc = new TextEncoder(), base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('lungs-out-room-1'), iterations: 200000 }, base, 384));
    if (this.closed) return;
    this.key = await crypto.subtle.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (this.closed) return;
    const topic = 'lungsout/' + [...bits.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
    this.relays = Link.RELAYS.map(u => new Relay(u, topic, d => this.got(d), () => this.onLink(this.up)));
  }
  get up() { return this.relays.some(r => r.up); }
  async send(m) {
    if (!this.key) return; const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, new TextEncoder().encode(JSON.stringify({ ...m, f: this.me, s: ++this.seq }))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); this.relays.forEach(r => r.send(out));
  }
  async got(d) {
    if (d.length < 29 || d.length > 600000) return; let m;
    try { m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: d.slice(0, 12) }, this.key, d.slice(12)))); } catch { return; }
    if (!m || typeof m.f !== 'string' || m.f === this.me) return; const id = m.f + m.s; if (this.seen.has(id)) return;   // the same message arrives once per relay
    this.seen.add(id); if (this.seen.size > 600) this.seen = new Set([...this.seen].slice(-300)); if (!this.closed) this.onMsg(m);
  }
  close() { this.closed = true; this.relays.forEach(r => r.close()); this.relays = []; }
}

const Room = {
  role: null, code: '', link: null, sound: false, st: null, members: {}, rev: 0, lastHost: 0, off: 0, pings: [], est: 0, at: 0, note: '',
  save() { save('room', this.role ? { code: this.code, role: this.role, sound: this.sound, at: Date.now() } : null); },
  begin(role, code, sound) {
    this.quiet(); this.role = role; this.code = code; this.pts = 0; this.sound = !!sound; this.st = null; this.members = {}; this.pings = []; this.lastHost = 0; this.rev = 0; this.lyFor = ''; this.note = 'Connecting';
    document.body.classList.toggle('guest', role === 'guest'); document.body.classList.add('inroom');
    this.link = new Link(m => !this.link ? 0 : role === 'host' ? this.asHost(m) : this.asGuest(m), () => this.linked());
    this.link.open(code).catch(() => { this.note = 'This browser cannot open rooms'; renderRoom(); });
    this.t1 = setInterval(() => this.beat(), 2000); this.started = Date.now(); this.save(); renderRoom();
    if (role === 'guest') { this.mine = queue; queue = []; if (cur) stop(); else idle(); renderQueue(); } else if (!cur) idle();
  },
  quiet() { clearInterval(this.t1); if (this.link) this.link.close(); this.link = null; },
  leave(why) {
    const g = this.role === 'guest', l = this.link; if (!this.role) return; Cam.closed();
    clearInterval(this.t1); if (l) { l.send({ k: 'bye' }); setTimeout(() => l.close(), 600); } this.link = null; this.role = null; this.st = null; this.save();
    document.body.classList.remove('guest', 'inroom'); if (g) { queue = this.mine || []; stop(); renderQueue(); } else if (!cur) idle(); renderRoom(); if (why) toast(why);
  },
  linked() { if (!this.link) return; this.note = this.link && this.link.up ? '' : 'Reconnecting'; if (this.link && this.link.up) { if (this.role === 'guest') { for (let i = 0; i < 4; i++) setTimeout(() => this.ping(), i * 350); } else this.push(); } renderRoom(); },
  beat() {
    if (this.role === 'host') { const now = Date.now(); let gone = false; for (const [k, m] of Object.entries(this.members)) if (now - m.at > 20000) { delete this.members[k]; Cam.drop(k); gone = true; } if (gone) renderRoom(); this.push(); return; }
    this.n = (this.n || 0) + 1; if (this.n % 2) this.ping();
    if (this.link && this.link.up) { const quiet = Date.now() - (this.lastHost || this.started), n = quiet < 12000 ? '' : this.lastHost ? 'Waiting for the host to come back' : 'No room is open with this code. Check the code, and that the host still has the app open.'; if (n !== this.note) { this.note = n; renderRoom(); if (!cur) idle(); } }
  },
  ping() { this.link && this.link.send({ k: 'ping', t0: Date.now(), name: S.singer || '', pts: this.pts || 0 }); },

  /* host */
  pack: q => ({ id: q.id, kind: q.kind, vid: q.vid, title: q.title, artist: q.artist, singer: q.singer, by: q.by, named: !!q.named }),
  push() { if (this.role !== 'host' || !this.link) return; this.link.send({ k: 'st', cur: cur && this.pack(cur), t: cur ? P.time() : 0, dur: P.dur(), at: Date.now(), on: playing, rate: speed, q: queue.slice(0, 80).map(this.pack), ly: this.rev, state: lyr ? lyr.state : '', m: this.board() }); },
  board() { return [[S.singer || 'Host', this.pts || 0], ...Object.values(this.members).map(m => [m.name, m.pts || 0])]; },
  myPoints(n) { this.pts = n; if (this.role === 'guest') this.ping(); else { this.push(); renderRoom(); } },
  words() { if (this.role !== 'host') return; this.rev++; this.sendWords(); this.push(); },
  sendWords() { if (this.link && cur && lyr) this.link.send({ k: 'ly', rev: this.rev, id: cur.id, offset: lyr.offset, lines: lyr.lines.map(l => [l.start, l.end, l.text, l.est ? 1 : 0, l.words.map(w => [w.t, +w.s.toFixed(2), +w.e.toFixed(2)])]) }); },
  asHost(m) {
    if (m.k === 'ping') { const fresh = !this.members[m.f], name = txt(m.name, 24) || 'Guest'; if (fresh && Object.keys(this.members).length > 60) return; if (fresh || this.members[m.f].name !== name) { this.members[m.f] = { ...this.members[m.f], name, at: Date.now() }; if (fresh) toast(`${name} joined the room`); this.push(); renderRoom(); } const me = this.members[m.f], pts = Math.max(0, Math.min(10000, Math.round(num(m.pts)))); me.at = Date.now(); if (me.pts !== pts) { me.pts = pts; renderRoom(); } this.link.send({ k: 'pong', to: m.f, t0: m.t0, t1: Date.now() }); }
    else if (m.k === 'cam') Cam.got(m);
    else if (m.k === 'want') { if (Date.now() - (this.sentAt || 0) > 700) { this.sentAt = Date.now(); this.sendWords(); } }
    else if (m.k === 'add') { const q = song(m.song); if (!q || q.kind !== 'yt' || queue.length >= 80) return; q.by = m.f; q.id = uid(); queue.push(q); if (S.turns) takeTurns(); saveQueue(); toast(`${q.singer || 'A guest'} added ${q.title}`); if (!cur) idle(); }
    else if (m.k === 'del') { const i = queue.findIndex(q => q.id === m.id && q.by === m.f); if (i >= 0) { queue.splice(i, 1); saveQueue(); if (!cur) idle(); } }
    else if (m.k === 'bye' && this.members[m.f]) { toast(`${this.members[m.f].name} left`); delete this.members[m.f]; Cam.drop(m.f); renderRoom(); this.push(); }
  },

  /* guest */
  asGuest(m) {
    if (m.k === 'pong' && m.to === this.link.me) { const now = Date.now(), rtt = now - m.t0; this.pings = [...this.pings, { rtt, off: m.t1 - (m.t0 + now) / 2 }].slice(-10); this.off = this.pings.reduce((a, b) => b.rtt < a.rtt ? b : a).off; }
    else if (m.k === 'st') {
      const c = m.cur ? song(m.cur) : null; if (m.cur && !c) return;
      const first = !this.st, old = this.st; if (old && m.f === old.f && m.s < old.s) return; this.lastHost = Date.now(); if (this.note) { this.note = ''; renderRoom(); }
      this.st = { f: m.f, s: m.s, id: c && c.id, t: num(m.t), dur: num(m.dur), at: num(m.at), on: !!m.on, rate: Math.min(2, Math.max(0.25, num(m.rate) || 1)), ly: m.ly, state: m.state, m: (Array.isArray(m.m) ? m.m : []).slice(0, 62).filter(Array.isArray).map(x => [txt(x[0], 24), num(x[1])]) };
      Cam.host();
      if (JSON.stringify(old && old.m) !== JSON.stringify(this.st.m)) renderRoom();
      const q = (Array.isArray(m.q) ? m.q : []).slice(0, 80).map(song).filter(Boolean), nq = JSON.stringify(q) !== JSON.stringify(queue); if (nq) { queue = q; renderQueue(); }
      if (!c) { if (cur) { const bits = finishScore(cur); stop(); idle(bits); } else if (first || nq) idle(); return; }
      const had = cur && cur.id === c.id; if (!had) this.follow(c); else if (cur.title !== c.title) { Object.assign(cur, { title: c.title, artist: c.artist }); showNow(); }
      const ly = `${c.id}:${m.ly}`; if (this.lyFor !== ly) { if (m.state === 'ready') { if (Date.now() - (this.asked || 0) > 1500) { this.asked = Date.now(); this.link.send({ k: 'want' }); } } else if (!lyr || lyr.state !== m.state) { lyr = { state: m.state === 'choose' ? 'choose' : 'looking', lines: [], offset: 0, choices: [] }; layPages(); renderWords(); } }
      this.steer();
    }
    else if (m.k === 'cam') Cam.answered(m);
    else if (m.k === 'ly' && cur && m.id === cur.id && Array.isArray(m.lines)) {
      const lines = m.lines.slice(0, 600).filter(l => Array.isArray(l) && Array.isArray(l[4]) && l[4].length).map(l => ({ start: num(l[0]), end: num(l[1]), text: txt(l[2], 400), est: !!l[3], words: l[4].slice(0, 120).map(w => ({ t: txt(w[0], 80, true), s: num(w[1]), e: num(w[2]) })) }));
      this.lyFor = `${m.id}:${m.rev}`; setLyrics({ lines, offset: num(m.offset), from: 'the host' });
    }
    else if (m.k === 'bye' && this.st && m.f === this.st.f) this.leave('The host closed the room');
  },
  follow(c) { this.pts = 0; this.lyFor = ''; this.est = null; speed = this.st.rate; playItem(c.kind === 'yt' && this.sound ? { ...c, named: true } : { ...c, kind: 'remote', was: c.kind, named: true }); },
  setSound(v) { this.sound = v; this.save(); if (cur) { const c = { ...cur, kind: cur.was || cur.kind }; delete c.was; this.follow(c); } renderRoom(); },
  target() { const s = this.st; return s ? Math.max(0, s.t + (s.on ? (Date.now() + this.off - s.at) / 1000 * s.rate : 0)) : 0; },
  time() { const now = performance.now(), g = this.target(); if (this.est == null || Math.abs(g - this.est) > 0.5 || !this.st || !this.st.on) this.est = g; else { this.est += (now - this.at) / 1000 * this.st.rate; this.est += (g - this.est) * 0.05; } this.at = now; return this.est; },
  steer() {
    const s = this.st; if (speed !== s.rate) { speed = s.rate; if (yt && yt.setPlaybackRate) yt.setPlaybackRate(speed); }
    if (cur && cur.kind === 'remote') { if (playing !== s.on) setPlaying(s.on); return; }
    if (!cur || cur.kind !== 'yt' || !yt || !yt.getPlayerState || stage.classList.contains('break')) return;
    const ps = yt.getPlayerState(), now = Date.now();
    if (!s.on) { if (ps === 1) yt.pauseVideo(); return; }
    if (ps === 2 || ps === 5) { if (now - (this.poked || 0) > 3000) { this.poked = now; yt.seekTo(this.target(), true); yt.playVideo(); } return; }
    if (ps === 1) { const d = this.target() - yt.getCurrentTime(); if (Math.abs(d) > 0.45 && now - (this.jumped || 0) > 5000) { this.jumped = now; P.seek(this.target() + 0.2, true); } }
  },
};
const num = v => (Number.isFinite(+v) ? +v : 0), txt = (v, n, raw) => { v = typeof v === 'string' ? v.slice(0, n) : ''; return raw ? v : v.trim(); };
// Anything that arrives from another phone is checked before it is used.
function song(q) {
  if (!q || typeof q !== 'object' || !['yt', 'file', 'demo'].includes(q.kind) || (q.kind === 'yt' && !/^[\w-]{11}$/.test(q.vid || ''))) return null;
  return { id: txt(q.id, 40), kind: q.kind, vid: q.kind === 'yt' ? q.vid : undefined, title: txt(q.title, 160) || 'Song', artist: txt(q.artist, 120), singer: txt(q.singer, 24), by: txt(q.by, 24) || undefined, named: q.named !== false };
}
