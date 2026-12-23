(function () {
  'use strict';
  var C = window.Core, Box = window.Box || null;
  var $ = function (id) { return document.getElementById(id); };
  var main = $('main'), player = $('player'), video = $('video');

  /* ---------- Small helpers ---------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(cls, text, onClick) {
    var b = el('button', cls, text);
    b.onclick = onClick;
    return b;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem('dialback.' + key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem('dialback.' + key, JSON.stringify(value)); } catch (e) { /* storage full or off */ } }
  function get(url, ms, asText) {
    return new Promise(function (ok, fail) {
      var x = new XMLHttpRequest();
      x.open('GET', url); x.timeout = ms || 30000;
      x.onload = function () {
        if (x.status !== 200) return fail(new Error('HTTP ' + x.status));
        if (asText) return ok(x.responseText);
        try { ok(JSON.parse(x.responseText)); } catch (e) { fail(e); }
      };
      x.onerror = function () { fail(new Error('network')); };
      x.ontimeout = function () { fail(new Error('timeout')); };
      x.send();
    });
  }
  var searches = {}, shelfCache = load('shelves', {});         // a day's worth of shelves, so decades open at once
  function search(query, page, rows) {
    var url = C.searchUrl(query, page || 1, rows || 24);
    var kept = shelfCache[url];
    if (!searches[url] && kept && Date.now() - kept.t < 864e5) searches[url] = Promise.resolve(kept.d);
    if (!searches[url]) {
      searches[url] = get(url).then(C.parseSearch).then(function (d) {
        shelfCache[url] = { t: Date.now(), d: d };
        var keys = Object.keys(shelfCache).sort(function (a, b) { return shelfCache[b].t - shelfCache[a].t; });
        keys.slice(50).forEach(function (k) { delete shelfCache[k]; });
        save('shelves', shelfCache);
        return d;
      });
      searches[url].catch(function () { delete searches[url]; });
    }
    return searches[url];
  }

  /* ---------- Remembered things ---------- */
  var saved = load('saved', []), watching = load('watching', []);
  function isSaved(id) { return saved.some(function (s) { return s.id === id; }); }
  function toggleSaved(item) {
    saved = isSaved(item.id) ? saved.filter(function (s) { return s.id !== item.id; })
      : [{ id: item.id, title: item.title, year: item.year }].concat(saved);
    save('saved', saved);
  }
  function progress(id) { return watching.filter(function (w) { return w.id === id; })[0]; }

  /* ---------- Who else is watching ---------- */
  var crowd = null, POPULAR = 'Most watched', crowdPaint = null, crowdMap = null;
  function people(n) { return n + (n === 1 ? ' person' : ' people'); }
  function watchingNow(c) { return crowd && crowd.on ? crowd.now[crowd.code(c.group, c.name)] || 0 : 0; }
  function weekOf(c) { return crowd && crowd.on ? crowd.week[crowd.code(c.group, c.name)] || 0 : 0; }
  /* The channels others watch most this week, best first. */
  function popular(g) {
    if (!crowd || !crowd.on) return [];
    if (!crowdMap) { crowdMap = {}; g.channels.forEach(function (c) { crowdMap[crowd.code(c.group, c.name)] = c; }); }
    return crowd.top.map(function (k) { return crowdMap[k]; }).filter(Boolean).slice(0, 50);
  }
  function crowdWords(c) { var n = watchingNow(c), w = weekOf(c); return n ? n + ' watching now' : w ? 'Watched ' + (w === 1 ? 'once' : w + ' times') + ' this week' : ''; }
  function crowdChanged() {
    var pill = $('online'); pill.hidden = !crowd.on;
    pill.textContent = crowd.online + ' online';
    pill.setAttribute('aria-label', people(crowd.online) + ' using Rewind TV now. See what is watched most');
    if (crowdPaint && player.hidden) crowdPaint();
  }

  /* ---------- Views and going back ---------- */
  var stack = [], token = 0;
  function show(view, arg, opts) {
    opts = opts || {};
    if (!opts.back) {
      if (opts.root) stack = [];
      else if (stack.length) {
        var top = stack[stack.length - 1];
        top.scroll = main.scrollTop;
        top.focus = focusPath();
      }
      stack.push({ view: view, arg: arg });
    }
    token++; crowdPaint = null;
    main.textContent = ''; main.scrollTop = 0;
    if (tape && !still && view !== 'countries') { main.classList.remove('rew'); void main.offsetWidth; main.classList.add('rew'); }   // a short tracking wobble, as when a tape is wound on
    var tab = stack[0].view;
    document.querySelectorAll('nav button').forEach(function (b) { b.classList.toggle('on', b.dataset.go === tab); });
    views[view](arg, token);
    var here = stack[stack.length - 1];
    if (opts.back && here.focus) {
      setTimeout(function () { main.scrollTop = here.scroll || 0; var n = document.querySelector(here.focus); if (n) n.focus(); }, 60);
    }
  }
  function focusPath() {
    var a = document.activeElement;
    return a && a.dataset && a.dataset.key ? '[data-key="' + a.dataset.key.replace(/["\\]/g, '\\$&') + '"]' : '';
  }
  function back() {
    if (!player.hidden && tuning && !player.classList.contains('quiet')) { tuning = compare = false; drawButtons(); paintFrame(); if (usingKeys) focusPlay(); return true; }
    if (!player.hidden) { if (!player.classList.contains('quiet') && now && !now.live && $('trouble').hidden && usingKeys) { quiet(true); return true; } stop(); return true; }
    if (stack.length > 1) { stack.pop(); var t = stack[stack.length - 1]; show(t.view, t.arg, { back: true }); return true; }
    if (stack[0].view !== 'decades') { show('decades', null, { root: true }); return true; }
    return false;
  }
  window.dialbackBack = back;

  /* ---------- Cards and shelves ---------- */
  function card(item, where) {
    var b = button('card', null, function () { show('item', item); });
    b.dataset.key = where + '/' + item.id;
    var pic = el('span', 'pic');
    var img = el('img'); img.loading = 'lazy'; img.decoding = 'async'; img.alt = '';
    img.onerror = function () { img.remove(); };
    img.src = C.thumb(item.id); add(pic, img);
    var p = progress(item.id);
    if (p && p.length) { var bar = el('i'); bar.style.width = Math.min(100, 100 * p.at / p.length) + '%'; add(pic, bar); }
    return add(b, pic, el('b', '', item.title), el('small', '', item.year));
  }
  function ghosts(strip) { for (var i = 0; i < 6; i++) add(strip, add(el('div', 'card ghost'), el('span', 'pic'))); }
  function shelf(title, items, where) {
    var s = el('section', 'shelf'), strip = el('div', 'strip');
    add(s, el('h2', '', title), strip);
    if (items) items.forEach(function (i) { add(strip, card(i, where)); }); else ghosts(strip);
    s.strip = strip;
    return s;
  }
  function note(text, label, action) {
    var n = el('div', 'note', text);
    if (label) add(n, el('br'), button('solid', label, action));
    return n;
  }
  var OFFLINE = "Can't reach the Internet Archive. Check your connection, then try again.";

  /* ---------- Decades ---------- */
  var decade = load('decade', 1950);
  var views = {};
  views.decades = function (arg, t) {
    var dial = el('div', 'dial'), scale = el('div', 'scale'), needle = el('div', 'needle'), body = el('div');
    C.DECADES.forEach(function (d) {
      var b = button('', null, function () { decade = d; save('decade', d); tune(); });
      add(b, el('span', '', d + 's')); b.dataset.key = 'dial/' + d; b.dataset.decade = d;
      add(scale, b);
    });
    add(scale, needle); add(dial, scale);
    var loaded = [];
    var lead = el('div', 'lead'), words = el('p');
    add(lead, words, button('solid', 'Surprise me', function () {
      if (loaded.length) openAndPlay(loaded[Math.floor(Math.random() * loaded.length)]);
    }));
    var hero = el('section', 'hero'), heroArt = el('div', 'art'), heroStill = el('div', 'still'), heroText = el('div', 'text');
    var heroTitle = el('h1'), heroFacts = el('p', 'facts'), heroAbout = el('p', 'about'), heroActs = el('div', 'actions'), featured = null;
    add(hero, heroArt, add(heroText, heroTitle, heroFacts, heroAbout, heroActs), heroStill);
    add(main, dial, hero, lead, body);
    /* The featured title for the decade, shown big at the top (modern look only). */
    function feature(item) {
      if (featured) return; featured = item; hero.classList.add('ready');
      var pic = 'url("' + C.thumb(item.id) + '")';
      heroArt.style.backgroundImage = pic; heroStill.style.backgroundImage = pic;
      heroTitle.textContent = item.title; heroFacts.textContent = item.year || ''; heroAbout.textContent = '';
      heroActs.textContent = '';
      var play = button('solid', 'Play', function () { openAndPlay(item); }); play.dataset.key = 'hero/play';
      var more = button('plain', 'More info', function () { show('item', item); }); more.dataset.key = 'hero/info';
      var keep = button('plain', '', function () { toggleSaved(item); kl(); }); keep.dataset.key = 'hero/keep';
      function kl() { keep.textContent = isSaved(item.id) ? 'In my list' : 'Add to my list'; keep.classList.toggle('on', isSaved(item.id)); }
      kl(); add(heroActs, play, more, keep);
      var mine = tune.n;
      details(item.id).then(function (d) {
        if (mine !== tune.n || featured !== item) return;
        var a = plain(d.description || ''); heroAbout.textContent = a.length > 260 ? a.slice(0, a.lastIndexOf(' ', 250)) + '…' : a;
        var n = d.parts.length; heroFacts.textContent = [d.year || item.year, n > 1 ? n + ' videos' : n && d.parts[0].length ? C.clock(d.parts[0].length) : ''].filter(Boolean).join(', ');
      }, function () {});
    }

    function tune() {
      var mine = ++tune.n;
      loaded = []; featured = null; hero.classList.remove('ready');
      scale.querySelectorAll('button').forEach(function (b) {
        var on = Number(b.dataset.decade) === decade;
        b.classList.toggle('on', on);
        if (on) { b.setAttribute('aria-current', 'true'); if (dial.scrollWidth > dial.clientWidth) dial.scrollLeft = b.offsetLeft - dial.clientWidth / 2 + 40; } else b.removeAttribute('aria-current');
      });
      needle.style.left = (C.DECADES.indexOf(decade) + 0.5) * 100 / C.DECADES.length + '%';
      words.textContent = 'Films and television from ' + decade + ' to ' + (decade + 9) + ', free to watch from the Internet Archive.';
      body.textContent = '';
      add(body, crowdShelf());
      if (watching.length) add(body, shelf('Keep watching', watching.slice(0, 12), 'watching'));
      var shelves = C.shelvesFor(decade), left = shelves.length, failed = 0;
      shelves.forEach(function (def) {
        var s = shelf(def.title, null), q = C.shelfQuery(def, decade), page = 1, busy = false, done = false, ids = {};
        add(body, s);
        function fill(items) {
          items = items.filter(function (i) { return !ids[i.id]; });
          items.forEach(function (i) { ids[i.id] = 1; loaded.push(i); add(s.strip, card(i, def.title)); });
          if (!featured && items.length) feature(items[Math.floor(Math.random() * Math.min(6, items.length))]);
        }
        search(q).then(function (items) {
          if (mine !== tune.n || t !== token) return;
          s.strip.textContent = '';
          if (!items.length) s.remove(); else fill(items);
          done = items.length < 24;
        }, function () { failed++; s.remove(); }).then(function () {
          if (--left === 0 && failed && mine === tune.n && t === token && !loaded.length) add(body, note(OFFLINE, 'Try again', tune));
        });
        s.strip.onscroll = function () {
          if (busy || done || s.strip.scrollLeft + s.strip.clientWidth < s.strip.scrollWidth - 400) return;
          busy = true;
          search(q, page + 1).then(function (items) { page++; busy = false; done = items.length < 24; fill(items); }, function () { busy = false; });
        };
      });
    }
    tune.n = 0;
    tune();
    crowdPaint = function () { var old = body.querySelector('.crowd'); if (old && !old.contains(document.activeElement)) body.replaceChild(crowdShelf(), old); };
  };
  /* A row of the channels other people are watching. Empty, and so unseen, until there is something to show. */
  function crowdShelf() {
    var s = el('section', 'shelf crowd'), t = token; s.hidden = true;
    if (!crowd || !crowd.on || !crowd.top.length) return s;
    channels().then(function (g) {
      var list = popular(g).slice(0, 15); if (t !== token || !list.length) return;
      var strip = el('div', 'strip');
      list.forEach(function (c) {
        var b = button('tile', null, function () { before = b; if (!here(c)) openWeb(c); else playLive(c, list.filter(here)); });
        b.dataset.key = 'crowd/' + c.group + '/' + c.name;
        add(strip, add(b, el('b', '', c.name.replace(/ \(.*\)$/, '')), el('small', '', c.group), el('i', watchingNow(c) ? 'hot' : '', crowdWords(c))));
      });
      add(s, el('h2', '', 'What others are watching'), strip); s.hidden = false;
    }, function () {});
    return s;
  }

  /* ---------- Search ---------- */
  views.search = function (text, t) {
    var page = el('div', 'page'), form = el('form', 'field'), input = el('input'), out = el('div');
    input.type = 'search'; input.placeholder = 'Search Internet Archive videos'; input.setAttribute('aria-label', 'Search Internet Archive videos');
    input.value = text || ''; input.dataset.key = 'search';
    var go = el('button', 'solid', 'Search'); go.type = 'submit';
    form.onsubmit = function (e) { e.preventDefault(); input.blur(); stack[stack.length - 1].arg = input.value; run(input.value); };
    add(main, add(page, add(form, input, go), out));
    if (text) run(text); else { add(out, note('Type a title, a person or a subject. Anyone can upload to the Internet Archive, so check that an item is free to use before you share it.')); input.focus(); }
    function run(words) {
      var q = C.userQuery(words), n = 1;
      if (!q) return;
      out.textContent = ''; add(out, note('Searching'));
      search(q, 1, 36).then(function (items) {
        if (t !== token) return;
        out.textContent = '';
        if (!items.length) return add(out, note('Nothing found for "' + words + '". Try fewer words.'));
        var grid = el('div', 'grid'), more = button('plain', 'Show more', next), foot = el('div', 'lead');
        more.style.marginTop = '14px';
        items.forEach(function (i) { add(grid, card(i, 'found')); });
        add(out, grid);
        if (items.length === 36) add(out, add(foot, more));
        grid.querySelector('button').focus();
        function next() {
          search(q, ++n, 36).then(function (list) {
            var firstNew = null;
            list.forEach(function (i) { var c = card(i, 'found'); firstNew = firstNew || c; add(grid, c); });
            if (firstNew) firstNew.focus();
            if (list.length < 36) foot.remove();
          }, function () { n--; });
        }
      }, function () { if (t === token) { out.textContent = ''; add(out, note(OFFLINE, 'Try again', function () { run(words); })); } });
    }
  };

  /* ---------- My list ---------- */
  views.saved = function () {
    var page = el('div', 'page');
    add(main, page);
    if (watching.length) add(page, shelf('Keep watching', watching, 'watching'));
    if (saved.length) {
      var grid = el('div', 'grid');
      saved.forEach(function (i) { add(grid, card(i, 'saved')); });
      add(page, el('h2', '', 'Saved'), grid);
    } else add(page, note('Nothing saved yet. Open something you like and choose Save to my list.', 'Browse decades', function () { show('decades', null, { root: true }); }));
    var looks = el('div', 'looks');
    var lk = button('plain' + (classic ? ' on' : ''), 'Classic TV look', function () { classic = !classic; save('classic', classic); applyLook(); show('saved', null, { root: true }); });
    lk.dataset.key = 'classic'; lk.setAttribute('aria-pressed', classic); add(looks, lk);
    if (classic) {
      var fx = button('plain' + (tapeWanted ? ' on' : ''), 'Tape effects', function () { tapeWanted = !tapeWanted; save('tape', tapeWanted); applyLook(); fx.classList.toggle('on', tapeWanted); fx.setAttribute('aria-pressed', tapeWanted); });
      fx.dataset.key = 'tape'; fx.setAttribute('aria-pressed', tapeWanted); add(looks, fx);
    }
    add(page, el('h2', '', 'Look'), looks);
    if (crowd && crowd.ready()) {
      var row = el('div', 'looks'), sh = button('plain' + (crowd.sharing() ? ' on' : ''), 'Count me in', function () { crowd.setSharing(!crowd.sharing()); sh.classList.toggle('on', crowd.sharing()); sh.setAttribute('aria-pressed', crowd.sharing()); });
      sh.dataset.key = 'share'; sh.setAttribute('aria-pressed', crowd.sharing()); add(row, sh);
      add(page, el('h2', '', 'What others are watching'), row, note('When this is on, the app adds you to the online count and counts the live channel you watch. It uses a random number, never your name.'));
    }
    add(page, note('Videos come from the Internet Archive and channel addresses from the public iptv-org and Free-TV lists. Rewind << TV hosts none of them. © 2026 Leigh McEnderry'));
  };

  /* ---------- One item ---------- */
  function details(id) { return get(C.ARCHIVE + '/metadata/' + encodeURIComponent(id)).then(function (j) { return C.parseItem(id, j); }); }
  function plain(html) {
    var doc = new DOMParser().parseFromString(String(html).replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, '\n'), 'text/html');
    return doc.body.textContent.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*\n\s*/g, '\n\n').trim();
  }
  function startIndex(item) {
    var p = progress(item.id), at = 0;
    if (p) item.parts.forEach(function (x, i) { if (x.key === p.part) at = i; });
    return at;
  }
  function openAndPlay(summary) {
    show('item', summary);
    details(summary.id).then(function (item) { if (stack[stack.length - 1].arg === summary && item.parts.length) playItem(item, startIndex(item)); }, function () { /* the page shows the error */ });
  }
  views.item = function (summary, t) {
    var box = el('div', 'item'), big = el('div', 'big'), words = el('div', 'words'), facts = el('p', 'facts', summary.year || ''), actions = el('div', 'actions');
    big.style.backgroundImage = 'url("' + C.thumb(summary.id) + '")';
    var art = el('div', 'art'); art.style.backgroundImage = big.style.backgroundImage; add(main, art);
    add(words, el('h1', '', summary.title), facts, actions);
    add(main, add(box, big, words));
    var keep = button('plain', '', function () { toggleSaved(summary); label(); });
    function label() { keep.textContent = isSaved(summary.id) ? 'Remove from my list' : 'Save to my list'; }
    label(); keep.dataset.key = 'keep';
    add(actions, keep);
    details(summary.id).then(function (item) {
      if (t !== token) return;
      var about = plain(item.description), total = item.parts.length;
      facts.textContent = [item.year, total > 1 ? total + ' videos' : (total && item.parts[0].length ? C.clock(item.parts[0].length) : '')].filter(Boolean).join(', ');
      if (!total) {
        add(words, note(item.locked ? 'The Internet Archive has locked this one, so it can only be watched by people it has approved.' : 'There is no video here that this device can play.'));
      } else {
        var p = progress(item.id), i = startIndex(item);
        var play = button('solid', !p ? 'Play' : p.at ? 'Resume from ' + C.clock(p.at) : 'Play next video', function () { playItem(item, startIndex(item)); });
        play.dataset.key = 'play';
        actions.insertBefore(play, keep);
        if (p) actions.insertBefore(button('plain', 'Start again', function () { forget(item.id); playItem(item, i); }), keep);
        if (!document.activeElement || document.activeElement === document.body) play.focus({ preventScroll: true });
      }
      if (about) {
        var a = el('p', 'about', about); add(words, a);
        if (a.scrollHeight > a.clientHeight + 4) {
          var m = button('plain', 'Read more', function () { a.classList.add('open'); m.remove(); });
          m.style.marginTop = '10px'; add(words, m);
        }
      }
      if (total > 1) {
        var list = el('div', 'parts'); add(list, el('h2', '', 'Videos'));
        item.parts.forEach(function (x, n) {
          var r = button('part', null, function () { playItem(item, n); });
          r.dataset.key = 'part/' + n;
          add(list, add(r, el('em', '', n + 1), el('b', '', x.title), el('span', '', x.length ? C.clock(x.length) : '')));
        });
        add(main, list);
      }
    }, function () { if (t === token) add(words, note(OFFLINE, 'Try again', function () { show('item', summary, { back: true }); })); });
  };

  /* ---------- Live TV ---------- */
  var guide = null, state = {}, liveGroup = load('group', 'South Africa');
  liveGroup = C.RENAMED[liveGroup] || liveGroup;
  var afterWatching = null, sport = load('sport', '');
  var mine = load('channels.mine', []), MINE = 'My channels', RECENT = 'Recent';
  var recent = load('channels.recent', []), visited = load('lands', C.LANDS_FIRST.slice(0, 6));
  mine.forEach(function (m) { m.group = C.RENAMED[m.group] || m.group; });
  function light(c) { return { name: c.name, group: c.group, topic: c.topic, url: c.url, urls: c.urls, web: c.web, site: c.site }; }
  function seenChannel(c) {
    recent = [light(c)].concat(recent.filter(function (m) { return m.name !== c.name || m.group !== c.group; })).slice(0, 24);
    save('channels.recent', recent);
  }
  function pickLand(name) { liveGroup = name; save('group', name); visited = [name].concat(visited.filter(function (v) { return v !== name; })).slice(0, 8); save('lands', visited); }
  function isMine(c) { return mine.some(function (m) { return m.name === c.name && m.group === c.group; }); }
  function keepChannel(c) {
    mine = isMine(c) ? mine.filter(function (m) { return m.name !== c.name || m.group !== c.group; }) : mine.concat([light(c)]);
    save('channels.mine', mine);
  }
  function channels() {
    if (guide) return Promise.resolve(guide);
    var base = new Promise(function (ok, fail) {            // the bundled guide, loaded the first time it is needed
      if (window.CHANNELS) return ok(window.CHANNELS);
      var s = el('script'); s.src = 'channels.js';
      s.onload = function () { if (window.CHANNELS) ok(window.CHANNELS); else fail(new Error('guide')); }; s.onerror = fail;
      document.head.appendChild(s);
    }), fresh = get(C.CHANNEL_LIST, 8000, true).then(function (text) {
      try { localStorage.setItem('dialback.channels', text); } catch (e) { /* storage full */ }
      return text;
    }, function () { return localStorage.getItem('dialback.channels') || ''; });
    return Promise.all([base, fresh]).then(function (t) { return (guide = C.buildGuide(t[0], t[1], window.COUNTRIES)); });
  }
  /* Tries each known address in turn and leaves channel.url on the first one that answers. */
  function check(channel) {
    if (tube(channel)) return lookup(channel).then(function (d) { return !d.known ? 'tube' : d.live ? 'up' : 'rest'; });
    if (channel.web) return Promise.resolve('web');
    var urls = channel.urls && channel.urls.length ? channel.urls : [channel.url], i = 0;
    function next() {
      var url = urls[i++];
      if (!url) return 'down';
      return get(url, 9000, true).then(function (text) {
        if (text.indexOf('#EXTM3U') < 0) return next();
        channel.url = url;
        return 'up';
      }, next);
    }
    return Promise.resolve(next());
  }
  /* Channels that stream on YouTube play in YouTube's own embedded player, inside this app's player. */
  function tube(c) { return !!c.web && !c.site && /^https:\/\/www\.youtube\.com\//.test(c.web) && !!((Box && Box.tube) || C.tubeId(c.web)); }
  function shownName(c) { return c.name.replace(/ \(YouTube\)$/, ''); }
  function here(c) { return !c.web || tube(c); }                 // plays in this app's own player
  var asks = {}, askNo = 0;
  window.dialbackTube = function (n, d) { var f = asks[n]; delete asks[n]; if (f) f(d); };
  function lookup(c) {                                          // { known, id, live, start, embed }
    if (!Box || !Box.tube) return Promise.resolve({ known: false });
    return new Promise(function (ok) {
      var n = ++askNo; asks[n] = function (d) { d = d || {}; d.known = typeof d.live === 'boolean'; ok(d); };
      Box.tube(n, c.web); setTimeout(function () { window.dialbackTube(n, null); }, 45000);
    });
  }
  function stateOf(c) { return !here(c) ? 'web' : state[c.name + '|' + c.group]; }
  function setState(c, v) { state[c.name + '|' + c.group] = v; }
  /* Channels that only stream on their own site play in that site's player, inside the app where possible. */
  function openWeb(c) {
    if (crowd) crowd.watch(c.group, c.name, true);
    if (Box && Box.site) Box.site(c.web, c.name.replace(/ \(.*\)$/, ''), /\(live on eVOD/.test(c.name));
    else if (Box && Box.web) Box.web(c.web); else window.open(c.web);
  }
  views.countries = function (arg, t) {
    var field = el('div', 'field'), input = el('input'), grid = el('div', 'lands');
    input.type = 'search'; input.placeholder = 'Find a country, or pick one below'; input.setAttribute('aria-label', 'Find a country'); input.dataset.key = 'findland';
    add(main, add(field, input), grid);
    channels().then(function (g) {
      if (t !== token) return;
      g.lands.forEach(function (l) {
        var b = button('land', null, function () { pickLand(l.name); show('live', null, { root: true }); }), words = el('span');
        b.land = { name: l.name, group: l.name }; b.dataset.key = 'land/' + l.name;
        add(grid, add(b, el('i', '', l.flag), add(words, el('b', '', l.name), el('small', '', !l.count ? 'Website links' : l.count + (l.count === 1 ? ' channel' : ' channels')))));
      });
      input.oninput = function () {
        var w = input.value.trim();
        grid.querySelectorAll('.land').forEach(function (b) { b.hidden = !!w && !C.finds(b.land, w); });
      };
      if (usingKeys) { var on = grid.querySelector('[data-key="land/' + liveGroup + '"]') || grid.firstChild; on.focus({ preventScroll: true }); on.scrollIntoView({ block: 'center' }); }
    }, function () { if (t === token) add(main, note("Can't get the channel list.", 'Try again', function () { show('countries', null, { back: true }); })); });
  };
  views.live = function (arg, t) {
    var wrap = el('div', 'live'), groups = el('div', 'groups'), side = el('div', 'side');
    var field = el('div', 'field'), input = el('input'), tally = el('div', 'tally'), list = el('div', 'channels'), kinds = el('div', 'kinds');
    input.type = 'search'; input.placeholder = 'Find a channel, country or topic'; input.setAttribute('aria-label', 'Find a channel, country or topic'); input.dataset.key = 'find';
    var heading = el('h1', 'groupTitle');
    add(main, add(wrap, groups, add(side, heading, add(field, input), kinds, tally, list)));
    tally.textContent = 'Getting the channel list';
    var run = 0, showDown = false;
    channels().then(function (g) {
      if (t !== token) return;
      var known = {}; g.lands.forEach(function (l) { known[l.name] = l; });
      if ((liveGroup === MINE && !mine.length) || (liveGroup === RECENT && !recent.length) || (liveGroup === POPULAR && !popular(g).length) || (!known[liveGroup] && g.topics.indexOf(liveGroup) < 0 && liveGroup !== MINE && liveGroup !== RECENT && liveGroup !== POPULAR)) liveGroup = 'South Africa';
      visited = visited.filter(function (v) { return known[v]; });
      if (known[liveGroup] && visited.indexOf(liveGroup) < 0) visited.unshift(liveGroup);
      var every = button('chip all', 'All countries', function () { show('countries'); });
      every.dataset.key = 'group/*'; add(groups, every);
      (popular(g).length ? [POPULAR] : []).concat(recent.length ? [RECENT] : [],mine.length ? [MINE] : [], visited, g.topics).forEach(function (name) {
        var b = button('chip', (known[name] ? known[name].flag + '  ' : '') + name, function () { liveGroup = name; save('group', name); input.value = ''; fill(); });
        b.dataset.key = 'group/' + name; b.dataset.group = name;
        add(groups, b);
      });
      crowdPaint = function () { list.querySelectorAll('.row').forEach(function (r) { r.channel.paint(); }); };
      var timer;
      input.oninput = function () { clearTimeout(timer); timer = setTimeout(fill, 350); };
      fill();
      if (usingKeys && (!document.activeElement || document.activeElement === document.body)) { var first = list.querySelector('.row') || groups.firstChild; first.focus({ preventScroll: true }); }
      function fill() {
        var turn = ++run, words = input.value.trim();
        var own = words ? null : liveGroup === MINE ? mine : liveGroup === RECENT ? recent.slice() : liveGroup === POPULAR ? popular(g) : null;
        var rows = own || g.channels.filter(function (c) { return words ? C.finds(c, words) : c.group === liveGroup || c.topic === liveGroup; });
        // On the Sport list, a row of sports to narrow it down, busiest first.
        kinds.textContent = ''; kinds.hidden = words || liveGroup !== 'Sport';
        if (!kinds.hidden) {
          var n = {}; rows.forEach(function (c) { if (c.sport) n[c.sport] = (n[c.sport] || 0) + 1; });
          var names = Object.keys(n).sort(function (a, b) { return (a === 'All sports') - (b === 'All sports') || n[b] - n[a]; });
          if (names.indexOf(sport) < 0) sport = '';
          [''].concat(names).forEach(function (k) {
            var b = button('chip' + (k === sport ? ' on' : ''), k ? k + '  ' + n[k] : 'Every sport', function () { sport = k; save('sport', k); fill(); var f = kinds.querySelector('.on'); if (f && usingKeys) f.focus(); });
            b.dataset.key = 'sport/' + k; add(kinds, b);
          });
          if (sport) rows = rows.filter(function (c) { return c.sport === sport; });
        }
        groups.querySelectorAll('.chip').forEach(function (b) { b.classList.toggle('on', !words && b.dataset.group === liveGroup); });
        heading.textContent = words ? 'Results for \u201c' + words + '\u201d' : liveGroup;
        list.textContent = ''; list.scrollTop = 0; showDown = false; list.classList.add('hideDown');
        var waiting = [], busy = 0, shown = 0, byTopic = words || rows.some(function (c) { return c.group !== rows[0].group; });
        // Only channels scrolled into view are drawn and checked, so a country with hundreds stays quick.
        var seen = window.IntersectionObserver ? new IntersectionObserver(function (items) {
          items.forEach(function (x) {
            if (!x.isIntersecting) return;
            seen.unobserve(x.target);
            if (turn !== run || t !== token) return seen.disconnect();
            if (x.target === more) return draw();
            if (!stateOf(x.target.channel)) { waiting.push(x.target.channel); work(); }
          });
        }, { root: list, rootMargin: '200px' }) : null;
        var more = el('div'); more.style.height = '40px';
        draw(); sum();
        function draw() {
          rows.slice(shown, shown + 60).forEach(function (c, k) {
            var r = button('row', null, function () { if (!here(c)) openWeb(c); else playLive(c, rows); }), s = el('span');
            r.channel = c; r.dataset.key = 'ch/' + c.group + '/' + c.name;
            add(list, add(r, el('em', '', shown + k + 1), el('b', '', shownName(c)), s));
            c.paint = function () {
              var v = stateOf(c);
              r.className = 'row ' + (v || '');
              var others = liveGroup === POPULAR && !words ? crowdWords(c) : watchingNow(c) ? crowdWords(c) : '';
              if (others) others = others[0].toLowerCase() + others.slice(1);
              s.textContent = (byTopic ? c.group + ', ' : '') + (others ? others + ', ' : '') + (v === 'up' ? 'live' : v === 'down' ? 'off air' : v === 'rest' ? 'not live now' : v === 'tube' ? '' : v === 'web' ? (Box && Box.site ? 'official player' : c.site ? 'opens website' : 'opens YouTube') : 'checking');
              s.textContent = s.textContent.replace(/, $/, ''); s.textContent = s.textContent.charAt(0).toUpperCase() + s.textContent.slice(1);
              if (v === 'up') {                      // a lit LIVE sign at the end of the row, in both looks
                s.textContent = [byTopic ? c.group : '', others].filter(Boolean).join(', '); add(s, el('i', 'liveSign', 'LIVE'));
              }
            };
            c.paint();
            if (seen) seen.observe(r); else if (!stateOf(c)) waiting.push(c);
          });
          shown += 60;
          more.remove();
          if (shown < rows.length) { add(list, more); if (seen) seen.observe(more); }
          work();
        }
        function sum() {
          var up = rows.filter(function (c) { return stateOf(c) === 'up'; }).length, down = rows.filter(function (c) { return stateOf(c) === 'down'; }).length;
          tally.textContent = '';
          add(tally, el('span', '', !rows.length ? 'No channel matches that.' : rows.every(function (c) { return c.site; }) ? 'No open stream here, so these play on the broadcasters\' own sites' : rows.length + (rows.length === 1 ? ' channel' : ' channels') + (up ? ', ' + up + ' found on air' : '')));
          if (down) add(tally, button('plain', (showDown ? 'Hide ' : 'Show ') + down + ' off air', function () { showDown = !showDown; list.classList.toggle('hideDown', !showDown); sum(); }));
        }
        function work() {
          if (!player.hidden) { afterWatching = work; return; }           // the picture gets the whole connection
          while (busy < 6 && waiting.length) one(waiting.shift());
        }
        function one(c) {
          busy++;
          check(c).then(function (v) {
            busy--; setState(c, v);
            if (turn !== run || t !== token) return;
            c.paint(); sum(); work();
          });
        }
      }
    }, function () { if (t === token) { wrap.remove(); add(main, note("Can't get the channel list. Check your connection, then try again.", 'Try again', function () { show('live', null, { root: true }); })); } });
  };

  /* ---------- Player ---------- */
  var now = null, hls = null, hideTimer, before = null, usingKeys = false, seekTo = null, seekTimer;
  function wide(on) { if (Box && Box.wide) Box.wide(!!on); }
  function keepAwake(on) { if (Box) Box.playing(!!on); }
  function quiet(on) {
    clearTimeout(hideTimer);
    player.classList.toggle('quiet', on);
    if (on) { if (document.activeElement && $('controls').contains(document.activeElement)) document.activeElement.blur(); }
    else hideTimer = setTimeout(function () { if ((video.paused && !(now && now.frame)) || !$('trouble').hidden) return; if ($('spinner').hidden) quiet(true); else quiet(false); }, 4500);
  }
  /* ---------- VHS skin ---------- */
  /* Two looks: the modern one by default, or the classic old-TV set (with optional tape effects). */
  var classic = load('classic', false), tapeWanted = load('tape', true), tape = false, osdTimer = 0, osdAt = 0;
  function applyLook() {
    tape = classic && tapeWanted;
    document.body.classList.toggle('modern', !classic); document.body.classList.toggle('vhs', tape);
  }
  applyLook();
  /* The on-screen display of a video recorder: REW, FF, PLAY, PAUSE. */
  function osd(text, stay) {
    if (!tape) return;
    var wait = /REW|FF/.test($('osd').textContent) && !$('osd').hidden && !/REW|FF/.test(text) ? Math.max(0, 1100 - (Date.now() - osdAt)) : 0;
    clearTimeout(osdTimer);
    osdTimer = setTimeout(function () {                      // REW or FF stays up long enough to read before PLAY
      $('osd').textContent = text; $('osd').hidden = false; osdAt = Date.now();
      if (!stay) osdTimer = setTimeout(function () { $('osd').hidden = true; }, 2600);
    }, wait);
  }
  var snowing = 0, still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* The stand-by card: up when a channel takes too long to start or refill, and behind any "not coming through" message.
     It waits a moment first, so ordinary channel changes never flash it. */
  var standTimer = 0, STAND_AFTER = 2500;
  /* A live channel that won't connect gets moving white noise instead. The card is for one that stops part-way, and for videos. */
  var noisy = false, early = false;
  function standBy(on, dead) {
    clearTimeout(standTimer); standTimer = 0; noisy = !!on && !!now && !!now.live && (!now.shown || !!dead);
    $('standby').hidden = !on || noisy; player.classList.toggle('standing', !!on && !noisy); player.classList.toggle('noise', noisy); snow(); hiss();
  }
  /* The "shhhh" that goes with the white noise: made here, kept well below programme level, faded in and out. */
  var hissOn = load('hiss', true) !== false, air = null, airGain = null, airOff = 0;
  function hiss() {
    var on = noisy && hissOn && !document.hidden && !player.hidden, A = window.AudioContext || window.webkitAudioContext;
    clearTimeout(airOff);
    if (on && !air && A) try {
      air = new A();
      var n = air.sampleRate * 3, b = air.createBuffer(1, n, air.sampleRate), d = b.getChannelData(0), src = air.createBufferSource(), low = air.createBiquadFilter(), high = air.createBiquadFilter();
      for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      low.type = 'lowpass'; low.frequency.value = 7000; high.type = 'highpass'; high.frequency.value = 350;
      airGain = air.createGain(); airGain.gain.value = 0;
      src.buffer = b; src.loop = true; src.connect(high); high.connect(low); low.connect(airGain); airGain.connect(air.destination); src.start();
    } catch (e) { air = null; }
    if (!air) return;
    if (on && air.state !== 'running') { var p = air.resume(); if (p && p.catch) p.catch(function () {}); }
    airGain.gain.cancelScheduledValues(air.currentTime); airGain.gain.setTargetAtTime(on ? 0.08 : 0, air.currentTime, on ? 0.12 : 0.04);
    if (!on) airOff = setTimeout(function () { air.suspend(); }, 400);
  }
  function hissSwitch() { hissOn = !hissOn; save('hiss', hissOn); hiss(); }
  document.addEventListener('visibilitychange', hiss);
  function snow() {
    var show = noisy || early; $('snow').hidden = !show; $('track').hidden = !early || noisy || !tape;
    clearInterval(snowing); snowing = 0;
    if (show) { flake(); if (!still) snowing = setInterval(flake, 40); }
  }
  function tuningIn(on) {
    if (!on) standBy(false);
    else if (!standTimer && !noisy && $('standby').hidden) standTimer = setTimeout(function () { standTimer = 0; if (now && !player.hidden && !$('spinner').hidden && !(video.paused && now.shown)) standBy(true); }, STAND_AFTER);
    $('spinner').hidden = !on;
    // Snow only when there is no picture yet; while buffering, the last frame stays visible.
    early = on && video.readyState < 2 && classic; snow();      // the modern look shows a plain loading ring first
  }
  var grain = null;
  function flake() {                                            // black and white dots, a fresh set 25 times a second
    var c = $('snow'), box = player.getBoundingClientRect(), dot = Math.max(2, box.width / 480), w = Math.ceil(box.width / dot) || 320, h = Math.ceil(box.height / dot) || 180, n = w * h;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    if (!grain || grain.length < n * 2) { grain = new Uint32Array(n * 2); for (var i = 0; i < grain.length; i++) { var v = Math.random() < 0.5 ? Math.random() * 45 : 205 + Math.random() * 50; grain[i] = 0xff000000 | v << 16 | v << 8 | v; } }
    var x = c.getContext('2d'), d = x.createImageData(w, h), at = Math.floor(Math.random() * (grain.length - n));   // a random slice of ready-made dots is far cheaper than new ones
    new Uint32Array(d.data.buffer).set(grain.subarray(at, at + n)); x.putImageData(d, 0, 0);
  }
  function openPlayer() { if (now && !now.asked) now.asked = performance.now(); setTimeout(showStats, 0);
    if (player.hidden) { wide(true); before = document.activeElement; player.classList.add('on'); setTimeout(function () { player.classList.remove('on'); }, 500); }
    player.hidden = false; $('trouble').hidden = true; standBy(false); tuningIn(true);
    keepAwake(true); quiet(false);
  }
  function release() {
    closeTube(); ears.reset(); lines = new T.Lines(); anyLine = false; shownWords = '';
    if (speed) { save('speed', speed); speed = 0; }
    dry = []; if (holding) letGo();
    if (hls) { hls.destroy(); hls = null; }
    video.querySelectorAll('track').forEach(function (k) { k.remove(); });
    video.removeAttribute('src'); video.load();
  }
  function stop() {
    if (translating) translateOff(); asking = false;
    if (crowd) crowd.idle();
    remember(); now = null; tuning = crtTuning = rating = compare = false; showStats(); plainPicture(); subs(); release(); clearTimeout(hideTimer); clearTimeout(identTimer);
    player.hidden = true; tuningIn(false); keepAwake(false); wide(false);
    if (afterWatching) { var go = afterWatching; afterWatching = null; go(); }
    var here = stack[stack.length - 1];
    if (here.view === 'item') show('item', here.arg, { back: true });
    else if (before && document.contains(before)) before.focus();
  }
  function playButton(text, cls, fn) { return button(cls || 'plain', text, function () { fn(); quiet(false); }); }
  function toggle() { if (now && now.frame) return tubeSay('toggle'); if (video.paused) video.play().catch(function () {}); else video.pause(); }
  /* ---------- Screen fit ---------- */
  var F = window.Screen2, touch = window.matchMedia && matchMedia('(any-pointer: coarse)').matches;
  var sizing = load('size', touch ? 'best' : 'original'), trim = load('trim', true), cut = F.NONE, looks = [], peek = null;
  function fit() {
    var w = video.videoWidth, h = video.videoHeight;
    if (player.hidden || !w || !h) return;
    var c = trim ? cut : F.NONE, p = F.place(player.clientWidth, player.clientHeight, w, h, sizing, c);
    var clip = !p.full && c.l + c.t + c.r + c.b > 0 ? 'inset(' + [c.t, c.r, c.b, c.l].map(function (v) { return (v * 100).toFixed(2) + '%'; }).join(' ') + ')' : '';
    [video, $('picture')].forEach(function (n) {
      n.style.left = p.left + 'px'; n.style.top = p.top + 'px'; n.style.width = p.width + 'px'; n.style.height = p.height + 'px'; n.style.clipPath = clip;
    });
    $('glow').hidden = p.full;
  }
  function glow() {
    if (player.hidden || $('glow').hidden || video.readyState < 2) return;
    var c = trim ? cut : F.NONE, w = video.videoWidth, h = video.videoHeight;
    try { $('glow').getContext('2d').drawImage(video, c.l * w, c.t * h, w * (1 - c.l - c.r), h * (1 - c.t - c.b), 0, 0, 32, 18); } catch (e) { /* no frame yet */ }
  }
  function lookAtEdges() {
    if (!trim || peek === false || video.readyState < 2 || video.paused) return;
    if (!peek) { peek = document.createElement('canvas'); peek.width = 320; peek.height = 270; }
    var c = peek.getContext('2d', { willReadFrequently: true }), e;
    try { c.drawImage(video, 0, 0, 320, 270); e = F.edges(c.getImageData(0, 0, 320, 270).data, 320, 270); } catch (x) { peek = false; return; }
    if (!e) return;
    looks.push(e); if (looks.length > 4) looks.shift();
    var was = cut, found = F.agree(looks), smaller = ['l', 't', 'r', 'b'].some(function (k) { return found[k] < was[k] - 0.006; });
    if (!smaller && looks.length < 4) return;
    if (['l', 't', 'r', 'b'].some(function (k) { return Math.abs(found[k] - was[k]) > 0.006; })) { cut = found; fit(); }
  }
  function newPicture() { cut = F.NONE; looks = []; peek = null; }
  function look() { sizing = F.MODES[(F.MODES.indexOf(sizing) + 1) % F.MODES.length]; save('size', sizing); fit(); drawButtons(); paintFrame(); }
  window.addEventListener('resize', function () { fit(); paintFrame(); });
  if (window.ResizeObserver) new ResizeObserver(function () { player.style.setProperty('--panel', $('controls').offsetHeight + 'px'); }).observe($('controls'), { box: 'border-box' });   // subtitles sit just above the buttons
  setInterval(glow, 160); setInterval(lookAtEdges, 1000);

  function crt() { tvOn = !tvOn; save('crt', tvOn); if (!tvOn) crtTuning = false; tunePicture(); }
  function drawButtons() {
    var b = $('buttons'), at = document.activeElement && document.activeElement.dataset.act;
    b.textContent = '';
    var put = function (act, text, cls, fn) {               // cls true or false makes a key that stays pressed
      var sticky = typeof cls === 'boolean', x = playButton(text, sticky ? (cls ? 'plain on' : 'plain') : cls, fn);
      if (sticky) x.setAttribute('aria-pressed', cls);
      x.dataset.act = act; add(b, x);
    };
    var knob = function (act, name, level, fn, words4) {
      var names = words4 || LEVEL, x = playButton('', 'knob', fn), words = el('span');
      x.dataset.act = act; x.dataset.level = level; x.dataset.steps = names.length; x.setAttribute('aria-label', name + ': ' + names[level]);
      add(b, add(x, el('i'), add(words, el('b', '', name), el('small', '', names[level]))));
    };
    if (!now) return;
    if (now.live) $('nowPart').textContent = asking ? 'English subtitles for live TV, made on this device. It needs one download, so use Wi-Fi.' : now.channel.group;
    if (tuning && rating) {
      var has = screenRates(), can = C.rates(has).filter(function (r) { return r.real; });
      $('nowPart').textContent = !Box || !Box.rate ? 'A web page can\'t change the refresh rate. The Android app can.' + (hz ? ' This screen is running at about ' + hz + ' Hz.' : '')
        : (rateNote || (can.length ? 'This screen can do ' + can.map(function (r) { return r.hz; }).join(', ').replace(/, (\d+)$/, ' and $1') + ' Hz.' : 'This screen doesn\'t list its refresh rates.')) + (hz ? ' Running at about ' + hz + ' Hz now.' : '');
      put('hz0', 'Automatic', !wantHz, function () { setRate(0, 0); });
      C.rates(has).forEach(function (r) {
        put('hz' + r.hz, r.hz + ' Hz', !!r.real && wantHz === r.hz, function () { setRate(r.hz, r.real); });
        if (!r.real) { b.lastChild.classList.add('cannot'); b.lastChild.setAttribute('aria-disabled', 'true'); }
      });
      put('hzback', 'Back', 'plain', function () { rating = false; drawButtons(); if (usingKeys) focusPlay(); });
      return refocus();
    }
    if (tuning && crtTuning) {
      TV.forEach(function (e) {
        knob('tv' + e[0], e[1], tvLevels[e[0]], function () { tvLevels[e[0]] = (tvLevels[e[0]] + 1) % 4; save('crtLevels', tvLevels); drawButtons(); paintFrame(); }, TV_LEVEL);
      });
      put('tvreset', 'Reset', 'plain', function () { tvLevels = defaultLevels(); save('crtLevels', tvLevels); drawButtons(); paintFrame(); });
      put('tvback', 'Back', 'plain', function () { crtTuning = false; drawButtons(); if (usingKeys) focusPlay(); });
      return refocus();
    }
    if (tuning) {
      knob('smooth', 'Smooth', smooth, function () { smooth = (smooth + 1) % 3; save('smooth', smooth); tunePicture(); });
      knob('upscale', 'Upscale', upscale, function () { upscale = (upscale + 1) % 3; save('upscale', upscale); tunePicture(); });
      if ((smooth || upscale || tvOn) && !basic) put('compare', 'Compare', compare, function () { compare = !compare; tunePicture(); });
      put('look', 'Size: ' + F.NAMES[sizing], 'plain', look);
      put('trim', 'Trim edges', trim, function () { trim = !trim; save('trim', trim); newPicture(); fit(); drawButtons(); });
      put('rate', 'Refresh rate: ' + (wantHz ? wantHz + ' Hz' : 'automatic'), 'plain', function () { rating = true; rateNote = ''; drawButtons(); measureHz(); if (usingKeys) focusPlay(); });
      if (now.live) put('hiss', 'Static sound', hissOn, function () { hissSwitch(); drawButtons(); });
      put('crt', 'CRT display effect', tvOn, crt);
      if (tvOn) put('tvset', 'CRT settings', 'plain', function () { crtTuning = true; drawButtons(); if (usingKeys) focusPlay(); });
      put('done', 'Done', 'plain', function () { tuning = crtTuning = rating = compare = false; drawButtons(); paintFrame(); if (usingKeys) focusPlay(); });
      return refocus();
    }
    if (now.live) {
      if (asking) {
        put('fetch', 'Download (375 MB)', 'solid', function () { asking = false; percent = 0; Box.fetchTranslator(); drawButtons(); });
        put('notnow', 'Not now', 'plain', function () { asking = false; drawButtons(); if (usingKeys) focusPlay(); });
        return refocus();
      }
      put('prev', 'Previous channel', 'plain', function () { zap(-1); });
      put('next', 'Next channel', 'solid', function () { zap(1); });
      var last = lastChannel();
      if (last) put('last', 'Last: ' + last.name.slice(0, 18), 'plain', function () { playLive(last, now.rows.some(function (c) { return same(c, last); }) ? now.rows : [last].concat(now.rows)); });
      if (!now.tube && Box && Box.canTranslate && Box.canTranslate()) put('xlate', percent >= 0 ? 'Getting translator ' + percent + '%' : translating ? 'Translating' : 'Translate', translating || percent >= 0, translateButton);
      if (translating) put('lang', 'From: ' + T.NAMES[spoken()], 'plain', nextLanguage);
      if (ownSubs()) put('ownsubs', 'Channel subtitles', showOwn, function () { showOwn = !showOwn; pickOwn(); drawButtons(); });
      put('keep', 'Save channel', isMine(now.channel), function () { keepChannel(now.channel); drawButtons(); });
    } else {
      put('back', 'Back 10s', 'plain', function () { nudge(-10); });
      put('play', video.paused ? 'Play' : 'Pause', 'solid', toggle);
      put('fwd', 'Skip 30s', 'plain', function () { nudge(30); });
      if (now.i < now.item.parts.length - 1) put('next', 'Next video', 'plain', function () { playItem(now.item, now.i + 1, true); });
      if (now.hasSubs) put('subs', 'Subtitles', !!now.subs, function () { now.subs = !now.subs; save('subs', now.subs); subs(); drawButtons(); });
    }
    if (!now.tube) put('stats', 'Stats and signal', statsOn, function () { statsOn = !statsOn; save('stats', statsOn); showStats(); drawButtons(); });
    if (!now.tube) put('picture', 'Picture', 'plain', function () { tuning = true; drawButtons(); if (usingKeys) focusPlay(); });
    if (Box && Box.canPip && Box.canPip()) put('pip', 'Small window', 'plain', function () { Box.pip(); });
    put('sleep', sleepAt ? 'Sleep in ' + Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000)) + ' min' : 'Sleep timer', !!sleepAt, sleepNext);
    put('close', 'Close', 'plain', stop);
    refocus();
    function refocus() { if (at) { var same = b.querySelector('[data-act="' + at + '"]'); if (same) same.focus(); } }
  }

  /* ---------- Sleep timer, last channel, small window ---------- */
  var sleepAt = 0, sleepStep = 0, sleepTimer = 0;
  function sleepNext() {
    var mins = [0, 15, 30, 60, 90][sleepStep = (sleepStep + 1) % 5];
    clearTimeout(sleepTimer); sleepAt = mins ? Date.now() + mins * 60000 : 0;
    if (mins) sleepTimer = setTimeout(function () { sleepAt = sleepStep = 0; if (!player.hidden) stop(); }, mins * 60000);
    drawButtons();
  }
  function same(a, b) { return a.name === b.name && a.group === b.group; }
  function lastChannel() { return now && now.live ? recent.filter(function (c) { return !same(c, now.channel); })[0] : null; }
  window.dialbackPip = function (on) { document.body.classList.toggle('pip', !!on); if (on) quiet(true); setTimeout(function () { fit(); paintFrame(); }, 60); };
  /* While one channel plays steadily, greet the next one's server, so changing channel starts sooner. */
  var greeted = {};
  function greetNext() {
    if (translating || !now || !now.live || ahead() < 8) return;
    var r = now.rows, i = r.indexOf(now.channel), c = r[(i + 1) % r.length];
    if (!c || c.web || c === now.channel || greeted[c.url] || stateOf(c) === 'down') return;
    greeted[c.url] = 1; check(c).then(function (v) { setState(c, v); });       // also finds out if it is off air, so zapping skips it
  }
  setInterval(greetNext, 3000);
  /* Typing a number on the remote goes to that channel in the list. */
  var typed = '', typedTimer = 0;
  function digit(d) {
    typed = (typed + d).slice(-4); $('ident').hidden = false; $('ident').textContent = typed; clearTimeout(identTimer); clearTimeout(typedTimer);
    typedTimer = setTimeout(function () {
      var c = now && now.live && now.rows[Number(typed) - 1]; typed = ''; $('ident').hidden = true;
      if (c && here(c)) playLive(c, now.rows);
    }, 1300);
  }

  /* ---------- Translated subtitles for live TV ---------- */
  var T = window.Translate, translating = false, asking = false, percent = -1, engine = '', notice = '', noticeUntil = 0, anyLine = false, showOwn = false;
  var lines = new T.Lines(), ears = new T.Ears(function (session, from, sound) {
    if (!translating || !now || !now.live) return;
    if (!sound) return say("This channel's sound can't be translated.");
    Box.hear(session, from, sound, spoken());
  });
  function say(text) { notice = text; noticeUntil = Date.now() + 6000; }
  function spoken() { var own = load('spoken', {})[now.channel.group]; return own == null ? T.SPOKEN[now.channel.group] || '' : own; }
  function nextLanguage() {
    var all = T.choices(now.channel.group), kept = load('spoken', {});
    kept[now.channel.group] = all[(all.indexOf(spoken()) + 1) % all.length]; save('spoken', kept); drawButtons();
  }
  function translateButton() {
    if (percent >= 0) { Box.cancelTranslator(); return; }
    if (translating) translateOff();
    else if (Box.haveTranslator()) translateOn();
    else { asking = true; drawButtons(); if (usingKeys) focusPlay(); return; }
    drawButtons();
  }
  function translateOn() {
    translating = true; showOwn = false; pickOwn(); engine = engine === 'ready' ? engine : 'starting'; anyLine = false; notice = '';
    Box.startTranslator();
    ears.listen(true, video.currentTime);
    // The further the download is ahead of the picture, the more time there is to translate: step back a little if it is close.
    var b = video.buffered, n = b.length - 1;
    if (n >= 0 && ahead() < 14) { var back = Math.max(b.start(n) + 1, b.end(n) - 16); if (back < video.currentTime - 1) video.currentTime = back; }
  }
  function translateOff() { translating = false; engine = ''; lines = new T.Lines(); ears.listen(false, 0); if (Box && Box.stopTranslator) Box.stopTranslator(); }
  window.dialbackTranslator = function (kind, a, from, to, text) {
    if (kind === 'progress') { if (percent >= 0) percent = a; }
    else if (kind === 'fetched') { percent = -1; if (now && now.live) translateOn(); }
    else if (kind === 'nofetch') { percent = -1; if (a !== 'cancelled') say(a === 'space' ? 'There is not enough free space. The translator needs about 500 MB.' : 'The download stopped. Press Translate to carry on from where it got to.'); }
    else if (kind === 'state') {
      if (!translating) return;
      if (a === 'failed') { translateOff(); say('The translator would not start on this device.'); }
      else if (a === 'slow') say("This device can't quite keep up, so some lines are skipped.");
      else engine = a;
    }
    else if (kind === 'line') { if (translating && a === ears.session) { anyLine = true; lines.add(from, to, text, video.currentTime); } return; }
    if (!player.hidden) drawButtons();
  };
  /* Subtitles the broadcaster sends itself. */
  function ownSubs() { return !!hls && ((hls.subtitleTracks || []).length > 0 || [].some.call(video.textTracks, function (k) { return k.cues && k.cues.length; })); }
  function pickOwn() {
    if (!hls) return;
    var all = hls.subtitleTracks || [], en = all.filter(function (s) { return /^en/i.test(s.lang || ''); })[0];
    if (all.length) hls.subtitleTrack = showOwn ? all.indexOf(en || all[0]) : -1;
  }
  function liveWords() {
    if (Date.now() < noticeUntil) return notice;
    if (translating) return lines.at(video.currentTime) || (anyLine ? '' : engine === 'ready' ? 'Listening' : 'Starting the translator');
    if (!showOwn) return '';
    var out = [];
    [].forEach.call(video.textTracks, function (k) {
      if (k.mode === 'disabled') return;
      k.mode = 'hidden';
      [].forEach.call(k.activeCues || [], function (c) { var w = c.getCueAsHTML ? c.getCueAsHTML().textContent : c.text; if (out.indexOf(w) < 0) out.push(w); });
    });
    return out.join('\n');
  }
  var shownWords = '', ticks = 0;
  setInterval(function () {
    if (!now || !now.live || player.hidden) return;
    if (translating && ++ticks % 4 === 0) Box.at(ears.session, video.currentTime);
    var w = liveWords();
    if (w !== shownWords || $('subs').hidden !== !w) { shownWords = w; $('subs').textContent = w; $('subs').hidden = !w; }
  }, 120);

  /* ---------- Picture filters ---------- */
  var LEVEL = ['off', 'light', 'strong'], smooth = load('smooth', 0), upscale = load('upscale', 0);
  var compare = false, tuning = false, basic = false, filters = new Picture(video, $('picture'));
  /* CRT display effect: one more step on the graphics chip, drawn over the clean picture and removed completely when off.
     Each effect has four settings: off, light, medium, strong. */
  var TV_LEVEL = ['off', 'light', 'medium', 'strong'];
  var TV = [                                       // key, name, value at each setting, starting setting
    ['scan', 'Scanlines', [0, 0.45, 0.7, 0.9], 2], ['mask', 'Phosphor stripes', [0, 0.22, 0.4, 0.6], 1],
    ['glow', 'Glow', [0, 0.35, 0.6, 0.9], 2], ['curve', 'Curved glass', [0, 0.06, 0.12, 0.2], 2],
    ['fringe', 'Colour fringes', [0, 0.6, 1.2, 2], 1], ['bleed', 'Colour bleed', [0, 1.5, 2.5, 4], 2],
    ['noise', 'Noise and interference', [0, 0.4, 0.8, 1.3], 1], ['flicker', 'Flicker', [0, 0.5, 1, 1.6], 1],
    ['wobble', 'Wobble', [0, 0.5, 1, 1.8], 1], ['track', 'Tracking', [0, 0.5, 1, 1.6], 1],
    ['after', 'Afterglow', [0, 0.3, 0.45, 0.6], 1], ['glass', 'Reflections', [0, 0.6, 1, 1.5], 1]];
  function defaultLevels() { var o = {}; TV.forEach(function (e) { o[e[0]] = e[3]; }); return o; }
  var tvOn = load('crt', false) === true, crtTuning = false, tvLevels = defaultLevels(), tvTrack = { at: 0, next: 0, y: 0.5, len: 0.5 };
  (function () { var kept = load('crtLevels', null); if (kept) TV.forEach(function (e) { if (kept[e[0]] >= 0 && kept[e[0]] <= 3) tvLevels[e[0]] = kept[e[0]]; }); })();
  function tvState() {
    var v = {}, t = performance.now() / 1000;
    TV.forEach(function (e) { v[e[0]] = e[2][tvLevels[e[0]]]; });
    if (still) { v.flicker = 0; v.track = 0; v.wobble = Math.min(v.wobble, 0.5); }       // the phone asks for less motion
    var amp = 0;
    if (v.track) {                                   // now and then the picture tears sideways for half a second
      if (!tvTrack.next) tvTrack.next = t + 8 + Math.random() * 20;
      if (t > tvTrack.next) { tvTrack.at = t; tvTrack.len = 0.35 + Math.random() * 0.5; tvTrack.y = 0.12 + Math.random() * 0.76; tvTrack.next = t + 12 + Math.random() * 30; }
      var k = (t - tvTrack.at) / tvTrack.len; if (k >= 0 && k < 1) amp = v.track * Math.sin(Math.PI * k);
    }
    return { A: [v.scan, v.mask, v.glow, v.curve], B: [v.fringe, v.bleed, v.noise, v.flicker], C: [v.wobble, amp, tvTrack.y, v.glass],
      decay: v.after, time: t, lines: Math.min(576, Math.max(240, video.videoHeight || 576)) };
  }
  function tvLite(on) { player.classList.toggle('crtLite', on); }

  /* ---------- Screen refresh rate: only rates the screen itself offers can be chosen ---------- */
  var rating = false, wantHz = load('hz', 0) || 0, hz = 0, rateNote = '', measuring = false, hzTimer = 0;
  function screenRates() { try { return Box && Box.rates ? JSON.parse(Box.rates()) : []; } catch (e) { return []; } }
  function setRate(n, real) {
    if (n && !real) { rateNote = Box && Box.rate ? 'This screen has no ' + n + ' Hz setting.' : ''; return drawButtons(); }
    wantHz = n; rateNote = ''; save('hz', n); if (Box && Box.rate) Box.rate(real);
    hz = 0; drawButtons(); clearTimeout(hzTimer); hzTimer = setTimeout(measureHz, 900);
  }
  function measureHz() {                                        // what the screen is really doing: time 40 screen refreshes
    if (measuring || document.hidden) return; measuring = true;
    var gaps = [], last = 0, give = setTimeout(function () { measuring = false; gaps = null; }, 3000);
    requestAnimationFrame(function tick(t) {
      if (!gaps) return;
      if (last) gaps.push(t - last); last = t;
      if (gaps.length < 40) return requestAnimationFrame(tick);
      clearTimeout(give); measuring = false; gaps.sort(function (a, b) { return a - b; });
      var g = gaps.slice(10, 30).reduce(function (a, b) { return a + b; }, 0) / 20, was = hz; hz = g > 0 ? Math.round(1000 / g) : 0;
      if (rating && now && hz !== was) drawButtons();
    });
  }
  (function () {                                                // put the saved choice back, unless this screen lacks it
    var r = wantHz && C.rates(screenRates()).filter(function (x) { return x.hz === wantHz && x.real; })[0];
    if (r) Box.rate(r.real);
  })();
  /* ---------- Stream stats: what the player is doing, for spotting slow channels ---------- */
  var statsOn = load('stats', false) === true, statsTimer = 0, appReady = 0;
  function showStats() {
    clearInterval(statsTimer); $('stats').hidden = !(statsOn && now && !now.tube); $('signal').hidden = !now || !!now.tube;
    if (now && !now.tube) { writeStats(); statsTimer = setInterval(writeStats, 1000); }
  }
  var hzAt = 0, level = -1, levelOf = null;                               // the meter, eased so it does not jump about
  function readSignal() {
    var b = video.buffered, toEnd = b.length && video.duration && isFinite(video.duration) && b.end(b.length - 1) > video.duration - 1;
    var lv = hls && hls.levels && hls.levels[hls.currentLevel], t = performance.now();
    var n = C.signal({ shown: now.shown, waiting: !$('spinner').hidden, need: now.rate || (lv && lv.bitrate) || 0, speed: hls ? hls.bandwidthEstimate : 0,
      idle: now.live && now.gotAt ? (t - now.gotAt) / 1000 : 0, ahead: toEnd ? 99 : ahead(), enough: now.live ? 10 : 20, stalls: (now.dips || []).filter(function (x) { return t - x < 60000; }).length });
    level = levelOf !== now || level < 0 || !n || n < 20 ? n : Math.round(level + (n - level) * 0.35); levelOf = now;
    return level;
  }
  function meter(box, n) {                                      // five bars, lit from the left
    var w = C.signalWords(n);
    if (!box.firstChild) { var m = el('span', 'bars'); for (var i = 0; i < 5; i++) add(m, el('i')); add(box, m, el('b')); }
    box.firstChild.className = 'bars n' + w.bars;
    for (var k = 0; k < 5; k++) box.firstChild.children[k].className = k < w.bars ? 'lit' : '';
    box.lastChild.textContent = w.name; box.setAttribute('aria-label', 'Signal: ' + w.name);
    return w;
  }
  function writeStats() {
    if (!now || player.hidden) { clearInterval(statsTimer); $('stats').hidden = true; return; }
    var n = readSignal(), sig = $('signal');
    meter(sig, n);
    sig.setAttribute('role', 'img');
    if (!statsOn) return;
    var L = [], lv = hls && hls.levels && hls.levels[hls.currentLevel], q = video.getVideoPlaybackQuality && video.getVideoPlaybackQuality();
    var mb = function (b) { return (b / 1e6).toFixed(b < 1e7 ? 2 : 1) + ' Mbps'; };
    var need = (lv && lv.bitrate) || now.rate;
    L.push(['Picture', video.videoWidth ? video.videoWidth + ' × ' + video.videoHeight : 'Waiting']);
    if (lv && hls.levels.length > 1) L.push(['Quality', (hls.currentLevel + 1) + ' of ' + hls.levels.length + (hls.autoLevelEnabled ? ', automatic' : '')]);
    if (need) L.push(['Stream needs', mb(need)]);
    if (hls && hls.bandwidthEstimate && now.shown) L.push(['Your connection', mb(hls.bandwidthEstimate)]);
    L.push(['Stored ahead', ahead().toFixed(1) + ' s']);
    L.push(['Interruptions', String(now.stalls || 0)]);
    if (q && q.totalVideoFrames) L.push(['Dropped frames', q.droppedVideoFrames + ' of ' + q.totalVideoFrames]);
    L.push(['Started in', now.shown ? (now.shown / 1000).toFixed(1) + ' s' : 'Waiting']);
    if (Date.now() - hzAt > 5000) { hzAt = Date.now(); measureHz(); }
    if (hz) L.push(['Screen refresh', hz + ' Hz']);
    if (performance.memory) L.push(['App memory', Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB']);
    var box = $('stats'), top = box.firstChild, table = box.lastChild;
    if (!top) { top = el('div', 'meter'); table = el('dl'); add(box, el('div', 'meter'), table); top = box.firstChild; }
    if (!top.firstChild) { add(top, el('div', 'signal')); add(top, el('em')); }
    meter(top.firstChild, n); top.lastChild.textContent = n + '%';
    table.textContent = '';
    L.forEach(function (r) { add(table, el('dt', '', r[0]), el('dd', '', r[1])); });
  }
  var loop = 0, drawn = 0, since = 0, sinceFrames = 0;
  function tunePicture() { basic = false; drawButtons(); paintFrame(); run(); }
  function plainPicture() { $('picture').hidden = true; video.style.filter = ''; tvLite(false); }
  function simpleFilters() {                              // works on any source, but is less careful around edges
    $('picture').hidden = true; compare = false;
    video.style.filter = (smooth ? 'url(#smooth' + (upscale ? 2 : smooth) + ') ' : '') +
      (upscale ? 'url(#sharp' + (smooth ? 1 : upscale) + ')' : '');         // with both on, do not sharpen the grain back in
    if (tvOn) video.style.filter += ' contrast(1.08) saturate(1.12) blur(.35px)';   // simple stand-in when the picture can't be read
    tvLite(tvOn);
    if (!basic) { basic = true; if (tuning) drawButtons(); }
  }
  function paintFrame() {
    if (!now || (!smooth && !upscale && !tvOn)) return plainPicture();
    if (basic) return simpleFilters();
    var r = filters.draw(smooth, upscale, compare, tvOn ? tvState() : null);
    if (r === 'ok') { video.style.filter = ''; tvLite(false); $('picture').hidden = false; drawn++; }
    else if (r === 'unsupported') simpleFilters();
    else if (r === 'blocked') {
      // Ask the source again for a copy the filters may read. If it refuses, source() falls back to simple filters.
      if (!now.live && !now.refused[now.url] && !video.crossOrigin) { now.from = video.currentTime; plainPicture(); source(); }
      else simpleFilters();
    }
  }
  function frames() { var q = video.getVideoPlaybackQuality && video.getVideoPlaybackQuality(); return q ? q.totalVideoFrames : 0; }
  function run() {
    var mine = ++loop, next = video.requestVideoFrameCallback ? function (f) { video.requestVideoFrameCallback(f); } : requestAnimationFrame;
    since = Date.now(); sinceFrames = frames(); drawn = 0;
    if (now && (smooth || upscale || tvOn) && !basic) next(step);
    function step() {
      if (mine !== loop || !now || basic || (!smooth && !upscale && !tvOn)) return;
      paintFrame();
      if (Date.now() - since > 3000) {                    // keeping up? if not, draw a smaller picture
        var made = frames() - sinceFrames;
        if (!video.paused && made > 40 && drawn < made * 0.75 && !filters.ease()) simpleFilters();
        since = Date.now(); sinceFrames = frames(); drawn = 0;
      }
      next(step);
    }
  }
  function nudge(s) {
    if (!now || now.live || !isFinite(video.duration)) return;
    seekTo = Math.max(0, Math.min(video.duration - 1, (seekTo == null ? video.currentTime : seekTo) + s));
    paint(); clearTimeout(seekTimer);
    seekTimer = setTimeout(function () { video.currentTime = seekTo; seekTo = null; }, 350);   // several presses make one jump
  }
  function paint() {
    if (!now || now.live) return;
    var at = seekTo == null ? video.currentTime : seekTo, all = isFinite(video.duration) ? video.duration : 0;
    $('timeNow').textContent = C.clock(at); $('timeAll').textContent = C.clock(all);
    $('seekFill').style.width = (all ? 100 * at / all : 0) + '%';
  }
  function remember() {
    if (!now || now.live || !video.duration || !isFinite(video.duration) || video.currentTime < 20) return;
    var part = now.item.parts[now.i], nearEnd = video.duration - video.currentTime < 60;
    if (nearEnd && now.i === now.item.parts.length - 1) return forget(now.item.id);
    var nextPart = nearEnd ? now.item.parts[now.i + 1] : part;
    watching = [{ id: now.item.id, title: now.item.title, year: now.item.year, part: nextPart.key, at: nearEnd ? 0 : Math.floor(video.currentTime), length: nearEnd ? 0 : Math.floor(video.duration) }]
      .concat(watching.filter(function (w) { return w.id !== now.item.id; })).slice(0, 30);
    save('watching', watching);
  }
  function forget(id) { watching = watching.filter(function (w) { return w.id !== id; }); save('watching', watching); }
  function trouble(text, actions) {
    tuningIn(false); standBy(true, true); $('trouble').hidden = false; $('troubleText').textContent = text;
    var b = $('troubleButtons'); b.textContent = ''; quiet(true);
    actions.forEach(function (a, i) { add(b, button(i ? 'plain' : 'solid', a[0], a[1])); });
    if (noisy) {
      var h = button('plain', '', function () { hissSwitch(); label(); }), label = function () { h.textContent = hissOn ? 'Static sound off' : 'Static sound on'; };
      label(); add(b, h);
    }
    keepAwake(false);                                           // nothing to watch, so the screen may sleep, which also ends the hiss
    b.firstChild.focus();
  }
  function playItem(item, i, fresh) {
    if (crowd) crowd.idle();
    remember(); release();
    var part = item.parts[i], p = progress(item.id);
    tuning = compare = false;
    now = { item: item, i: i, url: 0, urls: part.urls, refused: {}, from: !fresh && p && p.part === part.key ? p.at : 0, subs: load('subs', false), hasSubs: !!part.subtitle };
    $('nowTitle').textContent = item.parts.length > 1 ? part.title : item.title;
    $('nowPart').textContent = item.parts.length > 1 ? item.title + ', video ' + (i + 1) + ' of ' + item.parts.length : item.year;
    $('seekRow').style.display = ''; $('ident').hidden = true;
    openPlayer(); drawButtons(); race(part, now);
    if (usingKeys) focusPlay();
    if (part.subtitle) {
      var mine = now;
      get(part.subtitle, 20000, true).then(function (text) {
        if (mine !== now) return;
        var k = el('track'); k.kind = 'subtitles'; k.label = 'Subtitles';
        k.src = URL.createObjectURL(new Blob([C.srtToVtt(text)], { type: 'text/vtt' }));
        add(video, k); subs();
      }, function () { if (mine === now) { now.hasSubs = false; drawButtons(); } });
    }
  }
  function focusPlay() { var b = $('buttons').querySelector('.solid') || $('buttons').firstChild; if (b) b.focus(); }
  function subs() {
    var box = $('subs'), list = video.textTracks[0], lines = [];
    if (list) {
      list.mode = 'hidden'; list.oncuechange = subs;
      if (now && now.subs) [].forEach.call(list.activeCues || [], function (c) { lines.push(c.getCueAsHTML ? c.getCueAsHTML().textContent : c.text); });
    }
    box.textContent = lines.join('\n'); box.hidden = !lines.length;
  }
  function source() {
    basic = false; plainPicture();
    // Ask for a readable picture (for trimming and filters) unless this source has said no lately.
    var ask = (smooth || upscale || tvOn || (trim && Date.now() - load('saidNo', 0) > 6048e5)) && !now.refused[now.url];
    if (ask) video.crossOrigin = 'anonymous'; else video.removeAttribute('crossorigin');
    stuck = 0; newPicture();
    video.src = now.urls[now.url];
    video.play().catch(function () { /* the error event handles failures */ });
  }
  /* Downloads a little from each server at once; the first to finish is the one to stream from. */
  var raced = {};
  function race(part, mine) {
    var known = raced[part.urls[0]], sites = part.copies[0].urls.slice(0, 3), tries = [], over = false;
    if (known || sites.length < 2) { if (known) mine.urls = known; return source(); }
    var timer = setTimeout(function () { finish('', 0); }, 2500), failed = 0;
    sites.forEach(function (url) {
      var x = new XMLHttpRequest(), t0 = Date.now(), first = 0;
      tries.push(x);
      x.open('GET', url); x.responseType = 'arraybuffer'; x.setRequestHeader('Range', 'bytes=0-524287');
      x.onprogress = function (e) { if (!first) first = Date.now(); if (e.loaded > 1200000) x.abort(); };   // server ignored the range
      x.onload = function () {
        if (x.status !== 206 && x.status !== 200) return lost();
        finish(url, x.response.byteLength * 8 / Math.max(20, Date.now() - (first || t0)));
      };
      x.onerror = lost;
      x.send();
    });
    function lost() { if (++failed === sites.length) finish('', 0); }
    function finish(url, kbps) {
      if (over) return;
      over = true; clearTimeout(timer);
      tries.forEach(function (x) { try { x.abort(); } catch (e) { /* done already */ } });
      var order = url ? C.bestOrder(part, url, kbps) : part.urls;
      if (url) raced[part.urls[0]] = order;
      if (mine !== now) return;
      mine.urls = order; source();
    }
  }
  function nextSource() {
    var part = now.item.parts[now.i];
    now.from = Math.max(now.from, now.last || 0);
    if (video.crossOrigin && !now.refused[now.url]) { now.refused[now.url] = true; now.askedNo = true; return source(); }
    if (++now.url < now.urls.length) return source();
    if (!navigator.onLine) return trouble('You are offline. Check your connection, then try again.', [['Try again', again], ['Close', stop]]);
    var acts = [['Try again', again], ['Close', stop]];
    if (Box) acts.splice(1, 0, ['Use Android player', function () { var u = part.urls[0], n = $('nowTitle').textContent; stop(); Box.open(u, n); }]);
    trouble('This video would not start. The Internet Archive may be busy, or this copy may be damaged.', acts);
    function again() { $('trouble').hidden = true; tuningIn(true); now.url = 0; now.refused = {}; source(); }
  }
  video.onloadedmetadata = function () { fit(); if (now && !now.live && now.from && now.from < video.duration - 5) video.currentTime = now.from; subs(); paint(); };
  video.onplaying = function () {
    if (now && !now.shown) { now.shown = performance.now() - (now.asked || performance.now()); var was = now; setTimeout(function () { if (was === now) warmNeighbours(); }, 2000); }
    onPlaying();
  };
  function onPlaying() { run(); if (!$('osd').hidden || video.currentTime < 2) osd('PLAY \u25b6'); fit(); if (now && now.askedNo) { save('saidNo', Date.now()); now.askedNo = false; } tuningIn(false); $('trouble').hidden = true; keepAwake(true); drawButtons(); quiet(false); if (now && now.live) { setState(now.channel, 'up'); if (now.kept !== now.channel) { now.kept = now.channel; drawButtons(); seenChannel(now.channel); } } };
  video.onresize = fit;
  video.addEventListener('pause', function () { if (now && !player.hidden && !video.ended && video.readyState > 1) osd('PAUSE \u275a\u275a', true); });
  var seekFrom = 0; video.addEventListener('seeking', function () { if (now && !now.live && Math.abs(video.currentTime - seekFrom) > 3) osd(video.currentTime < seekFrom ? '\u25c0\u25c0 REW' : 'FF \u25b6\u25b6', true); });
  video.addEventListener('timeupdate', function () { if (!video.seeking) seekFrom = video.currentTime; });
  video.onwaiting = function () { if (!now) return; if (now.shown && video.currentTime > 1) { now.stalls = (now.stalls || 0) + 1; (now.dips = now.dips || []).push(performance.now()); } tuningIn(true); if (video.currentTime > 1 && !video.seeking) ranDry(); };

  /* ---------- Keeping the picture moving ---------- */
  var stuck = 0, lastAt = 0, dry = [], holding = 0;
  function ahead() {
    var b = video.buffered, t = video.currentTime;
    for (var i = 0; i < b.length; i++) if (b.start(i) <= t + 0.3 && b.end(i) >= t) return b.end(i) - t;
    return 0;
  }
  /* Ran out of video. The second time in a minute, drop the quality and store up a cushion before going on:
     one slightly longer wait instead of a stutter every few seconds. */
  function ranDry() {
    dry = dry.filter(function (t) { return Date.now() - t < 60000; }).concat(Date.now());
    if (dry.length < 2 || holding) return;
    if (hls && hls.levels.length > 1) { var lv = hls.currentLevel < 0 ? hls.loadLevel : hls.currentLevel; if (lv > 0) hls.autoLevelCapping = lv - 1; }
    holding = Date.now(); video.playbackRate = 0;
  }
  function letGo() { holding = 0; video.playbackRate = 1; $('spinner').textContent = 'Tuning in'; }
  setInterval(function () {
    if (!now || player.hidden || video.paused || !$('trouble').hidden) { stuck = 0; return; }
    if (holding) {
      var want = now.live ? 6 : 12, have = ahead();
      tuningIn(true); $('spinner').textContent = 'Buffering ' + Math.min(99, Math.round(100 * have / want)) + '%';
      if (have >= want || Date.now() - holding > 15000) { letGo(); if (have > 0.5) tuningIn(false); }
      return;
    }
    if (video.currentTime !== lastAt) { lastAt = video.currentTime; stuck = 0; if (video.readyState > 2 && !$('spinner').hidden) tuningIn(false); return; }
    stuck++;
    if (now.live && hls) {
      if (stuck === 5) { hls.startLoad(); if (hls.liveSyncPosition && hls.liveSyncPosition - video.currentTime > 12) video.currentTime = hls.liveSyncPosition; }
      if (stuck === 14) { stuck = 0; otherAddress(); }
    } else if (!now.live && stuck === (video.readyState ? 15 : 25)) {     // too slow, not refused: carry on from here elsewhere
      now.from = Math.max(now.from, now.last || 0, video.currentTime);
      if (now.url + 1 < now.urls.length) now.url++;
      source();
    }
  }, 1000);
  video.onseeked = function () { tuningIn(false); paintFrame(); };
  video.onpause = function () { keepAwake(false); remember(); if (now) { drawButtons(); if (!video.ended && $('trouble').hidden) quiet(false); } };
  var lastSave = 0;
  video.ontimeupdate = function () {
    paint();
    if (now && !now.live) now.last = video.currentTime;
    if (Date.now() - lastSave > 8000) { lastSave = Date.now(); remember(); }
  };
  video.onended = function () {
    if (!now || now.live) return;
    if (now.i < now.item.parts.length - 1) playItem(now.item, now.i + 1, true);
    else { forget(now.item.id); stop(); }
  };
  video.onerror = function () {
    if (!now || !video.getAttribute('src')) return;
    if (now.live) { if (!hls) liveDown(); } else nextSource();
  };

  var identTimer, heading = 0, START_SHARE = 5;
  var speed = 0;
  function otherAddress() {                                 // same channel, next known address
    if (!now || !now.live) return;
    var list = now.channel.urls || [], at = list.indexOf(now.channel.url), tried = (now.tried || 0) + 1;
    if (tried >= Math.max(2, list.length)) return liveDown();
    if (list.length > 1) now.channel.url = list[(at + 1) % list.length];
    playLive(now.channel, now.rows, tried);
  }
  /* ---------- Quick channel changes ----------
     A channel's list of qualities hardly ever changes, so it is kept for ten minutes, and the next and previous
     channels' lists are fetched while you watch. That also opens their connections early. Only those small lists
     are fetched ahead: never video. */
  var indexes = {}, indexCount = 0;
  function keptIndex(url) { var m = indexes[url]; return m && m.text && Date.now() - m.at < 600000 ? m : null; }
  function keepIndex(url, final, text) {
    if (typeof text !== 'string' || !/#EXT-X-STREAM-INF/.test(text)) return;   // single live lists change every few seconds
    if (!indexes[url] && ++indexCount > 40) { indexes = {}; indexCount = 1; }
    indexes[url] = { text: text, url: final || url, at: Date.now() };
    if (final && final !== url) indexes[final] = indexes[url];
  }
  function warm(c) {
    if (!c || c.web || !c.url || !window.fetch || keptIndex(c.url) || (indexes[c.url] && indexes[c.url].busy)) return;
    indexes[c.url] = { busy: true };
    var ctl = window.AbortController ? new AbortController() : null, timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(c.url, { credentials: 'omit', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.text().then(function (t) { keepIndex(c.url, r.url, t); }) : 0; })
      .catch(function () {}).then(function () { clearTimeout(timer); if (indexes[c.url] && indexes[c.url].busy) delete indexes[c.url]; });
  }
  function warmNeighbours() {
    if (!now || !now.live) return;
    var r = now.rows, i = r.indexOf(now.channel), L = r.length;
    [1, -1].forEach(function (d) {
      for (var n = 1; n < L; n++) { var c = r[((i + d * n) % L + L) % L]; if (!c.web && stateOf(c) !== 'down') { warm(c); break; } }
    });
  }
  var QuickLoader = null;
  try {
    QuickLoader = class extends Hls.DefaultConfig.loader {
      load(context, config, callbacks) {
        var m = context.type === 'manifest' && keptIndex(context.url);
        if (!m) {
          if (context.type === 'manifest') {
            var ok = callbacks.onSuccess;
            callbacks = Object.assign({}, callbacks, { onSuccess: function (res, stats, ctx, net) { keepIndex(ctx.url, res.url, res.data); ok(res, stats, ctx, net); } });
          }
          return super.load(context, config, callbacks);
        }
        var t = performance.now(), st = this.stats || (this.stats = {});
        st.loading = { start: t, first: t, end: t }; st.parsing = st.parsing || { start: 0, end: 0 }; st.buffering = st.buffering || { start: 0, first: 0, end: 0 };
        st.loaded = st.total = m.text.length; st.retry = 0; st.aborted = false; st.chunkCount = 0; st.bwEstimate = 0;
        this.context = context; this.callbacks = callbacks;
        var self = this;
        setTimeout(function () { if (self.callbacks) callbacks.onSuccess({ url: m.url, data: m.text }, st, context, null); }, 0);
      }
      abort() { this.callbacks = null; if (super.abort) super.abort(); }
      destroy() { this.callbacks = null; if (super.destroy) super.destroy(); }
    };
  } catch (e) { QuickLoader = null; }

  function playLive(channel, rows, tried) {
    channel = rows.filter(function (c) { return same(c, channel); })[0] || channel;      // saved copies stand for the channel in the list
    var was = now && now.live ? now.rows.indexOf(now.channel) : -1, to = rows.indexOf(channel);
    if (!heading && was >= 0 && to >= 0 && to !== was) heading = (to < was && !(was === rows.length - 1 && to === 0)) || (was === 0 && to === rows.length - 1) ? -1 : 1;
    remember(); release();
    now = { live: true, tube: tube(channel), channel: channel, rows: rows, tried: tried || 0, asked: performance.now() };
    if (crowd) crowd.watch(channel.group, channel.name);
    stuck = 0; newPicture();
    basic = compare = false; plainPicture(); video.removeAttribute('crossorigin');
    var mine = now, number = rows.indexOf(channel) + 1;
    osd(heading < 0 ? '\u25c0\u25c0 REW' : heading > 0 ? 'FF \u25b6\u25b6' : 'PLAY \u25b6', true); heading = 0;
    $('nowTitle').textContent = shownName(channel); $('nowPart').textContent = channel.group;
    $('seekRow').style.display = 'none';
    $('ident').hidden = false; $('ident').textContent = number + '  ' + shownName(channel);
    clearTimeout(identTimer); identTimer = setTimeout(function () { $('ident').hidden = true; }, 5000);
    openPlayer(); drawButtons();
    if (mine.tube) return startTube(mine);
    if (window.Hls && Hls.isSupported()) {
      var rescued = 0;
      hls = new Hls({
        enableWorker: true, lowLatencyMode: false, startFragPrefetch: true, capLevelToPlayerSize: true,
        liveSyncDurationCount: 5, liveMaxLatencyDurationCount: 14,        // sit a little behind live: about 20 s in hand for drop-outs
        maxBufferLength: 45, maxMaxBufferLength: 90, maxBufferSize: 80000000, backBufferLength: 15, maxBufferHole: 0.8, nudgeMaxRetry: 8,
        abrEwmaDefaultEstimate: Math.round(load('speed', 1500000) / START_SHARE), abrBandWidthFactor: 0.8, abrBandWidthUpFactor: 0.6,   // start low enough for a quick first picture, then climb
        manifestLoadingTimeOut: 12000, manifestLoadingMaxRetry: 2, levelLoadingTimeOut: 12000, levelLoadingMaxRetry: 4,
        fragLoadingTimeOut: 20000, fragLoadingMaxRetry: 6, fragLoadingRetryDelay: 500,
        pLoader: QuickLoader || undefined
      });
      hls.on(Hls.Events.FRAG_BUFFERED, function (e, d) {
        var f = d && d.frag, got = d && d.stats && d.stats.total || d && d.stats && d.stats.loaded;       // what the channel really uses, eased
        if (mine === now && f && f.type === 'main' && got && f.duration > 0.5) { var r = got * 8 / f.duration; mine.gotAt = performance.now(); mine.rate = mine.rate ? mine.rate * 0.7 + r * 0.3 : r; }
        if (mine === now && hls && hls.bandwidthEstimate > 1e5) speed = Math.round(hls.bandwidthEstimate); });
      hls.on(Hls.Events.MANIFEST_PARSED, function () { video.play().catch(function () {}); });
      hls.on(Hls.Events.ERROR, function (e, d) {
        if (!d.fatal || mine !== now) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && rescued++ < 2) return hls.recoverMediaError();
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && video.currentTime > 0 && rescued++ < 3) return hls.startLoad();
        otherAddress();
      });
      hls.subtitleDisplay = false;                             // shown in the app's own style instead
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, function () { if (mine === now) { pickOwn(); drawButtons(); } });
      ears.attach(hls, Hls);
      hls.loadSource(channel.url); hls.attachMedia(video);
    } else { video.src = channel.url; video.play().catch(function () {}); }
  }
  /* ---------- YouTube's embedded player, for channels that stream there ---------- */
  var frame = null, frameTimer = 0, tubeState = -1, tubeResume = false;
  function tubeSay(what) { if (frame) frame.contentWindow.postMessage({ rewind: what }, '*'); }
  function closeTube() { clearTimeout(frameTimer); if (frame) frame.remove(); frame = null; tubeState = -1; tubeResume = false; player.classList.remove('tube'); }
  function tubePage(c) { stop(); openWeb(c); }                    // some broadcasters don't allow the embedded player: use the full page
  function startTube(mine) {
    var c = mine.channel, name = shownName(c);
    lookup(c).then(function (d) {
      if (mine !== now) return;
      if (d.known) { setState(c, d.live ? 'up' : 'rest'); if (c.paint) c.paint(); }
      if (d.known && !d.live) {
        var when = d.start * 1000 > Date.now() ? new Date(d.start * 1000) : null;
        return trouble(name + ' isn\'t live right now.' + (when ? ' Its next broadcast is on ' + when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' at ' + when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '.' : ''),
          [['Next channel', function () { zap(1); }], ['Try again', function () { playLive(c, now.rows); }], ['Recent videos', function () { stop(); openWeb({ web: c.web.replace(/\/live$/, '/videos'), name: c.name, group: c.group }); }], ['Close', stop]]);
      }
      var id = C.tubeId(c.web);
      if (d.known ? !d.embed : !id) return tubePage(c);
      frame = el('iframe'); frame.id = 'tube'; frame.title = name; frame.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
      frame.src = (Box ? C.TUBE_PAGE : 'player.html') + (d.known ? '#v=' + d.id : '#c=' + id);
      $('tap').parentNode.insertBefore(frame, $('tap').nextSibling); mine.frame = true;
      frameTimer = setTimeout(function () { if (mine === now) tubePage(c); }, 25000);
    });
  }
  window.addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data || !now || !now.tube) return;
    if (e.data.tube === 'ready') {                              // from here on nothing may cover YouTube's player
      clearTimeout(frameTimer); now.shown = performance.now() - now.asked; tuningIn(false); player.classList.add('tube'); quiet(false);
    } else if (e.data.tube === 'error') tubePage(now.channel);
    else if (e.data.tube === 'state') { tubeState = e.data.state; if (tubeState === 1 || tubeState === 2) keepAwake(tubeState === 1); }
  });
  /* A tap on the embedded player goes to YouTube, so notice it by the focus moving there, and show the channel buttons too. */
  window.addEventListener('blur', function () { setTimeout(function () { if (frame && document.activeElement === frame) { frame.blur(); window.focus(); quiet(false); } }, 0); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && tubeResume) { tubeResume = false; tubeSay('play'); } });
  function liveDown() {
    if (!now || !now.live) return;
    var c = now.channel; setState(c, 'down'); if (c.paint) c.paint();
    if (hls) { hls.destroy(); hls = null; }
    var acts = [['Next channel', function () { zap(1); }], ['Try again', function () { playLive(c, now.rows); }]];
    if (Box) acts.push(['Use Android player', function () { stop(); Box.open(c.url, c.name); }]);
    acts.push(['Close', stop]);
    trouble(c.name + ' is not coming through. It may be off air or blocked in your country.', acts);
  }
  var lastZap = 0, zapTimer = 0;
  function zap(step) {
    if (!now || !now.live) return;
    var r = now.rows, i = r.indexOf(now.channel);
    for (var n = 0; n < r.length; n++) {                          // skip channels already known to be off air
      i = (i + step + r.length) % r.length;
      if (here(r[i]) && stateOf(r[i]) !== 'down' && stateOf(r[i]) !== 'rest') break;
    }
    /* Flicking through quickly: show the channel number at once, but only start loading when the presses stop,
       so channels passed on the way cost no data. */
    var t = Date.now(), quick = t - lastZap < 450; lastZap = t; clearTimeout(zapTimer);
    if (!quick) return playLive(r[i], r);
    heading = step > 0 ? 1 : -1;
    release(); now.channel = r[i]; $('nowTitle').textContent = r[i].name; tuningIn(true);
    $('ident').hidden = false; $('ident').textContent = (i + 1) + '  ' + r[i].name; clearTimeout(identTimer);
    zapTimer = setTimeout(function () { if (now && now.channel === r[i]) playLive(r[i], r); }, 300);
  }

  $('tap').onclick = function () { quiet(!player.classList.contains('quiet')); };
  (function () {
    var s = $('seek'), drag = false;
    function at(e) { var r = s.getBoundingClientRect(); if (isFinite(video.duration)) { seekTo = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * video.duration; paint(); } }
    s.style.touchAction = 'none';
    s.onpointerdown = function (e) { drag = true; s.setPointerCapture(e.pointerId); at(e); clearTimeout(hideTimer); };
    s.onpointermove = function (e) { if (drag) at(e); };
    s.onpointerup = s.onpointercancel = function () { if (!drag) return; drag = false; if (seekTo != null) { video.currentTime = seekTo; seekTo = null; } quiet(false); };
  })();

  /* ---------- Remote control ---------- */
  var DIRS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function layer() { return player.hidden ? $('browse') : ($('trouble').hidden ? $('controls') : $('trouble')); }
  function move(dir) {
    var root = layer(), from = document.activeElement, inside = root.contains(from) && from !== document.body;
    var all = [].filter.call(root.querySelectorAll('button,input'), function (n) { return n.offsetParent; });
    if (!inside) { var f = root.querySelector('.solid') || all[0]; if (root === $('browse')) f = main.querySelector('button,input') || f; if (f) f.focus(); return; }
    var a = from.getBoundingClientRect(), best = null, bestScore = 1e9;
    all.forEach(function (n) {
      if (n === from) return;
      var b = n.getBoundingClientRect(), main1, cross;
      if (dir[0]) {
        main1 = dir[0] > 0 ? b.left - a.left : a.right - b.right;
        cross = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
        if (main1 < 4 || cross > 0) return;                       // left and right stay on the same line
        main1 = dir[0] > 0 ? b.left - a.right : a.left - b.right;
      } else {
        main1 = dir[1] > 0 ? b.top - a.top : a.bottom - b.bottom;
        if (main1 < 4 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) / 2) return;
        main1 = dir[1] > 0 ? b.top - a.bottom : a.top - b.bottom;
        cross = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right)) + Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2) / 20;
      }
      var score = Math.max(0, main1) * (dir[1] ? 3 : 1) + cross;
      if (score < bestScore) { best = n; bestScore = score; }
    });
    if (best) { best.focus({ preventScroll: true }); best.scrollIntoView({ block: best.closest('.strip') ? 'center' : 'nearest', inline: 'center', behavior: 'smooth' }); }
  }
  function key(e) {
    var k = e.key, dir = DIRS[k];
    if (dir || k === 'Enter') withKeys(true);
    if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') { e.preventDefault(); back(); return; }
    if (!player.hidden) {
      if (k === 'MediaPlayPause' || k === ' ') { e.preventDefault(); toggle(); return; }
      if (k === 'MediaFastForward') return nudge(30);
      if (k === 'MediaRewind') return nudge(-10);
      if (/^\d$/.test(k) && now && now.live) return digit(k);
      if (k === 'ChannelUp' || k === 'PageUp') return zap(1);
      if (k === 'ChannelDown' || k === 'PageDown') return zap(-1);
      if ($('trouble').hidden && player.classList.contains('quiet') && (dir || k === 'Enter')) {
        e.preventDefault();
        if (now && now.live && dir && dir[1]) return zap(-dir[1]);
        quiet(false); focusPlay(); return;
      }
      if (dir) {
        e.preventDefault(); quiet($('trouble').hidden ? false : true);
        if (document.activeElement === $('seek') && dir[0]) return nudge(dir[0] * 15);
        return move(dir);
      }
      return;
    }
    if (dir) {
      var typing = document.activeElement && document.activeElement.tagName === 'INPUT';
      if (typing && dir[0]) return;
      e.preventDefault(); move(dir);
    }
  }
  document.addEventListener('keydown', key);
  document.addEventListener('pointerdown', function () { withKeys(false); }, true);
  function withKeys(on) { usingKeys = on; document.body.classList.toggle('keys', on); }
  withKeys(!(window.matchMedia && matchMedia('(any-pointer: coarse)').matches));     // no touchscreen: assume a remote
  window.dialbackKey = function (k) { key({ key: k, preventDefault: function () {} }); };
  window.dialbackPause = function () { if (air) { airGain.gain.value = 0; air.suspend(); } if (frame && tubeState === 1) { tubeResume = true; tubeSay('pause'); } if (now) { remember(); video.pause(); } };

  document.querySelectorAll('nav button').forEach(function (b) {
    b.dataset.key = 'nav/' + b.dataset.go;
    b.onclick = function () { show(b.dataset.go, null, { root: true }); };
  });
  $('online').onclick = function () { channels().then(function (g) { if (popular(g).length) liveGroup = POPULAR; show('live', null, { root: true }); }); };
  if (window.Crowd) crowd = window.Crowd.start({ load: load, save: save, changed: function (c) { crowd = c; crowdChanged(); }, busy: function () { return !!now && (!video.paused || !!now.frame); } });
  show('decades', null, { root: true });
  appReady = performance.now();
  var on = main.querySelector('.dial .on'); if (on) on.focus({ preventScroll: true });
})();
