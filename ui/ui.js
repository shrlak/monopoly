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
  const LSK = { name: "pl.ui.name", token: "pl.ui.token", sound: "pl.sound" };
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
  function tileImg(sq, i) {
    let key;
    if (sq.type === "card") key = sq.deck === "word" ? "word" : "grace";
    else if (sq.type === "utility") return imgTag(`${ASSET}tiles/${i === 30 ? "utility-pool" : "utility-well"}.svg`, i === 30 ? "🌊" : "💧", "pl-tile-img");
    else key = sq.type;
    const t = TILE[key];
    return t ? imgTag(`${ASSET}tiles/${t[0]}.svg`, t[1], "pl-tile-img") : "";
  }
  const sqColor = (i) => {
    const q = SQ(i), g = q.group && GRP(q.group);
    if (g) return g.color;
    if (q.type === "road") return "#8a7558";
    if (q.type === "utility") return "#3f8fb0";
    return "#c9a85a";
  };
  const typeLabel = (q) => ({ road: "길", utility: "우물과 못", card: "카드", tax: "헌금", start: "출발", wilderness: "모서리", sabbath: "모서리", whale: "모서리" }[q.type] || "");
  const buyable = (i) => ["property", "road", "utility"].includes(SQ(i).type);
  function gridPos(i) {
    if (i === 0) return [10, 10];
    if (i < 9) return [10, 10 - i];
    if (i === 9) return [10, 1];
    if (i < 18) return [19 - i, 1];
    if (i === 18) return [1, 1];
    if (i < 27) return [1, i - 17];
    if (i === 27) return [1, 10];
    return [i - 26, 10];
  }
  const sideOf = (i) => (i % 9 === 0 ? "corner" : i < 9 ? "bottom" : i < 18 ? "left" : i < 27 ? "top" : "right");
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
  };
  const T = () => S.T || {};
  const terms = () => (T().terms || {});
  const P = (id) => (S.view && S.view.players || []).find((p) => p.id === id) || null;
  const nameOf = (id) => { const p = P(id); return p ? p.name : S.names[id] || "누군가"; };
  const colorOf = (id) => { const p = P(id); return p ? p.color : "#999"; };
  const isMe = (id) => id && id === S.meId;
  const sqName = (i) => SQ(i).name;
  const cur = () => (BD().CURRENCY || {}).short || "T";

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
        root: S.root,
        boardEl: S.boardEl,
        squareRect: (i) => (S.sqEls[i] ? S.sqEls[i].getBoundingClientRect() : new DOMRect()),
        tokenEl: (pid) => S.tokenEls[pid] || null,
        cashEl: (pid) => S.cashEls[pid] || null,
        potEl: () => S.potEl,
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
        <div class="pl-modal-btns">${btn("modalCancel", "취소", { cls: "pl-btn-ghost" })}${btn("modalOk", esc(okLabel || "확인"), { cls: danger ? "pl-btn-danger" : "pl-btn-gold" })}</div>`, { resolve });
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
      w.innerHTML = `<div class="pl-sheet-back" data-act="closeSheet"></div><div class="pl-sheet" role="dialog" aria-modal="true"><div class="pl-sheet-grip" data-act="closeSheet"></div><button type="button" class="pl-sheet-x" data-act="closeSheet" aria-label="닫기">✕</button><div class="pl-sheet-body"></div></div>`;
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
    const last = S.api && typeof S.api.lastSession === "function" ? safe(() => S.api.lastSession()) : null;
    S.stage.innerHTML = `
    <div class="pl-screen pl-home">
      <div class="pl-home-glow"></div>
      <div class="pl-home-hero">
        <div class="pl-logo-wrap">${imgLogo()}</div>
        <p class="pl-home-sub">${esc(T().subtitle || "")}</p>
      </div>
      <div class="pl-card pl-home-card">
        <label class="pl-label" for="pl-name">내 이름</label>
        <input class="pl-input" id="pl-name" data-keep="name" maxlength="12" placeholder="이름을 적어 주세요" autocomplete="nickname" enterkeyhint="done" value="${esc(name)}">
        <div class="pl-label">함께 걸을 말</div>
        <div class="pl-token-grid" id="pl-home-tokens">${homeTokensHTML()}</div>
        ${btn("create", "새 방 만들기", { cls: "pl-btn-gold pl-btn-lg" })}
        <div class="pl-or"><span>또는 방 코드로 참가</span></div>
        <div class="pl-join-row">
          <input class="pl-input pl-code-input" id="pl-code" data-input="code" maxlength="5" placeholder="ABCDE" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="go" value="${esc(code || "")}" aria-label="방 코드">
          ${btn("join", "참가하기", { cls: "pl-btn-night" })}
        </div>
      </div>
      <div class="pl-home-links">
        ${btn("rules", "📖 게임 방법 보기", { cls: "pl-btn-link" })}
        ${last && last.code ? btn("resume", `↩︎ ${esc(last.code)} 방으로 돌아가기`, { cls: "pl-btn-link" }) : ""}
      </div>
      <p class="pl-home-foot">${esc(T().tagline || "")}</p>
    </div>`;
    if (code) setTimeout(() => { const n = document.getElementById("pl-name"); if (n && !n.value) n.focus(); }, 300);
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
    const nonHostReady = players.filter((p) => p.id !== v.hostId).every((p) => p.ready);
    const startWhy = players.length < 2 ? "2명 이상 모여야 시작할 수 있어요" : !nonHostReady ? "모두 준비를 마쳐야 시작할 수 있어요" : null;
    const rows = players.map((p) => `
      <div class="pl-lp${p.online === false ? " is-off" : ""}${p.id === v.meId ? " is-me" : ""}" style="--pc:${p.color}">
        <div class="pl-av">${tokenImg(p.tokenKey)}<i class="pl-dot"></i></div>
        <div class="pl-lp-main"><div class="pl-lp-name">${esc(p.name)}${p.id === v.meId ? " <em>나</em>" : ""}${p.isHost || p.id === v.hostId ? ' <span class="pl-crown" title="방장">👑</span>' : ""}</div>
          <div class="pl-lp-sub">${esc((toks[p.tokenKey] || {}).name || "")}${p.online === false ? " · 연결 끊김" : ""}</div></div>
        <div class="pl-lp-state">${p.id === v.hostId ? '<span class="pl-tag gold">방장</span>' : p.ready ? '<span class="pl-tag green">준비 완료</span>' : '<span class="pl-tag">준비 중</span>'}</div>
        ${amHost && p.id !== v.meId ? btn("kick", "내보내기", { arg: p.id, cls: "pl-btn-xs pl-btn-ghost" }) : ""}
      </div>`).join("");
    const empty = Array.from({ length: Math.max(0, Math.min(maxP, Math.max(4, players.length + 1)) - players.length) }, () =>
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
      const def = { auction: true, pot: false, evenBuild: true };
      const on = set[key] == null ? def[key] : !!set[key];
      return `<div class="pl-set-row"><div class="pl-set-l"><b>${label}</b><small>${sub}</small></div>
        ${amHost ? `<button type="button" class="pl-switch${on ? " is-on" : ""}" data-act="setting" data-arg="${key}" data-val="${on ? "0" : "1"}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"><i></i></button>` : `<span class="pl-tag${on ? " green" : ""}">${on ? "켜짐" : "꺼짐"}</span>`}</div>`;
    };
    const settings = `
      <div class="pl-set-row"><div class="pl-set-l"><b>시작 달란트</b><small>모두 같은 금액으로 출발해요</small></div>
        ${amHost ? `<div class="pl-stepper">${btn("money", "−", { arg: -100, cls: "pl-btn-xs pl-btn-ghost" })}<span class="pl-step-val">${fmt(set.startMoney || 1600)}</span>${btn("money", "+", { arg: 100, cls: "pl-btn-xs pl-btn-ghost" })}</div>` : `<span class="pl-set-v">${fmt(set.startMoney || 1600)} ${cur()}</span>`}</div>
      <div class="pl-set-row col"><div class="pl-set-l"><b>라운드 제한</b><small>정한 라운드가 끝나면 총자산으로 순위를 정해요</small></div>
        <div class="pl-seg">${rl.map((n) => amHost ? `<button type="button" class="pl-seg-b${(set.roundLimit || 0) === n ? " is-on" : ""}" data-act="setting" data-arg="roundLimit" data-val="${n}">${n ? n : "없음"}</button>` : `<span class="pl-seg-b${(set.roundLimit || 0) === n ? " is-on" : ""}">${n ? n : "없음"}</span>`).join("")}</div></div>
      ${toggle("auction", "경매", "아무도 사지 않은 땅은 바로 경매에 올려요")}
      ${toggle("pot", "구제함", "세금과 헌금을 모아 두었다가 안식일에 멈춘 사람이 받아요")}
      ${toggle("evenBuild", "고르게 짓기", "같은 색 땅에는 건물을 한 채씩 고르게 지어요")}`;
    return `
      <header class="pl-lob-hdr">
        ${btn("leave", "← 나가기", { cls: "pl-btn-link" })}
        <span class="pl-lob-title">대기실</span>
        ${btn("rules", "📖", { cls: "pl-btn-icon", title: "게임 방법" })}
      </header>
      <section class="pl-card pl-code-card">
        <div class="pl-code-label">방 코드</div>
        <div class="pl-code-big" data-act="copyCode" title="눌러서 복사">${String(v.code || "").split("").map((c) => `<span>${esc(c)}</span>`).join("")}</div>
        <div class="pl-code-btns">${btn("share", "🔗 초대 링크 보내기", { cls: "pl-btn-gold" })}${btn("copyCode", "코드 복사", { cls: "pl-btn-ghost" })}</div>
        <p class="pl-code-hint">친구에게 코드나 링크를 보내 주세요 · ${players.length}/${maxP}명</p>
      </section>
      <section class="pl-card"><h3 class="pl-h3">순례자들</h3><div class="pl-lp-list">${rows}${empty}</div></section>
      <section class="pl-card"><h3 class="pl-h3">내 말 고르기</h3><div class="pl-token-grid">${tokGrid}</div></section>
      <section class="pl-card"><h3 class="pl-h3">게임 설정 ${amHost ? '<small>방장만 바꿀 수 있어요</small>' : '<small>방장이 정해요</small>'}</h3>${settings}</section>
      <div class="pl-lob-foot">
        ${amHost ? btn("start", "🎲 " + esc(terms().start || "게임 시작"), { cls: "pl-btn-gold pl-btn-lg", why: startWhy })
          : btn("ready", me.ready ? "✓ " + esc(terms().ready || "준비 완료") + " <small>(누르면 취소)</small>" : esc(terms().notReady || "준비하기"), { cls: (me.ready ? "pl-btn-green" : "pl-btn-gold") + " pl-btn-lg" })}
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
    <div class="pl-screen pl-game">
      <header class="pl-hdr">
        ${btn("menu", "☰", { cls: "pl-btn-icon", title: "메뉴" })}
        <div class="pl-hdr-mid"><span class="pl-hdr-title">${esc(T().title || "약속의 땅")}</span><span class="pl-hdr-sub" id="pl-hdr-sub"></span></div>
        ${btn("sound", S.sound ? "🔊" : "🔇", { cls: "pl-btn-icon", title: "소리" })}
      </header>
      <div class="pl-strip" id="pl-strip"></div>
      <div class="pl-board-wrap"><div class="pl-board" id="pl-board"></div></div>
      <div class="pl-panel-wrap"><div class="pl-panel-host" id="pl-panel"></div></div>
      <nav class="pl-toolbar">
        <button type="button" class="pl-tool" data-act="assets"><span>💼</span><b>내 자산</b></button>
        <button type="button" class="pl-tool" data-act="trade"><span>🤝</span><b>거래</b><i class="pl-badge" id="pl-trade-badge" hidden></i></button>
        <button type="button" class="pl-tool" data-act="emotes"><span>🙏</span><b>마음 표현</b></button>
        <button type="button" class="pl-tool" data-act="log"><span>📜</span><b>기록</b></button>
      </nav>
      <div class="pl-end-host" id="pl-end"></div>
    </div>`;
    S.boardEl = document.getElementById("pl-board");
    S.stripEl = document.getElementById("pl-strip");
    S.panelEl = document.getElementById("pl-panel");
    S.stripKey = "";
    buildBoard();
    fxInit();
  }

  function buildBoard() {
    const b = S.boardEl;
    const sqs = BD().SQUARES || [];
    let html = "";
    sqs.forEach((q, i) => {
      const [r, c] = gridPos(i);
      const side = sideOf(i);
      const g = q.group && GRP(q.group);
      let inner = "";
      if (side === "corner") {
        inner = `<div class="pl-corner-art">${tileImg(q, i)}</div><div class="pl-corner-name">${esc(q.name)}</div>${q.type === "start" ? `<div class="pl-corner-sub">만나 +${(BD().RULES || {}).salary || 200}</div>` : ""}`;
      } else if (q.type === "property") {
        inner = `<div class="pl-band" style="--c:${g ? g.color : "#999"}"><div class="pl-bld"></div></div>
          <div class="pl-sq-body"><div class="pl-sq-name">${esc(q.name)}</div><div class="pl-sq-price">${fmt(q.price)}</div></div>`;
      } else if (q.type === "road" || q.type === "utility") {
        inner = `<div class="pl-sq-body pl-sq-iconic"><div class="pl-sq-icon">${tileImg(q, i)}</div><div class="pl-sq-name">${esc(q.name)}</div><div class="pl-sq-price">${fmt(q.price)}</div></div>`;
      } else if (q.type === "card") {
        inner = `<div class="pl-sq-body pl-sq-iconic"><div class="pl-sq-icon">${tileImg(q, i)}</div><div class="pl-sq-name">${esc(q.name)}</div></div>`;
      } else if (q.type === "tax") {
        inner = `<div class="pl-sq-body pl-sq-iconic"><div class="pl-sq-icon">${tileImg(q, i)}</div><div class="pl-sq-name">${esc(q.name)}</div><div class="pl-sq-price">−${fmt(q.amount)}</div></div>`;
      } else {
        inner = `<div class="pl-sq-body"><div class="pl-sq-name">${esc(q.name)}</div></div>`;
      }
      html += `<div class="pl-sq pl-${side} pl-t-${q.type}${q.deck ? " pl-d-" + q.deck : ""}" data-act="sq" data-arg="${i}" data-sq="${i}" style="grid-row:${r};grid-column:${c}" role="button" aria-label="${esc(q.name)}">${inner}<i class="pl-own"></i><i class="pl-mort">저당</i></div>`;
    });
    const decks = BD().DECKS || {};
    html += `
      <div class="pl-center" id="pl-center">
        <div class="pl-center-art" style="background-image:url('${ASSET}board-center.svg')"></div>
        <div class="pl-center-title">${esc(T().title || "약속의 땅")}</div>
        <div class="pl-deck pl-deck-grace" data-deck="grace" data-act="deckInfo" data-arg="grace">${imgTag(ASSET + "cards/grace-back.svg", "✨", "pl-deck-img")}<span>${esc((decks.grace || {}).name || "은혜 카드")}</span></div>
        <div class="pl-deck pl-deck-word" data-deck="word" data-act="deckInfo" data-arg="word">${imgTag(ASSET + "cards/word-back.svg", "📖", "pl-deck-img")}<span>${esc((decks.word || {}).name || "말씀 카드")}</span></div>
        <div class="pl-dice" id="pl-dice">${dieHTML(0)}${dieHTML(0)}</div>
        <div class="pl-pot" id="pl-pot" hidden>🫙 ${esc(terms().pot || "구제함")} <b>0</b>${cur()}</div>
        <div class="pl-caption" id="pl-caption" aria-live="polite"></div>
      </div>
      <div class="pl-tokens" id="pl-tokens"></div>`;
    b.innerHTML = html;
    S.sqEls = Array.from(b.querySelectorAll(".pl-sq"));
    S.potEl = b.querySelector("#pl-pot");
    S.tokenLayer = b.querySelector("#pl-tokens");
    S.tokenEls = {};
  }

  // ----- squares (from S.disp.squares) -----
  function renderSquare(i) {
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
      el.dataset.level = String(lv);
      const bld = el.querySelector(".pl-bld");
      if (bld) {
        bld.innerHTML = lv >= 5 ? imgTag(ASSET + "buildings/temple.svg", "⛪", "pl-b-temple")
          : Array.from({ length: lv }, () => imgTag(ASSET + "buildings/house.svg", "🏠", "pl-b-house")).join("");
      }
    }
  }
  function renderSquares() {
    for (let i = 0; i < S.sqEls.length; i++) renderSquare(i);
    const v = S.view;
    const target = v && (v.auction ? v.auction.square : v.pendingBuy ? v.pendingBuy.square : null);
    S.sqEls.forEach((el, i) => el.classList.toggle("is-target", target === i && !S.playing));
  }

  // ----- tokens (from S.disp.pos) -----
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
        el.innerHTML = `<span class="pl-token-ring"></span>${tokenImg(p.tokenKey, "pl-token-img")}<span class="pl-token-shadow"></span>`;
      }
    });
    Object.keys(S.tokenEls).forEach((id) => { if (!P(id)) { S.tokenEls[id].remove(); delete S.tokenEls[id]; } });
  }
  function layoutTokens(instant) {
    if (!S.boardEl || !S.sqEls.length) return;
    ensureTokens();
    const groups = {};
    (S.view.players || []).forEach((p) => {
      const el = S.tokenEls[p.id];
      if (!el) return;
      const out = S.disp.out[p.id];
      el.classList.toggle("is-out", !!out);
      if (out) return;
      const pos = S.disp.pos[p.id] != null ? S.disp.pos[p.id] : p.pos || 0;
      const jailed = !!S.disp.jail[p.id] && pos === 9;
      el.classList.toggle("is-jailed", jailed);
      el.classList.toggle("is-turn", p.id === S.disp.turnId);
      const key = pos + (jailed ? "j" : "");
      (groups[key] = groups[key] || []).push({ p, el, pos, jailed });
    });
    const ts = S.boardEl.clientWidth / 11 * 0.7;
    Object.values(groups).forEach((list) => {
      list.sort((a, b) => (a.p.id === S.disp.turnId) - (b.p.id === S.disp.turnId) || a.p.seat - b.p.seat);
      const n = list.length;
      list.forEach((t, k) => {
        const cell = S.sqEls[t.pos];
        if (!cell) return;
        let cx = cell.offsetLeft + cell.offsetWidth / 2, cy = cell.offsetTop + cell.offsetHeight / 2;
        if (t.pos === 9) { const d = cell.offsetWidth * 0.2; cx += t.jailed ? d : -d * 0.6; cy += t.jailed ? -d : d * 0.6; }
        const [dx, dy] = fan(n, k, ts, cell);
        if (instant) t.el.classList.add("no-trans");
        t.el.style.transform = "";
        t.el.style.left = Math.round(cx + dx - ts / 2) + "px";
        t.el.style.top = Math.round(cy + dy - ts / 2) + "px";
        t.el.style.width = t.el.style.height = Math.round(ts) + "px";
        t.el.style.zIndex = String(10 + k);
        if (instant) { void t.el.offsetWidth; t.el.classList.remove("no-trans"); }
      });
    });
  }
  function fan(n, k, ts, cell) {
    if (n <= 1) return [0, 0];
    const wide = cell.offsetWidth >= cell.offsetHeight;
    const cols = n <= 2 ? (wide ? 2 : 1) : n <= 4 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const r = Math.floor(k / cols), c = k % cols;
    const sx = Math.min(ts * 0.55, (cell.offsetWidth - ts) / Math.max(1, cols - 1) || ts * 0.4);
    const sy = Math.min(ts * 0.5, (cell.offsetHeight - ts * 0.6) / Math.max(1, rows - 1) || ts * 0.4);
    return [(c - (cols - 1) / 2) * Math.max(sx, ts * 0.32), (r - (rows - 1) / 2) * Math.max(sy, ts * 0.3)];
  }

  // ----- player strip -----
  function updateStrip() {
    const v = S.view;
    if (!v || !S.stripEl) return;
    const players = v.players || [];
    const key = players.map((p) => p.id + p.tokenKey + p.color).join("|");
    if (key !== S.stripKey) {
      S.stripKey = key;
      S.cashEls = {};
      S.stripEl.innerHTML = players.map((p) => `
        <button type="button" class="pl-pc" data-act="player" data-arg="${p.id}" data-pid="${p.id}" style="--pc:${p.color}">
          <span class="pl-pc-av">${tokenImg(p.tokenKey)}<i class="pl-dot"></i></span>
          <span class="pl-pc-info"><span class="pl-pc-name">${esc(p.name)}</span>
            <span class="pl-pc-cash"><b class="pl-cash" data-val="" data-cash="0">0</b><small>${cur()}</small></span></span>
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
      chip.classList.toggle("is-off", p.online === false);
      chip.classList.toggle("is-host", p.id === v.hostId);
      const badges = [];
      if (p.id === v.hostId) badges.push('<i title="방장">👑</i>');
      if (p.freeCards > 0) badges.push(`<i title="구원의 손길">🤲${p.freeCards > 1 ? p.freeCards : ""}</i>`);
      if (S.disp.jail[p.id]) badges.push('<i title="광야">🏜️</i>');
      if (p.bankrupt && S.disp.out[p.id]) badges.push('<i class="pl-out-tag">파산</i>');
      const bh = badges.join("");
      const bel = chip.querySelector(".pl-pc-badges");
      if (bel._h !== bh) { bel._h = bh; bel.innerHTML = bh; }
      if (turn && S.lastTurnChip !== p.id) {
        S.lastTurnChip = p.id;
        if (S.stripEl.scrollWidth > S.stripEl.clientWidth + 4) {
          const left = chip.offsetLeft - (S.stripEl.clientWidth - chip.offsetWidth) / 2;
          S.stripEl.scrollTo({ left, behavior: "smooth" });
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
  function setCaption(text) {
    const c = document.getElementById("pl-caption");
    if (!c || !text) return;
    c.classList.remove("show");
    void c.offsetWidth;
    c.textContent = text;
    c.classList.add("show");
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
  }
  function updateHeader() {
    const v = S.view;
    const el = document.getElementById("pl-hdr-sub");
    if (!el || !v) return;
    const round = v.turn ? v.turn.round : null;
    const lim = v.settings && v.settings.roundLimit;
    el.textContent = `방 ${v.code}${round ? ` · ${round}${lim ? "/" + lim : ""}라운드` : ""}`;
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
    S.disp.turnId = v.turn ? v.turn.playerId : null;
    updateStrip();
    (v.players || []).forEach((p) => setCash(p.id, p.cash, !firstTime));
    renderSquares();
    layoutTokens(firstTime);
    updateCenter();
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
      try { await play(e, fast); } catch (err) { console.warn("event", e, err); }
      if (!fast) await wait(90);
    }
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
    checkTrades();
    if (v.phase === "ended") showEnd(v);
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
    tone = { turn: "night", good: "gold", bad: "red", info: "gold" }[tone] || "gold";
    const host = S.boardEl;
    if (!host) return;
    const b = document.createElement("div");
    b.className = "pl-banner tone-" + (tone || "gold");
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
      if (!fast) await wait(path.length > 8 ? 120 : 170);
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
        ${btn("modalOk", "확인", { cls: "pl-btn-gold" })}</div>`, { cls: "pl-modal-card", resolve });
      setTimeout(() => { if (S.modal && S.modal.resolve === resolve) closeModal(); }, 3500);
    });
  }

  async function play(e, fast) {
    const me = S.meId;
    switch (e.type) {
      case "roll": {
        const dd = document.getElementById("pl-dice");
        let usedFx = false;
        if (!fast) {
          if (dd) dd.classList.add("is-hidden");
          const p = fx("rollDice", 4500, e.d1, e.d2, { byMe: e.playerId === me });
          if (p) { usedFx = true; await p; } else await fallbackDice(e.d1, e.d2);
        }
        setDice(e.d1, e.d2, e.doubles, usedFx);
        break;
      }
      case "move": {
        const path = Array.isArray(e.path) && e.path.length ? e.path : [e.to];
        const el = S.tokenEls[e.playerId];
        if (!fast) {
          if (el) el.classList.add("no-trans", "is-moving");
          const p = fx("hopToken", 1500 + path.length * 450, e.playerId, path, { kind: e.kind || "walk" });
          if (p) await p;
          else { if (el) el.classList.remove("no-trans"); await fallbackHop(e.playerId, path, fast); }
          if (el) el.classList.add("no-trans");
        }
        S.disp.pos[e.playerId] = e.to;
        layoutTokens(true);
        if (el) el.classList.remove("no-trans", "is-moving");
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
      case "pay": await moneyFx(e.fromId || null, e.toId || null, e.amount, fast, e.reason, e); break;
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
        if (!fast) await banner(e.playerId === me ? "내 차례예요!" : `${nameOf(e.playerId)}님 차례`, e.playerId === me ? "good" : "turn");
        break;
      }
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

  // human sentences for events
  function eventText(e) {
    const n = (id) => (id ? (isMe(id) ? "내가" : `${nameOf(id)}님이`) : "");
    const nn = (id) => (id ? (isMe(id) ? "나" : `${nameOf(id)}님`) : "은행");
    const T$ = (a) => `${fmt(a)}달란트`;
    const deckName = (d) => (((BD().DECKS || {})[d] || {}).name || "카드");
    switch (e.type) {
      case "roll": return `${n(e.playerId)} 주사위를 굴려 ${e.d1}·${e.d2} (합 ${e.d1 + e.d2})${e.doubles ? " 더블!" : ""}`;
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
    return { v, me, playing, myTurn, inDebt, otherDebt: playing && !!v.debt && !inDebt, auction: playing && !!v.auction };
  }
  function updatePanel() {
    if (!S.panelEl || !S.view) return;
    let html = "";
    try { html = panelHTML(S.view); } catch (e) { console.warn(e); }
    if (setHTML(S.panelEl, html)) tick();
  }
  function avatar(p, cls) { return p ? `<span class="pl-mini-av ${cls || ""}" style="--pc:${p.color}">${tokenImg(p.tokenKey)}</span>` : ""; }
  function panelHTML(v) {
    const c = ctx();
    if (!c.playing || !v.turn) return "";
    const me = c.me;
    const t = v.turn;
    const curP = P(t.playerId);
    if (!me) return "";
    if (me.bankrupt) return waitHTML(v, curP, `관전 중이에요 · ${curP ? esc(curP.name) + "님이 " + esc((T().stageText || {})[t.stage] || "") : ""}`);
    if (v.auction) return auctionHTML(v, me);
    if (v.debt) return c.inDebt ? debtHTML(v, me) : waitHTML(v, P(v.debt.playerId), `${esc(nameOf(v.debt.playerId))}님이 빚을 정리하는 중이에요 (${fmt(v.debt.amount)}${cur()})`);
    if (!c.myTurn) return waitHTML(v, curP);
    if (S.playing) return `<div class="pl-panel pl-panel-wait"><div class="pl-wait-line">${avatar(me, "is-pulse")}<span>말이 움직이는 중…</span></div></div>`;
    switch (t.stage) {
      case "roll": return `<div class="pl-panel pl-panel-roll">
          <div class="pl-panel-title">${t.doubles ? `더블! 한 번 더 굴려요 <span class="pl-tag gold">×${t.doubles}</span>` : "내 차례예요"}</div>
          ${btn("roll", `<span class="pl-roll-dice">${dieHTML(5)}${dieHTML(3)}</span><span>${esc(terms().roll || "주사위 굴리기")}</span>`, { cls: "pl-btn-roll" })}
          <div class="pl-panel-hint">굴리기 전에 건물을 짓거나 거래를 제안할 수도 있어요</div></div>`;
      case "buy": return buyHTML(v, me);
      case "wilderness": {
        const tries = me.wildernessTries || 0;
        const fine = (BD().RULES || {}).wildernessFine || 50;
        return `<div class="pl-panel pl-panel-wild">
          <div class="pl-wild-head">${tileImg(SQ(9), 9)}<div><div class="pl-panel-title">광야에 머무는 중</div><div class="pl-panel-hint">더블이 나오면 바로 나가요 · 도전 ${tries}/${(BD().RULES || {}).wildernessMaxTries || 3}</div></div></div>
          ${btn("roll", `🎲 ${esc(terms().tryDoubles || "더블에 도전")}`, { cls: "pl-btn-gold pl-btn-lg" })}
          <div class="pl-row2">
            ${btn("payFine", esc(terms().payFine || `벌금 ${fine} 내고 나가기`), { cls: "pl-btn-night", why: me.cash < fine ? "달란트가 부족해요" : null })}
            ${btn("useCard", `🤲 ${esc(terms().useCard || "구원의 손길 쓰기")}${me.freeCards ? ` (${me.freeCards})` : ""}`, { cls: "pl-btn-night", why: me.freeCards > 0 ? null : "구원의 손길 카드가 없어요" })}
          </div></div>`;
      }
      case "done": return `<div class="pl-panel pl-panel-done">
          <div class="pl-panel-title">이번 차례에 할 일을 마쳤나요?</div>
          ${btn("endTurn", `${esc(terms().endTurn || "차례 넘기기")} →`, { cls: "pl-btn-gold pl-btn-lg" })}
          <div class="pl-panel-hint">넘기기 전에 💼 내 자산에서 기도처를 세우거나 🤝 거래할 수 있어요</div></div>`;
      default: return waitHTML(v, curP);
    }
  }
  function waitHTML(v, p, text) {
    const t = v.turn || {};
    const st = (T().stageText || {})[t.stage] || "";
    const offline = p && p.online === false && p.id !== S.meId;
    const line = text || (p ? `<b>${esc(p.name)}</b>님이 ${esc(st)}` : "");
    return `<div class="pl-panel pl-panel-wait">
      <div class="pl-wait-line">${avatar(p, offline ? "" : "is-pulse")}<span>${line}</span></div>
      ${offline ? `<div class="pl-offline">📡 ${esc(p.name)}님의 연결이 끊겼어요. 1분 넘게 돌아오지 않으면 차례를 건너뛸 수 있어요.${btn("skipTurn", esc(terms().skipTurn || "차례 건너뛰기"), { cls: "pl-btn-xs pl-btn-ghost" })}</div>` : ""}
      <div class="pl-panel-hint">기다리는 동안 땅을 살펴보거나 🤝 거래를 제안해 보세요</div></div>`;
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
        ${btn("buy", `${esc(terms().buy || "사기")} <b>${fmt(price)}${cur()}</b>`, { cls: "pl-btn-gold pl-btn-lg", why: short ? `달란트가 ${fmt(price - me.cash)} 부족해요. 저당이나 거래로 마련할 수 있어요` : null })}
        ${btn("decline", `${esc(terms().decline || "안 사기")}${auc ? "<small>경매로 넘어가요</small>" : ""}`, { cls: "pl-btn-ghost pl-btn-lg" })}
      </div>
      <div class="pl-panel-hint">내 달란트 ${fmt(me.cash)}${cur()} → 산 뒤 ${fmt(me.cash - price)}${cur()}</div></div>`;
  }
  function auctionHTML(v, me) {
    const a = v.auction;
    const live = !me.bankrupt;
    const passed = (a.passed || []).includes(S.meId);
    const top = a.highBidderId === S.meId;
    const hb = a.highBid || 0;
    const quick = [10, 50, 100].map((d) => {
      const amt = hb + d;
      return btn("bid", `+${d}<small>${fmt(amt)}</small>`, { arg: amt, cls: "pl-btn-night pl-btn-bid", why: amt > me.cash ? "달란트가 부족해요" : top ? "이미 최고 입찰자예요" : null });
    }).join("");
    const bidder = a.highBidderId ? P(a.highBidderId) : null;
    return `<div class="pl-panel pl-panel-auction">
      <div class="pl-auc-top"><span class="pl-auc-sw" style="--c:${sqColor(a.square)}"></span><div><div class="pl-auc-label">경매 중</div><div class="pl-auc-name" data-act="sq" data-arg="${a.square}">${esc(sqName(a.square))} <small>정가 ${fmt(SQ(a.square).price)}${cur()}</small></div></div></div>
      <div class="pl-auc-bid"><div class="pl-auc-amt">${fmt(hb)}<small>${cur()}</small></div><div class="pl-auc-who">${bidder ? `${avatar(bidder)} ${esc(bidder.name)}${bidder.id === S.meId ? " (나)" : ""}` : "아직 입찰이 없어요"}</div></div>
      ${a.endsAt ? `<div class="pl-countdown" data-ends="${a.endsAt}"><i></i><span></span></div>` : ""}
      ${!live ? `<div class="pl-panel-hint">관전 중이에요</div>` : passed ? `<div class="pl-auc-note">이번 경매는 포기했어요. 결과를 기다리는 중…</div>` : `
        <div class="pl-auc-quick">${quick}</div>
        <div class="pl-auc-custom"><input class="pl-input" type="number" inputmode="numeric" min="${hb + 10}" step="10" data-keep="bid" placeholder="직접 입력 (${fmt(hb + 10)} 이상)" aria-label="입찰 금액">
          ${btn("bidCustom", esc(terms().bid || "입찰"), { cls: "pl-btn-gold", why: top ? "이미 최고 입찰자예요" : null })}${btn("passBid", esc(terms().passBid || "포기"), { cls: "pl-btn-ghost" })}</div>
        ${top ? `<div class="pl-auc-note gold">👑 지금 최고 입찰자예요!</div>` : ""}`}
      </div>`;
  }
  function debtHTML(v, me) {
    const d = v.debt;
    const short = Math.max(0, d.amount - me.cash);
    return `<div class="pl-panel pl-panel-debt">
      <div class="pl-debt-head"><div class="pl-panel-title">💸 갚아야 할 달란트</div><div class="pl-debt-amt">${fmt(d.amount)}<small>${cur()}</small></div>
        <div class="pl-panel-hint">${d.toId ? `${esc(nameOf(d.toId))}님에게` : "은행에"} · 지금 ${fmt(me.cash)}${cur()}${short ? ` · <b class="red">${fmt(short)}${cur()} 부족</b>` : " · 갚을 수 있어요!"}</div></div>
      <div class="pl-row2">${btn("assets", "💼 건물 팔기·저당", { cls: "pl-btn-night" })}${btn("trade", "🤝 거래로 마련", { cls: "pl-btn-night" })}</div>
      ${btn("payDebt", esc(terms().payDebt || "빚 갚기"), { cls: "pl-btn-gold pl-btn-lg", why: short ? "아직 달란트가 모자라요" : null })}
      ${btn("bankrupt", esc(terms().bankrupt || "파산 선언"), { cls: "pl-btn-link danger" })}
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
      out.build = { cost, label: lv >= 4 ? (terms().buildHotel || "성전 세우기") : (terms().build || "기도처 세우기"),
        why: base || (c.inDebt ? "빚을 갚는 중에는 지을 수 없어요" : !all ? "같은 색 땅을 모두 가져야 지을 수 있어요" : anyMort ? "같은 색 땅에 저당 잡힌 곳이 있어요" : lv >= 5 ? "이미 성전이 세워졌어요" : even && lv > minL ? "같은 색 땅에 고르게 지어야 해요" : c.me.cash < cost ? "달란트가 부족해요" : null) };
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
  function deedHTML(i, o) {
    o = o || {};
    const q = SQ(i);
    const g = q.group && GRP(q.group);
    const v = S.view;
    const st = v && v.squares ? v.squares[i] : null;
    const lv = st ? st.level || 0 : 0;
    let table = "";
    if (q.type === "property") {
      const gs = groupSquares(q.group);
      const whole = st && gs.every((k) => v.squares[k] && v.squares[k].ownerId === st.ownerId);
      const H = terms().house || "기도처";
      const rows = [["땅만", q.rent[0], st && lv === 0 && !whole], ["같은 색 모두", q.rent[0] * 2, st && lv === 0 && whole],
        [`${H} 1채`, q.rent[1], lv === 1], [`${H} 2채`, q.rent[2], lv === 2], [`${H} 3채`, q.rent[3], lv === 3], [`${H} 4채`, q.rent[4], lv === 4], [terms().hotel || "성전", q.rent[5], lv === 5]];
      if (o.compact) {
        const short = ["땅만", "모두", "1채", "2채", "3채", "4채", terms().hotel || "성전"];
        table = `<div class="pl-rent-grid">${rows.map((r, k) => `<div class="${r[2] ? "is-now" : ""}"><small>${short[k]}</small><b>${fmt(r[1])}</b></div>`).join("")}<div class="is-note"><small>건물</small><b>${fmt(g ? g.build : 0)}</b></div></div>`;
      } else {
        table = `<table class="pl-rent">${rows.map((r) => `<tr class="${r[2] ? "is-now" : ""}"><td>${r[0]}</td><td>${fmt(r[1])}${cur()}</td></tr>`).join("")}</table>
        <div class="pl-deed-foot"><span>건물 1채 ${fmt(g ? g.build : 0)}${cur()}</span><span>저당 ${fmt(q.mortgage)}${cur()}</span></div>`;
      }
    } else if (q.type === "road") {
      const rr = BD().ROAD_RENT || [];
      table = `<table class="pl-rent">${[1, 2, 3, 4].map((n) => `<tr><td>길 ${n}개 가진 주인</td><td>${fmt(rr[n])}${cur()}</td></tr>`).join("")}</table><div class="pl-deed-foot"><span>저당 ${fmt(q.mortgage)}${cur()}</span></div>`;
    } else if (q.type === "utility") {
      const um = BD().UTILITY_MULT || [];
      table = `<table class="pl-rent"><tr><td>1곳 가진 주인</td><td>주사위 합 × ${um[1]}</td></tr><tr><td>2곳 가진 주인</td><td>주사위 합 × ${um[2]}</td></tr></table><div class="pl-deed-foot"><span>저당 ${fmt(q.mortgage)}${cur()}</span></div>`;
    }
    const ref = q.desc ? q.desc.match(/\(([^)]+)\)\s*$/) : null;
    const desc = q.desc ? q.desc.replace(/\s*\([^)]+\)\s*$/, "") : "";
    return `<div class="pl-deed${o.compact ? " is-compact" : ""}" style="--c:${sqColor(i)}">
      <div class="pl-deed-head">${q.type !== "property" ? `<span class="pl-deed-ico">${tileImg(q, i)}</span>` : ""}
        <div class="pl-deed-group">${esc(g ? g.name : typeLabel(q))}</div><div class="pl-deed-name">${esc(q.name)}</div>
        ${q.price ? `<div class="pl-deed-price">${fmt(q.price)}<small>${cur()}</small></div>` : ""}</div>
      <div class="pl-deed-body">${desc ? `<p class="pl-deed-desc">${esc(desc)}${ref ? ` <span class="pl-ref">${esc(ref[1])}</span>` : ""}</p>` : ""}${table}</div></div>`;
  }
  function actButtons(i, compact) {
    const a = squareActs(i);
    if (!a) return "";
    const b = [];
    if (a.hasBuild) {
      b.push(btn("build", compact ? `＋ <small>${fmt(a.build.cost)}</small>` : `⛪ ${esc(a.build.label)} <small>−${fmt(a.build.cost)}</small>`, { arg: i, cls: "pl-btn-gold" + (compact ? " pl-btn-xs" : ""), why: a.build.why, title: a.build.label }));
      b.push(btn("sell", compact ? `− <small>${fmt(a.sell.gain)}</small>` : `${esc(terms().sell || "건물 팔기")} <small>+${fmt(a.sell.gain)}</small>`, { arg: i, cls: "pl-btn-night" + (compact ? " pl-btn-xs" : ""), why: a.sell.why, title: "건물 팔기" }));
    }
    if (a.mortgage) b.push(btn("mortgage", compact ? `저당 <small>+${fmt(a.mortgage.gain)}</small>` : `${esc(terms().mortgage || "저당 잡히기")} <small>+${fmt(a.mortgage.gain)}</small>`, { arg: i, cls: "pl-btn-ghost" + (compact ? " pl-btn-xs" : ""), why: a.mortgage.why }));
    if (a.unmortgage) b.push(btn("unmortgage", compact ? `풀기 <small>−${fmt(a.unmortgage.cost)}</small>` : `${esc(terms().unmortgage || "저당 풀기")} <small>−${fmt(a.unmortgage.cost)}</small>`, { arg: i, cls: "pl-btn-ghost" + (compact ? " pl-btn-xs" : ""), why: a.unmortgage.why }));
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
        else if (v && v.phase === "playing" && P(S.meId) && !P(S.meId).bankrupt && o && !o.bankrupt) html += `<div class="pl-acts">${btn("tradeFor", "🤝 이 땅으로 거래 제안", { arg: i, cls: "pl-btn-night" })}</div>`;
      } else if (buyable(i)) html += `<div class="pl-owner-line is-free"><span>아직 주인이 없는 땅이에요</span></div>`;
      const here = v ? (v.players || []).filter((p) => !p.bankrupt && (S.disp.pos[p.id] != null ? S.disp.pos[p.id] : p.pos) === i) : [];
      if (here.length) html += `<div class="pl-here">이 칸에 있는 사람: ${here.map((p) => `${avatar(p)} ${esc(p.name)}`).join(" ")}</div>`;
      if (typeof tip === "string") html += `<p class="pl-tip">💡 ${esc(tip)}</p>`;
      return html;
    },
    assets() {
      const v = S.view;
      if (!v || v.phase === "lobby") return null;
      const me = P(S.meId);
      if (!me) return null;
      const mine = ownedBy(S.meId);
      const c = ctx();
      let html = `<h2 class="pl-sheet-title">💼 내 자산</h2>
        <div class="pl-asset-sum"><div><small>가진 달란트</small><b>${fmt(me.cash)}${cur()}</b></div><div><small>${esc(terms().netWorth || "총자산")}</small><b>${fmt(netWorth(S.meId))}${cur()}</b></div><div><small>구원의 손길</small><b>${me.freeCards || 0}장</b></div></div>`;
      if (c.inDebt) html += `<div class="pl-debt-strip"><span>갚을 돈 <b>${fmt(v.debt.amount)}${cur()}</b> · 지금 ${fmt(me.cash)}${cur()}</span>${btn("payDebt", "빚 갚기", { cls: "pl-btn-gold pl-btn-xs", why: me.cash < v.debt.amount ? "아직 달란트가 모자라요" : null })}</div>`;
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
        html += `<div class="pl-ag" style="--c:${g ? g.color : k === "road" ? "#8a7558" : "#3f8fb0"}"><div class="pl-ag-head"><i></i><b>${esc(g ? g.name : k === "road" ? "길" : "우물과 못")}</b><span>${list.length}/${total}${list.length === total ? " ✓" : ""}</span></div>`;
        list.forEach((i) => {
          const st = v.squares[i];
          html += `<div class="pl-ar${st.mortgaged ? " is-mort" : ""}"><button type="button" class="pl-ar-name" data-act="sq" data-arg="${i}">${esc(sqName(i))}
            <span class="pl-ar-lv">${st.mortgaged ? "저당" : st.level >= 5 ? "⛪ 성전" : st.level ? "🏠".repeat(st.level) : ""}</span></button>${actButtons(i, true)}</div>`;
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
      return `<div class="pl-pl-head" style="--pc:${p.color}">${avatar(p, "is-big")}<div><h2 class="pl-sheet-title">${esc(p.name)}${isMe(pid) ? " (나)" : ""}${pid === v.hostId ? " 👑" : ""}</h2>
          <div class="pl-muted">${esc(((BD().TOKENS || {})[p.tokenKey] || {}).name || "")} · ${p.online === false ? "연결 끊김" : "접속 중"}${p.bankrupt ? " · 파산" : ""}${p.inWilderness ? " · 광야" : ""}</div></div></div>
        <div class="pl-asset-sum"><div><small>달란트</small><b>${fmt(p.cash)}${cur()}</b></div><div><small>총자산</small><b>${fmt(netWorth(pid))}${cur()}</b></div><div><small>구원의 손길</small><b>${p.freeCards || 0}장</b></div></div>
        <div class="pl-chips">${list.length ? list.map((i) => `<button type="button" class="pl-sqchip${v.squares[i].mortgaged ? " is-mort" : ""}" style="--c:${sqColor(i)}" data-act="sq" data-arg="${i}">${esc(sqName(i))}${v.squares[i].level ? ` <small>${v.squares[i].level >= 5 ? "⛪" : "🏠" + v.squares[i].level}</small>` : ""}</button>`).join("") : '<span class="pl-muted">가진 땅이 없어요</span>'}</div>
        <div class="pl-acts">
          ${!isMe(pid) && v.phase === "playing" && !p.bankrupt && meP && !meP.bankrupt ? btn("tradeWith", "🤝 거래 제안하기", { arg: pid, cls: "pl-btn-gold" }) : ""}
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
      let html = `<h2 class="pl-sheet-title">🤝 거래</h2>`;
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
          ${p.freeCards ? `<div class="pl-tcards">🤲 구원의 손길 <span class="pl-stepper">${btn("tradeCards", "−", { arg: key + ":-1", cls: "pl-btn-xs pl-btn-ghost" })}<b>${box.cards || 0}</b>${btn("tradeCards", "+", { arg: key + ":1", cls: "pl-btn-xs pl-btn-ghost" })}</span> / ${p.freeCards}</div>` : ""}
        </div>`;
      };
      const empty = !d.give.squares.length && !d.get.squares.length && !d.give.money && !d.get.money && !d.give.cards && !d.get.cards;
      html += `<div class="pl-tgrid">${side("내가 줄 것", "give", me)}${side(`${esc(them.name)}님이 줄 것`, "get", them)}</div>
        ${btn("sendTrade", `${esc(terms().proposeTrade || "거래 제안")} 보내기`, { cls: "pl-btn-gold pl-btn-lg", why: empty ? "주고받을 것을 골라 주세요" : v.auction ? "경매가 끝난 뒤에 보낼 수 있어요" : outgoing.length >= 3 ? "보낸 제안은 3개까지예요" : null })}`;
      return html;
    },
    log() {
      return `<h2 class="pl-sheet-title">📜 순례 기록</h2>` + (S.log.length ? `<ol class="pl-log">${S.log.map((l) => `<li class="pl-log-${esc(l.type)}">${esc(l.text)}</li>`).join("")}</ol>` : `<div class="pl-empty">아직 기록이 없어요</div>`);
    },
    menu() {
      const v = S.view;
      const amHost = v && v.hostId === S.meId;
      const host = v && P(v.hostId);
      const canClaim = v && !amHost && host && host.online === false && v.phase !== "lobby";
      return `<h2 class="pl-sheet-title">메뉴</h2><div class="pl-menu">
        <button type="button" class="pl-mi" data-act="rules">📖 <span>게임 방법</span></button>
        <button type="button" class="pl-mi" data-act="sound">${S.sound ? "🔊" : "🔇"} <span>소리 ${S.sound ? "끄기" : "켜기"}</span><em>${S.sound ? "켜짐" : "꺼짐"}</em></button>
        ${v ? `<button type="button" class="pl-mi" data-act="share">🔗 <span>방 코드 공유</span><em>${esc(v.code)}</em></button>` : ""}
        ${amHost && v.phase === "playing" ? `<button type="button" class="pl-mi danger" data-act="endGame">🏁 <span>${esc(terms().endGame || "게임 끝내기")}</span><em>지금 총자산으로 순위를 정해요</em></button>` : ""}
        ${canClaim ? `<button type="button" class="pl-mi" data-act="claimHost">👑 <span>${esc(terms().claimHost || "방장 맡기")}</span><em>방장의 연결이 끊겼어요</em></button>` : ""}
        <button type="button" class="pl-mi danger" data-act="leave">🚪 <span>${esc(terms().leave || "나가기")}</span></button>
      </div>`;
    },
    rules() { return guideHTML(); },
    deck(k) {
      const d = (BD().DECKS || {})[k];
      if (!d) return null;
      return `<h2 class="pl-sheet-title">${k === "word" ? "📖" : "✨"} ${esc(d.name)}</h2><p class="pl-muted">이 칸에 멈추면 맨 위 카드를 한 장 뽑아요. 이런 카드들이 들어 있어요.</p>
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
      <div class="pl-acts">${dir === "in" ? btn("respondTrade", "✓ " + esc(terms().accept || "수락"), { arg: t.id + ":1", cls: "pl-btn-gold" }) + btn("respondTrade", esc(terms().reject || "거절"), { arg: t.id + ":0", cls: "pl-btn-ghost" }) : btn("cancelTrade", "제안 취소", { arg: t.id, cls: "pl-btn-ghost" })}</div>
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
    openModal(`<div class="pl-modal-title">🤝 거래 제안이 왔어요</div>${tradeCardHTML(fresh, "in")}<div class="pl-modal-btns">${btn("modalCancel", "나중에 볼게요", { cls: "pl-btn-link" })}</div>`, { tradeId: fresh.id, cls: "pl-modal-trade" });
  }

  function guideHTML() {
    const G = S.G;
    let html = `<h2 class="pl-sheet-title">📖 게임 방법</h2>`;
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
      if (Array.isArray(G.tips) && G.tips.length) html += `<details class="pl-gsec"><summary>💡 작은 팁</summary><div class="pl-gsec-body"><ul>${G.tips.map((t) => `<li>${esc(typeof t === "string" ? t : t.text || "")}</li>`).join("")}</ul></div></details>`;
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
    if (tok && !tok.classList.contains("is-out")) mk(tok, "on-token");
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
    const win = P(r.winnerId);
    const amHost = v.hostId === S.meId;
    const ranking = (r.ranking || []).map((x, k) => {
      const p = P(x.id);
      return `<li class="pl-rank-row${k === 0 ? " is-win" : ""}${isMe(x.id) ? " is-me" : ""}" style="--pc:${p ? p.color : "#999"}"><span class="pl-rank-n">${k === 0 ? "👑" : k + 1}</span>${avatar(p)}<span class="pl-rank-name">${esc(p ? p.name : nameOf(x.id))}${isMe(x.id) ? " (나)" : ""}${p && p.bankrupt ? " <small>파산</small>" : ""}</span><span class="pl-rank-w"><b>${fmt(x.worth)}${cur()}</b><small>현금 ${fmt(x.cash)}</small></span></li>`;
    }).join("");
    host.innerHTML = S.endHidden ? `<button type="button" class="pl-end-reopen pl-btn pl-btn-gold" data-act="endShow">🏆 결과 보기</button>` : `
      <div class="pl-end">
        <div class="pl-end-card">
          <div class="pl-end-rays"></div>
          <div class="pl-end-crown">${win ? avatar(win, "is-big") : "🏆"}</div>
          <div class="pl-end-kicker">${esc((T().endText || {})[r.reason] || "게임이 끝났어요")}</div>
          <h2 class="pl-end-title">${win ? (isMe(win.id) ? "축하해요! 내가 이겼어요" : `${esc(win.name)}님의 승리!`) : "순례가 끝났어요"}</h2>
          <p class="pl-end-verse">“내가 선한 싸움을 싸우고 나의 달려갈 길을 마치고 믿음을 지켰으니” <small>딤후 4:7</small></p>
          <ol class="pl-rank">${ranking}</ol>
          <div class="pl-end-btns">
            ${amHost ? btn("restart", "🔁 " + esc(terms().restart || "다시 하기"), { cls: "pl-btn-gold pl-btn-lg" }) : `<p class="pl-muted">방장이 다시 하기를 누르면 대기실로 돌아가요</p>`}
            <div class="pl-row2">${btn("endHide", "판 다시 보기", { cls: "pl-btn-ghost" })}${btn("home", "처음 화면으로", { cls: "pl-btn-ghost" })}</div>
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
      run("join", () => api("join", c.toUpperCase(), n, S.homeToken));
    },
    resume() { run("resume", () => api("resume")); },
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
      if (await confirmBox(`${p.name}님을 내보낼까요?`, inGame ? "게임 중에 내보내면 그 사람은 파산 처리되고 땅은 은행으로 돌아가요." : "대기실에서 내보내요. 다시 코드로 들어올 수 있어요.", "내보내기", true)) {
        sheetClose();
        run("kick:" + a, () => api("kick", a));
      }
    },
    async leave() {
      const v = S.view;
      if (v && v.phase === "playing") {
        if (!(await confirmBox("게임에서 나갈까요?", "이 기기에서 방을 떠나요. 같은 기기에서 방 코드를 넣으면 다시 들어올 수 있어요.", "나가기", true))) return;
      }
      sheetClose();
      run("leave", () => api("leave"));
    },
    home() { sheetClose(); run("home", () => api("home")); },
    setting(a, el) {
      const raw = el.dataset.val;
      const val = a === "roundLimit" ? Number(raw) : raw === "1";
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
      if (n <= (a.highBid || 0)) { toast(`${fmt((a.highBid || 0) + 10)} 이상 불러 주세요`); return; }
      run("bidCustom", () => api("bid", n)).then((r) => { if (r && r.ok && inp) inp.value = ""; });
    },
    passBid() { run("passBid", () => api("passBid")); },
    payFine() { run("payFine", () => api("payFine")); },
    useCard() { run("useCard", () => api("useCard")); },
    payDebt() { run("payDebt", () => api("payDebt")); },
    async bankrupt() {
      const d = S.view && S.view.debt;
      if (await confirmBox("정말 파산할까요?", d && d.toId ? `가진 달란트와 땅이 모두 ${nameOf(d.toId)}님에게 넘어가고 게임에서 빠지게 돼요. 되돌릴 수 없어요.` : "가진 땅은 모두 은행으로 돌아가고 게임에서 빠지게 돼요. 되돌릴 수 없어요.", "파산 선언", true)) run("bankrupt", () => api("bankrupt"));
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
      S.root.querySelectorAll('[data-act="sound"].pl-btn-icon .pl-btn-in').forEach((x) => { x.textContent = S.sound ? "🔊" : "🔇"; });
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
    if (t.dataset.why) { e.preventDefault(); toast(t.dataset.why); t.classList.remove("nope"); void t.offsetWidth; t.classList.add("nope"); return; }
    const f = ACT[act];
    if (!f) return;
    e.preventDefault();
    if (S.busy && t.dataset.bk && !["closeSheet", "modalOk", "modalCancel", "sq", "player", "closePop"].includes(act)) return;
    try { f(t.dataset.arg, t, e); } catch (err) { console.warn(err); }
  }
  function onKey(e) {
    if (e.key === "Escape") { if (S.modal) closeModal(false); else if (S.root.querySelector(".pl-pop")) closePop(); else sheetClose(); return; }
    if (e.key === "Enter" && e.target && e.target.id === "pl-code") ACT.join();
    if (e.key === "Enter" && e.target && e.target.id === "pl-name") { const c = document.getElementById("pl-code"); if (c && c.value.length === 5) ACT.join(); else e.target.blur(); }
    if (e.key === "Enter" && e.target && e.target.dataset && e.target.dataset.keep === "bid") ACT.bidCustom();
  }

  // =====================================================================
  // PUBLIC
  // =====================================================================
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
    root.innerHTML = `<div class="pl-bg" aria-hidden="true"></div><div class="pl-stage-host"></div>`;
    S.stage = root.querySelector(".pl-stage-host");
    S.sound = ls.get(LSK.sound, "0") === "1";
    const f = fxFn("setSound");
    if (f) try { f(S.sound); } catch (e) { /* ignore */ }
    if (!S._bound) {
      S._bound = true;
      root.addEventListener("click", onClick);
      root.addEventListener("input", (e) => { const t = e.target; if (t && t.dataset && t.dataset.input && INPUT[t.dataset.input]) INPUT[t.dataset.input](t); });
      document.addEventListener("keydown", onKey);
      let rz = 0;
      window.addEventListener("resize", () => { cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (S.screen === "game" && !S.playing) layoutTokens(true); }); });
      setInterval(tick, 250);
    }
  }

  window.UI = { init, render, toast };
})();
