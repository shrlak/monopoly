// 약속의 땅 — UI words and colors. Board names/prices/cards live in server/board.js (window.BOARD).
window.THEME = {
  title: "약속의 땅",
  subtitle: "성경 지명을 여행하는 부동산 보드게임",
  tagline: "주사위를 굴려 믿음의 여정을 떠나요",
  money: "달란트",
  moneyShort: "T",
  // v3 "Sunlit Galilee" (DESIGN.md); ui.css holds the full token set
  colors: { sky: "#4bb8f5", sea: "#16c2b4", sand: "#fff7e8", olive: "#7cb342", cta: "#ffc93c", ink: "#14213d" },
  terms: {
    host: "방장", ready: "준비 완료", notReady: "준비하기", start: "게임 시작",
    roll: "굴리기", buy: "사기", decline: "사지 않기", endTurn: "차례 끝내기",
    build: "기도처 세우기", buildHotel: "성전 세우기", sell: "건물 팔기",
    mortgage: "저당 잡히기", unmortgage: "저당 풀기",
    house: "기도처", hotel: "성전", wilderness: "광야", freeCard: "구원의 손길", pot: "구제함", salary: "만나",
    payFine: "벌금 50 내기", useCard: "구원의 손길 쓰기", tryDoubles: "더블에 도전",
    payDebt: "빚 갚기", bankrupt: "파산 선언", auction: "경매", bid: "입찰", passBid: "포기",
    trade: "거래", proposeTrade: "거래 제안", accept: "수락", reject: "거절",
    netWorth: "총자산", round: "라운드", skipTurn: "차례 건너뛰기", endGame: "게임 끝내기",
    restart: "다시 하기", claimHost: "방장 맡기", leave: "나가기",
  },
  stageText: {
    roll: "주사위를 굴릴 차례", buy: "살지 정하는 중", auction: "경매 중", wilderness: "광야에 머무는 중",
    debt: "빚을 갚는 중", done: "차례를 마치는 중",
  },
  endText: { lastStanding: "마지막까지 남은 순례자", roundLimit: "정해진 라운드가 끝났어요", host: "방장이 게임을 마쳤어요" },
  emotes: ["🙏", "🙌", "😂", "😱", "👏", "🔥", "❤️", "😭"],
};
window.BACKEND = {
  fnUrl: "https://datihyxdmpshreyifvzn.supabase.co/functions/v1/promised-land",
  supabaseUrl: "https://datihyxdmpshreyifvzn.supabase.co",
  anonKey: "sb_publishable_ELxGSab8ISe1RaejUkKNtw_urwJd2ed",
};
