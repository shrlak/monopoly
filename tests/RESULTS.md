# 약속의 땅 — mass simulation results

Final run on 2026-12-05 after the four bugs from round 2 were fixed (engine: no trade may leave a debtor with less;
handler: PIN rejoin, wrong-PIN lockout saved, endless/paused rooms kept). `tests/mass-sim.mjs` on 4 worker threads,
`STRICT_KNOWN=1`, every engine call in every game checked by `tests/invariants.mjs`.

| run | games | engine calls | wall time | failures |
|---|---|---|---|---|
| classic, all 384 settings combos, 2–8 players | 30 000 | 14.2 M | 6.7 min | **0** |
| endless, up to 120 rounds, all 96 combos | 20 000 | 28.9 M | 14.5 min | **0** |
| endless multi-day, 1500 rounds, 1–3 day gaps, PIN rejoins, auto-play | 100 | 2.3 M | 85 s | **0** |

No crashes, no stuck or looping game, nobody bankrupt in endless mode, all money explained by events, building stock
always 32 / 12. Debtors still try trades during a debt (20 times across the runs); each one that went through left
the debtor with at least as much raisable value as before.

Game g of each mode is reproducible: `runOne(mode, g, {rounds})` from `tests/worker.mjs` (seed = 1000 + g classic,
50000 + g endless, 90000 + g multiday).

## classic (final) — 30000 games (2026-12-05 21:12 UTC)

- command: `node tests/mass-sim.mjs --games 30000 --mode classic --json /tmp/r-classic.json --quiet`
- wall time 6.7min on 4 worker threads (4 CPUs, Node v22.23.5); 14,207,407 engine calls (35421/s), 1,113,668 rounds; slowest game 2.7 s, longest game 18260 calls
- player counts: 2p 4286, 3p 4286, 4p 4286, 5p 4286, 6p 4286, 7p 4285, 8p 4285; settings combos used 384 of 384 (auction × pot × evenBuild × roundLimit 0/10/20/30 × doubleSalary × wildernessRent × startMoney 1000/1600/3000); some tables with server bots and auto-play
- ended: {"roundLimit":21763,"host":839,"lastStanding":7397,"ended, then restarted in the same call":1}; not ended 0
- **invariant failures: 0 in 0 games; crashes: 0**
- rule checks: rolls 5538185, rents 2239533, botSteps 1877351, supplyEmptyHotel 930572, cards 813710, builds 787658, buys 683040, supplyEmptyHouse 408617, whale 137760, mortgageFees 102035, wildernessNoRent 98173, doubleSalary 80916, feeLifts 69252, pausedRefused 42506, bankrupts 34805, rentTimes 28719, thirdDoubles 18973, cardRolls 14902, diceTimes 14821, rejoins 11174, pinRefused 4509, hotelBreakdowns 3664, buyWaits 1237, bankAuctions 1228, tradesInDebt 2, restartedInCall 1, forgives 0, forgiveRefusedOk 0
- chaos: botPolls 1641879, errors 361648, fuzz 280728, timeouts 57757, roundTrips 53383, pausedRefusals 42509, skips 27904, pauses 21324, rejoins 11174, botErrors 8368, autoOn 5937, rare 5572, wrongPins 4509, dayJumps 0, claims 0
- engine calls by action: roll 4899819, endTurn 4126719, state 1690805, buy 616301, build 526275, bid 373054, proposeTrade 284854, passBid 265294, respondTrade 241430, mortgage 167583, decline 141679, emote 135919, sell 116144, payFine 106024, mortgageFee 82914, payDebt 51723, unmortgage 45550, resume 40568, skipTurn 38736, bankrupt 37362, cancelTrade 36208, useCard 29123, pause 21324, setAuto 15326, kick 10983, claimHost 10693, forgive 10667, settings 8733, nope 8513, ready 8474, start 8454, pickToken 8447, addBot 8427, restart 8390,  8370, endGame 839
- driver (non-fuzz) actions the engine refused: passBid 3580, respondTrade 3327, bid 930, claimHost 431, proposeTrade 98, resume 2; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 271350

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 29705 | 1301 | 1763 | 0.2% | 19.5 | 0.6 | 0.32 | 0 | 0.2% |
| 30 | 14296 | 1560 | 2945 | 3.7% | 26.3 | 2.7 | 2.72 | 0 | 0.2% |
| 60 | 4522 | 2896 | 6043 | 6.3% | 27.5 | 5.0 | 5.54 | 0 | 0.3% |
| 120 | 1170 | 7780 | 13926 | 3.9% | 27.9 | 10.8 | 8.96 | 0 | 0.2% |
| 250 | 214 | 17475 | 26811 | 0.7% | 28.0 | 26.6 | 11.60 | 0 | 0.0% |
| 500 | 65 | 29614 | 41253 | 0.0% | 28.0 | 31.7 | 11.82 | 0 | 0.0% |
| 750 | 35 | 42253 | 59623 | 0.0% | 28.0 | 32.0 | 11.66 | 0 | 0.0% |
| 1000 | 24 | 56120 | 82359 | 0.1% | 28.0 | 31.7 | 11.83 | 0 | 0.0% |
| 1250 | 16 | 66572 | 90732 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |
| 1500 | 9 | 72385 | 98832 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |
| 2000 | 2 | 100207 | 119105 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |

## endless (final) — 20000 games, up to 120 rounds each (2026-12-05 21:26 UTC)

