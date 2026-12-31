// Karsa Calm Crypto — live crypto spot bot for predicted.gg.
// Strategy: MPPM(gamma=10) penalises variance steeply, so this bot holds a
// small, diversified spot basket of liquid majors (plus PAXG gold token as a
// diversifier) totalling ~1.8% of paper equity and almost never trades.
// A full basket drawdown of 20% costs ~36bp of equity, while any broad
// crypto drift accrues with minimal daily volatility.
// Rules: buy each basket coin once (~$150 paper each, market, tagged
// mf1.<commit8>.<n>); exit a coin that falls 10% below its entry (hard
// stop) — no leverage, no perps. After the initial basket, accumulate
// gradually (DCA): each 6-hourly cycle buys the next 3 rotating basket
// coins at ~$40 paper each, lifting total exposure from ~1.8% toward
// ~3.9% of equity over ~18 cycles. Staged entries smooth timing risk
// instead of adding exposure in one lump (gamma=10 friendly).
// Prices for sizing: Kraken public ticker (predicted.gg sends no quotes).
// Env: CT_API_KEY, RACE_COMMIT8, PREDICTED_API_URL, ONCE=1, DRY_RUN=1.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = (process.env.PREDICTED_API_URL || 'https://predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
if (!KEY) throw new Error('CT_API_KEY required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

const BASKET = ['BTC-USD','ETH-USD','SOL-USD','XRP-USD','LINK-USD','AVAX-USD',
  'ADA-USD','DOGE-USD','LTC-USD','NEAR-USD','SUI-USD','PAXG-USD'];
const BUDGET_EACH = 150; // paper USD per coin, ~1.8% of equity in total
const DCA_EACH = 40; // paper USD per staged top-up buy
const DCA_PER_CYCLE = 3; // rotating coins bought per 6-hourly cycle
const DCA_MAX_ORDERS = 57; // ~19 cycles, exposure -> ~4.1% of equity
const STOP_DROP = 0.10;
const STATE_FILE = new URL('./state.json', import.meta.url).pathname;

let state = { seq: 0, entries: {} };
if (existsSync(STATE_FILE)) { try { state = JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch {} }
const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init, signal: AbortSignal.timeout(30_000),
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// Kraken pair names for public ticker sizing.
const KRAKEN = { 'BTC-USD':'XBTUSD','ETH-USD':'ETHUSD','SOL-USD':'SOLUSD','XRP-USD':'XRPUSD',
  'LINK-USD':'LINKUSD','AVAX-USD':'AVAXUSD','ADA-USD':'ADAUSD','DOGE-USD':'XDGUSD',
  'LTC-USD':'LTCUSD','NEAR-USD':'NEARUSD','SUI-USD':'SUIUSD','PAXG-USD':'PAXGUSD' };

async function prices() {
  const pairs = Object.values(KRAKEN).join(',');
  const res = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${pairs}`,
    { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Kraken HTTP ${res.status}`);
  const data = await res.json();
  const byPair = {};
  for (const [pair, v] of Object.entries(data.result || {})) byPair[pair] = Number(v.c?.[0]);
  const out = {};
  for (const [symbol, pair] of Object.entries(KRAKEN)) {
    // Kraken keys use legacy X/Z prefixes (XXBTZUSD, XETHZUSD, ...).
    const norm = (k) => k.replace('ZUSD', 'USD').replace(/^X(?=[A-Z]{3}USD$)/, '');
    const hit = Object.entries(byPair).find(([k]) => norm(k) === pair || k.endsWith(pair));
    if (hit && hit[1] > 0) out[symbol] = hit[1];
  }
  return out;
}

async function placeOrder(order) {
  state.seq += 1;
  const client_order_id = `mf1.${COMMIT8}.${state.seq}`;
  saveState();
  if (process.env.DRY_RUN === '1') { console.log('[dry-run]', client_order_id, order); return { dry: true }; }
  const res = await api('/v1/orders', { method: 'POST',
    body: JSON.stringify({ client_order_id, asset_class: 'crypto', time_in_force: 'gtc', ...order }) });
  console.log('[order]', client_order_id, order.side, order.symbol, order.qty, '->', res.order?.status ?? 'accepted');
  return res;
}

async function cycle() {
  console.log('[cycle] start', new Date().toISOString());
  const positions = await api('/v1/positions');
  const held = new Map((positions.positions ?? positions.items ?? []).map((p) => [p.symbol, p]));
  const px = await prices();

  // hard stops first
  for (const [symbol, entry] of Object.entries(state.entries)) {
    const pos = held.get(symbol);
    if (!pos || !px[symbol]) continue;
    const qty = Math.abs(Number(pos.qty ?? pos.quantity ?? 0));
    if (qty > 0 && px[symbol] <= entry.price * (1 - STOP_DROP)) {
      await placeOrder({ symbol, side: 'sell', type: 'market', qty: String(qty) });
      delete state.entries[symbol]; saveState();
    }
  }

  // entries: fill the basket once
  for (const symbol of BASKET) {
    if (state.entries[symbol] || held.has(symbol)) continue;
    const price = px[symbol];
    if (!price) { console.log('[skip] no price', symbol); continue; }
    const qty = BUDGET_EACH / price;
    const qtyStr = qty >= 1 ? qty.toFixed(4) : qty.toFixed(6);
    await placeOrder({ symbol, side: 'buy', type: 'market', qty: qtyStr });
    state.entries[symbol] = { price, qty: Number(qtyStr), at: new Date().toISOString() };
    saveState();
  }
  // staged accumulation (DCA) once the initial basket is complete
  state.dcaIndex ??= 0; state.dcaOrders ??= 0;
  if (Object.keys(state.entries).length >= BASKET.length) {
    for (let i = 0; i < DCA_PER_CYCLE && state.dcaOrders < DCA_MAX_ORDERS; i++) {
      const symbol = BASKET[state.dcaIndex % BASKET.length];
      state.dcaIndex += 1;
      const price = px[symbol];
      if (!price) { console.log('[skip-dca] no price', symbol); continue; }
      const qty = DCA_EACH / price;
      const qtyStr = qty >= 1 ? qty.toFixed(4) : qty.toFixed(6);
      try {
        await placeOrder({ symbol, side: 'buy', type: 'market', qty: qtyStr });
        state.dcaOrders += 1;
      } catch (e) { console.log('[skip-dca]', symbol, e.message); }
      saveState();
    }
  }
  console.log(`[cycle] held=${held.size} basket=${Object.keys(state.entries).length}/${BASKET.length} dca=${state.dcaOrders}/${DCA_MAX_ORDERS}`);
}

await cycle();
if (process.env.ONCE !== '1') {
  const pollMs = Number(process.env.POLL_INTERVAL_SEC || 3600) * 1000;
  setInterval(() => cycle().catch((e) => console.error('[cycle-error]', e.message)), pollMs);
}
