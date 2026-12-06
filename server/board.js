// 약속의 땅 — board and card data. Pure data, ESM. Shared by the engine (server) and the page
// (tools/build-board.mjs writes web/board-data.js from this file). Change data here only.
// 40 squares on an 11x11 ring. Index 0 = bottom-right corner, then clockwise around the board as seen:
// 1..9 bottom row (right→left), 10 bottom-left corner (광야), 11..19 left column (bottom→top),
// 20 top-left corner (안식일), 21..29 top row (left→right), 30 top-right corner (고래 뱃속), 31..39 right column (top→bottom).

export const CURRENCY = { name: "달란트", short: "T" };

// Property groups, cheapest → dearest, following the Bible story from the patriarchs to the new Jerusalem.
export const GROUPS = {
  patriarchs: { name: "족장의 길",     color: "#b8743a", build: 50 },
  exodus:     { name: "출애굽",        color: "#4cc3f5", build: 50 },
  conquest:   { name: "약속의 땅",     color: "#f0629a", build: 100 },
  kingdom:    { name: "왕과 선지자",   color: "#ff9a3c", build: 100 },
  exile:      { name: "포로와 귀환",   color: "#ef4f4f", build: 150 },
  gospel:     { name: "예수님의 발자취", color: "#ffcf3f", build: 150 },
  church:     { name: "열방의 교회",   color: "#2ec27e", build: 200 },
  zion:       { name: "거룩한 성",     color: "#3a63e0", build: 200 },
};

// rent: [no building, 1 기도처, 2, 3, 4 기도처, 성전]. With the whole group and no building, base rent doubles.
const P = (name, group, price, rent, desc) => ({ type: "property", name, group, price, rent, mortgage: price / 2, desc });

