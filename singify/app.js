'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat(Infinity).filter(k => k != null && k !== false)); return e;
}
const fmt = t => { t = Math.max(0, Math.round(t || 0)); const s = String(t % 60).padStart(2, '0'), m = Math.floor(t / 60); return m > 59 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${s}` : `${m}:${s}`; };
const compact = n => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
let toastT; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4200); }

/* ---------- saved things ---------- */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('lo.' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('lo.' + k, JSON.stringify(v)); } catch { } };
const S = Object.assign({ key: '', safe: true, hue: '#ffd63d', nlines: 3, size: 100, wall: 'plasma', shuffle: true, sort: 'top', kver: false, turns: true, vol: 90, view: { yt: 'both', video: 'over', audio: 'lyrics' }, names: [], singer: '' }, load('settings', {}));
const keep = () => save('settings', S);
if (!S.modes) { S.modes = 1; if (S.view.video === 'both') S.view.video = 'over'; }   // "Both" used to mean over the picture for own videos
const dbp = new Promise((ok, no) => {
  const r = indexedDB.open('lungs-out', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('files', { keyPath: 'id' }); r.result.createObjectStore('lyrics'); r.result.createObjectStore('misc'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const db = async (store, mode, fn) => { const d = await dbp; return new Promise((ok, no) => { const tx = d.transaction(store, mode), r = fn(tx.objectStore(store)); if (mode === 'readonly') r.onsuccess = () => ok(r.result); else tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error); }); };
const dbGet = (s, k) => db(s, 'readonly', o => o.get(k)), dbAll = s => db(s, 'readonly', o => o.getAll()), dbPut = (s, v, k) => db(s, 'readwrite', o => k === undefined ? o.put(v) : o.put(v, k)), dbDel = (s, k) => db(s, 'readwrite', o => o.delete(k));

/* ---------- state ---------- */
let queue = load('queue', []), cur = null, playing = false, lyr = null /* {lines, offset, from, plain, choices, state} */, pageList = [], pageNow = -1;
let library = [], speed = 1, key = 0, tap = null, alignMode = false, playToken = 0;
const media = $('#media'), stage = $('#stage');

/* ---------- sound for own files ---------- */
let ac, fx, analyser, graphReady;
function startSound() {
  if (graphReady) { ac.resume(); return graphReady; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return Promise.resolve();
  ac = new AC(); analyser = ac.createAnalyser(); analyser.fftSize = 512;
  const src = ac.createMediaElementSource(media); analyser.connect(ac.destination);
  graphReady = (async () => {
    try { const code = URL.createObjectURL(new Blob([await (await fetch('sound.js')).text()], { type: 'text/javascript' })); await ac.audioWorklet.addModule(code); URL.revokeObjectURL(code); fx = new AudioWorkletNode(ac, 'key-and-vocals', { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' }); src.connect(fx); fx.connect(analyser); sendFx(); }
    catch { src.connect(analyser); }
  })();
  ac.resume(); return graphReady;
}
const sendFx = () => fx && fx.port.postMessage({ key, cut: $('#cut').checked ? 1 : 0 });

/* ---------- YouTube ---------- */
let yt, ytReady, ytEst = 0, ytSeen = -1, ytAt = 0;
function ytPlayer() {
  return ytReady ||= new Promise((ok, no) => {
    const fail = () => { ytReady = null; no(new Error('YouTube could not be reached. Check your internet connection.')); };
    const timer = setTimeout(fail, 20000);
    window.onYouTubeIframeAPIReady = () => {
      yt = new YT.Player('yt', { playerVars: { playsinline: 1, rel: 0, fs: 0, origin: location.origin }, events: { onReady: () => { clearTimeout(timer); ok(yt); }, onStateChange: ytState, onError: ytError, onAutoplayBlocked: () => toast('Tap the video to start it') } });
    };
    document.head.append(h('script', { src: 'https://www.youtube.com/iframe_api', onerror: () => { clearTimeout(timer); fail(); } }));
  });
}
function ytState(e) {
  if (!cur || cur.kind !== 'yt' || stage.classList.contains('break')) return;
  if (e.data === 1) {
    setPlaying(true); yt.setPlaybackRate(speed);
    const d = yt.getVideoData && yt.getVideoData(), dur = yt.getDuration();
    if (d && d.title && !cur.named) { cur.named = true; cur.raw = d.title; Object.assign(cur, Lyrics.cleanTitle(d.title, d.author)); cur.duration = dur; showNow(); findLyrics(); }
  } else if (e.data === 0) ended(); else if (e.data === 2) setPlaying(false);
}
function ytError(e) {
  if (!cur || cur.kind !== 'yt') return;
  const why = { 2: 'That YouTube link is not valid.', 5: 'YouTube could not play this one here.', 100: 'That video was removed or is private.', 101: 'The owner of this video only allows it on YouTube itself.', 150: 'The owner of this video only allows it on YouTube itself.', 153: 'YouTube needs the app opened from its web address, not by double-clicking index.html. Use Start Singify.bat.' }[e.data] || 'YouTube could not play this video.';
  const c = cur; cur = null; setPlaying(false); lyr = null; layPages(); renderWords(); showNow();
  breakScreen(h('h2', {}, 'This video will not play'), h('p', {}, why + ' Another version of the song usually works.'),
    h('div', { className: 'btns' }, h('button', { className: 'main', onclick: () => { openTab('find'); $('#q').value = `${c.artist || ''} ${c.title}`.trim(); if (S.key) search(); else $('#q').focus(); } }, 'Find another version'), queue.length ? h('button', { onclick: next }, 'Next singer') : null));
}
const hostOnly = () => Room.role === 'guest' && (toast('The host runs the music in this room'), true);
const P = {
  time() {
    if (!cur) return 0; if (cur.kind === 'remote') return Room.time(); if (cur.kind !== 'yt') return media.currentTime;
    if (!yt || !yt.getCurrentTime) return 0;
    const t = yt.getCurrentTime() || 0, now = performance.now();       // YouTube reports time in steps, so glide between them
    if (!playing) { ytEst = t; } else { ytEst += (now - ytAt) / 1000 * speed; if (t !== ytSeen) { const err = t - ytEst; ytEst = Math.abs(err) > 0.4 ? t : ytEst + err * 0.12; } else if (ytEst - t > 1.2) ytEst = t; }
    ytSeen = t; ytAt = now; return ytEst;
  },
  dur() { return !cur ? 0 : cur.kind === 'remote' ? Room.st ? Room.st.dur : 0 : cur.kind === 'yt' ? (yt && yt.getDuration && yt.getDuration()) || cur.duration || 0 : media.duration || 0; },
  seek(t, auto) { t = Math.max(0, t); if (!cur) return; if (!auto && hostOnly()) return; if (cur.kind === 'remote') return; if (cur.kind === 'yt') { yt.seekTo(t, true); ytEst = t; } else media.currentTime = t; pageNow = -1; Room.push(); },
  play() { if (Room.role === 'guest' && !(cur && cur.kind === 'yt')) return void hostOnly(); if (!cur) return queue.length ? next() : undefined; if (stage.classList.contains('break')) return; cur.kind === 'yt' ? yt.playVideo() : (startSound(), media.play().catch(() => toast('Press play to start'))); },
  pause() { if (hostOnly()) return; cur && (cur.kind === 'yt' ? yt.pauseVideo() : media.pause()); },
};
media.onplay = () => setPlaying(true); media.onpause = () => setPlaying(false); media.onended = () => ended();
media.onerror = () => { if (cur && cur.kind !== 'yt' && media.getAttribute('src')) { cur = null; showNow(); breakScreen(h('h2', {}, 'This file will not play'), h('p', {}, 'This type of file is not supported here. MP3, M4A, WAV and MP4 work best. An MKV or AVI video can be converted to MP4.')); } };
function setPlaying(v) { playing = v; ytAt = performance.now(); document.body.classList.toggle('playing', v); Room.push(); if (window.Droid) Droid.awake(v); else stayOn(v); }
let lock = null; async function stayOn(v) { try { if (v && !lock && navigator.wakeLock && !document.hidden) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => lock = null); if (!playing) lock.release(); } else if (!v && lock) lock.release(); } catch { } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && playing) stayOn(true); });

/* ---------- play, queue ---------- */
async function playItem(item) {
  if (Room.role === 'host') Room.pts = 0; if (S.shuffle && S.wall !== 'own') nextWall(true);
  const token = ++playToken; clearBreak(); media.pause(); if (yt && yt.stopVideo) yt.stopVideo();
  setPlaying(false); cur = item; tap = null; alignMode = false; hearing = null; audioOf = null; $('#first').hidden = true; lyr = { state: 'looking', lines: [], offset: 0 }; layPages(); sc = null; tune = null; key = 0; $('#okey').textContent = '0'; sendFx();
  if (item.kind === 'remote') { media.removeAttribute('src'); setSrc('audio'); showNow(); renderWords(); renderQueue(); return; }
  if (item.kind === 'yt') {
    media.removeAttribute('src'); setSrc('yt'); showNow();
    try { await ytPlayer(); } catch (e) { if (token === playToken) { cur = null; showNow(); breakScreen(h('h2', {}, 'No connection to YouTube'), h('p', {}, e.message + ' Songs in Music still play.')); } return; }
    if (token !== playToken) return;
    ytEst = 0; ytSeen = -1; yt.setVolume(S.vol); yt.loadVideoById(item.vid);
    if (item.named) findLyrics();
  } else {
    let url, f = null, bytes;
    if (item.kind === 'demo') { try { bytes = await (await fetch(item.url)).blob(); } catch { toast('The demo song could not be loaded'); cur = null; return idle(); } url = URL.createObjectURL(bytes); }
    if (item.kind === 'file') { f = await dbGet('files', item.fid); if (!f) { toast('That file is no longer in Music'); cur = null; return idle(); } url = URL.createObjectURL(f.blob); }
    if (token !== playToken) return;
    if (P.old) URL.revokeObjectURL(P.old); P.old = url;
    setSrc(f && f.video ? 'video' : 'audio'); showNow();
    media.src = url; media.volume = S.vol / 100; media.playbackRate = speed; media.defaultPlaybackRate = speed; startSound();
    media.play().catch(e => { if (e.name === 'NotAllowedError') toast('Press play to start'); }); findLyrics();
  }
  renderQueue();
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function add(song, now) {
  const singer = $('#singer').value.trim(); if (singer) { S.singer = singer; if (!S.names.includes(singer)) S.names = [singer, ...S.names].slice(0, 20); keep(); names(); }
  const item = { ...song, id: uid(), singer };
  if (Room.role === 'guest') {
    if (item.kind !== 'yt') return toast('Only YouTube songs can be sent to the host. Your own files stay on this phone.');
    Room.link.send({ k: 'add', song: Room.pack(item) }); return toast('Sent to the host’s queue');
  }
  if (now) return playItem(item);
  queue.push(item); if (S.turns) takeTurns(); saveQueue(); toast(`Added to the queue${singer ? ' for ' + singer : ''}`); if (!cur) idle();
}
function takeTurns() {
  // Everyone gets a first song before anyone gets a second.
  const n = {}; if (cur && cur.singer) n[cur.singer.toLowerCase()] = 1;
  queue = queue.map((q, i) => { const k = (q.singer || '').toLowerCase(); const r = k ? (n[k] = (n[k] || 0) + 1) : 1; return { q, r, i }; }).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.q);
}
const saveQueue = () => { if (Room.role === 'guest') return; save('queue', queue); renderQueue(); Room.push(); };
function next() { if (hostOnly()) return; const q = queue.shift(); saveQueue(); if (q) playItem(q); else stop(); }
function stop() { playToken++; media.pause(); media.removeAttribute('src'); if (yt && yt.stopVideo) yt.stopVideo(); cur = null; lyr = null; $('#first').hidden = true; setPlaying(false); layPages(); showNow(); renderWords(); idle(); }
function ended() {
  if (Room.role === 'guest') return setPlaying(false);
  const was = cur; setPlaying(false); if (yt && yt.stopVideo && was && was.kind === 'yt') yt.stopVideo();
  playToken++; cur = null; tap = null;
  $('#first').hidden = true; const bits = finishScore(was); lyr = null; layPages(); showNow(); renderWords();
  idle(bits, true);
}
function idle(bits = [], auto) {
  if (cur) return;
  const q = queue[0], join = Room.role === 'host' ? h('p', { className: 'codeline' }, 'Join with code ', h('b', {}, Room.code)) : null;
  if (Room.role === 'guest') return breakScreen(...bits, q ? h('div', { className: 'slip' }, h('em', {}, q.singer || 'Next up'), h('strong', {}, q.title), h('small', {}, q.artist || '')) : h('h2', {}, Room.st ? 'What are we singing?' : 'Joining the room'), h('p', {}, Room.note || (Room.st ? q ? 'Waiting for the host to start this one.' : 'Find a song and it goes to the host’s queue.' : 'Looking for the host.')));
  if (!q) return breakScreen(...bits, bits.length ? null : h('div', { className: 'brand' }, 'Singify'), h('h2', {}, bits.length ? 'Who is next?' : 'What are we singing?'), h('p', {}, 'Find a song on YouTube, or play music and videos from this device.'),
    h('div', { className: 'btns' }, h('button', { className: 'main', onclick: () => { openTab('find'); $('#q').focus(); } }, 'Find a song'), h('button', { onclick: () => $('#playfile').click() }, 'Play from this device'), h('button', { onclick: () => openTab('room') }, Room.role ? 'Room' : 'Join a room'), h('button', { onclick: demo }, 'Try the demo song')), join);
  const go = h('button', { className: 'main', onclick: next }, 'Start'), hold = h('button', { onclick: () => { clearInterval(breakT); go.textContent = 'Start'; hold.remove(); } }, 'Wait');
  breakScreen(...bits, h('div', { className: 'slip' }, h('em', {}, q.singer || 'Next up'), h('strong', {}, q.title), h('small', {}, q.artist || '')), h('div', { className: 'btns' }, go, auto ? hold : null), join);
  if (auto) { let n = 10; const tick = () => { go.textContent = `Start (${n})`; if (n-- <= 0) next(); }; tick(); breakT = setInterval(tick, 1000); }
}
let breakT; function breakScreen(...kids) { clearInterval(breakT); $('#inter').replaceChildren(...kids.filter(Boolean)); stage.classList.add('break'); if (stage.dataset.src === 'none') setSrc('none'); }
function clearBreak() { clearInterval(breakT); stage.classList.remove('break'); }
const demo = () => playItem({ id: uid(), kind: 'demo', url: 'demo/lungs-out.mp3', title: 'Lungs Out', artist: 'House band', singer: '', named: true });

function setSrc(s) {
  $('#views').hidden = s === 'none' || s === 'audio';
  stage.dataset.src = s; const v = S.view[s] || 'lyrics'; stage.dataset.view = v; document.body.dataset.src = s;
  $$('#views button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.v === v); b.classList.toggle('no', s === 'yt' && b.dataset.v === 'over'); b.setAttribute('aria-disabled', s === 'yt' && b.dataset.v === 'over'); b.disabled = s === 'none' || (s === 'audio' && b.dataset.v !== 'lyrics'); });
  $$('.fileonly').forEach(e => e.hidden = s === 'yt');
  $('#mixnote').textContent = s === 'yt' ? 'Key change and turning down the singer only work with your own files. For YouTube, search for a karaoke version.' : $('#cut').checked ? 'This works on stereo recordings with the voice in the middle. How well depends on the song.' : '';
  setBg();
}
function showNow() { Cam.show(); if ('mediaSession' in navigator && window.MediaMetadata) navigator.mediaSession.metadata = cur && cur.kind !== 'yt' ? new MediaMetadata({ title: cur.title, artist: cur.artist || 'Singify', artwork: window.Droid ? [] : [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] }) : null; $('#ntitle').textContent = cur ? cur.title : 'Nothing playing'; if (!cur || cur.kind !== 'remote' || cur.was === 'yt' || !Room.sound) ; else toast('This song is a file on the host’s phone, so you get the words but not the sound'); $('#nsub').textContent = cur ? [cur.artist, cur.singer && 'sung by ' + cur.singer].filter(Boolean).join(', ') : ''; document.title = cur ? cur.title + ' | Singify' : 'Singify karaoke'; }

function renderQueue() {
  $('#qn').textContent = queue.length || '';
  const guest = Room.role === 'guest';
  $('#queue').replaceChildren(...(queue.length ? queue.map((q, i) => h('li', { className: 'slip' }, h('em', {}, q.singer || 'Anyone'), h('strong', {}, q.title), h('small', {}, q.artist || (q.kind === 'yt' ? 'YouTube' : 'Music')),
    guest ? q.by === Room.link.me && h('div', { className: 'acts' }, h('button', { onclick: () => Room.link.send({ k: 'del', id: q.id }) }, 'Remove')) :
    h('div', { className: 'acts' }, h('button', { onclick: () => { queue.splice(i, 1); saveQueue(); playItem(q); } }, 'Sing now'), h('button', { ariaLabel: 'Move up', disabled: !i, onclick: () => { [queue[i - 1], queue[i]] = [queue[i], queue[i - 1]]; saveQueue(); if (!cur) idle(); } }, 'Up'), h('button', { onclick: () => { queue.splice(i, 1); saveQueue(); if (!cur) idle(); } }, 'Remove'))))
    : [h('li', { className: 'note' }, 'The queue is empty. Songs you add show up here as request slips.')]));
}

/* ---------- finding songs ---------- */
const linkId = s => { const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/|v\/))([\w-]{11})/); return m && m[1]; };
const unhtml = s => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent;
const isoSecs = s => { const m = (s || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
let found = null, searchNo = 0;
async function gapi(path, params) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams({ ...params, key: S.key }));
  const j = await r.json(); if (r.ok) return j;
  const why = (j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || '', msg = (j.error && j.error.message) || '';
  if (/quota|rateLimit|dailyLimit/i.test(why) || r.status === 429) throw Error('Your key has used up its searches for today. It resets at midnight Pacific time (9 or 10 in the morning in South Africa). Pasting a YouTube link still works.');
  if (/key/i.test(why + msg)) throw Error('Google did not accept the API key. Check it in Settings.');
  if (/accessNotConfigured|has not been used|disabled/i.test(why + msg)) throw Error('YouTube Data API v3 is not turned on for this key yet. Enable it in the Google console, then try again in a few minutes.');
  throw Error('YouTube search failed: ' + unhtml(msg || 'error ' + r.status));
}
async function search() {
  const text = $('#q').value.trim(), box = $('#results'), n = ++searchNo; if (!text) return;
  const id = linkId(text);
  if (id) { found = { list: [{ kind: 'yt', vid: id, title: 'YouTube link', artist: '', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }], link: true }; return renderFound(); }
  if (!S.key) { found = { nokey: text, list: [] }; return renderFound(); }
  const q = text + (S.kver && !/karaoke/i.test(text) ? ' karaoke' : ''), ck = `${S.safe}|${q.toLowerCase()}`;
  const cache = load('searches', {});
  if (cache[ck] && Date.now() - cache[ck].at < 864e5) { found = { list: cache[ck].list }; return renderFound(); }
  box.replaceChildren(h('p', {}, 'Searching YouTube'));
  try {
    const s = await gapi('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', videoSyndicated: 'true', maxResults: 25, safeSearch: S.safe ? 'strict' : 'moderate', q });
    const ids = s.items.map(i => i.id.videoId);
    const v = ids.length ? await gapi('videos', { part: 'snippet,contentDetails,statistics', id: ids.join() }) : { items: [] };
    if (n !== searchNo) return;
    const list = ids.map(i => v.items.find(x => x.id === i)).filter(Boolean).map(x => ({ kind: 'yt', vid: x.id, raw: x.snippet.title, channel: x.snippet.channelTitle, ...Lyrics.cleanTitle(x.snippet.title, x.snippet.channelTitle), named: true, duration: isoSecs(x.contentDetails.duration), likes: +x.statistics.likeCount || 0, views: +x.statistics.viewCount || 0, thumb: `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg` }));
    cache[ck] = { at: Date.now(), list }; save('searches', Object.fromEntries(Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 30)));
    found = { list }; renderFound();
  } catch (e) { if (n === searchNo) { found = { list: [], error: e instanceof TypeError ? 'No internet connection. Songs in Music still play.' : e.message }; renderFound(); } }
}
function renderFound() {
  const box = $('#results'); if (!found) { box.replaceChildren(S.key ? '' : h('div', { className: 'note' }, h('p', {}, 'Paste a YouTube link above to sing it now. To search YouTube from here, add a free key.'), h('button', { onclick: openSettings }, 'Add a search key'))); return; }
  const text = $('#q').value.trim().toLowerCase(), mine = found.link || !text ? [] : library.filter(f => `${f.artist} ${f.title}`.toLowerCase().includes(text));
  const list = [...found.list]; if (S.sort === 'top') list.sort((a, b) => b.likes - a.likes); if (S.sort === 'views') list.sort((a, b) => b.views - a.views);
  box.replaceChildren(...mine.map(songRow), found.error ? h('div', { className: 'note' }, h('p', {}, found.error)) : '',
    found.nokey ? h('div', { className: 'note' }, h('p', {}, 'Open the search on YouTube, copy the link of the video you want, and paste it above.'), h('a', { href: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(found.nokey + (S.kver ? ' karaoke' : '')), target: '_blank', rel: 'noopener' }, `Search YouTube for “${found.nokey}”`), h('button', { onclick: openSettings }, 'Or add a free key to search here')) : '',
    ...(!list.length && !found.nokey && !found.error && !mine.length ? [h('p', {}, 'No videos found. Try the artist and song name together.')] : []),
    ...list.map(v => h('article', { className: 'hit' }, h('img', { src: v.thumb, alt: '', loading: 'lazy' }), h('b', {}, v.raw || v.title), h('small', {}, v.raw ? `${v.channel}, ${fmt(v.duration)}` : 'Ready to play', v.raw ? h('br') : '', v.raw ? `${v.likes ? compact(v.likes) + ' likes, ' : ''}${compact(v.views)} views` : ''),
      h('div', { className: 'acts' }, h('button', { onclick: () => add(v) }, 'Add to queue'), h('button', { onclick: () => add(v, true) }, 'Sing now')))));
}

/* ---------- own files ---------- */
async function readTags(file) {
  // Reads only the parts it needs, so a large cover picture in front of the title does not matter.
  const at = async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()), str = b => String.fromCharCode(...b), out = {}, H = await at(0, 12), u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  if (str(H.slice(0, 3)) === 'ID3') {
    const v = H[3], syn = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3], size = syn(H, 6) + 10, idl = v === 2 ? 3 : 4, hl = v === 2 ? 6 : 10; let o = 10; if (H[5] & 64 && v > 2) { const x = await at(10, 4); o += v === 4 ? syn(x, 0) : u32(x, 0) + 4; }
    for (let n = 0; o + hl < size && n < 80; n++) {
      const f = await at(o, hl), id = str(f.slice(0, idl)); if (!/^[A-Z0-9]+$/.test(id)) break; const len = v === 2 ? (f[3] << 16) | (f[4] << 8) | f[5] : v === 4 ? syn(f, 4) : u32(f, 4); if (!len || len > size) break;
      const k = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', USLT: 'lyrics', ULT: 'lyrics' }[id];
      if (k && len < 200000 && !out[k]) { const d = await at(o + hl, len), enc = ['iso-8859-1', 'utf-16', 'utf-16be', 'utf-8'][d[0]] || 'utf-8', t = new TextDecoder(enc).decode(d.slice(k === 'lyrics' ? 4 : 1)); out[k] = (k === 'lyrics' ? t.slice(t.indexOf('\0') + 1).replace(/^\uFEFF/, '').replace(/\0+$/, '') : t.split('\0')[0]).trim(); }
      o += hl + len;
    }
  } else if (str(H.slice(4, 8)) === 'ftyp') {
    const walk = async (o, end, path) => { for (let n = 0; o + 8 <= end && n < 200; n++) { const f = await at(o, 16); if (f.length < 8) return; let len = u32(f, 0), hd = 8; const id = str(f.slice(4, 8)); if (len === 1) { len = u32(f, 8) * 4294967296 + u32(f, 12); hd = 16; } if (!len) len = end - o; if (len < 8) return; if (id === path[0]) { if (path.length === 1) return [o + hd, o + len]; return walk(o + hd + (id === 'meta' ? 4 : 0), o + len, path.slice(1)); } o += len; } };
    const box = await walk(0, file.size, ['moov', 'udta', 'meta', 'ilst']);
    if (box) for (const [id, k] of [['\xa9nam', 'title'], ['\xa9ART', 'artist'], ['\xa9lyr', 'lyrics']]) { const r = await walk(box[0], box[1], [id, 'data']); if (r && r[1] - r[0] < 200000) out[k] = new TextDecoder().decode((await at(r[0] + 8, r[1] - r[0] - 8))).trim(); }
  } else if (str(H.slice(0, 4)) === 'fLaC') {
    for (let o = 4, n = 0; n < 40; n++) { const f = await at(o, 4), len = (f[1] << 16) | (f[2] << 8) | f[3]; if ((f[0] & 127) === 4 && len < 500000) { const d = await at(o + 4, len), le = i => d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24); let i = 4 + le(0), c = le(i); i += 4; while (c-- > 0 && i < d.length) { const l = le(i), t = new TextDecoder().decode(d.slice(i + 4, i + 4 + l)), e = t.indexOf('='), k = { title: 'title', artist: 'artist', lyrics: 'lyrics', unsyncedlyrics: 'lyrics' }[t.slice(0, e).toLowerCase()]; if (k && !out[k]) out[k] = t.slice(e + 1).trim(); i += 4 + l; } break; } if (f[0] & 128) break; o += 4 + len; }
  }
  return out;
}
const baseName = n => n.replace(/\.(lyricsfile\.)?[^.]+$/, '');
let yamlJob; const yaml = async t => { await (yamlJob ||= window.jsyaml ? 1 : new Promise((ok, no) => document.head.append(h('script', { src: 'yaml.min.js', onload: ok, onerror: () => { yamlJob = null; no(Error('yaml')); } })))); return jsyaml.load(t); };
const parseWords = async (name, text) => /\.ya?ml$/i.test(name) ? Lyrics.fromLyricsfile(await yaml(text)) : Lyrics.parseLRC(text);
async function addFiles(list, play) {
  const files = [...list], isWords = f => /\.(lrc|txt|ya?ml)$/i.test(f.name), songs = files.filter(f => !isWords(f)), words = files.filter(isWords); let added = 0, skipped = 0, paired = 0;
  let at = 0; for (const f of songs) {
    if (++at > 1 && songs.length > 4) toast(`Adding ${at} of ${songs.length}`);
    if (!/^(audio|video)\//.test(f.type) && !/\.(mp3|m4a|aac|wav|ogg|opus|flac|mp4|webm|mov|m4v|mkv|3gp|avi|ogv|wma|amr)$/i.test(f.name)) { skipped++; continue; }
    const base = baseName(f.name), tags = await readTags(f).catch(() => ({})), list = Lyrics.guesses(base, tags), guess = list[0] || { title: base, artist: '' };
    const old = library.find(x => x.name === f.name && x.blob.size === f.size);
    try { const rec = { id: old ? old.id : uid(), name: f.name, base, title: guess.title, artist: guess.artist, tags, looked: 0, video: /^video\//.test(f.type) || /\.(mp4|webm|mov|m4v|mkv|3gp|avi|ogv)$/i.test(f.name), blob: new Blob([f], { type: f.type }), at: Date.now() }; await dbPut('files', rec); if (notes[rec.id]) { delete notes[rec.id]; await dbPut('misc', notes, 'notes'); } library = [rec, ...library.filter(x => x.id !== rec.id)]; added++; if (tags.lyrics) { const l = Lyrics.parseLRC(tags.lyrics); if (l.length) await dbPut('lyrics', { lines: l, plain: '', offset: 0, from: 'the file' }, 'f:' + rec.id); } }
    catch (e) { toast(e && e.name === 'QuotaExceededError' ? 'This device is out of space for songs' : 'Could not save ' + f.name); break; }
  }
  if (added && navigator.storage && navigator.storage.persist) navigator.storage.persist();
  for (const w of words) {
    const song = library.find(x => x.base.toLowerCase() === baseName(w.name).toLowerCase()); if (!song) { skipped++; continue; }
    try { const text = await w.text(), lines = await parseWords(w.name, text); await dbPut('lyrics', lines.length ? { lines, offset: 0, from: w.name } : { lines: [], plain: text, offset: 0, from: w.name }, 'f:' + song.id); paired++; } catch { skipped++; }
  }
  renderLibrary(); if (play && added) { const f = library[0]; openTab('music'); if (Room.role !== 'guest') playItem({ id: uid(), kind: 'file', fid: f.id, title: f.title, artist: f.artist, named: true, singer: $('#singer').value.trim() }); if (added === 1) return void lookUp(); }
  lookUp(); const say = []; if (added) say.push(`Added ${added} song${added > 1 ? 's' : ''}`); if (paired) say.push(`matched ${paired} lyrics file${paired > 1 ? 's' : ''}`); if (skipped) say.push(`skipped ${skipped} (not a song, or lyrics with no song of the same name)`);
  if (say.length) toast(say.join(', '));
}
function songRow(f) {
  const s = { kind: 'file', fid: f.id, title: f.title, artist: f.artist, named: true };
  return h('li', { className: 'song' }, h('b', {}, f.title), h('small', {}, [f.artist, f.video && 'Video', { yes: 'Lyrics ready', pick: 'Pick the lyrics when you play it', no: 'No lyrics found yet', now: 'Finding lyrics' }[f.ly]].filter(Boolean).join(', ')), h('div', { className: 'acts' }, h('button', { onclick: () => add(s) }, 'Add to queue'), h('button', { onclick: () => add(s, true) }, 'Sing now'), f.ly === 'yes' || f.ly === 'now' ? null : h('button', { onclick: () => getLyrics(f) }, 'Get lyrics'), h('button', { ariaLabel: 'Remove ' + f.title, onclick: async e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Sure?'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Remove'; }, 3000); return; } await dbDel('files', f.id); await dbDel('lyrics', 'f:' + f.id); delete notes[f.id]; dbPut('misc', notes, 'notes').catch(() => { }); library = library.filter(x => x !== f); renderLibrary(); } }, 'Remove')));
}
// Many songs can change at once, so the list is drawn at most once a frame, only while it is on screen, and unchanged rows are kept.
let libJob = 0; const rows = new WeakMap();
function renderLibrary() { if (!libJob) libJob = setTimeout(() => { libJob = 0; if (!$('#t-music').hidden) drawLibrary(); }, 30); }
function rowFor(f) { const k = [f.title, f.artist, f.ly, f.video].join('\n'), o = rows.get(f); if (o && o.k === k) return o.el; const el = songRow(f); rows.set(f, { k, el }); return el; }
function drawLibrary() { $('#getall').hidden = !library.some(f => f.ly !== 'yes');
  const t = $('#mq').value.trim().toLowerCase(), l = library.filter(f => `${f.artist} ${f.title}`.toLowerCase().includes(t));
  $('#mq').hidden = library.length < 6; $('#library').replaceChildren(...l.map(rowFor), ...(library.length && !l.length ? [h('li', {}, 'No songs match.')] : []));
}

/* ---------- lyrics: find, choose, save ---------- */
const lkey = c => c.kind === 'yt' ? 'y:' + c.vid : c.kind === 'demo' ? 'demo' : 'f:' + c.fid;
async function lrclib(path, params) {
  const url = 'https://lrclib.net/api/' + path + (params ? '?' + new URLSearchParams(params) : ''); let r;
  try { r = await fetch(url, { headers: { 'Lrclib-Client': 'Singify karaoke 1.0' } }); } catch { r = await fetch(url); }
  if (r.status === 404) return null; if (r.status === 429) throw Error('The lyrics service is busy. Wait a minute and search again.'); if (!r.ok) throw Error('The lyrics service had a problem. Try again shortly.');
  return r.json();
}
async function askLyrics(title, artist, any) {
  let res = [];
  if (any) res = await lrclib('search', { q: any }) || [];
  else {
    if (artist) res = await lrclib('search', { track_name: title, artist_name: artist }) || [];
    if (!res.length) res = await lrclib('search', { q: `${artist} ${title}`.trim() }) || [];
    if (!res.length && artist) res = await lrclib('search', { q: title }) || [];
  }
  return res;
}
async function fromRecord(r, others = []) {
  if (r.hasWordSync && !r.lyricsfile) r = await lrclib('get/' + r.id) || r;
  let lines = [];
  if (r.hasWordSync && r.lyricsfile) try { lines = Lyrics.fromLyricsfile(await yaml(r.lyricsfile)); } catch { }
  if (!lines.length && r.syncedLyrics) lines = Lyrics.parseLRC(r.syncedLyrics);
  if (lines.length && lines.some(l => l.est)) { let o = others.find(x => x !== r && x.hasWordSync); if (o) try { if (!o.lyricsfile) o = await lrclib('get/' + o.id) || o; if (o.lyricsfile) lines = Lyrics.borrowWords(lines, Lyrics.fromLyricsfile(await yaml(o.lyricsfile))); } catch { } }
  return { lines, plain: r.plainLyrics || '', offset: 0, from: 'LRCLIB', rec: { t: r.trackName, a: r.artistName, d: r.duration } };
}
async function useRecord(r, c = cur, others = []) {
  const got = await fromRecord(r, others); dbPut('lyrics', strip(got), lkey(c)); if (c.kind === 'file' && got.lines.length) mark(c.fid, 'yes'); if (cur === c) setLyrics(got);
}
const sung = r => r.syncedLyrics || r.hasWordSync, nap = t => new Promise(r => setTimeout(r, t));
// Tries each reading of the name in turn until one is clearly the song.
async function hunt(list, duration, loose) {
  const all = new Map(), asks = []; for (const g of list) if (g.artist) asks.push({ track_name: g.title, artist_name: g.artist }); for (const g of list) asks.push({ q: `${g.artist} ${g.title}`.trim() }); for (const g of list) if (g.artist) asks.push({ q: g.title });
  let out = []; const done = new Set(); let n = 0;
  for (const a of asks) { const k = JSON.stringify(a).toLowerCase(); if (done.has(k)) continue; done.add(k); if (n++ >= 6) break; if (n > 1) await nap(250); for (const r of await lrclib('search', a) || []) all.set(r.id, r); out = Lyrics.pick([...all.values()], list, duration, loose); if (out.some(x => x.good && sung(x.r))) break; }
  let top = out.find(x => x.good && sung(x.r)); if (!top) { const near = out.filter(x => x.named && sung(x.r)).sort((a, b) => a.off - b.off)[0]; if (near && near.off <= 75) top = near; }   // right song, another version: better than nothing
  return { off: top ? top.off : 0, best: top && top.r, others: out.filter(x => x.good).map(x => x.r), choices: [...(top ? [top] : []), ...out.filter(x => x !== top)].map(x => x.r) };
}
const mark = (fid, ly) => { const f = library.find(x => x.id === fid); if (!f || f.ly === ly) return; f.ly = ly; renderLibrary(); };
const lengthOf = f => new Promise(ok => { const a = new Audio(), u = URL.createObjectURL(f.blob), end = v => { clearTimeout(t); a.removeAttribute('src'); URL.revokeObjectURL(u); ok(v); }, t = setTimeout(() => end(0), 8000); a.preload = 'metadata'; a.onloadedmetadata = () => end(Number.isFinite(a.duration) ? a.duration : 0); a.onerror = () => end(0); a.src = u; });
let notes = {}; const note = f => { notes[f.id] = { title: f.title, artist: f.artist, looked: f.looked }; return dbPut('misc', notes, 'notes').catch(() => { }); };
/* finds lyrics for new songs in the background, so they are ready, even offline, when you sing */
let looking = false;
async function lookUp() {
  if (looking) return; looking = true;
  try {
    const ready = new Set();
    for (const k of await db('lyrics', 'readonly', o => o.getAllKeys())) if (String(k).startsWith('f:')) ready.add(String(k).slice(2));
    for (const f of library) if (ready.has(f.id)) f.ly = 'yes'; renderLibrary();
    for (;;) {
      const f = library.find(x => !x.ly && Date.now() - (x.looked || 0) > 3 * 864e5); if (!f || navigator.onLine === false) break; f.ly = 'now'; renderLibrary();
      const list = Lyrics.guesses(f.base, f.tags || {}); if (!f.tags && f.artist) list.unshift({ artist: f.artist, title: f.title });
      let res; try { res = await hunt(list, await lengthOf(f)); } catch { f.ly = ''; renderLibrary(); break; }   // no connection: try again later
      if (!library.includes(f)) continue; const had = await dbGet('lyrics', 'f:' + f.id);
      if (had) f.ly = 'yes'; else if (res.best) { const got = await fromRecord(res.best, res.others); if (got.lines.length) { await dbPut('lyrics', strip(got), 'f:' + f.id); f.ly = 'yes'; if (!f.tags || !f.tags.title) { f.title = res.best.trackName; f.artist = res.best.artistName; if (cur && cur.fid === f.id) { Object.assign(cur, { title: f.title, artist: f.artist }); showNow(); } } } } else f.ly = res.choices.length ? 'pick' : 'no';
      f.looked = f.ly === 'yes' ? 0 : Date.now(); await note(f); renderLibrary(); if (cur && cur.fid === f.id && f.ly === 'yes' && (!lyr || !lyr.lines.length)) findLyrics(); await nap(400);
    }
  } catch { } finally { looking = false; }
}
async function getLyrics(f, asked = true) { f.looked = 0; f.ly = ''; await dbDel('lyrics', 'f:' + f.id); while (looking) await nap(200); await lookUp(); if (asked) toast({ yes: `Lyrics for ${f.title} are saved in the app`, pick: 'Found a few that might fit. Play the song to pick one.', no: 'No lyrics found. Play the song and try another spelling under Lyrics.' }[f.ly] || 'The lyrics service could not be reached. Check your internet connection.'); }
async function getAll() { const todo = library.filter(f => f.ly !== 'yes'); todo.forEach(f => { f.looked = 0; f.ly = ''; }); while (looking) await nap(200); await lookUp(); const n = todo.filter(f => f.ly === 'yes').length; toast(todo.length ? `Found lyrics for ${n} of ${todo.length} songs` : 'Every song already has lyrics'); }
$('#getall').onclick = getAll;
addEventListener('online', () => { lookUp(); if (cur && lyr && lyr.error) findLyrics(); });
const strip = l => ({ rough: l.rough, heard: l.heard, orig: l.orig, lined: l.lined, lines: l.lines, plain: l.plain, offset: l.offset, from: l.from, rec: l.rec });
const saveLyrics = () => cur && lyr && lyr.lines.length && dbPut('lyrics', strip(lyr), lkey(cur));
async function findLyrics() {
  if (Room.role === 'guest') return;
  const c = cur, saved = await dbGet('lyrics', lkey(c)).catch(() => null); if (cur !== c) return;
  if (saved) return setLyrics(saved);
  if (c.kind === 'demo') return setLyrics({ lines: Lyrics.parseLRC(await (await fetch('demo/lungs-out.lrc')).text()), offset: 0, from: 'the app' });
  lyr = { state: 'looking', lines: [], offset: 0 }; renderWords();
  try {
    let d = P.dur(); for (let i = 0; !d && i < 10; i++) { await new Promise(r => setTimeout(r, 200)); if (cur !== c) return; d = P.dur(); }
    const f = c.kind === 'file' && library.find(x => x.id === c.fid), list = [{ artist: c.artist || '', title: c.title }]; if (f) for (const g of Lyrics.guesses(f.base, f.tags || {})) if (!list.some(x => x.title === g.title && x.artist === g.artist)) list.push(g);
    const res = await hunt(list, d, f ? 20 : 60); if (cur !== c) return;
    if (res.best) { await useRecord(res.best, c, res.others); if (res.off > 20 && cur === c) toast(`These lyrics are for a version ${Math.round(res.off)} seconds longer or shorter, so check the timing`); }
    else { if (f) mark(f.id, res.choices.length ? 'pick' : 'no'); lyr = { state: 'choose', lines: [], offset: 0, choices: res.choices, plain: f && f.tags && f.tags.lyrics || '' }; layPages(); renderWords(); }
  } catch (e) { if (cur === c) { lyr = { state: 'choose', lines: [], offset: 0, choices: [], error: e instanceof TypeError ? 'The lyrics service could not be reached. Check your internet connection.' : e.message }; layPages(); renderWords(); } }
}
function setLyrics(l) { lyr = { state: 'ready', offset: 0, ...l }; layPages(); renderWords(); Room.words(); if (!lyr.heard && lyr.from !== 'you') listen(); askTap(); }

/* ---------- hearing the recording: only possible with your own files ---------- */
let audioOf = null, hearing = null;
const canHear = () => cur && ['file', 'demo'].includes(cur.kind) && P.old && Room.role !== 'guest';
function getAudio() {   // decoded once per song, then let go
  if (audioOf && audioOf.c === cur) return audioOf.p; const url = P.old, O = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const p = (async () => { const b = await (await fetch(url)).blob(); if (b.size > 2e8) throw Error('too big'); return new O(2, 22050, 22050).decodeAudioData(await b.arrayBuffer()); })(); audioOf = { c: cur, p }; p.catch(() => { }); setTimeout(() => { if (audioOf && audioOf.p === p) audioOf = null; }, 120000); return p;
}
function swapLines(L, lines) {   // new times, same words: keep the points earned so far
  L.lines = lines; L.offset = 0; if (lyr !== L) return; if (sc && sc.lines.length === lines.length) { sc.lines.forEach((r, i) => r.l = lines[i]); sc.from = lines; if (sc.tune && tune && tune.map) sc.tune = tune.map; } vclock = null; layPages(); renderWords(); Room.words();
}
function listen(asked) {
  if (!canHear() || !lyr.lines.length || (hearing && !asked)) return; const c = cur, L = lyr; if (asked) L.orig = null;
  hearing = (async () => {
    if (asked) toast('Listening to the song');
    try {
      const a = await getAudio(); if (cur !== c || lyr !== L) return; const H = await Align.hear(a); if (cur !== c || lyr !== L) return;
      const base = L.offset ? L.lines.map(l => Align.move(l, L.offset)) : L.lines, r = await Align.align(H, base); if (cur !== c || lyr !== L || tap) return;
      L.heard = r ? 'yes' : 'no'; if (r) { L.orig = { lines: L.lines, offset: L.offset }; swapLines(L, r.lines); toast(Math.abs(r.moved) > 0.3 ? `Listened to the song and moved the lyrics ${Math.abs(r.moved).toFixed(1)} s ${r.moved > 0 ? 'later' : 'earlier'}` : 'Listened to the song and lined up the words'); } else { renderWords(); if (asked) toast('The voice was not clear enough to follow, so the timing was left alone'); }
      saveLyrics();
    } catch { if (asked) toast('This recording could not be read'); } finally { if (cur === c) { hearing = null; learnTune(); } }
  })();
}
function unhear() { const o = lyr.orig; if (!o) return; lyr.orig = null; lyr.heard = 'no'; swapLines(lyr, o.lines); lyr.offset = o.offset; layPages(); saveLyrics(); renderWords(); Room.words(); }
/* YouTube keeps its sound to itself, so when a video is not the same length as the recording the lyrics were made for, one tap puts them in place */
function askTap() {
  const d = P.dur(), need = cur && cur.kind === 'yt' && Room.role !== 'guest' && lyr && lyr.lines.length && !lyr.lined && !lyr.offset && lyr.rec && lyr.rec.d && d && Math.abs(d - lyr.rec.d) > 2.5; $('#first').hidden = !need; if (need) $('#firstword').textContent = lyr.lines[0].text.split(/\s+/).slice(0, 5).join(' ');
}
$('#firsttap').onclick = () => { if (!lyr || !lyr.lines.length) return; lyr.offset = Math.round((P.time() - 0.1 - lyr.lines[0].start) * 100) / 100; lyr.lined = true; vclock = null; layPages(); saveLyrics(); renderWords(); Room.words(); $('#first').hidden = true; toast('Lined up. The app remembers this for next time.'); };
$('#firstno').onclick = () => { if (lyr) { lyr.lined = true; saveLyrics(); } $('#first').hidden = true; };
// Under a wide YouTube picture there is only room for two lines at a readable size.
const perScreen = () => stage.dataset.view === 'both' && stage.clientWidth > stage.clientHeight * 1.15 ? Math.min(2, +S.nlines) : +S.nlines;
function layPages() { pageList = lyr && lyr.lines.length ? Lyrics.pages(lyr.lines, perScreen()) : []; pageNow = -1; stage.dataset.words = pageList.length ? 'yes' : 'no'; $('#lines').replaceChildren(); $('#peek').hidden = false; $('#peek').textContent = !cur || !lyr || pageList.length ? '' : lyr.state === 'looking' ? 'Looking for lyrics' : lyr.error ? 'No connection to the lyrics service. Tap to try again.' : lyr.choices && lyr.choices.length ? 'Tap to pick the right lyrics' : 'No timed lyrics found. Tap to search or add them.'; $('#dots').className = ''; }

$('#peek').onclick = () => { if (!cur || pageList.length || !lyr || lyr.state === 'looking') return; if (lyr.error) return findLyrics(); if (document.body.classList.contains('fullmode')) full(false); openTab('words'); };

/* ---------- lyrics tab ---------- */
function renderWords() {
  const box = $('#words'); rowNow = -1;
  if (!cur) return box.replaceChildren(h('div', { className: 'note' }, 'Start a song and its lyrics show up here. You can fix the timing, pick a different version, or time a song yourself.'));
  if (Room.role === 'guest') return box.replaceChildren(h('div', { className: 'note' }, 'The host looks after the lyrics and their timing.'), h('div', { id: 'rows' }, lyr.lines.map(l => h('p', { className: 'lrow', dir: 'auto' }, l.text))));
  if (tap) return renderTap(box);
  const say = lyr.asked || (() => { const g = cur.kind === 'file' ? Lyrics.guesses((library.find(f => f.id === cur.fid) || {}).base || '', (library.find(f => f.id === cur.fid) || {}).tags || {})[0] : null; return cur.title && !/official|\d{2,3}k\b/i.test(cur.title) ? { title: cur.title, artist: cur.artist || '' } : g || { title: Lyrics.bare(cur.title), artist: cur.artist || '' }; })();
  const hunting = h('form', { className: 'note', onsubmit: async e => {
    e.preventDefault(); const t = e.target.elements.song.value.trim(), a = e.target.elements.artist.value.trim(); if (!t) return toast('Type the name of the song'); const c = cur, keepL = lyr; lyr = { ...lyr, state: 'looking', asked: { title: t, artist: a } }; renderWords();
    try { const res = await hunt([{ title: t, artist: a }], P.dur(), 60); if (cur === c) lyr = { ...keepL, state: 'choose', asked: { title: t, artist: a }, error: '', choices: res.choices }; } catch (er) { if (cur === c) lyr = { ...keepL, state: 'choose', asked: { title: t, artist: a }, choices: [], error: er instanceof TypeError ? 'The lyrics service could not be reached. Check your internet connection.' : er.message }; } renderWords();
  } }, h('h2', {}, 'Find lyrics online'), h('label', { className: 'who' }, 'Song', h('input', { name: 'song', value: say.title, autocomplete: 'off' })), h('label', { className: 'who' }, 'Artist', h('input', { name: 'artist', value: say.artist, autocomplete: 'off' })), h('button', { className: 'main' }, 'Find lyrics'));
  const web = h('a', { href: 'https://www.google.com/search?q=' + encodeURIComponent(`${say.artist} ${say.title} lyrics`.trim()), target: '_blank', rel: 'noopener' }, 'Search the web instead, then paste them here');
  const own = h('button', { onclick: () => typeWords((lyr && lyr.plain) || lyr.lines.map(l => l.text).join('\n')) }, lyr.lines.length ? 'Time it myself' : 'Type or paste lyrics');
  const file = h('button', { onclick: () => h('input', { type: 'file', accept: '.lrc,.txt,.yaml', onchange: async e => { const f = e.target.files[0]; if (!f) return; const text = await f.text(); let lines = []; try { lines = await parseWords(f.name, text); } catch { } if (lines.length) { setLyrics({ lines, offset: 0, from: f.name }); saveLyrics(); } else typeWords(text); } }).click() }, 'Open an .lrc file');
  if (lyr.state === 'looking') return box.replaceChildren(h('p', {}, 'Looking for lyrics online'));
  if (lyr.state === 'choose') return box.replaceChildren(hunting, lyr.error ? h('p', { role: 'status' }, lyr.error) : lyr.choices.length ? h('h2', {}, 'Pick the right lyrics') : lyr.asked ? h('p', { role: 'status' }, 'Nothing found. Try only the song name, or another spelling.') : h('p', {}, 'No lyrics found for this song yet.'),
    lyr.choices.length ? h('p', {}, `This song is ${fmt(P.dur())} long. The closest length usually fits best. Your pick is saved in the app.`) : '',
    ...lyr.choices.slice(0, 12).map(r => h('button', { className: 'pick', onclick: () => useRecord(r, cur, lyr.choices.filter(x => Math.abs(x.duration - r.duration) < 30)).then(() => toast('Lyrics saved in the app')).catch(e => toast(e.message)) }, h('b', {}, r.trackName), h('small', {}, `${r.artistName}, ${fmt(r.duration)}. ${r.hasWordSync ? 'Timed word by word' : r.syncedLyrics ? 'Timed line by line' : 'Words only, not timed'}`))),
    web, h('div', { className: 'btns' }, own, file), lyr.lines.length ? h('button', { onclick: () => { lyr.state = 'ready'; renderWords(); } }, 'Keep the lyrics I have') : '');
  if (!lyr.lines.length) return box.replaceChildren(h('h2', {}, 'These lyrics are not timed yet'), h('p', {}, 'Tap along once for exact timing, or let the app spread the words over the song as a rough guess.'), h('div', { className: 'btns' }, own, h('button', { onclick: guessTimes }, 'Guess the timing'), h('button', { onclick: () => { lyr = { ...lyr, state: 'choose', choices: [] }; renderWords(); $('#words form').requestSubmit(); } }, 'Find other lyrics')));
  const nudge = d => { lyr.offset = Math.round((lyr.offset + d) * 100) / 100; saveLyrics(); layPages(); Room.words(); off.textContent = offText(); }, offText = () => lyr.offset ? `${Math.abs(lyr.offset).toFixed(1)} s ${lyr.offset > 0 ? 'later' : 'earlier'}` : 'On time', off = h('output', {}, offText());
  const est = lyr.lines.every(l => l.est);
  box.replaceChildren(h('h2', {}, 'Lyrics timing'), h('p', {}, lyr.rough ? 'The timing is a rough guess, because these lyrics came without times.' : lyr.heard === 'yes' ? 'Singify listened to this recording and lined the words up with the voice.' : est ? 'Each line is timed. The words inside a line are spread by length, so they can run slightly ahead or behind.' : 'Every word is timed.'),
    canHear() ? h('div', { className: 'btns' }, h('button', { onclick: () => listen(true) }, 'Listen to the song and line up'), lyr.orig ? h('button', { onclick: unhear }, 'Undo') : null) : cur.kind === 'yt' ? h('p', {}, 'YouTube does not let apps hear its sound, so use the button below if the words are early or late.') : '',
    h('div', { className: 'step' }, h('span', {}, 'Words'), h('button', { ariaLabel: 'Earlier', onclick: () => nudge(-0.2) }, '−'), off, h('button', { ariaLabel: 'Later', onclick: () => nudge(0.2) }, '+')),
    h('button', { className: alignMode ? 'main' : '', onclick: () => { alignMode = !alignMode; renderWords(); } }, alignMode ? 'Now tap a line as it starts' : cur && cur.kind === 'yt' ? 'Line up with this video' : 'Line up with this song'),
    h('div', { className: 'btns' }, h('button', { onclick: () => { lyr.state = 'choose'; lyr.choices = []; renderWords(); $('#words form').requestSubmit(); } }, 'Find other lyrics'), own, file, h('button', { onclick: () => download(`${cur.artist ? cur.artist + ' - ' : ''}${cur.title}.lrc`, Lyrics.toLRC(lyr.lines, lyr.offset)) }, 'Save as .lrc')),
    h('div', { id: 'rows' }, lyr.lines.map(l => h('button', { className: 'lrow', dir: 'auto', onclick: () => { if (alignMode) { lyr.offset = Math.round((P.time() - l.start) * 100) / 100; lyr.lined = true; $('#first').hidden = true; alignMode = false; saveLyrics(); layPages(); Room.words(); renderWords(); toast('Lined up. The app remembers this for next time.'); } else P.seek(l.start + lyr.offset - 0.3); } }, l.text))));
}
async function guessTimes() {
  const c = cur, L = lyr; let act = null; if (canHear()) try { toast('Listening to the song'); const H = await Align.hear(await getAudio()); if (H) act = t => H.act[Math.min(H.act.length - 1, Math.floor(t / 0.02))] || 0; } catch { }
  if (cur !== c || lyr !== L) return; const lines = Lyrics.spread(L.plain || '', P.dur(), act); if (!lines.length) return toast('There are no words to time'); setLyrics({ ...L, lines, offset: 0, heard: 'no', rough: true }); saveLyrics(); toast('Rough timing added. Use Time it myself for exact timing.');
}
function download(name, text) { if (window.Droid) return Droid.save(name.replace(/[\\/:*?"<>|]/g, ''), text); const u = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); h('a', { href: u, download: name.replace(/[\\/:*?"<>|]/g, '') }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
function typeWords(text) {
  const ta = h('textarea', { value: (text || '').trim(), placeholder: 'One line of the song per line', ariaLabel: 'Lyrics' });
  const go = by => { const rows = ta.value.split('\n').map(s => s.replace(/\[[^\]]*\]|<[\d:.]+>/g, '').trim()).filter(Boolean); if (!rows.length) return toast('Add some lyrics first'); tap = { rows, by, i: 0, marks: [], units: by === 'word' ? rows.flatMap((r, li) => Lyrics.tokens(r).map(t => ({ li, t }))) : rows.map((t, li) => ({ li, t })) }; P.seek(0); P.play(); renderWords(); };
  $('#words').replaceChildren(h('h2', {}, 'Time it yourself'), h('p', {}, 'The song starts from the beginning. Tap as each line, or each word, is sung. Slowing the song down under Sound helps.'), ta, h('div', { className: 'btns' }, h('button', { className: 'main', onclick: () => go('line') }, 'Tap each line'), h('button', { onclick: () => go('word') }, 'Tap each word'), h('button', { onclick: renderWords }, 'Cancel'))); openTab('words');
}
function doTap() {
  if (!tap) return; tap.marks.push(Math.max(0, P.time() - 0.05)); tap.i++;
  if (tap.i < tap.units.length) return renderWords();
  const byLine = tap.rows.map((text, li) => { const ws = tap.units.map((u, i) => ({ ...u, s: tap.marks[i] })).filter(u => u.li === li); return { start: ws[0].s, end: null, text, words: tap.by === 'word' ? ws.map(w => ({ t: w.t, s: w.s, e: null })) : null }; });
  tap = null; setLyrics({ lines: Lyrics.finish(byLine), offset: 0, from: 'you', plain: '' }); saveLyrics(); toast('Timing saved. Start again to see it.');
}
function renderTap(box) {
  const u = tap.units, i = tap.i, li = u[i].li, line = h('p', { dir: 'auto' }, ...(tap.by === 'word' ? u.map((x, k) => x.li === li ? (k === i ? h('span', {}, x.t) : x.t) : null) : [h('span', {}, u[i].t), h('br'), u[i + 1] ? u[i + 1].t : '']));
  box.replaceChildren(h('div', { className: 'tapbox' }, line, h('button', { className: 'main big', onpointerdown: e => { e.preventDefault(); doTap(); } }, `Tap as this ${tap.by} starts`), h('small', {}, `${i + 1} of ${u.length}. You can also press the space bar.`),
    h('div', { className: 'btns' }, h('button', { disabled: !i, onclick: () => { tap.i--; const t = tap.marks.pop(); P.seek(t - 3); renderWords(); } }, 'Undo last tap'), h('button', { onclick: () => { tap = null; renderWords(); } }, 'Stop timing'))));
}

/* ---------- the stage, every frame ---------- */
let lastFrame = 0, rowNow = -1, wordEls = [], seeking = false, lastUi = 0;
const RTL = /[\u0590-\u08ff]/;
// Syllables timed separately still belong to one word, so keep them on one line.
const group = ws => ws.reduce((a, w, i) => { const p = ws[i - 1]; if (p && !/\s$/.test(p.t) && !/[\u3040-\u9fff]/.test(p.t)) a[a.length - 1].push(w); else a.push([w]); return a; }, []);
function drawPage(n) {
  pageNow = n; wordEls = []; const box = $('#lines'); if (n < 0) { box.replaceChildren(); $('#peek').textContent = ''; return; }
  box.replaceChildren(...pageList[n].idx.map(i => { const l = lyr.lines[i]; return h('div', { className: RTL.test(l.text) ? 'rtl' : '', dir: 'auto' }, group(l.words).map(ws => { const es = ws.map(w => { const e = h('span', { className: 'w' }, w.t); e.dataset.w = w.t; wordEls.push([w, e, -1]); return e; }); return es.length > 1 ? h('span', { className: 'nw' }, es) : es; })); }));
  const q = pageList[n + 1]; $('#peek').textContent = q ? lyr.lines[q.idx[0]].text : ''; fit(); if (stage.classList.contains('layered')) inside();
}
function fit() {
  // Shrink the words until the whole screen of lyrics fits the space it has.
  const box = $('#lyr'), L = $('#lines'), pk = $('#peek'); if (!box.clientHeight || !L.firstChild) return; pk.hidden = false;
  if (stage.classList.contains('layered')) { for (let k = 1; ; k -= 0.06) { L.style.setProperty('--fit', k); if (k <= 0.42 || (box.offsetHeight <= stage.clientHeight * 0.96 && ![...L.children].some(e => e.scrollWidth > e.clientWidth + 1))) break; } return; }
  for (let k = 1; ; k -= 0.06) { L.style.setProperty('--fit', k); const wide = [...L.children].some(e => e.scrollWidth > e.clientWidth + 1); if (k < 0.8) pk.hidden = true; if (k <= 0.42 || (!wide && L.offsetHeight + pk.offsetHeight + $('#dots').offsetHeight + box.clientHeight * 0.03 + 26 <= box.clientHeight)) break; }
}
let per = 0; new ResizeObserver(() => { const n = perScreen(); if (n !== per && pageList.length) { per = n; layPages(); } else if (!stage.classList.contains('layered')) fit(); }).observe($('#lyr'));
function frame(now) {
  requestAnimationFrame(frame); if (now - lastFrame < 10) return; lastFrame = now; const t = P.time();   // 120 Hz screens: 60 a second is plenty and saves battery
  if (cur && pageList.length && !stage.classList.contains('break')) {
    const song = t - lyr.offset, x = voiceTick(song, now); let n = -1; for (let i = 0; i < pageList.length && pageList[i].show <= x; i++) n = i;
    if (n < 0) n = 0; if (n !== pageNow) drawPage(n);
    for (const w of wordEls) { const p = x >= w[0].e ? 106 : x <= w[0].s ? 0 : (x - w[0].s) / Math.max(0.01, w[0].e - w[0].s) * 100; if (p !== w[2]) { w[1].style.setProperty('--p', p.toFixed(1) + '%'); w[2] = p; } }
    const pg = pageList[n], wait = pg.start - song, gap = n ? pg.start - pageList[n - 1].end : pg.start, dots = $('#dots');
    const on = wait > 0 && gap > 4 && wait < 4; if (dots.className !== (on ? 'on' : '')) dots.className = on ? 'on' : ''; if (on) [...dots.children].forEach((d, i) => d.className = wait <= i ? 'off' : '');
    scoreTick(song, now);
    if (now - lastUi > 200) { let r = -1; for (let i = 0; i < lyr.lines.length && lyr.lines[i].start <= x + 0.05; i++) r = i; if (r !== rowNow && $('#rows')) { rowNow = r; [...$('#rows').children].forEach((e, i) => e.classList.toggle('on', i === r)); const e = $('#rows').children[r]; if (e && playing && !alignMode) { const b = $('#t-words'); b.scrollTop = e.offsetTop - b.offsetTop - b.clientHeight / 2; } } }
  }
  if (now - lastUi > 200) { lastUi = now; if (!$('#first').hidden && lyr && lyr.lines.length && t > lyr.lines[0].start + 45) $('#first').hidden = true; const d = P.dur(); $('#tcur').textContent = fmt(t); $('#tdur').textContent = fmt(d); if (!seeking) $('#seek').value = d ? t / d * 1000 : 0; }
  backdrop(now);
}

/* ---------- microphone, points and milestones ---------- */
let mic = null, micAc, micNode, micGain, sc = null, tune = null, lastS = 0, plugged = '';
const micBuf = new Float32Array(2048), OUTSIDE = /usb|wired|headset|headphone|external|line|jack|audio interface|karaoke/i, points = n => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
async function micOn(id, auto, quiet) {
  micOff(); if (navigator.audioSession) try { navigator.audioSession.type = 'play-and-record'; } catch { }   // iPhone: keep the music on while the mic is on
  let list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audioinput'), want = list.find(d => d.deviceId === id) || list.find(d => OUTSIDE.test(d.label) && !/earpiece/i.test(d.label));
  // The phone's own mic needs the music filtered out of it. A plugged-in mic sounds best left alone.
  const ask = d => navigator.mediaDevices.getUserMedia({ audio: { ...(d ? { deviceId: { exact: d.deviceId } } : {}), echoCancellation: !(d && OUTSIDE.test(d.label)), noiseSuppression: false, autoGainControl: false } });
  try { mic = await ask(want).catch(e => { if (want && e.name !== 'NotAllowedError') return ask(); throw e; }); }
  catch { $('#mic').checked = false; $('#microw').hidden = true; toast('The microphone is blocked. Allow it for this app to get points.'); return; }
  list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput');
  const better = !want && !id && list.find(d => OUTSIDE.test(d.label) && !/earpiece/i.test(d.label)); if (better && better.label !== mic.getAudioTracks()[0].label) return micOn(better.deviceId, auto);
  micAc ||= new (window.AudioContext || window.webkitAudioContext)(); micAc.resume(); micNode = micAc.createAnalyser(); micNode.fftSize = 2048; micGain = micAc.createGain(); micGain.gain.value = $('#hear').checked ? 1 : 0;
  const src = micAc.createMediaStreamSource(mic); src.connect(micNode); src.connect(micGain); micGain.connect(micAc.destination); mic.src = src;
  const now = mic.getAudioTracks()[0]; now.onended = () => { if ($('#mic').checked) micOn('', true); };
  $('#micsel').replaceChildren(...list.map((d, i) => h('option', { value: d.deviceId, selected: d.label === now.label }, d.label || `Microphone ${i + 1}`))); $('#microw').hidden = false; plugged = list.map(d => d.label).join('|');
  if (!quiet) toast(auto ? `Now using ${now.label || 'the microphone'}` : `Listening with ${now.label || 'your microphone'}. `); learnTune();
}
function micOff() { heard = null; if (!mic) return; if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch { } mic.src.disconnect(); micGain.disconnect(); mic.getTracks().forEach(t => { t.onended = null; t.stop(); }); mic = null; }
let micRest = null; document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mic) { micRest = $('#micsel').value; micOff(); } } else if (micRest !== null) { const id = micRest; micRest = null; if ($('#mic').checked) micOn(id, true, true); } });
$('#mic').onchange = e => { S.mic = e.target.checked; keep(); if (S.mic) micOn(''); else { micOff(); sc = null; hud(); $('#microw').hidden = true; } };
$('#micsel').onchange = e => micOn(e.target.value, true);
$('#follow').onchange = e => { S.follow = e.target.value; keep(); if (held) { letGo(); P.play(); } if (S.follow === 'wait' && Room.role) toast('The music cannot wait while a room is open, so only the lyrics will'); };
$('#fix').onchange = e => { S.fix = e.target.checked; keep(); };
$('#hear').onchange = e => { if (micGain) micGain.gain.value = e.target.checked ? 1 : 0; if (e.target.checked) toast('Use headphones or a separate speaker, or it will whistle'); };
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', async () => { if (!mic) return; const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput').map(d => d.label).join('|'); if (l !== plugged) micOn('', true); });
async function learnTune() {
  // For your own files the app can read the tune from the recording itself.
  if (!mic || !cur || !lyr || !lyr.lines.length || tune || hearing || !P.old || !['file', 'demo'].includes(cur.kind)) return; const c = cur, L = lyr, off = lyr.offset; tune = 'working';
  try { const a = await getAudio(); if (cur !== c) return; const m = await Singing.melody(a, L.lines.map(l => ({ start: l.start + off, end: l.end + off }))); if (cur !== c) return; tune = m ? { map: m } : 'none'; if (sc && m) sc.tune = shift(m); } catch { if (cur === c) tune = 'none'; }
}
const shift = m => { const k = Math.round(lyr.offset * 20); return k ? new Map([...m].map(([a, v]) => [a - k, v])) : m; };
let popT; function pop(text, big) { const e = $('#pop'); e.textContent = text; e.className = big ? 'big on' : 'on'; clearTimeout(popT); popT = setTimeout(() => e.className = '', big ? 2600 : 1300); }
function hud() { $('#pts').textContent = mic && sc ? points(sc.points) : ''; $('#streak').textContent = mic && sc && sc.streak > 1 ? `${sc.streak} in a row` : ''; }
/* lyrics that wait for the singer, or put themselves right */
let ear, vclock, align, heard = null, lastV = 0, held = false, waitFor = -1, vpos = 0;
const follow = () => !mic || tap ? 'song' : S.follow === 'wait' && Room.role ? 'voice' : S.follow || 'voice';
function letGo() { held = false; $('#lines').classList.remove('held'); }
function voiceTick(x, now) { const d = tvLag(); return d ? voiceAt(x - d, now) + d : voiceAt(x, now); }
function voiceAt(x, now) {
  if (!mic || !micNode) { if (held) letGo(); vclock = null; return x; }
  if (!vclock || vclock.lines !== lyr.lines) { vclock = new Singing.VoiceClock(lyr.lines); align = new Singing.Aligner(lyr.lines); ear ||= new Singing.Ear(); waitFor = -1; lastV = now; vpos = x; }
  const dt = Math.min(0.25, (now - lastV) / 1000);
  if (now - (heard ? heard.at : 0) >= 48) {
    const step = heard ? Math.min(0.25, (now - heard.at) / 1000) : 0.05; micNode.getFloatTimeDomainData(micBuf); let s = 0; for (const v of micBuf) s += v * v; const rms = Math.sqrt(s / micBuf.length);
    heard = { at: now, rms, p: rms > 0.004 ? Singing.pitch(micBuf, micAc.sampleRate) : { midi: 0, clear: 0 } }; $('#level').style.width = Math.min(100, rms * 420) + '%'; ear.hear(step, rms, heard.p);
    if (playing && S.fix !== false && !lyr.rough && Room.role !== 'guest' && !tap) {
      const d = align.hear(x, step, ear.on, sc ? sc.lag : 0.1);
      if (d) { lyr.offset = Math.round((lyr.offset + d) * 10) / 10; saveLyrics(); layPages(); Room.words(); vclock = null; if (!$('#t-words').hidden) renderWords(); toast(`Lyrics moved ${Math.abs(d).toFixed(1)} s ${d > 0 ? 'later' : 'earlier'} to match your singing. Change it under Lyrics.`); return x - d; }
    }
  }
  lastV = now; const how = follow();
  if (how === 'wait') {
    const L = lyr.lines; let i = -1; while (i + 1 < L.length && L[i + 1].start <= x) i++;
    if (held) { if (ear.on) { letGo(); waitFor = i; P.play(); } else if (playing && now - held > 1200) { letGo(); waitFor = i; } }
    else if (playing && i >= 0) { if (ear.on && x < L[i].end) waitFor = i; else if (i + 1 < L.length && ear.on && L[i + 1].start - x < 0.5) waitFor = i + 1; else if (waitFor < i && x > L[i].start + 0.3 && x < L[i].end) { held = now; P.pause(); $('#lines').classList.add('held'); pop('Waiting for you', true); if (window.Droid) Droid.awake(true); } }
    return x;
  }
  if (held) letGo(); if (how !== 'voice') { vclock.v = null; return x; }
  if (playing) vpos = vclock.at(x, dt, ear.on); else if (Math.abs(x - vclock.x) > 1.5) vpos = x; return vpos;
}
// Sound from a TV reaches the singer a moment late, so their voice is compared with the moment they heard.
const tvLag = () => S.tv ? S.tvlag ?? 0.2 : 0;
function scoreTick(x, now) {
  x -= tvLag();
  if (!mic || !playing || now - lastS < 48) return; const dt = Math.min(0.2, (now - lastS) / 1000); lastS = now;
  if (!sc || sc.from !== lyr.lines) { sc = new Singing.Score(lyr.lines); sc.from = lyr.lines; if (tune && tune.map) sc.tune = shift(tune.map); else learnTune(); hud(); }
  sc.key = key; if (!heard) return; const ev = sc.frame(x, dt, heard.rms, heard.p);
  for (const e of ev) if (e.line) pop(e.note ? `${e.line}, ${e.note}` : e.line); const m = ev.filter(e => e.milestone).pop(); if (m) pop(m.milestone, true); if (ev.length) { hud(); if (Room.role) Room.myPoints(sc.points); }
}
/* career milestones, kept on this phone */
const GOALS = [['first', 'First song scored', c => c.songs >= 1], ['song5', '5 songs', c => c.songs >= 5], ['song25', '25 songs', c => c.songs >= 25], ['hit5', '5 000 points in one song', c => c.best >= 5000], ['hit8', '8 000 points in one song', c => c.best >= 8000], ['row5', '5 great lines in a row', c => c.streak >= 5], ['row15', '15 great lines in a row', c => c.streak >= 15], ['notes', '85% of the notes in one song', c => c.notes >= 85], ['time', '90% on time in one song', c => c.timing >= 90], ['tot', '50 000 points in total', c => c.total >= 50000], ['tot2', '250 000 points in total', c => c.total >= 250000]];
const career = () => Object.assign({ songs: 0, best: 0, streak: 0, notes: 0, timing: 0, total: 0, got: {}, top: [] }, load('career', {}));
function finishScore(was) {
  if (!sc || !was) return []; const r = sc.result(); sc = null; hud(); if (!r.sang) return [];
  const c = career(), name = was.singer || S.singer || 'Singer', id = lkeyOf(was), old = c.top.filter(t => t.id === id).reduce((a, t) => Math.max(a, t.p), 0);
  c.songs++; c.total += r.points; for (const k of ['notes', 'timing', 'streak']) c[k] = Math.max(c[k], r[k]); c.best = Math.max(c.best, r.points);
  const fresh = GOALS.filter(g => !c.got[g[0]] && g[2](c)); fresh.forEach(g => c.got[g[0]] = Date.now());
  c.top = [...c.top, { id, t: was.title, a: was.artist, n: name, p: r.points, at: Date.now() }].sort((a, b) => b.p - a.p).slice(0, 60); save('career', c);
  const bar = (n, v) => h('div', { className: 'meter' }, h('span', {}, n), h('i', {}, Object.assign(h('b'), { style: `width:${v}%` })), h('span', {}, v + '%'));
  return [h('div', { className: 'result' }, h('div', { className: 'stars', role: 'img', ariaLabel: `${r.stars} out of 5 stars` }, '★'.repeat(r.stars), h('span', {}, '★'.repeat(5 - r.stars))), h('strong', {}, points(r.points)), h('p', {}, `${name}${old && r.points > old ? ', a new best for this song' : ', points out of 10 000'}`),
    bar('Notes', r.notes), bar('Timing', r.timing), bar('Words', r.words), r.streak > 1 ? h('p', {}, `Best run: ${r.streak} great lines in a row`) : null, r.byTune ? null : h('small', {}, 'The app cannot hear this song’s own tune, so notes are judged on singing cleanly and in key.')),
    ...fresh.map(g => h('div', { className: 'badge' }, 'Milestone: ' + g[1])), h('button', { className: 'quiet', onclick: showScores }, 'All scores')];
}
const lkeyOf = c => c.kind === 'yt' || c.was === 'yt' ? 'y:' + c.vid : c.kind + ':' + (c.fid || c.title);
function showScores() {
  const c = career(); $('#scorebody').replaceChildren(h('p', {}, c.songs ? `${c.songs} song${c.songs > 1 ? 's' : ''}, ${points(c.total)} points in total` : 'Turn on the microphone under Sound and sing a song to get your first score.'),
    c.top.length ? h('ol', { className: 'top' }, c.top.slice(0, 15).map(t => h('li', {}, h('span', {}, h('b', {}, t.n), h('small', {}, t.t)), h('b', {}, points(t.p))))) : '', h('h3', {}, 'Milestones'), h('ul', { className: 'goals' }, GOALS.map(g => h('li', { className: c.got[g[0]] ? 'got' : '' }, g[1], h('span', {}, c.got[g[0]] ? 'Done' : 'To do'))))); $('#scores').showModal();
}
$('#scorebtn').onclick = showScores;

/* ---------- backdrop ---------- */
const cv = $('#backdrop'), g = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion:reduce)'), lvl = new Uint8Array(256); let avg = 0.2, lastBg = 0, punch = 0, bgDone = '';
const spots = Array.from({ length: 84 }, (_, i) => ({ a: i * 2.399, y: (i % 12) / 11, c: ['#ffd63d', '#ffc9d3', '#c6efd8', '#c4e4fb'][i % 4] }));
function backdrop(now) {
  if (document.hidden) return; let kind = S.wall === 'own' && !own ? 'plasma' : WALLS[S.wall] ? S.wall : 'plasma'; if (kind === 'own') return;
  if (document.body.classList.contains('idle') && ['video', 'yt'].includes(stage.dataset.src) && (stage.dataset.view === 'video' || (stage.dataset.src === 'video' && stage.dataset.view === 'over'))) return;   // a video covers it completely
  const every = saving() ? (playing ? 33 : 66) : playing ? 0 : 33; if (now - lastWall < every - 4) return; lastWall = now;
  if (WALLS[kind].glsl) {
    if (still.matches && bgDone === kind) return; const s = [0, 0, 0, 0];
    if (analyser && playing && cur && cur.kind !== 'yt' && cur.kind !== 'remote') { analyser.getByteFrequencyData(lvl); const band = (a, b) => { let v = 0; for (let i = a; i < b; i++) v += lvl[i]; return v / (b - a) / 255; }; s[0] = band(1, 4); s[1] = band(6, 30); s[2] = band(50, 130) * 1.6; }
    else if (playing) { const v = heard ? Math.min(1, heard.rms * 7) : 0; s[0] = 0.32 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(now / 1000 * 6.3), 3) + v * 0.3; s[1] = 0.25 + v * 0.5; s[2] = 0.2 + v * 0.4; }
    else s[0] = 0.12 + 0.08 * Math.sin(now / 1400);
    avg += (s[0] - avg) * 0.03; s[3] = Math.max(0, Math.min(1, (s[0] - avg) * 5)); if (Live.draw(kind, now, s, still.matches, every)) { bgDone = kind; cv.hidden = true; $('#live').hidden = false; return; } kind = 'curtain';
  }
  cv.hidden = false; $('#live').hidden = true; if (now - lastBg < 33 || ((still.matches || kind === 'plain') && bgDone === kind)) return; lastBg = now; bgDone = kind;
  if (analyser && playing) { analyser.getByteFrequencyData(lvl); let s = 0; for (let i = 1; i < 8; i++) s += lvl[i]; punch += (Math.max(0, s / 7 / 255 - 0.45) - punch) * 0.35; } else punch *= 0.9;
  const t = still.matches ? 0 : now / 1000;
  if (kind === 'plain') { g.fillStyle = '#04272c'; g.fillRect(0, 0, 320, 180); return; }
  if (kind === 'curtain') {
    for (let x = 0; x < 320; x++) { const f = 0.5 + 0.5 * Math.sin(x * 0.24 + Math.sin(t * 0.5 + x * 0.021) * 1.1), k = 0.34 + 0.5 * f * f; g.fillStyle = `rgb(${150 * k | 0},${22 * k | 0},${58 * k | 0})`; g.fillRect(x, 0, 1, 180); }
    for (const [sx, sp] of [[0.32, 0.23], [0.68, 0.31]]) { const X = 320 * sx + Math.sin(t * sp) * 46, Y = 84 + Math.cos(t * sp * 1.3) * 16, G = g.createRadialGradient(X, Y, 8, X, Y, 92 + punch * 60); G.addColorStop(0, `rgba(255,190,150,${0.3 + punch * 0.5})`); G.addColorStop(1, 'rgba(255,190,150,0)'); g.fillStyle = G; g.fillRect(0, 0, 320, 180); }
    const G = g.createLinearGradient(0, 120, 0, 180); G.addColorStop(0, 'rgba(20,4,10,0)'); G.addColorStop(1, 'rgba(20,4,10,.75)'); g.fillStyle = G; g.fillRect(0, 0, 320, 180); return;
  }
  g.fillStyle = '#06343a'; g.fillRect(0, 0, 320, 180);
  for (const s of spots) { const a = s.a + t * 0.22, z = Math.cos(a); if (z < 0.05) continue; g.globalAlpha = z * (0.35 + punch); g.fillStyle = s.c; g.beginPath(); g.ellipse(160 + Math.sin(a) * 175, 12 + s.y * 156, 3 + 5 * z, 4 + 3 * z, 0.3 * Math.sin(a), 0, 7); g.fill(); } g.globalAlpha = 1;
}
// Battery: fewer wallpaper frames while nothing plays, and fewer still when the battery is low.
let lastWall = 0, low = false; const saving = () => S.eco === 'on' || (S.eco !== 'off' && low);
if (navigator.getBattery) navigator.getBattery().then(b => { const see = () => { low = !b.charging && b.level <= 0.2; }; see(); b.addEventListener('levelchange', see); b.addEventListener('chargingchange', see); }).catch(() => { });
$('#eco').value = S.eco || 'auto'; $('#eco').onchange = e => { S.eco = e.target.value; keep(); };
let own = null, ownUrl; Live.start($('#live'));
const LIVE = Object.keys(WALLS).filter(k => WALLS[k].glsl);
function setWall(id, quiet) { S.wall = id; keep(); const w = $('#wall'); w.classList.add('swap'); setTimeout(() => { setBg(); w.classList.remove('swap'); }, 260); if (!quiet) toast(WALLS[id].name); }
function nextWall(quiet) { const i = LIVE.indexOf(S.wall); setWall(LIVE[(i + 1) % LIVE.length], quiet); }
$('#walls').replaceChildren(...Object.entries(WALLS).map(([k, w]) => { const b = h('button', { type: 'button', role: 'radio', onclick: () => { S.shuffle = $('#shuffle').checked = false; setWall(k, true); } }, h('span', {}, w.name)); b.dataset.w = k; if (w.glsl) b.style.backgroundImage = `linear-gradient(#0000 45%,#000b),url(walls/${k}.jpg)`; else b.style.backgroundColor = w.tint; return b; }));
$('#wallbtn').onclick = () => { S.shuffle = $('#shuffle').checked = false; nextWall(); }; $('#shuffle').onchange = e => { S.shuffle = e.target.checked; keep(); };
function setBg() {
  bgDone = ''; const isv = own && own.type.startsWith('video/'), use = S.wall === 'own' && !!own, w = WALLS[S.wall] || WALLS.plasma; const st = document.documentElement.style; st.setProperty('--t', w.tint); st.setProperty('--lamp', w.lamp);
  $$('#walls button').forEach(b => b.setAttribute('aria-checked', b.dataset.w === S.wall)); $('#ownrow').hidden = S.wall !== 'own'; if (S.lay) applyLayer();
  $('#ownpic').hidden = !(use && !isv); $('#ownvid').hidden = !(use && isv); if (use && isv) $('#ownvid').play().catch(() => { });
}
function loadOwn(b) { own = b; if (ownUrl) URL.revokeObjectURL(ownUrl); ownUrl = URL.createObjectURL(b); $(b.type.startsWith('video/') ? '#ownvid' : '#ownpic').src = ownUrl; setBg(); }

/* ---------- lyrics layer: only over your own pictures and videos ---------- */
const LAY = { x: 50, y: 82, s: 100, o: 100, strip: false }, fingers = new Map(); let pinch = null;
S.lay = { ...LAY, ...S.lay };
const layerFits = () => (stage.dataset.src === 'video' && stage.dataset.view === 'over') || (stage.dataset.src === 'audio' && S.wall === 'own' && !!own);
function applyLayer() {
  const on = layerFits(), l = S.lay; if (on !== stage.classList.contains('layered')) { stage.classList.toggle('layered', on); on ? stage.append($('#hud')) : $('#lyr').prepend($('#hud')); if (!on) $('#layer').hidden = true; else if (!load('laytip', 0)) { save('laytip', 1); toast('Drag the lyrics to move them. Pinch to resize.'); } }
  $('#laybtn').hidden = !on; stage.classList.toggle('strip', l.strip); for (const [k, v] of [['--lx', l.x], ['--ly', l.y], ['--ls', l.s], ['--lo', l.o]]) stage.style.setProperty(k, v);
  $('#lsize').value = l.s; $('#lopa').value = l.o; $('#lstrip').checked = l.strip; fit(); if (on) inside();
}
function inside() { // keep the words on the picture
  const b = $('#lyr').getBoundingClientRect(), a = stage.getBoundingClientRect(), hx = Math.min(50, b.width / a.width * 50), hy = Math.min(50, b.height / a.height * 50), l = S.lay; if (!b.height) return;
  stage.style.setProperty('--lx', Math.max(hx, Math.min(100 - hx, l.x))); stage.style.setProperty('--ly', Math.max(hy, Math.min(100 - hy, l.y)));
}
const setLay = o => { Object.assign(S.lay, o); keep(); applyLayer(); }, between = (v, a, b) => Math.max(a, Math.min(b, v));
$('#laybtn').onclick = e => { const p = $('#layer'); p.hidden = !p.hidden; e.currentTarget.setAttribute('aria-expanded', !p.hidden); };
$('#lsize').oninput = e => setLay({ s: +e.target.value }); $('#lopa').oninput = e => setLay({ o: +e.target.value }); $('#lstrip').onchange = e => setLay({ strip: e.target.checked }); $('#lreset').onclick = () => setLay({ ...LAY });
$$('#layer [data-y]').forEach(b => b.onclick = () => setLay({ x: 50, y: +b.dataset.y }));
$('#lyr').addEventListener('pointerdown', e => { if (!stage.classList.contains('layered')) return; e.preventDefault(); $('#lyr').setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); $('#lyr').classList.add('moving'); S.lay.x = +stage.style.getPropertyValue('--lx'); S.lay.y = +stage.style.getPropertyValue('--ly'); if (fingers.size === 2) { const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: S.lay.s }; } });
$('#lyr').addEventListener('pointermove', e => {
  const p = fingers.get(e.pointerId); if (!p) return; const r = stage.getBoundingClientRect(), n = fingers.size; S.lay.x = between(S.lay.x + (e.clientX - p[0]) / r.width * 100 / n, 0, 100); S.lay.y = between(S.lay.y + (e.clientY - p[1]) / r.height * 100 / n, 0, 100); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (n === 2 && pinch) { const [a, b] = [...fingers.values()]; S.lay.s = Math.round(between(pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, 40, 220)); } applyLayer();
});
for (const n of ['pointerup', 'pointercancel']) $('#lyr').addEventListener(n, e => { if (!fingers.delete(e.pointerId)) return; pinch = null; if (!fingers.size) { $('#lyr').classList.remove('moving'); S.lay.x = +stage.style.getPropertyValue('--lx'); S.lay.y = +stage.style.getPropertyValue('--ly'); keep(); } });
$('#lyr').addEventListener('wheel', e => { if (!stage.classList.contains('layered')) return; e.preventDefault(); setLay({ s: between(S.lay.s - Math.sign(e.deltaY) * 6, 40, 220) }); }, { passive: false });

