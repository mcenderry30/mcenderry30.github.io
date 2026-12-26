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
  // The YouTube player is never covered: its songs always get the faces beside it.
  place() { const src = stage.dataset.src; if (stage.classList.contains('break') || !['audio', 'video'].includes(src)) return 'beside'; return S.face === 'back' && src === 'video' ? 'top' : S.face || 'beside'; },
  show() {
    const box = $('#faces'), list = Object.entries(this.faces).filter(([, f]) => f.el), who = cur && cur.singer ? cur.singer.toLowerCase() : '';
    for (const [id, f] of list) { const m = Room.members[id], name = id === 'me' ? S.singer || 'Me' : m ? m.name : 'Guest', now = !!who && name.toLowerCase() === who; f.tag.textContent = name; f.el.classList.toggle('mirror', !!f.front); f.el.classList.toggle('now', now); f.el.style.order = now ? 0 : 1; }
    const p = this.place(); if (box.dataset.p !== p) box.dataset.p = p; box.hidden = !list.length; box.dataset.n = list.length; $('#show').classList.toggle('beside', !!list.length && p === 'beside');
    const l = S.facelay; box.style.setProperty('--fw', l.s); if (p === 'top' && list.length) { const a = box.getBoundingClientRect(), b = $('#facebox').getBoundingClientRect(), hx = Math.min(50, b.width / a.width * 50 || 0), hy = Math.min(50, b.height / a.height * 50 || 0); box.style.setProperty('--fx', Math.max(hx, Math.min(100 - hx, l.x))); box.style.setProperty('--fy', Math.max(hy, Math.min(100 - hy, l.y))); }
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
      h('fieldset', {}, h('legend', {}, 'Where faces go'), ...[['beside', 'Beside the song'], ['top', 'On top, and you can move it'], ['back', 'Behind the lyrics, filling the screen']].map(([v, t]) => h('label', { className: 'tick' }, h('input', { type: 'radio', name: 'facep', checked: (S.face || 'beside') === v, onchange: () => { S.face = v; keep(); this.show(); } }), t)), h('small', {}, 'YouTube songs always show faces beside the video, because YouTube does not allow anything on top of it.')));
  },
  init() {
    S.facelay = { x: 90, y: 84, s: 17, ...S.facelay };
    $$('.cambtn').forEach(b => b.onclick = () => { this.draw(); $('#camdlg').showModal(); });
    new MutationObserver(() => this.show()).observe(stage, { attributes: true, attributeFilter: ['data-src', 'class'] }); addEventListener('resize', () => this.show());
    document.addEventListener('visibilitychange', () => this.hidden());
    const box = $('#facebox'), pts = new Map(); let pinch = null, moved = 0;
    box.addEventListener('pointerdown', e => { box.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; const st = $('#faces').style; if ($('#faces').dataset.p === 'top') { S.facelay.x = +st.getPropertyValue('--fx'); S.facelay.y = +st.getPropertyValue('--fy'); } if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: S.facelay.s }; } });
    box.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return; moved += Math.abs(e.clientX - p[0]) + Math.abs(e.clientY - p[1]); const l = S.facelay, r = $('#faces').getBoundingClientRect(), n = pts.size;
      if ($('#faces').dataset.p === 'top') { l.x = between(l.x + (e.clientX - p[0]) / r.width * 100 / n, 0, 100); l.y = between(l.y + (e.clientY - p[1]) / r.height * 100 / n, 0, 100); } pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && n === 2) { const [a, b] = [...pts.values()]; l.s = between(pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, 10, 60); } this.show();
    });
    for (const t of ['pointerup', 'pointercancel']) box.addEventListener(t, e => { if (!pts.delete(e.pointerId)) return; pinch = null; if (!pts.size) { keep(); if (t === 'pointerup' && moved < 8) { this.draw(); $('#camdlg').showModal(); } } });
    box.addEventListener('wheel', e => { if ($('#faces').dataset.p !== 'top') return; e.preventDefault(); S.facelay.s = between(S.facelay.s - Math.sign(e.deltaY) * 3, 10, 60); keep(); this.show(); }, { passive: false });
  },
};
