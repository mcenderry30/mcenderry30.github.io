/* Who else is watching. Each device checks in once a minute under a random number: no name, no address, no history.
   The counts live in a small Firebase database whose address is published in live.json on the app's web page, so it can be
   switched on, moved or switched off without a new version of the app. With no address, nothing is sent and nothing is shown. */
(function (root) {
  'use strict';
  var WHERE = 'https://mcenderry30.github.io/rewind-tv/live.json';
  var BEAT = 60000, GONE = 150000, WEEK = 7, COUNTS_AFTER = 30000, REFRESH = 600000;
  var SAFE = /^https:\/\/[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)\/?$/;

  /* A short code for a channel: two 32-bit FNV hashes of country and name. */
  function code(group, name) {
    var s = group + '|' + name, a = 0x811c9dc5, b = 0x1000193;
    for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ (c + i), 0x01000193); }
    return 'c' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  function day(ms) { return new Date(ms).toISOString().slice(0, 10).replace(/-/g, ''); }
  /* People checked in lately: how many, and how many on each channel. */
  function tallyNow(found, time) {
    var out = { online: 0, on: {} };
    Object.keys(found || {}).forEach(function (id) {
      var p = found[id]; if (!p || typeof p.t !== 'number' || time - p.t > GONE) return;
      out.online++; if (p.c) out.on[p.c] = (out.on[p.c] || 0) + 1;
    });
    return out;
  }
  function tallyWeek(days) {
    var out = {};
    Object.keys(days || {}).forEach(function (d) { Object.keys(days[d] || {}).forEach(function (c) { var n = days[d][c]; if (typeof n === 'number') out[c] = (out[c] || 0) + n; }); });
    return out;
  }
  function rank(week, on) {
    var all = {}; Object.keys(week).concat(Object.keys(on)).forEach(function (c) { all[c] = 1; });
    return Object.keys(all).sort(function (a, b) { return ((week[b] || 0) + 2 * (on[b] || 0)) - ((week[a] || 0) + 2 * (on[a] || 0)) || (a < b ? -1 : 1); });
  }

  /* o: load, save (small storage), changed (called when the numbers move), busy (is something playing?) */
  function start(o) {
    var db = '', shift = 0, watching = '', timer = null, wait = null, weekAt = 0, share = o.load('crowd.share', true), me = o.load('crowd.me', '');
    var c = { on: false, online: 0, now: {}, week: {}, top: [], code: code };
    function web(path, how, body) {
      return fetch(db + path, { method: how || 'GET', body: body, cache: 'no-store', keepalive: how === 'DELETE' || how === 'PUT' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    }
    function id() {
      if (!me) { var n = new Uint8Array(12); crypto.getRandomValues(n); me = Array.prototype.map.call(n, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); o.save('crowd.me', me); }
      return me;
    }
    function away() { return document.hidden && !o.busy(); }
    function beat() {
      clearTimeout(timer); if (!db) return;
      timer = setTimeout(beat, BEAT + Math.random() * 5000);
      if (away()) return;
      var sent = share ? web('/now/' + id() + '.json', 'PUT', JSON.stringify({ c: watching, t: { '.sv': 'timestamp' } })).then(function (p) { shift = p.t - Date.now(); }, function () {}) : Promise.resolve();
      sent.then(function () { return web('/now.json?orderBy=%22t%22&startAt=' + (Date.now() + shift - GONE)); }).then(function (found) {
        var n = tallyNow(found, Date.now() + shift); c.online = n.online; c.now = n.on; c.on = true;
        if (Date.now() - weekAt < REFRESH) return;
        return web('/plays.json?orderBy=%22$key%22&startAt=%22' + day(Date.now() + shift - (WEEK - 1) * 864e5) + '%22').then(function (d) { c.week = tallyWeek(d); weekAt = Date.now(); });
      }).then(function () { c.top = rank(c.week, c.now); o.changed(c); }, function () {
        if (c.on) { c.on = false; o.changed(c); }          // no answer: show nothing rather than an old number
      });
    }
    function soon() { clearTimeout(timer); timer = setTimeout(beat, 1500); }
    function leave() { if (db && me && share) web('/now/' + me + '.json', 'DELETE').catch(function () {}); }
    /* A channel counts once a day per device, after half a minute of watching. */
    function count(k) {
      var today = day(Date.now() + shift), done = o.load('crowd.done', {});
      if (done.d !== today) done = { d: today, c: [] };
      if (done.c.indexOf(k) >= 0) return;
      done.c.push(k); o.save('crowd.done', done);
      web('/plays/' + today + '/' + k + '.json', 'PUT', '{".sv":{"increment":1}}').then(function () { c.week[k] = (c.week[k] || 0) + 1; }, function () {});
    }
    c.watch = function (group, name, atOnce) {
      var k = code(group, name); if (k === watching && !atOnce) return;
      watching = k; clearTimeout(wait);
      if (!db || !share) return;
      if (atOnce) { beat(); count(k); } else { soon(); wait = setTimeout(function () { if (watching === k) count(k); }, COUNTS_AFTER); }
    };
    c.idle = function () { if (!watching) return; watching = ''; clearTimeout(wait); if (db) soon(); };
    c.sharing = function () { return share; };
    c.setSharing = function (v) { if (!v) leave(); share = v; o.save('crowd.share', v); if (db) beat(); };
    c.ready = function () { return !!db; };
    document.addEventListener('visibilitychange', function () { if (!db) return; if (away()) { if (!watching) leave(); } else soon(); });
    function open(a) { a = String(a || ''); if (!SAFE.test(a)) { if (db) { leave(); db = ''; c.on = false; clearTimeout(timer); o.changed(c); } return; } db = a.replace(/\/$/, ''); beat(); }
    fetch(WHERE, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); }).then(function (j) { o.save('crowd.db', j.db || ''); open(j.db); }, function () { open(o.load('crowd.db', '')); });
    return c;
  }
  var api = { start: start, code: code, day: day, tallyNow: tallyNow, tallyWeek: tallyWeek, rank: rank, SAFE: SAFE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Crowd = api;
})(this);