export const SQUARES = [
  /* 0 */ { type: "start", name: "새벽 기도", desc: "지나가거나 멈추면 만나 200달란트를 받아요." },
  /* 1 */ P("하란", "patriarchs", 50, [4, 25, 65, 160, 205, 250], "아브라함이 부르심을 받고 떠난 곳 (창 12:4)"),
  /* 2 */ { type: "card", deck: "grace", name: "은혜 카드" },
  /* 3 */ P("브엘세바", "patriarchs", 70, [5, 30, 90, 225, 285, 350], "아브라함이 우물을 파고 에셀나무를 심은 곳 (창 21:33)"),
  /* 4 */ { type: "tax", name: "감사 헌금", amount: 150, desc: "감사 헌금 150달란트를 드려요." },
  /* 5 */ { type: "road", name: "다메섹 길", price: 180, mortgage: 90, desc: "사울이 빛을 만나 바울이 된 길 (행 9:3)" },
  /* 6 */ P("고센", "exodus", 90, [6, 40, 115, 290, 370, 450], "이스라엘 자손이 애굽에서 살던 땅 (창 47:27)"),
  /* 7 */ { type: "card", deck: "word", name: "말씀 카드" },
  /* 8 */ P("홍해", "exodus", 90, [6, 40, 115, 290, 370, 450], "바다가 갈라져 마른 땅으로 건넌 곳 (출 14:22)"),
  /* 9 */ P("시내산", "exodus", 110, [8, 50, 145, 350, 450, 550], "십계명을 받은 산 (출 19:20)"),
  /* 10 */ { type: "wilderness", name: "광야", desc: "그냥 지나가는 중이거나, 광야에 머무는 중이에요." },
  /* 11 */ P("여리고", "conquest", 130, [9, 60, 170, 415, 535, 650], "일곱 바퀴를 돌자 성벽이 무너진 성 (수 6:20)"),
  /* 12 */ { type: "utility", name: "야곱의 우물", price: 160, mortgage: 80, desc: "예수님이 사마리아 여인을 만난 우물 (요 4:6)" },
  /* 13 */ P("헤브론", "conquest", 130, [9, 60, 170, 415, 535, 650], "갈렙이 받은 기업의 땅 (수 14:13)"),
  /* 14 */ P("실로", "conquest", 150, [11, 70, 195, 480, 615, 750], "회막을 세우고 한나가 기도한 곳 (삼상 1:10)"),
  /* 15 */ { type: "road", name: "엠마오 길", price: 180, mortgage: 90, desc: "부활하신 예수님과 함께 걸은 길 (눅 24:15)" },
  /* 16 */ P("라마", "kingdom", 170, [12, 75, 220, 545, 695, 850], "사무엘 선지자의 고향 (삼상 7:17)"),
  /* 17 */ { type: "card", deck: "grace", name: "은혜 카드" },
  /* 18 */ P("갈멜산", "kingdom", 170, [12, 75, 220, 545, 695, 850], "엘리야의 기도에 불이 내린 산 (왕상 18:38)"),
  /* 19 */ P("시온 산성", "kingdom", 190, [13, 85, 245, 610, 780, 950], "다윗이 빼앗아 다윗성이라 부른 곳 (삼하 5:7)"),
  /* 20 */ { type: "sabbath", name: "안식일", desc: "쉬어 가는 곳. 구제함 규칙을 켜면 모인 헌금을 받아요." },
  /* 21 */ P("니느웨", "exile", 210, [15, 95, 275, 670, 860, 1050], "요나의 외침에 온 성이 회개한 곳 (욘 3:5)"),
  /* 22 */ { type: "card", deck: "word", name: "말씀 카드" },
  /* 23 */ P("바벨론", "exile", 210, [15, 95, 275, 670, 860, 1050], "다니엘이 뜻을 정하고 지킨 곳 (단 1:8)"),
  /* 24 */ P("수산 궁", "exile", 230, [16, 105, 300, 735, 945, 1150], "에스더가 '죽으면 죽으리라' 한 곳 (에 4:16)"),
  /* 25 */ { type: "road", name: "갈릴리 호숫길", price: 180, mortgage: 90, desc: "베드로가 그물을 버리고 따른 물가 (마 4:18)" },
  /* 26 */ P("베들레헴", "gospel", 250, [18, 115, 325, 800, 1025, 1250], "예수님이 태어나신 마을 (눅 2:4)"),
  /* 27 */ P("나사렛", "gospel", 250, [18, 115, 325, 800, 1025, 1250], "예수님이 자라신 마을 (눅 2:51)"),
  /* 28 */ { type: "utility", name: "실로암 못", price: 160, mortgage: 80, desc: "눈먼 사람이 씻고 보게 된 못 (요 9:7)" },
  /* 29 */ P("가버나움", "gospel", 270, [19, 120, 350, 865, 1105, 1350], "많은 기적이 일어난 호숫가 마을 (마 4:13)"),
  /* 30 */ { type: "whale", name: "고래 뱃속", desc: "요나처럼 고래에게 삼켜져 광야로 가요." },
  /* 31 */ P("안디옥", "church", 290, [20, 130, 375, 930, 1190, 1450], "제자들이 처음 그리스도인이라 불린 곳 (행 11:26)"),
  /* 32 */ P("에베소", "church", 290, [20, 130, 375, 930, 1190, 1450], "바울이 두 해 동안 말씀을 가르친 곳 (행 19:10)"),
  /* 33 */ { type: "card", deck: "grace", name: "은혜 카드" },
  /* 34 */ P("로마", "church", 310, [22, 140, 405, 990, 1270, 1550], "바울이 끝까지 복음을 전한 도시 (행 28:31)"),
  /* 35 */ { type: "road", name: "아피아 가도", price: 180, mortgage: 90, desc: "바울이 로마로 걸어 들어간 길 (행 28:15)" },
  /* 36 */ { type: "card", deck: "word", name: "말씀 카드" },
  /* 37 */ P("예루살렘", "zion", 340, [24, 155, 440, 1090, 1395, 1700], "십자가와 부활, 성령 강림의 도성 (행 2:1)"),
  /* 38 */ { type: "tax", name: "건축 헌금", amount: 100, desc: "성전 건축 헌금 100달란트를 드려요." },
  /* 39 */ P("새 예루살렘", "zion", 380, [27, 170, 495, 1215, 1560, 1900], "하늘에서 내려오는 거룩한 성 (계 21:2)"),
];

export const WILDERNESS = 10;   // jail-like square
export const ROAD_RENT = [0, 30, 60, 120, 220];
// The bank holds a limited stock of buildings. When it runs out, nobody can build until some come back.
export const BUILDING_SUPPLY = { house: 32, hotel: 12 };  // by number of roads the owner has
export const UTILITY_MULT = [0, 5, 12];          // dice total × this, by number of wells the owner has

