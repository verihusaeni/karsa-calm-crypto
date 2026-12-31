# karsa-calm-crypto

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/verihusaeni/karsa-calm-crypto/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/verihusaeni/karsa-calm-crypto/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Low-variance crypto spot basket bot for the predicted.gg paper-trading race.

MPPM(gamma = 10) penalises variance steeply, so the bot holds a small,
diversified spot basket of liquid majors (BTC, ETH, SOL, XRP, LINK, AVAX,
ADA, DOGE, LTC, NEAR, SUI) plus PAXG as a gold diversifier — about 1.8% of
paper equity in total, no leverage, no perps. Each coin is bought once
(~$150 paper), then accumulated gradually (DCA): every 6-hourly cycle buys
the next 3 rotating basket coins at ~$40 paper each, lifting exposure
toward ~3.9% of equity over ~18 cycles, with a 10% hard stop per coin.

- `main.ts` — sandbox entrypoint, copies `PREDICTED.json` to `/output/`.
- `node/bot.mjs` — the live bot (Node 22+, stdlib only). Env: `CT_API_KEY`,
  `RACE_COMMIT8`, optional `ONCE=1`, `DRY_RUN=1`.
- `PREDICTED.json` — bind-by-receipt linking this entry to the fresh
  predicted.gg agent `karsa-calm-crypto`.

Paper trading only; no real money moves.
