/* Listens to a recording and lines the lyrics up with the voice. No page access here. */
(function (root) {
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), HOP = 0.02;
  function fft(re, im) {
    const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= n; len <<= 1) { const h = len >> 1; for (let k = 0; k < h; k++) { const a = -2 * Math.PI * k / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = k; i < n; i += len) { const j = i + h, x = re[j] * wr - im[j] * wi, y = re[j] * wi + im[j] * wr; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } }
  }
  const smooth = (x, r) => { const o = new Float32Array(x.length); let s = 0; for (let i = -r; i < x.length; i++) { if (i + r < x.length) s += x[i + r]; if (i - r - 1 >= 0) s -= x[i - r - 1]; if (i >= 0) o[i] = s / (Math.min(x.length - 1, i + r) - Math.max(0, i - r) + 1); } return o; };
  const quant = (x, q) => { const a = Float32Array.from(x).sort(); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; };

  // Two curves, 50 times a second: how much voice there is, and how strongly something new is being sung.
  async function hear(audio, rest = () => new Promise(r => setTimeout(r))) {
    const L = audio.getChannelData(0), R = audio.numberOfChannels > 1 ? audio.getChannelData(1) : L, sr = audio.sampleRate, N = 1024, hop = Math.round(sr * HOP), T = Math.floor((L.length - N) / hop), B = 40;
    if (T < 100) return null; const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)), lo = Math.log(220), hi = Math.log(Math.min(5200, sr / 2.1)), edge = Array.from({ length: B + 1 }, (_, i) => Math.round(Math.exp(lo + (hi - lo) * i / B) * N / sr));
    const band = new Float32Array(T * B), re = new Float32Array(N), im = new Float32Array(N);
    for (let t = 0; t < T; t++) {
      for (let i = 0, o = t * hop; i < N; i++) { re[i] = (L[o + i] + R[o + i]) / 2 * win[i]; im[i] = (L[o + i] - R[o + i]) / 2 * win[i]; } fft(re, im);   // middle and sides in one go
      for (let b = 0; b < B; b++) { let s = 0, n = 0; for (let k = edge[b]; k < Math.max(edge[b] + 1, edge[b + 1]); k++) { const c = N - k, mr = (re[k] + re[c]) / 2, mi = (im[k] - im[c]) / 2, sr2 = (im[k] + im[c]) / 2, si = (re[c] - re[k]) / 2; s += Math.max(0, Math.hypot(mr, mi) - 1.1 * Math.hypot(sr2, si)); n++; } band[t * B + b] = s / n; }
      if (t % 150 === 0) await rest();
    }
    // Drum hits are over in a moment; voices last. Keep only what is still there a moment later.
    const loud = quant(band, 0.98) || 1, act = new Float32Array(T), on = new Float32Array(T), at = (t, b) => band[clamp(t, 0, T - 1) * B + b], held = (t, b) => Math.min(at(t, b), Math.max(at(t + 3, b), at(t + 4, b)));
    for (let t = 0; t < T; t++) { let a = 0, f = 0; for (let b = 0; b < B; b++) { const v = Math.log(1 + 30 * held(t, b) / loud); a += v; f += Math.max(0, v - Math.log(1 + 30 * Math.min(at(t - 2, b), at(t - 3, b)) / loud)); } act[t] = a / B; on[t] = f / B; }
    const A = smooth(act, 5), q1 = quant(A, 0.12), q2 = quant(A, 0.88), O = smooth(on, 1), m = quant(O, 0.5), s = Math.max(1e-6, quant(O, 0.93) - m), base = smooth(O, 25);
    return { T, act: A.map(v => clamp((v - q1) / Math.max(1e-6, q2 - q1), 0, 1)), on: O.map((v, i) => clamp((v - 0.6 * base[i] - 0.4 * m) / s, 0, 2)) };
  }
  const get = (x, t) => { const p = t / HOP, i = Math.floor(p); return i < 0 || i >= x.length - 1 ? 0 : x[i] + (x[i + 1] - x[i]) * (p - i); };

  function shiftScore(H, lines, o) {
    let on = 0, step = 0, n = 0; for (const l of lines) { const t = l.start + o; if (t < 0 || t > H.T * HOP) continue; n++; on += Math.max(get(H.on, t), get(H.on, t + 0.02), get(H.on, t + 0.04)); step += get(H.act, t + 0.2) - get(H.act, t - 0.15); }
    let a = 0, b = 0, ab = 0, aa = 0, c = 0, i = 0; for (let k = 0; k < H.T; k += 5) { const x = k * HOP - o; while (i < lines.length && lines[i].end < x) i++; const v = i < lines.length && x >= lines[i].start ? 1 : 0, y = H.act[k]; a += v; b += y; ab += v * y; aa += y * y; c++; }
    const den = Math.sqrt(Math.max(1e-9, a * (c - a) * (c * aa - b * b))), cor = (c * ab - a * b) / den; return n < lines.length * 0.7 ? -9 : cor + 0.45 * on / n + 0.8 * step / n;
  }

  /* lines: from the lyrics engine. Returns { lines, moved, sure } with better times, or null if no voice could be followed. */
  async function align(H, lines, opt = {}) {
    if (!H || lines.length < 4) return null; const rest = opt.rest || (() => new Promise(r => setTimeout(r)));
    const range = opt.range ?? 12, S = []; for (let k = -Math.round(range / 0.06); k <= range / 0.06; k++) { S.push([k * 0.06, shiftScore(H, lines, k * 0.06)]); if (k % 40 === 0) await rest(); }
    const zero = shiftScore(H, lines, 0), vals = S.map(s => s[1]).filter(v => v > -9), mean = vals.reduce((a, b) => a + b, 0) / vals.length, sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) || 1; let top = S.reduce((a, b) => b[1] - 0.004 * Math.abs(b[0]) > a[1] - 0.004 * Math.abs(a[0]) ? b : a);
    for (let d = -0.05; d <= 0.05; d += 0.01) { const v = shiftScore(H, lines, top[0] + d); if (v > top[1]) top = [top[0] + d, v]; }
    const rival = Math.max(...S.filter(s => Math.abs(s[0] - top[0]) > 1).map(s => s[1])), sure = (top[1] - mean) / sd, clear = (top[1] - rival) / sd;
    if (sure < 2.6 || clear < 0.35) return null;                       // nothing stands out: leave the lyrics alone
    const off = Math.abs(top[0]) < 0.12 || top[1] - zero < 0.12 * sd ? 0 : top[0], timed = lines.every(l => !l.est);
    if (timed) return { lines: off ? lines.map(l => move(l, off)) : lines, moved: off, sure, fine: false };

    // Let each line settle on the moment the voice comes in, without neighbouring lines pulling apart.
    const D = 61, d = k => (k - 30) * 0.02, n = lines.length, back = []; let cost = new Float32Array(D);
    lines.forEach((l, i) => {
      const e = Float32Array.from({ length: D }, (_, k) => { const t = l.start + off + d(k), prev = i ? lines[i - 1] : null, quiet = !prev || l.start - prev.end > 0.25; return 1.0 * get(H.on, t + 0.02) + (quiet ? 1.6 : 0.6) * (get(H.act, t + 0.16) - get(H.act, t - 0.12)) - 1.6 * d(k) ** 2; });
      const nx = new Float32Array(D), bk = new Int16Array(D); for (let k = 0; k < D; k++) { let best = -1e9, w = 0; for (let j = 0; j < D; j++) { const v = i ? cost[j] - 5 * (d(k) - d(j)) ** 2 : 0; if (v > best) { best = v; w = j; } } nx[k] = best + e[k]; bk[k] = w; } cost = nx; back.push(bk);
    });
    let k = cost.indexOf(Math.max(...cost)); const st = Array(n); for (let i = n - 1; i >= 0; i--) { st[i] = lines[i].start + off + d(k); k = back[i][k]; }
    for (let i = 1; i < n; i++) if (st[i] <= st[i - 1] + 0.2) st[i] = lines[i].start + off;

    let ev = 0, wob = 0; st.forEach((t, i) => { ev += get(H.act, t + 0.2) - get(H.act, t - 0.12); wob += Math.abs(t - lines[i].start - off); }); const fit = [ev / n, wob / n]; if (fit[0] < 0.46) return null;   // the voice does not come in where these lyrics say it should

    const out = lines.map((l, i) => {
      if (!l.est) return move(l, st[i] - l.start); const s0 = st[i], limit = Math.min(i + 1 < n ? st[i + 1] - 0.03 : H.T * HOP, s0 + 14), len = l.end - l.start;
      // Where does the voice stop? The last moment it is clearly there before the next line.
      let last = null, gap = 0; for (let t = s0 + 0.2; t < limit; t += HOP) { if (get(H.act, t) > 0.42) { last = t; gap = 0; } else if ((gap += HOP) > 0.7 && last && last - s0 > len * 0.45) break; }
      const end = last && last - s0 > len * 0.4 && last - s0 < len * 2.2 ? Math.min(limit, last + 0.04) : Math.min(limit, s0 + len), W = l.words.length, f = (end - s0) / len, p = l.words.map(w => s0 + (w.s - l.start) * f), dur = l.words.map(w => (w.e - w.s) * f);
      // Settle each word on the nearest moment something new is sung.
      const G = 0.02, cand = p.map((t, w) => { if (!w) return [t]; const r = Math.min(0.4, 0.75 * Math.max(dur[w - 1], dur[w])), c = []; for (let x = -Math.floor(r / G); x <= r / G; x++) c.push(t + x * G); return c; });
      let sc = [0]; const bk = []; for (let w = 1; w < W; w++) { const nx = [], b = []; for (const t of cand[w]) { let best = -1e9, wi = 0; cand[w - 1].forEach((q, j) => { const g = t - q; if (g < 0.07) return; const v = sc[j] - 0.9 * Math.log(g / dur[w - 1]) ** 2; if (v > best) { best = v; wi = j; } }); const u = (t - p[w]) / 0.3; nx.push(best + 1.15 * get(H.on, t + 0.02) - 0.35 * u * u); b.push(wi); } sc = nx; bk.push(b); }
      let j = sc.indexOf(Math.max(...sc)); const t = Array(W); for (let w = W - 1; w >= 0; w--) { t[w] = cand[w][j]; if (w) j = bk[w - 1][j]; }
      // New sounds are noticed a touch late, so step back by that much.
      const s = t.map((v, q) => Math.max(0, v - (q ? 0.07 : 0.035))); return { ...l, est: false, start: s[0], end, words: l.words.map((w, q) => ({ t: w.t, s: s[q], e: q + 1 < W ? s[q + 1] : end })) };
    });
    out.forEach((l, i) => { l.next = i + 1 < n ? out[i + 1].start : null; }); return { lines: out, moved: off, sure, fine: true, fit };
  }
  const move = (l, o) => ({ ...l, start: l.start + o, end: l.end + o, next: l.next == null ? null : l.next + o, words: l.words.map(w => ({ t: w.t, s: w.s + o, e: w.e + o })) });
  const api = { hear, align, move }; if (typeof module !== 'undefined') module.exports = api; else root.Align = api;
})(typeof self !== 'undefined' ? self : this);