export const RULES = {
  startMoney: 1600,
  salary: 200,            // passing or landing on 새벽 기도
  wildernessFine: 50,     // pay to leave 광야
  wildernessMaxTries: 3,  // after the 3rd failed doubles try, pay the fine and move
  unmortgageRate: 1.1,    // pay mortgage × this to lift it
  sellRate: 0.5,          // a building sells back for half its cost
  maxLevel: 5,            // 4 기도처 + 성전
  mortgageTransferRate: 0.1, // receiving a mortgaged square (trade/bankruptcy): pay 10% now, or lift it at once
  minPlayers: 2,
  maxPlayers: 8,
};

export const BUILDING = { house: "기도처", hotel: "성전" };

// Card effects (engine applies them):
//  {type:"money", amount}              + from bank / − to bank (to the 구제함 pot when it is on)
//  {type:"collectEach", amount}        every other live player pays you
//  {type:"payEach", amount}            you pay every other live player
//  {type:"moveTo", to}                 move forward to square `to`; passing 새벽 기도 pays salary
//  {type:"moveBy", steps}              move by steps (negative = back, no salary)
//  {type:"nearest", kind, rentTimes?, diceTimes?}  move forward to nearest "road" | "utility"; owned → rent
//                                      (road: normal rent × rentTimes; utility with diceTimes: roll dice again, pay total × diceTimes)
//  {type:"wilderness"}                 go straight to 광야 (no salary)
//  {type:"freeCard"}                   keep a 구원의 손길 card (leave 광야 free)
//  {type:"repairs", house, hotel}      pay per 기도처 and per 성전 you own
//  {type:"percent", pct}               pay pct% of your cash (rounded down to 5)
export const DECKS = {
  grace: {
    name: "은혜 카드",
    cards: [
      { id: "g1", title: "오병이어", text: "작은 도시락이 오천 명을 먹였어요! 은행에서 100달란트를 받아요.", ref: "요 6:11", effect: { type: "money", amount: 100 } },
      { id: "g2", title: "탕자의 잔치", text: "아버지가 잔치를 열었어요. 모든 사람에게서 축하금 20달란트씩 받아요.", ref: "눅 15:23", effect: { type: "collectEach", amount: 20 } },
      { id: "g3", title: "만나가 내려요", text: "새벽 기도로 가서 만나 200달란트를 받아요.", ref: "출 16:15", effect: { type: "moveTo", to: 0 } },
      { id: "g4", title: "선한 사마리아인", text: "길에서 쓰러졌는데 이웃이 돌봐 줬어요. 50달란트를 받아요.", ref: "눅 10:34", effect: { type: "money", amount: 50 } },
      { id: "g5", title: "구원의 손길", text: "광야에서 바로 나올 수 있어요. 필요할 때까지 간직하세요.", ref: "시 107:6", effect: { type: "freeCard" } },
      { id: "g6", title: "엠마오로 가는 길", text: "엠마오 길로 이동해요. 새벽 기도를 지나면 만나를 받아요.", ref: "눅 24:13", effect: { type: "moveTo", to: 15 } },
      { id: "g7", title: "교회 리모델링", text: "기도처마다 25달란트, 성전마다 100달란트를 내요.", ref: "느 2:18", effect: { type: "repairs", house: 25, hotel: 100 } },
      { id: "g8", title: "삭개오의 회개", text: "빼앗은 것을 네 배로 갚았대요. 150달란트를 받아요.", ref: "눅 19:8", effect: { type: "money", amount: 150 } },
      { id: "g9", title: "달란트 비유", text: "맡은 달란트로 장사해 남겼어요. 120달란트를 받아요.", ref: "마 25:20", effect: { type: "money", amount: 120 } },
      { id: "g10", title: "도망친 요나", text: "니느웨 대신 다시스로 가다가… 곧장 광야로 가요.", ref: "욘 1:3", effect: { type: "wilderness" } },
      { id: "g11", title: "선교 헌금", text: "선교사님을 위해 60달란트를 헌금해요.", ref: "빌 4:16", effect: { type: "money", amount: -60 } },
      { id: "g12", title: "베드로의 물고기", text: "물고기 입에서 동전이 나왔어요! 40달란트를 받아요.", ref: "마 17:27", effect: { type: "money", amount: 40 } },
      { id: "g13", title: "생수의 근원", text: "가장 가까운 우물이나 못으로 가요. 주인이 있으면 주사위를 다시 굴려 나온 수의 10배를 내요.", ref: "요 4:14", effect: { type: "nearest", kind: "utility", diceTimes: 10 } },
      { id: "g14", title: "성경 암송 대회 1등", text: "상금 80달란트를 받아요.", ref: "시 119:11", effect: { type: "money", amount: 80 } },
      { id: "g15", title: "빌립과 에디오피아 내시", text: "가장 가까운 길로 가요. 주인이 있으면 통행료를 두 배로 내요.", ref: "행 8:26", effect: { type: "nearest", kind: "road", rentTimes: 2 } },
      { id: "g16", title: "의사 누가", text: "진료비 50달란트를 내요.", ref: "골 4:14", effect: { type: "money", amount: -50 } },
    ],
  },
  word: {
    name: "말씀 카드",
    cards: [
      { id: "w1", title: "주는 것이 더 복되다", text: "모든 사람에게 25달란트씩 나눠 줘요.", ref: "행 20:35", effect: { type: "payEach", amount: 25 } },
      { id: "w2", title: "뒤를 돌아본 롯의 아내", text: "뒤로 세 칸 가요.", ref: "창 19:26", effect: { type: "moveBy", steps: -3 } },
      { id: "w3", title: "새 하늘과 새 땅", text: "새 예루살렘으로 가요.", ref: "계 21:2", effect: { type: "moveTo", to: 39 } },
      { id: "w4", title: "바울의 로마 여행", text: "로마로 가요. 새벽 기도를 지나면 만나를 받아요.", ref: "행 28:16", effect: { type: "moveTo", to: 34 } },
      { id: "w5", title: "동방박사의 별", text: "별을 따라 베들레헴으로 가요.", ref: "마 2:9", effect: { type: "moveTo", to: 26 } },
      { id: "w6", title: "길이요 진리요", text: "가장 가까운 길로 가요. 주인이 있으면 통행료를 두 배로 내요.", ref: "요 14:6", effect: { type: "nearest", kind: "road", rentTimes: 2 } },
      { id: "w7", title: "십일조", text: "가진 달란트의 10분의 1을 드려요.", ref: "말 3:10", effect: { type: "percent", pct: 10 } },
      { id: "w8", title: "생일 축하해요", text: "모든 사람에게서 축하금 10달란트씩 받아요.", ref: "시 139:14", effect: { type: "collectEach", amount: 10 } },
      { id: "w9", title: "구원의 손길", text: "광야에서 바로 나올 수 있어요. 필요할 때까지 간직하세요.", ref: "시 34:17", effect: { type: "freeCard" } },
      { id: "w10", title: "성전 보수", text: "기도처마다 40달란트, 성전마다 115달란트를 내요.", ref: "왕하 12:5", effect: { type: "repairs", house: 40, hotel: 115 } },
      { id: "w11", title: "사십 일 금식", text: "성령에 이끌려 광야로 가요.", ref: "마 4:1", effect: { type: "wilderness" } },
      { id: "w12", title: "출발선으로", text: "새벽 기도로 가서 만나 200달란트를 받아요.", ref: "애 3:23", effect: { type: "moveTo", to: 0 } },
      { id: "w13", title: "과부의 두 렙돈", text: "가진 것을 드렸어요. 15달란트를 내요.", ref: "막 12:42", effect: { type: "money", amount: -15 } },
      { id: "w14", title: "갈멜산의 불", text: "갈멜산으로 가요. 새벽 기도를 지나면 만나를 받아요.", ref: "왕상 18:38", effect: { type: "moveTo", to: 18 } },
      { id: "w15", title: "백오십삼 마리", text: "그물이 찢어질 만큼 고기를 잡았어요. 100달란트를 받아요.", ref: "요 21:11", effect: { type: "money", amount: 100 } },
      { id: "w16", title: "새벽 기도 개근상", text: "한 해 동안 빠짐없이 나왔어요! 50달란트를 받아요.", ref: "시 5:3", effect: { type: "money", amount: 50 } },
    ],
  },
};

// Player tokens (art in assets/tokens/<key>.svg)
export const TOKENS = {
  dove:   { name: "비둘기" },
  fish:   { name: "물고기" },
  ark:    { name: "방주" },
  lamb:   { name: "어린양" },
  lamp:   { name: "등잔" },
  scroll: { name: "두루마리" },
  harp:   { name: "수금" },
  olive:  { name: "감람나무 가지" },
};
export const PLAYER_COLORS = ["#e94b5a", "#3d8bfd", "#2fb67c", "#f2b33d", "#9b5de5", "#ff7f3f", "#21b3c6", "#e66bb5"];