/* ---------- controls ---------- */
function openTab(n) { $$('nav [role=tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.t === n)); $$('.tab').forEach(t => t.hidden = t.id !== 't-' + n); if (n === 'words') rowNow = -1; if (n === 'music') drawLibrary(); }
$$('nav [role=tab]').forEach(b => b.onclick = () => openTab(b.dataset.t));
$('#play').onclick = () => playing ? P.pause() : P.play(); $('#restart').onclick = () => { P.seek(0); sc = null; P.play(); };
$('#skip').onclick = () => cur && queue.length ? next() : cur ? stop() : next();
$('#seek').oninput = e => { seeking = true; $('#tcur').textContent = fmt(e.target.value / 1000 * P.dur()); }; $('#seek').onchange = e => { seeking = false; P.seek(e.target.value / 1000 * P.dur()); };
$$('#views button').forEach(b => b.onclick = () => { if (b.classList.contains('no')) return toast('YouTube does not allow lyrics on top of its videos. Use Side or Below, or a karaoke version, which has the words in the picture.'); S.view[stage.dataset.src] = b.dataset.v; keep(); setSrc(stage.dataset.src); layPages(); });
$('#mixbtn').onclick = e => { const m = $('#mix'); m.hidden = !m.hidden; e.currentTarget.setAttribute('aria-expanded', !m.hidden); };
$('#vol').oninput = e => { S.vol = +e.target.value; media.volume = S.vol / 100; if (yt && yt.setVolume) yt.setVolume(S.vol); keep(); };
$$('.step button[data-s]').forEach(b => b.onclick = () => {
  const d = +b.dataset.d; if (b.dataset.s === 'key') { key = Math.max(-6, Math.min(6, key + d)); $('#okey').textContent = key > 0 ? '+' + key : key; sendFx(); return; }
  const a = [0.5, 0.75, 1, 1.25, 1.5]; speed = a[Math.max(0, Math.min(4, a.indexOf(speed) + d))]; $('#ospeed').textContent = speed * 100 + '%'; media.playbackRate = media.defaultPlaybackRate = speed; if (yt && yt.setPlaybackRate) yt.setPlaybackRate(speed);
});
$('#cut').onchange = () => { sendFx(); setSrc(stage.dataset.src); };
let idleT; function wake() { document.body.classList.remove('idle'); clearTimeout(idleT); if (document.body.classList.contains('fullmode')) idleT = setTimeout(() => playing && document.body.classList.add('idle'), 3000); }
addEventListener('pointermove', wake); addEventListener('pointerdown', wake);
function full(on = !document.body.classList.contains('fullmode')) { if (window.Droid) Droid.full(on); document.body.classList.toggle('fullmode', on); $('#full .sr').textContent = on ? 'Exit full screen' : 'Full screen'; const d = document; if (on && !window.Droid && d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(() => { }); if (!on && d.fullscreenElement) d.exitFullscreen(); wake(); }
$('#full').onclick = () => full(); document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('fullmode')) full(false); });
addEventListener('keydown', e => {
  if ($('#settings').open || $('#scores').open || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !/range|checkbox/.test(e.target.type)) return;
  if (tap && e.key === ' ') { e.preventDefault(); if (!e.repeat) doTap(); return; }
  if (e.key === ' ' && e.target.tagName === 'BUTTON') return;
  const k = { ' ': () => $('#play').click(), ArrowLeft: () => P.seek(P.time() - 5), ArrowRight: () => P.seek(P.time() + 5), f: () => full(), n: () => $('#skip').click() }[e.key.length > 1 ? e.key : e.key.toLowerCase()];
  if (k && !(e.target.type === 'range')) { e.preventDefault(); k(); }
});
$('#search').onsubmit = e => { e.preventDefault(); search(); };
$('#q').addEventListener('paste', () => setTimeout(() => linkId($('#q').value) && search()));
$('#kver').onchange = e => { S.kver = e.target.checked; keep(); if (found && !found.link) search(); }; $('#sort').onchange = e => { S.sort = e.target.value; keep(); renderFound(); };
$('#turns').onchange = e => { S.turns = e.target.checked; keep(); if (S.turns) { takeTurns(); saveQueue(); } };
const names = () => $('#names').replaceChildren(...S.names.map(n => h('option', { value: n })));
for (const [id, play] of [['playfile', true], ['videos', false]]) $('#' + id).onchange = e => { addFiles(e.target.files, play).then(() => e.target.value = ''); };
$('#files').onchange = e => { addFiles(e.target.files).then(() => e.target.value = ''); }; $('#mq').oninput = renderLibrary;
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over'); if (e.dataTransfer.files.length) { openTab('music'); addFiles(e.dataTransfer.files); } });

