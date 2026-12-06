/* 약속의 땅 — screens, board and panels (UI agent).
   window.UI = { init(root, api, THEME, GUIDE), render(view|null, opts), toast(msg) }
   Plain ES2020, no modules. Static data from window.BOARD, words from THEME, animations from window.FX (optional). */
(function () {
  "use strict";

  // ---------- static helpers ----------
  const BD = () => window.BOARD || { SQUARES: [], GROUPS: {}, TOKENS: {}, DECKS: {}, ROAD_RENT: [], UTILITY_MULT: [], RULES: {}, PLAYER_COLORS: [], BUILDING: {} };
  const SQ = (i) => BD().SQUARES[i] || { type: "start", name: "?" };
  const GRP = (g) => (BD().GROUPS || {})[g] || null;
  const TOKEN_EMOJI = { dove: "🕊️", fish: "🐟", ark: "🚢", lamb: "🐑", lamp: "🪔", scroll: "📜", harp: "🎶", olive: "🌿" };
  const TILE = {
    start: ["start", "🌅"], wilderness: ["wilderness", "🏜️"], sabbath: ["sabbath", "🕯️"], whale: ["whale", "🐋"],
    tax: ["tax", "🪙"], road: ["road", "🛤️"], grace: ["grace", "✨"], word: ["word", "📖"],
  };
  const LSK = { name: "pl.ui.name", token: "pl.ui.token", sound: "pl.sound", cam: "pl.ui.cam", flat: "pl.ui.flat" };
  const EMOTES_DEFAULT = ["🙏", "🙌", "😂", "😱", "👏", "🔥", "❤️", "😭"];
  // asset folder, resolved from this script's own address (works from index.html and ui/dev.html)
  const ASSET = (function () {
    try {
      const src = document.currentScript && document.currentScript.src;
      if (src) return new URL("../assets/", src).href;
    } catch (e) { /* ignore */ }
    return "./assets/";
  })();

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("ko-KR");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
  };
  // Korean particle after a word: josa("하란", "을/를") → "하란을"
  function josa(w, pair) {
    w = String(w);
    const [a, b] = pair.split("/");
    const code = w.trim().slice(-1).charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return w + (pair === "으로/로" ? "로" : b);
    const jong = code % 28;
    if (pair === "으로/로") return w + (jong === 0 || jong === 8 ? "로" : "으로");
    return w + (jong ? a : b);
  }
  function imgTag(src, emoji, cls, alt) {
    const fb = `this.onerror=null;var s=document.createElement('span');s.className='pl-emo ${cls || ""}';s.textContent='${emoji}';this.replaceWith(s)`;
    return `<img class="${cls || ""}" src="${src}" alt="${esc(alt || "")}" draggable="false" onerror="${fb}">`;
  }
  const tokenImg = (k, cls) => imgTag(`${ASSET}tokens/${k}.svg`, TOKEN_EMOJI[k] || "●", cls || "pl-tok-img", (BD().TOKENS[k] || {}).name || k);
  // the second tax square gets its own art when the ART agent made it; else the first tax art
  function taxImg(i) {
    const taxes = (BD().SQUARES || []).map((q, k) => (q.type === "tax" ? k : -1)).filter((k) => k >= 0);
    if (taxes.indexOf(i) > 0) {
      const fb = `this.onerror=function(){this.onerror=null;var s=document.createElement('span');s.className='pl-emo pl-tile-img';s.textContent='🪙';this.replaceWith(s)};this.src='${ASSET}tiles/tax.svg'`;
      return `<img class="pl-tile-img" src="${ASSET}tiles/tax2.svg" alt="" draggable="false" onerror="${fb}">`;
    }
    return imgTag(`${ASSET}tiles/tax.svg`, "🪙", "pl-tile-img");
  }
  function tileImg(sq, i) {
    let key;
    if (sq.type === "card") key = sq.deck === "word" ? "word" : "grace";
    else if (sq.type === "utility") {
      const pool = /못|호수|바다/.test(sq.name || "");
      return imgTag(`${ASSET}tiles/${pool ? "utility-pool" : "utility-well"}.svg`, pool ? "🌊" : "💧", "pl-tile-img");
    } else if (sq.type === "tax") return taxImg(i);
    else key = sq.type;
    const t = TILE[key];
    return t ? imgTag(`${ASSET}tiles/${t[0]}.svg`, t[1], "pl-tile-img") : "";
  }
  const botImg = (cls) => imgTag(`${ASSET}icons/bot.svg`, "🤖", cls || "pl-bot-img", "AI");
  // coin and dice art from the ART agent, with CSS-drawn fallbacks when the files are missing
  const coinImg = (cls) => imgTag(`${ASSET}icons/coin.svg`, "", "pl-coin-i" + (cls ? " " + cls : ""), "");
  const diceImg = (cls) => imgTag(`${ASSET}icons/dice.svg`, "🎲", "pl-dice-i" + (cls ? " " + cls : ""), "");
  // small UI icon set (original line icons, 24×24, stroke = currentColor)
  const SVG = (d, o) => `<svg class="pl-ico${o && o.cls ? " " + o.cls : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="${(o && o.w) || 2.2}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICONS = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    flat: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16M10 4v16"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    bag: '<rect x="3.5" y="7.5" width="17" height="12.5" rx="3"/><path d="M8.5 7.5V6a2 2 0 012-2h3a2 2 0 012 2v1.5M3.5 12.5h17"/>',
    swap: '<path d="M7 4L3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1.8 2 5.2 2 7 0"/><circle cx="9" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
    soundOn: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
    soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
    book: '<path d="M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5z"/><path d="M5 19.5A1.5 1.5 0 006.5 21H19M9 7.5h6"/>',
    save: '<path d="M6 4h10l4 4v12H4V4z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    door: '<path d="M14 4H6v16h8"/><path d="M11 12h10M17.5 8.5L21 12l-3.5 3.5"/>',
    crown: '<path d="M3.5 8l4 4 4.5-7 4.5 7 4-4-1.5 11h-14z"/>',
    robot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9.5 13h.01M14.5 13h.01M3 12.5v3M21 12.5v3"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2.5 2.5M15 8l2 2"/>',
    home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    wifiOff: '<path d="M3 3l18 18M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 014.4-2.4M14.6 10.1A10 10 0 0119 12.5M12 20h.01"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const icon = (k, o) => SVG(ICONS[k] || "", o);
  // a round glass icon button (HUD, sheet header)
  const iconBtn = (act, k, label, o) => `<button type="button" class="pl-ibtn${o && o.cls ? " " + o.cls : ""}" data-act="${act}"${o && o.arg != null ? ` data-arg="${esc(o.arg)}"` : ""} aria-label="${esc(label)}"${o && o.pressed != null ? ` aria-pressed="${!!o.pressed}"` : ""}>${icon(k)}</button>`;
  // money with the coin glyph
  const money = (n, cls) => `<span class="pl-money${cls ? " " + cls : ""}">${coinImg()}<b>${fmt(n)}</b></span>`;
  const sqColor = (i) => {
    const q = SQ(i), g = q.group && GRP(q.group);
    if (g) return g.color;
    if (q.type === "road") return "#8a96ad";
    if (q.type === "utility") return "#16c2b4";
    return "#ffc93c";
  };
  const typeLabel = (q) => ({ road: "길", utility: "우물과 못", card: "카드", tax: "헌금", start: "출발", wilderness: "모서리", sabbath: "모서리", whale: "모서리" }[q.type] || "");
  const buyable = (i) => ["property", "road", "utility"].includes(SQ(i).type);
  // ---- board geometry: N squares on a (N/4 + 1)² ring; never hard-code counts or indices ----
  const NSQ = () => (BD().SQUARES || []).length || 40;
  const SIDE = () => Math.max(2, Math.round(NSQ() / 4));
  const WILD = () => (typeof BD().WILDERNESS === "number" ? BD().WILDERNESS : SIDE());
  // [row, col] in the grid, 1-based. 0 = bottom-right corner, then clockwise as seen (bottom row right→left …)
  function gridPos(i) {
    const s = SIDE(), g = s + 1;
    if (i <= s) return [g, g - i];
    if (i <= 2 * s) return [g - (i - s), 1];
    if (i <= 3 * s) return [1, 1 + (i - 2 * s)];
    return [1 + (i - 3 * s), g];
  }
  function sideOf(i) {
    const s = SIDE();
    return i % s === 0 ? "corner" : i < s ? "bottom" : i < 2 * s ? "left" : i < 3 * s ? "top" : "right";
  }
  // ---- v3 board plane: everything in board units (px of the un-transformed .pl-board) ----
  const BOARD_PX = 1100;            // size of the plane
  const PERSP = 1800;               // perspective() distance, board units
  const TILT_3D = 36;               // rotateX in the 3D view, degrees
  const MAT = 64;                   // grass mat margin around the slab
  const CU = () => BOARD_PX / (SIDE() + 2);   // regular tile width (corners are 1.5×)
  const BAND = () => Math.round(CU() * 0.3);  // colour band thickness
  // tile rectangle in board units
  function sqBox(i) {
    const s = SIDE(), U = CU(), C = 1.5 * U;
    const [r, c] = gridPos(i);
    const at = (k) => (k === 1 ? 0 : k === s + 1 ? BOARD_PX - C : C + (k - 2) * U);
    const len = (k) => (k === 1 || k === s + 1 ? C : U);
    return { x: at(c), y: at(r), w: len(c), h: len(r), side: sideOf(i) };
  }
  // centre of the tile's standing area (the body, away from the colour band), board units
  function sqCenter(i) {
    const b = sqBox(i);
    let x = b.x + b.w / 2, y = b.y + b.h / 2;
    const q = SQ(i);
    const half = q.type === "property" ? BAND() / 2 : 0;
    if (b.side === "bottom") y += half;
    else if (b.side === "top") y -= half;
    else if (b.side === "left") x -= half;
    else if (b.side === "right") x += half;
    return { x, y };
  }
  // square names on a phone: split at spaces into (at most) two lines; long lines get a smaller font
  function nameLines(name) {
    const parts = String(name || "").split(/\s+/).filter(Boolean);
    if (parts.length <= 1) return [String(name || "")];
    return [parts[0], parts.slice(1).join(" ")];
  }
  function sqNameHTML(name) {
    const lines = nameLines(name);
    const max = Math.max.apply(null, lines.map((l) => l.length));
    const cls = max >= 5 ? " is-xs" : max === 4 ? " is-sm" : "";
    return `<div class="pl-sq-name${cls}${lines.length > 1 ? " is-2" : ""}">${lines.map(esc).join("<br>")}</div>`;
  }
  const groupSquares = (g) => BD().SQUARES.map((q, i) => (q.group === g ? i : -1)).filter((i) => i >= 0);
  function findCard(deck, id) {
    const d = (BD().DECKS || {})[deck];
    return d && (d.cards || []).find((c) => c.id === id);
  }
  const dieFaces = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const dieHTML = (n) => `<div class="pl-die" data-n="${n || 0}">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => `<i class="${(dieFaces[n] || []).includes(k) ? "on" : ""}"></i>`).join("")}</div>`;

  // ---------- state ----------
  const S = {
    root: null, stage: null, api: null, T: {}, G: null,
    screen: null, view: null, meId: null, roomKey: null,
    lastSeen: -1, queue: [], playing: false, pendingView: null,
    disp: { pos: {}, cash: {}, squares: {}, pot: 0, turnId: null, jail: {}, out: {} },
    busy: null, sheet: null, sheetWrap: null, modal: null,
    names: {}, log: [], emoteSeen: {}, tradeSeen: new Set(),
    sqEls: [], tokenEls: {}, cashEls: {}, potEl: null, boardEl: null, stripKey: "",
    homeCode: "", homeToken: null, sound: false, endKey: "", endHidden: false,
    tradeDraft: null, lastTurnChip: null, fxReady: false,
    viewEl: null, camEl: null, landed: null, bldEls: {},
    // camera: base mode "follow" (token in the middle) or "all" (whole board); "free" after a drag/pinch
    cam: { mode: "follow", base: "follow", pid: null, pt: null, x: 0, y: 0, s: 1 }, flat: false, curEv: null,
    feeSeen: new Set(), pinOpen: false, pausedKey: "", lobbySeen: -1,
  };
  const T = () => S.T || {};
  const terms = () => (T().terms || {});
  const P = (id) => (S.view && S.view.players || []).find((p) => p.id === id) || null;
  const nameOf = (id) => { const p = P(id); return p ? p.name : S.names[id] || "누군가"; };
  const colorOf = (id) => { const p = P(id); return p ? p.color : "#999"; };
  const isMe = (id) => id && id === S.meId;
  const sqName = (i) => SQ(i).name;
  const cur = () => (BD().CURRENCY || {}).short || "T";
  const isEndless = (v) => !!(v = v || S.view) && !!v.settings && v.settings.mode === "endless";
  const isAuto = (p) => !!p && !p.bankrupt && !!(p.isBot || p.auto);
  const myFees = (v) => ((v = v || S.view) && v.mortgageFees || []).filter((f) => f.playerId === S.meId);
  // what the debtor could still raise (contract): cash + half of all building costs + mortgage values of unmortgaged squares
  function raisable(pid) {
    const v = S.view;
    const p = P(pid);
    if (!v || !p) return 0;
    let t = p.cash || 0;
    Object.keys(v.squares || {}).forEach((k) => {
      const st = v.squares[k];
      if (st.ownerId !== pid) return;
      const q = SQ(+k);
      if (q.group && st.level) t += st.level * ((GRP(q.group) || {}).build || 0) / 2;
      if (!st.mortgaged) t += q.mortgage != null ? q.mortgage : Math.floor((q.price || 0) / 2);
    });
    return t;
  }
  function relTime(at) {
    const d = Math.max(0, Date.now() - Number(at || 0));
    const m = Math.floor(d / 60000), h = Math.floor(d / 3600000), day = Math.floor(d / 86400000);
    if (m < 1) return "방금 전";
    if (h < 1) return `${m}분 전`;
    if (day < 1) return `${h}시간 전`;
    if (day < 30) return `${day}일 전`;
    const dt = new Date(Number(at));
    return `${dt.getFullYear()}.${dt.getMonth() + 1}.${dt.getDate()}`;
  }
  function vibrate(p) { try { if (S.sound && navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ } }

  // ---------- FX bridge (every call guarded; never blocks forever) ----------
  function fxFn(name) { const F = window.FX; return F && typeof F[name] === "function" ? F[name].bind(F) : null; }
  function fx(name, maxMs, ...args) {
    const f = fxFn(name);
    if (!f) return null;
    let p;
    try { p = Promise.resolve(f(...args)); } catch (e) { console.warn("FX." + name, e); return Promise.resolve(); }
    return Promise.race([p.catch((e) => console.warn("FX." + name, e)), wait(maxMs)]);
  }
  function fxInit() {
    const f = fxFn("init");
    if (!f || !S.boardEl) return;
    try {
      f({
        // v2 fields
        root: S.root,
        boardEl: S.viewEl || S.boardEl,
        squareRect: (i) => (S.sqEls[i] ? S.sqEls[i].getBoundingClientRect() : (typeof DOMRect === "function" ? new DOMRect() : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 })),
        tokenEl: (pid) => S.tokenEls[pid] || null,
        cashEl: (pid) => S.cashEls[pid] || null,
        potEl: () => S.potEl,
        // v3 fields (DESIGN.md "UI <-> FX")
        plane: () => S.boardEl,
        boardPx: () => BOARD_PX,
        squareCenter: (i) => sqCenter(Number(i)),
        standEl: (pid) => (S.tokenEls[pid] ? S.tokenEls[pid].querySelector(".pl-token-stand") : null),
        tilt: () => tiltDeg(),
        onHop: (pid, i) => onHop(pid, i),
        rollButton: () => (S.root ? S.root.querySelector(".pl-btn-roll") : null),
        supplyEl: (kind) => (S.root ? S.root.querySelector(kind === "hotel" ? ".pl-sup-hotel" : ".pl-sup-house") : null),
      });
      S.fxReady = true;
    } catch (e) { console.warn("FX.init", e); }
  }

  // ---------- generic DOM helpers ----------
  // replace innerHTML only when it changed; keep typed values and focus of [data-keep] inputs
  function setHTML(el, html) {
    if (!el || el._html === html) return false;
    const a = document.activeElement;
    let keep = null;
    if (a && el.contains(a) && a.dataset && a.dataset.keep) keep = { k: a.dataset.keep, s: a.selectionStart, e: a.selectionEnd };
    const vals = {};
    el.querySelectorAll("[data-keep]").forEach((x) => { vals[x.dataset.keep] = x.value; });
    const st = el.scrollTop;
    el.innerHTML = html;
    el._html = html;
    el.querySelectorAll("[data-keep]").forEach((x) => { if (vals[x.dataset.keep] != null && x.dataset.keepval !== "fixed") x.value = vals[x.dataset.keep]; });
    if (keep) {
      const n = el.querySelector(`[data-keep="${keep.k}"]`);
      if (n) { n.focus({ preventScroll: true }); try { n.setSelectionRange(keep.s, keep.e); } catch (e) { /* number inputs */ } }
    }
    el.scrollTop = st;
    return true;
  }
  // button builder. why = reason it can't be used (button looks off; tap explains)
  function btn(act, label, o) {
    o = o || {};
    const bk = o.bk || (o.arg != null ? act + ":" + o.arg : act);
    const cls = ["pl-btn", o.cls || ""];
    if (o.why) cls.push("is-off");
    if (S.busy === bk) cls.push("is-busy");
    return `<button type="button" class="${cls.join(" ")}" data-act="${act}"${o.arg != null ? ` data-arg="${esc(o.arg)}"` : ""} data-bk="${esc(bk)}"${o.why ? ` data-why="${esc(o.why)}"` : ""}${o.title ? ` aria-label="${esc(o.title)}"` : ""}><span class="pl-btn-in">${label}</span><span class="pl-spin" aria-hidden="true"></span></button>`;
  }
  function refreshBusy() {
    if (!S.root) return;
    S.root.classList.toggle("pl-busy", !!S.busy);
    S.root.querySelectorAll("[data-bk]").forEach((b) => b.classList.toggle("is-busy", b.dataset.bk === S.busy));
  }
  // run one server action with an instant pressed/spinner state
  async function run(bk, fn) {
    if (S.busy) return null;
    S.busy = bk;
    refreshBusy();
    try { return await fn(); }
    catch (e) { console.warn(e); toast("문제가 생겼어요. 다시 시도해 주세요"); return null; }
    finally { S.busy = null; refreshBusy(); }
  }

  // ---------- toast ----------
  function toast(msg) {
    if (!S.root || !msg) return;
    let box = S.root.querySelector(".pl-toasts");
    if (!box) { box = document.createElement("div"); box.className = "pl-toasts"; box.setAttribute("aria-live", "polite"); S.root.appendChild(box); }
    const t = document.createElement("div");
    t.className = "pl-toast";
    t.textContent = msg;
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    requestAnimationFrame(() => t.classList.add("show"));
    setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, 2600);
  }

  // ---------- modal (confirm / trade offer / card fallback) ----------
  function openModal(html, o) {
    closeModal();
    const w = document.createElement("div");
    w.className = "pl-modal-wrap" + (o && o.cls ? " " + o.cls : "");
    w.innerHTML = `<div class="pl-modal-back" data-act="${o && o.noBackClose ? "noop" : "modalCancel"}"></div><div class="pl-modal" role="dialog" aria-modal="true">${html}</div>`;
    S.root.appendChild(w);
    S.modal = Object.assign({ el: w }, o || {});
    requestAnimationFrame(() => w.classList.add("open"));
    return w;
  }
  function closeModal(result) {
    const m = S.modal;
    if (!m) return;
    S.modal = null;
    m.el.classList.remove("open");
    setTimeout(() => m.el.remove(), 250);
    if (m.resolve) m.resolve(result);
  }
  function confirmBox(title, text, okLabel, danger) {
    return new Promise((resolve) => {
      openModal(`<div class="pl-modal-title">${esc(title)}</div><div class="pl-modal-text">${esc(text)}</div>
        <div class="pl-modal-btns">${btn("modalCancel", "취소", { cls: "pl-btn-ghost" })}${btn("modalOk", esc(okLabel || "확인"), { cls: danger ? "pl-btn-red" : "pl-btn-cta" })}</div>`, { resolve });
    });
  }

  // ---------- bottom sheets ----------
  function sheetOpen(kind, arg) {
    closePop();
    S.sheet = { kind, arg };
    let w = S.sheetWrap;
    if (!w) {
      w = document.createElement("div");
      w.className = "pl-sheet-wrap";
      w.innerHTML = `<div class="pl-sheet-back" data-act="closeSheet"></div><div class="pl-sheet" role="dialog" aria-modal="true"><div class="pl-sheet-grip" data-act="closeSheet"></div><button type="button" class="pl-sheet-x" data-act="closeSheet" aria-label="닫기">${icon("close")}</button><div class="pl-sheet-body"></div></div>`;
      S.root.appendChild(w);
      S.sheetWrap = w;
      requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add("open")));
    }
    const body = w.querySelector(".pl-sheet-body");
    body._html = null;
    refreshSheet();
    body.scrollTop = 0;
  }
  function sheetClose() {
    const w = S.sheetWrap;
    if (!w) return;
    S.sheetWrap = null;
    S.sheet = null;
    w.classList.remove("open");
    setTimeout(() => w.remove(), 300);
  }
  function refreshSheet() {
    if (!S.sheet || !S.sheetWrap) return;
    const fn = SHEETS[S.sheet.kind];
    if (!fn) return;
    let html;
    try { html = fn(S.sheet.arg); } catch (e) { console.warn(e); html = `<p class="pl-muted">내용을 보여 주지 못했어요.</p>`; }
    if (html == null) { sheetClose(); return; }
    setHTML(S.sheetWrap.querySelector(".pl-sheet-body"), html);
  }

  // =====================================================================
  // HOME
  // =====================================================================
  function showHome(code) {
    S.screen = "home";
    S.root.classList.remove("pl-in-game");
    const toks = Object.keys(BD().TOKENS || {});
    if (!S.homeToken || !toks.includes(S.homeToken)) S.homeToken = ls.get(LSK.token, toks[0] || "dove");
    const name = ls.get(LSK.name, "");
    const hasSaved = !!(S.api && typeof S.api.savedGames === "function");
    const last = !hasSaved && S.api && typeof S.api.lastSession === "function" ? safe(() => S.api.lastSession()) : null;
    S.stage.innerHTML = `
    <div class="pl-screen pl-home">
      <div class="pl-home-hero">
        <div class="pl-logo-wrap">${imgLogo()}</div>
        <p class="pl-home-sub">${esc(T().subtitle || "")}</p>
      </div>
      <div class="pl-card pl-home-card">
        <label class="pl-label" for="pl-name">내 이름</label>
        <input class="pl-input" id="pl-name" data-keep="name" maxlength="12" placeholder="이름을 적어 주세요" autocomplete="nickname" enterkeyhint="done" value="${esc(name)}">
        <div class="pl-label">함께 걸을 말</div>
        <div class="pl-token-grid" id="pl-home-tokens">${homeTokensHTML()}</div>
        ${btn("create", "새 방 만들기", { cls: "pl-btn-cta pl-btn-lg" })}
        <div class="pl-or"><span>또는 방 코드로 참가</span></div>
        <div class="pl-join-row">
          <input class="pl-input pl-code-input" id="pl-code" data-input="code" maxlength="5" placeholder="ABCDE" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="go" value="${esc(code || "")}" aria-label="방 코드">
          ${btn("join", "참가하기", { cls: "pl-btn-blue" })}
        </div>
        <div class="pl-pin-row" id="pl-pin-row" hidden>
          <input class="pl-input pl-pin-input" id="pl-pin" data-input="pin" maxlength="4" inputmode="numeric" pattern="[0-9]*" placeholder="PIN 4자리" autocomplete="off" aria-label="PIN (다른 폰에서 이어할 때)">
          <small>게임 중인 방에 다른 폰으로 들어갈 때만 적어요. 이름도 그 방에서 쓰던 이름 그대로요.</small>
        </div>
        <button type="button" class="pl-pin-link" data-act="pinReveal" id="pl-pin-link">다른 폰에서 하던 게임이 있나요? PIN으로 이어하기</button>
      </div>
      <section class="pl-saved" id="pl-saved" hidden></section>
      <div class="pl-home-links">
        ${btn("rules", `${icon("book")}<span>게임 방법 보기</span>`, { cls: "pl-btn-glass" })}
        ${last && last.code ? btn("resumeLast", `${icon("back")}<span>${esc(last.code)} 방으로 돌아가기</span>`, { cls: "pl-btn-glass" }) : ""}
      </div>
      <p class="pl-home-foot">${esc(T().tagline || "")}</p>
    </div>`;
    if (code) setTimeout(() => { const n = document.getElementById("pl-name"); if (n && !n.value) n.focus(); }, 300);
    if (hasSaved) loadSaved();
  }
  // "이어하기": games this phone has played (api.savedGames → [{code, name, at}], newest first)
  function loadSaved() {
    let p;
    try { p = Promise.resolve(S.api.savedGames()); } catch (e) { return; }
    p.then((list) => {
      if (S.screen !== "home") return;
      const box = document.getElementById("pl-saved");
      if (!box) return;
      list = Array.isArray(list) ? list : list && Array.isArray(list.games) ? list.games : [];
      list = list.filter((g) => g && g.code).slice(0, 10);
      S.saved = list;
      box.hidden = !list.length;
      if (!list.length) { box.innerHTML = ""; return; }
      box.innerHTML = `<h3 class="pl-h3">이어하기 <small>이 폰에서 하던 순례</small></h3>
        <div class="pl-saved-list">${list.map((g) => `<button type="button" class="pl-saved-row" data-act="resumeGame" data-arg="${esc(g.code)}" data-bk="resumeGame:${esc(g.code)}">
          <span class="pl-saved-code">${esc(g.code)}</span>
          <span class="pl-saved-main"><b>${esc(g.name || "")}</b><small>${esc(relTime(g.at))}</small></span>
          <span class="pl-saved-go">이어하기${icon("arrow")}</span><span class="pl-spin" aria-hidden="true"></span></button>`).join("")}</div>`;
    }).catch(() => { /* ignore */ });
  }
  function pinPrompt(code, name, why) {
    S.pinOpen = true;
    openModal(`<div class="pl-modal-ico">${icon("key")}</div><div class="pl-modal-title">PIN으로 이어하기</div>
      <div class="pl-modal-text">${esc(why || "이 폰은 그 방에 처음이에요.")}<br>방 <b>${esc(code)}</b>에서 <b>${esc(name || "")}</b>님이 쓰던 PIN 4자리를 적어 주세요.<br><small>PIN은 게임 중 메뉴에서 볼 수 있어요.</small></div>
      <input class="pl-input pl-pin-input pl-pin-modal" id="pl-pin-m" data-input="pin" maxlength="4" inputmode="numeric" pattern="[0-9]*" placeholder="● ● ● ●" autocomplete="off" aria-label="PIN">
      <div class="pl-modal-btns">${btn("modalCancel", "취소", { cls: "pl-btn-ghost" })}${btn("pinJoin", "이어하기", { cls: "pl-btn-cta", arg: code + ":" + (name || "") })}</div>`, { resolve: () => { S.pinOpen = false; } });
    setTimeout(() => { const i = document.getElementById("pl-pin-m"); if (i) i.focus(); }, 320);
  }
  function safe(f) { try { return f(); } catch (e) { return null; } }
  function imgLogo() {
    const title = esc(T().title || "약속의 땅");
    const fb = `this.onerror=null;var h=document.createElement('h1');h.className='pl-logo-text';h.textContent='${title}';this.replaceWith(h)`;
    return `<img class="pl-logo" src="${ASSET}logo.svg" alt="${title}" onerror="${fb}">`;
  }
  function homeTokensHTML() {
    const toks = BD().TOKENS || {};
    return Object.keys(toks).map((k) => `<button type="button" class="pl-tokpick${k === S.homeToken ? " is-on" : ""}" data-act="homeToken" data-arg="${k}" aria-pressed="${k === S.homeToken}">
      <span class="pl-tokpick-img">${tokenImg(k)}</span><span class="pl-tokpick-name">${esc(toks[k].name)}</span></button>`).join("");
  }
  function homeName() {
    const el = document.getElementById("pl-name");
    const n = el ? el.value.trim() : "";
    if (!n) { toast("이름을 먼저 적어 주세요"); if (el) el.focus(); return null; }
    ls.set(LSK.name, n);
    return n;
  }

  // =====================================================================
  // LOBBY
  // =====================================================================
  function showLobby(v) {
    if (S.screen !== "lobby") {
      S.screen = "lobby";
      S.root.classList.remove("pl-in-game");
      sheetClose();
      S.stage.innerHTML = `<div class="pl-screen pl-lobby"><div class="pl-lobby-in" id="pl-lobby"></div></div>`;
      S.stage.querySelector("#pl-lobby")._html = null;
    }
    setHTML(document.getElementById("pl-lobby"), lobbyHTML(v));
  }
  function lobbyHTML(v) {
    const me = P(v.meId) || {};
    const amHost = v.hostId === v.meId;
    const set = v.settings || {};
    const toks = BD().TOKENS || {};
    const players = v.players || [];
    const maxP = (BD().RULES || {}).maxPlayers || 8;
    const taken = {};
    players.forEach((p) => { taken[p.tokenKey] = p; });
    const nonHostReady = players.filter((p) => p.id !== v.hostId && !p.isBot).every((p) => p.ready);
    const endless = isEndless(v);
    const startWhy = players.length < 2 ? "2명 이상 모여야 시작할 수 있어요" : !nonHostReady ? "모두 준비를 마쳐야 시작할 수 있어요" : null;
    const rows = players.map((p) => `
      <div class="pl-lp${p.online === false && !p.isBot ? " is-off" : ""}${p.id === v.meId ? " is-me" : ""}${p.isBot ? " is-bot" : ""}" style="--pc:${p.color}">
        <div class="pl-av">${tokenImg(p.tokenKey)}${p.isBot ? `<i class="pl-bot-badge">${botImg()}</i>` : '<i class="pl-dot"></i>'}</div>
        <div class="pl-lp-main"><div class="pl-lp-name">${esc(p.name)}${p.id === v.meId ? " <em>나</em>" : ""}</div>
          <div class="pl-lp-sub">${p.isBot ? "AI 순례자 · 스스로 굴리고 사고팔아요" : esc((toks[p.tokenKey] || {}).name || "")}${p.online === false && !p.isBot ? " · 연결 끊김" : ""}</div></div>
        <div class="pl-lp-state">${p.id === v.hostId ? `<span class="pl-tag gold">${icon("crown")}방장</span>` : p.isBot ? '<span class="pl-tag blue">AI</span>' : p.ready ? `<span class="pl-tag green">${icon("check")}준비 완료</span>` : '<span class="pl-tag">준비 중</span>'}</div>
        ${amHost && p.id !== v.meId ? btn("kick", p.isBot ? "빼기" : "내보내기", { arg: p.id, cls: "pl-btn-xs pl-btn-ghost danger" }) : ""}
      </div>`).join("");
    const canBot = amHost && players.length < maxP && typeof (S.api || {}).addBot === "function";
    const botRow = amHost ? `<div class="pl-addbot">${btn("addBot", `${botImg("pl-bot-img sm")}<span>AI 순례자 추가</span>`, { cls: "pl-btn-white", why: players.length >= maxP ? `${maxP}명이 가득 찼어요` : canBot ? null : "지금은 AI를 추가할 수 없어요" })}<small>사람이 모자라면 AI가 함께 걸어요</small></div>` : "";
    const empty = Array.from({ length: Math.max(0, Math.min(maxP, Math.max(3, players.length + 1)) - players.length) }, () =>
      `<div class="pl-lp is-empty"><div class="pl-av"></div><div class="pl-lp-main"><div class="pl-lp-name">빈 자리</div><div class="pl-lp-sub">친구를 기다리는 중…</div></div></div>`).join("");
    const tokGrid = Object.keys(toks).map((k) => {
      const owner = taken[k];
      const mine = owner && owner.id === v.meId;
      const why = owner && !mine ? `${owner.name}님이 고른 말이에요` : null;
      return `<button type="button" class="pl-tokpick${mine ? " is-on" : ""}${why ? " is-taken" : ""}" data-act="pickToken" data-arg="${k}" data-bk="pickToken:${k}"${why ? ` data-why="${esc(why)}"` : ""} style="${owner ? `--pc:${owner.color}` : ""}">
        <span class="pl-tokpick-img">${tokenImg(k)}</span><span class="pl-tokpick-name">${esc(toks[k].name)}</span>${owner && !mine ? `<i class="pl-tokpick-who">${esc(owner.name)}</i>` : ""}</button>`;
    }).join("");
    const rl = [0, 10, 15, 20, 25, 30];
    const toggle = (key, label, sub) => {
      const def = { auction: true, pot: false, evenBuild: true, doubleSalary: false, wildernessRent: true };
      const on = set[key] == null ? def[key] : !!set[key];
      return `<div class="pl-set-row"><div class="pl-set-l"><b>${label}</b><small>${sub}</small></div>
        ${amHost ? `<button type="button" class="pl-switch${on ? " is-on" : ""}" data-act="setting" data-arg="${key}" data-val="${on ? "0" : "1"}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"><i></i></button>` : `<span class="pl-tag${on ? " green" : ""}">${on ? "켜짐" : "꺼짐"}</span>`}</div>`;
    };
    const MODES = [
      ["classic", "클래식", "⚖️", "파산하면 빠져요. 마지막 한 사람이 남거나 정한 라운드가 끝나면 끝나요."],
      ["endless", "무제한", "♾️", "아무도 파산하지 않아요. 저장하고 며칠에 걸쳐 이어 하며, 방장이 끝낼 때 순위를 정해요."],
    ];
    const mode = endless ? "endless" : "classic";
    const modePick = `<div class="pl-modes">${MODES.map((m) => {
      const on = m[0] === mode;
      const inner = `<span class="pl-mode-ico">${imgTag(`${ASSET}icons/${m[0]}.svg`, m[2], "pl-mode-img", "")}</span><b>${m[1]}</b><small>${m[3]}</small>`;
      return amHost ? `<button type="button" class="pl-mode${on ? " is-on" : ""}" data-act="setting" data-arg="mode" data-val="${m[0]}" aria-pressed="${on}">${inner}</button>` : `<div class="pl-mode${on ? " is-on" : " is-dim"}">${inner}</div>`;
    }).join("")}</div>`;
    const settings = `
      <div class="pl-set-row"><div class="pl-set-l"><b>시작 달란트</b><small>모두 같은 금액으로 출발해요</small></div>
        ${amHost ? `<div class="pl-stepper">${btn("money", icon("minus"), { arg: -100, cls: "pl-step-b", title: "100 줄이기", why: (set.startMoney || 1600) <= 1000 ? "1,000보다 적게는 정할 수 없어요" : null })}<span class="pl-step-val">${fmt(set.startMoney || 1600)}</span>${btn("money", icon("plus"), { arg: 100, cls: "pl-step-b", title: "100 늘리기", why: (set.startMoney || 1600) >= 3000 ? "3,000보다 많이는 정할 수 없어요" : null })}</div>` : `<span class="pl-set-v">${fmt(set.startMoney || 1600)} ${cur()}</span>`}</div>
      <div class="pl-set-row col"><div class="pl-set-l"><b>라운드 제한</b><small>정한 라운드가 끝나면 총자산으로 순위를 정해요</small></div>
        <div class="pl-seg">${rl.map((n) => amHost ? `<button type="button" class="pl-seg-b${(set.roundLimit || 0) === n ? " is-on" : ""}" data-act="setting" data-arg="roundLimit" data-val="${n}">${n ? n : "없음"}</button>` : `<span class="pl-seg-b${(set.roundLimit || 0) === n ? " is-on" : ""}">${n ? n : "없음"}</span>`).join("")}</div></div>
      ${toggle("auction", "경매", "아무도 사지 않은 땅은 바로 경매에 올려요")}
      ${toggle("evenBuild", "고르게 짓기", "같은 색 땅에는 건물을 한 채씩 고르게 지어요")}
      <div class="pl-set-sub">집마다 다른 규칙</div>
      ${toggle("pot", "구제함", "헌금과 벌금을 모아 두었다가 안식일에 멈춘 사람이 받아요")}
      ${toggle("doubleSalary", "새벽 기도 두 배", "새벽 기도에 정확히 멈추면 만나를 400달란트 받아요")}
      ${toggle("wildernessRent", "광야에서도 통행료", "광야에 머무는 동안에도 내 땅의 통행료를 받아요")}`;
    return `
      <header class="pl-lob-hdr">
        ${btn("leave", `${icon("back")}<span>나가기</span>`, { cls: "pl-btn-glass pl-btn-sm" })}
        <span class="pl-lob-title">대기실</span>
        ${iconBtn("rules", "book", "게임 방법")}
      </header>
      <section class="pl-card pl-code-card">
        <div class="pl-code-label">방 코드</div>
        <div class="pl-code-big" data-act="copyCode" role="button" tabindex="0" aria-label="방 코드 ${esc(v.code)} 복사">${String(v.code || "").split("").map((c) => `<span>${esc(c)}</span>`).join("")}</div>
        <div class="pl-code-btns">${btn("share", `${icon("link")}<span>초대 링크 보내기</span>`, { cls: "pl-btn-blue" })}${btn("copyCode", `${icon("copy")}<span>코드 복사</span>`, { cls: "pl-btn-white" })}</div>
        <p class="pl-code-hint">친구에게 코드나 링크를 보내 주세요</p>
      </section>
      <section class="pl-card"><h3 class="pl-h3">순례자들 <small>${players.length}/${maxP}명</small></h3><div class="pl-lp-list">${rows}${empty}</div>${botRow}</section>
      <section class="pl-card"><h3 class="pl-h3">내 말 고르기</h3><div class="pl-token-grid">${tokGrid}</div></section>
      <section class="pl-card"><h3 class="pl-h3">게임 방식 <small>${amHost ? "방장이 골라요" : "방장이 정해요"}</small></h3>${modePick}</section>
      <section class="pl-card pl-card-list"><h3 class="pl-h3">게임 설정 <small>${amHost ? "방장만 바꿀 수 있어요" : "방장이 정해요"}</small></h3>${settings}</section>
      <div class="pl-lob-foot">
        ${amHost ? btn("start", `${diceImg()}<span>${esc(terms().start || "게임 시작")}</span>`, { cls: "pl-btn-cta pl-btn-lg", why: startWhy })
          : btn("ready", me.ready ? `${icon("check")}<span>${esc(terms().ready || "준비 완료")}</span><small>누르면 취소</small>` : esc(terms().notReady || "준비하기"), { cls: (me.ready ? "pl-btn-go" : "pl-btn-cta") + " pl-btn-lg" })}
        <p class="pl-lob-note">${amHost ? (startWhy || "모두 준비됐어요! 시작해 볼까요?") : me.ready ? "방장이 시작하기를 기다리는 중이에요" : "준비가 되면 버튼을 눌러 주세요"}</p>
      </div>`;
  }
  function inviteLink(code) { return `${location.origin}${location.pathname}?code=${encodeURIComponent(code)}`; }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); return ok;
      } catch (e2) { return false; }
    }
  }
  async function shareRoom() {
    const v = S.view;
    if (!v) return;
    const url = inviteLink(v.code);
    const text = `${T().title || "약속의 땅"} 방 코드 ${v.code} — 함께 순례를 떠나요!`;
    if (navigator.share) { try { await navigator.share({ title: T().title || "약속의 땅", text, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    toast((await copyText(url)) ? "초대 링크를 복사했어요" : url);
  }

  // =====================================================================
  // GAME SCREEN
  // =====================================================================
  function buildGame() {
    S.screen = "game";
    S.root.classList.add("pl-in-game");
    S.endHidden = false;
    S.stage.innerHTML = `
    <div class="pl-screen pl-game${S.flat ? " is-flat" : ""}">
      <header class="pl-hud-wrap">
        <div class="pl-hud" id="pl-hud">
          <div class="pl-hud-row">
            ${iconBtn("menu", "menu", "메뉴")}
            <div class="pl-hud-mid"><span class="pl-hud-title">${esc(T().title || "약속의 땅")}<i class="pl-mode-badge" id="pl-mode-badge" hidden>무제한</i></span><span class="pl-hud-sub" id="pl-hdr-sub"></span></div>
            <div class="pl-hud-r" id="pl-viewbtns"></div>
          </div>
          <div class="pl-strip" id="pl-strip" aria-label="순례자"></div>
        </div>
        <div class="pl-ticker" id="pl-caption" aria-live="polite"></div>
      </header>
      <div class="pl-dock" id="pl-dock">
        <div class="pl-panel-host" id="pl-panel"></div>
        <nav class="pl-toolbar" aria-label="게임 도구">
          <button type="button" class="pl-tool" data-act="assets">${icon("bag")}<b>내 자산</b></button>
          <button type="button" class="pl-tool" data-act="trade">${icon("swap")}<b>거래</b><i class="pl-badge" id="pl-trade-badge" hidden></i></button>
          <button type="button" class="pl-tool" data-act="emotes">${icon("smile")}<b>마음 표현</b></button>
          <button type="button" class="pl-tool" data-act="log">${icon("list")}<b>기록</b></button>
        </nav>
      </div>
      <div class="pl-boardview" id="pl-view" role="region" aria-label="게임판 · 끌어서 둘러보고 두 손가락으로 확대해요">
        <div class="pl-camera" id="pl-cam"><div class="pl-board" id="pl-board"></div></div>
      </div>
      <div class="pl-end-host" id="pl-end"></div>
      <div class="pl-pause-host" id="pl-pause"></div>
    </div>`;
    S.boardEl = document.getElementById("pl-board");
    S.viewEl = document.getElementById("pl-view");
    S.camEl = document.getElementById("pl-cam");
    S.pausedKey = "";
    S.stripEl = document.getElementById("pl-strip");
    S.panelEl = document.getElementById("pl-panel");
    S.stripKey = "";
    S.cam.mode = S.cam.base;
    S.cam.pt = null;
    buildBoard();
    if (S.ro) { try { S.ro.disconnect(); S.ro.observe(document.getElementById("pl-dock")); S.ro.observe(document.getElementById("pl-hud")); } catch (e) { /* ignore */ } }
    renderViewBtns();
    bindCamGestures(S.viewEl);
    fxInit();
    requestAnimationFrame(() => applyCam(true));
  }

  // ---------- board plane ----------
  // ink or white text on a coloured band, whichever reads better
  function inkOn(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return "#14213d";
    const n = parseInt(m[1], 16);
    const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    // contrast against ink (#14213d, L≈0.016) vs white; prefer ink unless white is clearly better
    return (L + 0.05) / 0.066 >= 1.05 / (L + 0.05) * 0.9 ? "#14213d" : "#ffffff";
  }
  function sqLabel(q, i) {
    const g = q.group && GRP(q.group);
    const bits = [q.name];
    if (g) bits.push(g.name);
    if (q.price) bits.push(`${fmt(q.price)}${cur()}`);
    if (q.type === "tax") bits.push(`헌금 ${fmt(q.amount)}${cur()}`);
    return bits.join(", ") + " · 눌러서 자세히 보기";
  }
  function buildBoard() {
    const b = S.boardEl;
    const sqs = BD().SQUARES || [];
    const U = CU(), C = 1.5 * U;
    b.style.width = b.style.height = BOARD_PX + "px";
    b.style.marginLeft = b.style.marginTop = -BOARD_PX / 2 + "px";
    b.style.setProperty("--u", U.toFixed(2) + "px");
    b.style.setProperty("--band", BAND() + "px");
    b.style.setProperty("--persp", PERSP + "px");
    b.style.setProperty("--mat", MAT + "px");
    setTiltVar();
    let html = `<div class="pl-mat" aria-hidden="true"></div><div class="pl-slab" aria-hidden="true"></div>`;
    const salary = (BD().RULES || {}).salary || 200;
    sqs.forEach((q, i) => {
      const bx = sqBox(i);
      const side = bx.side;
      const g = q.group && GRP(q.group);
      let inner = "";
      if (side === "corner") {
        inner = `<div class="pl-corner-art">${tileImg(q, i)}</div><div class="pl-corner-name">${esc(q.name)}</div>${q.type === "start" ? `<div class="pl-corner-sub">만나 +${salary}</div>` : ""}`;
      } else if (q.type === "property") {
        inner = `<div class="pl-band"></div><div class="pl-sq-body">${sqNameHTML(q.name)}<div class="pl-price">${fmt(q.price)}</div></div>`;
      } else if (q.type === "road" || q.type === "utility") {
        inner = `<div class="pl-sq-body"><div class="pl-sq-icon">${tileImg(q, i)}</div>${sqNameHTML(q.name)}<div class="pl-price">${fmt(q.price)}</div></div>`;
      } else if (q.type === "card") {
        inner = `<div class="pl-sq-body"><div class="pl-sq-icon">${tileImg(q, i)}</div>${sqNameHTML(nameLines(q.name)[0])}</div>`;
      } else if (q.type === "tax") {
        inner = `<div class="pl-sq-body"><div class="pl-sq-icon">${tileImg(q, i)}</div>${sqNameHTML(q.name)}<div class="pl-price is-pay">−${fmt(q.amount)}</div></div>`;
      } else {
        inner = `<div class="pl-sq-body">${sqNameHTML(q.name)}</div>`;
      }
      const col = g ? g.color : sqColor(i);
      html += `<div class="pl-sq pl-${side} pl-t-${q.type}${q.deck ? " pl-d-" + q.deck : ""}" data-act="sq" data-arg="${i}" data-i="${i}" data-sq="${i}" role="button" tabindex="0" aria-label="${esc(sqLabel(q, i))}"
        style="left:${(bx.x + 3).toFixed(1)}px;top:${(bx.y + 3).toFixed(1)}px;width:${(bx.w - 6).toFixed(1)}px;height:${(bx.h - 6).toFixed(1)}px;--c:${col};--ci:${inkOn(col)}">${inner}<i class="pl-own"></i><i class="pl-mort"><span>저당</span></i></div>`;
    });
    const decks = BD().DECKS || {};
    const deck = (k, emoji) => `<button type="button" class="pl-deck pl-deck-${k}" data-deck="${k}" data-act="deckInfo" data-arg="${k}" aria-label="${esc((decks[k] || {}).name || "")} 보기">
        <span class="pl-deck-pile">${imgTag(ASSET + "cards/" + k + "-back.svg", emoji, "pl-deck-img")}</span><span class="pl-deck-name">${esc((decks[k] || {}).name || (k === "word" ? "말씀 카드" : "은혜 카드"))}</span></button>`;
    html += `
      <div class="pl-center" id="pl-center" style="left:${C.toFixed(1)}px;top:${C.toFixed(1)}px;width:${(BOARD_PX - 2 * C).toFixed(1)}px;height:${(BOARD_PX - 2 * C).toFixed(1)}px">
        <div class="pl-center-art" style="background-image:url('${ASSET}board-center.svg')"></div>
        <div class="pl-center-title">${imgTag(ASSET + "logo.svg", "", "pl-center-logo", T().title || "약속의 땅")}</div>
        ${deck("grace", "✨")}${deck("word", "📖")}
        <div class="pl-dice" id="pl-dice" aria-hidden="true">${dieHTML(0)}${dieHTML(0)}</div>
        <div class="pl-center-chips">
          <div class="pl-supply" id="pl-supply" hidden></div>
          <div class="pl-pot" id="pl-pot" hidden>${coinImg()}<span>${esc(terms().pot || "구제함")}</span><b>0</b></div>
        </div>
      </div>
      <div class="pl-blds" id="pl-blds"></div>
      <div class="pl-tokens" id="pl-tokens"></div>`;
    b.innerHTML = html;
    // the logo image falls back to plain text
    const lg = b.querySelector(".pl-center-title .pl-emo");
    if (lg) lg.textContent = T().title || "약속의 땅";
    S.sqEls = Array.from(b.querySelectorAll(".pl-sq"));
    S.potEl = b.querySelector("#pl-pot");
    S.tokenLayer = b.querySelector("#pl-tokens");
    S.bldLayer = b.querySelector("#pl-blds");
    S.tokenEls = {};
    S.bldEls = {};
  }
  function setTiltVar() {
    if (S.boardEl) S.boardEl.style.setProperty("--tilt", tiltDeg() + "deg");
    const g = S.stage && S.stage.querySelector(".pl-game");
    if (g) g.classList.toggle("is-flat", !!S.flat);
  }
  const tiltDeg = () => (S.flat ? 0 : TILT_3D);

  // ----- squares (from S.disp.squares) -----
  function renderSquare(i, pop) {
    const el = S.sqEls[i];
    if (!el) return;
    const st = S.disp.squares[i];
    const owned = !!(st && st.ownerId);
    el.classList.toggle("is-owned", owned);
    el.classList.toggle("is-mortgaged", !!(st && st.mortgaged));
    el.classList.toggle("is-mine", owned && st.ownerId === S.meId);
    el.style.setProperty("--oc", owned ? colorOf(st.ownerId) : "transparent");
    const lv = owned ? st.level || 0 : 0;
    if (el.dataset.level !== String(lv)) {
      const before = Number(el.dataset.level || 0);
      el.dataset.level = String(lv);
      renderBuildings(i, lv, pop || lv > before);
    }
  }
  // buildings stand upright on the colour band (each one counter-rotated like the tokens)
  function renderBuildings(i, lv, pop) {
    const old = S.bldEls[i] || [];
    old.forEach((e) => e.remove());
    S.bldEls[i] = [];
    if (!lv || !S.bldLayer) return;
    const bx = sqBox(i), band = BAND();
    const n = lv >= 5 ? 1 : lv;
    let a, c0, len, horiz;
    if (bx.side === "bottom") { horiz = true; c0 = bx.y + band / 2 + 4; a = bx.x; len = bx.w; }
    else if (bx.side === "top") { horiz = true; c0 = bx.y + bx.h - band / 2 - 4; a = bx.x; len = bx.w; }
    else if (bx.side === "left") { horiz = false; c0 = bx.x + bx.w - band / 2 - 4; a = bx.y; len = bx.h; }
    else if (bx.side === "right") { horiz = false; c0 = bx.x + band / 2 + 4; a = bx.y; len = bx.h; }
    else return;
    const pad = len * 0.16;
    for (let k = 0; k < n; k++) {
      const t = a + pad + (len - 2 * pad) * (n === 1 ? 0.5 : k / (n - 1));
      const x = horiz ? t : c0, y = horiz ? c0 : t;
      const el = document.createElement("div");
      el.className = "pl-bldg" + (lv >= 5 ? " is-temple" : "") + (pop ? " is-pop" : "");
      el.dataset.i = String(i);
      el.style.setProperty("--tx", x.toFixed(1) + "px");
      el.style.setProperty("--ty", y.toFixed(1) + "px");
      el.style.zIndex = String(Math.round(y));
      el.innerHTML = `<span class="pl-bldg-stand">${lv >= 5 ? imgTag(ASSET + "buildings/temple.svg", "⛪", "pl-b-temple", "성전") : imgTag(ASSET + "buildings/house.svg", "🏠", "pl-b-house", "기도처")}</span>`;
      S.bldLayer.appendChild(el);
      S.bldEls[i].push(el);
      if (pop) setTimeout(() => el.classList.remove("is-pop"), 700);
    }
  }
  function renderSquares() {
    for (let i = 0; i < S.sqEls.length; i++) renderSquare(i);
    const v = S.view;
    const target = v && (v.auction ? v.auction.square : v.pendingBuy ? v.pendingBuy.square : null);
    S.sqEls.forEach((el, i) => el.classList.toggle("is-target", target === i && !S.playing));
  }

  // ----- tokens (from S.disp.pos); positioned by --tx/--ty in board units (FX contract) -----
  const TOKEN_PX = 60;
  function ensureTokens() {
    const v = S.view;
    if (!v || !S.tokenLayer) return;
    (v.players || []).forEach((p) => {
      let el = S.tokenEls[p.id];
      if (!el) {
        el = document.createElement("div");
        el.className = "pl-token";
        el.dataset.pid = p.id;
        S.tokenLayer.appendChild(el);
        S.tokenEls[p.id] = el;
      }
      if (el.dataset.k !== p.tokenKey + p.color) {
        el.dataset.k = p.tokenKey + p.color;
        el.style.setProperty("--pc", p.color);
        el.innerHTML = `<span class="pl-token-shadow"></span><span class="pl-token-ring"></span><span class="pl-token-stand"><span class="pl-token-fig"><span class="pl-token-base"></span>${tokenImg(p.tokenKey, "pl-token-img")}</span></span>`;
      }
    });
    Object.keys(S.tokenEls).forEach((id) => { if (!P(id)) { S.tokenEls[id].remove(); delete S.tokenEls[id]; } });
  }
  // a point a little toward the board centre (inner) or the outer edge of a corner tile
  function cornerSpot(i, inner) {
    const c = sqCenter(i), m = BOARD_PX / 2;
    const dx = m - c.x, dy = m - c.y, d = Math.hypot(dx, dy) || 1;
    const k = CU() * (inner ? 0.36 : -0.22);
    return { x: c.x + (dx / d) * k, y: c.y + (dy / d) * k };
  }
  function layoutTokens(instant) {
    if (!S.boardEl || !S.sqEls.length || !S.view) return;
    ensureTokens();
    const groups = {};
    (S.view.players || []).forEach((p) => {
      const el = S.tokenEls[p.id];
      if (!el) return;
      const out = S.disp.out[p.id];
      el.classList.toggle("is-out", !!out);
      if (out) return;
      const pos = S.disp.pos[p.id] != null ? S.disp.pos[p.id] : p.pos || 0;
      const jailed = !!S.disp.jail[p.id] && pos === WILD();
      el.classList.toggle("is-jailed", jailed);
      el.classList.toggle("is-turn", p.id === S.disp.turnId);
      el.classList.toggle("is-me", p.id === S.meId);
      const key = pos + (jailed ? "j" : "");
      (groups[key] = groups[key] || []).push({ p, el, pos, jailed });
    });
    Object.values(groups).forEach((list) => {
      list.sort((a, b) => (a.p.id === S.disp.turnId) - (b.p.id === S.disp.turnId) || a.p.seat - b.p.seat);
      const n = list.length;
      const size = n <= 1 ? 1 : n === 2 ? 0.86 : n <= 4 ? 0.74 : 0.62;
      list.forEach((t, k) => {
        const bx = sqBox(t.pos);
        let c = sqCenter(t.pos);
        if (t.pos === WILD() && bx.side === "corner") c = cornerSpot(t.pos, t.jailed);
        const [dx, dy] = fan(n, k, TOKEN_PX * size, bx);
        const x = c.x + dx, y = c.y + dy;
        if (instant) t.el.classList.add("no-trans");
        t.el.style.transform = "";
        t.el.style.setProperty("--tx", x.toFixed(1) + "px");
        t.el.style.setProperty("--ty", y.toFixed(1) + "px");
        t.el.style.setProperty("--ts", (TOKEN_PX * size).toFixed(1) + "px");
        t.el.style.zIndex = String(1000 + Math.round(y));
        if (instant) { void t.el.offsetWidth; t.el.classList.remove("no-trans"); }
      });
    });
  }
  // spread tokens sharing a tile: a small grid inside the tile's standing area (board units)
  function fan(n, k, ts, bx) {
    if (n <= 1) return [0, 0];
    const wide = bx.w >= bx.h;
    const cols = n <= 2 ? (wide ? 2 : 1) : n <= 4 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const r = Math.floor(k / cols), c = k % cols;
    const sx = Math.min(ts * 0.78, (bx.w * 0.8) / cols);
    const sy = Math.min(ts * 0.62, (bx.h * 0.7) / rows);
    return [(c - (cols - 1) / 2) * sx, (r - (rows - 1) / 2) * sy];
  }

  // ---------- camera (DESIGN.md: .pl-boardview > .pl-camera > .pl-board) ----------
  // projected position of a board point, relative to the board centre, before the camera scale
  function project(x, y) {
    const t = tiltDeg() * Math.PI / 180, dx = x - BOARD_PX / 2, dy = y - BOARD_PX / 2;
    const f = PERSP / Math.max(1, PERSP - dy * Math.sin(t));
    return { x: dx * f, y: dy * Math.cos(t) * f };
  }
  // the free area between the HUD and the dock, in boardview pixels
  function gapRect() {
    const v = S.viewEl;
    if (!v || !v.isConnected) return null;
    const vr = v.getBoundingClientRect();
    const W = vr.width || v.clientWidth || 0, H = vr.height || v.clientHeight || 0;
    if (W < 20 || H < 20) return null;
    let top = 0, bot = H;
    const hud = document.getElementById("pl-hud"), dock = document.getElementById("pl-dock");
    if (hud) { const r = hud.getBoundingClientRect(); if (r.height) top = Math.max(0, r.bottom - vr.top); }
    if (dock) { const r = dock.getBoundingClientRect(); if (r.height) bot = Math.min(H, r.top - vr.top); }
    if (bot - top < Math.min(220, H * 0.35)) { top = 0; bot = H; }
    return { W, H, top, bot, cx: W / 2, cy: (top + bot) / 2, gw: W, gh: bot - top };
  }
  function camFit(g) {
    const m = MAT + 10;
    const pts = [[-m, -m], [BOARD_PX + m, -m], [-m, BOARD_PX + m + 30], [BOARD_PX + m, BOARD_PX + m + 30]].map((p) => project(p[0], p[1]));
    const minX = Math.min.apply(null, pts.map((p) => p.x)), maxX = Math.max.apply(null, pts.map((p) => p.x));
    const minY = Math.min.apply(null, pts.map((p) => p.y)), maxY = Math.max.apply(null, pts.map((p) => p.y));
    const s = Math.max(0.05, Math.min((g.gw - 12) / (maxX - minX), (g.gh - 12) / (maxY - minY)));
    return { s, x: g.cx - s * (minX + maxX) / 2, y: g.cy - s * (minY + maxY) / 2 };
  }
  function camTarget() {
    const g = gapRect();
    if (!g) return null;
    const fit = camFit(g);
    S.cam.fitS = fit.s;
    if (S.cam.mode === "all") return fit;
    if (S.cam.mode === "free") return { s: S.cam.s, x: S.cam.x, y: S.cam.y };
    let pt = S.cam.pt;
    if (!pt) {
      const pid = S.cam.pid || S.disp.turnId || S.meId;
      const pos = pid != null && S.disp.pos[pid] != null ? S.disp.pos[pid] : null;
      pt = pos != null ? sqCenter(pos) : { x: BOARD_PX / 2, y: BOARD_PX / 2 };
    }
    const p = project(pt.x, pt.y);
    // about five tiles across the screen, never closer than 1.15× and never further than the fit view
    const s = Math.max(fit.s * 1.25, Math.min(1.15, g.gw / (CU() * 5.2)));
    return { s, x: g.cx - s * p.x, y: g.cy - s * p.y + s * 26 };
  }
  function applyCam(instant) {
    if (!S.camEl) return;
    const t = camTarget();
    if (!t || !isFinite(t.s) || !isFinite(t.x) || !isFinite(t.y)) return;
    if (S.cam.mode !== "free") { S.cam.x = t.x; S.cam.y = t.y; S.cam.s = t.s; }
    if (instant) S.camEl.classList.add("no-trans");
    S.camEl.style.transform = `translate3d(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px, 0) scale(${t.s.toFixed(4)})`;
    if (instant) { void S.camEl.offsetWidth; S.camEl.classList.remove("no-trans"); }
  }
  let camQueued = 0;
  function camSoon() {
    if (camQueued) return;
    camQueued = requestAnimationFrame(() => { camQueued = 0; applyCam(false); });
  }
  function camStop() { S.cam.pt = null; }
  // keep a player's token in view; a drag ("free") snaps back to the chosen view when play moves on
  function camFollow(pid) {
    if (S.screen !== "game") return;
    if (S.cam.mode === "free") { S.cam.mode = S.cam.base; renderViewBtns(); }
    S.cam.pid = pid;
    S.cam.pt = null;
    camSoon();
  }
  // FX calls this at every landing during a hop: follow the square and bounce the tile
  function onHop(pid, i) {
    i = Number(i);
    const el = S.sqEls[i];
    if (el) { el.classList.remove("is-bump"); void el.offsetWidth; el.classList.add("is-bump"); }
    if (S.cam.mode === "follow" && (S.cam.pid == null || S.cam.pid === pid)) {
      S.cam.pid = pid;
      S.cam.pt = sqCenter(i);
      applyCam(false);
    }
  }
  function setCamMode(mode) {
    S.cam.base = mode === "all" ? "all" : "follow";
    S.cam.mode = S.cam.base;
    S.cam.pt = null;
    ls.set(LSK.cam, S.cam.base);
    renderViewBtns();
    applyCam(false);
  }
  function renderViewBtns() {
    const box = document.getElementById("pl-viewbtns");
    if (!box) return;
    const all = S.cam.mode === "all";
    const free = S.cam.mode === "free";
    const html = `<button type="button" class="pl-vbtn" data-act="tilt" aria-pressed="${!S.flat}" aria-label="${S.flat ? "3D로 보기" : "평면으로 보기"}">${icon(S.flat ? "cube" : "flat")}<b>${S.flat ? "3D" : "평면"}</b></button>
      <button type="button" class="pl-vbtn${free ? " is-hot" : ""}" data-act="camToggle" aria-label="${all || free ? "내 말 따라가기" : "판 전체 보기"}">${icon(all || free ? "target" : "expand")}<b>${all || free ? "따라가기" : "전체"}</b></button>`;
    if (box._h !== html) { box._h = html; box.innerHTML = html; }
  }
  // drag to look around, pinch / wheel to zoom; taps still reach the tiles
  function bindCamGestures(v) {
    if (!v || v._cam) return;
    v._cam = true;
    const pts = new Map();
    let st = null;
    const local = (e) => { const r = v.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const snap = () => {
      const arr = Array.from(pts.values());
      const mid = arr.length > 1 ? { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 } : arr[0];
      const d = arr.length > 1 ? Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) : 0;
      st = { x: S.cam.x, y: S.cam.y, s: S.cam.s, mid, d, moved: st ? st.moved : false };
    };
    const clampS = (s) => Math.max((S.cam.fitS || 0.2) * 0.85, Math.min(2.4, s));
    const setFree = (x, y, s) => {
      if (S.cam.mode !== "free") { S.cam.mode = "free"; renderViewBtns(); }
      S.cam.x = x; S.cam.y = y; S.cam.s = s;
      S.camEl.classList.add("is-drag");
      S.camEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
    };
    v.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button > 0) return;
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) st = null;
      snap();
    });
    v.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !st) return;
      pts.set(e.pointerId, local(e));
      const arr = Array.from(pts.values());
      if (arr.length === 1) {
        const dx = arr[0].x - st.mid.x, dy = arr[0].y - st.mid.y;
        if (!st.moved && Math.hypot(dx, dy) < 9) return;
        if (!st.moved) { st.moved = true; try { v.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
        setFree(st.x + dx, st.y + dy, st.s);
      } else if (arr.length > 1 && st.d > 0) {
        st.moved = true;
        const mid = { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 };
        const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
        const s = clampS(st.s * d / st.d);
        const k = s / st.s;
        setFree(mid.x - (st.mid.x - st.x) * k, mid.y - (st.mid.y - st.y) * k, s);
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      const moved = st && st.moved;
      if (pts.size) { snap(); return; }
      if (moved) S.dragEndAt = Date.now();
      st = null;
      if (S.camEl) S.camEl.classList.remove("is-drag");
    };
    v.addEventListener("pointerup", end);
    v.addEventListener("pointercancel", end);
    v.addEventListener("wheel", (e) => {
      if (!S.camEl) return;
      e.preventDefault();
      const p = local(e);
      const s = clampS(S.cam.s * Math.exp(-e.deltaY * 0.0015));
      const k = s / S.cam.s;
      setFree(p.x - (p.x - S.cam.x) * k, p.y - (p.y - S.cam.y) * k, s);
      clearTimeout(S.wheelT);
      S.wheelT = setTimeout(() => { if (S.camEl) S.camEl.classList.remove("is-drag"); }, 160);
    }, { passive: false });
  }

  // ----- player pills (HUD) -----
  function updateStrip() {
    const v = S.view;
    if (!v || !S.stripEl) return;
    const players = v.players || [];
    const key = players.map((p) => p.id + p.tokenKey + p.color + p.name).join("|");
    if (key !== S.stripKey) {
      S.stripKey = key;
      S.cashEls = {};
      S.stripEl.innerHTML = players.map((p) => `
        <button type="button" class="pl-pc" data-act="player" data-arg="${p.id}" data-pid="${p.id}" style="--pc:${p.color}">
          <span class="pl-pc-av">${tokenImg(p.tokenKey)}${p.isBot ? `<i class="pl-bot-badge">${botImg()}</i>` : '<i class="pl-dot"></i>'}</span>
          <span class="pl-pc-info"><span class="pl-pc-name">${esc(p.name)}</span>
            <span class="pl-pc-cash">${coinImg()}<b class="pl-cash" data-val="" data-cash="0">0</b></span></span>
          <span class="pl-pc-badges"></span>
        </button>`).join("");
      players.forEach((p) => {
        const el = S.stripEl.querySelector(`[data-pid="${p.id}"] .pl-cash`);
        S.cashEls[p.id] = el;
        const c = S.disp.cash[p.id] != null ? S.disp.cash[p.id] : p.cash;
        el.textContent = fmt(c); el.dataset.val = String(c); el.dataset.cash = String(c);
      });
    }
    players.forEach((p) => {
      const chip = S.stripEl.querySelector(`[data-pid="${p.id}"]`);
      if (!chip) return;
      const turn = p.id === S.disp.turnId && v.phase === "playing";
      chip.classList.toggle("is-turn", turn);
      chip.classList.toggle("is-me", p.id === S.meId);
      chip.classList.toggle("is-out", !!p.bankrupt && !!S.disp.out[p.id]);
      chip.classList.toggle("is-off", p.online === false && !p.isBot);
      chip.classList.toggle("is-auto", isAuto(p));
      chip.classList.toggle("is-host", p.id === v.hostId);
      const badges = [];
      const words = [];
      if (p.id === v.hostId) { badges.push(`<i class="pl-pb pl-pb-host">${icon("crown")}</i>`); words.push("방장"); }
      if (p.freeCards > 0) { badges.push(`<i class="pl-pb">🤲${p.freeCards > 1 ? p.freeCards : ""}</i>`); words.push(`구원의 손길 ${p.freeCards}장`); }
      if (S.disp.jail[p.id]) { badges.push('<i class="pl-pb">광야</i>'); words.push("광야에 있어요"); }
      if (p.auto && !p.isBot && !p.bankrupt) { badges.push('<i class="pl-pb pl-pb-auto">자동</i>'); words.push("자동 진행"); }
      if (p.isBot) words.push("AI");
      if (p.online === false && !p.isBot) { badges.push(`<i class="pl-pb pl-pb-off">${icon("wifiOff")}</i>`); words.push("연결 끊김"); }
      if (p.bankrupt && S.disp.out[p.id]) { badges.push(`<i class="pl-pb pl-pb-out">${isEndless(v) ? "나감" : "파산"}</i>`); words.push(isEndless(v) ? "나감" : "파산"); }
      const bh = badges.join("");
      const bel = chip.querySelector(".pl-pc-badges");
      if (bel._h !== bh) { bel._h = bh; bel.innerHTML = bh; }
      const label = `${p.name}${isMe(p.id) ? " (나)" : ""}, ${fmt(S.disp.cash[p.id] != null ? S.disp.cash[p.id] : p.cash)}${T().money || "달란트"}${turn ? ", 지금 차례" : ""}${words.length ? ", " + words.join(", ") : ""}`;
      if (chip.getAttribute("aria-label") !== label) chip.setAttribute("aria-label", label);
      if (turn && S.lastTurnChip !== p.id) {
        S.lastTurnChip = p.id;
        if (S.stripEl.scrollWidth > S.stripEl.clientWidth + 4) {
          const left = chip.offsetLeft - (S.stripEl.clientWidth - chip.offsetWidth) / 2;
          try { S.stripEl.scrollTo({ left, behavior: "smooth" }); } catch (e) { S.stripEl.scrollLeft = left; }
        }
      }
    });
  }
  // animated cash counter
  function setCash(pid, value, animate) {
    S.disp.cash[pid] = value;
    const el = S.cashEls[pid];
    if (!el) return;
    const from = Number(el.dataset.val || value);
    el.dataset.val = String(value);
    el.dataset.cash = String(value);
    if (el._raf) cancelAnimationFrame(el._raf);
    if (!animate || from === value || document.hidden) { el.textContent = fmt(value); return; }
    const chip = el.closest(".pl-pc");
    if (chip) { chip.classList.remove("cash-up", "cash-down"); void chip.offsetWidth; chip.classList.add(value > from ? "cash-up" : "cash-down"); }
    const t0 = performance.now(), dur = 650;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(from + (value - from) * e));
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }

  // ----- centre -----
  // the small resting dice in the centre; after FX dice they appear once the 3D dice have faded
  function setDice(d1, d2, doubles, later) {
    const d = document.getElementById("pl-dice");
    if (!d) return;
    d.innerHTML = dieHTML(d1) + dieHTML(d2);
    d.classList.toggle("is-doubles", !!doubles);
    clearTimeout(S.diceTimer);
    if (later) { d.classList.add("is-hidden"); S.diceTimer = setTimeout(() => d.classList.remove("is-hidden"), 2100); }
    else d.classList.remove("is-hidden");
  }
  // the ticker under the HUD: the latest thing that happened, fades after a few seconds
  function setCaption(text) {
    const c = document.getElementById("pl-caption");
    if (!c || !text) return;
    c.classList.remove("show");
    void c.offsetWidth;
    c.textContent = text;
    c.classList.add("show");
    clearTimeout(S.capT);
    S.capT = setTimeout(() => c.classList.remove("show"), 4200);
  }
  function updateCenter() {
    const v = S.view;
    if (!v || !S.potEl) return;
    const potOn = v.settings && v.settings.pot;
    S.potEl.hidden = !potOn;
    const b = S.potEl.querySelector("b");
    if (b) b.textContent = fmt(S.disp.pot);
    ["grace", "word"].forEach((k) => {
      const d = S.boardEl.querySelector(`.pl-deck-${k}`);
      if (d && v.decks) d.style.setProperty("--n", String(Math.min(5, Math.max(1, Math.ceil((v.decks[k] || 0) / 3)))));
    });
    // bank's building stock: 남은 기도처 / 성전
    const sup = document.getElementById("pl-supply");
    const sp = S.disp.supply;
    if (sup) {
      sup.hidden = !sp;
      if (sp) {
        const H = terms().house || "기도처", HT = terms().hotel || "성전";
        const html = `<span class="pl-sup-house ${sp.house <= 0 ? "is-zero" : sp.house <= 4 ? "is-low" : ""}">${imgTag(`${ASSET}icons/supply-house.svg`, "🏠", "pl-sup-img", "")}<small>남은 ${H}</small><b>${fmt(sp.house)}</b></span><i></i><span class="pl-sup-hotel ${sp.hotel <= 0 ? "is-zero" : sp.hotel <= 2 ? "is-low" : ""}">${imgTag(`${ASSET}icons/supply-temple.svg`, "🏛️", "pl-sup-img", "")}<small>${HT}</small><b>${fmt(sp.hotel)}</b></span>`;
        if (sup._h !== html) { sup._h = html; sup.innerHTML = html; }
      }
    }
  }
  // buildings a level uses from the bank stock
  const usesOf = (l) => ({ house: l >= 1 && l <= 4 ? l : 0, hotel: l >= 5 ? 1 : 0 });
  function supplyShift(fromL, toL) {
    const sp = S.disp.supply;
    if (!sp) return;
    const a = usesOf(fromL || 0), b = usesOf(toL || 0);
    sp.house += a.house - b.house;
    sp.hotel += a.hotel - b.hotel;
  }
  function updateHeader() {
    const v = S.view;
    const el = document.getElementById("pl-hdr-sub");
    if (!el || !v) return;
    const round = v.turn ? v.turn.round : null;
    const lim = v.settings && v.settings.roundLimit;
    el.textContent = `방 ${v.code}${round ? ` · ${round}${lim ? "/" + lim : ""}라운드` : ""}${v.paused ? " · 저장됨" : ""}`;
    const mb = document.getElementById("pl-mode-badge");
    if (mb) mb.hidden = !isEndless(v);
    const tb = document.getElementById("pl-trade-badge");
    if (tb) {
      const n = (v.trades || []).filter((t) => t.toId === S.meId).length;
      tb.hidden = !n;
      tb.textContent = n ? String(n) : "";
    }
  }

  // apply the authoritative view to the board (after animations)
  function applyBoardState(v) {
    if (!v || S.screen !== "game") return;
    const firstTime = !Object.keys(S.disp.pos).length;
    (v.players || []).forEach((p) => {
      S.disp.pos[p.id] = p.pos || 0;
      S.disp.jail[p.id] = !!p.inWilderness;
      S.disp.out[p.id] = !!p.bankrupt;
    });
    S.disp.squares = JSON.parse(JSON.stringify(v.squares || {}));
    S.disp.pot = v.pot || 0;
    S.disp.supply = v.supply ? { house: v.supply.house || 0, hotel: v.supply.hotel || 0 } : null;
    S.disp.turnId = v.turn ? v.turn.playerId : null;
    updateStrip();
    (v.players || []).forEach((p) => setCash(p.id, p.cash, !firstTime));
    renderSquares();
    layoutTokens(firstTime);
    updateCenter();
    if (firstTime) applyCam(true); else camSoon();
  }

  // =====================================================================
  // EVENTS → animation queue
  // =====================================================================
  const maxEventId = (v) => (v.events || []).reduce((m, e) => Math.max(m, e.id || 0), -1);
  function enqueue(v) {
    const evs = (v.events || []).filter((e) => e.id > S.lastSeen).sort((a, b) => a.id - b.id);
    if (evs.length) { S.lastSeen = evs[evs.length - 1].id; S.queue.push(...evs); }
  }
  async function pump() {
    if (S.playing) return;
    if (!S.queue.length) { finishQueue(); return; }
    S.playing = true;
    S.root.classList.add("pl-animating");
    updatePanel();
    renderSquares();
    while (S.queue.length) {
      const e = S.queue.shift();
      const fast = S.queue.length > 12 || document.hidden || S.screen !== "game";
      // my own roll keeps the roll button on screen while the dice fly out of it
      S.curEv = e;
      if (e.type === "roll" && isMe(e.playerId) && e.purpose !== "card") updatePanel();
      try { await play(e, fast); } catch (err) { console.warn("event", e, err); }
      if (e.type === "roll") { S.curEv = null; updatePanel(); }
      if (!fast) await wait(90);
    }
    S.curEv = null;
    S.playing = false;
    S.root.classList.remove("pl-animating");
    finishQueue();
  }
  function finishQueue() {
    const v = S.view;
    if (!v || S.screen !== "game") return;
    applyBoardState(v);
    updatePanel();
    refreshSheet();
    showPaused(v);
    if (!v.paused) { checkFees(); checkTrades(); }
    else if (S.modal && (S.modal.feeSquare != null || S.modal.tradeId)) closeModal();
    if (v.phase === "ended") showEnd(v);
    else { const h = document.getElementById("pl-end"); if (h && h.innerHTML) h.innerHTML = ""; }
  }
  function addLog(e) {
    const t = eventText(e);
    if (!t) return;
    if (S.log.length && S.log[0].id >= e.id) return;
    S.log.unshift({ id: e.id, text: t, type: e.type, at: e.at });
    if (S.log.length > 150) S.log.length = 150;
    if (S.sheet && S.sheet.kind === "log") refreshSheet();
  }
  const POT_REASONS = ["tax", "card", "fine"];
  // money between cash badges; the bank is the board centre, the 구제함 is the pot badge
  async function moneyFx(fromId, toId, amount, fast, reason, e) {
    const v = S.view || {};
    const potOn = !!(v.settings && v.settings.pot);
    const fromPot = !fromId && (e && e.fromPot != null ? !!e.fromPot : reason === "pot");
    const toPot = !toId && (e && e.toPot != null ? !!e.toPot : potOn && POT_REASONS.includes(reason));
    const fromEl = fromId ? S.cashEls[fromId] : fromPot ? S.potEl : null;
    const toEl = toId ? S.cashEls[toId] : toPot ? S.potEl : null;
    if (fromPot) S.disp.pot = Math.max(0, S.disp.pot - amount);
    if (toPot) S.disp.pot += amount;
    // targets first: FX.money ticks each [data-cash] node toward its data-cash value
    const fromNew = fromId && S.disp.cash[fromId] != null ? S.disp.cash[fromId] - amount : null;
    const toNew = toId && S.disp.cash[toId] != null ? S.disp.cash[toId] + amount : null;
    const pre = (id, val) => { const el = S.cashEls[id]; if (el) el.dataset.cash = String(val); };
    if (fromNew != null) pre(fromId, fromNew);
    if (toNew != null) pre(toId, toNew);
    let p = null;
    if (!fast && amount) p = fx("money", 2500, fromEl || null, toEl || null, amount);
    if (!p) {
      if (fromNew != null) setCash(fromId, fromNew, !fast);
      if (toNew != null) setCash(toId, toNew, !fast);
      updateCenter();
      if (!fast && amount) await wait(450);
      return;
    }
    await p;
    if (fromNew != null) setCash(fromId, fromNew, false);
    if (toNew != null) setCash(toId, toNew, false);
    updateCenter();
  }
  async function banner(text, tone, fast) {
    if (fast) return;
    // tones follow FX: turn | good | bad | info
    const p = fx("banner", 2600, text, { tone });
    if (p) return p;
    tone = { turn: "blue", good: "go", bad: "red", info: "cta" }[tone] || "cta";
    const host = S.stage && S.stage.querySelector(".pl-game");
    if (!host) return;
    const b = document.createElement("div");
    b.className = "pl-banner tone-" + tone;
    b.innerHTML = `<span>${esc(text)}</span>`;
    host.appendChild(b);
    await wait(30);
    b.classList.add("show");
    await wait(1100);
    b.classList.remove("show");
    await wait(260);
    b.remove();
  }
  async function fallbackHop(pid, path, fast) {
    const el = S.tokenEls[pid];
    for (const step of path) {
      S.disp.pos[pid] = step;
      layoutTokens();
      if (el) { el.classList.remove("hop"); void el.offsetWidth; el.classList.add("hop"); }
      if (!fast) { onHop(pid, step); await wait(path.length > 8 ? 150 : 210); }
    }
    if (el) setTimeout(() => el.classList.remove("hop"), 250);
  }
  async function fallbackDice(d1, d2) {
    const d = document.getElementById("pl-dice");
    if (!d) return;
    d.classList.add("is-rolling");
    for (let k = 0; k < 7; k++) { d.innerHTML = dieHTML(1 + Math.floor(Math.random() * 6)) + dieHTML(1 + Math.floor(Math.random() * 6)); await wait(70); }
    d.classList.remove("is-rolling");
    setDice(d1, d2);
    await wait(250);
  }
  function fallbackCard(deck, card) {
    return new Promise((resolve) => {
      const dk = (BD().DECKS || {})[deck] || {};
      openModal(`<div class="pl-cardface pl-cardface-${esc(deck)}"><div class="pl-cardface-deck">${esc(dk.name || "")}</div>
        <div class="pl-cardface-title">${esc(card.title)}</div><p class="pl-cardface-text">${esc(card.text)}</p><div class="pl-cardface-ref">${esc(card.ref || "")}</div>
        ${btn("modalOk", "확인", { cls: "pl-btn-cta" })}</div>`, { cls: "pl-modal-card", resolve });
      setTimeout(() => { if (S.modal && S.modal.resolve === resolve) closeModal(); }, 3500);
    });
  }

  async function play(e, fast) {
    const me = S.meId;
    switch (e.type) {
      case "roll": {
        const dd = document.getElementById("pl-dice");
        let usedFx = false;
        const forCard = e.purpose === "card";
        if (!fast) {
          if (dd) dd.classList.add("is-hidden");
          const from = e.playerId === me && !forCard && S.root ? S.root.querySelector('.pl-btn-roll, [data-act="roll"]') : null;
          const p = fx("rollDice", 4500, e.d1, e.d2, { byMe: e.playerId === me, fromEl: from, small: forCard, purpose: e.purpose || "move" });
          if (p) { usedFx = true; await p; } else await fallbackDice(e.d1, e.d2);
        }
        setDice(e.d1, e.d2, e.doubles, usedFx);
        break;
      }
      case "move": {
        const path = Array.isArray(e.path) && e.path.length ? e.path : [e.to];
        const el = S.tokenEls[e.playerId];
        setLanded(null);
        if (!fast) {
          if (el) el.classList.add("no-trans", "is-moving");
          camFollow(e.playerId);
          const kind = e.kind === "jump" && e.to === WILD() && P(e.playerId) && S.disp.pos[e.playerId] != null && SQ(S.disp.pos[e.playerId]).type === "whale" ? "whale" : e.kind || "walk";
          const p = fx("hopToken", 1500 + path.length * 450, e.playerId, path, { kind, toWilderness: e.to === WILD() && e.kind === "jump" });
          if (p) await p;
          else { if (el) el.classList.remove("no-trans"); await fallbackHop(e.playerId, path, fast); }
        }
        S.disp.pos[e.playerId] = e.to;
        if (el) el.classList.remove("no-trans", "is-moving");
        layoutTokens(!!fast);
        setLanded(e.to, e.playerId);
        S.cam.pt = null;
        if (!fast) camFollow(e.playerId); else camStop();
        break;
      }
      case "card": {
        const card = findCard(e.deck, e.cardId);
        if (!fast && card) {
          const p = fx("cardFlip", 7000, e.deck, card);
          if (p) await p; else await fallbackCard(e.deck, card);
        }
        break;
      }
      case "salary": await moneyFx(null, e.playerId, e.amount, fast, "salary"); break;
      case "rent":
        if (!fast && e.fromId === me) fx("shake", 900);
        await moneyFx(e.fromId, e.toId, e.amount, fast, "rent");
        break;
      case "pay": if (e.reason === "forgive") S.forgivePaid = true; await moneyFx(e.fromId || null, e.toId || null, e.amount, fast, e.reason, e); break;
      case "buy": {
        S.disp.squares[e.square] = { ownerId: e.playerId, level: 0, mortgaged: false };
        renderSquare(e.square);
        if (!fast) fx("stamp", 1600, e.square, colorOf(e.playerId));
        flashSquare(e.square);
        await moneyFx(e.playerId, null, e.price, fast, "buy");
        break;
      }
      case "auctionEnd": {
        if (e.winnerId) {
          S.disp.squares[e.square] = { ownerId: e.winnerId, level: 0, mortgaged: false };
          renderSquare(e.square);
          flashSquare(e.square);
          if (!fast) { const p = fx("stamp", 1600, e.square, colorOf(e.winnerId)); if (p) await p; }
        }
        break;
      }
      case "build": case "sell": {
        const st = S.disp.squares[e.square] || { ownerId: e.playerId, level: 0, mortgaged: false };
        supplyShift(st.level || 0, e.level);
        updateCenter();
        st.level = e.level;
        S.disp.squares[e.square] = st;
        renderSquare(e.square);
        if (e.type === "build" && !fast) { const p = fx("build", 1800, e.square, e.level); if (p) await p; else flashSquare(e.square); }
        break;
      }
      case "mortgage": case "unmortgage": {
        const st = S.disp.squares[e.square];
        if (st) { st.mortgaged = e.type === "mortgage"; renderSquare(e.square); }
        break;
      }
      case "trade": {
        const mv = (list, to) => (list || []).forEach((i) => { const st = S.disp.squares[i]; if (st) { st.ownerId = to; renderSquare(i); flashSquare(i); } });
        mv(e.give && e.give.squares, e.toId);
        mv(e.get && e.get.squares, e.fromId);
        if (!fast) await banner("거래가 성사됐어요 🤝", "good");
        break;
      }
      case "turn": {
        S.disp.turnId = e.playerId;
        updateStrip();
        layoutTokens();
        if (!fast) camFollow(e.playerId);
        if (!fast && e.playerId === me) vibrate([28, 50, 28]);
        if (!fast) {
          const tp = P(e.playerId);
          await banner(e.playerId === me ? "내 차례예요!" : `${nameOf(e.playerId)}님 차례${tp && tp.isBot ? " 🤖" : ""}`, e.playerId === me ? "good" : "turn");
        }
        break;
      }
      case "forgive": {
        if (!fast) {
          let p = fx("grace", 5500, e.playerId, { amount: e.amount, toId: e.toId || null });
          if (!p) p = banner("은혜의 탕감 🕊️", "good");
          await p;
          // the bank covers the rest: coins from the bank to the creditor (counters settle from the view)
          if (e.toId && e.amount && !S.forgivePaid) { const m = fx("money", 2500, null, S.cashEls[e.toId] || null, e.amount); if (m) await m; }
        }
        S.forgivePaid = false;
        toastEv(e);
        break;
      }
      case "mortgageFee": {
        if (e.lift) { const st = S.disp.squares[e.square]; if (st) { st.mortgaged = false; renderSquare(e.square); flashSquare(e.square); } }
        if (!isMe(e.playerId)) toastEv(e);
        break;
      }
      case "pause": if (!fast) await banner("게임을 저장했어요", "info"); toastEv(e); if (S.view && S.view.paused) showPaused(S.view); break;
      case "resume": if (!fast) await banner("다시 이어 가요!", "good"); toastEv(e); break;
      case "auto": updateStrip(); toastEv(e); break;
      case "rejoin": case "addBot": toastEv(e); break;
      case "wilderness": {
        S.disp.jail[e.playerId] = true;
        updateStrip();
        layoutTokens();
        if (!fast) await banner(`${nameOf(e.playerId)}님, 광야로…`, "bad");
        break;
      }
      case "leaveWilderness": S.disp.jail[e.playerId] = false; updateStrip(); layoutTokens(); break;
      case "debt": if (!fast && e.playerId === me) await banner("달란트가 모자라요", "bad"); break;
      case "bankrupt": {
        S.disp.out[e.playerId] = true;
        if (!fast) await banner(`${nameOf(e.playerId)}님 파산`, "bad");
        layoutTokens(); updateStrip();
        break;
      }
      case "start": if (!fast) await banner("순례를 시작해요!", "turn"); break;
      case "auctionStart": if (!fast) await banner(`${sqName(e.square)} 경매!`, "info"); break;
      case "end": break;
      default: break;
    }
    const t = eventText(e);
    if (t && e.type !== "emote" && e.type !== "tradeOffer") setCaption(t);
    addLog(e);
  }
  function flashSquare(i) {
    const el = S.sqEls[i];
    if (!el) return;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1200);
  }
  // soft glow on the square a token just landed on (stays until the next move)
  function setLanded(i, pid) {
    if (S.landed != null && S.sqEls[S.landed]) S.sqEls[S.landed].classList.remove("is-landed");
    S.landed = i;
    if (i == null || !S.sqEls[i]) return;
    S.sqEls[i].style.setProperty("--lc", pid ? colorOf(pid) : "var(--c-cta)");
    S.sqEls[i].classList.add("is-landed");
  }
  function toastEv(e) {
    if (isMe(e.playerId) && ["auto", "pause", "resume"].includes(e.type) && S.selfToast === e.type) { S.selfToast = null; return; }
    const t = eventText(e);
    if (t) toast(t);
  }
  // human sentences for events
  function eventText(e) {
    const n = (id) => (id ? (isMe(id) ? "내가" : `${nameOf(id)}님이`) : "");
    const nn = (id) => (id ? (isMe(id) ? "나" : `${nameOf(id)}님`) : "은행");
    const T$ = (a) => `${fmt(a)}달란트`;
    const deckName = (d) => (((BD().DECKS || {})[d] || {}).name || "카드");
    switch (e.type) {
      case "roll":
        if (e.purpose === "card") return `${n(e.playerId)} 카드 말씀대로 주사위를 다시 굴렸어요 (합 ${e.d1 + e.d2})`;
        return `${n(e.playerId)} 주사위를 굴려 ${e.d1}·${e.d2} (합 ${e.d1 + e.d2})${e.doubles ? " 더블!" : ""}`;
      case "move": {
        const s = sqName(e.to);
        if (e.kind === "back") return `${n(e.playerId)} ${josa(s, "으로/로")} 물러났어요`;
        if (e.kind === "jump") return `${n(e.playerId)} ${josa(s, "으로/로")} 옮겨 갔어요`;
        return `${n(e.playerId)} ${josa(s, "으로/로")} 걸어갔어요`;
      }
      case "salary": return `${n(e.playerId)} 만나 ${T$(e.amount)}를 받았어요`;
      case "buy": return `${n(e.playerId)} ${josa(sqName(e.square), "을/를")} ${T$(e.price)}에 샀어요`;
      case "rent": return `${n(e.fromId)} ${nn(e.toId)}에게 ${sqName(e.square)} 통행료 ${T$(e.amount)}를 냈어요`;
      case "pay": {
        const why = { tax: "헌금", card: "카드", fine: "벌금", build: "건축비", unmortgage: "저당 해제", debt: "빚", trade: "거래", auction: "낙찰금", pot: "구제함" }[e.reason] || "";
        if ((e.reason === "pot" || e.fromPot) && e.toId) return `${n(e.toId)} 구제함에서 ${T$(e.amount)}를 받았어요 🎉`;
        if (e.reason === "mortgageFee") return ""; // the mortgageFee line says it
        if (e.reason === "forgive" && e.toId) return `은행이 대신 갚아 ${n(e.toId)} ${T$(e.amount)}를 받았어요 🕊️`;
        if (e.fromId && e.toId) return `${n(e.fromId)} ${nn(e.toId)}에게 ${why ? why + " " : ""}${T$(e.amount)}를 보냈어요`;
        if (e.toId) return `${n(e.toId)} ${why ? why + "로 " : ""}${T$(e.amount)}를 받았어요`;
        if (e.fromId) {
          const pot = e.toPot != null ? !!e.toPot : !!(S.view && S.view.settings && S.view.settings.pot && POT_REASONS.includes(e.reason));
          return `${n(e.fromId)} ${why ? why + " " : ""}${T$(e.amount)}를 ${pot ? "구제함에 넣었어요" : "냈어요"}`;
        }
        return "";
      }
      case "card": {
        const c = findCard(e.deck, e.cardId);
        return `${n(e.playerId)} ${deckName(e.deck)} ‘${c ? c.title : "?"}’${c ? josa(c.title, "을/를").slice(c.title.length) : "를"} 뽑았어요`;
      }
      case "wilderness":
        return e.reason === "whale" ? `${n(e.playerId)} 고래 뱃속에 삼켜져 광야로 갔어요`
          : e.reason === "doubles" ? `${n(e.playerId)} 더블을 세 번 던져 광야로 갔어요`
          : `${n(e.playerId)} 광야로 가게 됐어요`;
      case "leaveWilderness":
        return { doubles: `${n(e.playerId)} 더블로 광야를 벗어났어요`, fine: `${n(e.playerId)} 벌금을 내고 광야를 나왔어요`, card: `${n(e.playerId)} 구원의 손길로 광야를 나왔어요`, forced: `${n(e.playerId)} 세 번의 도전 끝에 벌금을 내고 나왔어요` }[e.how] || `${n(e.playerId)} 광야를 벗어났어요`;
      case "build": return e.level >= 5 ? `${n(e.playerId)} ${sqName(e.square)}에 성전을 세웠어요 ⛪` : `${n(e.playerId)} ${sqName(e.square)}에 기도처를 세웠어요 (${e.level}채)`;
      case "sell": return `${n(e.playerId)} ${sqName(e.square)}의 건물을 하나 팔았어요`;
      case "mortgage": return `${n(e.playerId)} ${josa(sqName(e.square), "을/를")} 저당 잡혔어요`;
      case "unmortgage": return `${n(e.playerId)} ${sqName(e.square)}의 저당을 풀었어요`;
      case "auctionStart": return `${sqName(e.square)} 경매가 시작됐어요`;
      case "bid": return `${n(e.playerId)} ${T$(e.amount)}를 불렀어요`;
      case "auctionEnd": return e.winnerId ? `${n(e.winnerId)} ${josa(sqName(e.square), "을/를")} ${T$(e.amount)}에 낙찰받았어요` : `${sqName(e.square)} 경매에 아무도 입찰하지 않았어요`;
      case "trade": return `${josa(nn(e.fromId), "과/와")} ${nn(e.toId)}의 거래가 이루어졌어요`;
      case "tradeOffer": return `${n(e.fromId)} ${nn(e.toId)}에게 거래를 제안했어요`;
      case "tradeDeclined": return "거래 제안이 거절됐어요";
      case "debt": return `${n(e.playerId)} ${T$(e.amount)}를 갚아야 해요`;
      case "bankrupt": return `${n(e.playerId)} 파산했어요${e.toId ? ` · 재산이 ${nn(e.toId)}에게 넘어갔어요` : ""}`;
      case "turn": return isMe(e.playerId) ? `내 차례예요 (${e.round}라운드)` : `${nameOf(e.playerId)}님의 차례예요 (${e.round}라운드)`;
      case "forgive": return `${n(e.playerId)} 은혜의 탕감을 받았어요${e.amount ? ` · 모자란 ${T$(e.amount)}는 은행이 ${nn(e.toId)}에게 대신 갚았어요` : ""}`;
      case "mortgageFee": return e.lift ? `${n(e.playerId)} 받은 ${sqName(e.square)}의 저당을 바로 풀었어요 (${T$(e.amount)})` : `${n(e.playerId)} ${sqName(e.square)} 수수료 ${T$(e.amount)}를 내고 저당을 그대로 두었어요`;
      case "pause": return `${isMe(e.playerId) ? "내가" : `${nameOf(e.playerId)}님이`} 게임을 저장하고 잠시 멈췄어요`;
      case "resume": return `${isMe(e.playerId) ? "내가" : `${nameOf(e.playerId)}님이`} 게임을 다시 시작했어요`;
      case "auto": return e.on ? `${nn(e.playerId)}의 차례를 이제 AI가 대신 진행해요 🤖` : `${nn(e.playerId)}${isMe(e.playerId) ? "가" : "이"} 다시 직접 진행해요`;
      case "addBot": return `${e.name || nameOf(e.playerId)}님(AI)이 함께 순례해요 🤖`;
      case "rejoin": return `${isMe(e.playerId) ? "내가" : `${nameOf(e.playerId)}님이`} 다른 기기로 다시 들어왔어요`;
      case "emote": return `${nn(e.playerId)}: ${e.emoji}`;
      case "join": return `${e.name || nameOf(e.playerId)}님이 들어왔어요`;
      case "leave": return `${e.name || nameOf(e.playerId)}님이 나갔어요`;
      case "kick": return `${e.name || nameOf(e.playerId)}님이 방에서 나가게 됐어요`;
      case "start": return "순례가 시작됐어요! 좋은 여정 되세요";
      case "end": return "게임이 끝났어요";
      default: return "";
    }
  }

  // =====================================================================
  // ACTION PANEL
  // =====================================================================
  function ctx() {
    const v = S.view;
    const me = P(S.meId);
    const playing = !!(v && v.phase === "playing");
    const myTurn = playing && !!v.turn && v.turn.playerId === S.meId;
    const inDebt = playing && !!v.debt && v.debt.playerId === S.meId;
    const paused = playing && !!v.paused;
    return { v, me, playing, myTurn, inDebt, otherDebt: playing && !!v.debt && !inDebt, auction: playing && !!v.auction, paused, endless: isEndless(v), fees: playing ? myFees(v) : [] };
  }
  function updatePanel() {
    if (!S.panelEl || !S.view) return;
    let html = "";
    try { html = panelHTML(S.view); } catch (e) { console.warn(e); }
    if (setHTML(S.panelEl, html)) tick();
  }
  function avatar(p, cls) { return p ? `<span class="pl-mini-av ${cls || ""}" style="--pc:${p.color}">${tokenImg(p.tokenKey)}</span>` : ""; }
  const dots = '<span class="pl-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
  function panelHTML(v) {
    const c = ctx();
    if (!c.playing || !v.turn) return "";
    const me = c.me;
    const t = v.turn;
    const curP = P(t.playerId);
    if (!me) return "";
    if (c.paused) return `<div class="pl-panel pl-panel-status"><div class="pl-status">${icon("save")}<span>게임이 저장되어 잠시 쉬고 있어요</span></div></div>`;
    const autoBar = me.auto && !me.bankrupt && !me.isBot ? `<div class="pl-auto-bar">${botImg("pl-bot-img sm")}<span>자동 진행 중 · AI가 대신 굴려요</span>${btn("autoMe", "직접 하기", { arg: "0", cls: "pl-btn-cta pl-btn-xs" })}</div>` : "";
    return autoBar + panelMain(v, c, me, t, curP);
  }
  // the roll button while my dice are in the air (the dice are thrown out of it)
  const rollingBtn = () => `<div class="pl-panel pl-panel-roll"><div class="pl-roll-kicker">주사위를 던졌어요</div>
    <button type="button" class="pl-btn pl-btn-roll is-rolling" data-act="noop" aria-disabled="true"><span class="pl-btn-in">${diceImg()}<span>굴리는 중…</span></span></button></div>`;
  function panelMain(v, c, me, t, curP) {
    if (v.auction) return auctionHTML(v, me);
    if (me.bankrupt) return waitHTML(v, curP, `관전 중이에요 · ${curP ? esc(curP.name) + "님이 " + esc((T().stageText || {})[t.stage] || "") : ""}`);
    if (c.fees.length && !c.inDebt) return feePanelHTML(c.fees);
    if (v.debt) return c.inDebt ? debtHTML(v, me) : waitHTML(v, P(v.debt.playerId), `<b>${esc(nameOf(v.debt.playerId))}</b>님이 빚을 정리하는 중이에요 · ${fmt(v.debt.amount)}${cur()}`);
    if (!c.myTurn) return waitHTML(v, curP);
    if (S.playing) {
      if (S.curEv && S.curEv.type === "roll" && isMe(S.curEv.playerId) && S.curEv.purpose !== "card") return rollingBtn();
      return `<div class="pl-panel pl-panel-status"><div class="pl-status">${avatar(me, "is-pulse")}<span>말이 움직이는 중${dots}</span></div></div>`;
    }
    switch (t.stage) {
      case "roll": return `<div class="pl-panel pl-panel-roll">
          <div class="pl-roll-kicker">${t.doubles ? `<span class="pl-tag gold">더블 ×${t.doubles}</span> 한 번 더 굴려요` : "내 차례예요"}</div>
          ${btn("roll", `${diceImg()}<span>${esc(terms().roll || "굴리기")}</span>`, { cls: "pl-btn-roll" })}</div>`;
      case "buy": return buyHTML(v, me);
      case "wilderness": {
        const tries = me.wildernessTries || 0;
        const fine = (BD().RULES || {}).wildernessFine || 50;
        const max = (BD().RULES || {}).wildernessMaxTries || 3;
        return `<div class="pl-panel pl-panel-wild">
          <div class="pl-wild-head"><span class="pl-wild-art">${tileImg(SQ(WILD()), WILD())}</span><div><div class="pl-panel-title">${esc(terms().wilderness || "광야")}에 머무는 중</div><div class="pl-panel-hint">더블이 나오면 바로 나가요 · 도전 ${tries}/${max}</div></div></div>
          ${btn("roll", `${diceImg()}<span>${esc(terms().tryDoubles || "더블에 도전")}</span>`, { cls: "pl-btn-cta pl-btn-lg" })}
          <div class="pl-row2">
            ${btn("payFine", `<span>${esc(terms().payFine || `벌금 ${fine} 내기`)}</span>`, { cls: "pl-btn-white", why: me.cash < fine ? "달란트가 부족해요" : null })}
            ${btn("useCard", `<span>${esc(terms().useCard || "구원의 손길 쓰기")}${me.freeCards ? ` ×${me.freeCards}` : ""}</span>`, { cls: "pl-btn-white", why: me.freeCards > 0 ? null : "구원의 손길 카드가 없어요" })}
          </div></div>`;
      }
      case "done": return `<div class="pl-panel pl-panel-done">
          <div class="pl-panel-title">이번 차례에 할 일을 마쳤나요?</div>
          ${btn("endTurn", `<span>${esc(terms().endTurn || "차례 끝내기")}</span>${icon("arrow")}`, { cls: "pl-btn-cta pl-btn-lg" })}
          <div class="pl-panel-hint">끝내기 전에 ‘내 자산’에서 기도처를 세우거나 ‘거래’를 제안할 수 있어요</div></div>`;
      default: return waitHTML(v, curP);
    }
  }
  // someone else is playing: a calm status line ("요한님 차례예요 …")
  function waitHTML(v, p, text) {
    const t = v.turn || {};
    const st = (T().stageText || {})[t.stage] || "";
    const bot = isAuto(p);
    const offline = p && p.online === false && p.id !== S.meId && !bot;
    const line = text || (p ? (bot ? `<b>${esc(p.name)}</b>${p.isBot ? " 차례 · 생각하는 중" : "님 대신 AI가 생각하는 중"}${dots}` : `<b>${esc(p.name)}</b>님 차례예요${st ? `<small>${esc(st)}</small>` : ""}${dots}`) : "");
    const amHost = v.hostId === S.meId;
    const endless = isEndless(v);
    const canSkip = !endless || amHost;
    let off = "";
    if (offline) {
      const autoBtn = (amHost || endless) && typeof (S.api || {}).setAuto === "function" ? btn("autoFor", `${icon("robot")}<span>AI에게 맡기기</span>`, { arg: p.id + ":1", cls: "pl-btn-xs pl-btn-blue" }) : "";
      const skipBtn = canSkip ? btn("skipTurn", esc(terms().skipTurn || "차례 건너뛰기"), { cls: "pl-btn-xs pl-btn-white" }) : "";
      off = `<div class="pl-offline">${icon("wifiOff")}<span>${esc(p.name)}님의 연결이 끊겼어요. ${endless ? (amHost ? "AI에게 맡기거나 1분 뒤 차례를 건너뛸 수 있어요." : "5분 넘게 돌아오지 않으면 AI에게 맡길 수 있어요.") : "1분 넘게 돌아오지 않으면 차례를 건너뛸 수 있어요."}</span><div class="pl-offline-btns">${autoBtn}${skipBtn}</div></div>`;
    }
    return `<div class="pl-panel pl-panel-status${bot ? " is-bot" : ""}">
      <div class="pl-status">${avatar(p, offline ? "" : "is-pulse")}<span>${line}</span></div>${off}</div>`;
  }
  // receiving a mortgaged square (trade or bankruptcy): lift it now, or pay the 10% fee and keep it mortgaged
  function feePanelHTML(fees) {
    const f = fees[0];
    return `<div class="pl-panel pl-panel-fee">
      <div class="pl-panel-title">저당 잡힌 땅을 받았어요</div>
      <div class="pl-panel-hint">${esc(sqName(f.square))}${fees.length > 1 ? ` 외 ${fees.length - 1}곳` : ""} · 바로 풀지, 수수료만 낼지 정해야 다음으로 넘어가요</div>
      ${btn("feeOpen", "정하기", { arg: f.square, cls: "pl-btn-cta pl-btn-lg" })}</div>`;
  }
  function mortOf(i) { const q = SQ(i) || {}; return q.mortgage != null ? q.mortgage : Math.floor((q.price || 0) / 2); }
  function unmortCost(i) { return Math.ceil(mortOf(i) * ((BD().RULES || {}).unmortgageRate || 1.1)); }
  function feeModalHTML(f, left) {
    const me = P(S.meId) || { cash: 0 };
    const lift = f.liftCost != null ? f.liftCost : unmortCost(f.square);
    const fee = f.fee != null ? f.fee : Math.ceil(mortOf(f.square) * 0.1);
    const whyLift = me.cash < lift ? `달란트가 ${fmt(lift - me.cash)} 부족해요` : null;
    return `<div class="pl-modal-title">저당 잡힌 땅이 왔어요</div>
      <div class="pl-fee-sq" style="--c:${sqColor(f.square)}"><i></i><b>${esc(sqName(f.square))}</b><span class="pl-tag red">저당 중</span></div>
      <div class="pl-modal-text">바로 저당을 풀거나, 10% 수수료만 내고 그대로 둘 수 있어요.${left > 1 ? `<br><small>정할 땅이 ${left}곳 남았어요</small>` : ""}</div>
      <div class="pl-fee-opts">
        ${btn("feeLift", `<b>지금 저당 풀기</b><small>${fmt(lift)}${cur()} 내고 바로 통행료를 받아요</small>`, { arg: f.square, cls: "pl-btn-go pl-fee-b", why: whyLift })}
        ${btn("feeKeep", `<b>수수료만 내기</b><small>${fmt(fee)}${cur()} · 나중에 풀 땐 ${fmt(lift)}${cur()}</small>`, { arg: f.square, cls: "pl-btn-white pl-fee-b" })}
      </div>
      <p class="pl-fee-cash">내 달란트 ${money(me.cash)}</p>`;
  }
  function checkFees() {
    const c = ctx();
    if (!c.playing || c.paused || S.playing) return;
    const fees = c.fees;
    if (S.modal && S.modal.feeSquare != null) {
      const still = fees.find((f) => f.square === S.modal.feeSquare);
      if (!still) closeModal(); else { const body = S.modal.el.querySelector(".pl-modal"); if (body) setHTML(body, feeModalHTML(still, fees.length)); }
      return;
    }
    if (S.modal || !fees.length) return;
    const f = fees.find((x) => !S.feeSeen.has(x.square));
    if (!f) return;
    S.feeSeen.add(f.square);
    openFee(f.square);
  }
  function openFee(sq) {
    const fees = myFees();
    const f = fees.find((x) => String(x.square) === String(sq)) || fees[0];
    if (!f) return;
    openModal(feeModalHTML(f, fees.length), { feeSquare: f.square, cls: "pl-modal-fee", noBackClose: true });
  }
  function buyHTML(v, me) {
    const pb = v.pendingBuy || {};
    const i = pb.square != null ? pb.square : me.pos;
    const price = pb.price != null ? pb.price : SQ(i).price;
    const short = me.cash < price;
    const auc = v.settings && v.settings.auction;
    return `<div class="pl-panel pl-panel-buy">
      ${deedHTML(i, { compact: true })}
      <div class="pl-buy-btns">
        ${btn("decline", `<span>${esc(terms().decline || "사지 않기")}</span>${auc ? "<small>경매로 넘어가요</small>" : ""}`, { cls: "pl-btn-white pl-btn-lg" })}
        ${btn("buy", `<span>${esc(terms().buy || "사기")}</span>${money(price)}`, { cls: "pl-btn-go pl-btn-lg", why: short ? `달란트가 ${fmt(price - me.cash)} 부족해요. 저당이나 거래로 마련할 수 있어요` : null })}
      </div>
      <div class="pl-panel-hint">내 달란트 ${fmt(me.cash)} → 산 뒤 <b>${fmt(me.cash - price)}</b></div></div>`;
  }
  function auctionHTML(v, me) {
    const a = v.auction;
    const live = !me.bankrupt;
    const passed = (a.passed || []).includes(S.meId);
    const top = a.highBidderId === S.meId;
    const hb = a.highBid || 0;
    const minBid = Math.max(10, hb + 1);
    const queue = Number(v.auctionQueue || 0);
    const quick = [10, 50, 100].map((d) => {
      const amt = Math.max(10, hb + d);
      return btn("bid", `<b>+${d}</b><small>${fmt(amt)}</small>`, { arg: amt, cls: "pl-btn-blue pl-btn-bid", why: amt > me.cash ? "달란트가 부족해요" : top ? "이미 최고 입찰자예요" : null });
    }).join("");
    const bidder = a.highBidderId ? P(a.highBidderId) : null;
    return `<div class="pl-panel pl-panel-auction">
      <div class="pl-auc-top"><span class="pl-auc-sw" style="--c:${sqColor(a.square)}"></span><div class="pl-auc-t"><div class="pl-auc-label">${imgTag(ASSET + "icons/gavel.svg", "", "pl-auc-ico", "")}경매 중</div><button type="button" class="pl-auc-name" data-act="sq" data-arg="${a.square}">${esc(sqName(a.square))} <small>정가 ${fmt(SQ(a.square).price)}${cur()}</small></button></div>
        <div class="pl-auc-bid"><div class="pl-auc-amt">${money(hb)}</div><div class="pl-auc-who">${bidder ? `${avatar(bidder)}<span>${esc(bidder.name)}${bidder.id === S.meId ? " (나)" : ""}</span>` : "아직 입찰이 없어요"}</div></div></div>
      ${a.endsAt ? `<div class="pl-countdown" data-ends="${a.endsAt}"><i></i><span></span></div>` : ""}
      ${queue > 0 ? `<div class="pl-auc-queue"><span>${Array.from({ length: Math.min(queue, 6) }, () => "<i></i>").join("")}</span>이 경매 다음에 ${queue}곳이 더 기다려요</div>` : ""}
      ${!live ? `<div class="pl-panel-hint">관전 중이에요</div>` : passed ? `<div class="pl-auc-note">이번 경매는 포기했어요. 결과를 기다리는 중${dots}</div>` : `
        <div class="pl-auc-quick">${quick}</div>
        <div class="pl-auc-custom"><input class="pl-input" type="number" inputmode="numeric" min="${minBid}" step="1" data-keep="bid" placeholder="직접 입력 (${fmt(minBid)} 이상)" aria-label="입찰 금액">
          ${btn("bidCustom", esc(terms().bid || "입찰"), { cls: "pl-btn-cta", why: top ? "이미 최고 입찰자예요" : null })}${btn("passBid", esc(terms().passBid || "포기"), { cls: "pl-btn-white" })}</div>
        ${top ? `<div class="pl-auc-note is-top">${icon("crown")}지금 최고 입찰자예요!</div>` : ""}`}
      </div>`;
  }
  function debtHTML(v, me) {
    const d = v.debt;
    const short = Math.max(0, d.amount - me.cash);
    const endless = isEndless(v);
    // 은혜의 탕감 only when even selling every building and mortgaging every square can't cover it (server decides)
    const canRaise = raisable(S.meId);
    const forgiveOk = endless && canRaise < d.amount;
    const forgive = endless ? `<div class="pl-grace-box${forgiveOk ? " is-open" : ""}">
        ${btn("forgive", `<span>은혜의 탕감 받기</span>`, { cls: forgiveOk ? "pl-btn-grace pl-btn-lg" : "pl-btn-white pl-btn-lg", why: forgiveOk ? null : short ? `건물을 팔고 저당을 잡으면 ${fmt(canRaise)}${cur()}까지 마련할 수 있어요. 먼저 마련해 보세요` : "갚을 수 있어요. 빚 갚기를 눌러 주세요" })}
        <small>${forgiveOk ? `가진 것을 모두 드리면 모자란 ${fmt(d.amount - canRaise)}${cur()}를 은행이 대신 갚아 줘요. 땅은 저당 잡힌 채로 남고 게임은 계속돼요.` : "무제한 모드에서는 아무도 파산하지 않아요. 정말 갚을 길이 없을 때 은혜의 탕감을 받을 수 있어요."}</small></div>` : "";
    return `<div class="pl-panel pl-panel-debt">
      <div class="pl-debt-head"><div><div class="pl-panel-title">갚아야 할 달란트</div>
        <div class="pl-panel-hint">${d.toId ? `${esc(nameOf(d.toId))}님에게` : "은행에"} · 지금 ${fmt(me.cash)}${short ? ` · <b class="red">${fmt(short)} 부족</b>` : " · 갚을 수 있어요!"}</div></div>
        <div class="pl-debt-amt">${money(d.amount)}</div></div>
      <div class="pl-row2">${btn("assets", `${icon("bag")}<span>건물 팔기·저당</span>`, { cls: "pl-btn-white" })}${btn("trade", `${icon("swap")}<span>거래로 마련</span>`, { cls: "pl-btn-white" })}</div>
      ${btn("payDebt", esc(terms().payDebt || "빚 갚기"), { cls: "pl-btn-cta pl-btn-lg", why: short ? "아직 달란트가 모자라요" : null })}
      ${endless ? forgive : btn("bankrupt", esc(terms().bankrupt || "파산 선언"), { cls: "pl-btn-ghost danger" })}
    </div>`;
  }
  // countdown ticker
  function tick() {
    if (!S.root) return;
    const now = S.api && S.api.serverTime ? S.api.serverTime() : Date.now();
    S.root.querySelectorAll(".pl-countdown[data-ends]").forEach((el) => {
      const left = Math.max(0, Number(el.dataset.ends) - now);
      const s = Math.ceil(left / 1000);
      const sp = el.querySelector("span");
      if (sp) sp.textContent = left > 0 ? `${s}초 남음` : "마감 중…";
      const bar = el.querySelector("i");
      if (bar) bar.style.width = Math.min(100, (left / 12000) * 100) + "%";
      el.classList.toggle("is-hot", left < 4000);
    });
  }

  // =====================================================================
  // RULE HELPERS (client hints; server decides)
  // =====================================================================
  function manageWhy(c) {
    if (!c.playing) return "게임 중에만 할 수 있어요";
    if (c.paused) return "게임이 잠시 저장되어 있어요";
    if (c.auction) return "경매 중에는 잠시 기다려 주세요";
    if (c.inDebt) return null;
    if (c.otherDebt) return "다른 사람이 빚을 정리하는 중이에요";
    if (!c.myTurn) return "내 차례에만 할 수 있어요";
    return null;
  }
  function squareActs(i) {
    const c = ctx();
    const q = SQ(i);
    const st = (c.v && c.v.squares || {})[i];
    if (!c.me || !st || st.ownerId !== S.meId) return null;
    const base = manageWhy(c);
    const out = {};
    const lv = st.level || 0;
    const mort = (q.mortgage != null ? q.mortgage : Math.floor((q.price || 0) / 2));
    const unCost = Math.ceil(mort * ((BD().RULES || {}).unmortgageRate || 1.1));
    if (q.type === "property") {
      const g = GRP(q.group) || {};
      const gs = groupSquares(q.group);
      const sts = gs.map((k) => c.v.squares[k]);
      const all = sts.every((s) => s && s.ownerId === S.meId);
      const anyMort = sts.some((s) => s && s.mortgaged);
      const lvls = sts.map((s) => (s ? s.level || 0 : 0));
      const minL = Math.min(...lvls), maxL = Math.max(...lvls);
      const even = !c.v.settings || c.v.settings.evenBuild !== false;
      const cost = g.build || 0;
      const sellBack = Math.floor(cost * ((BD().RULES || {}).sellRate || 0.5));
      const sup = c.v.supply;
      const noStock = sup && lv < 5 ? (lv >= 4 ? (sup.hotel <= 0 ? "은행에 남은 성전이 없어요. 누군가 팔 때까지 기다려요" : null) : (sup.house <= 0 ? "은행에 남은 기도처가 없어요. 누군가 팔 때까지 기다려요" : null)) : null;
      out.build = { cost, label: lv >= 4 ? (terms().buildHotel || "성전 세우기") : (terms().build || "기도처 세우기"),
        why: base || (c.inDebt ? "빚을 갚는 중에는 지을 수 없어요" : c.fees.length ? "받은 저당 땅을 먼저 정해 주세요" : !all ? "같은 색 땅을 모두 가져야 지을 수 있어요" : anyMort ? "같은 색 땅에 저당 잡힌 곳이 있어요" : lv >= 5 ? "이미 성전이 세워졌어요" : even && lv > minL ? "같은 색 땅에 고르게 지어야 해요" : noStock || (c.me.cash < cost ? "달란트가 부족해요" : null)) };
      out.sell = { gain: sellBack, why: (c.inDebt ? null : base) || (lv <= 0 ? "팔 건물이 없어요" : even && lv < maxL ? "같은 색 땅에서 고르게 팔아야 해요" : null) };
      out.hasBuild = true;
      if (!st.mortgaged) out.mortgage = { gain: mort, why: base || (lvls.some((l) => l > 0) ? "같은 색 땅의 건물을 먼저 팔아야 해요" : null) };
    } else if (!st.mortgaged) out.mortgage = { gain: mort, why: base };
    if (st.mortgaged) out.unmortgage = { cost: unCost, why: base || (c.me.cash < unCost ? "달란트가 부족해요" : null) };
    return out;
  }
  function netWorth(pid) {
    const v = S.view;
    const p = P(pid);
    if (!p || !v) return 0;
    let w = p.cash || 0;
    Object.keys(v.squares || {}).forEach((k) => {
      const st = v.squares[k];
      if (st.ownerId !== pid) return;
      const q = SQ(+k);
      w += st.mortgaged ? (q.mortgage || Math.floor((q.price || 0) / 2)) : q.price || 0;
      if (q.group) w += (st.level || 0) * ((GRP(q.group) || {}).build || 0);
    });
    return w;
  }
  const ownedBy = (pid) => Object.keys((S.view && S.view.squares) || {}).map(Number).filter((k) => S.view.squares[k].ownerId === pid).sort((a, b) => a - b);
  function tradable(i) {
    const q = SQ(i);
    if (!q.group) return true;
    return groupSquares(q.group).every((k) => !((S.view.squares[k] || {}).level > 0));
  }

  // =====================================================================
  // SHEETS
  // =====================================================================
  // deed card (our own layout): colour header with group + name, then rents by 기도처 1–4 / 성전
  function deedHTML(i, o) {
    o = o || {};
    const q = SQ(i);
    const g = q.group && GRP(q.group);
    const v = S.view;
    const st = v && v.squares ? v.squares[i] : null;
    const lv = st ? st.level || 0 : 0;
    const H = terms().house || "기도처", HT = terms().hotel || "성전";
    let table = "", foot = "";
    if (q.type === "property") {
      const gs = groupSquares(q.group);
      const whole = st && gs.every((k) => v.squares[k] && v.squares[k].ownerId === st.ownerId);
      const rows = [["땅만", q.rent[0], st && lv === 0 && !whole], ["같은 색 모두", q.rent[0] * 2, st && lv === 0 && whole],
        [`${H} 1채`, q.rent[1], lv === 1], [`${H} 2채`, q.rent[2], lv === 2], [`${H} 3채`, q.rent[3], lv === 3], [`${H} 4채`, q.rent[4], lv === 4], [HT, q.rent[5], lv === 5]];
      if (o.compact) {
        const short = ["땅만", "모두", "1채", "2채", "3채", "4채", HT];
        table = `<div class="pl-rent-grid" role="table" aria-label="통행료">${rows.map((r, k) => `<div class="${r[2] ? "is-now" : ""}${k === 6 ? " is-top" : ""}" role="row"><small role="cell">${short[k]}</small><b role="cell">${fmt(r[1])}</b></div>`).join("")}</div>`;
        foot = `<div class="pl-deed-foot"><span>${H} 1채 짓기 <b>${fmt(g ? g.build : 0)}</b></span><span>저당 <b>${fmt(q.mortgage)}</b></span></div>`;
      } else {
        table = `<table class="pl-rent"><caption>통행료</caption>${rows.map((r) => `<tr class="${r[2] ? "is-now" : ""}"><th scope="row">${r[0]}</th><td>${fmt(r[1])}<small>${cur()}</small></td></tr>`).join("")}</table>`;
        foot = `<div class="pl-deed-foot"><span>${H}·${HT} 1채 짓기 <b>${fmt(g ? g.build : 0)}${cur()}</b></span><span>저당 <b>${fmt(q.mortgage)}${cur()}</b></span></div>`;
      }
    } else if (q.type === "road") {
      const rr = BD().ROAD_RENT || [];
      table = `<table class="pl-rent"><caption>통행료</caption>${[1, 2, 3, 4].map((n) => `<tr><th scope="row">길 ${n}개 가진 주인</th><td>${fmt(rr[n])}<small>${cur()}</small></td></tr>`).join("")}</table>`;
      foot = `<div class="pl-deed-foot"><span>저당 <b>${fmt(q.mortgage)}${cur()}</b></span></div>`;
    } else if (q.type === "utility") {
      const um = BD().UTILITY_MULT || [];
      table = `<table class="pl-rent"><caption>통행료</caption><tr><th scope="row">1곳 가진 주인</th><td>주사위 합 × ${um[1]}</td></tr><tr><th scope="row">2곳 가진 주인</th><td>주사위 합 × ${um[2]}</td></tr></table>`;
      foot = `<div class="pl-deed-foot"><span>저당 <b>${fmt(q.mortgage)}${cur()}</b></span></div>`;
    }
    const ref = q.desc ? q.desc.match(/\(([^)]+)\)\s*$/) : null;
    const desc = q.desc ? q.desc.replace(/\s*\([^)]+\)\s*$/, "") : "";
    const col = sqColor(i);
    return `<div class="pl-deed${o.compact ? " is-compact" : ""}" style="--c:${col};--ci:${inkOn(col)}">
      <div class="pl-deed-head">${q.type !== "property" ? `<span class="pl-deed-ico">${tileImg(q, i)}</span>` : ""}
        <div class="pl-deed-ht"><div class="pl-deed-group">${esc(g ? g.name : typeLabel(q))}</div><div class="pl-deed-name">${esc(q.name)}</div></div>
        ${q.price ? `<div class="pl-deed-price">${money(q.price)}</div>` : ""}</div>
      <div class="pl-deed-body">${desc && !o.compact ? `<p class="pl-deed-desc">${esc(desc)}${ref ? ` <span class="pl-ref">${esc(ref[1])}</span>` : ""}</p>` : ""}${table}${foot}</div></div>`;
  }
  function actButtons(i, compact) {
    const a = squareActs(i);
    if (!a) return "";
    const b = [];
    if (a.hasBuild) {
      b.push(btn("build", compact ? `${icon("plus")}<small>${fmt(a.build.cost)}</small>` : `<span>${esc(a.build.label)}</span><small>−${fmt(a.build.cost)}</small>`, { arg: i, cls: "pl-btn-cta" + (compact ? " pl-btn-xs" : ""), why: a.build.why, title: compact ? `${a.build.label} ${fmt(a.build.cost)}${cur()}` : null }));
      b.push(btn("sell", compact ? `${icon("minus")}<small>${fmt(a.sell.gain)}</small>` : `<span>${esc(terms().sell || "건물 팔기")}</span><small>+${fmt(a.sell.gain)}</small>`, { arg: i, cls: "pl-btn-white" + (compact ? " pl-btn-xs" : ""), why: a.sell.why, title: compact ? `건물 팔기 +${fmt(a.sell.gain)}${cur()}` : null }));
    }
    if (a.mortgage) b.push(btn("mortgage", compact ? `저당<small>+${fmt(a.mortgage.gain)}</small>` : `<span>${esc(terms().mortgage || "저당 잡히기")}</span><small>+${fmt(a.mortgage.gain)}</small>`, { arg: i, cls: "pl-btn-white" + (compact ? " pl-btn-xs" : ""), why: a.mortgage.why, title: compact ? `저당 잡히기 +${fmt(a.mortgage.gain)}${cur()}` : null }));
    if (a.unmortgage) b.push(btn("unmortgage", compact ? `풀기<small>−${fmt(a.unmortgage.cost)}</small>` : `<span>${esc(terms().unmortgage || "저당 풀기")}</span><small>−${fmt(a.unmortgage.cost)}</small>`, { arg: i, cls: "pl-btn-white" + (compact ? " pl-btn-xs" : ""), why: a.unmortgage.why, title: compact ? `저당 풀기 −${fmt(a.unmortgage.cost)}${cur()}` : null }));
    if (compact) return `<div class="pl-acts-c">${b.join("")}</div>`;
    const firstWhy = [a.build && a.build.why, a.mortgage && a.mortgage.why, a.unmortgage && a.unmortgage.why].find((x) => x);
    return `<div class="pl-acts">${b.join("")}</div>${firstWhy && manageWhy(ctx()) ? `<p class="pl-why">${esc(manageWhy(ctx()))}</p>` : ""}`;
  }
  const SHEETS = {
    square(i) {
      i = Number(i);
      const q = SQ(i);
      const v = S.view;
      const st = v && v.squares ? v.squares[i] : null;
      let html = "";
      if (buyable(i)) html += deedHTML(i);
      else {
        const extra = q.type === "card" ? `카드를 한 장 뽑아 그 말씀대로 해요. 남은 카드 ${v && v.decks ? v.decks[q.deck] || 0 : "?"}장`
          : q.type === "tax" ? `${fmt(q.amount)}${cur()}를 드려요${v && v.settings && v.settings.pot ? " (구제함에 모여요)" : ""}`
          : q.type === "sabbath" && v && v.settings && v.settings.pot ? `지금 구제함: ${fmt(v.pot)}${cur()}` : "";
        html += `<div class="pl-special"><div class="pl-special-ico">${tileImg(q, i)}</div><div class="pl-special-name">${esc(q.name)}</div>
          ${q.desc ? `<p>${esc(q.desc)}</p>` : ""}${extra ? `<p class="pl-special-extra">${esc(extra)}</p>` : ""}</div>`;
      }
      const tip = S.G && S.G.squareTips && (S.G.squareTips[q.type] || S.G.squareTips[i]);
      if (st) {
        const o = P(st.ownerId);
        html += `<div class="pl-owner-line">${avatar(o)} <span>주인 <b>${esc(nameOf(st.ownerId))}</b>${isMe(st.ownerId) ? " (나)" : ""}</span>
          ${st.mortgaged ? '<span class="pl-tag red">저당 중</span>' : ""}${st.level ? `<span class="pl-tag gold">${st.level >= 5 ? "성전" : `기도처 ${st.level}채`}</span>` : ""}</div>`;
        if (isMe(st.ownerId)) html += actButtons(i, false);
        else if (v && v.phase === "playing" && P(S.meId) && !P(S.meId).bankrupt && o && !o.bankrupt) html += `<div class="pl-acts">${btn("tradeFor", `${icon("swap")}<span>이 땅으로 거래 제안</span>`, { arg: i, cls: "pl-btn-blue" })}</div>`;
      } else if (buyable(i)) html += `<div class="pl-owner-line is-free"><span>아직 주인이 없는 땅이에요</span></div>`;
      const here = v ? (v.players || []).filter((p) => !p.bankrupt && (S.disp.pos[p.id] != null ? S.disp.pos[p.id] : p.pos) === i) : [];
      if (here.length) html += `<div class="pl-here">이 칸에 있는 사람: ${here.map((p) => `${avatar(p)} ${esc(p.name)}`).join(" ")}</div>`;
      if (typeof tip === "string") html += `<p class="pl-tip">${esc(tip)}</p>`;
      return html;
    },
    assets() {
      const v = S.view;
      if (!v || v.phase === "lobby") return null;
      const me = P(S.meId);
      if (!me) return null;
      const mine = ownedBy(S.meId);
      const c = ctx();
      let html = `<h2 class="pl-sheet-title">내 자산</h2>
        <div class="pl-asset-sum"><div><small>가진 달란트</small><b>${fmt(me.cash)}${cur()}</b></div><div><small>${esc(terms().netWorth || "총자산")}</small><b>${fmt(netWorth(S.meId))}${cur()}</b></div><div><small>구원의 손길</small><b>${me.freeCards || 0}장</b></div></div>`;
      if (c.inDebt) html += `<div class="pl-debt-strip"><span>갚을 돈 <b>${fmt(v.debt.amount)}${cur()}</b> · 지금 ${fmt(me.cash)}${cur()}</span>${btn("payDebt", "빚 갚기", { cls: "pl-btn-cta pl-btn-xs", why: me.cash < v.debt.amount ? "아직 달란트가 모자라요" : null })}</div>`;
      const why = manageWhy(c);
      if (why && !c.inDebt) html += `<p class="pl-why">${esc(why)} · 살펴보기만 할 수 있어요</p>`;
      if (!mine.length) return html + `<div class="pl-empty">아직 가진 땅이 없어요.<br>주사위를 굴려 마음에 드는 땅을 사 보세요!</div>`;
      const groups = {};
      mine.forEach((i) => { const q = SQ(i); const k = q.group || q.type; (groups[k] = groups[k] || []).push(i); });
      const order = Object.keys(BD().GROUPS || {}).concat(["road", "utility"]);
      order.forEach((k) => {
        const list = groups[k];
        if (!list) return;
        const g = GRP(k);
        const total = g ? groupSquares(k).length : BD().SQUARES.filter((q) => q.type === k).length;
        html += `<div class="pl-ag" style="--c:${g ? g.color : k === "road" ? "#8a96ad" : "#16c2b4"}"><div class="pl-ag-head"><i></i><b>${esc(g ? g.name : k === "road" ? "길" : "우물과 못")}</b><span>${list.length}/${total}${list.length === total ? " ✓" : ""}</span></div>`;
        list.forEach((i) => {
          const st = v.squares[i];
          html += `<div class="pl-ar${st.mortgaged ? " is-mort" : ""}"><button type="button" class="pl-ar-name" data-act="sq" data-arg="${i}">${esc(sqName(i))}
            <span class="pl-ar-lv">${st.mortgaged ? "저당" : st.level >= 5 ? esc(terms().hotel || "성전") : st.level ? `${esc(terms().house || "기도처")} ${st.level}` : ""}</span></button>${actButtons(i, true)}</div>`;
        });
        html += `</div>`;
      });
      return html;
    },
    player(pid) {
      const v = S.view;
      const p = P(pid);
      if (!v || !p) return null;
      const list = ownedBy(pid);
      const amHost = v.hostId === S.meId;
      const meP = P(S.meId);
      const endless = isEndless(v);
      const status = p.isBot ? "AI 순례자" : p.online === false ? "연결 끊김" : "접속 중";
      const canAuto = v.phase === "playing" && !p.bankrupt && !p.isBot && typeof (S.api || {}).setAuto === "function" && (isMe(pid) || amHost || (endless && p.online === false));
      return `<div class="pl-pl-head" style="--pc:${p.color}">${avatar(p, "is-big")}<div><h2 class="pl-sheet-title">${esc(p.name)}${isMe(pid) ? " (나)" : ""}${pid === v.hostId ? ` <span class="pl-tag gold">${icon("crown")}방장</span>` : ""}${p.isBot ? ` <span class="pl-bot-chip">${botImg("pl-bot-img sm")} AI</span>` : ""}</h2>
          <div class="pl-muted">${esc(((BD().TOKENS || {})[p.tokenKey] || {}).name || "")} · ${status}${p.auto && !p.isBot ? " · 자동 진행" : ""}${p.bankrupt ? (endless ? " · 나감" : " · 파산") : ""}${p.inWilderness ? " · 광야" : ""}</div></div></div>
        <div class="pl-asset-sum"><div><small>달란트</small><b>${fmt(p.cash)}${cur()}</b></div><div><small>총자산</small><b>${fmt(netWorth(pid))}${cur()}</b></div><div><small>구원의 손길</small><b>${p.freeCards || 0}장</b></div></div>
        ${p.forgiven > 0 ? `<div class="pl-forgiven">🕊️ 은혜의 탕감으로 은행이 대신 갚아 준 달란트 <b>${fmt(p.forgiven)}${cur()}</b></div>` : ""}
        <div class="pl-chips">${list.length ? list.map((i) => `<button type="button" class="pl-sqchip${v.squares[i].mortgaged ? " is-mort" : ""}" style="--c:${sqColor(i)}" data-act="sq" data-arg="${i}">${esc(sqName(i))}${v.squares[i].level ? ` <small>${v.squares[i].level >= 5 ? "성전" : "+" + v.squares[i].level}</small>` : ""}</button>`).join("") : '<span class="pl-muted">가진 땅이 없어요</span>'}</div>
        <div class="pl-acts">
          ${!isMe(pid) && v.phase === "playing" && !p.bankrupt && meP && !meP.bankrupt ? btn("tradeWith", `${icon("swap")}<span>거래 제안하기</span>`, { arg: pid, cls: "pl-btn-blue" }) : ""}
          ${canAuto ? btn(isMe(pid) ? "autoMe" : "autoFor", p.auto ? "직접 하기로 돌리기" : `${icon("robot")}<span>AI에게 맡기기</span>`, { arg: isMe(pid) ? (p.auto ? "0" : "1") : pid + ":" + (p.auto ? "0" : "1"), cls: "pl-btn-white" }) : ""}
          ${amHost && !isMe(pid) && v.phase === "playing" && !p.bankrupt ? btn("kick", "내보내기", { arg: pid, cls: "pl-btn-ghost danger" }) : ""}
        </div>`;
    },
    trade(arg) {
      const v = S.view;
      if (!v || v.phase !== "playing") return null;
      const me = P(S.meId);
      if (!me) return null;
      const d = S.tradeDraft;
      const incoming = (v.trades || []).filter((t) => t.toId === S.meId);
      const outgoing = (v.trades || []).filter((t) => t.fromId === S.meId);
      let html = `<h2 class="pl-sheet-title">거래</h2>`;
      if (incoming.length) html += `<h3 class="pl-h3">받은 제안</h3>` + incoming.map((t) => tradeCardHTML(t, "in")).join("");
      if (outgoing.length) html += `<h3 class="pl-h3">보낸 제안</h3>` + outgoing.map((t) => tradeCardHTML(t, "out")).join("");
      if (me.bankrupt) return html;
      const others = (v.players || []).filter((p) => p.id !== S.meId && !p.bankrupt);
      html += `<h3 class="pl-h3">새 거래 만들기</h3><div class="pl-chips">${others.map((p) => `<button type="button" class="pl-pchip${d && d.toId === p.id ? " is-on" : ""}" style="--pc:${p.color}" data-act="tradeWith" data-arg="${p.id}">${avatar(p)} ${esc(p.name)}</button>`).join("") || '<span class="pl-muted">거래할 사람이 없어요</span>'}</div>`;
      if (!d || !P(d.toId)) return html + `<p class="pl-muted">거래할 사람을 먼저 골라 주세요.</p>`;
      const them = P(d.toId);
      const side = (who, key, p) => {
        const sqs = ownedBy(p.id);
        const box = d[key];
        return `<div class="pl-tside"><div class="pl-tside-h">${who}</div>
          <div class="pl-chips">${sqs.length ? sqs.map((i) => {
            const ok = tradable(i);
            const on = box.squares.includes(i);
            return `<button type="button" class="pl-sqchip${on ? " is-on" : ""}${ok ? "" : " is-off"}${v.squares[i].mortgaged ? " is-mort" : ""}" style="--c:${sqColor(i)}" data-act="tradeSq" data-arg="${key}:${i}"${ok ? "" : ' data-why="건물이 있는 색의 땅은 거래할 수 없어요"'}>${on ? "✓ " : ""}${esc(sqName(i))}</button>`;
          }).join("") : '<span class="pl-muted">땅 없음</span>'}</div>
          <label class="pl-tmoney">달란트 <input class="pl-input" type="number" inputmode="numeric" min="0" step="10" max="${p.cash}" data-keep="tm-${key}" data-input="tradeMoney" data-side="${key}" value="${box.money || ""}" placeholder="0"></label>
          ${p.freeCards ? `<div class="pl-tcards">🤲 구원의 손길 <span class="pl-stepper">${btn("tradeCards", icon("minus"), { arg: key + ":-1", cls: "pl-step-b", title: "한 장 빼기" })}<b>${box.cards || 0}</b>${btn("tradeCards", icon("plus"), { arg: key + ":1", cls: "pl-step-b", title: "한 장 더하기" })}</span> / ${p.freeCards}</div>` : ""}
        </div>`;
      };
      const empty = !d.give.squares.length && !d.get.squares.length && !d.give.money && !d.get.money && !d.give.cards && !d.get.cards;
      const mortIn = d.get.squares.filter((i) => v.squares[i] && v.squares[i].mortgaged);
      const fees = myFees(v);
      html += `<div class="pl-tgrid">${side("내가 줄 것", "give", me)}${side(`${esc(them.name)}님이 줄 것`, "get", them)}</div>
        ${mortIn.length ? `<p class="pl-why">저당 잡힌 땅(${mortIn.map((i) => esc(sqName(i))).join(", ")})을 받으면 바로 풀거나 10% 수수료를 내야 해요</p>` : ""}
        ${btn("sendTrade", `${esc(terms().proposeTrade || "거래 제안")} 보내기`, { cls: "pl-btn-blue pl-btn-lg", why: empty ? "주고받을 것을 골라 주세요" : v.paused ? "게임이 잠시 저장되어 있어요" : v.auction ? "경매가 끝난 뒤에 보낼 수 있어요" : fees.length ? "받은 저당 땅을 먼저 정해 주세요" : outgoing.length >= 3 ? "보낸 제안은 3개까지예요" : null })}`;
      return html;
    },
    log() {
      return `<h2 class="pl-sheet-title">순례 기록</h2>` + (S.log.length ? `<ol class="pl-log">${S.log.map((l) => `<li class="pl-log-${esc(l.type)}">${esc(l.text)}</li>`).join("")}</ol>` : `<div class="pl-empty">아직 기록이 없어요</div>`);
    },
    menu() {
      const v = S.view;
      const amHost = v && v.hostId === S.meId;
      const host = v && P(v.hostId);
      const canClaim = v && !amHost && host && host.online === false && v.phase !== "lobby";
      const me = v && P(S.meId);
      const playing = v && v.phase === "playing";
      const has = (k) => typeof (S.api || {})[k] === "function";
      const pin = v && v.myPin != null && v.myPin !== "" ? String(v.myPin) : "";
      return `<h2 class="pl-sheet-title">메뉴</h2>
        ${pin ? `<div class="pl-pin-card"><div class="pl-pin-l"><small>${icon("key")}내 PIN</small><b>${pin.split("").map((c) => `<i>${esc(c)}</i>`).join("")}</b></div><p>다른 폰으로 이어하려면 이 번호가 필요해요. 방 코드 <b>${esc(v.code)}</b>와 내 이름 <b>${esc(me ? me.name : "")}</b>도 함께 기억해 두세요.</p></div>` : ""}
        <div class="pl-group">
          <button type="button" class="pl-mi" data-act="rules"><i class="pl-mi-ico is-blue">${icon("book")}</i><span>게임 방법</span></button>
          <button type="button" class="pl-mi" data-act="sound" role="switch" aria-checked="${S.sound}"><i class="pl-mi-ico is-sea">${icon(S.sound ? "soundOn" : "soundOff")}</i><span>소리</span><span class="pl-switch${S.sound ? " is-on" : ""}" aria-hidden="true"><i></i></span></button>
          <button type="button" class="pl-mi" data-act="tilt" role="switch" aria-checked="${!S.flat}"><i class="pl-mi-ico is-olive">${icon("cube")}</i><span>3D로 보기</span><span class="pl-switch${!S.flat ? " is-on" : ""}" aria-hidden="true"><i></i></span></button>
          <button type="button" class="pl-mi" data-act="camToggle" role="switch" aria-checked="${S.cam.base === "follow"}"><i class="pl-mi-ico is-sea">${icon("target")}</i><span>말 따라가기<small>끄면 판 전체를 보여 줘요</small></span><span class="pl-switch${S.cam.base === "follow" ? " is-on" : ""}" aria-hidden="true"><i></i></span></button>
          ${playing && me && !me.bankrupt && !me.isBot && has("setAuto") ? `<button type="button" class="pl-mi" data-act="autoMe" data-arg="${me.auto ? "0" : "1"}" role="switch" aria-checked="${!!me.auto}"><i class="pl-mi-ico is-blue">${icon("robot")}</i><span>자동 진행<small>${me.auto ? "AI가 대신하는 중" : "자리를 비울 때 AI가 대신해요"}</small></span><span class="pl-switch${me.auto ? " is-on" : ""}" aria-hidden="true"><i></i></span></button>` : ""}
        </div>
        <div class="pl-group">
          ${v ? `<button type="button" class="pl-mi" data-act="share"><i class="pl-mi-ico is-blue">${icon("link")}</i><span>방 코드 공유</span><em>${esc(v.code)}</em></button>` : ""}
          ${amHost && playing && !v.paused && has("pause") ? `<button type="button" class="pl-mi" data-act="pause"><i class="pl-mi-ico is-olive">${icon("save")}</i><span>저장하고 잠시 멈추기<small>나중에 이어 해요</small></span></button>` : ""}
          ${amHost && playing && v.paused && has("resume") ? `<button type="button" class="pl-mi" data-act="resume"><i class="pl-mi-ico is-go">${icon("play")}</i><span>다시 시작하기</span></button>` : ""}
          ${canClaim ? `<button type="button" class="pl-mi" data-act="claimHost"><i class="pl-mi-ico is-cta">${icon("crown")}</i><span>${esc(terms().claimHost || "방장 맡기")}<small>방장의 연결이 끊겼어요</small></span></button>` : ""}
          ${amHost && playing ? `<button type="button" class="pl-mi danger" data-act="endGame"><i class="pl-mi-ico is-red">${icon("flag")}</i><span>${esc(terms().endGame || "게임 끝내기")}<small>지금 총자산으로 순위를 정해요</small></span></button>` : ""}
          <button type="button" class="pl-mi danger" data-act="leave"><i class="pl-mi-ico is-red">${icon("door")}</i><span>${esc(terms().leave || "나가기")}</span></button>
        </div>`;
    },
    rules() { return guideHTML(); },
    deck(k) {
      const d = (BD().DECKS || {})[k];
      if (!d) return null;
      return `<h2 class="pl-sheet-title"><span class="pl-deck-dot pl-deck-dot-${esc(k)}"></span>${esc(d.name)}</h2><p class="pl-muted">이 칸에 멈추면 맨 위 카드를 한 장 뽑아요. 이런 카드들이 들어 있어요.</p>
        <div class="pl-deck-list">${(d.cards || []).map((c) => `<div class="pl-dcard pl-dcard-${esc(k)}"><b>${esc(c.title)}</b><span>${esc(c.text)}</span><small>${esc(c.ref || "")}</small></div>`).join("")}</div>`;
    },
  };
  function tradeCardHTML(t, dir) {
    const v = S.view;
    const from = P(t.fromId), to = P(t.toId);
    const list = (b) => {
      const parts = [];
      (b && b.squares || []).forEach((i) => parts.push(`<span class="pl-sqchip sm" style="--c:${sqColor(i)}">${esc(sqName(i))}${v.squares[i] && v.squares[i].mortgaged ? " (저당)" : ""}</span>`));
      if (b && b.money) parts.push(`<span class="pl-money-chip">${fmt(b.money)}${cur()}</span>`);
      if (b && b.cards) parts.push(`<span class="pl-money-chip">🤲 ×${b.cards}</span>`);
      return parts.join("") || '<span class="pl-muted">없음</span>';
    };
    const fromName = from ? esc(from.name) : "?";
    const toName = to ? esc(to.name) : "?";
    return `<div class="pl-tcard">
      <div class="pl-tcard-h">${dir === "in" ? `${avatar(from)} <b>${fromName}</b>님의 제안` : `${avatar(to)} <b>${toName}</b>님에게 보냄`}</div>
      <div class="pl-tcard-row"><small>${dir === "in" ? `${fromName}님이 줄 것` : "내가 줄 것"}</small><div>${list(t.give)}</div></div>
      <div class="pl-tcard-row"><small>${dir === "in" ? "내가 줄 것" : `${toName}님이 줄 것`}</small><div>${list(t.get)}</div></div>
      <div class="pl-acts">${dir === "in" ? btn("respondTrade", `${icon("check")}<span>${esc(terms().accept || "수락")}</span>`, { arg: t.id + ":1", cls: "pl-btn-go" }) + btn("respondTrade", esc(terms().reject || "거절"), { arg: t.id + ":0", cls: "pl-btn-white" }) : btn("cancelTrade", "제안 취소", { arg: t.id, cls: "pl-btn-white" })}</div>
    </div>`;
  }
  function checkTrades() {
    const v = S.view;
    if (!v || v.phase !== "playing") return;
    const incoming = (v.trades || []).filter((t) => t.toId === S.meId);
    // close an offer modal whose trade is gone
    if (S.modal && S.modal.tradeId && !incoming.some((t) => t.id === S.modal.tradeId)) closeModal();
    if (S.modal || S.playing) return;
    const fresh = incoming.find((t) => !S.tradeSeen.has(t.id));
    if (!fresh) return;
    S.tradeSeen.add(fresh.id);
    openModal(`<div class="pl-modal-ico">${icon("swap")}</div><div class="pl-modal-title">거래 제안이 왔어요</div>${tradeCardHTML(fresh, "in")}<div class="pl-modal-btns">${btn("modalCancel", "나중에 볼게요", { cls: "pl-btn-link" })}</div>`, { tradeId: fresh.id, cls: "pl-modal-trade" });
  }

  function guideHTML() {
    const G = S.G;
    let html = `<h2 class="pl-sheet-title">게임 방법</h2>`;
    const para = (x) => (Array.isArray(x) ? x : x != null ? [x] : []).map((t) => (typeof t === "string" ? `<p>${esc(t)}</p>` : t && typeof t === "object" ? sec(t) : "")).join("");
    const sec = (s) => {
      if (typeof s === "string") return `<p>${esc(s)}</p>`;
      if (!s || typeof s !== "object") return "";
      const title = s.title || s.name || s.heading || "";
      const body = s.body || s.text || s.content || s.paragraphs || s.items || "";
      const bullets = s.bullets || s.list || s.points || null;
      return `<details class="pl-gsec"${s.id === "intro" ? " open" : ""}><summary>${s.icon ? esc(s.icon) + " " : ""}${esc(title)}</summary><div class="pl-gsec-body">${para(body)}${Array.isArray(bullets) ? `<ul>${bullets.map((b) => `<li>${esc(typeof b === "string" ? b : b && (b.text || b.title) || "")}</li>`).join("")}</ul>` : ""}</div></details>`;
    };
    if (G) {
      const secs = Array.isArray(G) ? G : Array.isArray(G.sections) ? G.sections : [];
      html += secs.map(sec).join("");
      if (Array.isArray(G.tips) && G.tips.length) html += `<details class="pl-gsec"><summary>작은 팁</summary><div class="pl-gsec-body"><ul>${G.tips.map((t) => `<li>${esc(typeof t === "string" ? t : t.text || "")}</li>`).join("")}</ul></div></details>`;
      if (secs.length || (G.tips || []).length) return html;
    }
    const R = BD().RULES || {};
    return html + `<div class="pl-gsec-body"><p>주사위를 굴려 판을 돌며 성경 속 땅을 사요. 다른 사람이 내 땅에 멈추면 통행료를 받아요.</p>
      <ul><li>새벽 기도를 지나면 만나 ${R.salary || 200}달란트를 받아요.</li><li>같은 색 땅을 모두 모으면 기도처와 성전을 세울 수 있어요.</li>
      <li>고래 뱃속에 멈추면 광야로 가요. 더블, 벌금 ${R.wildernessFine || 50}, 구원의 손길로 나올 수 있어요.</li><li>달란트가 모자라면 건물을 팔거나 저당을 잡혀 마련해요.</li>
      <li>마지막까지 남거나 총자산이 가장 많은 사람이 이겨요.</li></ul></div>`;
  }

  // =====================================================================
  // EMOTES
  // =====================================================================
  function closePop() { const p = S.root && S.root.querySelector(".pl-pop"); if (p) p.remove(); }
  function openEmotes() {
    if (S.root.querySelector(".pl-pop")) { closePop(); return; }
    const list = (T().emotes && T().emotes.length ? T().emotes : EMOTES_DEFAULT);
    const pop = document.createElement("div");
    pop.className = "pl-pop";
    pop.innerHTML = `<div class="pl-pop-back" data-act="closePop"></div><div class="pl-pop-in">${list.map((e) => `<button type="button" class="pl-emo-b" data-act="emote" data-arg="${esc(e)}">${esc(e)}</button>`).join("")}</div>`;
    S.root.appendChild(pop);
    requestAnimationFrame(() => pop.classList.add("open"));
  }
  function checkEmotes(v, init) {
    (v.players || []).forEach((p) => {
      const em = p.emote;
      if (!em || !em.at) return;
      const seen = S.emoteSeen[p.id] || 0;
      if (em.at <= seen) return;
      S.emoteSeen[p.id] = em.at;
      if (init) return;
      const now = v.serverNow || Date.now();
      if (now - em.at > 8000) return;
      showBubble(p.id, em.emoji);
    });
  }
  // bubbles live in a fixed layer so the scrolling player strip can't clip them
  function showBubble(pid, emoji) {
    const mk = (target, cls) => {
      if (!target || !target.getBoundingClientRect) return;
      const r = target.getBoundingClientRect();
      if (!r.width && !r.height) return;
      const b = document.createElement("span");
      b.className = "pl-bubble " + (cls || "");
      b.textContent = emoji;
      b.style.left = Math.round(r.left + r.width / 2) + "px";
      b.style.top = Math.round(r.top - 2) + "px";
      S.root.appendChild(b);
      setTimeout(() => b.remove(), 2900);
    };
    if (S.stripEl) mk(S.stripEl.querySelector(`[data-pid="${pid}"] .pl-pc-av`));
    const tok = S.tokenEls[pid];
    if (tok && !tok.classList.contains("is-out")) mk(tok.querySelector(".pl-token-stand") || tok, "on-token");
  }

  // =====================================================================
  // PAUSED (host saved the game) — calm overlay for everyone
  // =====================================================================
  function showPaused(v) {
    const host = document.getElementById("pl-pause");
    if (!host) return;
    const on = !!(v && v.phase === "playing" && v.paused);
    const pin = v && v.myPin != null && v.myPin !== "" ? String(v.myPin) : "";
    const amHost = v && v.hostId === S.meId;
    const key = on ? [v.code, v.paused.at, amHost, pin, S.busy === "resume"].join("|") : "";
    if (key === S.pausedKey) return;
    S.pausedKey = key;
    S.root.classList.toggle("pl-is-paused", on);
    if (!on) { host.innerHTML = ""; return; }
    const byId = v.paused.by || v.hostId;
    const by = isMe(byId) ? "내가" : `${nameOf(byId)}님이`;
    host.innerHTML = `<div class="pl-paused" role="dialog" aria-modal="true" aria-label="게임 저장됨">
      <div class="pl-paused-card">
        <div class="pl-paused-ico" aria-hidden="true">${imgTag(ASSET + "icons/pause.svg", "", "pl-paused-img", "")}</div>
        <div class="pl-paused-kicker">잠시 쉬어 가요</div>
        <h2 class="pl-paused-title">게임이 저장되었어요</h2>
        <p class="pl-paused-text">방 코드 <b>${esc(v.code)}</b>로 언제든 다시 들어와 이어할 수 있어요</p>
        <div class="pl-code-big is-small">${String(v.code || "").split("").map((c) => `<span>${esc(c)}</span>`).join("")}</div>
        ${pin ? `<p class="pl-paused-pin">다른 폰에서 이어할 땐 내 이름과 PIN <b>${esc(pin)}</b>이 필요해요</p>` : ""}
        <p class="pl-paused-by">${esc(by)} ${esc(relTime(v.paused.at))}에 저장했어요</p>
        <div class="pl-paused-btns">
          ${amHost ? btn("resume", `${icon("play")}<span>다시 시작하기</span>`, { cls: "pl-btn-cta pl-btn-lg" }) : `<p class="pl-muted">방장이 다시 시작하면 바로 이어서 해요</p>`}
          <div class="pl-row2">${btn("share", `${icon("link")}<span>코드 보내기</span>`, { cls: "pl-btn-white" })}${btn("home", `${icon("home")}<span>처음 화면으로</span>`, { cls: "pl-btn-white" })}</div>
        </div>
        <p class="pl-paused-verse">“수고하고 무거운 짐 진 자들아 다 내게로 오라 내가 너희를 쉬게 하리라” <small>마 11:28</small></p>
      </div></div>`;
  }

  // =====================================================================
  // END
  // =====================================================================
  function showEnd(v) {
    const host = document.getElementById("pl-end");
    if (!host || !v.result) return;
    const r = v.result;
    const key = v.code + ":" + (r.winnerId || "") + ":" + (r.reason || "") + ":" + maxEventId(v);
    const fresh = key !== S.endKey;
    if (fresh) { S.endKey = key; S.endHidden = false; }
    const win = P(r.winnerId) || (r.ranking && r.ranking[0] ? P(r.ranking[0].id) : null);
    const amHost = v.hostId === S.meId;
    const rk = r.ranking || [];
    // podium: 2nd · 1st · 3rd
    const step = (x, place) => {
      if (!x) return `<div class="pl-pod pl-pod-${place} is-empty"></div>`;
      const p = P(x.id);
      return `<div class="pl-pod pl-pod-${place}${isMe(x.id) ? " is-me" : ""}" style="--pc:${p ? p.color : "#8a96ad"}">
        <div class="pl-pod-av">${p ? tokenImg(p.tokenKey) : ""}${place === 1 ? `<i class="pl-pod-crown">${icon("crown")}</i>` : ""}</div>
        <div class="pl-pod-name">${esc(p ? p.name : nameOf(x.id))}${isMe(x.id) ? " (나)" : ""}</div>
        <div class="pl-pod-w">${money(x.worth)}</div>
        <div class="pl-pod-block"><span>${place}</span></div></div>`;
    };
    const podium = `<div class="pl-podium" aria-hidden="true">${step(rk[1], 2)}${step(rk[0], 1)}${step(rk[2], 3)}</div>`;
    const ranking = rk.map((x, k) => {
      const p = P(x.id);
      return `<li class="pl-rank-row${k === 0 ? " is-win" : ""}${isMe(x.id) ? " is-me" : ""}" style="--pc:${p ? p.color : "#8a96ad"}"><span class="pl-rank-n">${k + 1}</span>${avatar(p)}<span class="pl-rank-name">${esc(p ? p.name : nameOf(x.id))}${isMe(x.id) ? " (나)" : ""}${p && p.bankrupt ? ` <small>${isEndless(v) ? "나감" : "파산"}</small>` : ""}</span><span class="pl-rank-w"><b>${fmt(x.worth)}${cur()}</b><small>현금 ${fmt(x.cash)}</small></span></li>`;
    }).join("");
    host.innerHTML = S.endHidden ? `<button type="button" class="pl-end-reopen pl-btn pl-btn-cta" data-act="endShow"><span class="pl-btn-in">${icon("crown")}<span>결과 보기</span></span></button>` : `
      <div class="pl-end" role="dialog" aria-modal="true" aria-labelledby="pl-end-title">
        <div class="pl-end-card">
          <div class="pl-end-kicker">${esc((T().endText || {})[r.reason] || "게임이 끝났어요")}</div>
          <h2 class="pl-end-title" id="pl-end-title">${win ? (isMe(win.id) ? "축하해요! 내가 이겼어요" : `${esc(win.name)}님의 승리!`) : "순례가 끝났어요"}</h2>
          ${podium}
          <ol class="pl-rank" aria-label="순위">${ranking}</ol>
          <p class="pl-end-verse">“내가 선한 싸움을 싸우고 나의 달려갈 길을 마치고 믿음을 지켰으니” <small>딤후 4:7</small></p>
          <div class="pl-end-btns">
            ${amHost ? btn("restart", esc(terms().restart || "다시 하기"), { cls: "pl-btn-cta pl-btn-lg" }) : `<p class="pl-muted">방장이 다시 하기를 누르면 대기실로 돌아가요</p>`}
            <div class="pl-row2">${btn("endHide", "판 다시 보기", { cls: "pl-btn-white" })}${btn("home", `${icon("home")}<span>처음 화면으로</span>`, { cls: "pl-btn-white" })}</div>
          </div>
        </div>
      </div>`;
    if (fresh) { const p = fx("confetti", 6000); if (p) p.then(() => {}); }
  }

  // =====================================================================
  // CLICK / INPUT HANDLERS
  // =====================================================================
  const api = (name, ...a) => {
    const f = S.api && S.api[name];
    if (typeof f !== "function") { toast("지금은 할 수 없어요"); return Promise.resolve({ ok: false }); }
    return Promise.resolve(f(...a));
  };
  const ACT = {
    noop() {},
    homeToken(a) {
      S.homeToken = a;
      ls.set(LSK.token, a);
      const g = document.getElementById("pl-home-tokens");
      if (g) g.innerHTML = homeTokensHTML();
    },
    create() { const n = homeName(); if (n) run("create", () => api("create", n, S.homeToken)); },
    join() {
      const n = homeName();
      if (!n) return;
      const c = (document.getElementById("pl-code") || {}).value || "";
      if (c.length !== 5) { toast("방 코드 다섯 글자를 넣어 주세요"); const e = document.getElementById("pl-code"); if (e) e.focus(); return; }
      const pinEl = document.getElementById("pl-pin");
      const pin = pinEl && !pinEl.closest("[hidden]") ? pinEl.value.trim() : "";
      if (pin && !/^\d{4}$/.test(pin)) { toast("PIN은 숫자 4자리예요"); pinEl.focus(); return; }
      run("join", () => (pin ? api("join", c.toUpperCase(), n, S.homeToken, pin) : api("join", c.toUpperCase(), n, S.homeToken)));
    },
    resumeLast() { run("resumeLast", () => api("resume")); },
    pinReveal() {
      const row = document.getElementById("pl-pin-row");
      const link = document.getElementById("pl-pin-link");
      if (!row) return;
      row.hidden = !row.hidden;
      if (link) link.textContent = row.hidden ? "다른 폰에서 하던 게임이 있나요? PIN으로 이어하기" : "PIN 없이 참가하기";
      if (!row.hidden) setTimeout(() => { const i = document.getElementById("pl-pin"); if (i) i.focus(); }, 50);
    },
    resumeGame(code) {
      const g = (S.saved || []).find((x) => x.code === code) || { code, name: ls.get(LSK.name, "") };
      run("resumeGame:" + code, async () => {
        const r = await api("resumeGame", code);
        if (r && r.ok === false && r.error && /PIN|핀|기기|폰|번호|토큰|token|device/i.test(r.error)) pinPrompt(code, g.name, r.error);
        else if (r && r.ok === false) loadSaved();
        return r;
      });
    },
    pinJoin(a) {
      const k = String(a).indexOf(":");
      const code = k >= 0 ? a.slice(0, k) : a, name = k >= 0 ? a.slice(k + 1) : ls.get(LSK.name, "");
      const inp = document.getElementById("pl-pin-m");
      const pin = inp ? inp.value.trim() : "";
      if (!/^\d{4}$/.test(pin)) { toast("PIN 숫자 4자리를 적어 주세요"); if (inp) inp.focus(); return; }
      run("pinJoin:" + a, async () => {
        const r = await api("join", code, name, S.homeToken, pin);
        if (r && r.ok !== false) closeModal(true);
        else if (inp) { inp.value = ""; inp.focus(); }
        return r;
      });
    },
    addBot() { run("addBot", () => api("addBot")); },
    autoMe(a) {
      const on = a === "1";
      S.selfToast = "auto";
      sheetClose();
      run("autoMe", () => api("setAuto", on)).then((r) => { if (r && r.ok !== false) toast(on ? "자동 진행을 켰어요. AI가 대신 진행해요 🤖" : "자동 진행을 껐어요. 이제 직접 해요"); });
    },
    autoFor(a) {
      const [id, v] = String(a).split(":");
      sheetClose();
      run("autoFor:" + a, () => api("setAuto", v === "1", id));
    },
    async pause() {
      if (!(await confirmBox("게임을 저장하고 멈출까요?", "모두의 화면이 멈추고, 방 코드로 언제든 다시 들어와 이어할 수 있어요.", "저장하기"))) return;
      sheetClose();
      S.selfToast = "pause";
      run("pause", () => api("pause"));
    },
    resume() { sheetClose(); S.selfToast = "resume"; run("resume", () => api("resume")).then(() => { S.pausedKey = ""; if (S.view) showPaused(S.view); }); },
    feeOpen(a) { openFee(a); },
    feeLift(a) { run("feeLift:" + a, () => api("mortgageFee", Number(a), true)); },
    feeKeep(a) { run("feeKeep:" + a, () => api("mortgageFee", Number(a), false)); },
    async forgive() {
      const d = S.view && S.view.debt;
      if (!d) return;
      if (await confirmBox("은혜의 탕감을 받을까요?", `건물을 모두 팔고 땅을 모두 저당 잡혀 가진 것을 ${d.toId ? nameOf(d.toId) + "님에게" : "은행에"} 드려요. 모자란 만큼은 은행이 대신 갚아 줘요. 땅은 그대로 내 것으로 남고 게임은 계속돼요.`, "탕감 받기")) run("forgive", () => api("forgive"));
    },
    // view controls: 3D ↔ flat, follow ↔ whole board ("zoom" kept as an alias for old links/tests)
    tilt() {
      S.flat = !S.flat;
      ls.set(LSK.flat, S.flat ? "1" : "0");
      setTiltVar();
      renderViewBtns();
      applyCam(false);
      refreshSheet();
    },
    camToggle() { setCamMode(S.cam.mode === "follow" ? "all" : "follow"); refreshSheet(); },
    zoom() { ACT.camToggle(); },
    rules() { sheetOpen("rules"); },
    share() { shareRoom(); },
    async copyCode() { const v = S.view; if (v) toast((await copyText(v.code)) ? `방 코드 ${v.code}를 복사했어요` : v.code); },
    pickToken(a) { run("pickToken:" + a, () => api("pickToken", a)); },
    ready() { const me = P(S.meId); run("ready", () => api("ready", !(me && me.ready))); },
    start() { run("start", () => api("start")); },
    async kick(a) {
      const p = P(a);
      if (!p) return;
      const inGame = S.view && S.view.phase === "playing";
      const msg = !inGame ? (p.isBot ? "AI 순례자를 빼요." : "대기실에서 내보내요. 다시 코드로 들어올 수 있어요.")
        : isEndless() ? "그 사람의 땅은 은행으로 돌아가고 순서에서 빠져요."
        : S.view.settings && S.view.settings.auction ? "게임 중에 내보내면 그 사람은 파산 처리되고 땅은 차례로 경매에 올라가요." : "게임 중에 내보내면 그 사람은 파산 처리되고 땅은 은행으로 돌아가요.";
      if (await confirmBox(`${p.name}님을 ${p.isBot && !inGame ? "뺄까요?" : "내보낼까요?"}`, msg, p.isBot && !inGame ? "빼기" : "내보내기", true)) {
        sheetClose();
        run("kick:" + a, () => api("kick", a));
      }
    },
    async leave() {
      const v = S.view;
      if (v && v.phase === "playing") {
        if (!(await confirmBox("게임에서 나갈까요?", "이 기기에서 방을 떠나요. 처음 화면의 ‘이어하기’로 다시 들어오거나, 다른 폰에서는 메뉴의 PIN으로 이어할 수 있어요.", "나가기", true))) return;
      }
      sheetClose();
      run("leave", () => api("leave"));
    },
    home() { sheetClose(); run("home", () => api("home")); },
    setting(a, el) {
      const raw = el.dataset.val;
      const val = a === "roundLimit" ? Number(raw) : a === "mode" ? raw : raw === "1";
      if (a === "mode" && S.view && S.view.settings && S.view.settings.mode === raw) return;
      run("setting", () => api("settings", { [a]: val }));
    },
    money(a) {
      const v = S.view;
      if (!v) return;
      const n = Math.min(3000, Math.max(1000, (v.settings.startMoney || 1600) + Number(a)));
      run("money:" + a, () => api("settings", { startMoney: n }));
    },
    sq(a) { sheetOpen("square", Number(a)); },
    deckInfo(a) { sheetOpen("deck", a); },
    player(a) { sheetOpen("player", a); },
    roll() { run("roll", () => api("roll")); },
    buy() { run("buy", () => api("buy")); },
    decline() { run("decline", () => api("decline")); },
    bid(a) { run("bid:" + a, () => api("bid", Number(a))); },
    bidCustom() {
      const inp = S.panelEl && S.panelEl.querySelector('[data-keep="bid"]');
      const n = Math.floor(Number(inp && inp.value));
      const a = S.view && S.view.auction;
      if (!n || !a) { toast("입찰 금액을 적어 주세요"); return; }
      const min = Math.max(10, (a.highBid || 0) + 1);
      if (n < min) { toast(`${fmt(min)} 이상 불러 주세요`); return; }
      run("bidCustom", () => api("bid", n)).then((r) => { if (r && r.ok && inp) inp.value = ""; });
    },
    passBid() { run("passBid", () => api("passBid")); },
    payFine() { run("payFine", () => api("payFine")); },
    useCard() { run("useCard", () => api("useCard")); },
    payDebt() { run("payDebt", () => api("payDebt")); },
    async bankrupt() {
      const d = S.view && S.view.debt;
      const auc = S.view && S.view.settings && S.view.settings.auction;
      if (await confirmBox("정말 파산할까요?", d && d.toId ? `가진 달란트와 땅이 모두 ${nameOf(d.toId)}님에게 넘어가고 게임에서 빠지게 돼요. 되돌릴 수 없어요.` : `가진 땅은 ${auc ? "하나씩 경매에 올라가고" : "모두 은행으로 돌아가고"} 게임에서 빠지게 돼요. 되돌릴 수 없어요.`, "파산 선언", true)) run("bankrupt", () => api("bankrupt"));
    },
    endTurn() { run("endTurn", () => api("endTurn")); },
    skipTurn() { run("skipTurn", () => api("skipTurn")); },
    build(a) { run("build:" + a, () => api("build", Number(a))); },
    sell(a) { run("sell:" + a, () => api("sell", Number(a))); },
    mortgage(a) { run("mortgage:" + a, () => api("mortgage", Number(a))); },
    unmortgage(a) { run("unmortgage:" + a, () => api("unmortgage", Number(a))); },
    assets() { sheetOpen("assets"); },
    trade() { sheetOpen("trade"); },
    tradeWith(a) {
      if (!S.tradeDraft || S.tradeDraft.toId !== a) S.tradeDraft = { toId: a, give: { squares: [], money: 0, cards: 0 }, get: { squares: [], money: 0, cards: 0 } };
      if (!S.sheet || S.sheet.kind !== "trade") sheetOpen("trade"); else refreshSheet();
    },
    tradeFor(a) {
      const i = Number(a);
      const st = S.view && S.view.squares[i];
      if (!st) return;
      ACT.tradeWith(st.ownerId);
      if (!S.tradeDraft.get.squares.includes(i)) S.tradeDraft.get.squares.push(i);
      refreshSheet();
    },
    tradeSq(a) {
      const d = S.tradeDraft;
      if (!d) return;
      const [side, k] = a.split(":");
      const i = Number(k);
      const arr = d[side].squares;
      const at = arr.indexOf(i);
      if (at >= 0) arr.splice(at, 1); else arr.push(i);
      refreshSheet();
    },
    tradeCards(a) {
      const d = S.tradeDraft;
      if (!d) return;
      const [side, delta] = a.split(":");
      const owner = side === "give" ? P(S.meId) : P(d.toId);
      d[side].cards = Math.max(0, Math.min(owner ? owner.freeCards || 0 : 0, (d[side].cards || 0) + Number(delta)));
      refreshSheet();
    },
    sendTrade() {
      const d = S.tradeDraft;
      if (!d) return;
      const clean = (b) => ({ squares: b.squares.slice(), money: Math.max(0, Math.floor(b.money || 0)), cards: b.cards || 0 });
      const me = P(S.meId), them = P(d.toId);
      if (me && d.give.money > me.cash) { toast("내 달란트보다 많이 줄 수 없어요"); return; }
      if (them && d.get.money > them.cash) { toast(`${them.name}님의 달란트보다 많이 받을 수 없어요`); return; }
      run("sendTrade", () => api("proposeTrade", d.toId, clean(d.give), clean(d.get))).then((r) => {
        if (r && r.ok) { toast("거래 제안을 보냈어요"); S.tradeDraft = null; refreshSheet(); }
      });
    },
    respondTrade(a) {
      const [id, acc] = String(a).split(":");
      run("respondTrade:" + a, () => api("respondTrade", id, acc === "1")).then((r) => {
        if (r && r.ok && S.modal && S.modal.tradeId === id) closeModal();
      });
    },
    cancelTrade(a) { run("cancelTrade:" + a, () => api("cancelTrade", a)); },
    emotes() { openEmotes(); },
    closePop() { closePop(); },
    emote(a) {
      closePop();
      showBubble(S.meId, a);
      S.emoteSeen[S.meId] = Math.max(S.emoteSeen[S.meId] || 0, (S.api.serverTime ? S.api.serverTime() : Date.now()) + 1500);
      api("emote", a);
    },
    log() { sheetOpen("log"); },
    menu() { sheetOpen("menu"); },
    sound() {
      S.sound = !S.sound;
      ls.set(LSK.sound, S.sound ? "1" : "0");
      const f = fxFn("setSound");
      if (f) try { f(S.sound); } catch (e) { /* ignore */ }
      if (S.sound) { const s = fxFn("sound"); if (s) try { s("coin"); } catch (e) { /* ignore */ } }
      toast(S.sound ? "소리를 켰어요" : "소리를 껐어요");
      refreshSheet();
    },
    async endGame() {
      if (await confirmBox("게임을 지금 끝낼까요?", "지금의 총자산으로 순위를 정해요.", "게임 끝내기", true)) { sheetClose(); run("endGame", () => api("endGame")); }
    },
    claimHost() { sheetClose(); run("claimHost", () => api("claimHost")); },
    restart() { run("restart", () => api("restart")); },
    endHide() { S.endHidden = true; if (S.view) showEnd(S.view); },
    endShow() { S.endHidden = false; if (S.view) showEnd(S.view); },
    closeSheet() { sheetClose(); },
    modalOk() { closeModal(true); },
    modalCancel() { closeModal(false); },
  };
  const INPUT = {
    code(el) {
      const v = el.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
      if (v !== el.value) el.value = v;
    },
    pin(el) {
      const v = el.value.replace(/\D/g, "").slice(0, 4);
      if (v !== el.value) el.value = v;
    },
    tradeMoney(el) {
      const d = S.tradeDraft;
      if (!d) return;
      d[el.dataset.side].money = Math.max(0, Math.floor(Number(el.value) || 0));
      const sb = S.sheetWrap && S.sheetWrap.querySelector('[data-act="sendTrade"]');
      if (sb) {
        const empty = !d.give.squares.length && !d.get.squares.length && !d.give.money && !d.get.money && !d.give.cards && !d.get.cards;
        sb.classList.toggle("is-off", empty);
        if (empty) sb.dataset.why = "주고받을 것을 골라 주세요"; else delete sb.dataset.why;
      }
    },
  };
  function onClick(e) {
    const t = e.target.closest("[data-act]");
    if (!t || !S.root.contains(t)) return;
    const act = t.dataset.act;
    // a drag or pinch on the board is not a tap on a tile
    if (S.dragEndAt && Date.now() - S.dragEndAt < 350 && S.viewEl && S.viewEl.contains(t)) { e.preventDefault(); return; }
    if (t.dataset.why) { e.preventDefault(); toast(t.dataset.why); t.classList.remove("nope"); void t.offsetWidth; t.classList.add("nope"); return; }
    const f = ACT[act];
    if (!f) return;
    e.preventDefault();
    if (S.busy && t.dataset.bk && !["closeSheet", "modalOk", "modalCancel", "sq", "player", "closePop", "zoom", "tilt", "camToggle"].includes(act)) return;
    try { f(t.dataset.arg, t, e); } catch (err) { console.warn(err); }
  }
  function onKey(e) {
    if (e.key === "Escape") { if (S.modal) closeModal(false); else if (S.root.querySelector(".pl-pop")) closePop(); else sheetClose(); return; }
    // tiles and the room code are role="button" elements: Enter / Space activate them like buttons
    const rb = e.target && e.target.getAttribute && e.target.getAttribute("role") === "button" && e.target.tagName !== "BUTTON" ? e.target : null;
    if (rb && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); rb.click(); return; }
    if (e.key === "Enter" && e.target && e.target.id === "pl-code") ACT.join();
    if (e.key === "Enter" && e.target && e.target.id === "pl-name") { const c = document.getElementById("pl-code"); if (c && c.value.length === 5) ACT.join(); else e.target.blur(); }
    if (e.key === "Enter" && e.target && e.target.dataset && e.target.dataset.keep === "bid") ACT.bidCustom();
    if (e.key === "Enter" && e.target && e.target.id === "pl-pin-m") { const b = S.root.querySelector('[data-act="pinJoin"]'); if (b) ACT.pinJoin(b.dataset.arg); }
    if (e.key === "Enter" && e.target && e.target.id === "pl-pin") ACT.join();
  }

  // =====================================================================
  // PUBLIC
  // =====================================================================
  // does a bot (or auto-played seat) have to act now? (turn, auction, debt, mortgage-fee choice, trade answer)
  function botMustAct(v) {
    if (!v || v.phase !== "playing" || v.paused) return false;
    const auto = (id) => isAuto((v.players || []).find((p) => p.id === id));
    if (v.debt) return auto(v.debt.playerId);
    if ((v.mortgageFees || []).some((f) => auto(f.playerId))) return true;
    if (v.auction) return (v.players || []).some((p) => isAuto(p) && !(v.auction.passed || []).includes(p.id) && v.auction.highBidderId !== p.id);
    if ((v.trades || []).some((t) => auto(t.toId))) return true;
    return !!(v.turn && auto(v.turn.playerId));
  }
  function resetRoom() {
    S.queue = [];
    S.playing = false;
    S.lastSeen = -1;
    S.disp = { pos: {}, cash: {}, squares: {}, pot: 0, turnId: null, jail: {}, out: {} };
    S.log = [];
    S.emoteSeen = {};
    S.tradeSeen = new Set();
    S.tradeDraft = null;
    S.endKey = "";
    S.lastTurnChip = null;
    S.feeSeen = new Set();
    S.landed = null;
    S.pausedKey = "";
    camStop();
    if (S.root) S.root.classList.remove("pl-is-paused");
    if (S.root) S.root.classList.remove("pl-animating");
  }
  function render(view, opts) {
    if (!S.root) return;
    opts = opts || {};
    if (!view) {
      if (opts.code != null) S.homeCode = String(opts.code || "").toUpperCase();
      const wasRoom = S.view && S.view.code;
      S.view = null;
      S.roomKey = null;
      resetRoom();
      closeModal();
      sheetClose();
      closePop();
      if (S.screen !== "home" || opts.code != null || wasRoom) showHome(S.homeCode);
      return;
    }
    const roomKey = view.code + ":" + view.meId;
    const fresh = roomKey !== S.roomKey;
    if (fresh) {
      resetRoom();
      S.roomKey = roomKey;
      S.lastSeen = maxEventId(view);
      S.view = view;
      S.meId = view.meId;
      (view.players || []).forEach((p) => { S.names[p.id] = p.name; });
      // fill the log with what already happened (no replay)
      (view.events || []).slice().sort((a, b) => a.id - b.id).forEach((e) => addLog(e));
      checkEmotes(view, true);
      S.homeCode = view.code;
    }
    (view.players || []).forEach((p) => { S.names[p.id] = p.name; });
    S.view = view;
    S.meId = view.meId;

    if (view.phase === "lobby") {
      S.queue = [];
      S.playing = false;
      // small toasts for lobby news (AI joined, someone came back on another phone)
      if (!fresh && S.screen === "lobby") (view.events || []).filter((e) => e.id > S.lastSeen && ["addBot", "rejoin"].includes(e.type)).forEach((e) => { addLog(e); toastEv(e); });
      S.lastSeen = Math.max(-1, maxEventId(view));
      showLobby(view);
      if (S.sheet && S.sheet.kind !== "rules") sheetClose();
      return;
    }
    // playing or ended
    if (S.screen !== "game") {
      buildGame();
      S.disp = { pos: {}, cash: {}, squares: {}, pot: 0, turnId: null, jail: {}, out: {} };
      if (!fresh && maxEventId(view) > S.lastSeen) {
        // the game just started from the lobby: begin from the starting spots, then animate
        (view.players || []).forEach((p) => { S.disp.pos[p.id] = 0; S.disp.cash[p.id] = (view.settings && view.settings.startMoney) || p.cash; });
      }
      if (!Object.keys(S.disp.pos).length) applyBoardState(view);
      else { updateStrip(); renderSquares(); layoutTokens(true); updateCenter(); }
    }
    if (maxEventId(view) < S.lastSeen) S.lastSeen = maxEventId(view);
    enqueue(view);
    checkEmotes(view, false);
    updateHeader();
    updatePanel();
    if (!view.paused || !S.playing) showPaused(view);
    if (!S.playing) {
      if (S.queue.length) pump();
      else finishQueue();
    } else {
      refreshSheet();
    }
  }
  function init(root, apiObj, THEME, GUIDE) {
    S.root = root;
    S.api = apiObj || {};
    S.T = THEME || window.THEME || {};
    S.G = GUIDE || window.GUIDE || null;
    root.classList.add("pl-root");
    // sky + clouds (clouds.svg from the ART agent; CSS clouds when it is missing)
    root.innerHTML = `<div class="pl-bg" aria-hidden="true"><img class="pl-clouds" src="${ASSET}clouds.svg" alt="" draggable="false" onerror="this.parentNode.classList.add('no-art');this.remove()"></div><div class="pl-stage-host"></div>`;
    S.stage = root.querySelector(".pl-stage-host");
    S.sound = ls.get(LSK.sound, "0") === "1";
    S.flat = ls.get(LSK.flat, "0") === "1";
    S.cam.base = S.cam.mode = ls.get(LSK.cam, "follow") === "all" ? "all" : "follow";
    const f = fxFn("setSound");
    if (f) try { f(S.sound); } catch (e) { /* ignore */ }
    if (!S._bound) {
      S._bound = true;
      root.addEventListener("click", onClick);
      root.addEventListener("input", (e) => { const t = e.target; if (t && t.dataset && t.dataset.input && INPUT[t.dataset.input]) INPUT[t.dataset.input](t); });
      document.addEventListener("keydown", onKey);
      let rz = 0;
      window.addEventListener("resize", () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (S.screen === "game") applyCam(true); }); });
      // the dock grows and shrinks with the panel: keep the token centred in the free area
      if (typeof ResizeObserver === "function") {
        S.ro = new ResizeObserver(() => { if (S.screen === "game") camSoon(); });
      }
      setInterval(tick, 250);
      // bots act on the server whenever anyone polls: poll faster while a bot/auto player must act
      setInterval(() => {
        const f = S.api && S.api.refreshFast;
        if (typeof f !== "function" || document.hidden || !botMustAct(S.view)) return;
        try { Promise.resolve(f()).catch(() => {}); } catch (e) { /* ignore */ }
      }, 1000);
    }
  }

  window.UI = { init, render, toast };
})();