- command: `node tests/mass-sim.mjs --games 20000 --mode endless --rounds 120 --json /tmp/r-endless.json --quiet`
- wall time 14.5min on 4 worker threads (4 CPUs, Node v22.23.5); 28,943,058 engine calls (33293/s), 2,132,055 rounds; slowest game 0.9 s, longest game 2894 calls
- player counts: 2p 2858, 3p 2857, 4p 2857, 5p 2857, 6p 2857, 7p 2857, 8p 2857; settings combos used 180 of 96 (auction × pot × evenBuild × doubleSalary × wildernessRent × startMoney, roundLimit 30 on 1/8 of games); some tables with server bots and auto-play
- ended: {"host":17362,"roundLimit":2464,"lastStanding":174}; not ended 0
- **invariant failures: 0 in 0 games; crashes: 0**
- rule checks: rolls 12240689, botSteps 5144975, rents 3726423, cards 1784576, forgives 1018207, builds 916000, supplyEmptyHotel 846965, buys 511875, whale 307676, wildernessNoRent 204279, doubleSalary 181771, mortgageFees 112061, forgiveRefusedOk 63203, pausedRefused 57923, rentTimes 50220, feeLifts 42980, thirdDoubles 41635, cardRolls 28923, diceTimes 27858, rejoins 14512, supplyEmptyHouse 8736, pinRefused 5878, bankrupts 2456, hotelBreakdowns 110, tradesInDebt 18, bankAuctions 0
- chaos: botPolls 4636461, errors 778095, fuzz 575401, timeouts 78666, roundTrips 72306, pausedRefusals 57923, skips 56071, pauses 28989, botErrors 23384, rejoins 14512, autoOn 7988, wrongPins 5878, rare 5587, dayJumps 0, claims 0
- engine calls by action: roll 10028745, endTurn 8515782, state 4685758, forgive 902998, build 629918, proposeTrade 624323, respondTrade 498664, buy 461149, mortgage 322912, bid 280063, emote 272818, unmortgage 236470, passBid 201677, payFine 181243, sell 148771, decline 134919, mortgageFee 122027, payDebt 101704, skipTurn 76347, cancelTrade 75893, useCard 65147, resume 60761, bankrupt 41623, pause 28989, setAuto 27201, kick 20173, claimHost 19913, restart 17553,  17546, ready 17490, pickToken 17415, addBot 17404, endGame 17362, start 17321, nope 17313, settings 17276
- driver (non-fuzz) actions the engine refused: skipTurn 11053, respondTrade 8855, passBid 2365, bid 597, claimHost 437, proposeTrade 77; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 277868

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 19902 | 1297 | 1773 | 0.2% | 19.5 | 0.7 | 0.34 | 0 | 0.2% |
| 30 | 19705 | 1593 | 3749 | 9.4% | 26.4 | 1.9 | 2.51 | 91 | 3.3% |
| 60 | 17015 | 3423 | 12891 | 29.5% | 27.6 | 1.4 | 5.02 | 1104 | 12.2% |
| 120 | 16521 | 10154 | 40735 | 41.2% | 27.9 | 1.4 | 7.28 | 5908 | 22.0% |

## multiday (final) — 100 games, up to 1500 rounds each (2026-12-05 21:27 UTC)

- command: `node tests/mass-sim.mjs --games 100 --mode multiday --rounds 1500 --json /tmp/r-multi.json --quiet`
- wall time 85s on 4 worker threads (4 CPUs, Node v22.23.5); 2,303,124 engine calls (27145/s), 150,100 rounds; slowest game 6.7 s, longest game 35517 calls
- player counts: 3p 17, 4p 17, 5p 17, 6p 17, 7p 16, 8p 16; settings combos used 96 of 96 (auction × pot × evenBuild × doubleSalary × wildernessRent × startMoney, roundLimit 30 on 1/8 of games); some tables with server bots and auto-play
- ended: {"host":100}; not ended 0
- **invariant failures: 0 in 0 games; crashes: 0**
- rule checks: supplyEmptyHotel 1915580, supplyEmptyHouse 1423431, rolls 957405, botSteps 780274, forgives 344364, rents 165648, cards 138369, whale 24466, wildernessNoRent 18497, doubleSalary 14032, builds 12313, rejoins 7144, mortgageFees 6316, pausedRefused 5215, thirdDoubles 3254, cardRolls 2653, feeLifts 2609, buys 2579, rentTimes 2191, diceTimes 2178, pinRefused 2159, forgiveRefusedOk 601, hotelBreakdowns 25, bankrupts 0, bankAuctions 0
- chaos: botPolls 728314, errors 57350, fuzz 45221, roundTrips 9310, rejoins 7144, pausedRefusals 5215, pauses 4564, timeouts 4521, skips 4407, dayJumps 3911, autoOn 3306, wrongPins 2159, botErrors 1174, claims 740, rare 0
- engine calls by action: state 743073, roll 619103, endTurn 527575, forgive 225186, proposeTrade 31489, respondTrade 21315, emote 19603, build 8275, setAuto 7982, payFine 7459, mortgageFee 7074, unmortgage 6966, mortgage 6919, resume 6268, skipTurn 5827, bankrupt 5168, buy 4756, useCard 4589, pause 4564, cancelTrade 4004, payDebt 2611, bid 2609, sell 2590, passBid 2468, claimHost 2117, decline 1843, ready 1416, nope 1411, pickToken 1399, addBot 1398, settings 1383, start 1348, kick 1345, restart 1302,  1286, endGame 100
- driver (non-fuzz) actions the engine refused: skipTurn 779, respondTrade 364, passBid 15, proposeTrade 7, setAuto 6, bid 2, claimHost 1; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 3713967; longest game spanned 98.1 days of fake clock

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 100 | 1331 | 1859 | 0.2% | 20.6 | 0.9 | 0.36 | 0 | 0.0% |
| 30 | 100 | 1652 | 4026 | 9.3% | 27.3 | 1.1 | 3.11 | 77 | 5.0% |
| 60 | 100 | 3768 | 14916 | 32.9% | 27.9 | 1.2 | 5.82 | 1246 | 13.1% |
| 120 | 100 | 11717 | 50304 | 45.0% | 28.0 | 2.3 | 8.18 | 7387 | 27.7% |
| 250 | 100 | 37706 | 155540 | 31.7% | 28.0 | 10.1 | 10.53 | 29734 | 37.8% |
| 500 | 100 | 104019 | 429969 | 14.8% | 28.0 | 23.7 | 11.80 | 92073 | 47.4% |
| 750 | 100 | 176811 | 734098 | 7.0% | 28.0 | 28.9 | 11.90 | 164497 | 43.7% |
| 1000 | 100 | 247179 | 1027382 | 5.3% | 28.0 | 30.4 | 11.90 | 237269 | 43.7% |
| 1250 | 100 | 309491 | 1294611 | 4.9% | 28.0 | 30.6 | 11.90 | 309688 | 44.2% |
| 1500 | 100 | 369898 | 1531561 | 4.1% | 28.0 | 30.9 | 11.90 | 381895 | 43.2% |


