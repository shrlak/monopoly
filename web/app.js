// Glue: Net -> UI. Every UI action maps to one server action (see CONTRACT.md).
(function () {
  const root = document.getElementById("app");
  const N = window.Net;
  const UIimpl = window.UI;
  if (!UIimpl) { root.textContent = "화면을 불러오지 못했어요. 새로고침해 주세요."; return; }
  const sq = (i) => ({ square: i });
  const api = {
    create: (name, tokenKey) => N.create(name, tokenKey),
    join: (code, name, tokenKey, pin) => N.join(code, name, tokenKey, pin),
    ready: (b) => N.act("ready", { ready: !!b }),
    pickToken: (k) => N.act("pickToken", { tokenKey: k }),
    settings: (s) => N.act("settings", { settings: s }),
    kick: (id) => N.act("kick", { targetId: id }),
    start: () => N.act("start"),
    roll: () => N.act("roll"),
    buy: () => N.act("buy"),
    decline: () => N.act("decline"),
    bid: (n) => N.act("bid", { amount: n }),
    passBid: () => N.act("passBid"),
    payFine: () => N.act("payFine"),
    useCard: () => N.act("useCard"),
    build: (i) => N.act("build", sq(i)),
    sell: (i) => N.act("sell", sq(i)),
    mortgage: (i) => N.act("mortgage", sq(i)),
    unmortgage: (i) => N.act("unmortgage", sq(i)),
    payDebt: () => N.act("payDebt"),
    bankrupt: () => N.act("bankrupt"),
    proposeTrade: (toId, give, get) => N.act("proposeTrade", { toId, give, get }),
    respondTrade: (id, accept) => N.act("respondTrade", { tradeId: id, accept: !!accept }),
    cancelTrade: (id) => N.act("cancelTrade", { tradeId: id }),
    endTurn: () => N.act("endTurn"),
    skipTurn: () => N.act("skipTurn"),
    endGame: () => N.act("endGame"),
    restart: () => N.act("restart"),
    claimHost: () => N.act("claimHost"),
    emote: (e) => N.act("emote", { emoji: e }),
    leave: () => (N.view && N.view.phase === "lobby" ? N.act("leave") : (N.leave(), Promise.resolve({ ok: true }))),
    home: () => { N.leave(); return Promise.resolve({ ok: true }); },
    lastSession: () => N.lastSession(),
    // in a room: the host resumes a paused game; on the home screen: go back to the last room
    resume: () => (N.session ? N.act("resume") : N.resume()),
    resumeLast: () => N.resume(),
    pause: () => N.act("pause"),
    addBot: () => N.act("addBot"),
    setAuto: (on, targetId) => N.act("setAuto", targetId ? { on: !!on, targetId } : { on: !!on }),
    mortgageFee: (i, lift) => N.act("mortgageFee", { square: i, lift: !!lift }),
    forgive: () => N.act("forgive"),
    savedGames: () => N.savedGames(),
    resumeGame: (code) => N.resumeGame(code),
  };
  for (const k of Object.keys(api)) {
    const f = api[k];
    api[k] = async (...a) => {
      const r = await f(...a);
      if (r && r.ok === false && r.error && UIimpl.toast) UIimpl.toast(r.error);
      return r;
    };
  }
  api.serverTime = () => N.serverTime();
  api.refreshFast = () => N.refreshFast(); // quiet: no toasts for background polls
  api.lang = () => "ko";
  UIimpl.init(root, api, window.THEME, window.GUIDE || null);
  N.onView((view, msg) => {
    UIimpl.render(view);
    if (msg && UIimpl.toast) UIimpl.toast(msg);
  });
  const urlCode = (new URLSearchParams(location.search).get("code") || "").toUpperCase();
  UIimpl.render(null, { code: urlCode });
  if (N.lastSession()) N.resume();
})();
