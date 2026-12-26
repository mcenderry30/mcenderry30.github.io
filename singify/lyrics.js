/* Lyrics engine: reads LRC, word-timed LRC and Lyricsfile, and works out word timing. No page access here. */
(function (root) {
  const TIME = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
  const secs = (m, s) => +m * 60 + parseFloat(s.replace(':', '.'));
  const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;

  function tokens(text) {
    if (CJK.test(text) && !/\s/.test(text.trim())) return [...text];
    return text.trim().split(/\s+/).filter(Boolean).map((w, i, a) => (i < a.length - 1 ? w + ' ' : w));
  }
  // Longer words take longer to sing: count vowel groups as a stand-in for syllables.
  function weight(w) {
    const bare = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!bare) return 0.2;
    const v = bare.replace(/e$/, '').match(/[aeiouyáéíóúàèìòùâêîôûäëïöü]+/g);
    return Math.max(1, v ? v.length : 1) + bare.length * 0.04;
  }

  function parseLRC(src) {
    let shift = 0;
    const rows = [];
    for (const raw of src.replace(/\r/g, '').split('\n')) {
      const off = raw.match(/^\[offset:\s*([+-]?\d+)\s*\]/i);
      if (off) { shift = -off[1] / 1000; continue; }
      const stamps = [...raw.matchAll(TIME)].map(m => secs(m[1], m[2]));
      if (!stamps.length) continue;
      const body = raw.replace(TIME, '').trim();
      const marks = [...body.matchAll(/<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>([^<]*)/g)];
      let words = null, end = null;
      if (marks.length) {
        words = [];
        for (const m of marks) {
          const s = secs(m[1], m[2]);
          if (words.length) { const p = words[words.length - 1]; if (p.e == null) p.e = s; }
          if (m[3].trim()) words.push({ t: m[3].replace(/^\s+/, ''), s, e: null });
          else end = s;
        }
        if (!words.length) words = null;
      }
      const text = words ? words.map(w => w.t).join('').trim() : body;
      for (const s of stamps) {
        const d = s - stamps[0];
        rows.push({ start: s, end: end == null ? null : end + d, text,
          words: words && words.map(w => ({ t: w.t, s: w.s + d, e: w.e == null ? null : w.e + d })) });
      }
    }
    for (const r of rows) {
      r.start += shift; if (r.end != null) r.end += shift;
      if (r.words) for (const w of r.words) { w.s += shift; if (w.e != null) w.e += shift; }
    }
    return finish(rows);
  }

  function fromLyricsfile(doc) {
    const n = v => (v == null ? null : v / 1000);
    const rows = ((doc && doc.lines) || []).filter(l => l && l.start_ms != null).map(l => ({
      start: n(l.start_ms), end: n(l.end_ms), text: String(l.text || '').trim(),
      words: l.words && l.words.length && l.words.every(w => w.start_ms != null)
        ? l.words.map(w => ({ t: String(w.text), s: n(w.start_ms), e: n(w.end_ms) })) : null,
    }));
    return finish(rows);
  }

  function finish(rows) {
    rows.sort((a, b) => a.start - b.start);
    const out = [];
    rows.forEach((r, i) => {
      const text = r.text.replace(/^[♪♫\s]+$/, '');
      if (!text) return;                       // an empty stamped line only marks where the last one ends
      const next = rows.slice(i + 1).find(x => x.start > r.start + 0.01);
      out.push({ start: r.start, end: r.end, next: next ? next.start : null, text, words: r.words });
    });
    // Typical pace of this song, so words do not smear across long instrumental gaps.
    const paces = out.filter(l => l.next).map(l => (l.next - l.start) / tokens(l.text).reduce((a, w) => a + weight(w), 0)).sort((a, b) => a - b);
    const pace = Math.min(0.9, Math.max(0.12, paces.length ? paces[Math.floor(paces.length / 2)] : 0.35));
    for (const l of out) {
      const gap = l.next == null ? 8 : l.next - l.start;
      if (l.words) {
        l.words.forEach((w, k) => {
          const nx = l.words[k + 1];
          if (w.e == null || w.e < w.s) w.e = nx ? nx.s : (l.end || w.s + Math.min(1, Math.max(0.2, l.start + gap - w.s)));
          if (nx && !/\s$/.test(w.t) && !CJK.test(w.t) && /\s/.test(l.text) && l.text.replace(/\s/g, '').length === l.words.map(x => x.t.trim()).join('').length) {
            const upto = l.words.slice(0, k + 1).map(x => x.t.replace(/\s/g, '')).join('').length;
            let c = 0, j = 0; while (j < l.text.length && c < upto) { if (!/\s/.test(l.text[j])) c++; j++; }
            if (/\s/.test(l.text[j] || '')) w.t += ' ';
          }
        });
        l.end = l.end || l.words[l.words.length - 1].e;
        l.est = false;
      } else {
        const toks = tokens(l.text), ws = toks.map(weight), sum = ws.reduce((a, b) => a + b, 0);
        const span = l.end ? Math.max(0.3, l.end - l.start) : Math.max(0.3, Math.min(gap * 0.94, Math.max(0.9, sum * pace * 1.2)));
        let t = l.start;
        l.words = toks.map((w, k) => { const s = t; t += span * ws[k] / sum; return { t: w, s, e: t }; });
        l.end = l.end || l.start + span;
        l.est = true;
      }
    }
    return out;
  }

  // Group lines into screens, breaking at long gaps so a new verse starts on a fresh screen.
  function pages(lines, size) {
    const out = [];
    lines.forEach((l, i) => {
      const p = out[out.length - 1], prev = lines[i - 1];
      if (!p || p.idx.length >= size || l.start - prev.end > 6) out.push({ idx: [i], start: l.start, end: l.end });
      else { p.idx.push(i); p.end = Math.max(p.end, l.end); }
    });
    out.forEach((p, i) => {
      const q = out[i - 1];
      p.show = q ? Math.max(q.end + 0.1, Math.min(p.start - 0.35, Math.max(q.end + 0.25, p.start - 6))) : p.start - 8;
      if (p.show > p.start) p.show = p.start - 0.05;
    });
    return out;
  }

  // Words without any times: share them out over the parts of the song where somebody sings. A starting point, not exact.
  function spread(plain, dur, act) {
    const rows = plain.replace(/\[[^\]]*\]/g, '').split('\n').map(x => x.trim()).filter(Boolean); if (!rows.length || !dur) return [];
    const N = 400, w = Array.from({ length: N }, (_, i) => { const x = (i + 0.5) / N; return act ? Math.max(0, act(x * dur) - 0.35) : x > 0.07 && x < 0.95 ? 1 : 0; }), sum = w.reduce((a, b) => a + b, 0) || 1, size = rows.map(t => tokens(t).reduce((a, k) => a + weight(k), 0) + 1.2), all = size.reduce((a, b) => a + b, 0);
    const at = f => { let c = 0; for (let i = 0; i < N; i++) { c += w[i]; if (c >= f * sum) return i / N * dur; } return dur; }; let c = 0; return finish(rows.map((text, i) => { const start = at(c / all + 1e-6); c += size[i]; return { start: start + i * 0.001, end: null, text, words: null }; }));
  }

  const stamp = t => { t = Math.max(0, t); const m = Math.floor(t / 60); return String(m).padStart(2, '0') + ':' + (t - m * 60).toFixed(2).padStart(5, '0'); };
  function toLRC(lines, offset = 0) {
    return lines.map(l => `[${stamp(l.start + offset)}]` + (l.est ? l.text
      : l.words.map(w => `<${stamp(w.s + offset)}>${w.t}`).join('') + `<${stamp(l.end + offset)}>`)).join('\n') + '\n';
  }

  function cleanTitle(title, channel) {
    let t = title.replace(/\s+/g, ' ').trim(), artist = '';
    const style = t.match(/(?:in the style of|made famous by|originally (?:performed|by))\s+["“]?([^"”()\[\]|]+)/i);
    if (style) { artist = style[1].trim(); t = t.replace(style[0], ''); }
    t = t.replace(/[\(\[【][^\)\]】]*(official|video|lyric|audio|\bhd\b|\b4k\b|karaoke|remaster|visuali[sz]er|\bmv\b|m\/v|instrumental|backing|with vocals|no vocals|live|key|version|explicit|clean)[^\)\]】]*[\)\]】]/gi, ' ')
      .replace(/[\(\[]\s*[\)\]]/g, ' ').replace(/\|.*$/, ' ')
      .replace(/\b(official (music )?(lyric )?video|official audio|lyrics? video|with lyrics|karaoke( version)?|instrumental( version)?)\b/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    const parts = t.split(/\s+[-–—:]\s+|\s*[–—]\s*/).map(s => s.trim()).filter(Boolean);
    let name = t.replace(/^[-–—\s]+|[-–—\s]+$/g, '');
    if (parts.length >= 2) { if (!artist) { artist = parts[0]; name = parts.slice(1).join(' '); } else name = parts.find(p => p.toLowerCase() !== artist.toLowerCase()) || parts[0]; }
    else if (!artist && channel) artist = channel.replace(/\s*-\s*Topic$|VEVO$|\s*Official$/gi, '').trim();
    name = name.replace(/["“”]/g, '').replace(/\s*\b(ft|feat)\b\.?.*$/i, '').trim();
    artist = artist.replace(/\s*\b(ft|feat)\b\.?.*$/i, '').trim();
    return { artist, title: name || title };
  }

  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const overlap = (a, b) => { const A = new Set(norm(a).split(' ')), B = new Set(norm(b).split(' ')); let n = 0; A.forEach(x => B.has(x) && n++); return n / Math.max(1, Math.min(A.size, B.size)); };
  const bag = r => { const m = new Map(); for (const w of norm((r.syncedLyrics || r.plainLyrics || '').replace(/\[[^\]]*\]/g, ' ')).split(' ')) if (w) m.set(w, (m.get(w) || 0) + 1); return m; };
  const alike = (a, b) => { let ab = 0, aa = 0, bb = 0; a.forEach((v, k) => { aa += v * v; ab += v * (b.get(k) || 0); }); b.forEach(v => bb += v * v); return aa && bb ? ab / Math.sqrt(aa * bb) : 0; };
  // Borrow word-by-word timing from another copy of the same lyrics.
  function borrowWords(lines, other) {
    let from = 0, got = 0; const out = lines.map(l => {
      if (!l.est) return l; const k = norm(l.text); let j = -1; for (let i = from; i < Math.min(other.length, from + 12); i++) if (!other[i].est && norm(other[i].text) === k) { j = i; break; } if (j < 0) return l; from = j + 1;
      const o = other[j], room = l.next == null ? 99 : l.next - l.start, len = o.words[o.words.length - 1].e - o.start, f = len > room ? room / len : 1; got++;
      return { ...l, est: false, end: l.start + len * f, words: o.words.map(w => ({ t: w.t, s: l.start + (w.s - o.start) * f, e: l.start + (w.e - o.start) * f })) };
    }); return got ? out : lines;
  }
  function rank(records, want) {
    const same = records.filter(r => overlap(r.trackName, want.title) >= 0.6), bags = new Map(records.map(r => [r, bag(r)]));
    const agree = r => { const o = same.filter(x => x !== r); return o.length < 2 ? 0 : o.reduce((a, x) => a + alike(bags.get(r), bags.get(x)), 0) / o.length; };   // copies that most others agree with are more likely right
    return records.map(r => {
      const d = want.duration ? Math.abs((r.duration || 0) - want.duration) : 0;
      let s = overlap(r.trackName, want.title) * 6 + (want.artist ? overlap(r.artistName, want.artist) * 4 : 0) - Math.min(4, d / 8);
      if (r.syncedLyrics || r.hasWordSync) s += 4;
      if (r.hasWordSync) s += 2; if (want.duration && d <= 2) s += 3; s += 3 * agree(r);
      return { r, s, good: overlap(r.trackName, want.title) >= 0.6 && (!want.artist || overlap(r.artistName, want.artist) >= 0.5) };
    }).sort((a, b) => b.s - a.s);
  }

  // File names are messy: track numbers, bitrates, download sites, video ids. Work out what the song could be.
  function tidyName(n) {
    return n.replace(/_/g, ' ').replace(/%20/g, ' ').replace(/^\s*[\[(]?\d{1,3}[\])]?\s*[.)\-–]+\s*|^\s*\d{1,2}\s+(?=\D)/, '')
      .replace(/[\[(][\w-]{11}[\])]\s*$/, m => (/\d/.test(m) && /[a-z]/.test(m) && /[A-Z]/.test(m) ? '' : m)).replace(/-[\w-]{11}(?=-\d{2,3}k\b)/i, '')
      .replace(/[\[(][^\])]*(kbps|\b\d{2,3}\s?k\b|\b\d{3,4}p\b|\bkb\b|mp3|\bhq\b|\.(com|net|org|is|pm|co|me|info|cc|to|io|ru)\b)[^\])]*[\])]/gi, ' ')
      .replace(/\b(www\.)?[\w-]+\.(com|net|org|is|pm|cc|info|biz|me|co\.za|to|io|ru)\b/gi, ' ').replace(/\b(32|48|64|70|96|128|160|192|256|320)\s?k(bps)?\b|\b\d{3,4}p\b/gi, ' ').replace(/[-\s]+(128|192|256|320)\s*$/, ' ')
      .replace(/\b(y2mate|ytmp3|mp3juices?|tubidy|savefrom|snaptube|fakaza|zamusic|free download|mp3 download|download)\b/gi, ' ').replace(/[-\s]+\d{4,}\s*$/, ' ').replace(/\(\d\)\s*$/, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–.]+|[\s\-–.]+$/g, '').trim();
  }
  // The plain name of a song, without words that only describe the upload or the version
  const bare = t => t.replace(/[\[(][^\])]*[\])]/g, ' ').replace(/\bofficial\b.*$/i, ' ').replace(/\b(music video|lyrics? video|video clip|video|audio|lyrics?|visuali[sz]er|acoustic|live|remix|cover|version|edit|extended|sped up|slowed|reverb|remaster(ed)?|\d{4} remaster(ed)?|hd|hq|4k|karaoke|instrumental|performance|session|prod\.? .*)\b/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—|,.]+|[\s\-–—|,.]+$/g, '').trim();
  const junkTag = s => !s || /^(unknown|track|audio|untitled|various)\b|\.(com|net|org|is|pm|cc)\b|^\d+$/i.test(s.trim());
  function guesses(base, tags = {}) {
    const out = [], put = (artist, title) => { artist = (artist || '').trim(); title = (title || '').trim(); if (title && !out.some(g => norm(g.artist) === norm(artist) && norm(g.title) === norm(title))) out.push({ artist, title }); };
    if (tags.title && !junkTag(tidyName(tags.title))) { const c = cleanTitle(tidyName(tags.title), ''); if (!junkTag(tags.artist)) put(cleanTitle(tidyName(tags.artist), '').title, /\s[-–—]\s/.test(tags.title) ? c.title : c.title); put(c.artist, c.title); }
    const t = tidyName(base || ''), c = cleanTitle(t, ''); let parts = c.artist ? [c.artist, c.title] : c.title.split(/\s*[-–—]\s*/).filter(Boolean); if (parts.length > 2) parts = [parts[0], parts.slice(1).join(' ')];
    if (parts.length === 2) { put(parts[0], cleanTitle(parts[1], '').title); put(parts[1], parts[0]); } put('', c.artist ? c.artist + ' ' + c.title : c.title.replace(/[-–—]/g, ' '));
    for (const g of [...out]) { const t2 = bare(g.title); if (t2.length > 1 && t2 !== g.title) { const a2 = bare(g.artist) || g.artist, i = out.indexOf(g); if (!out.some(x => norm(x.artist) === norm(a2) && norm(x.title) === norm(t2))) out.splice(/official|video|audio|lyric/i.test(g.title) ? i : i + 1, 0, { artist: a2, title: t2 }); } }
    return out;
  }
  // Which of these records is the song? Sure only when names agree, and the length too if the artist is not known.
  function pick(records, list, duration, loose = 20) {
    const seen = new Map(), whole = new Set(norm(list.map(g => g.artist + ' ' + g.title).sort((a, b) => b.length - a.length)[0] || '').split(' '));
    for (const g of list) for (const x of rank(records, { ...g, duration })) {
      const d = duration ? Math.abs((x.r.duration || 0) - duration) : 0, toks = [...new Set(norm(x.r.artistName + ' ' + x.r.trackName).split(' '))], cover = toks.filter(t => whole.has(t)).length / toks.length, back = [...whole].filter(t => toks.includes(t)).length / whole.size;
      const named = g.artist && x.good, all = cover >= 0.8 && back >= 0.7 && norm(x.r.artistName) !== norm(x.r.trackName); const good = (named || all) ? d <= loose : x.good && !g.artist && !!duration && d <= 3;
      const s = x.s + (named || all ? 5 : 0), o = seen.get(x.r.id); if (!o || (good && !o.good) || (good === o.good && s > o.s)) seen.set(x.r.id, { r: x.r, s, good, named: !!(named || all), off: d });
    }
    return [...seen.values()].sort((a, b) => b.good - a.good || b.s - a.s);
  }

  const api = { bare, spread, guesses, pick, tidyName, parseLRC, fromLyricsfile, finish, pages, toLRC, cleanTitle, rank, tokens, borrowWords };
  if (typeof module !== 'undefined') module.exports = api; else root.Lyrics = api;
})(typeof self !== 'undefined' ? self : this);