---

# Earlier run, before the fixes (round 2)

The failures below were all bug 4 (a debtor giving value away by trade), since fixed.

## classic — 30000 games (2026-12-05 20:38 UTC)

- command: `node tests/mass-sim.mjs --games 30000 --mode classic`
- wall time 6.9min on 4 worker threads (4 CPUs, Node v22.23.5); 14,204,403 engine calls (34309/s), 1,113,257 rounds; slowest game 2.8 s, longest game 18260 calls
- player counts: 2p 4286, 3p 4286, 4p 4286, 5p 4286, 6p 4286, 7p 4285, 8p 4285; settings combos used 384 of 384 (auction × pot × evenBuild × roundLimit 0/10/20/30 × doubleSalary × wildernessRent × startMoney 1000/1600/3000); some tables with server bots and auto-play
- ended: {"roundLimit":21761,"host":839,"lastStanding":7399,"ended, then restarted in the same call":1}; not ended 0
- **invariant failures: 38 in 37 games; crashes: 0**
  - 38× ENGINE: trade proposed by the debtor went through during the debt and took N of raisable value away (money N, 
- rule checks: rolls 5537055, rents 2239203, botSteps 1875526, supplyEmptyHotel 929776, cards 813545, builds 787416, buys 683052, supplyEmptyHouse 408173, whale 137726, mortgageFees 102024, wildernessNoRent 98137, doubleSalary 80901, feeLifts 69261, pausedRefused 42517, bankrupts 34808, rentTimes 28714, thirdDoubles 18966, cardRolls 14900, diceTimes 14819, rejoins 11172, pinRefused 4508, hotelBreakdowns 3658, buyWaits 1237, bankAuctions 1228, tradesInDebt 40, restartedInCall 1, forgives 0, forgiveRefusedOk 0
- chaos: botPolls 1640237, errors 361510, fuzz 280674, timeouts 57751, roundTrips 53368, pausedRefusals 42520, skips 27900, pauses 21326, rejoins 11172, botErrors 8339, autoOn 5938, rare 5574, wrongPins 4508, dayJumps 0, claims 0
- engine calls by action: roll 4899346, endTurn 4126328, state 1689162, buy 616305, build 526320, bid 373061, proposeTrade 284765, passBid 265293, respondTrade 241316, mortgage 167537, decline 141670, emote 135893, sell 115874, payFine 106021, mortgageFee 82970, payDebt 51693, unmortgage 45568, resume 40568, skipTurn 38734, bankrupt 37357, cancelTrade 36202, useCard 29118, pause 21326, setAuto 15316, kick 10987, claimHost 10694, forgive 10662, settings 8729, nope 8520, ready 8476, start 8452, pickToken 8439, addBot 8426, restart 8384,  8372, endGame 839
- driver (non-fuzz) actions the engine refused: passBid 3580, respondTrade 3299, bid 930, claimHost 431, proposeTrade 97, resume 2; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 271350

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 29705 | 1301 | 1763 | 0.2% | 19.5 | 0.6 | 0.32 | 0 | 0.2% |
| 30 | 14293 | 1560 | 2945 | 3.7% | 26.3 | 2.7 | 2.72 | 0 | 0.2% |
| 60 | 4519 | 2897 | 6043 | 6.2% | 27.5 | 5.0 | 5.54 | 0 | 0.3% |
| 120 | 1166 | 7789 | 13948 | 3.9% | 27.9 | 10.8 | 8.96 | 0 | 0.2% |
| 250 | 214 | 17475 | 26811 | 0.7% | 28.0 | 26.6 | 11.60 | 0 | 0.0% |
| 500 | 65 | 29614 | 41253 | 0.0% | 28.0 | 31.7 | 11.82 | 0 | 0.0% |
| 750 | 35 | 42253 | 59623 | 0.0% | 28.0 | 32.0 | 11.66 | 0 | 0.0% |
| 1000 | 24 | 56120 | 82359 | 0.1% | 28.0 | 31.7 | 11.83 | 0 | 0.0% |
| 1250 | 16 | 66572 | 90732 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |
| 1500 | 9 | 72385 | 98832 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |
| 2000 | 2 | 100207 | 119105 | 0.0% | 28.0 | 32.0 | 12.00 | 0 | 0.0% |

Failures (first ones):

```
seed 2044 (3p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":3000}): ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1000]
  sample {"seed":2044,"step":561,"kind":"move","body":{"action":"respondTrade","tradeId":"t20","accept":true,"playerId":"p34kLEu4"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1000]"]}
seed 2403 (5p {"mode":"classic","auction":false,"pot":false,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":3000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]
  sample {"seed":2403,"step":549,"kind":"move","body":{"action":"respondTrade","tradeId":"t16","accept":true,"playerId":"prab4rYh"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]"]}
seed 2419 (7p {"mode":"classic","auction":false,"pot":false,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1250]
  sample {"seed":2419,"step":659,"kind":"move","body":{"action":"respondTrade","tradeId":"t22","accept":true,"playerId":"pactQffs"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1250]"]}
seed 3345 (2p {"mode":"classic","auction":false,"pot":true,"evenBuild":true,"roundLimit":30,"doubleSalary":true,"wildernessRent":false,"startMoney":3000}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 945]
  sample {"seed":3345,"step":136,"kind":"move","body":{"action":"respondTrade","tradeId":"t3","accept":true,"playerId":"pxacxaCD"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 945]"]}
seed 5761 (3p {"mode":"classic","auction":false,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":3000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1250]
  sample {"seed":5761,"step":512,"kind":"move","body":{"action":"respondTrade","tradeId":"t17","accept":true,"playerId":"pUVrvyDD"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1250]"]}
seed 6055 (3p {"mode":"classic","auction":false,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":true,"startMoney":3000}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1050]
  sample {"seed":6055,"step":256,"kind":"move","body":{"action":"respondTrade","tradeId":"t12","accept":true,"playerId":"pvGMXskQ"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1050]"]}
seed 6093 (6p {"mode":"classic","auction":false,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 750]
  sample {"seed":6093,"step":816,"kind":"move","body":{"action":"respondTrade","tradeId":"t18","accept":true,"playerId":"pZPcEBxK"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 750]"]}
seed 7065 (5p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":false,"wildernessRent":true,"startMoney":3000}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 625 of raisable value away (money 780, squares []) [debt 1900]
  sample {"seed":7065,"step":329,"kind":"move","body":{"action":"respondTrade","tradeId":"t8","accept":true,"playerId":"pnzLhhLn"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 625 of raisable value away (money 780, squares []) [debt 1900]"]}
seed 7130 (7p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":3000}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 625 of raisable value away (money 780, squares []) [debt 1900]
  sample {"seed":7130,"step":448,"kind":"move","body":{"action":"respondTrade","tradeId":"t13","accept":true,"playerId":"pZ7pBNjp"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 625 of raisable value away (money 780, squares []) [debt 1900]"]}
seed 7408 (5p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1700]
  sample {"seed":7408,"step":524,"kind":"move","body":{"action":"respondTrade","tradeId":"t17","accept":true,"playerId":"pC2MX6W5"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1700]"]}
seed 8458 (5p {"mode":"classic","auction":false,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1350]
  sample {"seed":8458,"step":920,"kind":"move","body":{"action":"respondTrade","tradeId":"t29","accept":true,"playerId":"pZkgp8TL"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1350]"]}
seed 9110 (6p {"mode":"classic","auction":true,"pot":false,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":1600}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1150]
  sample {"seed":9110,"step":1243,"kind":"move","body":{"action":"respondTrade","tradeId":"t33","accept":true,"playerId":"pPwHGufS"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1150]"]}
seed 9670 (6p {"mode":"classic","auction":true,"pot":false,"evenBuild":false,"roundLimit":30,"doubleSalary":false,"wildernessRent":true,"startMoney":3000}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 850]
  sample {"seed":9670,"step":403,"kind":"move","body":{"action":"respondTrade","tradeId":"t12","accept":true,"playerId":"pt76KSpM"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 850]"]}
seed 10120 (8p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":1600}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 850]
  sample {"seed":10120,"step":234,"kind":"move","body":{"action":"respondTrade","tradeId":"t8","accept":true,"playerId":"pfFUBU5f"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 850]"]}
seed 10127 (8p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":true,"wildernessRent":true,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 450]
  sample {"seed":10127,"step":581,"kind":"move","body":{"action":"respondTrade","tradeId":"t13","accept":true,"playerId":"pojNni75"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 450]"]}
seed 11818 (5p {"mode":"classic","auction":true,"pot":false,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 545]
  sample {"seed":11818,"step":375,"kind":"move","body":{"action":"respondTrade","tradeId":"t7","accept":true,"playerId":"pcgv8zV3"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 545]"]}
seed 12020 (4p {"mode":"classic","auction":true,"pot":false,"evenBuild":true,"roundLimit":30,"doubleSalary":false,"wildernessRent":true,"startMoney":3000}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 545 of raisable value away (money 680, squares []) [debt 1050]
  sample {"seed":12020,"step":218,"kind":"move","body":{"action":"respondTrade","tradeId":"t12","accept":true,"playerId":"p5Knmxgf"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 545 of raisable value away (money 680, squares []) [debt 1050]"]}
seed 12373 (7p {"mode":"classic","auction":true,"pot":false,"evenBuild":false,"roundLimit":30,"doubleSalary":false,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1900]
  sample {"seed":12373,"step":496,"kind":"move","body":{"action":"respondTrade","tradeId":"t6","accept":true,"playerId":"pNdFp6MC"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 1900]"]}
seed 13130 (8p {"mode":"classic","auction":false,"pot":false,"evenBuild":true,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1000}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 530 of raisable value away (money 530, squares []) [debt 1900]
  sample {"seed":13130,"step":656,"kind":"move","body":{"action":"respondTrade","tradeId":"t26","accept":true,"playerId":"pPGQbXCu"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 530 of raisable value away (money 530, squares []) [debt 1900]"]}
seed 13432 (2p {"mode":"classic","auction":false,"pot":false,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":true,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 535]
  sample {"seed":13432,"step":296,"kind":"move","body":{"action":"respondTrade","tradeId":"t10","accept":true,"playerId":"pUDpThSY"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 535]"]}
seed 15181 (8p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1395]
  sample {"seed":15181,"step":426,"kind":"move","body":{"action":"respondTrade","tradeId":"t6","accept":true,"playerId":"pQGJrwWu"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1395]"]}
seed 15190 (3p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":3000}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1550]
  sample {"seed":15190,"step":537,"kind":"move","body":{"action":"respondTrade","tradeId":"t16","accept":true,"playerId":"pqzXbRdn"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1550]"]}
seed 15479 (5p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1450]
  sample {"seed":15479,"step":826,"kind":"move","body":{"action":"respondTrade","tradeId":"t13","accept":true,"playerId":"pcwAFS4t"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1450]"]}
seed 15481 (7p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 860]
seed 15481 (7p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 750]
  sample {"seed":15481,"step":862,"kind":"move","body":{"action":"respondTrade","tradeId":"t30","accept":true,"playerId":"pabn3vnq"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 860]"]}
seed 17820 (8p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":false,"wildernessRent":true,"startMoney":3000}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 650]
  sample {"seed":17820,"step":882,"kind":"move","body":{"action":"respondTrade","tradeId":"t29","accept":true,"playerId":"pRcrNWWY"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 650]"]}
seed 18207 (3p {"mode":"classic","auction":true,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":true,"wildernessRent":false,"startMoney":1000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]
  sample {"seed":18207,"step":1032,"kind":"move","body":{"action":"respondTrade","tradeId":"t31","accept":true,"playerId":"pGfdGqbV"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]"]}
seed 18769 (5p {"mode":"classic","auction":false,"pot":false,"evenBuild":true,"roundLimit":30,"doubleSalary":true,"wildernessRent":true,"startMoney":1600}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]
  sample {"seed":18769,"step":368,"kind":"move","body":{"action":"respondTrade","tradeId":"t9","accept":true,"playerId":"pboNzGW6"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]"]}
seed 20510 (3p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":1600}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 510]
  sample {"seed":20510,"step":529,"kind":"move","body":{"action":"respondTrade","tradeId":"t9","accept":true,"playerId":"pbPuSmwV"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 510]"]}
seed 20527 (6p {"mode":"classic","auction":true,"pot":true,"evenBuild":true,"roundLimit":0,"doubleSalary":false,"wildernessRent":false,"startMoney":3000}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]
  sample {"seed":20527,"step":714,"kind":"move","body":{"action":"respondTrade","tradeId":"t19","accept":true,"playerId":"p4HKhpAC"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]"]}
seed 22170 (4p {"mode":"classic","auction":false,"pot":true,"evenBuild":false,"roundLimit":0,"doubleSalary":false,"wildernessRent":true,"startMoney":1600}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 625 of raisable value away (money 780, squares []) [debt 1900]
```


## endless — 20000 games, up to 120 rounds each (2026-12-05 20:52 UTC)

- command: `node tests/mass-sim.mjs --games 20000 --mode endless --rounds 120`
- wall time 14.1min on 4 worker threads (4 CPUs, Node v22.23.5); 28,942,689 engine calls (34233/s), 2,132,031 rounds; slowest game 0.9 s, longest game 2894 calls
- player counts: 2p 2858, 3p 2857, 4p 2857, 5p 2857, 6p 2857, 7p 2857, 8p 2857; settings combos used 180 of 96 (auction × pot × evenBuild × doubleSalary × wildernessRent × startMoney, roundLimit 30 on 1/8 of games); some tables with server bots and auto-play
- ended: {"host":17362,"roundLimit":2464,"lastStanding":174}; not ended 0
- **invariant failures: 201 in 193 games; crashes: 0**
  - 201× ENGINE: trade proposed by the debtor went through during the debt and took N of raisable value away (money N, 
- rule checks: rolls 12240638, botSteps 5144830, rents 3726028, cards 1784488, forgives 1018076, builds 916201, supplyEmptyHotel 842751, buys 511861, whale 307836, wildernessNoRent 204361, doubleSalary 181698, mortgageFees 112136, forgiveRefusedOk 63233, pausedRefused 57884, rentTimes 50207, feeLifts 42978, thirdDoubles 41618, cardRolls 28915, diceTimes 27851, rejoins 14513, supplyEmptyHouse 8736, pinRefused 5880, bankrupts 2452, tradesInDebt 219, hotelBreakdowns 110, bankAuctions 0
- chaos: botPolls 4636697, errors 777311, fuzz 575438, timeouts 78638, roundTrips 72297, pausedRefusals 57884, skips 56036, pauses 28974, botErrors 23058, rejoins 14513, autoOn 7997, wrongPins 5880, rare 5588, dayJumps 0, claims 0
- engine calls by action: roll 10028852, endTurn 8515975, state 4685981, forgive 903002, build 629789, proposeTrade 624295, respondTrade 497762, buy 461149, mortgage 322969, bid 280022, emote 272802, unmortgage 236505, passBid 201662, payFine 181253, sell 148892, decline 134940, mortgageFee 122013, payDebt 101706, skipTurn 76294, cancelTrade 75914, useCard 65159, resume 60759, bankrupt 41638, pause 28974, setAuto 27211, kick 20163, claimHost 19902,  17561, restart 17557, ready 17492, pickToken 17417, addBot 17409, endGame 17362, nope 17330, start 17309, settings 17276
- driver (non-fuzz) actions the engine refused: skipTurn 11052, respondTrade 8529, passBid 2365, bid 597, claimHost 438, proposeTrade 77; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 277868

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 19902 | 1297 | 1773 | 0.2% | 19.5 | 0.7 | 0.34 | 0 | 0.2% |
| 30 | 19705 | 1593 | 3749 | 9.4% | 26.4 | 1.9 | 2.51 | 91 | 3.3% |
| 60 | 17015 | 3423 | 12893 | 29.5% | 27.6 | 1.4 | 5.02 | 1104 | 12.2% |
| 120 | 16521 | 10156 | 40740 | 41.3% | 27.9 | 1.4 | 7.28 | 5909 | 22.0% |

Failures (first ones):

```
seed 50036 (3p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 450]
  sample {"seed":50036,"step":1007,"kind":"move","body":{"action":"respondTrade","tradeId":"t22","accept":true,"playerId":"ps9GLB75"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 450]"]}
seed 50048 (8p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1600,"roundLimit":0}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 950]
  sample {"seed":50048,"step":1165,"kind":"move","body":{"action":"respondTrade","tradeId":"t35","accept":true,"playerId":"pvxdhGqo"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 950]"]}
seed 50052 (5p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1900]
  sample {"seed":50052,"step":1402,"kind":"move","body":{"action":"respondTrade","tradeId":"t41","accept":true,"playerId":"pUmLDaNT"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1900]"]}
seed 50054 (7p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1700]
  sample {"seed":50054,"step":1815,"kind":"move","body":{"action":"respondTrade","tradeId":"t41","accept":true,"playerId":"pp6JFxYk"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1700]"]}
seed 50152 (7p {"mode":"endless","auction":true,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1600,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1250]
  sample {"seed":50152,"step":1948,"kind":"move","body":{"action":"respondTrade","tradeId":"t41","accept":true,"playerId":"pGA6M3vw"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1250]"]}
seed 50156 (4p {"mode":"endless","auction":true,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 1250]
  sample {"seed":50156,"step":1353,"kind":"move","body":{"action":"respondTrade","tradeId":"t49","accept":true,"playerId":"peNZX4DZ"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 1250]"]}
seed 50186 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1550]
seed 50186 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1250]
seed 50186 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1350]
  sample {"seed":50186,"step":619,"kind":"move","body":{"action":"respondTrade","tradeId":"t13","accept":true,"playerId":"pXZK9hzC"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1550]"]}
seed 50224 (2p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 450]
  sample {"seed":50224,"step":284,"kind":"move","body":{"action":"respondTrade","tradeId":"t8","accept":true,"playerId":"poDzccdx"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 450]"]}
seed 50208 (7p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":false,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1700]
  sample {"seed":50208,"step":552,"kind":"move","body":{"action":"respondTrade","tradeId":"t24","accept":true,"playerId":"pwNPsymN"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1700]"]}
seed 50339 (5p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1900]
  sample {"seed":50339,"step":1557,"kind":"move","body":{"action":"respondTrade","tradeId":"t45","accept":true,"playerId":"pCj87mmL"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1900]"]}
seed 50429 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":false,"wildernessRent":true,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]
  sample {"seed":50429,"step":1161,"kind":"move","body":{"action":"respondTrade","tradeId":"t21","accept":true,"playerId":"pMtZkimE"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]"]}
seed 50436 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]
  sample {"seed":50436,"step":488,"kind":"move","body":{"action":"respondTrade","tradeId":"t8","accept":true,"playerId":"pbDbyXsj"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1900]"]}
seed 50606 (6p {"mode":"endless","auction":false,"pot":true,"evenBuild":false,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1150]
  sample {"seed":50606,"step":1491,"kind":"move","body":{"action":"respondTrade","tradeId":"t29","accept":true,"playerId":"pUZYjCmQ"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1150]"]}
seed 50657 (8p {"mode":"endless","auction":false,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]
  sample {"seed":50657,"step":798,"kind":"move","body":{"action":"respondTrade","tradeId":"t13","accept":true,"playerId":"pJ9ddS9q"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1050]"]}
seed 50660 (4p {"mode":"endless","auction":false,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 680 of raisable value away (money 850, squares []) [debt 1550]
  sample {"seed":50660,"step":345,"kind":"move","body":{"action":"respondTrade","tradeId":"t14","accept":true,"playerId":"p3YNcuzT"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 680 of raisable value away (money 850, squares []) [debt 1550]"]}
seed 50724 (5p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 170 of raisable value away (money 170, squares [11]) [debt 850]
  sample {"seed":50724,"step":962,"kind":"move","body":{"action":"forgive","playerId":"pa7Fjm4S"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 170 of raisable value away (money 170, squares [11]) [debt 850]"]}
seed 50888 (8p {"mode":"endless","auction":true,"pot":true,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1600,"roundLimit":0}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 450]
  sample {"seed":50888,"step":2241,"kind":"move","body":{"action":"respondTrade","tradeId":"t63","accept":true,"playerId":"phRDPZ5U"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 450]"]}
seed 50984 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 1450]
  sample {"seed":50984,"step":578,"kind":"move","body":{"action":"respondTrade","tradeId":"t20","accept":true,"playerId":"pzAKEeqf"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 1450]"]}
seed 51024 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1050]
  sample {"seed":51024,"step":672,"kind":"move","body":{"action":"respondTrade","tradeId":"t27","accept":true,"playerId":"pTZ6ekUm"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1050]"]}
seed 51026 (6p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1050]
  sample {"seed":51026,"step":1720,"kind":"move","body":{"action":"respondTrade","tradeId":"t42","accept":true,"playerId":"prWSp6Gw"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 1050]"]}
seed 51076 (7p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":false,"startMoney":1600,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 750]
  sample {"seed":51076,"step":1090,"kind":"move","body":{"action":"respondTrade","tradeId":"t24","accept":true,"playerId":"pPCq3oDt"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 750]"]}
seed 51164 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 750]
  sample {"seed":51164,"step":1354,"kind":"move","body":{"action":"respondTrade","tradeId":"t37","accept":true,"playerId":"pkxLTuv7"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 280 of raisable value away (money 280, squares []) [debt 750]"]}
seed 51196 (8p {"mode":"endless","auction":false,"pot":true,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 4 bots): ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 1250]
  sample {"seed":51196,"step":753,"kind":"move","body":{"action":"respondTrade","tradeId":"t25","accept":true,"playerId":"pFyJB3kz"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 1250]"]}
seed 51614 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":false,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1700]
  sample {"seed":51614,"step":1096,"kind":"move","body":{"action":"respondTrade","tradeId":"t40","accept":true,"playerId":"pLNB89vj"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1700]"]}
seed 52032 (4p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1350]
  sample {"seed":52032,"step":866,"kind":"move","body":{"action":"respondTrade","tradeId":"t21","accept":true,"playerId":"pr4EPaZE"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1350]"]}
seed 52172 (4p {"mode":"endless","auction":true,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}, 2 bots): ENGINE: trade proposed by the debtor went through during the debt and took 380 of raisable value away (money 380, squares []) [debt 950]
  sample {"seed":52172,"step":1419,"kind":"move","body":{"action":"respondTrade","tradeId":"t34","accept":true,"playerId":"pEH2phq5"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 380 of raisable value away (money 380, squares []) [debt 950]"]}
seed 52313 (5p {"mode":"endless","auction":true,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1350]
  sample {"seed":52313,"step":452,"kind":"move","body":{"action":"respondTrade","tradeId":"t8","accept":true,"playerId":"pvj5Fori"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1350]"]}
seed 52328 (6p {"mode":"endless","auction":true,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 585 of raisable value away (money 730, squares []) [debt 1700]
  sample {"seed":52328,"step":433,"kind":"move","body":{"action":"respondTrade","tradeId":"t16","accept":true,"playerId":"p2fUEGBJ"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 585 of raisable value away (money 730, squares []) [debt 1700]"]}
seed 52412 (6p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 3 bots): ENGINE: trade proposed by the debtor went through during the debt and took 630 of raisable value away (money 630, squares []) [debt 1050]
  sample {"seed":52412,"step":1078,"kind":"move","body":{"action":"respondTrade","tradeId":"t33","accept":true,"playerId":"pb8x8uZq"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 630 of raisable value away (money 630, squares []) [debt 1050]"]}
```


## multiday — 100 games, up to 1500 rounds each (2026-12-05 20:54 UTC)

- command: `node tests/mass-sim.mjs --games 100 --mode multiday --rounds 1500`
- wall time 84s on 4 worker threads (4 CPUs, Node v22.23.5); 2,305,576 engine calls (27498/s), 150,100 rounds; slowest game 6.5 s, longest game 35517 calls
- player counts: 3p 17, 4p 17, 5p 17, 6p 17, 7p 16, 8p 16; settings combos used 96 of 96 (auction × pot × evenBuild × doubleSalary × wildernessRent × startMoney, roundLimit 30 on 1/8 of games); some tables with server bots and auto-play
- ended: {"host":100}; not ended 0
- **invariant failures: 16 in 13 games; crashes: 0**
  - 16× ENGINE: trade proposed by the debtor went through during the debt and took N of raisable value away (money N, 
- rule checks: supplyEmptyHotel 1923594, supplyEmptyHouse 1445309, rolls 957580, botSteps 783342, forgives 346535, rents 164956, cards 138305, whale 24425, wildernessNoRent 18460, doubleSalary 13986, builds 12395, rejoins 7106, mortgageFees 6305, pausedRefused 5217, thirdDoubles 3227, cardRolls 2652, feeLifts 2608, buys 2579, rentTimes 2193, diceTimes 2176, pinRefused 2173, forgiveRefusedOk 613, hotelBreakdowns 24, tradesInDebt 16, bankrupts 0, bankAuctions 0
- chaos: botPolls 731297, errors 57429, fuzz 45366, roundTrips 9300, rejoins 7106, pausedRefusals 5217, pauses 4570, timeouts 4495, skips 4381, dayJumps 3910, autoOn 3345, wrongPins 2173, botErrors 1127, claims 754, rare 0
- engine calls by action: state 746026, roll 618457, endTurn 526852, forgive 226054, proposeTrade 31491, respondTrade 21198, emote 19582, build 8310, setAuto 8056, payFine 7450, mortgageFee 7071, unmortgage 6933, mortgage 6890, resume 6294, skipTurn 5789, bankrupt 5174, buy 4773, useCard 4598, pause 4570, cancelTrade 4023, sell 2621, bid 2620, payDebt 2620, passBid 2479, claimHost 2123, decline 1874, ready 1428, nope 1416, pickToken 1394, addBot 1378, settings 1364, kick 1355, start 1342, restart 1324,  1268, endGame 100
- driver (non-fuzz) actions the engine refused: skipTurn 774, respondTrade 322, passBid 15, proposeTrade 8, setAuto 5, bid 2, claimHost 1; steps not verifiable (events beyond the 40-event window): 0
- richest player ever: 3713967; longest game spanned 98.1 days of fake clock

Economy (means over games at round checkpoints):

| round | games | cash/player | richest | mortgaged | owned sq | 기도처 | 성전 | forgiven/player | at 0 cash |
|---|---|---|---|---|---|---|---|---|---|
| 10 | 100 | 1331 | 1859 | 0.2% | 20.6 | 0.9 | 0.36 | 0 | 0.0% |
| 30 | 100 | 1652 | 4026 | 9.3% | 27.3 | 1.1 | 3.11 | 77 | 5.0% |
| 60 | 100 | 3768 | 14916 | 32.9% | 27.9 | 1.2 | 5.82 | 1246 | 13.1% |
| 120 | 100 | 11718 | 50338 | 45.0% | 28.0 | 2.3 | 8.18 | 7392 | 27.4% |
| 250 | 100 | 37739 | 155574 | 31.9% | 28.0 | 10.2 | 10.54 | 29785 | 37.5% |
| 500 | 100 | 104270 | 431575 | 13.6% | 28.0 | 24.4 | 11.84 | 92192 | 47.9% |
| 750 | 100 | 178425 | 739485 | 6.8% | 28.0 | 29.0 | 11.90 | 165479 | 44.6% |
| 1000 | 100 | 248112 | 1032382 | 5.1% | 28.0 | 30.5 | 11.90 | 239020 | 44.4% |
| 1250 | 100 | 309831 | 1290521 | 5.7% | 28.0 | 30.6 | 11.90 | 312321 | 44.4% |
| 1500 | 100 | 368838 | 1524192 | 4.3% | 28.0 | 30.9 | 11.90 | 383569 | 42.0% |

Failures (first ones):

```
seed 90008 (5p {"mode":"endless","auction":true,"pot":true,"evenBuild":false,"doubleSalary":false,"wildernessRent":false,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1050]
  sample {"seed":90008,"step":2398,"kind":"move","body":{"action":"respondTrade","tradeId":"t53","accept":true,"playerId":"p5JHcgBx"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 1050]"]}
seed 90014 (5p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1250]
seed 90014 (5p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 850]
  sample {"seed":90014,"step":9153,"kind":"move","body":{"action":"respondTrade","tradeId":"t204","accept":true,"playerId":"pH3rWwnh"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1250]"]}
seed 90021 (6p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":false,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 650]
  sample {"seed":90021,"step":12666,"kind":"move","body":{"action":"respondTrade","tradeId":"t263","accept":true,"playerId":"pQYfJLtH"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 650]"]}
seed 90030 (3p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 650]
  sample {"seed":90030,"step":2451,"kind":"move","body":{"action":"respondTrade","tradeId":"t57","accept":true,"playerId":"pymss7rs"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 650]"]}
seed 90037 (4p {"mode":"endless","auction":false,"pot":true,"evenBuild":false,"doubleSalary":false,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1190]
  sample {"seed":90037,"step":6282,"kind":"move","body":{"action":"respondTrade","tradeId":"t121","accept":true,"playerId":"pMXgSVZq"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1190]"]}
seed 90049 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1550]
seed 90049 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 130 of raisable value away (money 130, squares []) [debt 1450]
  sample {"seed":90049,"step":4103,"kind":"move","body":{"action":"respondTrade","tradeId":"t99","accept":true,"playerId":"p2C7p94N"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 230 of raisable value away (money 230, squares []) [debt 1550]"]}
seed 90052 (7p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 440]
seed 90052 (7p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 145 of raisable value away (money 180, squares []) [debt 450]
  sample {"seed":90052,"step":6037,"kind":"move","body":{"action":"respondTrade","tradeId":"t118","accept":true,"playerId":"pmHHqcYv"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 180 of raisable value away (money 180, squares []) [debt 440]"]}
seed 90078 (3p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":1600,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 450]
  sample {"seed":90078,"step":5457,"kind":"move","body":{"action":"respondTrade","tradeId":"t116","accept":true,"playerId":"pVszTEhP"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 450]"]}
seed 90079 (4p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1190]
  sample {"seed":90079,"step":6433,"kind":"move","body":{"action":"respondTrade","tradeId":"t134","accept":true,"playerId":"pZTVfQCy"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 185 of raisable value away (money 230, squares []) [debt 1190]"]}
seed 90077 (8p {"mode":"endless","auction":true,"pot":false,"evenBuild":true,"doubleSalary":false,"wildernessRent":true,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1700]
  sample {"seed":90077,"step":8813,"kind":"move","body":{"action":"respondTrade","tradeId":"t186","accept":true,"playerId":"pFaDxAUm"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 265 of raisable value away (money 330, squares []) [debt 1700]"]}
seed 90088 (7p {"mode":"endless","auction":false,"pot":false,"evenBuild":true,"doubleSalary":true,"wildernessRent":true,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1150]
  sample {"seed":90088,"step":2252,"kind":"move","body":{"action":"respondTrade","tradeId":"t62","accept":true,"playerId":"ph2AxT9h"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 330 of raisable value away (money 330, squares []) [debt 1150]"]}
seed 90091 (4p {"mode":"endless","auction":false,"pot":false,"evenBuild":false,"doubleSalary":true,"wildernessRent":false,"startMoney":3000,"roundLimit":0}, 1 bots): ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 860]
  sample {"seed":90091,"step":11490,"kind":"move","body":{"action":"respondTrade","tradeId":"t244","accept":true,"playerId":"pBwafCu9"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 105 of raisable value away (money 130, squares []) [debt 860]"]}
seed 90095 (8p {"mode":"endless","auction":false,"pot":true,"evenBuild":false,"doubleSalary":true,"wildernessRent":true,"startMoney":1000,"roundLimit":0}): ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 850]
  sample {"seed":90095,"step":3762,"kind":"move","body":{"action":"respondTrade","tradeId":"t78","accept":true,"playerId":"pZbrkuum"},"fails":["ENGINE: trade proposed by the debtor went through during the debt and took 225 of raisable value away (money 280, squares []) [debt 850]"]}
```