/* ---------- room ---------- */
Cam.init();
function renderRoom() {
  const box = $('#room'), R = Room, st = R.st; $('#rdot').hidden = !R.role;
  if (!R.role) {
    const nm = h('input', { maxLength: 24, value: S.singer, autocomplete: 'off', placeholder: 'Name', id: 'rname' }), code = h('input', { id: 'rcode', maxLength: 9, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, placeholder: 'ABC234', ariaLabel: 'Share code' });
    const named = () => { S.singer = nm.value.trim(); $('#singer').value = S.singer; keep(); };
    const how = (v, t, d) => h('label', { className: 'tick how' }, h('input', { type: 'radio', name: 'how', value: v, checked: (S.how || 'here') === v, onchange: () => { S.how = v; keep(); } }), h('span', {}, h('b', {}, t), h('small', {}, d)));
    return box.replaceChildren(h('label', { className: 'who' }, 'Your name', nm),
      h('div', { className: 'note' }, h('h2', {}, 'Start a room'), h('p', {}, 'This phone plays the music. Friends join with a code, see the words in time, and add songs.'), h('button', { className: 'main', onclick: () => { named(); R.begin('host', Link.newCode()); } }, 'Start a room')),
      h('form', { className: 'note', onsubmit: e => { e.preventDefault(); const c = Link.clean(code.value); if (c.length < 6) return toast('The code has 6 letters and numbers'); named(); R.begin('guest', c, S.how === 'away'); } }, h('h2', {}, 'Join a room'), code,
        how('here', 'We are in the same place', 'Words here, music from the host'), how('away', 'I am somewhere else', 'The video and sound play here too'), h('button', { className: 'main' }, 'Join')));
  }
  const people = R.role === 'host' ? R.board() : st ? st.m : [];
  const text = `Sing with me on Singify! Tap to join: https://mcenderry30.github.io/singify/#join-${R.code}\nOr open Singify, tap Room, and enter ${R.code}`;
  box.replaceChildren(h('div', { className: 'slip code' }, h('small', {}, 'Share code'), h('strong', {}, R.code)),
    R.note ? h('p', { role: 'status' }, R.note) : '',
    h('div', { className: 'btns' }, h('button', { className: 'main', onclick: async () => { if (window.Droid) return Droid.share(text); if (navigator.share) return navigator.share({ text }).catch(() => { }); try { await navigator.clipboard.writeText(text); toast('Invite copied. Paste it to your friends.'); } catch { toast('The code is ' + R.code); } } }, 'Share the code'), h('button', { onclick: () => R.leave() }, R.role === 'host' ? 'Close the room' : 'Leave')),
    R.role === 'guest' ? h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: R.sound, onchange: e => R.setSound(e.target.checked) }), 'Play the video and sound here too') : h('p', {}, 'Keep the app open on this phone while the room is on.'),
    h('button', { className: 'cambtn' + (Cam.on ? ' live' : ''), onclick: () => { Cam.draw(); $('#camdlg').showModal(); } }, R.role === 'guest' ? 'Show my face on the host’s screen' : 'Show faces on this screen'),
    h('h3', {}, `In the room (${people.length})`), h('ul', { className: 'people' }, [...people].sort((a, b) => b[1] - a[1]).map(([n, p]) => h('li', {}, h('span', {}, n || 'Guest'), h('b', {}, p ? points(p) : '')))));
}

