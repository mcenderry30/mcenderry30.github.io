'use strict';
/* Singers on screen. Your own camera shows here; friends in a room send theirs straight from their phone to the host's screen.
   The share code's encrypted link only carries the set-up messages, never the picture. */
const Cam = {
  on: false, front: true, stream: null, faces: {}, pc: null, n: 0, sentTo: '', tries: 0, note: '', blocked: new Set(),
  ICE: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] },
  can: () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
  track() { return this.stream && this.stream.getVideoTracks()[0]; },

  async open() {
    const want = this.want = {}, v = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
    if (this.stream) this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = null;   // phones allow one camera at a time
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...v, facingMode: this.front ? 'user' : 'environment' } });
    if (this.want !== want || !this.on) return s.getTracks().forEach(t => t.stop());
    this.stream = s; this.track().onended = () => { if (this.on && !document.hidden) { this.off(); toast('The camera stopped. Another app may be using it.'); } };
    this.face('me', { name: S.singer || 'Me', stream: s, front: this.front });
    const snd = this.pc && this.pc.getSenders().find(x => x.track || x.cam); if (snd) { snd.replaceTrack(this.track()).catch(() => { }); this.tell({ front: this.front }); } else this.call();
  },
  async start() {
    if (!this.can()) return toast('This browser cannot use the camera');
    this.on = true; this.tries = 0; this.note = 'Starting the camera'; this.draw();
    try { await this.open(); this.note = ''; } catch (e) { this.off(); this.note = e.name === 'NotAllowedError' ? 'The camera is blocked. Allow the camera for Singify in your phone or browser settings.' : e.name === 'NotFoundError' ? 'No camera was found on this device.' : 'The camera could not start. Close other apps that use it and try again.'; } this.draw();
  },
  off() { this.on = false; this.want = null; this.note = ''; if (this.stream) this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = null; this.drop('me'); this.hang(true); this.draw(); },
  async flip() { this.front = !this.front; try { await this.open(); } catch { this.front = !this.front; toast('This device has no other camera'); await this.open().catch(() => this.off()); } this.draw(); },
  // The camera light goes off whenever the app is out of sight
  hidden() { if (!this.on) return; if (document.hidden) { this.want = null; if (this.stream) this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = null; } else this.open().catch(() => { this.off(); toast('The camera could not start again. Turn it on under Camera.'); }); },

  /* friend's phone: call the host */
  tell(m) { if (Room.role === 'guest' && Room.link) Room.link.send({ k: 'cam', n: this.n, ...m }); },
  hang(say) { clearTimeout(this.timer); if (this.pc) { this.pc.onconnectionstatechange = null; this.pc.close(); this.pc = null; if (say) this.tell({ off: 1 }); } this.sentTo = ''; },
  async call() {
    if (Room.role !== 'guest' || !this.on || !this.stream || !Room.st || !Room.link || !window.RTCPeerConnection) return;
    this.hang(); this.sentTo = Room.st.f; const n = this.n = Date.now(), pc = this.pc = new RTCPeerConnection(this.ICE), snd = pc.addTransceiver(this.track(), { direction: 'sendonly', streams: [this.stream] }).sender; snd.cam = true;
    pc.onconnectionstatechange = () => { if (this.pc !== pc) return; const s = pc.connectionState; if (s === 'connected') { clearTimeout(this.timer); this.tries = 0; this.note = 'Your face is on the host’s screen'; this.draw(); const p = snd.getParameters(); if (p.encodings && p.encodings[0]) { p.encodings[0].maxBitrate = 900000; snd.setParameters(p).catch(() => { }); } } else if (s === 'failed') this.again(); else if (s === 'disconnected') { clearTimeout(this.timer); this.timer = setTimeout(() => this.again(), 6000); } };
    this.note = 'Sending your face to the host'; this.draw();
    try { await pc.setLocalDescription(await pc.createOffer()); await this.gathered(pc); } catch { return; }
    if (this.pc !== pc) return; this.tell({ n, sdp: pc.localDescription.sdp, front: this.front }); this.timer = setTimeout(() => this.again(), 14000);
  },
  again() { if (!this.on || Room.role !== 'guest') return; if (++this.tries < 4) return void this.call(); this.hang(true); this.sentTo = Room.st ? Room.st.f : ''; this.note = 'Your camera could not reach the host’s screen. Put both devices on the same Wi-Fi, then turn the camera off and on.'; this.draw(); toast(this.note); },
  gathered: pc => new Promise(ok => { if (pc.iceGatheringState === 'complete') return ok(); const t = setTimeout(ok, 2500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); }),
  host() { if (this.on && this.stream && Room.st && this.sentTo !== Room.st.f) { this.tries = 0; this.call(); } },
  async answered(m) {   // from the host only
    if (m.to !== Room.link.me || !Room.st || m.f !== Room.st.f || (m.n && m.n !== this.n)) return;
    if (m.no) { this.hang(); this.sentTo = m.f; this.note = m.no === 'full' ? 'The host’s screen already shows four friends' : 'The host has turned off your camera on their screen'; this.draw(); return toast(this.note); }
    if (this.pc && typeof m.sdp === 'string' && this.pc.signalingState === 'have-local-offer') try { await this.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); } catch { this.again(); }
  },

  /* host: receive friends */
  async got(m) {
    const f = this.faces[m.f], no = why => Room.link.send({ k: 'cam', to: m.f, n: m.n, no: why });
    if (m.off) return this.drop(m.f);
    if (!m.sdp) { if (f) this.face(m.f, { front: !!m.front }); return; }
    if (typeof m.sdp !== 'string' || m.sdp.length > 30000 || !window.RTCPeerConnection) return;
    if (S.friends === false || this.blocked.has(m.f)) return no('off');
    if (!f && Object.keys(this.faces).filter(k => k !== 'me').length >= 4) return no('full');
    this.drop(m.f); const pc = new RTCPeerConnection(this.ICE), mine = () => this.faces[m.f] && this.faces[m.f].pc === pc;
    this.faces[m.f] = { pc, name: '', front: !!m.front };
    pc.ontrack = e => { if (mine() && e.track.kind === 'video') this.face(m.f, { stream: e.streams[0] || new MediaStream([e.track]) }); };
    pc.onconnectionstatechange = () => { if (mine() && ['failed', 'closed'].includes(pc.connectionState)) this.drop(m.f); };
    try { await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await this.gathered(pc); if (mine() && Room.link) Room.link.send({ k: 'cam', to: m.f, n: m.n, sdp: pc.localDescription.sdp }); } catch { if (mine()) this.drop(m.f); }
  },
  hide(id) { this.blocked.add(id); Room.link && Room.link.send({ k: 'cam', to: id, n: 0, no: 'off' }); this.drop(id); },
  closed() { this.hang(); for (const k of Object.keys(this.faces)) if (k !== 'me') this.drop(k); this.blocked.clear(); if (this.on) this.note = ''; this.draw(); },   // the room ended

  /* the pictures */
  face(id, o) {
    const f = this.faces[id] = Object.assign(this.faces[id] || {}, o);
    if (f.stream && !f.el) { f.vid = h('video', { muted: true, autoplay: true, playsInline: true }); f.vid.setAttribute('playsinline', ''); f.tag = h('span', {}); f.el = h('div', { className: 'face' }, f.vid, f.tag); $('#facebox').append(f.el); }
    if (f.vid && f.vid.srcObject !== f.stream) { f.vid.srcObject = f.stream; f.vid.play().catch(() => { }); }
    this.show();
  },
  drop(id) { const f = this.faces[id]; if (!f) return; delete this.faces[id]; if (f.pc) { f.pc.onconnectionstatechange = null; f.pc.close(); } if (f.el) { f.vid.srcObject = null; f.el.remove(); } this.show(); },
  // Docked beside the song, floating anywhere on the screen, or behind the lyrics. The YouTube player is never covered: when it fills the screen the faces dock beside it.
  place() {
    const src = stage.dataset.src, yt = src === 'yt' && !stage.classList.contains('break');
    if (yt && document.body.classList.contains('fullmode') && (stage.dataset.view === 'video' || stage.dataset.words === 'no')) return 'beside';
    if (S.face === 'back') return stage.classList.contains('break') ? 'beside' : src === 'audio' ? 'back' : src === 'video' ? 'top' : 'beside'; return S.face || 'beside';
  },
  // The nearest spot to where the finger wants the window: on the screen, and clear of the YouTube player.
  spot(l, n) {
    const W = innerWidth, H = innerHeight, m = 6, want = l.w * Math.min(W, H) / 100, x = l.x * W / 100, y = l.y * H / 100, P = $('#ytbox').getBoundingClientRect();
    const all = P.width && P.height ? [[0, 0, P.left, H], [P.right, 0, W, H], [0, 0, W, P.top], [0, P.bottom, W, H]] : [[0, 0, W, H]]; let best = null;
    for (const [a, b, c, d] of all) { const w = Math.min(want, (c - a - 2 * m - 8 * (n - 1)) / n, (d - b - 2 * m) * 3 / 4); if (w < 48) continue; const hw = (w * n + 8 * (n - 1)) / 2, hh = w * 2 / 3, cx = between(x, a + m + hw, c - m - hw), cy = between(y, b + m + hh, d - m - hh), cost = Math.hypot(cx - x, cy - y) + (want - w) * 0.3; if (!best || cost < best.cost) best = { cost, w, x: cx, y: cy }; }
    return best;
  },
  show() {
    const box = $('#faces'), list = Object.entries(this.faces).filter(([, f]) => f.el), who = cur && cur.singer ? cur.singer.toLowerCase() : '';
    for (const [id, f] of list) { const m = Room.members[id], name = id === 'me' ? S.singer || 'Me' : m ? m.name : 'Guest', now = !!who && name.toLowerCase() === who; f.tag.textContent = name; f.el.classList.toggle('mirror', !!f.front); f.el.classList.toggle('now', now); f.el.style.order = now ? 0 : 1; }
    const p = this.place(); if (box.dataset.p !== p) box.dataset.p = p; box.hidden = !list.length; box.dataset.n = list.length; $('#show').classList.toggle('beside', !!list.length && p === 'beside');
    if (p === 'top' && list.length) { const k = this.spot(S.facewin, list.length); box.hidden = !k; if (k) { this.at = k; for (const [v, q] of [['--fx', k.x], ['--fy', k.y], ['--fw', k.w]]) box.style.setProperty(v, q + 'px'); } }
    $$('.cambtn').forEach(b => b.classList.toggle('live', this.on)); if ($('#camdlg').open) this.draw();
  },
  draw() {
    const g = Room.role === 'guest', friends = Object.entries(this.faces).filter(([k, f]) => k !== 'me' && f.el);
    $('#cambody').replaceChildren(
      h('p', {}, g ? 'Your face shows on this phone and on the host’s screen.' : Room.role ? 'Your face shows on this screen. Friends in the room can show theirs here too: they tap Camera on their own phone.' : 'Your face shows on this screen while you sing. To use a friend’s phone as the camera, start a room and let them join.'),
      h('div', { className: 'btns' }, h('button', { type: 'button', className: this.on ? '' : 'main', onclick: () => this.on ? this.off() : this.start() }, this.on ? 'Turn my camera off' : 'Turn my camera on'), this.on && this.stream ? h('button', { type: 'button', onclick: () => this.flip() }, this.front ? 'Use the back camera' : 'Use the front camera') : ''),
      this.note ? h('p', { role: 'status' }, this.note) : '',
      Room.role === 'host' ? h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: S.friends !== false, onchange: e => { S.friends = e.target.checked; keep(); if (!S.friends) friends.forEach(([k]) => { this.hide(k); }); this.blocked.clear(); this.draw(); } }), 'Friends can show their faces here') : '',
      ...friends.map(([k, f]) => h('div', { className: 'row' }, h('span', {}, f.tag.textContent), h('button', { type: 'button', onclick: () => { this.hide(k); this.draw(); } }, 'Hide'))),
      h('fieldset', {}, h('legend', {}, 'Where faces go'), ...[['beside', 'Beside the song'], ['top', 'Floating: drag it anywhere, stretch it with two fingers'], ['back', 'Behind the lyrics, filling the screen']].map(([v, t]) => h('label', { className: 'tick' }, h('input', { type: 'radio', name: 'facep', checked: (S.face || 'beside') === v, onchange: () => { S.face = v; keep(); this.show(); } }), t)), h('small', {}, 'You can also just drag the picture to make it float. It stops at the edge of a YouTube video, because YouTube does not allow anything on top of it.')));
  },
  init() {
    S.facewin = { x: 84, y: 30, w: 22, ...S.facewin };
    $$('.cambtn').forEach(b => b.onclick = () => { this.draw(); $('#camdlg').showModal(); });
    new MutationObserver(() => this.show()).observe(stage, { attributes: true, attributeFilter: ['data-src', 'data-view', 'data-words', 'class'] }); addEventListener('resize', () => this.show());
    new ResizeObserver(() => this.show()).observe($('#ytbox')); new ResizeObserver(() => this.show()).observe(stage);
    document.addEventListener('visibilitychange', () => this.hidden());
    // One finger drags, two fingers stretch. The second finger may land anywhere, because the window itself is small.
    const box = $('#facebox'), pts = new Map(), px = () => Math.min(innerWidth, innerHeight) / 100; let grab = null, moved = 0, grip = false;
    const hold = () => { const q = [...pts.values()], c = [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length], l = S.facewin; grab = { c, d: q.length > 1 ? Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1 : 0, x: l.x * innerWidth / 100, y: l.y * innerHeight / 100, w: l.w }; };
    const float = () => { // picked up from beside the song: carry on from where it is
      if (S.face === 'top') return true; if (this.place() !== 'beside' || (S.face = 'top', this.place() !== 'top')) { S.face = S.face === 'top' ? 'beside' : S.face; return false; }
      const f = $('.face').getBoundingClientRect(), b = box.getBoundingClientRect(), n = $$('.face').length, q = [...pts.values()][0]; S.facewin.w = f.width / px(); const inside = q[0] > b.left && q[0] < b.right; S.facewin.x = (n > 1 && inside ? grab.c[0] : f.left + f.width / 2) / innerWidth * 100; S.facewin.y = (n > 1 ? grab.c[1] : f.top + f.height / 2) / innerHeight * 100; Object.assign(grab, { x: S.facewin.x * innerWidth / 100, y: S.facewin.y * innerHeight / 100, w: S.facewin.w }); return true;
    };
    box.addEventListener('pointerdown', e => {
      if (e.button || pts.size) return; e.preventDefault(); grip = e.target.id === 'facegrip'; moved = 0; pts.set(e.pointerId, [e.clientX, e.clientY]); box.setPointerCapture(e.pointerId); document.body.classList.add('dragface');
      if ($('#faces').dataset.p === 'top' && this.at) Object.assign(S.facewin, { x: this.at.x / innerWidth * 100, y: this.at.y / innerHeight * 100, ...(grip ? { w: this.at.w / px() } : {}) }); hold();
    });
    addEventListener('pointerdown', e => { if (pts.size !== 1 || pts.has(e.pointerId) || e.pointerType !== 'touch') return; e.preventDefault(); e.stopPropagation(); grip = false; pts.set(e.pointerId, [e.clientX, e.clientY]); if (S.face === 'top' && this.at) S.facewin.w = this.at.w / px(); hold(); }, true);
    addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return; moved += Math.abs(e.clientX - p[0]) + Math.abs(e.clientY - p[1]); p[0] = e.clientX; p[1] = e.clientY; if (moved < 8 || !float()) return;
      const q = [...pts.values()], l = S.facewin, cx = q.reduce((a, v) => a + v[0], 0) / q.length, cy = q.reduce((a, v) => a + v[1], 0) / q.length;
      if (grip) { const n = $$('.face').length, d = Math.max((cx - grab.c[0]) / n, (cy - grab.c[1]) * 0.75) , w = between(grab.w + d / px(), 12, 90), g = (w - grab.w) * px(); l.w = w; l.x = (grab.x + g * n / 2) / innerWidth * 100; l.y = (grab.y + g * 2 / 3) / innerHeight * 100; }
      else { l.x = between((grab.x + cx - grab.c[0]) / innerWidth * 100, 0, 100); l.y = between((grab.y + cy - grab.c[1]) / innerHeight * 100, 0, 100); if (q.length > 1) l.w = between(grab.w * Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) / grab.d, 12, 90); }
      this.show();
    }, true);
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => {
      if (!pts.delete(e.pointerId)) return; if (pts.size) return hold(); document.body.classList.remove('dragface'); grip = false;
      if (moved >= 8 && S.face === 'top' && this.at) Object.assign(S.facewin, { x: this.at.x / innerWidth * 100, y: this.at.y / innerHeight * 100 }); keep(); this.show();
    }, true);
    box.addEventListener('click', () => { if (moved < 8 && !$('#camdlg').open) { this.draw(); $('#camdlg').showModal(); } });
    box.addEventListener('wheel', e => { if ($('#faces').dataset.p !== 'top') return; e.preventDefault(); S.facewin.w = between(S.facewin.w - Math.sign(e.deltaY) * 3, 12, 90); keep(); this.show(); }, { passive: false });
  },
};
