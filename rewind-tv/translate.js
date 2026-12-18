/* Takes the sound out of a live stream as it downloads, some seconds before it is seen, and hands it to the translator.
   Also keeps the translated lines and knows which one belongs on screen now. */
(function (root) {
  'use strict';
  var RATE = 16000, KEEP = 45;
  var SPOKEN = {};
  [['ja', 'Japan'], ['zh', 'China|Taiwan|Hong Kong|Macau'], ['ru', 'Russia|Belarus'], ['ko', 'South Korea|North Korea'],
    ['ar', 'United Arab Emirates|Saudi Arabia|Egypt|Iraq|Jordan|Kuwait|Lebanon|Libya|Morocco|Oman|Palestine|Qatar|Sudan|Syria|Tunisia|Yemen|Bahrain|Algeria|Mauritania'],
    ['es', 'Spain|Mexico|Argentina|Colombia|Chile|Peru|Venezuela|Ecuador|Guatemala|Cuba|Bolivia|Dominican Republic|Honduras|Paraguay|El Salvador|Nicaragua|Costa Rica|Panama|Uruguay'],
    ['pt', 'Brazil|Portugal|Angola|Mozambique'], ['fr', 'France|Monaco|Haiti'], ['de', 'Germany|Austria|Liechtenstein'], ['it', 'Italy|San Marino|Vatican City'], ['tr', 'T\u00fcrkiye'],
    ['el', 'Greece|Cyprus'], ['pl', 'Poland'], ['uk', 'Ukraine'], ['ro', 'Romania|Moldova'], ['hu', 'Hungary'], ['cs', 'Czechia'], ['nl', 'Netherlands|Suriname'], ['sv', 'Sweden'], ['fi', 'Finland'],
    ['fa', 'Iran'], ['vi', 'Vietnam'], ['th', 'Thailand'], ['id', 'Indonesia'], ['he', 'Israel']
  ].forEach(function (p) { p[1].split('|').forEach(function (c) { SPOKEN[c] = p[0]; }); });
  var NAMES = { '': 'Automatic', ja: 'Japanese', zh: 'Chinese', ru: 'Russian', ar: 'Arabic', ko: 'Korean', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian', tr: 'Turkish',
    hi: 'Hindi', el: 'Greek', pl: 'Polish', uk: 'Ukrainian', ro: 'Romanian', hu: 'Hungarian', cs: 'Czech', nl: 'Dutch', sv: 'Swedish', fi: 'Finnish', fa: 'Persian', vi: 'Vietnamese', th: 'Thai', id: 'Indonesian', he: 'Hebrew' };
  /* The choices for a channel, its country's language first, then anything else by name. */
  function choices(land) {
    var own = SPOKEN[land] || '', all = ['', 'ja', 'zh', 'ru', 'ar', 'ko', 'es', 'pt', 'fr', 'de', 'it', 'tr', 'hi'];
    return [own].concat(all.filter(function (c) { return c !== own; }));
  }

  /* ---------- Lines ---------- */
  function Lines() { this.list = []; }
  Lines.prototype.add = function (from, to, text, now) {
    var pieces = split(text), letters = text.length, t = from, late = Math.max(0, now - from), self = this;
    pieces.forEach(function (p) {
      var share = Math.max((to - from) * p.length / letters, Math.min(5, 0.9 + p.length * 0.05));   // long enough to read
      var last = self.list[self.list.length - 1], start = Math.max(t + late, last ? last.to : 0);
      self.list.push({ from: start, to: start + share, text: p });
      t += (to - from) * p.length / letters;
    });
    // Reading time may push lines back a little; never let them trail far behind the speech.
    var end = this.list[this.list.length - 1], over = end.to - (to + late + 2.5);
    if (over > 0) pieces.forEach(function (p, i) { var l = self.list[self.list.length - pieces.length + i]; l.from -= over * (i / pieces.length); l.to -= over * ((i + 1) / pieces.length); });
    this.list = this.list.slice(-40);
  };
  Lines.prototype.at = function (t) {
    for (var i = this.list.length - 1; i >= 0; i--) if (this.list[i].from - 0.15 <= t && t < this.list[i].to + 0.15) return this.list[i].text;
    return '';
  };
  /* At most two lines of about 42 letters on screen at once. */
  function split(text) {
    var out = [], rest = text;
    while (rest.length > 84) {
      var cut = -1, m, ends = /[.!?]\s/g, pauses = /[,;:]\s/g;
      while ((m = ends.exec(rest)) && m.index < 84) if (m.index > 16) cut = m.index + 1;                     // a full sentence if there is one
      if (cut < 0) while ((m = pauses.exec(rest)) && m.index < 84) if (m.index > 34) cut = m.index + 1;
      if (cut < 0) cut = rest.lastIndexOf(' ', 84);
      if (cut < 20) cut = 84;
      out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out;
  }

  /* ---------- Sound ---------- */
  function Ears(send) { this.send = send; this.on = false; this.reset(); }
  Ears.prototype.reset = function () { this.session = (this.session || 0) + 1; this.start = null; this.parts = {}; this.ready = []; this.heard = {}; this.busy = false; this.failed = 0; this.got = 0; };
  Ears.prototype.attach = function (hls, Hls) {
    var self = this, mine = this.session, E = Hls.Events;
    function live() { return mine === self.session; }
    function key(f) { return f.type + '/' + f.level + '/' + f.cc + '/' + f.sn; }
    hls.on(E.BUFFER_CODECS, function (e, d) {
      if (!live()) return;
      var t = d.audio || d.audiovideo;
      if (t) self.start = t.initSegment || null;
    });
    hls.on(E.BUFFER_APPENDING, function (e, d) {
      if (!live() || (d.type !== 'audio' && d.type !== 'audiovideo') || !d.frag || d.frag.sn === 'initSegment' || d.data === self.start) return;
      var k = key(d.frag), p = self.parts[k] || (self.parts[k] = { start: self.start, data: [] });
      p.start = p.start || self.start; p.data.push(new Uint8Array(d.data));
    });
    hls.on(E.FRAG_BUFFERED, function (e, d) {
      if (!live()) return;
      var k = key(d.frag), p = self.parts[k]; if (!p) return;
      delete self.parts[k];
      var s = d.frag.elementaryStreams || {}, a = s.audio || s.audiovideo, at = a && isFinite(a.startPTS) ? a.startPTS : d.frag.start;
      self.ready.push({ id: d.frag.cc + '/' + d.frag.sn, from: at, to: at + d.frag.duration, start: p.start, data: p.data });
      self.ready.sort(function (x, y) { return x.from - y.from; });
      var newest = self.ready[self.ready.length - 1].to;
      if (!self.on) self.ready = self.ready.filter(function (r) { return r.to > newest - KEEP; });
      self.next();
    });
  };
  Ears.prototype.listen = function (on, now) {
    this.on = on;
    if (on) { this.ready = this.ready.filter(function (r) { return r.to > now; }); this.next(); }
  };
  Ears.prototype.next = function () {
    var self = this, mine = this.session;
    if (!this.on || this.busy || !this.ready.length) return;
    var r = this.ready.shift();
    if (this.heard[r.id]) return this.next();
    this.heard[r.id] = 1; this.busy = true;
    var size = 0, all = (r.start ? [new Uint8Array(r.start)] : []).concat(r.data);
    all.forEach(function (b) { size += b.length; });
    var file = new Uint8Array(size), at = 0;
    all.forEach(function (b) { file.set(b, at); at += b.length; });
    decode(file.buffer).then(function (sound) {
      if (mine !== self.session) return;
      self.got++; self.failed = 0; self.send(self.session, r.from, sound);
    }, function () { if (mine === self.session && ++self.failed === 3 && !self.got) self.send(self.session, r.from, null); }).then(function () { if (mine === self.session) { self.busy = false; self.next(); } });
  };
  var desk = null;
  function decode(buffer) {
    var O = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    desk = desk || new O(1, 1, RATE);                             // decoding also brings the sound to this rate
    return desk.decodeAudioData(buffer).then(function (a) {
      var n = a.length, out = new Int16Array(n), many = Math.min(2, a.numberOfChannels), l = a.getChannelData(0), r = many > 1 ? a.getChannelData(1) : l;
      for (var i = 0; i < n; i++) { var v = (l[i] + r[i]) / 2; out[i] = Math.max(-1, Math.min(1, v)) * 32767; }
      return pack(new Uint8Array(out.buffer));
    });
  }
  function pack(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(s);
  }
  var api = { Ears: Ears, Lines: Lines, split: split, choices: choices, NAMES: NAMES, SPOKEN: SPOKEN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Translate = api;
})(this);