// An invite link opens the Room tab with the code filled in
function invited() { const m = location.hash.match(/^#join-([A-Za-z0-9]{6})$/); if (!m) return; history.replaceState(null, '', location.pathname + location.search); if (Room.role && Room.code === m[1].toUpperCase()) return openTab('room'); if (Room.role) Room.leave(); openTab('room'); $('#rcode').value = m[1].toUpperCase(); $('#rcode').scrollIntoView({ block: 'center' }); toast('Choose how you are joining, then tap Join'); }
addEventListener('hashchange', invited);

/* ---------- show on a TV ---------- */
S.tv = false;   // each visit starts without a TV
let casts = null, picking = 0, wasOn = false, tvName = '';   // casts: Google Cast TVs on this Wi-Fi, null while looking
const inApp = () => window.Droid && Droid.tv;
function pickTv(open) { picking = Date.now(); wasOn = playing; if (!open()) { picking = 0; drawTv('This phone would not open that. Follow the steps below.'); } }
function fillTv() { S.tv = true; keep(); picking = 0; $('#tvdlg').close(); $('#tvbtn').classList.add('live'); if (!document.body.classList.contains('fullmode')) full(true); if (wasOn && !playing && cur) P.play(); wasOn = false; }
function drawTv(note) {
  const ua = navigator.userAgent, apple = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android = /Android/.test(ua), samsung = inApp() ? /samsung/i.test(Droid.maker()) : android, li = (...t) => h('li', {}, ...t.map((x, i) => i % 2 ? h('b', {}, x) : x));
  const ol = (...x) => h('ol', {}, x), one = casts && casts.length === 1 ? casts[0] : null, back = !S.tv && picking && note === undefined;
  const mobile = navigator.connection && navigator.connection.type === 'cellular';
  const once = [li('In Smart View, tap the ', 'three dots', ', then ', 'Settings', '.'), li('Open ', 'Labs', ' and turn on ', 'Chromecast support', '.'), li('Go back. The TV is now in the list. You only do this once.')];
  const lag = S.tv ? h('label', { className: 'lag' }, h('span', {}, 'TV sound delay ', h('output', { id: 'olag' }, tvLag().toFixed(2) + ' s')), h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: tvLag(), oninput: e => { S.tvlag = +e.target.value; keep(); $('#olag').textContent = S.tvlag.toFixed(2) + ' s'; } }), h('small', {}, 'TVs play sound a little late. If the app says you sing late, raise this. With a cable, set it to 0.')) : '';
  const choose = inApp() ? h('button', { type: 'button', className: S.tv || back ? '' : 'main', onclick: () => pickTv(() => Droid.tv()) }, S.tv ? 'Change or disconnect the TV' : 'Choose your TV') : '';
  const fill = h('button', { type: 'button', className: S.tv || back ? 'main' : '', onclick: fillTv }, 'Fill the TV with the song');
  const sound = h('label', { className: 'tick' }, h('input', { type: 'checkbox', checked: !!S.tv, onchange: e => { S.tv = e.target.checked; keep(); drawTv(null); } }), 'The sound is coming from the TV');
  $('#tvbtn').classList.toggle('live', !!S.tv);
  if (S.tv) return $('#tvbody').replaceChildren(h('p', { role: 'status' }, tvName ? 'Connected to ' + tvName : 'Playing on the TV'), note ? h('p', { role: 'status' }, note) : '', fill, lag, choose, sound);
  const found = !inApp() ? '' : h('div', { className: 'note', ariaLive: 'polite' }, h('b', {}, 'Google Cast TVs on your Wi-Fi'), casts === null ? h('p', {}, 'Looking') : casts.length ? h('ul', {}, casts.map(c => h('li', {}, h('b', {}, c.name), c.model && c.model !== c.name ? h('small', {}, c.model) : ''))) : h('p', {}, 'None found. The TV may use Miracast instead: open Screen Share, Miracast or Cast on the TV, then tap Choose your TV.'));
  const castHelp = !inApp() || !casts || !casts.length ? '' : h('details', { open: !!picking }, h('summary', {}, `If ${one ? one.name : 'the TV'} is not in the list`), samsung ? ol(...once) : h('p', {}, 'Swipe down twice from the top of the screen and tap Cast or Screen share.'), h('p', {}, 'Or use Google’s own app: tap the TV there, then Cast my screen.'), h('button', { type: 'button', onclick: () => pickTv(() => Droid.home()) }, 'Open Google Home'));
  const steps = apple ? ol(li('Swipe down from the top right corner to open Control Centre.'), li('Tap ', 'Screen Mirroring', ' and pick your TV or Apple TV. The TV needs AirPlay: iPhones cannot mirror to a TV that only has Google Cast.'), li('Come back to Singify and turn the phone sideways.'))
    : android ? ol(li('Swipe down twice from the top of the screen.'), li('Tap ', 'Smart View', ' on a Samsung, or ', 'Cast', ' or ', 'Screen share', ' on other phones, then pick your TV.'), li('Come back to Singify.'))
      : ol(li('In Chrome, open the menu with three dots at the top right.'), li('Choose ', 'Cast, save and share', ', then ', 'Cast', '.'), li('Pick your TV. Under ', 'Sources', ' choose this tab for the best sound.'));
  $('#tvbody').replaceChildren(h('p', {}, 'The TV shows everything: the video, the words and the singers’ faces.'),
    mobile ? h('p', { role: 'status' }, 'This phone is on mobile data. Connect it to the same Wi-Fi as the TV.') : '', note ? h('p', { role: 'status' }, note) : '',
    ...(back ? [h('p', { role: 'status' }, 'Can you see Singify on the TV?'), fill] : []), choose, found, castHelp,
    inApp() ? h('details', {}, h('summary', {}, 'Connect from the phone’s own menu'), steps) : h('div', {}, h('b', {}, android && samsung ? 'How to connect' : 'How to connect'), steps),
    !inApp() && android ? h('details', {}, h('summary', {}, 'Samsung phone, Google Cast TV'), ol(...once)) : '', ...(back ? [] : [fill]), sound);
}
$('#tvbtn').onclick = () => { if (Date.now() - picking > 18e4) picking = 0; if (inApp()) { casts = null; Droid.look(); } drawTv(); $('#tvdlg').showModal(); };
// The Android app reports: TVs it can see, a TV connecting or leaving, and this app coming back into view
window.lungsCasts = l => { casts = l.slice(0, 8).map(c => ({ name: String(c.name).slice(0, 60), model: String(c.model || '').slice(0, 60) })); if ($('#tvdlg').open && !S.tv) drawTv(); };
window.lungsTv = (on, name) => { tvName = on ? name || '' : ''; if (!on && !S.tv) return; S.tv = on; keep(); $('#tvbtn').classList.toggle('live', on); if (on) { if (cur) fillTv(); else { picking = 0; $('#tvdlg').close(); } } else if ($('#tvdlg').open) drawTv(); toast(on ? 'Connected to ' + (tvName || 'the TV') : 'The TV is disconnected'); };
window.lungsHere = () => { if (!picking) return; if (Date.now() - picking > 18e4) return void (picking = 0); if (S.tv) { if (wasOn && !playing && cur) P.play(); wasOn = false; picking = 0; } else { drawTv(); if (!$('#tvdlg').open) $('#tvdlg').showModal(); } };

