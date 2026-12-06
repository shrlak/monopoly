/* 약속의 땅 — FX v3 ("Sunlit Galilee"): board-game animations and synthesized sound.
 * Vanilla JS, no dependencies, no audio files. Exposes window.FX (see CONTRACT.md and DESIGN.md "UI ↔ FX, v3").
 * Every public function returns a Promise that always resolves (never rejects, never hangs),
 * even when elements are missing. Motion uses transform/opacity only (rAF or Web Animations).
 * v3 board: tokens move in board units on the tilted .pl-board plane (cfg.squareCenter); when the v3 cfg
 * fields are missing, token moves fall back to the v2 screen-rect path (cfg.squareRect).
 */
(function () {
  "use strict";
  var W = window;
  var DOC = document;
  var SCRIPT = DOC.currentScript;

  // ---------------------------------------------------------------- basics
  var ASSET_BASE = (function () {
    try { return new URL("../assets/", (SCRIPT && SCRIPT.src) || W.location.href).href; }
    catch (e) { return "./assets/"; }
  })();
  function asset(p) { return ASSET_BASE + p; }

  var CFG_KEYS = ["root", "boardEl", "squareRect", "tokenEl", "cashEl", "potEl", "supplyEl",
    // v3
    "plane", "boardPx", "squareCenter", "standEl", "tilt", "onHop", "rollButton", "deckEl"];
  var cfg = {};
  CFG_KEYS.forEach(function (k) { cfg[k] = null; });

  var reducedOverride = null;
  var mq = null;
  try { mq = W.matchMedia ? W.matchMedia("(prefers-reduced-motion: reduce)") : null; } catch (e) { mq = null; }
  function reduced() { return reducedOverride != null ? reducedOverride : !!(mq && mq.matches); }
  function hidden() { return DOC.hidden === true; }
  function still() { return reduced() || hidden(); }

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rand = function (a, b) { return a + Math.random() * (b - a); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); }); };
  function warn(e) { try { if (W.console) console.warn("[FX]", e); } catch (_) { /* ignore */ } }

  var ease = {
    linear: function (t) { return t; },
    outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    outQuart: function (t) { return 1 - Math.pow(1 - t, 4); },
    inCubic: function (t) { return t * t * t; },
    inQuad: function (t) { return t * t; },
    inOutSine: function (t) { return -(Math.cos(Math.PI * t) - 1) / 2; },
    inOutCubic: function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
    outBack: function (t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    outBounce: function (t) {
      var n1 = 7.5625, d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
      if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
      t -= 2.625 / d1; return n1 * t * t + 0.984375;
    },
  };
  var EASE_SPRING = "cubic-bezier(.34,1.56,.64,1)";
  var EASE_OUT = "cubic-bezier(.22,1,.36,1)";

  // palette (DESIGN.md v3)
  var C = {
    ink: "#14213d", ink2: "#4f5d78", ink3: "#8a96ad", sea: "#16c2b4", sand: "#fff7e8", sandEdge: "#e9d3ae",
    cta: "#ffc93c", ctaEdge: "#f29100", go: "#2bc66f", goEdge: "#1c9551", blue: "#2f7cf6", red: "#ff5a5f",
    coin: "#ffd34d", coinEdge: "#d99a00", coral: "#ff8a65", pink: "#ff5f7e", indigo: "#5b7cfa", violet: "#7b5bf5",
    sky: "#4bb8f5", olive: "#7cb342",
  };

  // rAF tween. step(t in [0,1], elapsedMs). Always resolves; a timer finishes it if frames stop.
  function tween(ms, step) {
    return new Promise(function (resolve) {
      var done = false, start = null, guard = null;
      function finish() {
        if (done) return; done = true;
        if (guard) clearTimeout(guard);
        try { step(1, ms); } catch (e) { warn(e); }
        resolve();
      }
      if (!(ms > 0) || hidden() || typeof W.requestAnimationFrame !== "function") { finish(); return; }
      guard = setTimeout(finish, ms + 600);
      function frame(now) {
        if (done) return;
        if (start == null) start = now;
        var el = now - start, t = Math.min(1, el / ms);
        try { step(t, el); } catch (e) { warn(e); done = true; clearTimeout(guard); resolve(); return; }
        if (t < 1) W.requestAnimationFrame(frame);
        else { done = true; clearTimeout(guard); resolve(); }
      }
      W.requestAnimationFrame(frame);
    });
  }

  // Web Animations helper. Always resolves.
  function anim(el, frames, opts) {
    return new Promise(function (resolve) {
      var a = null, t = null;
      try {
        if (!el || typeof el.animate !== "function" || hidden()) { resolve(); return; }
        a = el.animate(frames, opts);
      } catch (e) { warn(e); resolve(); return; }
      var total = (opts.duration || 0) + (opts.delay || 0) + 400;
      t = setTimeout(resolve, total);
      a.onfinish = function () { clearTimeout(t); resolve(); };
      a.oncancel = a.onfinish;
    });
  }

  var layerEl = null;
  function layer() {
    if (layerEl && layerEl.isConnected) return layerEl;
    layerEl = DOC.createElement("div");
    layerEl.className = "fx-layer";
    layerEl.setAttribute("aria-hidden", "true");
    (DOC.body || DOC.documentElement).appendChild(layerEl);
    return layerEl;
  }
  function mk(tag, cls, parent) {
    var e = DOC.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }
  function rm(e) { try { if (e && e.parentNode) e.parentNode.removeChild(e); } catch (_) { /* ignore */ } }
  function px(v) { return (Math.round(v * 100) / 100) + "px"; }
  function f3(v) { return (Math.round(v * 1000) / 1000).toString(); }

  function rectOf(el) {
    try {
      if (!el || typeof el.getBoundingClientRect !== "function") return null;
      var r = el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      return r;
    } catch (e) { return null; }
  }
  function call(fn, a, b) { try { return typeof fn === "function" ? fn(a, b) : null; } catch (e) { warn(e); return null; } }
  function sqRect(i) {
    var r = call(cfg.squareRect, i);
    if (r && isFinite(r.left) && isFinite(r.top) && (r.width || r.height)) return r;
    return null;
  }
  function centre(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function vw() { return W.innerWidth || 375; }
  function vh() { return W.innerHeight || 667; }
  function viewRect() { var w = vw(), h = vh(); return { left: 0, top: 0, width: w, height: h, right: w, bottom: h }; }
  function boardRect() { return rectOf(cfg.boardEl) || rectOf(cfg.root) || viewRect(); }
  // centre of the part of the board that is on screen (the camera may be zoomed in)
  function boardCentre() {
    var br = boardRect(), w = vw(), h = vh();
    var l = Math.max(0, br.left), t = Math.max(0, br.top), r = Math.min(w, br.left + br.width), b = Math.min(h, br.top + br.height);
    if (r - l > 60 && b - t > 60) return { x: (l + r) / 2, y: (t + b) / 2 };
    return { x: w / 2, y: h * 0.45 };
  }
  function squares() { return (W.BOARD && Array.isArray(W.BOARD.SQUARES)) ? W.BOARD.SQUARES : null; }
  function indexOfType(type, dflt) {
    var S = squares();
    if (S) for (var i = 0; i < S.length; i++) if (S[i] && S[i].type === type) return i;
    return dflt;
  }
  function wildIndex() {
    var B = W.BOARD;
    if (B && typeof B.WILDERNESS === "number") return B.WILDERNESS;
    return indexOfType("wilderness", -1); // unknown: never guess an index
  }
  function startIndex() { return indexOfType("start", 0); }
  function curShort() { return (W.BOARD && W.BOARD.CURRENCY && W.BOARD.CURRENCY.short) || (W.THEME && W.THEME.moneyShort) || "T"; }
  function term(k, d) { return (W.THEME && W.THEME.terms && W.THEME.terms[k]) || d; }
  function fmtNum(v) { return Math.round(v).toLocaleString("en-US"); }

  // Wrap a public effect: never throws, never rejects, never waits longer than maxMs.
  function safe(fn, maxMs) {
    return function () {
      var p;
      try { p = Promise.resolve(fn.apply(null, arguments)); } catch (e) { warn(e); p = Promise.resolve(); }
      p = p.catch(warn);
      return Promise.race([p, sleep(maxMs)]).then(function () { return undefined; });
    };
  }

  function vibrate(ms) { try { if (S.on && W.navigator && navigator.vibrate) navigator.vibrate(ms); } catch (_) { /* ignore */ } }

  // optional art (ART agent); CSS fallbacks are used until/unless the image loads
  var IMG = {};
  function preload(key, path) {
    if (IMG[key]) return;
    var rec = IMG[key] = { ok: false, src: asset(path) };
    try {
      var im = new Image();
      im.onload = function () { rec.ok = true; };
      im.onerror = function () { rec.ok = false; };
      im.src = rec.src;
    } catch (e) { /* ignore */ }
  }
  function imgOk(key) { return !!(IMG[key] && IMG[key].ok); }

  // ---------------------------------------------------------------- sound (WebAudio synth, bright and toy-like)
  var S = { on: false, ctx: null, out: null, noise: null, lastCoin: 0 };
  try { S.on = W.localStorage && localStorage.getItem("pl.sound") === "1"; } catch (e) { S.on = false; }

  function ensureCtx() {
    if (S.ctx) return S.ctx;
    var AC = W.AudioContext || W.webkitAudioContext;
    if (!AC) return null;
    try {
      var c = new AC();
      var comp = c.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 16; comp.ratio.value = 4;
      var master = c.createGain(); master.gain.value = 0.62;
      master.connect(comp); comp.connect(c.destination);
      var len = Math.floor(c.sampleRate * 2), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      S.ctx = c; S.out = master; S.noise = buf;
    } catch (e) { warn(e); S.ctx = null; }
    return S.ctx;
  }
  function unlock() {
    if (!S.on) return;
    var c = ensureCtx();
    if (!c) return;
    try {
      if (c.state !== "running") c.resume().catch(function () {});
      if (!S.primed) {
        var b = c.createBuffer(1, 1, 22050), src = c.createBufferSource();
        src.buffer = b; src.connect(c.destination); src.start(0); S.primed = true;
      }
    } catch (e) { /* ignore */ }
  }
  ["pointerdown", "touchend", "keydown", "click"].forEach(function (ev) {
    try { DOC.addEventListener(ev, unlock, { capture: true, passive: true }); } catch (e) { /* ignore */ }
  });
  try { DOC.addEventListener("visibilitychange", function () { if (!hidden()) unlock(); }); } catch (e) { /* ignore */ }

  function ready() {
    if (!S.on) return null;
    var c = ensureCtx();
    if (!c) return null;
    if (c.state !== "running") { try { c.resume().catch(function () {}); } catch (e) { /* ignore */ } return null; }
    return c;
  }
  function envelope(g, t0, a, d, peak) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function tone(o) {
    var c = S.ctx, t0 = c.currentTime + (o.t || 0), a = o.a || 0.004, d = o.d || 0.2;
    var osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f || 440, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + a + (o.glide || d));
    if (o.detune) osc.detune.value = o.detune;
    envelope(g, t0, a, d, o.v || 0.2);
    osc.connect(g); g.connect(S.out);
    osc.start(t0); osc.stop(t0 + a + d + 0.05);
  }
  function noise(o) {
    var c = S.ctx, t0 = c.currentTime + (o.t || 0), a = o.a || 0.002, d = o.d || 0.1;
    var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = S.noise;
    f.type = o.type || "bandpass";
    f.frequency.setValueAtTime(o.f || 2000, t0);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t0 + a + d);
    f.Q.value = o.q == null ? 1 : o.q;
    envelope(g, t0, a, d, o.v || 0.2);
    src.connect(f); f.connect(g); g.connect(S.out);
    src.start(t0, Math.random() * 0.8); src.stop(t0 + a + d + 0.05);
  }
  // C major pentatonic, bright register: playful, never dissonant
  var PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1567.98, 1760];

  var SOUNDS = {
    rattle: function () { // plastic dice clicking in the hand
      for (var i = 0; i < 8; i++) {
        var t = i * 0.028 + rand(0, 0.01);
        noise({ t: t, d: 0.018, v: rand(0.08, 0.15), f: rand(3200, 5200), q: 4 });
        if (i % 2) tone({ t: t, type: "triangle", f: rand(1400, 1900), d: 0.025, v: 0.03 });
      }
    },
    hit: function (o) { // a plastic die clacks on the board
      var v = clamp((o && o.v) || 0.7, 0.05, 1);
      noise({ d: 0.03, v: 0.3 * v, f: rand(2800, 3800), q: 2.2 });
      tone({ type: "triangle", f: rand(420, 520), f2: 240, d: 0.06, v: 0.22 * v });
      tone({ type: "sine", f: rand(1900, 2300), d: 0.04, v: 0.05 * v, t: 0.004 });
      noise({ t: 0.01, d: 0.05, v: 0.1 * v, type: "lowpass", f: 900, q: 0.8 });
    },
    dice: function () {
      SOUNDS.rattle();
      SOUNDS_AT(0.55, function () { SOUNDS.hit({ v: 0.9 }); });
      SOUNDS_AT(0.85, function () { SOUNDS.hit({ v: 0.45 }); });
      SOUNDS_AT(1.0, function () { SOUNDS.hit({ v: 0.2 }); });
    },
    step: function (o) { // a toy figure taps the board: wooden tick + soft pitched boop climbing along the walk
      var k = (o && o.k) || 0;
      var f = PENTA[k % 6];
      tone({ type: "triangle", f: f, f2: f * 0.82, d: 0.07, v: 0.09 });
      noise({ d: 0.018, v: 0.07, f: 2600, q: 2.5 });
    },
    thud: function () { // final landing: soft wooden thock
      tone({ type: "sine", f: 260, f2: 120, d: 0.14, v: 0.28 });
      tone({ type: "triangle", f: 784, f2: 660, d: 0.08, v: 0.05, t: 0.005 });
      noise({ d: 0.05, v: 0.08, type: "lowpass", f: 1100, q: 0.7 });
    },
    coin: function () { // bright two-note chime
      var k = rand(0.97, 1.04);
      tone({ type: "square", f: 1975.5 * k, d: 0.07, v: 0.025 });
      tone({ f: 1975.5 * k, d: 0.09, v: 0.06 });
      tone({ f: 2637 * k, d: 0.32, v: 0.06, t: 0.065 });
      tone({ f: 5274 * k, d: 0.12, v: 0.012, t: 0.067 });
    },
    card: function () { // whoosh
      noise({ a: 0.08, d: 0.22, v: 0.16, f: 600, f2: 3600, q: 0.9 });
    },
    flip: function () { // paper flick
      noise({ d: 0.03, v: 0.18, type: "highpass", f: 3000, q: 0.7 });
      tone({ type: "triangle", f: 1200, f2: 1800, d: 0.06, v: 0.05 });
    },
    reveal: function () { // card face shown: sparkly up-chime
      [0, 0.06, 0.12].forEach(function (t, i) { tone({ f: PENTA[5 + i * 2], t: t, d: 0.3, v: 0.045 }); });
    },
    build: function () { // pop + bouncy thump
      tone({ f: 620, f2: 180, d: 0.09, v: 0.22, glide: 0.06 });
      tone({ type: "triangle", f: 150, f2: 70, d: 0.18, v: 0.3, t: 0.02 });
      noise({ t: 0.02, d: 0.1, v: 0.1, type: "lowpass", f: 700, q: 0.6 });
      tone({ f: 1318.5, d: 0.18, v: 0.04, t: 0.09 });
    },
    stamp: function () { // flag plants: pop + little bell
      tone({ f: 880, f2: 330, d: 0.07, v: 0.18, glide: 0.05 });
      noise({ d: 0.04, v: 0.12, f: 1800, q: 1.4 });
      tone({ f: 1567.98, d: 0.35, v: 0.05, t: 0.06 });
      tone({ f: 2093, d: 0.3, v: 0.03, t: 0.1 });
    },
    chime: function () { // turn start
      tone({ type: "triangle", f: 783.99, d: 0.22, v: 0.08 });
      tone({ type: "triangle", f: 1174.66, d: 0.4, v: 0.07, t: 0.09 });
    },
    good: function () {
      [659.25, 783.99, 1046.5].forEach(function (f, i) { tone({ type: "triangle", f: f, d: i === 2 ? 0.5 : 0.18, v: 0.075, t: i * 0.075 }); });
      tone({ f: 2093, d: 0.4, v: 0.02, t: 0.15 });
    },
    bad: function () { // gentle "uh-oh", never harsh
      tone({ type: "triangle", f: 587.33, f2: 554, d: 0.18, v: 0.08 });
      tone({ type: "triangle", f: 440, f2: 392, d: 0.4, v: 0.08, t: 0.16 });
    },
    swoop: function () {
      noise({ a: 0.12, d: 0.45, v: 0.16, f: 2600, f2: 300, q: 0.9 });
      tone({ type: "triangle", f: 880, f2: 220, d: 0.5, v: 0.06 });
    },
    splash: function () {
      noise({ a: 0.01, d: 0.35, v: 0.2, f: 1400, f2: 400, q: 0.6 });
      tone({ f: 520, f2: 140, d: 0.25, v: 0.1 });
      [0.08, 0.14, 0.2].forEach(function (t) { tone({ f: rand(1200, 2000), f2: rand(2400, 3200), d: 0.05, v: 0.03, t: t }); });
    },
    sparkle: function () {
      [0, 0.06, 0.12, 0.18].forEach(function (t, i) { tone({ f: PENTA[6 + i], d: 0.22, v: 0.035, t: t }); });
    },
    grace: function () { // warm rising bells with a shimmer
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
        tone({ f: f, t: i * 0.12, a: 0.02, d: 1.3 - i * 0.12, v: 0.05 });
        tone({ f: f * 2.01, t: i * 0.12 + 0.005, a: 0.01, d: 0.45, v: 0.013 });
      });
      noise({ t: 0.2, a: 0.5, d: 1.0, v: 0.03, type: "highpass", f: 7000, q: 0.5 });
    },
    gavel: function () { // wooden knock
      noise({ d: 0.045, v: 0.4, f: 1100, q: 2.2 });
      tone({ type: "triangle", f: 380, f2: 190, d: 0.11, v: 0.32 });
      tone({ f: 760, f2: 660, d: 0.08, v: 0.08, t: 0.003 });
    },
    lamp: function () { // calm, warm chord
      tone({ f: 392, a: 0.25, d: 1.2, v: 0.045 });
      tone({ f: 587.33, a: 0.3, d: 1.1, v: 0.035, t: 0.06 });
      tone({ f: 783.99, a: 0.3, d: 0.9, v: 0.022, t: 0.12 });
    },
    unpause: function () {
      tone({ type: "triangle", f: 659.25, a: 0.01, d: 0.22, v: 0.06 });
      tone({ type: "triangle", f: 987.77, a: 0.01, d: 0.4, v: 0.06, t: 0.1 });
    },
    pulse: function () { tone({ type: "triangle", f: 1318.5, f2: 1046.5, d: 0.06, v: 0.05 }); },
    focus: function () { tone({ f: 1046.5, a: 0.01, d: 0.3, v: 0.04 }); tone({ f: 1567.98, a: 0.01, d: 0.25, v: 0.025, t: 0.06 }); },
    win: function () { // bright toy fanfare
      var seq = [[523.25, 0], [659.25, 0.11], [783.99, 0.22], [1046.5, 0.33], [783.99, 0.5], [1046.5, 0.6]];
      seq.forEach(function (n, i) {
        var last = i === seq.length - 1;
        tone({ type: "triangle", f: n[0], t: n[1], a: 0.01, d: last ? 0.9 : 0.16, v: 0.085 });
        tone({ type: "square", f: n[0], t: n[1], a: 0.01, d: last ? 0.4 : 0.08, v: 0.014 });
      });
      [523.25, 659.25, 783.99].forEach(function (f) { tone({ f: f / 2, t: 0.6, a: 0.06, d: 1.1, v: 0.035 }); });
      [0.62, 0.7, 0.78, 0.86].forEach(function (t, i) { tone({ f: PENTA[6 + i], t: t, d: 0.25, v: 0.02 }); });
    },
  };
  function SOUNDS_AT(sec, fn) { setTimeout(function () { if (ready()) { try { fn(); } catch (e) { warn(e); } } }, sec * 1000); }
  function play(name, o) {
    var c = ready();
    if (!c || !SOUNDS[name]) return;
    if (name === "coin") { // avoid a wall of clinks
      var t = c.currentTime; if (t - S.lastCoin < 0.05) return; S.lastCoin = t;
    }
    try { SOUNDS[name](o); } catch (e) { warn(e); }
  }

  // ---------------------------------------------------------------- small shared pieces (screen space)
  function dust(p, opts) {
    opts = opts || {};
    if (still()) return;
    var L = layer(), n = opts.n || 8, spread = opts.spread || 28, size = opts.size || 12;
    for (var i = 0; i < n; i++) {
      (function (i) {
        var d = mk("div", "fx-dust" + (opts.dark ? " fx-dust-dark" : ""), L);
        var ang = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        var dx = Math.cos(ang) * spread * rand(0.7, 1.2), dy = Math.sin(ang) * spread * 0.42 * rand(0.7, 1.2) - rand(3, 10);
        var s = size * rand(0.7, 1.3);
        d.style.width = d.style.height = px(s);
        d.style.left = px(p.x - s / 2); d.style.top = px(p.y - s / 2);
        anim(d, [
          { transform: "translate(0,0) scale(0.4)", opacity: 0.95 },
          { transform: "translate(" + px(dx) + "," + px(dy) + ") scale(1.45)", opacity: 0 },
        ], { duration: rand(380, 560), easing: EASE_OUT, fill: "forwards" }).then(function () { rm(d); });
      })(i);
    }
  }
  function ring(p, size, cls, ms, flat, color) {
    var L = layer(), r = mk("div", "fx-ring " + (cls || ""), L);
    r.style.width = r.style.height = px(size);
    r.style.left = px(p.x - size / 2); r.style.top = px(p.y - size / 2);
    if (color) r.style.borderColor = color;
    var sy = flat ? " scaleY(0.55)" : "";
    return anim(r, [
      { transform: "scale(0.3)" + sy, opacity: 0.95 },
      { transform: "scale(1.5)" + sy, opacity: 0 },
    ], { duration: ms || 520, easing: EASE_OUT, fill: "forwards" }).then(function () { rm(r); });
  }
  function sparkle(p, opts) {
    opts = opts || {};
    if (still()) return;
    var L = layer(), n = opts.n || 6, spread = opts.spread || 26;
    for (var i = 0; i < n; i++) {
      (function (i) {
        var s = mk("div", "fx-spark", L);
        var a = rand(0, Math.PI * 2), r = spread * rand(0.5, 1.1);
        var sz = rand(7, 12) * (opts.scale || 1);
        s.style.width = s.style.height = px(sz);
        s.style.left = px(p.x - sz / 2); s.style.top = px(p.y - sz / 2);
        if (opts.colors) s.style.setProperty("--spark", opts.colors[i % opts.colors.length]);
        anim(s, [
          { transform: "translate(0,0) scale(0.2) rotate(0deg)", opacity: 1 },
          { offset: 0.5, opacity: 1 },
          { transform: "translate(" + px(Math.cos(a) * r) + "," + px(Math.sin(a) * r - 8) + ") scale(1) rotate(120deg)", opacity: 0 },
        ], { duration: rand(420, 640), easing: EASE_OUT, fill: "forwards" }).then(function () { rm(s); });
      })(i);
    }
  }
  function floatLabel(p, text, cls, delay) {
    var L = layer(), e = mk("div", "fx-float " + (cls || ""), L);
    e.textContent = text;
    var w = vw();
    e.style.left = px(clamp(p.x, 54, w - 54)); e.style.top = px(clamp(p.y, 24, vh() - 24));
    var ms = still() ? 800 : 1150;
    return anim(e, [
      { transform: "translate(-50%,-50%) translateY(8px) scale(0.5)", opacity: 0 },
      { offset: 0.16, transform: "translate(-50%,-50%) translateY(-10px) scale(1.12)", opacity: 1 },
      { offset: 0.3, transform: "translate(-50%,-50%) translateY(-14px) scale(1)", opacity: 1 },
      { offset: 0.78, transform: "translate(-50%,-50%) translateY(-22px) scale(1)", opacity: 1 },
      { transform: "translate(-50%,-50%) translateY(-38px) scale(0.96)", opacity: 0 },
    ], { duration: ms, delay: delay || 0, easing: "ease-out", fill: "both" }).then(function () { rm(e); });
  }
  // little coins hop out of a point (passing 새벽 기도)
  function coinPop(p, n, scale) {
    if (still()) return;
    var L = layer();
    n = n || 6;
    for (var i = 0; i < n; i++) {
      (function (i) {
        var c = coinEl(L, (scale || 1) * 0.8);
        var a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.42 + rand(-0.12, 0.12);
        var dist = rand(34, 56) * (scale || 1);
        var tx = Math.cos(a) * dist, ty = Math.sin(a) * dist;
        var spin = rand(3, 5) * Math.PI;
        var sz = c._size;
        c.style.opacity = "0";
        setTimeout(function () {
          tween(620, function (t) {
            var x = tx * ease.outCubic(t), y = ty * Math.sin(Math.PI * Math.min(1, t * 0.9)) - 14 * t + (t > 0.6 ? (t - 0.6) * 40 : 0);
            var cs = Math.abs(Math.cos(spin * t));
            c.style.transform = "translate(" + px(p.x - sz / 2 + x) + "," + px(p.y - sz / 2 + y) + ") scale(" + f3(0.25 + 0.75 * cs) + ",1)";
            if (c._edge) c._edge.style.opacity = f3((1 - cs) * 0.9);
            c.style.opacity = String(t < 0.1 ? t / 0.1 : t > 0.75 ? (1 - t) / 0.25 : 1);
          }).then(function () { rm(c); });
        }, i * 35);
      })(i);
    }
  }

  // ---------------------------------------------------------------- 3D dice
  // Rotation matrices: row-major 3x3 arrays, same convention as CSS rotate3d.
  function mMul(a, b) {
    var r = new Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return r;
  }
  function mRot(x, y, z, ang) {
    var l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    var c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [t * x * x + c, t * x * y - s * z, t * x * z + s * y,
            t * x * y + s * z, t * y * y + c, t * y * z - s * x,
            t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  }
  function mVec(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }
  function css3d(m, tx, ty, tz) {
    var f = function (n) { return Math.abs(n) < 1e-6 ? 0 : Math.round(n * 1e5) / 1e5; };
    return "matrix3d(" + [f(m[0]), f(m[3]), f(m[6]), 0, f(m[1]), f(m[4]), f(m[7]), 0, f(m[2]), f(m[5]), f(m[8]), 0,
      f(tx), f(ty), f(tz), 1].join(",") + ")";
  }
  var I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // Face value → outward normal in die space (CSS axes: x right, y down, z toward viewer). Opposites sum to 7.
  var FACE_N = { 1: [0, 0, 1], 6: [0, 0, -1], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, -1, 0], 5: [0, 1, 0] };
  var FACE_CSS = {
    1: "", 6: "rotateY(180deg) ", 3: "rotateY(90deg) ", 4: "rotateY(-90deg) ", 2: "rotateX(90deg) ", 5: "rotateX(-90deg) ",
  };
  var PIPS = {
    1: [[50, 50]],
    2: [[29, 29], [71, 71]],
    3: [[27, 27], [50, 50], [73, 73]],
    4: [[29, 29], [71, 29], [29, 71], [71, 71]],
    5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
    6: [[29, 25], [71, 25], [29, 50], [71, 50], [29, 75], [71, 75]],
  };
  // Rotation that turns face n toward +z (the table's "up").
  function faceUp(n) {
    var v = FACE_N[n] || FACE_N[1];
    if (n === 1) return I3.slice();
    if (n === 6) return mRot(0, 1, 0, Math.PI);
    return mRot(v[1], -v[0], 0, Math.PI / 2); // axis = v × z
  }
  var DICE_TILT = 34 * Math.PI / 180;      // tilt of the dice table (matches the board's 3D view)
  var TILT_M = mRot(1, 0, 0, DICE_TILT);
  var LIGHT = (function () { var l = [-0.35, -0.55, 0.76], n = Math.hypot(l[0], l[1], l[2]); return [l[0] / n, l[1] / n, l[2] / n]; })();

  // Physics sim of a throw in board units (kept for tests and tuning). Returns samples every dt.
  function simulateThrow(vx0, vy0, h0, vh0) {
    var g = 6.4, dt = 1 / 120, rest = 0.42, fr = 0.72, mu = 2.7;
    var x = 0, y = 0, h = h0, vx = vx0, vy = vy0, vh = vh0, grounded = false, t = 0, dist = 0;
    var pts = [{ t: 0, x: 0, y: 0, h: h, d: 0 }], hits = [];
    while (t < 1.8) {
      t += dt;
      if (!grounded) {
        vh -= g * dt; h += vh * dt;
        if (h <= 0) {
          h = 0;
          var imp = -vh;
          hits.push({ t: t, v: imp });
          if (imp > 0.38) { vh = imp * rest; vx *= fr; vy *= fr; }
          else { vh = 0; grounded = true; }
        }
      } else {
        var sp = Math.hypot(vx, vy);
        if (sp < 0.02) { vx = 0; vy = 0; }
        else { var ns = Math.max(0, sp - mu * dt); vx *= ns / sp; vy *= ns / sp; }
      }
      var nx = x + vx * dt, ny = y + vy * dt;
      dist += Math.hypot(nx - x, ny - y); x = nx; y = ny;
      pts.push({ t: t, x: x, y: y, h: h, d: dist });
      if (grounded && vx === 0 && vy === 0) break;
    }
    return { pts: pts, hits: hits, T: t, dist: dist || 1, end: { x: x, y: y }, dt: dt };
  }

  // Throw plan: a big toss arc, then 2 smaller bounces, then a short roll. Piecewise-parabolic height,
  // constant horizontal speed per flight (dropping at each impact), so it reads as real physics.
  function throwPlan(s, big) {
    var H1 = s * (big ? 3.1 : 2.4) * rand(0.92, 1.08);
    var hs = [H1, H1 * 0.27, H1 * 0.07];
    var T1 = big ? 0.5 : 0.44;
    var durs = hs.map(function (h) { return T1 * Math.sqrt(h / H1); });
    var prog = [0.8, 0.94, 0.985];
    var segs = [], t = 0, p0 = 0;
    for (var i = 0; i < 3; i++) {
      segs.push({ t0: t, t1: t + durs[i], H: hs[i], p0: p0, p1: prog[i] });
      t += durs[i]; p0 = prog[i];
    }
    return { segs: segs, tRoll: t, T: t + 0.17, h0: s * 0.35 };
  }
  // height above the table and horizontal progress (0..1) at time t
  function planAt(pl, t) {
    if (t <= 0) return { h: pl.h0, p: 0, seg: 0 };
    for (var i = 0; i < pl.segs.length; i++) {
      var g = pl.segs[i];
      if (t <= g.t1) {
        var u = (t - g.t0) / (g.t1 - g.t0);
        var h = 4 * g.H * u * (1 - u) + (i === 0 ? pl.h0 * (1 - u) : 0);
        return { h: h, p: lerp(g.p0, g.p1, u), seg: i };
      }
    }
    var r = clamp((t - pl.tRoll) / (pl.T - pl.tRoll), 0, 1);
    return { h: 0, p: lerp(pl.segs[2].p1, 1, ease.outCubic(r)), seg: 3 };
  }

  function buildDie(plane, s, value) {
    var die = mk("div", "fx-die", plane);
    die.style.width = die.style.height = px(s);
    die.style.marginLeft = die.style.marginTop = px(-s / 2);
    die.style.setProperty("--s", px(s));
    ["", "rotateY(90deg)", "rotateX(90deg)"].forEach(function (tf) { var c = mk("div", "fx-die-core", die); c.style.transform = tf; });
    var shades = {};
    for (var f = 1; f <= 6; f++) {
      var face = mk("div", "fx-die-face fx-face-" + f, die);
      face.style.transform = FACE_CSS[f] + "translateZ(" + px(s / 2) + ")";
      var redPip = f === 1 || f === 4;
      PIPS[f].forEach(function (p) {
        var pip = mk("i", "fx-pip" + (f === 1 ? " fx-pip-one" : "") + (redPip ? " fx-pip-red" : ""), face);
        pip.style.left = p[0] + "%"; pip.style.top = p[1] + "%";
      });
      shades[f] = mk("b", "fx-die-shade", face);
    }
    return { el: die, shades: shades, value: value };
  }
  function shadeDie(d, M) {
    var V = mMul(TILT_M, M);
    for (var f = 1; f <= 6; f++) {
      var n = mVec(V, FACE_N[f]);
      var b = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
      d.shades[f].style.opacity = (0.34 * (1 - clamp(b, 0, 1)) + 0.02).toFixed(3);
    }
  }

  var dicePrev = null;
  function clearDice() {
    if (!dicePrev) return;
    var p = dicePrev; dicePrev = null;
    clearTimeout(p.timer); rm(p.stage); rm(p.pill); rm(p.dbl);
  }
  function diceOrigin(opts, land) {
    var r = rectOf(opts.fromEl) || rectOf(call(cfg.rollButton));
    var p = r ? centre(r) : { x: vw() / 2, y: vh() - 64 };
    if (Math.hypot(p.x - land.x, p.y - land.y) < 90) p = { x: land.x + 30, y: Math.min(vh() - 30, land.y + 220) };
    return p;
  }
  function opacityOf(e) { try { return Number(W.getComputedStyle(e).opacity); } catch (_) { return 1; } }

  async function rollDice(d1, d2, opts) {
    opts = opts || {};
    d1 = clamp(Math.round(Number(d1) || 1), 1, 6);
    d2 = clamp(Math.round(Number(d2) || 1), 1, 6);
    var doubles = d1 === d2;
    clearDice();
    var w = vw(), h = vh();
    var land = boardCentre();
    land.x = clamp(land.x, w * 0.32, w * 0.68);
    land.y = clamp(land.y, h * 0.3, h * 0.6);
    var s = clamp(Math.min(w, h) * 0.19, 60, 104) * (opts.small ? 0.74 : 1);
    var persp = Math.max(w, h) * 1.6;
    var L = layer();
    var stage = mk("div", "fx-dice-stage", L);
    stage.style.left = px(land.x); stage.style.top = px(land.y);
    stage.style.perspective = px(persp);
    var plane = mk("div", "fx-dice-plane", stage);
    plane.style.transform = "rotateX(" + (DICE_TILT * 180 / Math.PI) + "deg)";
    var state = { stage: stage, pill: null, dbl: null, timer: null };
    dicePrev = state;

    // invert the projection: which table point appears at the throw origin on screen?
    var org = diceOrigin(opts, land);
    var cT = Math.cos(DICE_TILT), sT = Math.sin(DICE_TILT);
    var sx = org.x - land.x, sy = org.y - land.y;
    var Y0 = sy * persp / (cT * persp + sy * sT);
    Y0 = clamp(Y0, -persp * 0.9, persp * 0.9);
    var X0 = sx * (persp - Y0 * sT) / persp;

    var gap = s * 0.72;
    var dice = [d1, d2].map(function (v, k) {
      var side = k === 0 ? -1 : 1;
      var E = { x: side * gap + rand(-s * 0.08, s * 0.08), y: rand(-s * 0.14, s * 0.14) + (k ? -s * 0.06 : s * 0.06) };
      var Sx = X0 + side * s * 0.25, Sy = Y0;
      var dx = E.x - Sx, dy = E.y - Sy, dl = Math.hypot(dx, dy) || 1;
      var axis = [-dy / dl + rand(-0.3, 0.3), dx / dl + rand(-0.15, 0.15), rand(-0.25, 0.25)];
      var yaw = rand(-0.35, 0.35) + (k ? 0.18 : -0.12);
      var Mfinal = mMul(mRot(0, 0, 1, yaw), faceUp(v));
      var shadow = mk("div", "fx-die-shadow", plane);
      shadow.style.width = shadow.style.height = px(s * 1.2);
      shadow.style.marginLeft = shadow.style.marginTop = px(-s * 0.6);
      var die = buildDie(plane, s, v);
      return {
        plan: throwPlan(s, !opts.small), S: { x: Sx, y: Sy }, E: E, axis: axis, Mfinal: Mfinal, die: die, shadow: shadow,
        theta: Math.PI * 2 * rand(2.2, 3.0), psi: rand(-2.4, 2.4), hitIdx: 0, delay: k ? 0.06 : 0,
      };
    });
    var vibrated = false;

    function pose(dd, t) {
      var tt = Math.max(0, t - dd.delay);
      var q = planAt(dd.plan, tt);
      var x = lerp(dd.S.x, dd.E.x, q.p), y = lerp(dd.S.y, dd.E.y, q.p), hh = q.h;
      var rem = q.seg >= 3 ? 1 - q.p : Math.pow(1 - q.p, 1.15);
      var M = mMul(mRot(dd.axis[0], dd.axis[1], dd.axis[2], -dd.theta * rem), mMul(mRot(0, 0, 1, dd.psi * rem), dd.Mfinal));
      // squash at each impact (scaled in the table frame, about the bottom of the die)
      var sq = 0, amps = [0.2, 0.11, 0.05];
      for (var i = 0; i < dd.plan.segs.length; i++) {
        var dt = (tt - dd.plan.segs[i].t1) / 0.032;
        sq += amps[i] * Math.exp(-dt * dt);
      }
      var stretch = q.seg === 0 && hh > s ? 0.05 * Math.sin(Math.PI * clamp(tt / dd.plan.segs[0].t1, 0, 1)) : 0;
      var kz = 1 - sq + stretch, kxy = 1 + sq * 0.6 - stretch * 0.5;
      var Mv = [M[0] * kxy, M[1] * kxy, M[2] * kxy, M[3] * kxy, M[4] * kxy, M[5] * kxy, M[6] * kz, M[7] * kz, M[8] * kz];
      dd.die.el.style.transform = css3d(Mv, x, y, hh + (s / 2) * kz);
      shadeDie(dd.die, M);
      var hk = clamp(hh / (s * 3), 0, 1);
      dd.shadow.style.transform = "translate3d(" + px(x + hh * 0.22) + "," + px(y + hh * 0.12) + ",0.3px) scale(" + f3(0.92 + hk * 0.9) + ")";
      dd.shadow.style.opacity = f3(0.55 * (1 - hk * 0.8));
      while (dd.hitIdx < dd.plan.segs.length && dd.plan.segs[dd.hitIdx].t1 <= tt) {
        play("hit", { v: [1, 0.5, 0.22][dd.hitIdx] });
        if (dd.hitIdx === 0 && !vibrated && opts.byMe) { vibrated = true; vibrate(14); }
        dd.hitIdx++;
      }
    }

    var total = d1 + d2;
    if (still()) {
      dice.forEach(function (dd) { dd.hitIdx = 3; pose(dd, 99); });
      play("hit", { v: 0.6 });
      await anim(stage, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out", fill: "both" });
      popTotal(state, land, s, total, doubles);
      await sleep(doubles ? 520 : 380);
    } else {
      play("rattle");
      var T = Math.max(dice[0].plan.T + dice[0].delay, dice[1].plan.T + dice[1].delay);
      stage.style.opacity = "0";
      await tween(T * 1000, function (t, el) {
        var sec = el / 1000;
        stage.style.opacity = String(clamp(sec / 0.06, 0, 1));
        dice.forEach(function (dd) { pose(dd, sec); });
      });
      dice.forEach(function (dd) { pose(dd, 99); });
      if (doubles) dice.forEach(function (dd) { dd.die.el.classList.add("fx-die-dbl"); });
      popTotal(state, land, s, total, doubles);
      await sleep(doubles ? 560 : 330);
    }
    // the dice rest a moment, then fade away (not awaited: the token can start hopping)
    state.timer = setTimeout(function () {
      var out = [stage, state.pill, state.dbl].filter(Boolean).map(function (e) {
        return anim(e, [{ opacity: opacityOf(e) || 1 }, { opacity: 0 }], { duration: 320, fill: "forwards" });
      });
      Promise.all(out).then(function () {
        rm(stage); rm(state.pill); rm(state.dbl); if (dicePrev === state) dicePrev = null;
      });
    }, still() ? 900 : 1300);
  }
  function popTotal(state, land, s, total, doubles) {
    var L = layer(), red = still();
    var pill = mk("div", "fx-dice-total" + (doubles ? " fx-dice-total-dbl" : ""), L);
    var n = mk("b", "fx-dice-num", pill); n.textContent = String(total);
    pill.style.left = px(land.x); pill.style.top = px(land.y - s * 1.45);
    state.pill = pill;
    anim(pill, red ? [{ opacity: 0, transform: "translate(-50%,-50%)" }, { opacity: 1, transform: "translate(-50%,-50%)" }] : [
      { transform: "translate(-50%,-50%) translateY(14px) scale(0.3)", opacity: 0 },
      { offset: 0.55, transform: "translate(-50%,-50%) translateY(-4px) scale(1.14)", opacity: 1 },
      { transform: "translate(-50%,-50%) translateY(0) scale(1)", opacity: 1 },
    ], { duration: red ? 160 : 380, easing: EASE_OUT, fill: "forwards" });
    if (!doubles) { play("pulse"); return; }
    var dbl = mk("div", "fx-double", L);
    dbl.textContent = "더블!";
    dbl.style.left = px(clamp(land.x + s * 0.95, 50, vw() - 50)); dbl.style.top = px(land.y - s * 2.05);
    state.dbl = dbl;
    play("sparkle");
    anim(dbl, red ? [{ opacity: 0, transform: "translate(-50%,-50%) rotate(8deg)" }, { opacity: 1, transform: "translate(-50%,-50%) rotate(8deg)" }] : [
      { transform: "translate(-50%,-50%) scale(0.2) rotate(-14deg)", opacity: 0 },
      { offset: 0.45, transform: "translate(-50%,-50%) scale(1.3) rotate(12deg)", opacity: 1 },
      { offset: 0.7, transform: "translate(-50%,-50%) scale(0.94) rotate(6deg)", opacity: 1 },
      { transform: "translate(-50%,-50%) scale(1) rotate(8deg)", opacity: 1 },
    ], { duration: red ? 160 : 520, delay: red ? 0 : 120, easing: "ease-out", fill: "both" });
    if (!red) {
      sparkle({ x: land.x, y: land.y - s * 0.2 }, { n: 12, spread: s * 1.6, scale: 1.3, colors: [C.cta, "#ffffff", C.sea, C.pink] });
      ring({ x: land.x, y: land.y }, s * 3, "fx-ring-cta", 640, true);
    }
  }

  // ---------------------------------------------------------------- token hop (v3: board units on the tilted plane)
  function v3Ready() { return typeof cfg.squareCenter === "function" && typeof cfg.plane === "function"; }
  function sqCenter(i) {
    var c = call(cfg.squareCenter, i);
    if (c && isFinite(Number(c.x)) && isFinite(Number(c.y))) return { x: Number(c.x), y: Number(c.y) };
    return null;
  }
  function readVarPx(el, name) {
    var v = "";
    try { v = el.style.getPropertyValue(name); } catch (e) { v = ""; }
    if (!v) { try { v = W.getComputedStyle(el).getPropertyValue(name); } catch (e) { v = ""; } }
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function tiltDeg() {
    var t = call(cfg.tilt);
    if (t != null && isFinite(Number(t))) return Number(t);
    var pl = call(cfg.plane);
    if (pl) { var v = readVarPx(pl, "--tilt"); if (v != null) return v; }
    return 0;
  }
  function tileUnits() {
    var N = (squares() || []).length || 40;
    var a = sqCenter(1), b = sqCenter(2);
    if (a && b) { var d = Math.hypot(a.x - b.x, a.y - b.y); if (d > 2) return d; }
    var bp = Number(call(cfg.boardPx));
    return isFinite(bp) && bp > 0 ? bp / (N / 4 + 2) : 80;
  }
  function nearestSquare(p) {
    var N = (squares() || []).length;
    if (!N || !p) return -1;
    var best = -1, bd = Infinity;
    for (var i = 0; i < N; i++) {
      var c = sqCenter(i);
      if (!c) continue;
      var d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  // flat dust and rings drawn ON the board plane (they move with the camera and lie on the slab)
  function planeDust(plane, p, tile, opts) {
    if (!plane || still()) return;
    opts = opts || {};
    var n = opts.n || 6, spread = tile * (opts.spread || 0.42), size = tile * (opts.size || 0.2);
    var kind = opts.dark ? " fx-pdust-dark" : opts.water ? " fx-pdust-water" : "";
    for (var i = 0; i < n; i++) {
      (function (i) {
        var d = mk("div", "fx-pdust" + kind, plane);
        var a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3), r = spread * rand(0.7, 1.15), sz = size * rand(0.7, 1.3);
        d.style.width = d.style.height = px(sz);
        var b = "translate3d(" + px(p.x - sz / 2) + "," + px(p.y - sz / 2) + ",3px)";
        anim(d, [
          { transform: b + " translate(0px,0px) scale(0.4)", opacity: 0.95 },
          { transform: b + " translate(" + px(Math.cos(a) * r) + "," + px(Math.sin(a) * r) + ") scale(1.5)", opacity: 0 },
        ], { duration: rand(380, 560), easing: EASE_OUT, fill: "forwards" }).then(function () { rm(d); });
      })(i);
    }
    if (opts.ring !== false) planeRing(plane, p, tile * (opts.ringSize || 1.1), opts.water ? "fx-pring-water" : opts.dark ? "fx-pring-dark" : "", 520);
  }
  function planeRing(plane, p, size, cls, ms, delay) {
    if (!plane || still()) return Promise.resolve();
    var r = mk("div", "fx-pring " + (cls || ""), plane);
    r.style.width = r.style.height = px(size);
    var b = "translate3d(" + px(p.x - size / 2) + "," + px(p.y - size / 2) + ",2px)";
    r.style.opacity = "0";
    return anim(r, [{ transform: b + " scale(0.25)", opacity: 0.9 }, { transform: b + " scale(1)", opacity: 0 }],
      { duration: ms || 520, delay: delay || 0, easing: EASE_OUT, fill: "forwards" }).then(function () { rm(r); });
  }

  async function hopTokenV3(playerId, path, opts, el) {
    var kind = opts.kind || "walk";
    var pts = [];
    path.forEach(function (i) { var c = sqCenter(i); if (c) pts.push({ x: c.x, y: c.y, i: i }); });
    if (!pts.length) return false;
    var plane = call(cfg.plane);
    var stand = call(cfg.standEl, playerId) || (el.querySelector ? el.querySelector(".pl-token-stand") : null);
    var tilt = tiltDeg();
    var tile = tileUnits();
    var last = pts[pts.length - 1];
    var sx0 = readVarPx(el, "--tx"), sy0 = readVarPx(el, "--ty");
    var start = sx0 != null && sy0 != null ? { x: sx0, y: sy0 } : { x: pts[0].x, y: pts[0].y };
    var START = startIndex();
    var WILD = wildIndex();
    var toWild = !!opts.toWilderness || (kind === "jump" && last.i === WILD && pts.length === 1);
    if (kind === "jump" && toWild) {
      // 고래 뱃속 → 광야 arrives as a plain "jump": recognise it by where the token stands now
      var from = opts.from != null ? Number(opts.from) : nearestSquare(start);
      var SQ = squares();
      if (from >= 0 && SQ && SQ[from] && SQ[from].type === "whale") kind = "whale";
    }

    var saved = {
      tr: el.style.transform, trn: el.style.transition, z: el.style.zIndex, wc: el.style.willChange,
      st: stand ? stand.style.transform : "", sto: stand ? stand.style.opacity : "", stTrn: stand ? stand.style.transition : "",
    };
    el.style.transition = "none";
    el.style.willChange = "transform";
    el.style.zIndex = "60";
    if (stand) { stand.style.transition = "none"; stand.style.willChange = "transform"; }
    // the UI's own shadow is hidden while ours (which shrinks in the air) is shown
    var uiShadows = [];
    try {
      Array.prototype.forEach.call(el.querySelectorAll(".pl-token-shadow"), function (s) { uiShadows.push([s, s.style.visibility]); s.style.visibility = "hidden"; });
    } catch (e) { /* ignore */ }
    var shadow = mk("div", "fx-hop-shadow", null);
    var foot = { x: 0, y: 0 };
    if (stand) {
      foot.x = (stand.offsetLeft || 0) + (stand.offsetWidth || 0) / 2;
      foot.y = (stand.offsetTop || 0) + (stand.offsetHeight || 0);
    }
    var shw = tile * 0.5;
    shadow.style.width = shadow.style.height = px(shw);
    shadow.style.left = px(foot.x - shw / 2); shadow.style.top = px(foot.y - shw / 2);
    try { el.insertBefore(shadow, el.firstChild); } catch (e) { el.appendChild(shadow); }

    var base = "rotateX(" + f3(-tilt) + "deg)";
    function setTok(x, y) { el.style.transform = "translate3d(" + px(x) + "," + px(y) + ",1px)"; }
    function setStand(lift, sx, sy, rot, extra) {
      if (!stand) return;
      stand.style.transform = base + " translateY(" + px(-lift) + ") rotate(" + f3(rot || 0) + "deg) scale(" + f3(sx) + "," + f3(sy) + ")" + (extra || "");
    }
    function setShadow(k) { // k = 0 on the ground .. 1 high in the air
      k = clamp(k, 0, 1);
      shadow.style.transform = "scale(" + f3(1 - 0.5 * k) + ")";
      shadow.style.opacity = f3(0.5 * (1 - 0.65 * k));
    }
    function landed(i) {
      call(cfg.onHop, playerId, i);
      if (i === START) startCoins(i);
    }
    function standScreenPoint() {
      var r = rectOf(stand || el);
      return r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.45 } : null;
    }

    try {
      setTok(start.x, start.y); setShadow(0);
      if (still()) {
        var segs = [start].concat(pts);
        await tween(Math.min(420, 70 * pts.length + 80), function (t) {
          var f = t * (segs.length - 1), k = Math.min(segs.length - 2, Math.floor(f)), u = f - k;
          var a = segs[k], b = segs[k + 1];
          setTok(lerp(a.x, b.x, u), lerp(a.y, b.y, u));
        });
        pts.forEach(function (q) { call(cfg.onHop, playerId, q.i); });
        play("thud");
      } else if (kind === "whale") {
        await whaleV3(start, last, setTok, setStand, setShadow, plane, tile, stand);
        landed(last.i);
      } else if (kind === "jump") {
        await jumpV3(start, last, setTok, setStand, setShadow, plane, tile, toWild, standScreenPoint);
        landed(last.i);
      } else {
        var back = kind === "back";
        var n = pts.length;
        var d = back ? 250 : (n <= 4 ? 235 : Math.max(n > 14 ? 128 : 140, 235 - (n - 4) * 10));
        var H = tile * (back ? 0.42 : 0.62);
        var cur = start;
        for (var k = 0; k < n; k++) {
          var to = pts[k], fromP = cur, lastStep = k === n - 1;
          var dur = lastStep ? d * 1.15 : d;
          var dirx = Math.abs(to.x - fromP.x) < 0.5 ? 0 : (to.x > fromP.x ? 1 : -1);
          var first = k === 0;
          await tween(dur, function (t) {
            var lift = H * 4 * t * (1 - t);
            var sy;
            if (t < 0.15) sy = lerp(first ? 0.88 : 0.82, 1.1, t / 0.15);            // take-off stretch
            else if (t > 0.85) sy = lerp(1.05, 0.8, (t - 0.85) / 0.15);             // landing squash
            else sy = lerp(1.1, 1.05, (t - 0.15) / 0.7);
            var sx = 1 + (1 - sy) * 0.8;
            setTok(lerp(fromP.x, to.x, t), lerp(fromP.y, to.y, t));
            setStand(lift, sx, sy, dirx * 7 * Math.sin(Math.PI * t) * (back ? -1 : 1));
            setShadow(lift / H);
          });
          play("step", { k: k });
          landed(to.i);
          if (!lastStep) planeDust(plane, to, tile, { n: 3, spread: 0.3, size: 0.14, ring: false });
          cur = to;
        }
        play("thud");
        planeDust(plane, cur, tile, { n: 7, spread: 0.5, size: 0.2 });
        await tween(210, function (t) {
          var sy = 1 - 0.2 * (1 - t) * Math.cos(t * Math.PI * 1.6);
          setStand(0, 1 + (1 - sy) * 0.8, sy, 0);
          setShadow(0);
        });
      }
    } finally {
      // hand the token back to the UI at the final square centre
      el.style.transform = saved.tr && saved.tr.indexOf("translate3d(") === 0 ? "" : saved.tr;
      try { el.style.setProperty("--tx", px(last.x)); el.style.setProperty("--ty", px(last.y)); } catch (e) { /* ignore */ }
      el.style.zIndex = saved.z;
      el.style.willChange = saved.wc;
      if (stand) { stand.style.transform = saved.st; stand.style.opacity = saved.sto; stand.style.willChange = ""; }
      try { el.dataset.fxSquare = String(last.i); } catch (e) { /* ignore */ }
      uiShadows.forEach(function (p) { p[0].style.visibility = p[1]; });
      void el.offsetWidth; // commit before transitions come back
      el.style.transition = saved.trn;
      if (stand) stand.style.transition = saved.stTrn;
      anim(shadow, [{ opacity: Number(shadow.style.opacity) || 0.5 }, { opacity: 0 }], { duration: 140, fill: "forwards" }).then(function () { rm(shadow); });
    }
    return true;
  }

  async function jumpV3(start, to, setTok, setStand, setShadow, plane, tile, toWild, screenPt) {
    var dist = Math.hypot(to.x - start.x, to.y - start.y);
    var H = clamp(dist * 0.34, tile * 1.3, tile * 4.2);
    var dur = clamp(560 + dist * 0.45, 640, 980);
    var lastSpark = 0;
    play(toWild ? "swoop" : "card");
    // crouch, then one big arc with a full turn
    await tween(110, function (t) { var sy = 1 - 0.16 * ease.outCubic(t); setStand(0, 1 + (1 - sy) * 0.8, sy, 0); });
    await tween(dur, function (t, el) {
      var e = ease.inOutSine(t);
      var lift = H * Math.sin(Math.PI * t);
      var sc = 1 + 0.18 * Math.sin(Math.PI * t);
      var sy = t < 0.1 ? lerp(0.84, 1.08, t / 0.1) : t > 0.9 ? lerp(1.02, 0.8, (t - 0.9) / 0.1) : 1.06;
      setTok(lerp(start.x, to.x, e), lerp(start.y, to.y, e));
      setStand(lift, sc * (1 + (1 - sy) * 0.7), sc * sy, Math.sin(Math.PI * 2 * t) * 8, " rotateY(" + f3(360 * ease.inOutCubic(t)) + "deg)");
      setShadow(lift / H);
      if (!toWild && el - lastSpark > 80 && t > 0.06 && t < 0.9) {
        lastSpark = el;
        var p = screenPt();
        if (p) sparkle(p, { n: 2, spread: 12, colors: [C.cta, "#ffffff", C.sea] });
      }
    });
    play(toWild ? "bad" : "thud");
    planeDust(plane, to, tile, { n: 9, spread: 0.6, size: 0.24, dark: toWild, ringSize: 1.6 });
    if (!toWild) planeRing(plane, to, tile * 2.2, "fx-pring-cta", 640, 80);
    await tween(240, function (t) {
      var sy = 1 - 0.22 * (1 - t) * Math.cos(t * Math.PI * 1.6);
      setStand(0, 1 + (1 - sy) * 0.8, sy, 0);
      setShadow(0);
    });
  }

  async function whaleV3(start, to, setTok, setStand, setShadow, plane, tile, stand) {
    var D = tile * 1.05;
    play("splash");
    planeRing(plane, start, tile * 1.4, "fx-pring-water", 700);
    planeRing(plane, start, tile * 2.1, "fx-pring-water", 800, 160);
    // wobble, then sink into the board
    await tween(160, function (t) { setStand(0, 1, 1, Math.sin(t * Math.PI * 4) * 8); });
    await tween(460, function (t) {
      var e = ease.inCubic(t);
      setStand(-D * e, 1 - 0.2 * e, 1 - 0.1 * e, Math.sin(t * Math.PI * 3) * 6 * (1 - t));
      setShadow(e);
      if (stand) stand.style.opacity = f3(1 - clamp((t - 0.55) / 0.45, 0, 1));
    });
    planeDust(plane, start, tile, { n: 8, spread: 0.55, size: 0.22, water: true, ring: false });
    setTok(to.x, to.y);
    setShadow(1);
    await sleep(200);
    // rise again at 광야
    play("swoop");
    planeRing(plane, to, tile * 1.5, "fx-pring-water", 640);
    await tween(520, function (t) {
      var e = ease.outBack(t);
      var sy = t < 0.6 ? 1.12 : lerp(1.12, 1, (t - 0.6) / 0.4);
      setStand(lerp(-D, 0, e), 2 - sy, sy, 0);
      setShadow(1 - t);
      if (stand) stand.style.opacity = f3(clamp(t / 0.25, 0, 1));
    });
    play("bad");
    planeDust(plane, to, tile, { n: 8, spread: 0.5, size: 0.2, dark: true });
    await tween(200, function (t) {
      var sy = 1 - 0.18 * (1 - t) * Math.cos(t * Math.PI * 1.6);
      setStand(0, 1 + (1 - sy) * 0.8, sy, 0);
      setShadow(0);
    });
  }

  // coins hop out of 새벽 기도 when a token passes or lands on it
  function startCoins(i) {
    var r = sqRect(i);
    if (!r) return;
    play("coin");
    coinPop(centre(r), 6, clamp(Math.min(r.width, r.height) / 50, 0.7, 1.3));
    sparkle(centre(r), { n: 5, spread: Math.max(r.width, r.height) * 0.6, colors: [C.coin, "#ffffff"] });
  }

  async function hopToken(playerId, path, opts) {
    opts = opts || {};
    var el = call(cfg.tokenEl, playerId);
    if (!el || !Array.isArray(path) || !path.length) return;
    if (v3Ready()) {
      var ok = await hopTokenV3(playerId, path, opts, el);
      if (ok) return;
    }
    return hopTokenV2(playerId, path, opts, el);
  }

  // ---------------------------------------------------------------- token hop (v2 fallback: screen rects)
  async function hopTokenV2(playerId, path, opts, el) {
    var kind = opts.kind || "walk";
    var r0 = rectOf(el);
    if (!r0) return;
    var pts = [];
    path.forEach(function (i) { var r = sqRect(i); if (r) pts.push({ p: centre(r), r: r, i: i }); });
    if (!pts.length) return;

    var scale = el.offsetWidth ? (r0.width / el.offsetWidth) || 1 : 1;
    var c0 = centre(r0);
    var cs = W.getComputedStyle(el);
    var baseT = cs.transform && cs.transform !== "none" ? cs.transform : "";
    var saved = {
      transform: el.style.transform, origin: el.style.transformOrigin, z: el.style.zIndex,
      wc: el.style.willChange, tr: el.style.transition,
    };
    el.style.transition = "none";
    el.style.willChange = "transform";
    el.style.zIndex = "60";
    el.style.transformOrigin = "50% 85%";

    var shadow = null, host = el.offsetParent, hr = rectOf(host);
    var foot = r0.height * 0.36;
    if (host && hr) {
      shadow = mk("div", "fx-token-shadow", host);
      shadow.style.width = px(r0.width * 0.9 / scale);
      shadow.style.height = px(r0.width * 0.34 / scale);
      shadow.style.zIndex = "59";
    }
    function setShadow(g, k) {
      if (!shadow) return;
      var lx = (g.x - hr.left) / scale - host.clientLeft + host.scrollLeft;
      var ly = (g.y + foot - hr.top) / scale - host.clientTop + host.scrollTop;
      var w = r0.width * 0.9 / scale, h = r0.width * 0.34 / scale;
      shadow.style.transform = "translate(" + px(lx - w / 2) + "," + px(ly - h / 2) + ") scale(" + (1 - 0.45 * k).toFixed(3) + ")";
      shadow.style.opacity = (0.4 * (1 - 0.6 * k)).toFixed(3);
    }
    function set(p, lift, sx, sy, rot) {
      el.style.transform = "translate(" + px((p.x - c0.x) / scale) + "," + px((p.y - c0.y - lift) / scale) + ") rotate(" +
        (rot || 0).toFixed(2) + "deg) scale(" + sx.toFixed(3) + "," + sy.toFixed(3) + ") " + baseT;
    }
    var last = pts[pts.length - 1];
    var cellMin = Math.min(pts[0].r.width, pts[0].r.height);
    var START = startIndex();
    try {
      setShadow(c0, 0);
      if (still()) {
        var segs = [c0].concat(pts.map(function (q) { return q.p; }));
        await tween(Math.min(420, 70 * pts.length + 80), function (t) {
          var f = t * (segs.length - 1), k = Math.min(segs.length - 2, Math.floor(f)), u = f - k;
          var a = segs[k], b = segs[k + 1];
          var p = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) };
          set(p, 0, 1, 1, 0); setShadow(p, 0);
        });
        play("thud");
      } else if (kind === "jump" || kind === "whale") {
        var dist = Math.hypot(last.p.x - c0.x, last.p.y - c0.y);
        var H = clamp(dist * 0.42, 50, 170), dur = clamp(520 + dist * 0.6, 600, 900);
        var dark = !!opts.toWilderness || kind === "whale";
        play(dark ? "swoop" : "card");
        await tween(dur, function (t) {
          var e = ease.inOutSine(t);
          var p = { x: lerp(c0.x, last.p.x, e), y: lerp(c0.y, last.p.y, e) };
          var lift = H * Math.sin(Math.PI * t), s = 1 + 0.25 * Math.sin(Math.PI * t);
          set(p, lift, s, s, Math.sin(Math.PI * 2 * t) * 10);
          setShadow(p, Math.min(1, lift / H));
        });
        play(dark ? "bad" : "thud");
        dust(last.p, { n: 8, spread: clamp(cellMin * 0.6, 16, 34), size: 10, dark: dark });
        call(cfg.onHop, playerId, last.i);
      } else {
        var back = kind === "back";
        var n = pts.length;
        var d = back ? 215 : (n <= 4 ? 190 : Math.max(n > 16 ? 80 : 100, 190 - (n - 4) * 9));
        var Hh = clamp(cellMin * (back ? 0.4 : 0.55), 12, 34);
        var cur = c0;
        for (var k = 0; k < n; k++) {
          var to = pts[k].p, from = cur, lastStep = k === n - 1;
          var dirx = to.x === from.x ? 0 : (to.x > from.x ? 1 : -1);
          await tween(lastStep ? d * 1.2 : d, function (t) {
            var p = { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) };
            var lift = Hh * 4 * t * (1 - t);
            var sy = t < 0.16 ? lerp(0.86, 1.08, t / 0.16) : t > 0.86 ? lerp(1.04, 0.82, (t - 0.86) / 0.14) : 1.06;
            set(p, lift, 1 + (1 - sy) * 0.75, sy, dirx * 7 * Math.sin(Math.PI * t) * (back ? -1 : 1));
            setShadow(p, lift / (Hh * 1.6));
          });
          play("step", { k: k });
          call(cfg.onHop, playerId, pts[k].i);
          if (pts[k].i === START) startCoins(pts[k].i);
          cur = to;
        }
        play("thud");
        dust(cur, { n: 6, spread: clamp(cellMin * 0.5, 14, 30), size: 9 });
        await tween(200, function (t) {
          var sy = 1 - 0.18 * (1 - t) * Math.cos(t * Math.PI * 1.5);
          set(cur, 0, 1 + (1 - sy) * 0.7, sy, 0);
          setShadow(cur, 0);
        });
      }
    } finally {
      var dx = (last.p.x - c0.x) / scale, dy = (last.p.y - c0.y) / scale;
      el.style.transformOrigin = saved.origin;
      el.style.zIndex = saved.z;
      el.style.willChange = saved.wc;
      var pos = cs.position;
      if (pos === "absolute" || pos === "fixed") {
        var ml = parseFloat(cs.marginLeft) || 0, mt = parseFloat(cs.marginTop) || 0;
        var nl = el.offsetLeft - ml + dx, nt = el.offsetTop - mt + dy;
        el.style.transform = saved.transform;
        el.style.right = "auto"; el.style.bottom = "auto";
        el.style.left = px(nl); el.style.top = px(nt);
      } else {
        el.style.transform = "translate(" + px(dx) + "," + px(dy) + ") " + baseT;
      }
      try { el.dataset.fxSquare = String(last.i); } catch (e) { /* ignore */ }
      void el.offsetWidth;
      el.style.transition = saved.tr;
      if (shadow) anim(shadow, [{ opacity: shadow.style.opacity || 0.4 }, { opacity: 0 }], { duration: 160, fill: "forwards" }).then(function () { rm(shadow); });
    }
  }

  // ---------------------------------------------------------------- card draw
  var cardOpen = null;
  var EMBLEM = {
    grace: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M32 30c-6-9-20-7-20 4 0 10 12 16 20 22 8-6 20-12 20-22 0-11-14-13-20-4z"/>' +
      '<path d="M32 6v8M50 12l-5 6M14 12l5 6" opacity=".7"/></g></svg>',
    word: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M8 16c8-4 16-4 24 2 8-6 16-6 24-2v34c-8-4-16-4-24 2-8-6-16-6-24-2z"/><path d="M32 18v34"/></g></svg>',
  };
  function deckName(deck) {
    var d = W.BOARD && W.BOARD.DECKS && W.BOARD.DECKS[deck];
    return (d && d.name) || (deck === "word" ? "말씀 카드" : "은혜 카드");
  }
  function cardBack(deck, cls, parent) {
    var b = mk("div", cls + " fx-back fx-back-" + deck, parent);
    var fb = mk("div", "fx-back-fallback", b);
    fb.innerHTML = '<div class="fx-back-emblem">' + EMBLEM[deck] + "</div>";
    var art = mk("div", "fx-back-art", b);
    art.style.backgroundImage = 'url("' + asset("cards/" + deck + "-back.svg") + '")';
    return b;
  }
  function effectBadge(card) {
    var e = card && card.effect;
    if (!e) return null;
    var T = " " + curShort();
    if (e.type === "money" && e.amount) return { t: (e.amount > 0 ? "+" : "−") + fmtNum(Math.abs(e.amount)) + T, tone: e.amount > 0 ? "pos" : "neg" };
    if (e.type === "collectEach") return { t: "모두에게서 +" + fmtNum(e.amount) + T, tone: "pos" };
    if (e.type === "payEach") return { t: "모두에게 −" + fmtNum(e.amount) + T, tone: "neg" };
    if (e.type === "freeCard") return { t: "간직하는 카드", tone: "keep" };
    return null;
  }
  function deckPile(deck) {
    var el = call(cfg.deckEl, deck);
    if (rectOf(el)) return el;
    var roots = [cfg.boardEl, cfg.root, DOC];
    for (var i = 0; i < roots.length; i++) {
      try { var q = roots[i] && roots[i].querySelector && roots[i].querySelector(".pl-deck-" + deck); if (rectOf(q)) return q; } catch (e) { /* ignore */ }
    }
    return null;
  }

  // Shrink the card's type until everything fits on the face (long titles or texts).
  function fitCard(front, card) {
    try {
      var len = String(card.title || "").length;
      var k = len > 14 ? 0.82 : len > 10 ? 0.92 : 1;
      front.style.setProperty("--fit", String(k));
      if (!(front.clientHeight > 0)) return;
      for (var i = 0; i < 10 && front.scrollHeight > front.clientHeight + 1 && k > 0.55; i++) {
        k = Math.round((k - 0.06) * 100) / 100;
        front.style.setProperty("--fit", String(k));
      }
      if (front.scrollHeight > front.clientHeight + 1) front.classList.add("fx-card-tight");
    } catch (e) { warn(e); }
  }
  function transformOf(el) {
    try { var t = W.getComputedStyle(el).transform; return t && t !== "none" ? t : "translate(0px,0px)"; } catch (e) { return "translate(0px,0px)"; }
  }
  async function cardFlip(deck, card) {
    deck = deck === "word" ? "word" : "grace";
    card = card || {};
    if (cardOpen) { try { cardOpen(); } catch (e) { /* ignore */ } cardOpen = null; }
    var L = layer(), w = vw(), h = vh();
    var cw = clamp(Math.min(w * 0.78, h * 0.5), 220, 320), ch = Math.round(cw * 1.4);
    var cx = w / 2, cy = clamp(h * 0.47, ch / 2 + 12, Math.max(ch / 2 + 12, h - ch / 2 - 12));
    var red = still();
    var pileEl = deckPile(deck), pr = rectOf(pileEl);
    var pc = pr ? centre(pr) : boardCentre();
    var ps = pr ? clamp(Math.max(pr.width, pr.height / 1.4) / cw, 0.12, 0.5) : 0.2;

    var dim = mk("div", "fx-card-dim", L);
    var glow = mk("div", "fx-card-glow fx-glow-" + deck, L);
    glow.style.left = px(cx); glow.style.top = px(cy);
    glow.style.width = glow.style.height = px(cw * 2.2);
    glow.style.opacity = "0";
    var wrap = mk("div", "fx-card-wrap fx-deck-" + deck, L);
    wrap.style.left = px(cx - cw / 2); wrap.style.top = px(cy - ch / 2);
    wrap.style.width = px(cw); wrap.style.height = px(ch);
    wrap.style.setProperty("--cw", px(cw));
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", deckName(deck) + ": " + (card.title || ""));
    var inner = mk("div", "fx-card", wrap);
    cardBack(deck, "fx-card-face fx-card-backface", inner);
    var front = mk("div", "fx-card-face fx-card-front", inner);
    var head = mk("div", "fx-card-head", front);
    var dn = mk("span", "fx-card-deck", head); dn.textContent = deckName(deck);
    var em = mk("div", "fx-card-emblem", front); em.innerHTML = EMBLEM[deck];
    var body = mk("div", "fx-card-body", front);
    var tt = mk("div", "fx-card-title", body); tt.textContent = card.title || "";
    var tx = mk("div", "fx-card-text", body); tx.textContent = card.text || "";
    var badge = effectBadge(card);
    if (badge) { var bd = mk("div", "fx-card-badge fx-badge-" + badge.tone, body); bd.textContent = badge.t; }
    var foot = mk("div", "fx-card-foot", front);
    if (card.ref) { var rf = mk("div", "fx-card-ref", foot); rf.textContent = card.ref; }
    var hint = mk("div", "fx-card-hint", foot); hint.textContent = "탭하면 닫혀요";
    fitCard(front, card);

    var closeNow;
    var closed = new Promise(function (res) { closeNow = res; });
    cardOpen = closeNow;
    function onTap(e) { try { e.preventDefault(); e.stopPropagation(); } catch (_) { /* ignore */ } closeNow(); }
    function onKey(e) { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") closeNow(); }
    wrap.addEventListener("pointerup", onTap);
    wrap.addEventListener("click", onTap);
    DOC.addEventListener("keydown", onKey);

    var dx = pc.x - cx, dy = pc.y - cy;
    var startT = "translate(" + px(dx) + "," + px(dy) + ") scale(" + f3(ps) + ") rotate(-4deg)";
    try {
      anim(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 120 : 280, fill: "forwards" });
      if (red) {
        inner.style.transform = "rotateY(180deg)";
        await anim(wrap, [{ opacity: 0, transform: "scale(0.96)" }, { opacity: 1, transform: "scale(1)" }],
          { duration: 200, easing: "ease-out", fill: "forwards" });
        glow.style.opacity = "0.8";
        play("flip");
      } else {
        wrap.style.transform = startT;
        play("card");
        if (pileEl) {
          var pt = transformOf(pileEl);
          anim(pileEl, [{ transform: pt }, { offset: 0.4, transform: pt + " translateY(-3px) scale(1.06)" }, { transform: pt }], { duration: 300, easing: "ease-out" });
        }
        var rise = anim(wrap, [
          { transform: startT, opacity: 0.6 },
          { offset: 0.12, transform: "translate(" + px(dx) + "," + px(dy - 26) + ") scale(" + f3(ps * 1.1) + ") rotate(-6deg)", opacity: 1, easing: "cubic-bezier(.3,.7,.4,1)" },
          { offset: 0.72, transform: "translate(0px," + px(-14) + ") scale(1.05) rotate(2deg)", opacity: 1, easing: "cubic-bezier(.3,.6,.4,1)" },
          { transform: "translate(0px,0px) scale(1) rotate(0deg)", opacity: 1 },
        ], { duration: 680, easing: "linear", fill: "forwards" });
        setTimeout(function () { play("flip"); }, 380);
        var flip = anim(inner, [
          { transform: "rotateY(0deg) rotateX(0deg)" },
          { offset: 0.55, transform: "rotateY(110deg) rotateX(10deg) translateZ(" + px(cw * 0.1) + ")" },
          { offset: 0.85, transform: "rotateY(192deg) rotateX(-2deg)" },
          { transform: "rotateY(180deg) rotateX(0deg)" },
        ], { duration: 600, delay: 200, easing: "cubic-bezier(.4,.1,.3,1)", fill: "forwards" });
        anim(glow, [{ opacity: 0, transform: "translate(-50%,-50%) scale(0.5)" }, { opacity: 1, transform: "translate(-50%,-50%) scale(1)" }],
          { duration: 500, delay: 480, easing: EASE_OUT, fill: "forwards" });
        await Promise.all([rise, flip]);
        inner.style.transform = "rotateY(180deg)";
        play("reveal");
        sparkle({ x: cx, y: cy - ch * 0.38 }, { n: 10, spread: cw * 0.42, scale: 1.2,
          colors: deck === "word" ? [C.indigo, C.violet, "#ffffff", C.cta] : [C.coral, C.pink, "#ffffff", C.cta] });
      }
      anim(hint, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 700, fill: "forwards" });
      await Promise.race([closed, sleep(3500)]);
    } finally {
      cardOpen = null;
      wrap.removeEventListener("pointerup", onTap);
      wrap.removeEventListener("click", onTap);
      DOC.removeEventListener("keydown", onKey);
      wrap.style.pointerEvents = "none";
      if (!hidden()) play("card");
      anim(dim, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" });
      anim(glow, [{ opacity: opacityOf(glow) || 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" });
      if (red) {
        await anim(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
      } else {
        await anim(wrap, [
          { transform: "translate(0px,0px) scale(1) rotate(0deg)", opacity: 1 },
          { offset: 0.3, transform: "translate(0px," + px(10) + ") scale(1.02) rotate(0deg)", opacity: 1 },
          { transform: "translate(0px," + px(-ch * 0.5) + ") scale(0.55) rotate(-6deg)", opacity: 0 },
        ], { duration: 340, easing: "cubic-bezier(.5,0,.75,.4)", fill: "forwards" });
      }
      rm(wrap); rm(dim); rm(glow);
    }
  }

  // ---------------------------------------------------------------- money
  var tickTok = typeof WeakMap === "function" ? new WeakMap() : null;
  function cashNode(el) {
    if (!el) return null;
    try {
      if (el.matches && el.matches("[data-cash]")) return el;
      return el.querySelector ? el.querySelector("[data-cash]") : null;
    } catch (e) { return null; }
  }
  function tickCash(el, delta, ms, delay) {
    var node = cashNode(el);
    if (!node) return;
    var target = Number(node.getAttribute("data-cash"));
    if (!isFinite(target)) return;
    var txt = node.textContent || "";
    var m = txt.match(/[-−]?\d[\d,]*/);
    var old = m ? Number(m[0].replace(/,/g, "").replace("−", "-")) : NaN;
    if (!isFinite(old) || old === target) old = target - delta;
    if (old === target) return;
    var comma = m ? (m[0].indexOf(",") >= 0 || Math.abs(old) < 1000) : true;
    var fmt = function (v) { v = Math.round(v); return comma ? v.toLocaleString("en-US") : String(v); };
    var write = function (v) { var s = m ? txt.replace(m[0], fmt(v)) : fmt(v); node.textContent = s; return s; };
    var token = {};
    if (tickTok) tickTok.set(node, token);
    var lastWritten = null;
    setTimeout(function () {
      if (tickTok && tickTok.get(node) !== token) return;
      if (node.isConnected === false || String(node.getAttribute("data-cash")) !== String(target)) return; // re-rendered meanwhile
      lastWritten = write(old);
      node.classList.add(target > old ? "fx-cash-up" : "fx-cash-down");
      tween(ms, function (t) {
        if (tickTok && tickTok.get(node) !== token) return;
        if (node.isConnected === false) { token = null; return; }
        if (lastWritten != null && node.textContent !== lastWritten) { token = null; return; }
        lastWritten = write(lerp(old, target, ease.outCubic(t)));
      }).then(function () {
        setTimeout(function () { try { node.classList.remove("fx-cash-up", "fx-cash-down"); } catch (e) { /* ignore */ } }, 350);
      });
    }, delay || 0);
  }
  function bankPoint() {
    var pr = rectOf(call(cfg.potEl));
    return pr ? centre(pr) : boardCentre();
  }
  function coinEl(parent, k) {
    var sz = Math.round(26 * (k || 1));
    var c = mk("div", "fx-coin", parent);
    c.style.width = c.style.height = px(sz);
    c._size = sz;
    if (imgOk("coin")) {
      c.classList.add("fx-coin-art");
      var im = mk("img", "", c); im.alt = ""; im.draggable = false; im.src = IMG.coin.src;
    } else {
      mk("i", "fx-coin-mark", c);
      c._edge = mk("b", "fx-coin-edge", c);
    }
    return c;
  }
  function popEl(el, up) {
    if (!el || still()) return;
    anim(el, [{ scale: "1" }, { offset: 0.35, scale: up ? "1.18" : "0.92" }, { offset: 0.7, scale: up ? "0.97" : "1.04" }, { scale: "1" }],
      { duration: 420, easing: "ease-out" });
  }
  function flashEl(el, cls) {
    if (!el || !el.classList) return;
    try {
      el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
      setTimeout(function () { try { el.classList.remove(cls); } catch (e) { /* ignore */ } }, 700);
    } catch (e) { /* ignore */ }
  }

  async function money(fromEl, toEl, amount) {
    amount = Math.round(Math.abs(Number(amount) || 0));
    var fr = fromEl ? rectOf(fromEl) : null, tr = toEl ? rectOf(toEl) : null;
    var bank = bankPoint();
    var A = fr ? centre(fr) : bank, B = tr ? centre(tr) : bank;
    var T = " " + curShort();
    var red = still();
    var n = amount === 0 ? 0 : (red ? 3 : clamp(Math.round(4 + Math.sqrt(amount) / 2.4), 4, 16));
    var stagger = red ? 40 : 48, flight = red ? 280 : 620;
    var total = n ? (n - 1) * stagger + flight : 400;

    if (fromEl && amount) {
      floatLabel({ x: A.x, y: A.y - 6 }, "−" + fmtNum(amount) + T, "fx-neg");
      tickCash(fromEl, -amount, Math.min(total, 700), 0);
      flashEl(fromEl, "fx-pay-flash");
      popEl(fromEl, false);
    }
    if (toEl && amount) tickCash(toEl, amount, Math.max(260, total - flight * 0.9), flight * 0.9);
    if (!n || Math.hypot(B.x - A.x, B.y - A.y) < 4) {
      if (toEl && amount) { floatLabel({ x: B.x, y: B.y - 6 }, "+" + fmtNum(amount) + T, "fx-pos"); popEl(toEl, true); }
      await sleep(red ? 300 : 600);
      return;
    }
    var L = layer();
    var dist = Math.hypot(B.x - A.x, B.y - A.y);
    var paying = !!fromEl && !toEl;
    var coins = [];
    for (var i = 0; i < n; i++) {
      var c = coinEl(L, rand(0.9, 1.1));
      c.style.opacity = "0";
      // fountain out of the source, then a curved flight into the target
      var a = -Math.PI / 2 + rand(-1.1, 1.1);
      var burst = rand(36, 70);
      var P1 = { x: A.x + Math.cos(a) * burst, y: A.y + Math.sin(a) * burst - 20 };
      var P2 = { x: lerp(A.x, B.x, 0.6) + rand(-30, 30), y: Math.min(A.y, B.y) - (dist * 0.2 + 40) * rand(0.8, 1.2) };
      coins.push({ el: c, s: { x: A.x + rand(-8, 8), y: A.y + rand(-6, 6) }, p1: P1, p2: P2, e: { x: B.x + rand(-6, 6), y: B.y + rand(-5, 5) },
        spin: Math.PI * rand(3, 5.5), start: i * stagger, landed: false, sz: c._size });
    }
    var labelled = false;
    try {
      await tween(total, function (t, el) {
        coins.forEach(function (k, idx) {
          var u = clamp((el - k.start) / flight, 0, 1);
          if (u <= 0) return;
          var e = u < 0.5 ? 0.5 * ease.outCubic(u / 0.5) : 0.5 + 0.5 * ease.inQuad((u - 0.5) / 0.5), v = 1 - e;
          var x = v * v * v * k.s.x + 3 * v * v * e * k.p1.x + 3 * v * e * e * k.p2.x + e * e * e * k.e.x;
          var y = v * v * v * k.s.y + 3 * v * v * e * k.p1.y + 3 * v * e * e * k.p2.y + e * e * e * k.e.y;
          var sc = 0.7 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 1.2));
          if (u > 0.85) sc *= lerp(1, paying ? 0.4 : 0.7, (u - 0.85) / 0.15);
          var cs = Math.abs(Math.cos(k.spin * u));
          k.el.style.transform = "translate(" + px(x - k.sz / 2) + "," + px(y - k.sz / 2) + ") scale(" + f3(sc * (0.2 + 0.8 * cs)) + "," + f3(sc) + ")";
          if (k.el._edge) k.el._edge.style.opacity = f3((1 - cs) * 0.9);
          k.el.style.opacity = String(u < 0.08 ? u / 0.08 : u > 0.94 ? (1 - u) / 0.06 : 1);
          if (u >= 1 && !k.landed) {
            k.landed = true;
            k.el.style.opacity = "0";
            play("coin");
            if (toEl && (idx === 0 || idx === coins.length - 1)) popEl(toEl, true);
            if (!labelled) {
              labelled = true;
              if (toEl) floatLabel({ x: B.x, y: B.y - 6 }, "+" + fmtNum(amount) + T, "fx-pos");
              if (!red) ring(B, 46, paying ? "fx-ring-soft" : "fx-ring-coin", 420);
            }
            if (idx === coins.length - 1 && !red) sparkle(B, { n: 6, spread: 24, colors: [C.coin, "#ffffff"] });
          }
        });
      });
    } finally {
      coins.forEach(function (k) { rm(k.el); });
    }
    await sleep(red ? 80 : 140);
  }

  // ---------------------------------------------------------------- building
  var HOUSE_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M12 32 32 13l20 19v22a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3z" fill="#ffffff"/>' +
    '<path d="M8 33 32 10l24 23" fill="none" stroke="#2bc66f" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<rect x="27" y="40" width="10" height="17" rx="3" fill="#4bb8f5"/><path d="M32 20v9M28 24h8" stroke="#ffc93c" stroke-width="3" stroke-linecap="round"/></svg>';
  var TEMPLE_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 24 32 8l26 16z" fill="#ff5a5f"/><rect x="8" y="24" width="48" height="5" rx="2" fill="#c9363b"/>' +
    '<g fill="#ffffff"><rect x="12" y="30" width="7" height="20" rx="2"/><rect x="23" y="30" width="7" height="20" rx="2"/><rect x="34" y="30" width="7" height="20" rx="2"/><rect x="45" y="30" width="7" height="20" rx="2"/></g>' +
    '<rect x="6" y="50" width="52" height="7" rx="2" fill="#e9d3ae"/><path d="M32 12v8M28 15.5h8" stroke="#ffc93c" stroke-width="3" stroke-linecap="round"/></svg>';

  async function build(squareIndex, level) {
    var r = sqRect(squareIndex);
    if (!r) return;
    level = clamp(Math.round(Number(level) || 1), 1, 5);
    var temple = level >= 5;
    var red = still();
    var size = clamp(Math.max(r.width, r.height) * (temple ? 0.95 : 0.78), 26, temple ? 80 : 60);
    var c = centre(r);
    var L = layer();
    var burst = null;
    if (temple) {
      burst = mk("div", "fx-burst", L);
      var bs = size * 3.4;
      burst.style.width = burst.style.height = px(bs);
      burst.style.left = px(c.x - bs / 2); burst.style.top = px(c.y - bs / 2);
      burst.style.opacity = "0";
    }
    var shadowEl = mk("div", "fx-build-shadow", L);
    shadowEl.style.width = px(size * 0.9); shadowEl.style.height = px(size * 0.3);
    shadowEl.style.left = px(c.x - size * 0.45); shadowEl.style.top = px(c.y + size * 0.22);
    shadowEl.style.opacity = "0";
    var b = mk("div", "fx-build" + (temple ? " fx-build-temple" : ""), L);
    b.style.width = b.style.height = px(size);
    b.style.left = px(c.x - size / 2); b.style.top = px(c.y - size * 0.62);
    var img = new Image();
    img.alt = "";
    img.draggable = false;
    img.onerror = function () { b.innerHTML = temple ? TEMPLE_SVG : HOUSE_SVG; };
    img.src = asset("buildings/" + (temple ? "temple" : "house") + ".svg");
    b.appendChild(img);
    var label = mk("div", "fx-build-label" + (temple ? " fx-build-label-temple" : ""), L);
    label.textContent = temple ? term("hotel", "성전") + " 완성!" : term("house", "기도처") + " " + level;
    label.style.left = px(clamp(c.x, 50, vw() - 50)); label.style.top = px(c.y + size * 0.5);
    label.style.opacity = "0";

    try {
      if (red) {
        await anim(b, [{ opacity: 0, transform: "scale(0.8)" }, { opacity: 1, transform: "scale(1)" }], { duration: 200, fill: "forwards" });
        play("build");
        anim(label, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: "forwards" });
        await sleep(500);
      } else {
        var impacts = [1 / 2.75, 2 / 2.75 - 0.0001, 2.5 / 2.75];
        var amps = [0.26, 0.11, 0.04];
        var fired = 0, drop = clamp(size * 2.2, 70, 150);
        await tween(temple ? 780 : 660, function (t) {
          var bb = ease.outBounce(t);
          var y = -drop * (1 - bb);
          var sq = 0;
          for (var k = 0; k < impacts.length; k++) { var dt = (t - impacts[k]) / 0.035; sq += amps[k] * Math.exp(-dt * dt); }
          var sy = 1 - sq + (t < impacts[0] ? 0.08 * t / impacts[0] : 0), sx = 1 + sq * 0.8;
          b.style.transform = "translateY(" + px(y) + ") scale(" + f3(sx) + "," + f3(sy) + ")";
          b.style.opacity = String(clamp(t / 0.1, 0, 1));
          var hk = clamp(-y / drop, 0, 1);
          shadowEl.style.opacity = f3(0.55 * (1 - hk * 0.7) * clamp(t / 0.1, 0, 1));
          shadowEl.style.transform = "scale(" + f3(1 - hk * 0.5) + ")";
          if (fired === 0 && t >= impacts[0]) {
            fired = 1;
            play("build");
            vibrate(12);
            dust({ x: c.x, y: c.y + size * 0.32 }, { n: 10, spread: size * 0.85, size: size * 0.26 });
            ring({ x: c.x, y: c.y + size * 0.3 }, size * 1.6, "fx-ring-soft", 480, true);
            anim(label, [{ opacity: 0, transform: "translate(-50%,0) translateY(8px) scale(0.6)" }, { opacity: 1, transform: "translate(-50%,0) scale(1)" }],
              { duration: 320, fill: "forwards", easing: EASE_SPRING });
            if (temple) {
              play("good");
              anim(burst, [
                { opacity: 0, transform: "scale(0.3) rotate(0deg)" },
                { offset: 0.25, opacity: 1, transform: "scale(1) rotate(20deg)" },
                { opacity: 0, transform: "scale(1.25) rotate(70deg)" },
              ], { duration: 1300, easing: "ease-out", fill: "forwards" });
              sparkle(c, { n: 12, spread: size * 1.2, scale: 1.3, colors: [C.cta, "#ffffff", C.sea, C.coral] });
            }
          }
        });
        await sleep(temple ? 650 : 380);
      }
      await Promise.all([b, label, shadowEl].map(function (e) { return anim(e, [{ opacity: opacityOf(e) || 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }); }));
    } finally {
      rm(b); rm(label); rm(burst); rm(shadowEl);
    }
  }

  // ---------------------------------------------------------------- ownership flag
  function flagSvg(color) {
    return '<svg viewBox="0 0 64 80" aria-hidden="true">' +
      '<ellipse cx="18" cy="74" rx="11" ry="4" fill="rgba(20,33,61,.18)"/>' +
      '<rect x="15" y="10" width="6" height="64" rx="3" fill="#ffffff" stroke="rgba(20,33,61,.18)" stroke-width="1"/>' +
      '<circle cx="18" cy="9" r="6" fill="' + C.cta + '" stroke="' + C.ctaEdge + '" stroke-width="2"/>' +
      '<g class="fx-flag-cloth"><path d="M21 14h34c2 0 3 2 2 4l-6 9 6 9c1 2 0 4-2 4H21z" fill="' + color + '"/>' +
      '<path d="M21 14h34c2 0 3 2 2 4l-1 1.5H21z" fill="rgba(255,255,255,.35)"/>' +
      '<path d="M21 40V14" stroke="rgba(0,0,0,.12)" stroke-width="2"/>' +
      '<circle cx="36" cy="27" r="6" fill="#ffffff"/></g></svg>';
  }
  function safeColor(c) { return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]+)$/i.test(String(c || "").trim()) ? String(c).trim() : C.blue; }
  async function stamp(squareIndex, color) {
    var r = sqRect(squareIndex);
    if (!r) return;
    color = safeColor(color);
    var red = still();
    var size = clamp(Math.max(r.width, r.height) * 0.9, 34, 76);
    var c = centre(r), L = layer();
    var flag = mk("div", "fx-flag", L);
    flag.style.width = px(size * 0.8); flag.style.height = px(size);
    flag.style.left = px(c.x - size * 0.8 * (18 / 64)); flag.style.top = px(c.y - size * (74 / 80));
    flag.innerHTML = flagSvg(color);
    try {
      if (red) {
        await anim(flag, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: "forwards" });
        play("stamp");
        await sleep(450);
      } else {
        flag.style.opacity = "0";
        await anim(flag, [
          { opacity: 0, transform: "translateY(" + px(-size * 1.4) + ") scale(0.7,1.15)", easing: "cubic-bezier(.55,0,.9,.5)" },
          { offset: 0.55, opacity: 1, transform: "translateY(0px) scale(1.18,0.78)", easing: EASE_SPRING },
          { offset: 0.8, opacity: 1, transform: "translateY(" + px(-size * 0.06) + ") scale(0.95,1.06)" },
          { opacity: 1, transform: "translateY(0px) scale(1,1)" },
        ], { duration: 460, fill: "forwards" });
        play("stamp");
        vibrate(10);
        ring(c, size * 1.5, "fx-ring-pc", 560, true, color);
        sparkle({ x: c.x, y: c.y - size * 0.45 }, { n: 10, spread: size * 0.9, colors: [color, "#ffffff", C.cta] });
        dust({ x: c.x, y: c.y }, { n: 5, spread: size * 0.45, size: size * 0.18 });
        await sleep(700);
      }
      await anim(flag, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.85) translateY(-6px)" }], { duration: 240, fill: "forwards" });
    } finally { rm(flag); }
  }

  // ---------------------------------------------------------------- banner (white glass pill + colored accent)
  var TONE_ICON = {
    turn: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4.5" fill="#fff"/><circle cx="9" cy="9" r="1.7" fill="currentColor"/><circle cx="15" cy="15" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/></svg>',
    good: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bad: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v8" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><circle cx="12" cy="18.2" r="1.9" fill="#fff"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="6.6" r="1.9" fill="#fff"/><path d="M12 11v7.5" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>',
  };
  async function banner(text, opts) {
    opts = opts || {};
    var tone = ["turn", "good", "bad", "info"].indexOf(opts.tone) >= 0 ? opts.tone : "info";
    var bc = boardCentre(), L = layer(), w = vw();
    var el = mk("div", "fx-banner fx-tone-" + tone, L);
    el.style.left = px(clamp(bc.x, w * 0.5 - 40, w * 0.5 + 40)); el.style.top = px(clamp(bc.y - 20, 90, Math.max(90, vh() - 90)));
    el.style.maxWidth = px(Math.min(w - 24, 520));
    var ic = mk("span", "fx-banner-icon", el); ic.innerHTML = TONE_ICON[tone];
    var span = mk("span", "fx-banner-text", el);
    span.textContent = String(text == null ? "" : text);
    mk("b", "fx-banner-shine", el);
    play(tone === "turn" ? "chime" : tone === "good" ? "good" : tone === "bad" ? "bad" : "flip");
    var base = "translate(-50%,-50%) ";
    try {
      if (still()) {
        await anim(el, [{ opacity: 0, transform: base }, { offset: 0.15, opacity: 1, transform: base }, { offset: 0.85, opacity: 1, transform: base }, { opacity: 0, transform: base }],
          { duration: 1100, fill: "forwards" });
      } else {
        await anim(el, [
          { transform: base + "translateY(-28px) scale(0.55)", opacity: 0, easing: EASE_SPRING },
          { offset: 0.24, transform: base + "translateY(0px) scale(1)", opacity: 1 },
          { offset: 0.82, transform: base + "translateY(0px) scale(1)", opacity: 1, easing: "cubic-bezier(.5,0,.75,.3)" },
          { transform: base + "translateY(-18px) scale(0.9)", opacity: 0 },
        ], { duration: 1450, fill: "forwards" });
      }
    } finally { rm(el); }
  }

  // ---------------------------------------------------------------- confetti
  var CONFETTI = [C.cta, C.sea, C.red, C.go, C.blue, C.pink, C.violet, C.coral, C.sky, C.coin, "#ffffff"];
  async function confetti() {
    var L = layer();
    var red = still();
    var w = vw(), h = vh();
    var dpr = Math.min(2, W.devicePixelRatio || 1);
    var cv = mk("canvas", "fx-confetti", L);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = px(w); cv.style.height = px(h);
    var ctx = null;
    try { ctx = cv.getContext("2d"); } catch (e) { ctx = null; }
    var bc = boardCentre();
    var rays = mk("div", "fx-rays", L);
    var rs = Math.max(w, h) * 1.6;
    rays.style.width = rays.style.height = px(rs);
    rays.style.left = px(bc.x - rs / 2); rays.style.top = px(bc.y - rs / 2);
    play("win");
    anim(rays, [
      { opacity: 0, transform: "scale(0.6) rotate(0deg)" },
      { offset: 0.2, opacity: 1, transform: "scale(1) rotate(12deg)" },
      { offset: 0.75, opacity: 0.8, transform: "scale(1.05) rotate(45deg)" },
      { opacity: 0, transform: "scale(1.1) rotate(60deg)" },
    ], { duration: red ? 1500 : 3200, easing: "ease-out", fill: "forwards" });

    var N = red ? 40 : 180, parts = [];
    for (var i = 0; i < N; i++) {
      var mode = i % 5;
      var p = { c: CONFETTI[i % CONFETTI.length], w: rand(7, 12), h: rand(10, 17), rot: rand(0, 6.28), vr: rand(-9, 9), ph: rand(0, 6.28), vph: rand(6, 14), shape: i % 7 === 0 ? 1 : i % 9 === 0 ? 2 : 0 };
      if (mode < 2) { p.x = rand(-10, w * 0.12); p.y = h + 10; p.vx = rand(200, 560); p.vy = -rand(950, 1500); }
      else if (mode < 4) { p.x = w - rand(-10, w * 0.12); p.y = h + 10; p.vx = -rand(200, 560); p.vy = -rand(950, 1500); }
      else { p.x = rand(0, w); p.y = -rand(10, 200); p.vx = rand(-40, 40); p.vy = rand(0, 120); }
      p.delay = mode === 4 ? rand(0, 0.6) : rand(0, 0.25);
      parts.push(p);
    }
    var dur = red ? 1500 : 3200, last = 0;
    try {
      if (ctx) {
        await tween(dur, function (t, el) {
          var dt = Math.min(0.05, (el - last) / 1000); last = el;
          var sec = el / 1000;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.globalAlpha = t > 0.8 ? (1 - t) / 0.2 : 1;
          for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            if (sec < p.delay) continue;
            var drag = 1 - 2.4 * dt;
            p.vx *= drag; p.vy = p.vy * drag + 1500 * dt;
            p.x += (p.vx + Math.sin(p.ph) * 40) * dt; p.y += p.vy * dt;
            p.rot += p.vr * dt; p.ph += p.vph * dt;
            if (p.y > h + 30) continue;
            ctx.save();
            ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.ph));
            ctx.fillStyle = p.c;
            if (p.shape === 1) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 6.283); ctx.fill(); }
            else if (p.shape === 2) { ctx.beginPath(); ctx.moveTo(0, -p.w * 0.6); ctx.lineTo(p.w * 0.55, p.w * 0.45); ctx.lineTo(-p.w * 0.55, p.w * 0.45); ctx.closePath(); ctx.fill(); }
            else if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, Math.min(p.w, p.h) * 0.25); ctx.fill(); }
            else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
            ctx.restore();
          }
        });
      } else {
        await sleep(dur);
      }
    } finally { rm(cv); rm(rays); }
  }

  // ---------------------------------------------------------------- shake
  async function shake() {
    if (still()) return;
    var el = cfg.boardEl || cfg.root;
    if (!el) return;
    vibrate(35);
    var base = "";
    try { var t = W.getComputedStyle(el).transform; base = t && t !== "none" ? " " + t : ""; } catch (e) { base = ""; }
    var k = [[0, 0, 0], [-8, 3, -0.6], [7, -4, 0.5], [-5, 2, -0.3], [4, 2, 0.2], [-2, -1, 0], [0, 0, 0]];
    await anim(el, k.map(function (o) { return { transform: "translate(" + o[0] + "px," + o[1] + "px) rotate(" + o[2] + "deg)" + base }; }),
      { duration: 400, easing: "ease-out" });
  }

  // ---------------------------------------------------------------- v2: grace (은혜의 탕감) — warm light burst
  var DOVE_SVG = '<svg viewBox="0 0 80 50" aria-hidden="true">' +
    '<path class="fx-dove-body" d="M4 40c4-4 5-7 4-10 10-4 22-4 36-2 8-4 15-6 22-4 4 1 6 3 10 3-4 2-7 3-10 4-6 7-18 9-30 7-10-1-20-2-32 2z" fill="currentColor"/>' +
    '<g class="fx-dove-wing"><path d="M30 30c-2-12 4-22 18-28-2 10-2 18 2 26z" fill="currentColor"/></g>' +
    '<circle cx="68" cy="26.5" r="1.4" fill="#14213d"/><path d="M74 27l4 1-4 1z" fill="#ff8a65"/></svg>';

  async function grace(playerId) {
    var target = call(cfg.cashEl, playerId), tokEl = call(cfg.tokenEl, playerId);
    var tr = rectOf(target) || rectOf(tokEl);
    var p = tr ? centre(tr) : boardCentre();
    var red = still();
    var L = layer(), w = vw();
    var bs = clamp(Math.min(w, vh()) * 0.7, 220, 420);
    var burst = mk("div", "fx-grace-burst", L);
    burst.style.width = burst.style.height = px(bs);
    burst.style.left = px(p.x - bs / 2); burst.style.top = px(p.y - bs / 2);
    burst.style.opacity = "0";
    var core = mk("div", "fx-grace-core", L);
    var cs = bs * 0.42;
    core.style.width = core.style.height = px(cs);
    core.style.left = px(p.x - cs / 2); core.style.top = px(p.y - cs / 2);
    core.style.opacity = "0";
    var label = mk("div", "fx-grace-text", L);
    label.textContent = "은혜의 탕감";
    var ly = p.y < 120 ? p.y + (tr ? tr.height / 2 : 0) + 34 : p.y - (tr ? tr.height / 2 : 0) - 40;
    label.style.left = px(clamp(p.x, 90, w - 90)); label.style.top = px(ly);
    label.style.opacity = "0";
    var dove = mk("div", "fx-dove", L);
    var ds = clamp(bs * 0.18, 44, 70);
    dove.style.width = px(ds); dove.style.height = px(ds * 0.625);
    dove.innerHTML = DOVE_SVG;
    dove.style.opacity = "0";
    play("grace");
    try {
      anim(burst, [{ opacity: 0, transform: "scale(0.3) rotate(0deg)" }, { offset: 0.3, opacity: 1, transform: "scale(1) rotate(15deg)" }, { opacity: 0.85, transform: "scale(1.06) rotate(40deg)" }],
        { duration: red ? 250 : 2200, easing: "ease-out", fill: "forwards" });
      anim(core, [{ opacity: 0, transform: "scale(0.2)" }, { offset: 0.4, opacity: 1, transform: "scale(1.15)" }, { opacity: 0.9, transform: "scale(1)" }],
        { duration: red ? 200 : 700, easing: EASE_OUT, fill: "forwards" });
      anim(label, [{ opacity: 0, transform: "translate(-50%,-50%) translateY(10px) scale(0.6)" },
        { opacity: 1, transform: "translate(-50%,-50%) translateY(0px) scale(1)" }],
      { duration: red ? 200 : 520, delay: red ? 0 : 300, easing: EASE_SPRING, fill: "forwards" });
      if (red) {
        dove.style.transform = "translate(" + px(p.x - ds / 2) + "," + px(Math.max(4, p.y - ds * 1.6)) + ")";
        await anim(dove, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: "forwards" });
        await sleep(900);
      } else {
        ring(p, bs * 0.5, "fx-ring-warm", 900);
        sparkle(p, { n: 14, spread: bs * 0.32, scale: 1.3, colors: [C.coral, C.pink, C.cta, "#ffffff"] });
        var tk = rectOf(tokEl);
        if (tk && tokEl !== target) { ring(centre(tk), clamp(tk.width * 2.6, 44, 90), "fx-ring-warm", 800); sparkle(centre(tk), { n: 6, spread: 20, colors: [C.coral, "#ffffff"] }); }
        // the dove glides in, hovers over the light, then rises away
        var hover = { x: p.x - ds / 2, y: Math.max(6, p.y - ds * 1.7) };
        var from = { x: p.x - ds / 2 - Math.min(120, w * 0.28), y: -ds };
        var ctrl = { x: p.x - ds / 2 + 40, y: lerp(from.y, hover.y, 0.35) };
        await tween(850, function (t) {
          var e = ease.outCubic(t), u = 1 - e;
          var x = u * u * from.x + 2 * u * e * ctrl.x + e * e * hover.x;
          var y = u * u * from.y + 2 * u * e * ctrl.y + e * e * hover.y;
          dove.style.opacity = String(clamp(t / 0.25, 0, 1));
          dove.style.transform = "translate(" + px(x) + "," + px(y) + ") rotate(" + f3(lerp(18, -4, e)) + "deg)";
        });
        await tween(700, function (t) {
          var bob = Math.sin(t * Math.PI * 2) * 3;
          dove.style.transform = "translate(" + px(hover.x) + "," + px(hover.y + bob) + ") rotate(" + f3(-4 + Math.sin(t * Math.PI * 2) * 2) + "deg)";
        });
        var away = { x: hover.x + Math.min(140, w * 0.3), y: -ds * 1.4 };
        await tween(700, function (t) {
          var e = ease.inCubic(t);
          dove.style.transform = "translate(" + px(lerp(hover.x, away.x, e)) + "," + px(lerp(hover.y, away.y, e)) + ") rotate(" + f3(lerp(-4, -22, e)) + "deg)";
          dove.style.opacity = String(1 - clamp((t - 0.55) / 0.45, 0, 1));
        });
      }
      await Promise.all([burst, core, label, dove].map(function (e) {
        return anim(e, [{ opacity: opacityOf(e) || 1 }, { opacity: 0 }], { duration: red ? 200 : 500, fill: "forwards" });
      }));
    } finally { rm(burst); rm(core); rm(label); rm(dove); }
  }

  // ---------------------------------------------------------------- v2: pause / resume
  var LAMP_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<g class="fx-lamp-flame"><path d="M33 7c4 6 7 10 7 15a7 7 0 0 1-14 0c0-5 3-9 7-15z" fill="#ff8a65"/>' +
    '<path d="M33 14c2 3 3.5 5.5 3.5 8a3.5 3.5 0 0 1-7 0c0-2.5 1.5-5 3.5-8z" fill="#ffd34d"/></g>' +
    '<path d="M8 38c6-4 16-6 26-6 9 0 15 2 20 5l6-3c-1 4-3 7-6 8-4 6-12 9-21 9-11 0-20-4-25-11z" fill="#f2d6a2"/>' +
    '<path d="M10 39c6 6 14 9 24 9s16-3 20-7" fill="none" stroke="#c9a877" stroke-width="2.4" stroke-linecap="round"/>' +
    '<path d="M24 50h20l3 6H21z" fill="#e9d3ae"/><path d="M30 30h6v4h-6z" fill="#c9a877"/></svg>';
  var pauseSt = null;
  function pauseHost() {
    var b = cfg.boardEl;
    try {
      if (b && b.isConnected !== false && b.appendChild) {
        var pos = W.getComputedStyle(b).position;
        if (pos && pos !== "static") return { host: b, inBoard: true };
      }
    } catch (e) { /* ignore */ }
    return { host: layer(), inBoard: false };
  }
  function placePause(st) {
    if (!st || st.inBoard) return;
    var r = boardRect();
    st.el.style.left = px(r.left); st.el.style.top = px(r.top);
    st.el.style.width = px(r.width); st.el.style.height = px(r.height);
  }
  async function pause(on) {
    var red = still();
    if (on === false || on === 0) {
      var st = pauseSt;
      pauseSt = null;
      if (!st) return;
      try { W.removeEventListener("resize", st.onResize); } catch (e) { /* ignore */ }
      play("unpause");
      st.el.classList.add("fx-pause-off");
      var glow = mk("div", "fx-pause-glow", st.el);
      anim(glow, [{ opacity: 0 }, { offset: 0.35, opacity: 1 }, { opacity: 0 }], { duration: red ? 300 : 800, fill: "forwards" });
      await anim(st.el, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 250 : 700, easing: "ease-in-out", fill: "forwards" });
      rm(st.el);
      return;
    }
    if (pauseSt && pauseSt.el.isConnected !== false) return; // already showing
    if (pauseSt) { try { W.removeEventListener("resize", pauseSt.onResize); } catch (e) { /* ignore */ } pauseSt = null; }
    var h = pauseHost();
    var el = mk("div", "fx-pause" + (h.inBoard ? " fx-pause-inboard" : ""), h.host);
    el.setAttribute("aria-hidden", "true");
    var card = mk("div", "fx-pause-card", el);
    var lamp = mk("div", "fx-lamp", card);
    mk("div", "fx-lamp-halo", lamp);
    var art = mk("div", "fx-lamp-art", lamp); art.innerHTML = LAMP_SVG;
    var text = mk("div", "fx-pause-text", card); text.textContent = "저장되었어요";
    var st2 = { el: el, inBoard: h.inBoard, onResize: null };
    st2.onResize = function () { placePause(st2); };
    try { W.addEventListener("resize", st2.onResize); } catch (e) { /* ignore */ }
    placePause(st2);
    pauseSt = st2;
    play("lamp");
    anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 250 : 600, easing: "ease-out", fill: "forwards" });
    await anim(card, [{ opacity: 0, transform: "translateY(14px) scale(0.85)" }, { opacity: 1, transform: "translateY(0px) scale(1)" }],
      { duration: red ? 200 : 520, delay: red ? 0 : 150, easing: EASE_SPRING, fill: "both" });
    await sleep(red ? 200 : 300);
    // the words rest a while, then the card shrinks to just the glowing lamp so the table stays calm
    setTimeout(function () {
      if (pauseSt !== st2) return;
      card.classList.add("fx-pause-card-min");
      anim(text, [{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: "forwards" });
    }, 2600);
  }

  // ---------------------------------------------------------------- v2: supply counter pulse
  async function supplyPulse(kind, opts) {
    opts = opts || {};
    var el = call(cfg.supplyEl, kind === "hotel" ? "hotel" : "house");
    var r = rectOf(el);
    if (!r) return;
    var red = still();
    play("pulse");
    var c = centre(r);
    if (!red) ring(c, clamp(Math.max(r.width, r.height) * 1.5, 28, 70), kind === "hotel" ? "fx-ring-red" : "fx-ring-go", 460);
    var d = Number(opts.delta);
    if (d) floatLabel({ x: c.x, y: c.y - r.height * 0.7 }, (d > 0 ? "+" : "−") + Math.abs(d), d > 0 ? "fx-pos fx-small" : "fx-neg fx-small");
    await anim(el, red ? [{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }] :
      [{ scale: "1" }, { offset: 0.35, scale: "1.24" }, { offset: 0.7, scale: "0.95" }, { scale: "1" }],
    { duration: red ? 300 : 460, easing: "ease-out" });
  }

  // ---------------------------------------------------------------- v2: auction gavel
  var GAVEL_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<path d="M30 31 55 56" stroke="#c98a4b" stroke-width="7" stroke-linecap="round"/>' +
    '<path d="M30 31 55 56" stroke="#e8b27a" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>' +
    '<g transform="rotate(45 24 25)"><rect x="9" y="16" width="30" height="18" rx="6" fill="#b06d38"/>' +
    '<rect x="9" y="16" width="6" height="18" rx="3" fill="#ffc93c"/><rect x="33" y="16" width="6" height="18" rx="3" fill="#ffc93c"/>' +
    '<rect x="15" y="18.5" width="18" height="3.5" rx="1.75" fill="#d99561" opacity=".9"/></g></svg>';

  async function auctionGavel(squareIndex, winnerColor, opts) {
    opts = opts || {};
    var r = sqRect(squareIndex);
    var c = r ? centre(r) : boardCentre();
    var cell = r ? Math.max(14, Math.min(r.width, r.height)) : 40;
    var red = still();
    var L = layer(), w = vw();
    var color = safeColor(winnerColor || C.blue);
    var gs = clamp(cell * 1.9, 56, 90);
    var side = c.x > w - gs * 1.2 ? -1 : 1;
    var block = mk("div", "fx-gavel-block", L);
    block.style.width = px(gs * 0.62); block.style.height = px(gs * 0.2);
    block.style.left = px(c.x - gs * 0.31); block.style.top = px(c.y + cell * 0.08);
    var gavel = mk("div", "fx-gavel", L);
    gavel.style.width = gavel.style.height = px(gs);
    gavel.style.left = px(c.x - gs * (side > 0 ? 0.37 : 0.63)); gavel.style.top = px(c.y - gs * 0.55);
    gavel.style.transformOrigin = side > 0 ? "86% 88%" : "14% 88%";
    gavel.innerHTML = GAVEL_SVG;
    if (side < 0 && gavel.firstChild && gavel.firstChild.setAttribute) gavel.firstChild.setAttribute("style", "transform:scaleX(-1)");
    var st = mk("div", "fx-sold", L);
    st.textContent = opts.text || "낙찰!";
    st.style.left = px(clamp(c.x, 64, w - 64)); st.style.top = px(c.y - cell * 0.15 - 34);
    st.style.setProperty("--pc", color);
    st.style.opacity = "0";
    var up = (side > 0 ? 1 : -1) * 48;
    try {
      if (red) {
        gavel.style.opacity = "0";
        await anim(gavel, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: "forwards" });
        play("gavel");
        await anim(st, [{ opacity: 0, transform: "translate(-50%,-50%) rotate(-6deg)" }, { opacity: 1, transform: "translate(-50%,-50%) rotate(-6deg)" }],
          { duration: 160, fill: "forwards" });
        await sleep(700);
      } else {
        await anim(block, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0px)" }], { duration: 180, fill: "forwards" });
        await anim(gavel, [
          { opacity: 0, transform: "rotate(" + up + "deg)" },
          { offset: 0.25, opacity: 1, transform: "rotate(" + up + "deg)" },
          { offset: 0.42, opacity: 1, transform: "rotate(" + (up * 0.15) + "deg)", easing: "cubic-bezier(.2,.8,.3,1)" },
          { offset: 0.62, opacity: 1, transform: "rotate(" + (up * 1.25) + "deg)", easing: "cubic-bezier(.6,0,.9,.4)" },
          { opacity: 1, transform: "rotate(" + (-up * 0.06) + "deg)" },
        ], { duration: 720, fill: "forwards" });
        play("gavel");
        vibrate(20);
        ring(c, cell * 2, "fx-ring-soft", 420, true);
        dust({ x: c.x, y: c.y + cell * 0.18 }, { n: 7, spread: cell * 0.7, size: cell * 0.22 });
        anim(gavel, [
          { transform: "rotate(" + (-up * 0.06) + "deg)" },
          { offset: 0.4, transform: "rotate(" + (up * 0.22) + "deg)" },
          { transform: "rotate(" + (up * 0.12) + "deg)" },
        ], { duration: 320, easing: "ease-out", fill: "forwards" });
        await anim(st, [
          { opacity: 0, transform: "translate(-50%,-50%) rotate(-14deg) scale(0.3)" },
          { offset: 0.6, opacity: 1, transform: "translate(-50%,-50%) rotate(-4deg) scale(1.18)" },
          { opacity: 1, transform: "translate(-50%,-50%) rotate(-6deg) scale(1)" },
        ], { duration: 360, easing: "ease-out", fill: "forwards" });
        play("stamp");
        sparkle({ x: clamp(c.x, 64, w - 64), y: c.y - cell * 0.15 - 34 }, { n: 9, spread: 46, colors: [color, C.cta, "#ffffff"] });
        await sleep(800);
      }
      await Promise.all([gavel, block, st].map(function (e) {
        return anim(e, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" });
      }));
    } finally { rm(gavel); rm(block); rm(st); }
  }

  // ---------------------------------------------------------------- v2: bot thinking dots
  var thinkers = {};
  function stopThinker(pid, fade) {
    var t = thinkers[pid];
    if (!t) return Promise.resolve();
    delete thinkers[pid];
    t.alive = false;
    if (t.raf && W.cancelAnimationFrame) { try { W.cancelAnimationFrame(t.raf); } catch (e) { /* ignore */ } }
    if (!fade) { rm(t.el); return Promise.resolve(); }
    return anim(t.el, [{ opacity: Number(t.el.style.opacity) || 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" })
      .then(function () { rm(t.el); });
  }
  function thinkerVisible(tokEl, p) {
    try {
      if (typeof DOC.elementFromPoint !== "function") return true;
      var hit = DOC.elementFromPoint(p.x, p.y);
      if (!hit) return false;
      if (hit === tokEl || (tokEl.contains && tokEl.contains(hit)) || (hit.contains && hit.contains(tokEl))) return true;
      var b = cfg.boardEl;
      return !!(b && (b === hit || (b.contains && b.contains(hit))));
    } catch (e) { return true; }
  }
  async function thinking(playerId, on) {
    if (on === false || on === 0) return stopThinker(playerId, true);
    if (thinkers[playerId]) return;
    var L = layer();
    var el = mk("div", "fx-think" + (reduced() ? " fx-think-still" : ""), L);
    for (var i = 0; i < 3; i++) { var d = mk("i", "", el); d.style.animationDelay = (i * 0.16) + "s"; }
    el.style.opacity = "0";
    var t = { el: el, alive: true, raf: 0, last: "", vis: true, checkAt: 0 };
    thinkers[playerId] = t;
    function place(now) {
      if (!t.alive) return;
      var tokEl = call(cfg.standEl, playerId) || call(cfg.tokenEl, playerId), r = rectOf(tokEl);
      var key = "";
      if (r) {
        var p = centre(r);
        if (!now || now - t.checkAt > 300) { t.checkAt = now || 0; t.vis = thinkerVisible(tokEl, p); }
        key = Math.round(p.x) + "," + Math.round(r.top) + "," + (t.vis ? 1 : 0);
        if (key !== t.last) {
          t.last = key;
          el.style.transform = "translate(" + px(p.x) + "," + px(r.top - 6) + ")";
          el.style.visibility = t.vis ? "visible" : "hidden";
        }
      } else if (t.last !== "none") { t.last = "none"; el.style.visibility = "hidden"; }
      if (typeof W.requestAnimationFrame === "function") t.raf = W.requestAnimationFrame(place);
    }
    place(0);
    await anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 100 : 220, fill: "forwards" });
    if (t.alive) el.style.opacity = "1";
  }

  // ---------------------------------------------------------------- v2: spotlight on a square
  var focusPrev = null;
  async function focus(squareIndex) {
    var r = sqRect(squareIndex);
    if (!r) return;
    if (focusPrev) { try { focusPrev(); } catch (e) { /* ignore */ } focusPrev = null; }
    var red = still();
    var br = boardRect(), c = centre(r), L = layer();
    var cell = Math.max(r.width, r.height);
    var rad = clamp(cell * 0.95, 24, 80);
    var spot = mk("div", "fx-focus", L);
    spot.style.left = px(br.left); spot.style.top = px(br.top);
    spot.style.width = px(br.width); spot.style.height = px(br.height);
    var lx = c.x - br.left, ly = c.y - br.top;
    spot.style.background = "radial-gradient(circle at " + px(lx) + " " + px(ly) + ", rgba(255,255,255,.18) 0, rgba(255,255,255,0) " +
      px(rad) + ", rgba(20,33,61,.38) " + px(rad * 1.7) + ", rgba(20,33,61,.48) 100%)";
    spot.style.opacity = "0";
    var arrow = mk("div", "fx-focus-arrow", L);
    var aw = clamp(cell * 0.6, 18, 30);
    arrow.style.width = px(aw); arrow.style.height = px(aw * 0.78);
    arrow.style.left = px(c.x - aw / 2);
    arrow.style.top = px(c.y - r.height / 2 - aw * 1.05);
    arrow.style.opacity = "0";
    var stop = false, stopNow;
    var stopP = new Promise(function (res) { stopNow = res; });
    var mine = function () { stop = true; stopNow(); };
    focusPrev = mine;
    play("focus");
    try {
      anim(spot, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 150 : 320, easing: "ease-out", fill: "forwards" });
      if (red) {
        arrow.style.opacity = "1";
        await Promise.race([sleep(1100), stopP]);
      } else {
        ring(c, rad * 2, "fx-ring-sea", 700);
        await Promise.race([stopP, tween(1300, function (t) {
          if (stop) return;
          var bob = Math.abs(Math.sin(t * Math.PI * 3)) * aw * 0.35;
          arrow.style.opacity = String(clamp(t / 0.12, 0, 1));
          arrow.style.transform = "translateY(" + px(-bob) + ")";
        })]);
        if (!stop) ring(c, rad * 1.6, "fx-ring-sea", 600);
        if (!stop) await sleep(250);
      }
      await Promise.all([
        anim(spot, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 150 : 380, fill: "forwards" }),
        anim(arrow, [{ opacity: Number(arrow.style.opacity) || 1 }, { opacity: 0 }], { duration: red ? 150 : 280, fill: "forwards" }),
      ]);
    } finally {
      rm(spot); rm(arrow);
      if (focusPrev === mine) focusPrev = null;
    }
  }

  // ---------------------------------------------------------------- public API
  function init(o) {
    o = o || {};
    CFG_KEYS.forEach(function (k) { if (k in o) cfg[k] = o[k]; });
    if (o.assetBase) { ASSET_BASE = String(o.assetBase).replace(/\/?$/, "/"); IMG = {}; }
    preload("coin", "icons/coin.svg");
    layer();
    return Promise.resolve();
  }
  function setSound(on) {
    S.on = !!on;
    try { localStorage.setItem("pl.sound", S.on ? "1" : "0"); } catch (e) { /* ignore */ }
    if (S.on) { unlock(); setTimeout(function () { play("coin"); }, 60); }
    return Promise.resolve(S.on);
  }
  function sound(name, o) { try { play(name, o); } catch (e) { warn(e); } return Promise.resolve(); }
  function clear() {
    clearDice();
    if (cardOpen) { try { cardOpen(); } catch (e) { /* ignore */ } }
    Object.keys(thinkers).forEach(function (pid) { stopThinker(pid, false); });
    if (focusPrev) { try { focusPrev(); } catch (e) { /* ignore */ } focusPrev = null; }
    if (pauseSt) { try { W.removeEventListener("resize", pauseSt.onResize); } catch (e) { /* ignore */ } rm(pauseSt.el); pauseSt = null; }
    if (layerEl) { try { layerEl.innerHTML = ""; } catch (e) { /* ignore */ } }
    return Promise.resolve();
  }

  W.FX = {
    init: init,
    rollDice: safe(rollDice, 4000),
    hopToken: safe(hopToken, 9000),
    cardFlip: safe(cardFlip, 7500),
    money: safe(money, 4000),
    build: safe(build, 4000),
    stamp: safe(stamp, 3000),
    banner: safe(banner, 3000),
    confetti: safe(confetti, 5000),
    shake: safe(shake, 1500),
    // v2
    grace: safe(grace, 5000),
    pause: safe(pause, 3000),
    supplyPulse: safe(supplyPulse, 1500),
    auctionGavel: safe(auctionGavel, 3500),
    thinking: safe(thinking, 1000),
    focus: safe(focus, 3000),
    isPaused: function () { return !!pauseSt; },
    sound: sound,
    setSound: setSound,
    isSoundOn: function () { return !!S.on; },
    clear: clear,
    // testing helpers
    setReducedMotion: function (v) { reducedOverride = v == null ? null : !!v; },
    isReducedMotion: reduced,
    _faceUp: faceUp, _mVec: mVec, _FACE_N: FACE_N, _simulateThrow: simulateThrow,
    _throwPlan: throwPlan, _planAt: planAt,
  };
})();
