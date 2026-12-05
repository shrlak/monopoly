/* 약속의 땅 — FX: board-game animations and synthesized sound.
 * Vanilla JS, no dependencies, no audio files. Exposes window.FX (see CONTRACT.md "UI module API").
 * Every public function returns a Promise that always resolves (never rejects, never hangs),
 * even when elements are missing. Motion uses transform/opacity only (rAF or Web Animations).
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

  var cfg = { root: null, boardEl: null, squareRect: null, tokenEl: null, cashEl: null, potEl: null, supplyEl: null };
  var reducedOverride = null;
  var mq = null;
  try { mq = W.matchMedia ? W.matchMedia("(prefers-reduced-motion: reduce)") : null; } catch (e) { mq = null; }
  function reduced() { return reducedOverride != null ? reducedOverride : !!(mq && mq.matches); }
  function hidden() { return DOC.hidden === true; }

  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var rand = function (a, b) { return a + Math.random() * (b - a); };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms)); }); };
  function warn(e) { try { if (W.console) console.warn("[FX]", e); } catch (_) { /* ignore */ } }

  var ease = {
    linear: function (t) { return t; },
    outCubic: function (t) { return 1 - Math.pow(1 - t, 3); },
    inCubic: function (t) { return t * t * t; },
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

  function rectOf(el) {
    try {
      if (!el || typeof el.getBoundingClientRect !== "function") return null;
      var r = el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) return null;
      return r;
    } catch (e) { return null; }
  }
  function call(fn, arg) { try { return typeof fn === "function" ? fn(arg) : null; } catch (e) { warn(e); return null; } }
  function sqRect(i) {
    var r = call(cfg.squareRect, i);
    if (r && isFinite(r.left) && isFinite(r.top) && (r.width || r.height)) return r;
    return null;
  }
  function centre(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  function viewRect() {
    var w = W.innerWidth || 360, h = W.innerHeight || 640;
    return { left: 0, top: 0, width: w, height: h, right: w, bottom: h };
  }
  function boardRect() { return rectOf(cfg.boardEl) || rectOf(cfg.root) || viewRect(); }
  function boardCentre() { return centre(boardRect()); }
  function wildIndex() {
    var B = W.BOARD;
    if (B && typeof B.WILDERNESS === "number") return B.WILDERNESS;
    if (B && Array.isArray(B.SQUARES)) for (var i = 0; i < B.SQUARES.length; i++) if (B.SQUARES[i] && B.SQUARES[i].type === "wilderness") return i;
    return -1; // unknown: never guess an index
  }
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

  // ---------------------------------------------------------------- sound (WebAudio synth)
  var S = { on: false, ctx: null, out: null, noise: null, lastCoin: 0 };
  try { S.on = W.localStorage && localStorage.getItem("pl.sound") === "1"; } catch (e) { S.on = false; }

  function ensureCtx() {
    if (S.ctx) return S.ctx;
    var AC = W.AudioContext || W.webkitAudioContext;
    if (!AC) return null;
    try {
      var c = new AC();
      var comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4;
      var master = c.createGain(); master.gain.value = 0.6;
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
    var c = S.ctx, t0 = c.currentTime + (o.t || 0), a = o.a || 0.005, d = o.d || 0.2;
    var osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f || 440, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t0 + a + d);
    if (o.detune) osc.detune.value = o.detune;
    envelope(g, t0, a, d, o.v || 0.2);
    osc.connect(g); g.connect(S.out);
    osc.start(t0); osc.stop(t0 + a + d + 0.05);
  }
  function noise(o) {
    var c = S.ctx, t0 = c.currentTime + (o.t || 0), a = o.a || 0.003, d = o.d || 0.1;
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

  var SOUNDS = {
    rattle: function () { // dice shaken in the hand
      for (var i = 0; i < 7; i++) noise({ t: i * 0.032 + rand(0, 0.012), d: 0.025, v: rand(0.08, 0.16), f: rand(2600, 4200), q: 3 });
    },
    hit: function (o) { // die hits the table
      var v = clamp((o && o.v) || 0.7, 0.05, 1);
      noise({ d: 0.045, v: 0.32 * v, f: rand(1800, 2600), q: 1.4 });
      tone({ type: "triangle", f: rand(210, 250), f2: 110, d: 0.07, v: 0.28 * v });
      noise({ t: 0.012, d: 0.02, v: 0.12 * v, f: 4200, q: 4 });
    },
    dice: function () {
      SOUNDS.rattle();
      SOUNDS_AT(0.3, function () { SOUNDS.hit({ v: 0.9 }); });
      SOUNDS_AT(0.52, function () { SOUNDS.hit({ v: 0.45 }); });
    },
    step: function () {
      tone({ type: "triangle", f: rand(560, 680), f2: 380, d: 0.06, v: 0.13 });
      noise({ d: 0.025, v: 0.05, type: "lowpass", f: 1200, q: 0.7 });
    },
    thud: function () {
      tone({ f: 150, f2: 60, d: 0.18, v: 0.3 });
      noise({ d: 0.06, v: 0.08, type: "lowpass", f: 700, q: 0.7 });
    },
    coin: function () {
      var k = rand(0.94, 1.1);
      tone({ f: 2093 * k, d: 0.32, v: 0.07 });
      tone({ f: 2637 * k * 1.012, d: 0.26, v: 0.05, t: 0.004 });
      tone({ f: 3951 * k, d: 0.16, v: 0.035, t: 0.008 });
      noise({ d: 0.015, v: 0.05, f: 6000, q: 2 });
    },
    card: function () { // whoosh
      noise({ a: 0.1, d: 0.26, v: 0.16, f: 450, f2: 2600, q: 0.8 });
    },
    flip: function () {
      noise({ d: 0.035, v: 0.2, type: "highpass", f: 2400, q: 0.7 });
      tone({ type: "triangle", f: 900, f2: 380, d: 0.05, v: 0.08 });
    },
    build: function () {
      tone({ f: 115, f2: 45, d: 0.3, v: 0.42 });
      noise({ d: 0.22, v: 0.18, type: "lowpass", f: 420, q: 0.6 });
      noise({ t: 0.02, d: 0.05, v: 0.08, f: 1800, q: 2 });
    },
    stamp: function () {
      tone({ f: 210, f2: 80, d: 0.12, v: 0.34 });
      noise({ d: 0.06, v: 0.2, f: 1300, q: 1 });
    },
    chime: function () {
      tone({ f: 784, d: 0.5, v: 0.06, a: 0.01 });
      tone({ f: 1175, d: 0.6, v: 0.05, a: 0.01, t: 0.09 });
    },
    good: function () {
      tone({ type: "triangle", f: 659, d: 0.3, v: 0.07, a: 0.01 });
      tone({ type: "triangle", f: 880, d: 0.4, v: 0.07, a: 0.01, t: 0.1 });
      tone({ f: 1319, d: 0.6, v: 0.035, a: 0.01, t: 0.2 });
    },
    bad: function () {
      tone({ type: "triangle", f: 392, d: 0.25, v: 0.08, a: 0.01 });
      tone({ type: "triangle", f: 294, f2: 280, d: 0.45, v: 0.08, a: 0.01, t: 0.18 });
    },
    swoop: function () {
      noise({ a: 0.15, d: 0.55, v: 0.18, f: 2200, f2: 260, q: 0.9 });
      tone({ f: 520, f2: 110, a: 0.05, d: 0.6, v: 0.08 });
    },
    sparkle: function () {
      [0, 0.07, 0.14].forEach(function (t, i) { tone({ f: 1568 * (1 + i * 0.26), d: 0.25, v: 0.035, t: t, a: 0.005 }); });
    },
    grace: function () { // soft bells, rising, with a breath of shimmer
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        tone({ f: f, t: i * 0.16, a: 0.02, d: 1.4 - i * 0.15, v: 0.055 });
        tone({ f: f * 2.01, t: i * 0.16 + 0.005, a: 0.01, d: 0.5, v: 0.014 });
      });
      noise({ t: 0.2, a: 0.5, d: 1.1, v: 0.035, type: "highpass", f: 6500, q: 0.5 });
    },
    gavel: function () { // wooden knock on a sounding block
      noise({ d: 0.05, v: 0.42, f: 950, q: 2.2 });
      tone({ type: "triangle", f: 330, f2: 170, d: 0.12, v: 0.34 });
      tone({ f: 640, f2: 560, d: 0.09, v: 0.1, t: 0.003 });
      noise({ t: 0.015, d: 0.09, v: 0.1, type: "lowpass", f: 500, q: 0.7 });
    },
    lamp: function () { // calm, warm chord
      tone({ f: 392, a: 0.25, d: 1.3, v: 0.05 });
      tone({ f: 587.33, a: 0.3, d: 1.2, v: 0.04, t: 0.06 });
      tone({ f: 783.99, a: 0.3, d: 1.0, v: 0.025, t: 0.12 });
    },
    unpause: function () {
      tone({ type: "triangle", f: 523.25, a: 0.02, d: 0.3, v: 0.06 });
      tone({ type: "triangle", f: 783.99, a: 0.02, d: 0.5, v: 0.06, t: 0.12 });
    },
    pulse: function () { tone({ f: 1250, f2: 900, d: 0.05, v: 0.06 }); },
    focus: function () { tone({ f: 1046.5, a: 0.01, d: 0.35, v: 0.04 }); tone({ f: 1568, a: 0.01, d: 0.25, v: 0.02, t: 0.05 }); },
    win: function () { // short, gentle fanfare
      var notes = [[523.25, 0], [659.25, 0.13], [783.99, 0.26], [1046.5, 0.42]];
      notes.forEach(function (n, i) {
        tone({ type: "triangle", f: n[0], t: n[1], a: 0.015, d: i === 3 ? 1.0 : 0.32, v: 0.09 });
        tone({ f: n[0] * 2, t: n[1], a: 0.01, d: i === 3 ? 0.8 : 0.2, v: 0.025 });
      });
      [523.25, 659.25, 783.99].forEach(function (f) { tone({ f: f / 2, t: 0.42, a: 0.12, d: 1.2, v: 0.04 }); });
    },
  };
  function SOUNDS_AT(sec, fn) { setTimeout(function () { if (ready()) { try { fn(); } catch (e) { warn(e); } } }, sec * 1000); }
  function play(name, o) {
    var c = ready();
    if (!c || !SOUNDS[name]) return;
    if (name === "coin") { // avoid a wall of clinks
      var t = c.currentTime; if (t - S.lastCoin < 0.045) return; S.lastCoin = t;
    }
    try { SOUNDS[name](o); } catch (e) { warn(e); }
  }

  // ---------------------------------------------------------------- small shared pieces
  // Dust puff around a point (viewport coords). Self-cleaning, not awaited.
  function dust(p, opts) {
    opts = opts || {};
    if (reduced()) return;
    var L = layer(), n = opts.n || 8, spread = opts.spread || 28, size = opts.size || 12;
    for (var i = 0; i < n; i++) {
      (function (i) {
        var d = mk("div", "fx-dust" + (opts.dark ? " fx-dust-dark" : ""), L);
        var ang = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
        var dx = Math.cos(ang) * spread * rand(0.7, 1.2), dy = Math.sin(ang) * spread * 0.45 * rand(0.7, 1.2) - rand(2, 8);
        var s = size * rand(0.7, 1.3);
        d.style.width = d.style.height = px(s);
        d.style.left = px(p.x - s / 2); d.style.top = px(p.y - s / 2);
        anim(d, [
          { transform: "translate(0,0) scale(0.4)", opacity: 0.85 },
          { transform: "translate(" + px(dx) + "," + px(dy) + ") scale(1.5)", opacity: 0 },
        ], { duration: rand(420, 620), easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" }).then(function () { rm(d); });
      })(i);
    }
  }
  function ring(p, size, cls, ms) {
    var L = layer(), r = mk("div", "fx-ring " + (cls || ""), L);
    r.style.width = r.style.height = px(size);
    r.style.left = px(p.x - size / 2); r.style.top = px(p.y - size / 2);
    return anim(r, [
      { transform: "scale(0.35)", opacity: 0.9 },
      { transform: "scale(1.6)", opacity: 0 },
    ], { duration: ms || 520, easing: "cubic-bezier(.15,.7,.3,1)", fill: "forwards" }).then(function () { rm(r); });
  }
  function sparkle(p, opts) {
    opts = opts || {};
    var L = layer(), n = opts.n || 6, spread = opts.spread || 26;
    for (var i = 0; i < n; i++) {
      (function () {
        var s = mk("div", "fx-spark", L);
        var a = rand(0, Math.PI * 2), r = spread * rand(0.5, 1.1);
        s.style.left = px(p.x - 4); s.style.top = px(p.y - 4);
        anim(s, [
          { transform: "translate(0,0) scale(0.2) rotate(0deg)", opacity: 1 },
          { transform: "translate(" + px(Math.cos(a) * r) + "," + px(Math.sin(a) * r - 6) + ") scale(1) rotate(90deg)", opacity: 0 },
        ], { duration: rand(380, 620), easing: "ease-out", fill: "forwards" }).then(function () { rm(s); });
      })();
    }
  }
  function floatLabel(p, text, cls, delay) {
    var L = layer(), e = mk("div", "fx-float " + (cls || ""), L);
    e.textContent = text;
    e.style.left = px(p.x); e.style.top = px(p.y);
    var ms = reduced() ? 700 : 1100;
    return anim(e, [
      { transform: "translate(-50%,-50%) translateY(6px) scale(0.6)", opacity: 0 },
      { offset: 0.15, transform: "translate(-50%,-50%) translateY(-8px) scale(1.12)", opacity: 1 },
      { offset: 0.3, transform: "translate(-50%,-50%) translateY(-12px) scale(1)", opacity: 1 },
      { transform: "translate(-50%,-50%) translateY(-40px) scale(1)", opacity: 0 },
    ], { duration: ms, delay: delay || 0, easing: "ease-out", fill: "both" }).then(function () { rm(e); });
  }
  // Soft concentric ripple on the board surface where something landed. Not awaited.
  function ripple(p, size, opts) {
    opts = opts || {};
    if (reduced() || hidden()) return;
    var L = layer(), n = opts.n || 2;
    for (var i = 0; i < n; i++) {
      (function (i) {
        var r = mk("div", "fx-ripple" + (opts.dark ? " fx-ripple-dark" : ""), L);
        var s = size * (1 + i * 0.25);
        r.style.width = r.style.height = px(s);
        r.style.left = px(p.x - s / 2); r.style.top = px(p.y - s / 2);
        r.style.opacity = "0";
        anim(r, [
          { transform: "scale(0.25)", opacity: 0.75 - i * 0.2 },
          { transform: "scale(1)", opacity: 0 },
        ], { duration: 520 + i * 120, delay: i * 90, easing: "cubic-bezier(.1,.6,.3,1)", fill: "forwards" }).then(function () { rm(r); });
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
    2: [[28, 28], [72, 72]],
    3: [[26, 26], [50, 50], [74, 74]],
    4: [[28, 28], [72, 28], [28, 72], [72, 72]],
    5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
    6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
  };
  // Rotation that turns face n toward +z (the plane's "up").
  function faceUp(n) {
    var v = FACE_N[n] || FACE_N[1];
    if (n === 1) return I3.slice();
    if (n === 6) return mRot(0, 1, 0, Math.PI);
    return mRot(v[1], -v[0], 0, Math.PI / 2); // axis = v × z
  }
  var TILT = 26 * Math.PI / 180;           // camera tilt of the dice plane
  var TILT_M = mRot(1, 0, 0, TILT);
  var LIGHT = (function () { var l = [-0.32, -0.5, 0.8], n = Math.hypot(l[0], l[1], l[2]); return [l[0] / n, l[1] / n, l[2] / n]; })();

  // Pre-simulated throw in board units (B = board side). Returns samples every dt.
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
  function sample(sim, t) {
    var i = Math.min(sim.pts.length - 1, Math.max(0, Math.floor(t / sim.dt)));
    var a = sim.pts[i], b = sim.pts[Math.min(sim.pts.length - 1, i + 1)];
    var k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), h: lerp(a.h, b.h, k), d: lerp(a.d, b.d, k) };
  }

  // Ghost cube for the motion trail: plain faces, opacity on the faces (never on a preserve-3d parent).
  function buildGhost(plane, s) {
    var g = mk("div", "fx-die fx-die-ghost", plane);
    g.style.width = g.style.height = px(s);
    g.style.marginLeft = g.style.marginTop = px(-s / 2);
    g.style.setProperty("--s", px(s));
    g.style.setProperty("--o", "0");
    for (var f = 1; f <= 6; f++) {
      var face = mk("div", "fx-ghost-face", g);
      face.style.transform = FACE_CSS[f] + "translateZ(" + px(s / 2) + ")";
    }
    return g;
  }
  function buildDie(plane, s, value) {
    var die = mk("div", "fx-die", plane);
    die.style.width = die.style.height = px(s);
    die.style.marginLeft = die.style.marginTop = px(-s / 2);
    die.style.setProperty("--s", px(s));
    var core = ["", "rotateY(90deg)", "rotateX(90deg)"];
    core.forEach(function (tf) { var c = mk("div", "fx-die-core", die); c.style.transform = tf; });
    var shades = {};
    for (var f = 1; f <= 6; f++) {
      var face = mk("div", "fx-die-face fx-face-" + f, die);
      face.style.transform = FACE_CSS[f] + "translateZ(" + px(s / 2) + ")";
      PIPS[f].forEach(function (p) {
        var pip = mk("i", "fx-pip" + (f === 1 ? " fx-pip-one" : f === 4 ? " fx-pip-red" : ""), face);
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
      d.shades[f].style.opacity = (0.5 * (1 - clamp(b, 0, 1)) + 0.04).toFixed(3);
    }
  }

  var dicePrev = null;
  function clearDice() {
    if (!dicePrev) return;
    var p = dicePrev; dicePrev = null;
    clearTimeout(p.timer); rm(p.stage); rm(p.pop);
  }

  async function rollDice(d1, d2, opts) {
    opts = opts || {};
    d1 = clamp(Math.round(Number(d1) || 1), 1, 6);
    d2 = clamp(Math.round(Number(d2) || 1), 1, 6);
    var doubles = d1 === d2;
    clearDice();
    var br = boardRect(), bc = centre(br);
    var B = Math.min(br.width, br.height) || 320;
    var s = clamp(B * 0.115, 28, 64);
    var L = layer();
    var stage = mk("div", "fx-dice-stage", L);
    stage.style.left = px(bc.x); stage.style.top = px(bc.y);
    stage.style.perspective = px(B * 2.3);
    var plane = mk("div", "fx-dice-plane", stage);
    plane.style.transform = "rotateX(" + (TILT * 180 / Math.PI) + "deg)";
    var state = { stage: stage, pop: null, timer: null };
    dicePrev = state;

    var targets = [
      { x: -0.12 + rand(-0.03, 0.02), y: rand(-0.03, 0.04) },
      { x: 0.12 + rand(-0.02, 0.03), y: rand(-0.05, 0.02) },
    ];
    var dice = [d1, d2].map(function (v, k) {
      var side = k === 0 ? -1 : 1;
      var sim = simulateThrow(side * rand(0.08, 0.2), -rand(1.2, 1.38), rand(0.1, 0.14), rand(0.8, 0.95));
      var tgt = targets[k];
      var start = { x: tgt.x - sim.end.x, y: tgt.y - sim.end.y };
      var dir = [sim.pts[1].x - sim.pts[0].x, sim.pts[1].y - sim.pts[0].y];
      var axis = [-dir[1] + rand(-0.25, 0.25) * Math.hypot(dir[0], dir[1]), dir[0], rand(-0.2, 0.2) * Math.hypot(dir[0], dir[1])];
      var yaw = rand(-0.45, 0.45) + (k ? 0.2 : -0.15);
      var Mfinal = mMul(mRot(0, 0, 1, yaw), faceUp(v));
      var shadow = mk("div", "fx-die-shadow", plane);
      shadow.style.width = shadow.style.height = px(s * 1.15);
      shadow.style.marginLeft = shadow.style.marginTop = px(-s * 0.575);
      var contact = mk("div", "fx-die-contact", plane);
      contact.style.width = contact.style.height = px(s * 1.02);
      contact.style.marginLeft = contact.style.marginTop = px(-s * 0.51);
      contact.style.opacity = "0";
      var glow = null;
      if (doubles) {
        glow = mk("div", "fx-die-glow", plane);
        glow.style.width = glow.style.height = px(s * 2.6);
        glow.style.marginLeft = glow.style.marginTop = px(-s * 1.3);
        glow.style.transform = "translate3d(" + px(tgt.x * B) + "," + px(tgt.y * B) + ",0.5px)";
      }
      var ghosts = reduced() || hidden() ? [] : [buildGhost(plane, s), buildGhost(plane, s)];
      var die = buildDie(plane, s, v);
      return {
        sim: sim, start: start, axis: axis, Mfinal: Mfinal, die: die, shadow: shadow, contact: contact, glow: glow, ghosts: ghosts,
        theta: Math.PI * 2 * rand(2.4, 3.6), psi: rand(-2.2, 2.2), hitIdx: 0, delay: k ? rand(0.03, 0.07) : 0,
      };
    });

    function poseAt(dd, t) {
      var tt = Math.max(0, t - dd.delay);
      var sm = sample(dd.sim, Math.min(tt, dd.sim.T));
      var p = clamp(0.72 * (sm.d / dd.sim.dist) + 0.28 * ease.outCubic(clamp(tt / dd.sim.T, 0, 1)), 0, 1);
      var rem = 1 - p;
      var M = mMul(mRot(dd.axis[0], dd.axis[1], dd.axis[2], -dd.theta * rem), mMul(mRot(0, 0, 1, dd.psi * rem), dd.Mfinal));
      return { M: M, x: (dd.start.x + sm.x) * B, y: (dd.start.y + sm.y) * B, h: sm.h * B, sh: sm.h, rem: rem, tt: tt };
    }
    function pose(dd, t) {
      var q = poseAt(dd, t), M = q.M, x = q.x, y = q.y, h = q.h, tt = q.tt;
      dd.die.el.style.transform = css3d(M, x, y, h + s / 2);
      shadeDie(dd.die, M);
      var hk = q.sh / 0.25;
      dd.shadow.style.transform = "translate3d(" + px(x + h * 0.35) + "," + px(y + h * 0.25) + ",0.3px) scale(" + (1 + hk * 0.8).toFixed(3) + ")";
      dd.shadow.style.opacity = (0.5 * (1 - clamp(hk, 0, 0.85))).toFixed(3);
      // tight contact shadow: only when the die actually touches the table
      dd.contact.style.transform = "translate3d(" + px(x + 1) + "," + px(y + 1.5) + ",0.4px)";
      dd.contact.style.opacity = (0.62 * (1 - clamp(hk * 5, 0, 1))).toFixed(3);
      // motion trail: ghosts at slightly earlier poses, stronger the faster the die moves/spins
      for (var g = 0; g < dd.ghosts.length; g++) {
        var lag = (g + 1) * 0.024;
        var o = 0;
        if (t < 90) {
          var gq = poseAt(dd, t - lag);
          var move = Math.hypot(x - gq.x, y - gq.y, h - gq.h) + s * 0.45 * Math.abs(gq.rem - q.rem) * dd.theta;
          o = clamp((move - s * 0.12) / (s * 0.9), 0, 1) * (g ? 0.13 : 0.24);
          dd.ghosts[g].style.transform = css3d(gq.M, gq.x, gq.y, gq.h + s / 2 - 0.5);
        }
        dd.ghosts[g].style.setProperty("--o", o.toFixed(3));
        dd.ghosts[g].style.visibility = o > 0.005 ? "visible" : "hidden";
      }
      while (dd.hitIdx < dd.sim.hits.length && dd.sim.hits[dd.hitIdx].t <= tt) {
        var hv = dd.sim.hits[dd.hitIdx].v; dd.hitIdx++;
        play("hit", { v: clamp(hv / 1.6, 0.15, 1) });
      }
    }

    if (reduced() || hidden()) {
      dice.forEach(function (dd) { dd.hitIdx = dd.sim.hits.length; pose(dd, 99); });
      play("hit", { v: 0.6 });
      await anim(stage, [{ opacity: 0, transform: "scale(0.85)" }, { opacity: 1, transform: "scale(1)" }],
        { duration: 220, easing: "ease-out", fill: "both" });
      if (doubles) popDouble(bc, s);
      await sleep(doubles ? 450 : 250);
    } else {
      play("rattle");
      var T = Math.max(dice[0].sim.T + dice[0].delay, dice[1].sim.T + dice[1].delay);
      stage.style.opacity = "0";
      await tween(T * 1000, function (t, el) {
        var sec = el / 1000;
        stage.style.opacity = String(clamp(sec / 0.08, 0, 1));
        dice.forEach(function (dd) { pose(dd, sec); });
      });
      dice.forEach(function (dd) { pose(dd, 99); });
      if (opts.byMe) vibrate(18);
      if (doubles) {
        dice.forEach(function (dd) {
          dd.die.el.classList.add("fx-die-gold");
          anim(dd.glow, [{ opacity: 0, transform: dd.glow.style.transform + " scale(0.4)" },
            { opacity: 1, transform: dd.glow.style.transform + " scale(1.05)" },
            { opacity: 0.75, transform: dd.glow.style.transform + " scale(1)" }],
          { duration: 500, easing: "ease-out", fill: "forwards" });
        });
        popDouble(bc, s);
        play("sparkle");
        await sleep(520);
      } else {
        await sleep(260);
      }
    }
    // let the dice rest on the board a moment, then fade them away (not awaited)
    state.timer = setTimeout(function () {
      anim(stage, [{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: "forwards" }).then(function () {
        rm(stage); if (dicePrev === state) dicePrev = null;
      });
    }, reduced() ? 900 : 1700);
  }
  function popDouble(bc, s) {
    var L = layer(), e = mk("div", "fx-double", L);
    e.textContent = "더블!";
    e.style.left = px(bc.x); e.style.top = px(bc.y - s * 1.7);
    if (dicePrev) dicePrev.pop = e;
    anim(e, [
      { transform: "translate(-50%,-50%) scale(0.2) rotate(-12deg)", opacity: 0 },
      { offset: 0.25, transform: "translate(-50%,-50%) scale(1.25) rotate(4deg)", opacity: 1 },
      { offset: 0.4, transform: "translate(-50%,-50%) scale(1) rotate(0deg)", opacity: 1 },
      { offset: 0.8, transform: "translate(-50%,-50%) translateY(-6px) scale(1)", opacity: 1 },
      { transform: "translate(-50%,-50%) translateY(-16px) scale(0.95)", opacity: 0 },
    ], { duration: reduced() ? 900 : 1500, easing: "ease-out", fill: "forwards" }).then(function () { rm(e); });
  }

  // ---------------------------------------------------------------- token hop
  async function hopToken(playerId, path, opts) {
    opts = opts || {};
    var kind = opts.kind || "walk";
    var el = call(cfg.tokenEl, playerId);
    if (!el || !Array.isArray(path) || !path.length) return;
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

    // ground shadow lives next to the token (same containing block), just under it
    var shadow = null, host = el.offsetParent, hr = rectOf(host);
    var foot = r0.height * 0.36;
    if (host && hr) {
      shadow = mk("div", "fx-token-shadow", host);
      shadow.style.width = px(r0.width * 0.9 / scale);
      shadow.style.height = px(r0.width * 0.34 / scale);
      shadow.style.zIndex = "59";
    }
    function setShadow(g, k) { // g = ground point (viewport), k = 0 (on ground) .. 1 (high)
      if (!shadow) return;
      var lx = (g.x - hr.left) / scale - host.clientLeft + host.scrollLeft;
      var ly = (g.y + foot - hr.top) / scale - host.clientTop + host.scrollTop;
      var w = r0.width * 0.9 / scale, h = r0.width * 0.34 / scale;
      shadow.style.transform = "translate(" + px(lx - w / 2) + "," + px(ly - h / 2) + ") scale(" + (1 - 0.45 * k).toFixed(3) + ")";
      shadow.style.opacity = (0.42 * (1 - 0.6 * k)).toFixed(3);
    }
    function set(p, lift, sx, sy, rot) {
      el.style.transform = "translate(" + px((p.x - c0.x) / scale) + "," + px((p.y - c0.y - lift) / scale) + ") rotate(" +
        (rot || 0).toFixed(2) + "deg) scale(" + sx.toFixed(3) + "," + sy.toFixed(3) + ") " + baseT;
    }
    var last = pts[pts.length - 1];
    var cellMin = Math.min(pts[0].r.width, pts[0].r.height);

    try {
      setShadow(c0, 0);
      if (reduced() || hidden()) {
        var segs = [c0].concat(pts.map(function (q) { return q.p; }));
        await tween(Math.min(420, 70 * pts.length + 80), function (t) {
          var f = t * (segs.length - 1), k = Math.min(segs.length - 2, Math.floor(f)), u = f - k;
          var a = segs[k], b = segs[k + 1];
          var p = { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u) };
          set(p, 0, 1, 1, 0); setShadow(p, 0);
        });
        play("thud");
      } else if (kind === "jump" && (opts.toWilderness || last.i === wildIndex())) {
        await swoopToWilderness(c0, last.p, set, setShadow);
      } else if (kind === "jump") {
        await longJump(c0, last.p, set, setShadow, cellMin);
      } else {
        await walk(c0, pts, set, setShadow, cellMin, kind === "back");
      }
    } finally {
      // leave the token at the final square centre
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
      void el.offsetWidth; // commit position before transitions come back
      el.style.transition = saved.tr;
      if (shadow) anim(shadow, [{ opacity: shadow.style.opacity || 0.4 }, { opacity: 0 }], { duration: 160, fill: "forwards" }).then(function () { rm(shadow); });
    }
  }

  async function walk(c0, pts, set, setShadow, cellMin, back) {
    var n = pts.length;
    var d = back ? 215 : (n <= 4 ? 175 : Math.max(n > 16 ? 70 : 92, 175 - (n - 4) * 9));
    var H = clamp(cellMin * (back ? 0.4 : 0.55), 12, 34);
    var cur = c0;
    for (var k = 0; k < n; k++) {
      var to = pts[k].p, from = cur, lastStep = k === n - 1;
      var dur = lastStep ? d * 1.2 : d;
      var dirx = to.x === from.x ? 0 : (to.x > from.x ? 1 : -1);
      var first = k === 0;
      await tween(dur, function (t) {
        var p = { x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t) };
        var lift = H * 4 * t * (1 - t);
        var sy;
        if (t < 0.16) sy = lerp(first ? 0.9 : 0.84, 1.08, t / 0.16);           // take-off stretch
        else if (t > 0.86) sy = lerp(1.04, 0.82, (t - 0.86) / 0.14);             // landing squash
        else sy = lerp(1.08, 1.04, (t - 0.16) / 0.7);
        var sx = 1 + (1 - sy) * 0.75;
        set(p, lift, sx, sy, dirx * 7 * Math.sin(Math.PI * t) * (back ? -1 : 1));
        setShadow(p, lift / (H * 1.6));
      });
      play("step");
      cur = to;
    }
    // final landing: squash, overshoot, settle, and a small ripple runs through the board
    play("thud");
    dust(cur, { n: 6, spread: clamp(cellMin * 0.5, 14, 30), size: 9 });
    ripple(cur, clamp(cellMin * 2.1, 44, 96));
    await tween(200, function (t) {
      var sy = 1 - 0.18 * (1 - t) * Math.cos(t * Math.PI * 1.5);
      set(cur, 0, 1 + (1 - sy) * 0.7, sy, 0);
      setShadow(cur, 0);
    });
  }

  async function longJump(c0, to, set, setShadow, cellMin) {
    var dist = Math.hypot(to.x - c0.x, to.y - c0.y);
    var H = clamp(dist * 0.42, 50, 170);
    var dur = clamp(520 + dist * 0.6, 600, 900);
    var lastSpark = 0;
    play("card");
    await tween(dur, function (t, el) {
      var e = ease.inOutSine(t);
      var p = { x: lerp(c0.x, to.x, e), y: lerp(c0.y, to.y, e) };
      var lift = H * Math.sin(Math.PI * t);
      var s = 1 + 0.28 * Math.sin(Math.PI * t);
      var sy = t < 0.1 ? lerp(0.86, 1.06, t / 0.1) : t > 0.92 ? lerp(1.0, 0.84, (t - 0.92) / 0.08) : 1.04;
      set(p, lift, s * (1 + (1 - sy) * 0.7), s * sy, Math.sin(Math.PI * 2 * t) * 10);
      setShadow(p, Math.min(1, lift / H));
      if (el - lastSpark > 70 && t > 0.05 && t < 0.92) { lastSpark = el; sparkle({ x: p.x, y: p.y - lift }, { n: 2, spread: 10 }); }
    });
    play("thud");
    dust(to, { n: 8, spread: clamp(cellMin * 0.6, 16, 34), size: 10 });
    ripple(to, clamp(cellMin * 2.5, 50, 110), { n: 3 });
    await tween(220, function (t) {
      var sy = 1 - 0.2 * (1 - t) * Math.cos(t * Math.PI * 1.5);
      set(to, 0, 1 + (1 - sy) * 0.7, sy, 0);
    });
  }

  async function swoopToWilderness(c0, to, set, setShadow) {
    var bc = boardCentre();
    play("swoop");
    // 1) lifted up, trembling
    await tween(300, function (t) {
      var lift = 46 * ease.outCubic(t);
      set(c0, lift, 1 + 0.2 * t, 1 + 0.2 * t, Math.sin(t * Math.PI * 6) * 9 * t);
      setShadow(c0, t * 0.8);
    });
    // 2) swept across the board on a curve, spinning, then dropped into 광야
    var P0 = { x: c0.x, y: c0.y - 46 };
    var P1 = { x: lerp(c0.x, bc.x, 0.55), y: Math.min(c0.y, bc.y) - 150 };
    var P2 = { x: lerp(bc.x, to.x, 0.6), y: to.y - 170 };
    var P3 = { x: to.x, y: to.y };
    await tween(880, function (t) {
      var e = ease.inOutCubic(t), u = 1 - e;
      var x = u * u * u * P0.x + 3 * u * u * e * P1.x + 3 * u * e * e * P2.x + e * e * e * P3.x;
      var y = u * u * u * P0.y + 3 * u * u * e * P1.y + 3 * u * e * e * P2.y + e * e * e * P3.y;
      var g = { x: lerp(c0.x, to.x, e), y: lerp(c0.y, to.y, e) };
      var s = lerp(1.2, 0.92, e) + 0.18 * Math.sin(Math.PI * e);
      set({ x: x, y: y }, 0, s, s, 540 * e);
      setShadow(g, clamp((g.y - y) / 150, 0, 1));
    });
    play("bad");
    ring(to, 70, "fx-ring-dark", 600);
    ripple(to, 110, { n: 2, dark: true });
    dust(to, { n: 10, spread: 30, size: 12, dark: true });
    await tween(260, function (t) {
      var sy = 1 - 0.26 * (1 - t) * Math.cos(t * Math.PI * 1.5);
      set(to, 0, 1 + (1 - sy) * 0.7, sy, 0);
      setShadow(to, 0);
    });
  }

  // ---------------------------------------------------------------- card draw
  var cardOpen = null;
  var EMBLEM = {
    grace: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M32 10v44M20 22h24"/><circle cx="32" cy="32" r="26" stroke-width="2" opacity=".55"/>' +
      '<path d="M10 32h6M48 32h6M32 4v3M32 57v3" opacity=".55"/></g></svg>',
    word: '<svg viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M8 18c8-4 16-4 24 2 8-6 16-6 24-2v32c-8-4-16-4-24 2-8-6-16-6-24-2z"/><path d="M32 20v32"/>' +
      '<path d="M14 26c5-2 9-2 13 0M14 33c5-2 9-2 13 0M37 26c5-2 9-2 13 0M37 33c5-2 9-2 13 0" opacity=".6"/></g></svg>',
  };
  function deckName(deck) {
    var d = W.BOARD && W.BOARD.DECKS && W.BOARD.DECKS[deck];
    return (d && d.name) || (deck === "word" ? "말씀 카드" : "은혜 카드");
  }
  function cardBack(deck, cls, parent) {
    var b = mk("div", cls + " fx-back fx-back-" + deck, parent);
    var fb = mk("div", "fx-back-fallback", b);
    fb.innerHTML = '<div class="fx-back-frame"></div><div class="fx-back-emblem">' + EMBLEM[deck] + "</div>";
    var art = mk("div", "fx-back-art", b);
    art.style.backgroundImage = 'url("' + asset("cards/" + deck + "-back.svg") + '")';
    return b;
  }
  function effectBadge(card) {
    var e = card && card.effect;
    if (!e) return "";
    var T = " " + curShort();
    if (e.type === "money" && e.amount) return (e.amount > 0 ? "+" : "−") + fmtNum(Math.abs(e.amount)) + T;
    if (e.type === "collectEach") return "모두에게서 +" + fmtNum(e.amount) + T;
    if (e.type === "payEach") return "모두에게 −" + fmtNum(e.amount) + T;
    if (e.type === "freeCard") return "간직하는 카드";
    return "";
  }

  // Shrink the card's type until everything fits on the face (long titles or texts).
  function fitCard(front, card) {
    try {
      var len = String(card.title || "").length;
      var k = len > 14 ? 0.8 : len > 10 ? 0.9 : 1;
      front.style.setProperty("--fit", String(k));
      if (!(front.clientHeight > 0)) return;
      for (var i = 0; i < 10 && front.scrollHeight > front.clientHeight + 1 && k > 0.55; i++) {
        k = Math.round((k - 0.06) * 100) / 100;
        front.style.setProperty("--fit", String(k));
      }
      if (front.scrollHeight > front.clientHeight + 1) front.classList.add("fx-card-tight");
    } catch (e) { warn(e); }
  }
  async function cardFlip(deck, card) {
    deck = deck === "word" ? "word" : "grace";
    card = card || {};
    if (cardOpen) { try { cardOpen(); } catch (e) { /* ignore */ } cardOpen = null; }
    var L = layer(), br = boardRect(), bc = centre(br);
    var vw = W.innerWidth || 360;
    var cw = clamp(Math.min(br.width * 0.64, vw * 0.8), 190, 300), ch = Math.round(cw * 1.42);
    var pileW = clamp(br.width * 0.15, 40, 74), ps = pileW / cw;
    var red = reduced() || hidden();

    var dim = mk("div", "fx-card-dim", L);
    var pile = mk("div", "fx-card-pile", L);
    pile.style.left = px(bc.x - pileW / 2); pile.style.top = px(bc.y - pileW * 0.71);
    pile.style.width = px(pileW); pile.style.height = px(pileW * 1.42);
    for (var i = 0; i < 3; i++) { var m = cardBack(deck, "fx-card-mini", pile); m.style.transform = "translate(" + px(-i * 1.5) + "," + px(i * 1.5) + ")"; m.style.zIndex = String(3 - i); }

    var wrap = mk("div", "fx-card-wrap fx-deck-" + deck, L);
    wrap.style.left = px(bc.x - cw / 2); wrap.style.top = px(bc.y - ch / 2);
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
    var tt = mk("div", "fx-card-title", front); tt.textContent = card.title || "";
    var tx = mk("div", "fx-card-text", front); tx.textContent = card.text || "";
    var badge = effectBadge(card);
    if (badge) { var bd = mk("div", "fx-card-badge", front); bd.textContent = badge; }
    if (card.ref) { var rf = mk("div", "fx-card-ref", front); rf.textContent = card.ref; }
    var hint = mk("div", "fx-card-hint", front); hint.textContent = "탭하면 닫혀요";
    fitCard(front, card);

    var closeNow;
    var closed = new Promise(function (res) { closeNow = res; });
    cardOpen = closeNow;
    function onTap(e) { try { e.preventDefault(); e.stopPropagation(); } catch (_) { /* ignore */ } closeNow(); }
    function onKey(e) { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") closeNow(); }
    wrap.addEventListener("pointerup", onTap);
    wrap.addEventListener("click", onTap);
    DOC.addEventListener("keydown", onKey);

    var startT = "translate(0px,0px) scale(" + ps + ")";
    try {
      anim(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 120 : 300, fill: "forwards" });
      if (red) {
        inner.style.transform = "rotateY(180deg)";
        await anim(wrap, [{ opacity: 0, transform: "scale(0.94)" }, { opacity: 1, transform: "scale(1)" }],
          { duration: 200, easing: "ease-out", fill: "forwards" });
        pile.style.opacity = "0";
        play("flip");
      } else {
        wrap.style.transform = startT;
        await anim(pile, [{ opacity: 0, transform: "scale(0.85)" }, { opacity: 1, transform: "scale(1)" }],
          { duration: 180, easing: "ease-out", fill: "forwards" });
        play("card");
        var slide = "translate(" + px(pileW * 0.95) + "," + px(-pileW * 0.25) + ") rotate(9deg) scale(" + (ps * 1.06) + ")";
        await anim(wrap, [{ transform: startT }, { transform: slide }], { duration: 230, easing: "cubic-bezier(.3,.6,.3,1)", fill: "forwards" });
        var lift = anim(wrap, [{ transform: slide }, { transform: "translate(0px," + px(-br.height * 0.015) + ") rotate(0deg) scale(1)" }],
          { duration: 520, easing: "cubic-bezier(.2,.9,.25,1.08)", fill: "forwards" });
        setTimeout(function () { play("flip"); }, 330);
        var flip = anim(inner, [
          { transform: "rotateY(0deg)" },
          { offset: 0.5, transform: "rotateY(95deg) rotateX(6deg) translateZ(" + px(cw * 0.12) + ")" },
          { transform: "rotateY(180deg)" },
        ], { duration: 560, delay: 160, easing: "cubic-bezier(.45,.05,.3,1)", fill: "forwards" });
        anim(pile, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, delay: 250, fill: "forwards" });
        await Promise.all([lift, flip]);
        inner.style.transform = "rotateY(180deg)";
        sparkle({ x: bc.x, y: bc.y - ch * 0.32 }, { n: 7, spread: cw * 0.3 });
      }
      anim(hint, [{ opacity: 0 }, { opacity: 0.75 }], { duration: 400, delay: 900, fill: "forwards" });
      await Promise.race([closed, sleep(3500)]);
    } finally {
      cardOpen = null;
      wrap.removeEventListener("pointerup", onTap);
      wrap.removeEventListener("click", onTap);
      DOC.removeEventListener("keydown", onKey);
      wrap.style.pointerEvents = "none";
      if (!hidden()) play("card");
      anim(dim, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
      if (red) {
        await anim(wrap, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
      } else {
        await anim(wrap, [
          { transform: "translate(0px,0px) rotate(0deg) scale(1)", opacity: 1 },
          { transform: "translate(" + px(vw * 0.55) + "," + px(-ch * 0.9) + ") rotate(28deg) scale(0.45)", opacity: 0 },
        ], { duration: 420, easing: "cubic-bezier(.5,0,.75,.4)", fill: "forwards" });
      }
      rm(wrap); rm(pile); rm(dim);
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
        if (node.isConnected === false) { token = null; return; } // ui.js replaced the badge; the new one is already right
        if (lastWritten != null && node.textContent !== lastWritten) { token = null; return; } // someone re-rendered
        lastWritten = write(lerp(old, target, ease.outCubic(t)));
      }).then(function () {
        setTimeout(function () { try { node.classList.remove("fx-cash-up", "fx-cash-down"); } catch (e) { /* ignore */ } }, 350);
      });
    }, delay || 0);
  }
  function bankPoint() {
    var pr = rectOf(call(cfg.potEl));
    return boardCentre() || (pr ? centre(pr) : centre(viewRect()));
  }
  function coinEl(parent) {
    var c = mk("div", "fx-coin", parent);
    mk("i", "fx-coin-face", c).textContent = curShort().charAt(0) || "T";
    mk("b", "fx-coin-shine", c);
    c._edge = mk("b", "fx-coin-edge", c);
    c._glint = mk("i", "fx-coin-glint", c);
    return c;
  }

  async function money(fromEl, toEl, amount) {
    amount = Math.round(Math.abs(Number(amount) || 0));
    var fr = fromEl ? rectOf(fromEl) : null, tr = toEl ? rectOf(toEl) : null;
    var bank = bankPoint();
    var A = fr ? centre(fr) : bank, B = tr ? centre(tr) : bank;
    var T = " " + curShort();
    var red = reduced() || hidden();
    var n = amount === 0 ? 0 : (red ? 3 : clamp(Math.round(3 + Math.sqrt(amount) / 2.2), 3, 14));
    var stagger = red ? 40 : 55, flight = red ? 260 : 560;
    var total = n ? (n - 1) * stagger + flight : 400;

    if (fromEl && amount) { floatLabel({ x: A.x, y: A.y - 4 }, "−" + fmtNum(amount) + T, "fx-neg"); tickCash(fromEl, -amount, Math.min(total, 700), 0); }
    if (toEl && amount) tickCash(toEl, amount, Math.max(260, total - flight * 0.9), flight * 0.9);
    if (!n || Math.hypot(B.x - A.x, B.y - A.y) < 4) {
      if (toEl && amount) floatLabel({ x: B.x, y: B.y - 4 }, "+" + fmtNum(amount) + T, "fx-pos");
      await sleep(red ? 300 : 600);
      return;
    }
    var L = layer();
    var dist = Math.hypot(B.x - A.x, B.y - A.y);
    var coins = [];
    for (var i = 0; i < n; i++) {
      var c = coinEl(L);
      c.style.opacity = "0";
      var jx = rand(-10, 10), jy = rand(-8, 8);
      var mid = { x: (A.x + B.x) / 2 + rand(-24, 24), y: (A.y + B.y) / 2 - (dist * 0.32 + 30) * rand(0.8, 1.15) };
      coins.push({
        el: c, s: { x: A.x + jx, y: A.y + jy }, m: mid, e: { x: B.x + rand(-6, 6), y: B.y + rand(-5, 5) },
        spin: Math.PI * rand(3, 5.5), start: i * stagger, landed: false,
      });
    }
    var labelled = false;
    try {
      await tween(total, function (t, el) {
        coins.forEach(function (k, idx) {
          var u = clamp((el - k.start) / flight, 0, 1);
          if (u <= 0) return;
          var e = ease.inOutSine(u), v = 1 - e;
          var x = v * v * k.s.x + 2 * v * e * k.m.x + e * e * k.e.x;
          var y = v * v * k.s.y + 2 * v * e * k.m.y + e * e * k.e.y;
          var sc = 0.75 + 0.4 * Math.sin(Math.PI * u);
          var cs = Math.abs(Math.cos(k.spin * u));
          var sx = 0.22 + 0.78 * cs;
          k.el.style.transform = "translate(" + px(x - 11) + "," + px(y - 11) + ") scale(" + (sc * sx).toFixed(3) + "," + sc.toFixed(3) + ")";
          if (k.el._edge) k.el._edge.style.opacity = ((1 - cs) * 0.75).toFixed(2);
          if (k.el._glint) k.el._glint.style.opacity = (Math.pow(cs, 16) * Math.sin(Math.PI * u)).toFixed(2);
          k.el.style.opacity = String(u < 0.1 ? u / 0.1 : u > 0.92 ? (1 - u) / 0.08 : 1);
          if (u >= 1 && !k.landed) {
            k.landed = true;
            k.el.style.opacity = "0";
            play("coin");
            if (!labelled) {
              labelled = true;
              if (toEl) floatLabel({ x: B.x, y: B.y - 4 }, "+" + fmtNum(amount) + T, "fx-pos");
              if (!red) ring(B, 44, "fx-ring-gold", 420);
            }
            if (idx === coins.length - 1 && !red) sparkle(B, { n: 5, spread: 22 });
          }
        });
      });
    } finally {
      coins.forEach(function (k) { rm(k.el); });
    }
    await sleep(red ? 80 : 160);
  }

  // ---------------------------------------------------------------- building
  var HOUSE_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M10 30 32 12l22 18v4H10z" fill="#b5473a"/><path d="M14 32h36v22H14z" fill="#f4ead5"/>' +
    '<path d="M28 40h8v14h-8z" fill="#7a4a2a"/><path d="M31 18h2v8h-2zM28 21h8v2h-8z" fill="#e3b448"/><path d="M10 30 32 12l22 18" fill="none" stroke="#6e2a22" stroke-width="3" stroke-linejoin="round"/></svg>';
  var TEMPLE_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 24 32 8l26 16z" fill="#e3b448"/><path d="M8 24h48v4H8z" fill="#c99a2e"/>' +
    '<g fill="#f4ead5"><rect x="12" y="29" width="6" height="21"/><rect x="23" y="29" width="6" height="21"/><rect x="35" y="29" width="6" height="21"/><rect x="46" y="29" width="6" height="21"/></g>' +
    '<path d="M6 50h52v6H6z" fill="#c99a2e"/><path d="M31 12h2v8h-2zM28 15h8v2h-8z" fill="#fff6d8"/></svg>';

  async function build(squareIndex, level) {
    var r = sqRect(squareIndex);
    if (!r) return;
    level = clamp(Math.round(Number(level) || 1), 1, 5);
    var temple = level >= 5;
    var red = reduced() || hidden();
    var size = clamp(Math.min(r.width, r.height) * (temple ? 0.95 : 0.78), 22, temple ? 72 : 56);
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
    var b = mk("div", "fx-build" + (temple ? " fx-build-temple" : ""), L);
    b.style.width = b.style.height = px(size);
    b.style.left = px(c.x - size / 2); b.style.top = px(c.y - size * 0.62);
    var img = new Image();
    img.alt = "";
    img.draggable = false;
    img.onerror = function () { b.innerHTML = temple ? TEMPLE_SVG : HOUSE_SVG; };
    img.src = asset("buildings/" + (temple ? "temple" : "house") + ".svg");
    b.appendChild(img);
    var label = mk("div", "fx-build-label", L);
    label.textContent = temple ? term("hotel", "성전") : term("house", "기도처") + " " + level;
    label.style.left = px(c.x); label.style.top = px(c.y + size * 0.48);
    label.style.opacity = "0";

    try {
      if (red) {
        await anim(b, [{ opacity: 0, transform: "scale(0.7)" }, { opacity: 1, transform: "scale(1)" }], { duration: 200, fill: "forwards" });
        play("build");
        anim(label, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: "forwards" });
        await sleep(450);
      } else {
        var impacts = [1 / 2.75, 2 / 2.75 - 0.0001, 2.5 / 2.75];
        var amps = [0.22, 0.1, 0.04];
        var fired = 0, drop = clamp(size * 1.6, 50, 110);
        await tween(temple ? 760 : 640, function (t) {
          var bb = ease.outBounce(t);
          var y = -drop * (1 - bb);
          var sq = 0;
          for (var k = 0; k < impacts.length; k++) { var dt = (t - impacts[k]) / 0.035; sq += amps[k] * Math.exp(-dt * dt); }
          var sy = 1 - sq, sx = 1 + sq * 0.8;
          b.style.transform = "translateY(" + px(y) + ") scale(" + sx.toFixed(3) + "," + sy.toFixed(3) + ")";
          b.style.opacity = String(clamp(t / 0.12, 0, 1));
          if (fired === 0 && t >= impacts[0]) {
            fired = 1;
            play("build");
            dust({ x: c.x, y: c.y + size * 0.3 }, { n: 9, spread: size * 0.75, size: size * 0.28 });
            anim(label, [{ opacity: 0, transform: "translate(-50%,0) translateY(6px)" }, { opacity: 1, transform: "translate(-50%,0)" }],
              { duration: 260, fill: "forwards", easing: "ease-out" });
            if (temple) {
              play("good");
              anim(burst, [
                { opacity: 0, transform: "scale(0.3) rotate(0deg)" },
                { offset: 0.25, opacity: 1, transform: "scale(1) rotate(20deg)" },
                { opacity: 0, transform: "scale(1.25) rotate(70deg)" },
              ], { duration: 1300, easing: "ease-out", fill: "forwards" });
              ring(c, size * 2.2, "fx-ring-light", 700);
              sparkle(c, { n: 10, spread: size * 1.1 });
            }
          }
        });
        await sleep(temple ? 650 : 380);
      }
      await Promise.all([
        anim(b, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }),
        anim(label, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }),
      ]);
    } finally {
      rm(b); rm(label); rm(burst);
    }
  }

  // ---------------------------------------------------------------- ownership stamp
  var SEAL_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="4"/>' +
    '<circle cx="32" cy="32" r="21" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 3"/>' +
    '<path d="M32 17v30M23 26h18" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>';

  async function stamp(squareIndex, color) {
    var r = sqRect(squareIndex);
    if (!r) return;
    color = color || "#c0392b";
    var red = reduced() || hidden();
    var size = clamp(Math.min(r.width, r.height) * 0.82, 26, 62);
    var c = centre(r), L = layer();
    var seal = mk("div", "fx-seal", L);
    seal.style.width = seal.style.height = px(size);
    seal.style.left = px(c.x - size / 2); seal.style.top = px(c.y - size / 2);
    seal.style.color = color;
    seal.style.setProperty("--seal", color);
    seal.innerHTML = SEAL_SVG;
    try {
      if (red) {
        await anim(seal, [{ opacity: 0, transform: "rotate(-10deg) scale(1.1)" }, { opacity: 1, transform: "rotate(-10deg) scale(1)" }],
          { duration: 160, fill: "forwards" });
        play("stamp");
        await sleep(350);
      } else {
        await anim(seal, [
          { opacity: 0, transform: "rotate(-30deg) scale(2.3)" },
          { offset: 0.75, opacity: 1, transform: "rotate(-11deg) scale(0.9)" },
          { opacity: 1, transform: "rotate(-10deg) scale(1)" },
        ], { duration: 300, easing: "cubic-bezier(.55,0,.8,.6)", fill: "forwards" });
        play("stamp");
        var ink = mk("div", "fx-ink", L);
        ink.style.width = ink.style.height = px(size);
        ink.style.left = px(c.x - size / 2); ink.style.top = px(c.y - size / 2);
        ink.style.borderColor = color;
        anim(ink, [{ transform: "scale(0.9)", opacity: 0.7 }, { transform: "scale(1.9)", opacity: 0 }],
          { duration: 520, easing: "cubic-bezier(.15,.7,.3,1)", fill: "forwards" }).then(function () { rm(ink); });
        dust(c, { n: 6, spread: size * 0.55, size: size * 0.2 });
        await sleep(620);
      }
      await anim(seal, [{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: "forwards" });
    } finally { rm(seal); }
  }

  // ---------------------------------------------------------------- banner
  async function banner(text, opts) {
    opts = opts || {};
    var tone = ["turn", "good", "bad", "info"].indexOf(opts.tone) >= 0 ? opts.tone : "info";
    var br = boardRect(), bc = centre(br), L = layer();
    var w = clamp(br.width * 0.9, 220, 520);
    var el = mk("div", "fx-banner fx-tone-" + tone, L);
    el.style.left = px(bc.x); el.style.top = px(bc.y);
    el.style.width = px(w);
    var span = mk("span", "fx-banner-text", el);
    span.textContent = String(text == null ? "" : text);
    mk("b", "fx-banner-shine", el);
    play(tone === "turn" ? "chime" : tone === "good" ? "good" : tone === "bad" ? "bad" : "flip");
    var base = "translate(-50%,-50%) ";
    try {
      if (reduced() || hidden()) {
        await anim(el, [{ opacity: 0, transform: base }, { offset: 0.15, opacity: 1, transform: base }, { offset: 0.85, opacity: 1, transform: base }, { opacity: 0, transform: base }],
          { duration: 1000, fill: "forwards" });
      } else {
        await anim(el, [
          { transform: base + "translateX(-125vw) skewX(-14deg)", opacity: 1, easing: "cubic-bezier(.15,.8,.3,1)" },
          { offset: 0.24, transform: base + "translateX(14px) skewX(4deg)", opacity: 1, easing: "ease-out" },
          { offset: 0.32, transform: base + "translateX(0) skewX(0deg)", opacity: 1 },
          { offset: 0.78, transform: base + "translateX(-4px) skewX(0deg)", opacity: 1, easing: "cubic-bezier(.6,0,.85,.4)" },
          { transform: base + "translateX(125vw) skewX(-14deg)", opacity: 1 },
        ], { duration: 1250, fill: "forwards" });
      }
    } finally { rm(el); }
  }

  // ---------------------------------------------------------------- confetti
  async function confetti() {
    var L = layer();
    var red = reduced() || hidden();
    var vw = W.innerWidth || 360, vh = W.innerHeight || 640;
    var dpr = Math.min(2, W.devicePixelRatio || 1);
    var cv = mk("canvas", "fx-confetti", L);
    cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
    cv.style.width = px(vw); cv.style.height = px(vh);
    var ctx = null;
    try { ctx = cv.getContext("2d"); } catch (e) { ctx = null; }
    var bc = boardCentre();
    var rays = mk("div", "fx-rays", L);
    var rs = Math.max(vw, vh) * 1.6;
    rays.style.width = rays.style.height = px(rs);
    rays.style.left = px(bc.x - rs / 2); rays.style.top = px(bc.y - rs / 2);
    play("win");
    anim(rays, [
      { opacity: 0, transform: "scale(0.6) rotate(0deg)" },
      { offset: 0.2, opacity: 1, transform: "scale(1) rotate(12deg)" },
      { offset: 0.75, opacity: 0.8, transform: "scale(1.05) rotate(45deg)" },
      { opacity: 0, transform: "scale(1.1) rotate(60deg)" },
    ], { duration: red ? 1500 : 3200, easing: "ease-out", fill: "forwards" });

    var colors = ["#e3b448", "#f6d77a", "#fff8e6", "#f4ead5", "#d66fa5", "#6fb7d6", "#4caf7a", "#e8913a", "#5468c9", "#ffffff"];
    var N = red ? 40 : 170, parts = [];
    for (var i = 0; i < N; i++) {
      var mode = i % 5;
      var p = { c: colors[i % colors.length], w: rand(6, 11), h: rand(9, 16), rot: rand(0, 6.28), vr: rand(-9, 9), ph: rand(0, 6.28), vph: rand(6, 14), round: Math.random() < 0.22 };
      if (mode < 2) { p.x = rand(-10, vw * 0.12); p.y = vh + 10; p.vx = rand(200, 560); p.vy = -rand(900, 1450); }
      else if (mode < 4) { p.x = vw - rand(-10, vw * 0.12); p.y = vh + 10; p.vx = -rand(200, 560); p.vy = -rand(900, 1450); }
      else { p.x = rand(0, vw); p.y = -rand(10, 200); p.vx = rand(-40, 40); p.vy = rand(0, 120); }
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
          ctx.clearRect(0, 0, vw, vh);
          var alpha = t > 0.8 ? (1 - t) / 0.2 : 1;
          ctx.globalAlpha = alpha;
          for (var i = 0; i < parts.length; i++) {
            var p = parts[i];
            if (sec < p.delay) continue;
            var drag = 1 - 2.4 * dt;
            p.vx *= drag; p.vy = p.vy * drag + 1500 * dt;
            p.x += (p.vx + Math.sin(p.ph) * 40) * dt; p.y += p.vy * dt;
            p.rot += p.vr * dt; p.ph += p.vph * dt;
            if (p.y > vh + 30) continue;
            ctx.save();
            ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.ph));
            ctx.fillStyle = p.c;
            if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, 6.283); ctx.fill(); }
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
    if (reduced() || hidden()) return;
    var el = cfg.boardEl || cfg.root;
    if (!el) return;
    vibrate(35);
    var base = "";
    try { var t = W.getComputedStyle(el).transform; base = t && t !== "none" ? " " + t : ""; } catch (e) { base = ""; }
    var k = [[0, 0], [-7, 3], [6, -4], [-5, 2], [4, 3], [-3, -2], [2, 1], [0, 0]];
    await anim(el, k.map(function (o) { return { transform: "translate(" + o[0] + "px," + o[1] + "px)" + base }; }),
      { duration: 380, easing: "ease-out" });
  }

  // ---------------------------------------------------------------- v2: grace (은혜의 탕감)
  var DOVE_SVG = '<svg viewBox="0 0 80 50" aria-hidden="true">' +
    '<path class="fx-dove-body" d="M4 40c4-4 5-7 4-10 10-4 22-4 36-2 8-4 15-6 22-4 4 1 6 3 10 3-4 2-7 3-10 4-6 7-18 9-30 7-10-1-20-2-32 2z" fill="currentColor"/>' +
    '<g class="fx-dove-wing"><path d="M30 30c-2-12 4-22 18-28-2 10-2 18 2 26z" fill="currentColor"/></g>' +
    '<circle cx="68" cy="26.5" r="1.2" fill="#6b5a2e"/></svg>';

  async function grace(playerId) {
    var target = call(cfg.cashEl, playerId), tokEl = call(cfg.tokenEl, playerId);
    var tr = rectOf(target) || rectOf(tokEl);
    var p = tr ? centre(tr) : boardCentre();
    var red = reduced() || hidden();
    var L = layer(), vw = W.innerWidth || 360;
    var bw = clamp((tr ? tr.width : 60) * 1.5, 70, 150);
    var beam = mk("div", "fx-beam", L);
    beam.style.left = px(p.x - bw / 2); beam.style.top = "0px";
    beam.style.width = px(bw); beam.style.height = px(Math.max(40, p.y + 14));
    beam.style.opacity = "0";
    var pool = mk("div", "fx-pool", L);
    var pw = bw * 1.3;
    pool.style.width = px(pw); pool.style.height = px(pw * 0.42);
    pool.style.left = px(p.x - pw / 2); pool.style.top = px(p.y - pw * 0.21);
    pool.style.opacity = "0";
    var label = mk("div", "fx-grace-text", L);
    label.textContent = "은혜의 탕감";
    var ly = p.y < 90 ? p.y + (tr ? tr.height / 2 : 0) + 30 : p.y - (tr ? tr.height / 2 : 0) - 34;
    label.style.left = px(clamp(p.x, 80, vw - 80)); label.style.top = px(ly);
    label.style.opacity = "0";
    var dove = mk("div", "fx-dove", L);
    var ds = clamp(bw * 0.55, 40, 64);
    dove.style.width = px(ds); dove.style.height = px(ds * 0.625);
    dove.innerHTML = DOVE_SVG;
    dove.style.opacity = "0";
    play("grace");
    try {
      var beamIn = anim(beam, [{ opacity: 0, transform: "scaleX(0.35)" }, { opacity: 1, transform: "scaleX(1)" }],
        { duration: red ? 200 : 600, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" });
      anim(pool, [{ opacity: 0, transform: "scale(0.5)" }, { opacity: 1, transform: "scale(1)" }],
        { duration: red ? 200 : 700, delay: red ? 0 : 200, easing: "ease-out", fill: "forwards" });
      anim(label, [{ opacity: 0, transform: "translate(-50%,-50%) translateY(10px) scale(0.92)" },
        { opacity: 1, transform: "translate(-50%,-50%) translateY(0) scale(1)" }],
        { duration: red ? 200 : 600, delay: red ? 0 : 500, easing: "cubic-bezier(.2,.8,.3,1.2)", fill: "forwards" });
      if (red) {
        dove.style.transform = "translate(" + px(p.x - ds / 2) + "," + px(Math.max(4, p.y - ds * 1.6)) + ")";
        await anim(dove, [{ opacity: 0 }, { opacity: 0.95 }], { duration: 200, fill: "forwards" });
        await beamIn;
        await sleep(700);
      } else {
        // the dove glides down the beam, hovers over the badge, then rises away
        var hover = { x: p.x - ds / 2, y: Math.max(6, p.y - ds * 1.55) };
        var from = { x: p.x - ds / 2 - Math.min(110, vw * 0.25), y: -ds };
        var ctrl = { x: p.x - ds / 2 + 40, y: lerp(from.y, hover.y, 0.35) };
        await sleep(150);
        await tween(900, function (t) {
          var e = ease.outCubic(t), u = 1 - e;
          var x = u * u * from.x + 2 * u * e * ctrl.x + e * e * hover.x;
          var y = u * u * from.y + 2 * u * e * ctrl.y + e * e * hover.y;
          dove.style.opacity = String(clamp(t / 0.25, 0, 1));
          dove.style.transform = "translate(" + px(x) + "," + px(y) + ") rotate(" + (lerp(18, -4, e)).toFixed(2) + "deg)";
        });
        sparkle(p, { n: 9, spread: clamp(bw * 0.45, 26, 60) });
        ring(p, clamp(bw * 0.9, 60, 120), "fx-ring-light", 800);
        var tk = rectOf(tokEl);
        if (tk && tokEl !== target) { ring(centre(tk), clamp(tk.width * 2.4, 40, 80), "fx-ring-light", 800); sparkle(centre(tk), { n: 5, spread: 18 }); }
        await tween(800, function (t) {
          var bob = Math.sin(t * Math.PI * 2) * 3;
          dove.style.transform = "translate(" + px(hover.x) + "," + px(hover.y + bob) + ") rotate(" + (-4 + Math.sin(t * Math.PI * 2) * 2).toFixed(2) + "deg)";
        });
        var away = { x: hover.x + Math.min(140, vw * 0.3), y: -ds * 1.4 };
        await tween(750, function (t) {
          var e = ease.inCubic(t);
          dove.style.transform = "translate(" + px(lerp(hover.x, away.x, e)) + "," + px(lerp(hover.y, away.y, e)) + ") rotate(" + (lerp(-4, -22, e)).toFixed(2) + "deg)";
          dove.style.opacity = String(1 - clamp((t - 0.55) / 0.45, 0, 1));
        });
      }
      await Promise.all([
        anim(beam, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 200 : 600, fill: "forwards" }),
        anim(pool, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 200 : 600, fill: "forwards" }),
        anim(label, [{ opacity: 1, transform: "translate(-50%,-50%)" }, { opacity: 0, transform: "translate(-50%,-50%) translateY(-10px)" }],
          { duration: red ? 200 : 600, fill: "forwards" }),
        anim(dove, [{ opacity: Number(dove.style.opacity) || 0 }, { opacity: 0 }], { duration: 150, fill: "forwards" }),
      ]);
    } finally { rm(beam); rm(pool); rm(label); rm(dove); }
  }

  // ---------------------------------------------------------------- v2: pause / resume
  var LAMP_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<g class="fx-lamp-flame"><path d="M33 8c4 6 7 10 7 15a7 7 0 0 1-14 0c0-5 3-9 7-15z" fill="#ffd36b"/>' +
    '<path d="M33 15c2 3 3.5 5.5 3.5 8a3.5 3.5 0 0 1-7 0c0-2.5 1.5-5 3.5-8z" fill="#fff6d0"/></g>' +
    '<path d="M8 38c6-4 16-6 26-6 9 0 15 2 20 5l6-3c-1 4-3 7-6 8-4 6-12 9-21 9-11 0-20-4-25-11z" fill="#c99a2e"/>' +
    '<path d="M10 39c6 6 14 9 24 9s16-3 20-7" fill="none" stroke="#8a6416" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M24 50h20l3 6H21z" fill="#a37a22"/><path d="M30 31h6v4h-6z" fill="#8a6416"/></svg>';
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
    var red = reduced() || hidden();
    if (on === false || on === 0) {
      var st = pauseSt;
      pauseSt = null;
      if (!st) return;
      try { W.removeEventListener("resize", st.onResize); } catch (e) { /* ignore */ }
      play("unpause");
      st.el.classList.add("fx-pause-off");
      var glow = mk("div", "fx-pause-glow", st.el);
      anim(glow, [{ opacity: 0 }, { offset: 0.35, opacity: 1 }, { opacity: 0 }], { duration: red ? 300 : 900, fill: "forwards" });
      await anim(st.el, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 250 : 900, easing: "ease-in-out", fill: "forwards" });
      rm(st.el);
      return;
    }
    if (pauseSt && pauseSt.el.isConnected !== false) return; // already showing
    if (pauseSt) { try { W.removeEventListener("resize", pauseSt.onResize); } catch (e) { /* ignore */ } pauseSt = null; }
    var h = pauseHost();
    var el = mk("div", "fx-pause" + (h.inBoard ? " fx-pause-inboard" : ""), h.host);
    el.setAttribute("aria-hidden", "true");
    var lamp = mk("div", "fx-lamp", el);
    mk("div", "fx-lamp-halo", lamp);
    var art = mk("div", "fx-lamp-art", lamp); art.innerHTML = LAMP_SVG;
    var text = mk("div", "fx-pause-text", el); text.textContent = "저장되었어요";
    var st2 = { el: el, inBoard: h.inBoard, onResize: null };
    st2.onResize = function () { placePause(st2); };
    try { W.addEventListener("resize", st2.onResize); } catch (e) { /* ignore */ }
    placePause(st2);
    pauseSt = st2;
    play("lamp");
    anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 250 : 1000, easing: "ease-out", fill: "forwards" });
    anim(lamp, [{ opacity: 0, transform: "translateY(10px) scale(0.85)" }, { opacity: 1, transform: "translateY(0) scale(1)" }],
      { duration: red ? 200 : 800, delay: red ? 0 : 250, easing: "cubic-bezier(.2,.8,.3,1.1)", fill: "both" });
    await anim(text, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: red ? 200 : 600, delay: red ? 100 : 700, easing: "ease-out", fill: "both" });
    await sleep(red ? 200 : 300);
    // the words rest a while, then fade so the table stays calm (the lamp keeps glowing)
    setTimeout(function () {
      if (pauseSt !== st2) return;
      anim(text, [{ opacity: 1 }, { opacity: 0 }], { duration: 900, fill: "forwards" });
    }, 2600);
  }

  // ---------------------------------------------------------------- v2: supply counter pulse
  async function supplyPulse(kind, opts) {
    opts = opts || {};
    var el = call(cfg.supplyEl, kind === "hotel" ? "hotel" : "house");
    var r = rectOf(el);
    if (!r) return;
    var red = reduced() || hidden();
    play("pulse");
    var c = centre(r);
    if (!red) ring(c, clamp(Math.max(r.width, r.height) * 1.5, 28, 70), kind === "hotel" ? "fx-ring-light" : "fx-ring-gold", 480);
    var d = Number(opts.delta);
    if (d) floatLabel({ x: c.x, y: c.y - r.height * 0.6 }, (d > 0 ? "+" : "−") + Math.abs(d), d > 0 ? "fx-pos fx-small" : "fx-neg fx-small");
    await anim(el, red ? [{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }] :
      [{ scale: "1" }, { offset: 0.35, scale: "1.22" }, { offset: 0.7, scale: "0.96" }, { scale: "1" }],
    { duration: red ? 300 : 460, easing: "ease-out" });
  }

  // ---------------------------------------------------------------- v2: auction gavel
  var GAVEL_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
    '<path d="M30 31 55 56" stroke="#7a4a2a" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M30 31 55 56" stroke="#a8693c" stroke-width="2.5" stroke-linecap="round" opacity=".7"/>' +
    '<g transform="rotate(45 24 25)"><rect x="9" y="17" width="30" height="16" rx="4" fill="#8a5330"/>' +
    '<rect x="9" y="17" width="5" height="16" rx="2" fill="#e3b448"/><rect x="34" y="17" width="5" height="16" rx="2" fill="#e3b448"/>' +
    '<rect x="14" y="19" width="20" height="3" rx="1.5" fill="#b87a4c" opacity=".8"/></g></svg>';

  async function auctionGavel(squareIndex, winnerColor, opts) {
    opts = opts || {};
    var r = sqRect(squareIndex);
    var c = r ? centre(r) : boardCentre();
    var cell = r ? Math.min(r.width, r.height) : 40;
    var red = reduced() || hidden();
    var L = layer(), vw = W.innerWidth || 360;
    var color = winnerColor || "#b8892a";
    var gs = clamp(cell * 1.9, 52, 84);
    // keep the gavel on screen: it swings in from the right unless the square is at the right edge
    var side = c.x > vw - gs * 1.2 ? -1 : 1;
    var block = mk("div", "fx-gavel-block", L);
    block.style.width = px(gs * 0.62); block.style.height = px(gs * 0.2);
    block.style.left = px(c.x - gs * 0.31); block.style.top = px(c.y + cell * 0.08);
    var gavel = mk("div", "fx-gavel", L);
    gavel.style.width = gavel.style.height = px(gs);
    // the head's centre sits near (24,25)/64 of the box; place it over the square centre on impact
    gavel.style.left = px(c.x - gs * (side > 0 ? 0.37 : 0.63)); gavel.style.top = px(c.y - gs * 0.55);
    gavel.style.transformOrigin = side > 0 ? "86% 88%" : "14% 88%";
    gavel.innerHTML = GAVEL_SVG;
    if (side < 0) gavel.firstChild && gavel.firstChild.setAttribute && gavel.firstChild.setAttribute("style", "transform:scaleX(-1)");
    var st = mk("div", "fx-sold", L);
    st.textContent = opts.text || "낙찰!";
    st.style.left = px(clamp(c.x, 60, vw - 60)); st.style.top = px(c.y - cell * 0.15 - 28);
    st.style.color = color; st.style.borderColor = color;
    st.style.opacity = "0";
    var up = (side > 0 ? 1 : -1) * 48;
    try {
      if (red) {
        gavel.style.opacity = "0";
        await anim(gavel, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: "forwards" });
        play("gavel");
        await anim(st, [{ opacity: 0, transform: "translate(-50%,-50%) rotate(-8deg)" }, { opacity: 1, transform: "translate(-50%,-50%) rotate(-8deg)" }],
          { duration: 160, fill: "forwards" });
        await sleep(700);
      } else {
        await anim(block, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 180, fill: "forwards" });
        // raise, a small tap, raise higher, then the decisive strike
        await anim(gavel, [
          { opacity: 0, transform: "rotate(" + up + "deg)" },
          { offset: 0.25, opacity: 1, transform: "rotate(" + up + "deg)" },
          { offset: 0.42, opacity: 1, transform: "rotate(" + (up * 0.15) + "deg)", easing: "cubic-bezier(.2,.8,.3,1)" },
          { offset: 0.62, opacity: 1, transform: "rotate(" + (up * 1.25) + "deg)", easing: "cubic-bezier(.6,0,.9,.4)" },
          { opacity: 1, transform: "rotate(" + (-up * 0.06) + "deg)" },
        ], { duration: 720, fill: "forwards" });
        play("gavel");
        vibrate(20);
        ring(c, cell * 1.8, "fx-ring-gold", 420);
        dust({ x: c.x, y: c.y + cell * 0.18 }, { n: 7, spread: cell * 0.7, size: cell * 0.22 });
        anim(gavel, [
          { transform: "rotate(" + (-up * 0.06) + "deg)" },
          { offset: 0.4, transform: "rotate(" + (up * 0.22) + "deg)" },
          { transform: "rotate(" + (up * 0.12) + "deg)" },
        ], { duration: 320, easing: "ease-out", fill: "forwards" });
        await anim(st, [
          { opacity: 0, transform: "translate(-50%,-50%) rotate(-20deg) scale(2.3)" },
          { offset: 0.7, opacity: 1, transform: "translate(-50%,-50%) rotate(-9deg) scale(0.92)" },
          { opacity: 1, transform: "translate(-50%,-50%) rotate(-8deg) scale(1)" },
        ], { duration: 280, easing: "cubic-bezier(.55,0,.8,.6)", fill: "forwards" });
        play("stamp");
        sparkle({ x: clamp(c.x, 60, vw - 60), y: c.y - cell * 0.15 - 28 }, { n: 7, spread: 40 });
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
    // a sheet or modal covering the token hides the bubble (checked a few times a second)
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
      var tokEl = call(cfg.tokenEl, playerId), r = rectOf(tokEl);
      var key = "";
      if (r) {
        var p = centre(r);
        if (!now || now - t.checkAt > 300) { t.checkAt = now || 0; t.vis = thinkerVisible(tokEl, p); }
        key = Math.round(p.x) + "," + Math.round(r.top) + "," + (t.vis ? 1 : 0);
        if (key !== t.last) {
          t.last = key;
          el.style.transform = "translate(" + px(p.x) + "," + px(r.top - 4) + ")";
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
    var red = reduced() || hidden();
    var br = boardRect(), c = centre(r), L = layer();
    var cell = Math.max(r.width, r.height);
    var rad = clamp(cell * 0.95, 22, 70);
    var spot = mk("div", "fx-focus", L);
    spot.style.left = px(br.left); spot.style.top = px(br.top);
    spot.style.width = px(br.width); spot.style.height = px(br.height);
    var lx = c.x - br.left, ly = c.y - br.top;
    spot.style.background = "radial-gradient(circle at " + px(lx) + " " + px(ly) + ", rgba(255,246,214,.16) 0, rgba(255,246,214,0) " +
      px(rad) + ", rgba(10,12,30,.52) " + px(rad * 1.9) + ", rgba(10,12,30,.6) 100%)";
    spot.style.opacity = "0";
    var arrow = mk("div", "fx-focus-arrow", L);
    var aw = clamp(cell * 0.6, 14, 26);
    arrow.style.width = px(aw); arrow.style.height = px(aw * 0.7);
    arrow.style.left = px(c.x - aw / 2);
    arrow.style.top = px(c.y - r.height / 2 - aw * 0.95);
    arrow.style.opacity = "0";
    var stop = false, stopNow;
    var stopP = new Promise(function (res) { stopNow = res; });
    var mine = function () { stop = true; stopNow(); };
    focusPrev = mine;
    play("focus");
    try {
      anim(spot, [{ opacity: 0 }, { opacity: 1 }], { duration: red ? 150 : 350, easing: "ease-out", fill: "forwards" });
      if (red) {
        arrow.style.opacity = "1";
        await Promise.race([sleep(1100), stopP]);
      } else {
        ring(c, rad * 2, "fx-ring-light", 700);
        await Promise.race([stopP, tween(1300, function (t) {
          if (stop) return;
          var bob = Math.abs(Math.sin(t * Math.PI * 3)) * aw * 0.35;
          arrow.style.opacity = String(clamp(t / 0.12, 0, 1));
          arrow.style.transform = "translateY(" + px(-bob) + ")";
        })]);
        if (!stop) ring(c, rad * 1.6, "fx-ring-light", 600);
        if (!stop) await sleep(250);
      }
      await Promise.all([
        anim(spot, [{ opacity: 1 }, { opacity: 0 }], { duration: red ? 150 : 400, fill: "forwards" }),
        anim(arrow, [{ opacity: Number(arrow.style.opacity) || 1 }, { opacity: 0 }], { duration: red ? 150 : 300, fill: "forwards" }),
      ]);
    } finally {
      rm(spot); rm(arrow);
      if (focusPrev === mine) focusPrev = null;
    }
  }

  // ---------------------------------------------------------------- public API
  function init(o) {
    o = o || {};
    ["root", "boardEl", "squareRect", "tokenEl", "cashEl", "potEl", "supplyEl"].forEach(function (k) { if (k in o) cfg[k] = o[k]; });
    if (o.assetBase) ASSET_BASE = String(o.assetBase).replace(/\/?$/, "/");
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
  };
})();
