/* Singing score: hears the note being sung, and compares notes and timing with the song. No page access here. */
(function (root) {
  // Finds the sung note in a slice of sound (McLeod pitch method). Returns a MIDI note number and how clear it was.
  function pitch(buf, rate) {
    const step = Math.max(1, Math.round(rate / 22050)), sr = rate / step, n = Math.min(1024, Math.floor(buf.length / step)), x = new Float32Array(n); let mean = 0, pow = 0;
    for (let i = 0; i < n; i++) { let v = 0; for (let k = 0; k < step; k++) v += buf[i * step + k]; x[i] = v / step; mean += x[i]; } mean /= n;
    for (let i = 0; i < n; i++) { x[i] -= mean; pow += x[i] * x[i]; } if (pow / n < 1e-7) return { midi: 0, clear: 0 };
    const lo = Math.floor(sr / 1000), hi = Math.min(Math.ceil(sr / 75), n >> 1), d = new Float32Array(hi + 2); let m = 2 * pow;
    for (let t = 0; t <= hi; t++) { if (t) m -= x[t - 1] * x[t - 1] + x[n - t] * x[n - t]; let r = 0; for (let i = 0; i < n - t; i++) r += x[i] * x[i + t]; d[t] = m > 0 ? 2 * r / m : 0; }
    let t = 1, best = 0; while (t < hi && d[t] > 0) t++;
    const peaks = []; for (; t < hi; t++) if (t >= lo && d[t] > 0 && d[t] >= d[t - 1] && d[t] > d[t + 1]) { peaks.push(t); best = Math.max(best, d[t]); }
    const p = peaks.find(q => d[q] >= best * 0.9); if (!p) return { midi: 0, clear: 0 };
    const a = d[p - 1], b = d[p], c = d[p + 1], q = p + (a - c) / (2 * (a - 2 * b + c) || 1);
    return { midi: 69 + 12 * Math.log2(sr / q / 440), clear: Math.min(1, b) };
  }
  const near = (a, b) => { const d = (((a - b) % 12) + 12) % 12; return Math.min(d, 12 - d); };     // any octave counts, so children and adults can sing the same song
  const clamp = v => Math.max(0, Math.min(1, v));

  // Reads the tune out of the recording, only where words are sung. Gives null if no clear tune can be heard.
  async function melody(audio, lines, rest = () => new Promise(r => setTimeout(r))) {
    const L = audio.getChannelData(0), R = audio.numberOfChannels > 1 ? audio.getChannelData(1) : L, sr = audio.sampleRate, N = Math.round(sr / 22050) * 1024, map = new Map(), buf = new Float32Array(N); let tried = 0, n = 0;
    const a = 1 - Math.exp(-2 * Math.PI * 180 / sr);
    for (const l of lines) for (let k = Math.ceil(l.start * 20); k <= l.end * 20; k++) {
      const c = Math.round(k / 20 * sr) - (N >> 1); if (c < 0 || c + N > L.length || map.has(k)) continue; let low = 0;
      for (let i = 0; i < N; i++) { const v = (L[c + i] + R[c + i]) / 2; low += (v - low) * a; buf[i] = v - low; }
      const p = pitch(buf, sr); tried++; map.set(k, p.clear > 0.6 && p.midi > 40 && p.midi < 88 ? p.midi : null); if (++n % 24 === 0) await rest();
    }
    let ok = 0; map.forEach(v => { if (v != null) ok++; }); return tried && ok / tried > 0.3 ? map : null;
  }

  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  class Score {
    constructor(lines) {
      this.lines = lines.map(l => ({ l, seen: 0, need: 0, sung: 0, note: 0, noteN: 0, on: null, first: 0, firstN: 0, done: false }));
      this.total = this.lines.reduce((a, r) => a + this.weight(r.l), 0) || 1; this.raw = 0; this.points = 0; this.streak = 0; this.bestStreak = 0; this.perfect = 0;
      this.floor = 0.004; this.delay = []; this.lag = 0.1; this.hist = new Float32Array(12); this.cx = 0; this.cy = 0; this.heard = 0; this.prev = null; this.quiet = 9; this.sum = { notes: 0, timing: 0, words: 0, w: 0 }; this.hit = new Set(); this.tune = null; this.key = 0; this.usedTune = 0; this.usedKey = 0;
    }
    weight(l) { return Math.min(6, Math.max(0.6, l.end - l.start)); }
    reference(x) { if (!this.tune) return null; const k = Math.round(x * 20), out = []; for (const i of [k - 1, k, k + 1, k - 2, k + 2]) { const v = this.tune.get(i); if (v != null) out.push(v + this.key); } return out.length ? out : null; }
    noteScore(x, midi) {
      const ref = this.reference(x);
      if (ref) { this.usedTune++; const d = Math.min(...ref.map(r => near(midi, r))); return d <= 0.7 ? 1 : d <= 1.3 ? 0.5 : 0; }
      if (this.tune) return null;                        // the recording has no clear note here, so do not judge this moment
      this.usedKey++;                                    // no tune to compare with: judge landing cleanly on notes of one key
      const ang = midi * 2 * Math.PI; this.cx = this.cx * 0.995 + Math.cos(ang); this.cy = this.cy * 0.995 + Math.sin(ang);
      const tuned = midi - Math.atan2(this.cy, this.cx) / (2 * Math.PI), pc = ((Math.round(tuned) % 12) + 12) % 12, off = Math.abs(tuned - Math.round(tuned));
      this.hist[pc]++; this.heard++; let top = -1, root = 0; for (let k = 0; k < 12; k++) { const s = MAJOR.reduce((a, i) => a + this.hist[(k + i) % 12], 0); if (s > top) { top = s; root = k; } }
      const inKey = this.heard < 20 || MAJOR.includes((pc - root + 12) % 12), steady = this.prev != null && Math.abs(midi - this.prev) < 0.45;
      return clamp(1.25 - off * 2.2) * (inKey ? 1 : 0.35) * (steady ? 1 : 0.6);
    }
    /* one moment of listening. x: place in the song, dt: seconds since the last one */
    frame(x, dt, rms, p) {
      const ev = [], thr = Math.max(0.008, this.floor * 2.5), sing = rms > thr && (p.clear > 0.45 || rms > thr * 2.5); if (rms < this.floor) this.floor += (rms - this.floor) * 0.3; else this.floor += (rms - this.floor) * (sing ? 0.0006 : 0.03);
      const y = x - this.lag;                            // sound reaches the microphone and the app slightly late
      for (const r of this.lines) {
        const { l } = r; if (r.done || l.start > x + 0.6) continue;
        if (y > l.end + 0.25) { r.done = true; if (r.seen >= (l.end - l.start) * 0.5) this.finish(r, ev); continue; }
        if (sing && r.on == null && this.quiet > 0.12 && x > l.start - 0.5) r.on = x - l.start;
        if (y < l.start || y > l.end) continue; r.seen += dt;
        if (l.words.some(w => y >= w.s && y <= w.e)) { r.need += dt; if (sing) { r.sung += dt; if (p.clear > 0.6) { const n = this.noteScore(y, p.midi); if (n != null) { r.note += n; r.noteN++; r.lo = Math.min(r.lo ?? p.midi, p.midi); r.hi = Math.max(r.hi ?? p.midi, p.midi); } } } }
        if (y < l.start + 0.45) { r.firstN++; if (sing) r.first++; }
      }
      this.quiet = sing ? 0 : this.quiet + dt; this.prev = sing && p.clear > 0.6 ? p.midi : null; return ev;
    }
    finish(r, ev) {
      const words = r.need ? clamp(r.sung / r.need / 0.75) : 0, flat = !this.tune && r.l.words.length > 3 && r.hi - r.lo < 1.2;   // one held note is not a tune
      const notes = r.noteN > 2 ? clamp(r.note / r.noteN * 1.12) * (flat ? 0.4 : 1) : 0;
      let timing = 0;
      if (r.on != null) { timing = clamp(1.15 - Math.max(0, Math.abs(r.on - this.lag) - 0.1) / 0.5); if (words > 0.3 && r.on > -0.1 && r.on < 0.5) { this.delay = [...this.delay, r.on].slice(-9); if (this.delay.length > 2) { const s = [...this.delay].sort((a, b) => a - b); this.lag = Math.min(0.35, Math.max(0.03, s[s.length >> 1])); } } }
      else if (r.firstN) timing = clamp(r.first / r.firstN);
      timing *= Math.min(1, words * 1.6);
      const q = words < 0.15 ? 0 : 0.5 * notes + 0.35 * timing + 0.15 * words, w = this.weight(r.l);
      this.sum.notes += notes * w; this.sum.timing += timing * w; this.sum.words += words * w; this.sum.w += w; this.raw += q * w; this.points = Math.min(10000, Math.round(this.raw / this.total * 1000) * 10);
      const label = q >= 0.85 ? 'Perfect' : q >= 0.68 ? 'Great' : q >= 0.45 ? 'Good' : q > 0 ? 'Keep going' : ''; if (q >= 0.85) this.perfect++;
      if (q >= 0.68) { this.streak++; this.bestStreak = Math.max(this.bestStreak, this.streak); } else this.streak = 0;
      if (label) ev.push({ line: label, note: notes >= 0.75 ? 'right notes' : timing >= 0.8 ? 'right on time' : words > 0.8 ? 'every word' : '' });
      const once = (id, t) => { if (!this.hit.has(id)) { this.hit.add(id); ev.push({ milestone: t }); } };
      for (const n of [3, 5, 10, 20]) if (this.streak >= n) once('s' + n, `${n} great lines in a row`);
      for (const n of [2500, 5000, 7500, 9000]) if (this.points >= n) once('p' + n, `${n.toLocaleString('en').replace(',', ' ')} points`);
    }
    result() { const w = this.sum.w || 1, pc = v => Math.round(v / w * 100); return { points: this.points, stars: Math.max(this.points ? 1 : 0, Math.min(5, Math.round(this.points / 1700))), notes: pc(this.sum.notes), timing: pc(this.sum.timing), words: pc(this.sum.words), streak: this.bestStreak, perfect: this.perfect, sang: this.sum.words > 0.5, byTune: this.usedTune > this.usedKey }; }
  }
  // Decides, moment by moment, whether somebody is singing. Short breaths do not count as stopping.
  class Ear {
    constructor() { this.floor = 0.004; this.since = 9; this.run = 0; this.on = false; }
    hear(dt, rms, p) {
      const thr = Math.max(0.008, this.floor * 2.5), v = rms > thr && (p.clear > 0.45 || rms > thr * 2.5);
      this.floor += (rms - this.floor) * (rms < this.floor ? 0.3 : v ? 0.0006 : 0.03); this.raw = v;
      this.run = v ? this.run + dt : 0; this.since = v ? 0 : this.since + dt; this.on = this.on ? this.since < 0.35 : this.run >= 0.08; return this.on;
    }
  }

  // Where the highlight should be when it follows the singer. x is where the song is.
  class VoiceClock {
    constructor(lines) { this.lines = lines; this.v = null; this.x = 0; this.begun = -1; }
    at(x, dt, singing) {
      if (this.v == null || Math.abs(x - this.x) > 1.5) { this.v = x; this.begun = this.lines.findIndex(l => x >= l.start && x <= l.end); }
      this.x = x; const L = this.lines; let i = -1; while (i + 1 < L.length && L[i + 1].start <= this.v + 0.001) i++;
      const cur = L[i], next = L[i + 1];
      // The song has moved a line ahead: go with it rather than leave the singer behind for good.
      if (cur && this.v <= cur.end && next && x > next.start + 1.2) { this.v = next.start; this.begun = -1; return this.v; }
      if (cur && this.v < cur.end) {
        if (singing && (this.begun === i || x > cur.start - 0.8)) this.begun = i;
        const nearly = this.begun === i && this.v > cur.end - Math.min(0.4, (cur.end - cur.start) * 0.15);
        if ((singing && this.begun === i) || nearly) this.v = Math.min(cur.end, this.v + dt * Math.max(0.6, Math.min(2, 1 + (x - this.v) * 0.5)));
        return this.v;
      }
      if (!next) return this.v = Math.max(this.v, x);
      if (singing && x > next.start - 0.7 && this.begun !== i + 1) { this.v = next.start; this.begun = i + 1; return this.v; }     // they came in: start the line now
      return this.v = Math.max(this.v, Math.min(x, next.start));
    }
  }

  // Compares when somebody sings with when the lyrics say to sing, and works out how far the lyrics are out.
  class Aligner {
    constructor(lines) { this.lines = lines; this.h = []; this.t = 0; this.last = null; }
    active(x) { for (const l of this.lines) { if (x < l.start) return 0; if (x <= l.end) return 1; } return 0; }
    score(d) { let a = 0, b = 0, ab = 0; const n = this.h.length; for (const [x, s] of this.h) { const v = this.active(x - d); a += v; b += s; ab += v * s; } const den = Math.sqrt(a * (n - a) * b * (n - b)); return den ? (n * ab - a * b) / den : 0; }
    /* returns seconds to move the lyrics by (positive: later), or 0 */
    hear(x, dt, singing, lag) {
      const p = this.h[this.h.length - 1]; if (p && Math.abs(x - lag - p[0]) > 1.5) { this.h = []; this.last = null; }
      this.h.push([x - lag, singing ? 1 : 0]); if (this.h.length > 900) this.h.shift(); this.t += dt; if (this.t < 5 || this.h.length < 360) return 0; this.t = 0;
      const sung = this.h.reduce((a, q) => a + q[1], 0) / this.h.length; if (sung < 0.2 || sung > 0.92) return 0;
      const now = this.score(0); let best = 0, top = now; for (let k = -40; k <= 40; k++) { const s = this.score(k / 10); if (s > top) { top = s; best = k / 10; } }
      const sure = Math.abs(best) >= 0.3 && top > 0.5 && top - now > 0.1, twice = sure && this.last != null && Math.abs(this.last - best) < 0.25; this.last = sure ? best : null;
      if (!twice) return 0; this.h = []; this.last = null; return best;
    }
  }
  const api = { pitch, melody, Score, Ear, VoiceClock, Aligner };
  if (typeof module !== 'undefined') module.exports = api; else root.Singing = api;
})(typeof self !== 'undefined' ? self : this);
