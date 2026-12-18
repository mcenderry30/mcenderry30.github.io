/* Fits the picture to the screen. Works out the size, trims black edges that are part of the recording,
   and fills anything left over with a soft glow from the picture, so no black shows. */
(function (root) {
  'use strict';
  var MODES = ['best', 'zoom', 'stretch', 'original'];
  var NAMES = { best: 'Best fit', zoom: 'Zoom', stretch: 'Stretch', original: 'Original' };
  var NONE = { l: 0, t: 0, r: 0, b: 0 };

  /* sw,sh: screen. vw,vh: video. cut: the black edges to lose, as fractions of the video.
     Returns the box to give the whole video so that the part worth seeing lands in the middle of the screen. */
  function place(sw, sh, vw, vh, mode, cut) {
    cut = cut || NONE;
    var kx = 1 - cut.l - cut.r, ky = 1 - cut.t - cut.b, a = vw * kx / (vh * ky), s = sw / sh, wide = a > s, need = wide ? a / s : s / a, W, H;
    if (mode === 'stretch') { W = sw; H = sh; }
    else if (mode === 'zoom') { W = wide ? sw * need : sw; H = wide ? sh : sh * need; }
    else if (mode === 'best' && need <= 1.75) {           // full screen: a stretch too small to notice, then crop the rest
      var crop = need / Math.min(1.15, need);
      W = wide ? sw * crop : sw; H = wide ? sh : sh * crop;
    } else {
      W = wide ? sw : sh * a; H = wide ? sw / a : sh;
      if (mode === 'best') { if (wide) { W *= 1.3; H *= 1.43; } else { W *= 1.43; H *= 1.3; } }
    }
    var full = W >= sw - 1 && H >= sh - 1;
    if (full && mode === 'original') { W += 3; H += 3; } else if (full) { W *= 1.012; H *= 1.012; }   // a hair past the glass, as old sets did: hides ragged edges and 1-2 px lines
    var w = W / kx, h = H / ky;
    return { left: (sw - W) / 2 - cut.l * w, top: (sh - H) / 2 - cut.t * h, width: w, height: h, full: full };
  }

  /* Reads black bars or lines off one small frame. Null when the scene is too dark to judge. */
  function edges(px, w, h) {
    function luma(x, y) { var i = (y * w + x) * 4; return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; }
    var sum = 0, n = 0, x, y;
    for (y = h * 0.25 | 0; y < h * 0.75; y += 3) for (x = w * 0.25 | 0; x < w * 0.75; x += 3) { sum += luma(x, y); n++; }
    if (sum / n < 30) return null;
    function dark(len, at) { var bad = 0; for (var i = 0; i < len; i++) if (at(i) > 26) bad++; return bad <= len * 0.015; }
    function run(max, test) { var i = 0; while (i < max && test(i)) i++; return i; }
    var mx = Math.floor(w * 0.2), my = Math.floor(h * 0.2);
    return {
      l: run(mx, function (i) { return dark(h, function (j) { return luma(i, j); }); }) / w,
      r: run(mx, function (i) { return dark(h, function (j) { return luma(w - 1 - i, j); }); }) / w,
      t: run(my, function (i) { return dark(w, function (j) { return luma(j, i); }); }) / h,
      b: run(my, function (i) { return dark(w, function (j) { return luma(j, h - 1 - i); }); }) / h
    };
  }
  /* Bars count only if every recent look agrees; the smallest reading wins, so picture is never cut by mistake. */
  function agree(looks) {
    var out = {};
    ['l', 't', 'r', 'b'].forEach(function (k) {
      var least = Math.min.apply(null, looks.map(function (e) { return e[k]; }));
      out[k] = least > 0 ? least + 0.004 : 0;
    });
    return out;
  }
  var api = { MODES: MODES, NAMES: NAMES, NONE: NONE, place: place, edges: edges, agree: agree };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Screen2 = api;
})(this);