/* ---------- called by the Android app ---------- */
window.lungsShared = t => { openTab('find'); $('#q').value = linkId(t) ? (t.match(/https?:\/\/\S+/) || [t])[0] : t.slice(0, 200); search(); };
window.lungsBack = () => { if (!$('#layer').hidden) $('#layer').hidden = true; else if ($('#tvdlg').open) $('#tvdlg').close(); else if ($('#camdlg').open) $('#camdlg').close(); else if ($('#scores').open) $('#scores').close(); else if ($('#settings').open) $('#settings').close(); else if (document.body.classList.contains('fullmode')) full(false); else if (!$('#mix').hidden) $('#mixbtn').click(); else return false; return true; };
window.lungsAway = () => { if (cur && cur.kind === 'yt' && yt && yt.pauseVideo) yt.pauseVideo(); else if (cur && cur.kind !== 'remote') media.pause(); };

/* ---------- settings ---------- */
const HUES = { Yellow: '#ffd63d', Pink: '#ff8fb0', Blue: '#5cc3ff', Green: '#6fe39a', Orange: '#ff9d3d' };
function openSettings() { $('#key').value = S.key; $('#settings').showModal(); }
$('#setbtn').onclick = openSettings; $('#setmob').onclick = openSettings;
$('#settings').onclose = () => { const had = S.key; S.key = $('#key').value.trim(); keep(); if (S.key !== had) { found && found.nokey && S.key ? search() : (found = null, renderFound()); } };
function applyLook() { document.documentElement.style.setProperty('--sung', S.hue); document.documentElement.style.setProperty('--fs', S.size / 100); $('#hue').replaceChildren(...Object.entries(HUES).map(([n, c]) => { const b = h('button', { type: 'button', role: 'radio', ariaLabel: n, ariaChecked: String(S.hue === c), onclick: () => { S.hue = c; keep(); applyLook(); } }); b.style.background = c; return b; })); }
$('#safe').onchange = e => { S.safe = e.target.checked; keep(); }; $('#nlines').onchange = e => { S.nlines = +e.target.value; keep(); layPages(); }; $('#size').oninput = e => { S.size = +e.target.value; keep(); applyLook(); };
$('#ownfile').onchange = async e => { const f = e.target.files[0]; if (!f) return; loadOwn(f); await dbPut('misc', f, 'bg').catch(() => { }); };

