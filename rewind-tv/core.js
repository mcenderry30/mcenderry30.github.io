/* Dialback core: catalogue rules and parsing. No page access here, so it can be tested on its own. */
(function (root) {
  'use strict';
  var ARCHIVE = 'https://archive.org';
  var CHANNEL_LIST = 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8';
  var DECADES = [1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000];

  // Shows with many episodes whose US copyright lapsed. The archive's whole classic TV section also
  // holds complete commercial series, so it is not used unfiltered.
  var TV_WORDS = 'dragnet OR decoy OR cavalcade OR sherlock OR hillbillies OR groucho OR benny OR gildersleeve OR ozzie OR racket OR gordon OR tomorrow OR beyond OR bonanza OR dupont';
  var FREE_LICENCE = ' AND licenseurl:*creativecommons*';
  var SHELVES = [
    { title: 'TV shows', q: 'collection:classic_tv AND title:(' + TV_WORDS + ')', from: 1940, to: 1960 },
    { title: 'Feature films', q: 'collection:feature_films', from: 1910, to: 1960 },
    { title: 'Feature films', q: 'collection:feature_films' + FREE_LICENCE, from: 1970, to: 2000 },
    { title: 'Sci-fi and horror', q: 'collection:SciFi_Horror', from: 1920, to: 1960 },
    { title: 'Cartoons', q: 'collection:classic_cartoons', from: 1920, to: 1960 },
    { title: 'Comedies', q: 'collection:Comedy_Films', from: 1920, to: 1960 },
    { title: 'Film noir', q: 'collection:Film_Noir', from: 1940, to: 1950 },
    { title: 'Silent films', q: 'collection:silent_films', from: 1910, to: 1920 },
    { title: 'Computer Chronicles', q: 'collection:computerchronicles', from: 1980, to: 2000 },
    { title: 'Newsreels', q: 'collection:universal_newsreels', from: 1920, to: 1960 },
    { title: 'Adverts and everyday life', q: 'collection:prelinger', from: 1910, to: 1990 },
    { title: 'Space', q: 'collection:nasa', from: 1960, to: 2000 },
    { title: 'Short films', q: 'collection:short_films' + FREE_LICENCE, from: 1970, to: 2000 }
  ];

  function shelvesFor(decade) {
    return SHELVES.filter(function (s) { return decade >= s.from && decade <= s.to; });
  }
  function searchUrl(query, page, rows) {
    var fields = ['identifier', 'title', 'year'].map(function (f) { return '&fl%5B%5D=' + f; }).join('');
    return ARCHIVE + '/advancedsearch.php?q=' + encodeURIComponent(query) + fields +
      '&sort%5B%5D=' + encodeURIComponent('downloads desc') + '&rows=' + rows + '&page=' + page + '&output=json';
  }
  function shelfQuery(shelf, decade) {
    return shelf.q + ' AND mediatype:movies AND year:[' + decade + ' TO ' + (decade + 9) + ']';
  }
  function userQuery(text) {
    var clean = text.replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\b(AND|OR|NOT|TO)\b/g, ' ').replace(/(^|\s)-+/g, ' ').replace(/\s+/g, ' ').trim();
    return clean ? '(' + clean + ') AND mediatype:movies' : '';
  }
  function first(v) { return Array.isArray(v) ? v[0] : v; }
  function parseSearch(json) {
    var docs = (json && json.response && json.response.docs) || [];
    return docs.filter(function (d) { return d.identifier; }).map(function (d) {
      return { id: d.identifier, title: String(first(d.title) || d.identifier), year: d.year ? String(first(d.year)).slice(0, 4) : '' };
    });
  }
  function thumb(id) { return ARCHIVE + '/services/img/' + encodeURIComponent(id); }

  /* ---------- Files inside an archive item ---------- */
  function seconds(v) {
    if (!v) return 0;
    var p = String(v).split(':').map(Number);
    if (p.some(isNaN)) return 0;
    return p.reduce(function (a, b) { return a * 60 + b; }, 0);
  }
  function encodePath(name) { return name.split('/').map(encodeURIComponent).join('/'); }
  function stem(name) { return name.replace(/\.[^.\/]+$/, ''); }
  function groupKey(name) { return stem(name).replace(/(_512kb|_256kb|_1080p|_720p|_480p|_hd|_sd|\.ia|_h264|_archive)$/i, '').toLowerCase(); }
  function rank(f) {
    var h = Number(f.height) || 0, r = 0;
    if (f.source === 'original') r += 4;                         // may use a codec the device lacks
    if (/512kb|256kb/i.test(f.format + f.name)) r += 2;          // plays anywhere, looks poor
    if (h > 1080) r += 3; else if (h && h < 400) r += 1;
    return r;
  }
  function cleanName(name) {
    return stem(name.split('/').pop()).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function naturalCompare(a, b) { return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }); }

  function parseItem(id, json) {
    var meta = json.metadata || {}, all = json.files || [];
    var open = all.filter(function (f) { return f.name && String(f.private) !== 'true'; });
    var isVideo = function (f) { return /\.(mp4|m4v|webm)$/i.test(f.name) && !/\.thumbs\/|thumbs\.mp4$/i.test(f.name); };
    var groups = {}, order = [];
    open.filter(isVideo).forEach(function (f) {
      var k = groupKey(f.name);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(f);
    });
    var hosts = [json.d1, json.d2, json.server].filter(function (h, i, a) { return h && a.indexOf(h) === i; });
    var subs = open.filter(function (f) { return /\.(srt|vtt)$/i.test(f.name); });
    var parts = order.map(function (k) {
      var versions = groups[k].sort(function (a, b) { return rank(a) - rank(b) || (Number(b.height) || 0) - (Number(a.height) || 0); });
      var copies = versions.map(function (f) {
        var urls = [ARCHIVE + '/download/' + encodeURIComponent(id) + '/' + encodePath(f.name)];
        if (json.dir) hosts.forEach(function (h) { urls.push('https://' + h + json.dir + '/' + encodePath(f.name)); });
        var long = seconds(f.length);
        return { urls: urls, kbps: long && f.size ? Number(f.size) * 8 / 1000 / long : 0 };
      });
      var urls = [].concat.apply([], copies.map(function (c) { return c.urls; }));
      var sub = subs.filter(function (s) { var n = stem(s.name).toLowerCase(); return n.indexOf(k) === 0 && !/^[a-z0-9]/.test(n.slice(k.length)); })[0];
      var main = versions[0];
      return {
        key: main.name, title: main.title ? String(first(main.title)) : cleanName(main.name), file: cleanName(main.name),
        length: seconds(main.length), urls: urls, copies: copies,
        subtitle: sub ? ARCHIVE + '/download/' + encodeURIComponent(id) + '/' + encodePath(sub.name) : ''
      };
    });
    // Disc rips carry menus and logos as separate clips a few seconds long.
    var longest = Math.max.apply(null, parts.map(function (p) { return p.length; }).concat(0));
    if (longest > 300) parts = parts.filter(function (p) { return !p.length || p.length >= 60; });
    parts.sort(function (a, b) { return naturalCompare(a.key, b.key); });
    var titles = {};
    parts.forEach(function (p) { titles[p.title] = (titles[p.title] || 0) + 1; });
    parts.forEach(function (p) { if (titles[p.title] > 1) p.title = p.file; });
    return {
      id: id, title: String(first(meta.title) || id), year: String(first(meta.year) || first(meta.date) || '').slice(0, 4),
      description: [].concat(meta.description || []).join('\n'), licence: String(first(meta.licenseurl) || ''),
      parts: parts, locked: !parts.length && all.some(function (f) { return isVideo(f) && String(f.private) === 'true'; })
    };
  }
  /* Puts the quickest server first, and a lighter copy first when the line can't carry the best one. */
  function bestOrder(part, quickest, kbps) {
    var copies = part.copies.slice();
    if (kbps) {
      var fits = copies.filter(function (c) { return !c.kbps || c.kbps * 1.3 < kbps; });
      if (fits.length) copies = fits.concat(copies.filter(function (c) { return fits.indexOf(c) < 0; }));
      else copies.sort(function (a, b) { return a.kbps - b.kbps; });
    }
    var host = quickest ? quickest.split('/')[2] : '';
    return [].concat.apply([], copies.map(function (c) {
      return c.urls.slice().sort(function (a, b) { return (b.split('/')[2] === host) - (a.split('/')[2] === host); });
    }));
  }
  function srtToVtt(text) {
    if (/^\uFEFF?WEBVTT/.test(text)) return text;
    return 'WEBVTT\n\n' + text.replace(/^\uFEFF/, '').replace(/\r/g, '').replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2');
  }

  /* ---------- Live channels ---------- */
  var RESTREAMERS = /(^|\.)(mov3\.co|antik\.sk|televizor-24-tochka\.ru|interskytech\.com|skygo\.mn|premiumfree\.tv|armelin\.one|lsn\.lv|jmp2\.uk|mjh\.nz|antenna-tv\.com)$/i;
  function playableChannel(url) {
    if (!/^https?:\/\//i.test(url) || !/\.m3u8/i.test(url)) return false;
    var host = url.replace(/^https?:\/\//i, '').split(/[\/?#]/)[0].split('@').pop().replace(/:\d+$/, '');
    // In this list, streams on a bare number address are usually unofficial copies.
    return !!host && !RESTREAMERS.test(host) && host[0] !== '[' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  }
  /* The bundled guide (channels.js, made by tools/make_guide.py) is the base. The live Free-TV list then adds
     newer addresses for channels already in it, so a channel that moves keeps working. */
  var TOPICS = ['Retro', 'Anime', 'Cartoons and kids', 'Films', 'Series', 'Music', 'Documentaries', 'Sport', 'News', 'Comedy', 'Food', 'Travel and outdoors', 'Weather', 'Business', 'Cars'];
  var LANDS_FIRST = ['South Africa', 'Japan', 'United Arab Emirates', 'China', 'Russia', 'South Korea', 'United Kingdom', 'United States'];
  var ALSO = { 'United States': 'usa america', 'United Kingdom': 'uk britain england scotland wales', 'United Arab Emirates': 'uae dubai abu dhabi emirates', 'T\u00fcrkiye': 'turkey',
    'Czechia': 'czech republic', 'Eswatini': 'swaziland', 'Cabo Verde': 'cape verde', 'Timor-Leste': 'east timor', 'DR Congo': 'democratic republic of the congo drc kinshasa zaire',
    'Congo (Republic)': 'republic of the congo brazzaville', 'Myanmar': 'burma', 'Vatican City': 'holy see', 'North Macedonia': 'macedonia', 'Ivory Coast': "cote d'ivoire", 'Netherlands': 'holland' };
  var RENAMED = { 'Dubai and UAE': 'United Arab Emirates', 'UK': 'United Kingdom', 'USA': 'United States', 'Turkey': 'T\u00fcrkiye', 'Czech Republic': 'Czechia' };
  var SPORT_WORDS = { Football: 'soccer futbol', Fighting: 'boxing mma ufc wrestling kickboxing martial', Motorsport: 'f1 formula racing cars motor', 'Horse racing': 'horses turf',
    'American sports': 'nfl mlb baseball college lacrosse', 'Ice hockey': 'nhl khl', Basketball: 'nba', 'Winter and extreme': 'skiing snowboard surfing extreme',
    'Cue sports, darts and poker': 'snooker pool billiards darts poker bowling', Esports: 'gaming games', 'All sports': '' };
  function plainText(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  /* Every word typed must appear somewhere in the channel's name, country, topic or the country's other names. */
  function finds(c, words) {
    if (!c.hay) c.hay = plainText(c.name + ' ' + c.group + ' ' + (ALSO[c.group] || '') + ' ' + (c.topic || '') + ' ' + (c.sport ? c.sport + ' ' + (SPORT_WORDS[c.sport] || '') : ''));
    if (c.hay.indexOf('~') < 0) c.hay += ' ~' + c.hay.replace(/[^a-z0-9\s]/g, '');   // so 'etv' finds e.tv
    return plainText(words).split(/\s+/).every(function (w) { return c.hay.indexOf(w) >= 0; });
  }
  function flag(code) { return code ? String.fromCodePoint.apply(null, code.split('').map(function (l) { return 127397 + l.charCodeAt(0); })) : '\ud83c\udf10'; }
  function buildGuide(base, freshText, codes) {
    var byId = {}, channels = base.map(function (e) {
      var c = { name: e.n, group: e.g, topic: e.c || '', sport: e.k || '', urls: e.u || [], web: e.y || e.s || '', site: !!e.s };
      c.url = c.web || c.urls[0];
      if (e.i) byId[e.i] = c;
      return c;
    });
    (freshText || '').split('#EXTINF').slice(1).forEach(function (block) {
      var id = (block.match(/tvg-id="([^"@]*)/) || [])[1], url = (block.split(/\r?\n/)[1] || '').trim(), c = byId[id];
      if (c && !/Ⓖ/.test(block) && c.urls.length && c.urls.indexOf(url) < 0 && playableChannel(url)) c.urls.push(url);
    });
    var lands = {}, topics = {};
    channels.forEach(function (c) { lands[c.group] = 1; if (c.topic) topics[c.topic] = 1; });
    var rest = Object.keys(lands).filter(function (g) { return LANDS_FIRST.indexOf(g) < 0; }).sort(naturalCompare);
    codes = codes || {};
    var count = {}; channels.forEach(function (c) { if (!c.site) count[c.group] = (count[c.group] || 0) + 1; });
    var all = Object.keys(lands).sort(function (a, b) { return a.localeCompare(b); }).map(function (n) { return { name: n, flag: flag(codes[n]), count: count[n] || 0 }; });
    return { channels: channels, lands: all, topics: TOPICS.filter(function (g) { return topics[g]; }), groups: LANDS_FIRST.filter(function (g) { return lands[g]; }).concat(TOPICS.filter(function (g) { return topics[g]; }), rest) };
  }
  function clock(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, two = function (n) { return (n < 10 ? '0' : '') + n; };
    return h ? h + ':' + two(m) + ':' + two(x) : m + ':' + two(x);
  }
  /* Signal strength for internet TV, 0 to 100: how much faster the stream arrives than it plays, how much is stored up,
     and how often it ran dry in the last minute. o: { shown, waiting, need, speed (bits a second), ahead, enough (seconds), stalls } */
  var SIGNAL = [[80, 'Excellent', 5], [60, 'Good', 4], [40, 'Fair', 3], [20, 'Weak', 2], [1, 'Very weak', 1], [0, 'No signal', 0]];
  function signal(o) {
    if (!o.shown) return 0;
    var store = Math.max(0, Math.min(1, o.ahead / (o.enough || 12))), pace = o.need && o.speed ? Math.max(0, Math.min(1, (o.speed / o.need - 0.7) / 1.8)) : store;
    var s = 100 * (0.5 * pace + 0.5 * store) - 18 * (o.stalls || 0);
    if (o.idle > 10) s = Math.min(s, 55 - 3 * (o.idle - 10));       // live, yet nothing has arrived for a while: it is only playing what was stored
    if (o.waiting) s = Math.min(s, 15);
    return Math.round(Math.max(1, Math.min(100, s)));
  }
  function signalWords(n) { var r = SIGNAL.filter(function (x) { return n >= x[0]; })[0]; return { name: r[1], bars: r[2] }; }
  /* Refresh rates offered, matched to what the screen really has: 59.94 counts as 60, 240 as 244. */
  var RATES = [50, 60, 70, 120, 244];
  function rates(has) {
    var left = has.slice(), list = RATES.map(function (r) {
      var i = -1, room = r === 244 ? 5 : 1;
      left.forEach(function (h, k) { if (Math.abs(h - r) <= room && (i < 0 || Math.abs(h - r) < Math.abs(left[i] - r))) i = k; });
      var real = i < 0 ? 0 : left[i]; if (real) left = left.filter(function (h) { return Math.abs(h - r) > room; });
      return { hz: r, real: real };
    });
    left.forEach(function (h) { var n = Math.round(h); if (h >= 48 && !list.some(function (x) { return x.hz === n; })) list.push({ hz: n, real: h }); });
    return list.sort(function (a, b) { return a.hz - b.hz; });
  }
  var TUBE_PAGE = 'https://mcenderry30.github.io/rewind-tv/player.html';
  function tubeId(url) { var m = /youtube\.com\/channel\/(UC[\w-]{22})/.exec(url || ''); return m ? m[1] : ''; }
  var api = { TUBE_PAGE: TUBE_PAGE, tubeId: tubeId, rates: rates, signal: signal, signalWords: signalWords, ARCHIVE: ARCHIVE, CHANNEL_LIST: CHANNEL_LIST, buildGuide: buildGuide, DECADES: DECADES, shelvesFor: shelvesFor, shelfQuery: shelfQuery, searchUrl: searchUrl,
    userQuery: userQuery, parseSearch: parseSearch, thumb: thumb, parseItem: parseItem, bestOrder: bestOrder, srtToVtt: srtToVtt, playableChannel: playableChannel, finds: finds, flag: flag, LANDS_FIRST: LANDS_FIRST, RENAMED: RENAMED, plainText: plainText, clock: clock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(this);