/* ---------- buttons on headsets, keyboards and the lock screen ---------- */
if ('mediaSession' in navigator) for (const [a, f] of [['play', () => P.play()], ['pause', () => P.pause()], ['nexttrack', () => Room.role !== 'guest' && next()], ['previoustrack', () => P.seek(0)]]) try { navigator.mediaSession.setActionHandler(a, f); } catch { }

/* ---------- iPhone and iPad ---------- */
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), INSTALLED = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
$('#iosok').onclick = () => { save('ioshint', 1); $('#ios').hidden = true; };
if (/Android/.test(navigator.userAgent) && !window.Droid) addEventListener('beforeinstallprompt', e => {   // Android browsers can install it in one tap
  e.preventDefault(); if (INSTALLED || load('ioshint', 0)) return; $('#ios p').textContent = 'Install Singify on this phone to open it like any other app.'; $('#install').hidden = false; $('#ios').hidden = false;
  $('#install').onclick = async () => { $('#ios').hidden = true; e.prompt(); await e.userChoice.catch(() => { }); };
});
if (IOS) {
  document.documentElement.classList.add('ios'); $('#files').removeAttribute('accept'); $('#playfile').removeAttribute('accept'); // Safari greys out MP3s and lyrics files when a list is given
  if (!INSTALLED && !load('ioshint', 0)) $('#ios').hidden = false;
  // Safari only lets sound start from a tap, and stops it when a call comes in: wake it on every tap
  addEventListener('touchend', () => { if (ac && ac.state !== 'running') ac.resume(); if (micAc && micAc.state !== 'running') micAc.resume(); }, { passive: true });
}

/* ---------- start ---------- */
for (const [id, k] of [['safe', 'safe'], ['kver', 'kver'], ['turns', 'turns'], ['shuffle', 'shuffle']]) $('#' + id).checked = S[k];
for (const [id, k] of [['nlines', 'nlines'], ['size', 'size'], ['sort', 'sort'], ['vol', 'vol'], ['singer', 'singer']]) $('#' + id).value = S[k];
$('#follow').value = S.follow || 'voice'; $('#fix').checked = S.fix !== false; names(); applyLook(); openTab('find'); setSrc('none'); renderQueue(); renderFound(); renderWords(); idle(); renderRoom(); requestAnimationFrame(frame);
{ const r = load('room', null); if (r && r.code && Date.now() - r.at < 4 * 36e5) Room.begin(r.role, r.code, r.sound); }
Promise.all([dbAll('files'), dbGet('misc', 'notes').catch(() => null)]).then(([l, n]) => { notes = n || {}; library = l.map(f => Object.assign(f, notes[f.id])).sort((a, b) => b.at - a.at); renderLibrary(); lookUp(); }).catch(() => toast('This browser is not letting the app save songs. Private windows do that.'));
dbGet('misc', 'bg').then(b => b && loadOwn(b)).catch(() => { });
invited();
if (S.mic && navigator.mediaDevices) { $('#mic').checked = true; addEventListener('pointerdown', () => { if (!mic && $('#mic').checked) micOn('', false); }, { once: true }); }
if (location.protocol === 'file:') breakScreen(h('h2', {}, 'Open it with the starter'), h('p', {}, 'Close this tab and double-click “Start Singify.bat” in the same folder. YouTube does not work when the page is opened directly.'));
else if (!window.Droid && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
