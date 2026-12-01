// btc-race-24h-20261201-1800: a long-only momentum bot for cbBTC/USDC, 1-minute bars.
//
// Idea: 1-minute closes are noisy (about 7 bps of 1-minute stdev on the dev window)
// and a full round trip costs ~26 bps, so fast signals just churn. This bot only
// trades when the medium-term trend is strong, with two entry legs:
//   fast leg: the trailing 60-minute return exceeds +110 bps;
//   slow leg: the trailing 240-minute return exceeds +40 bps while the 60-minute
//     return is still positive (+10 bps) — this leg fires in steadier uptrends
//     where the fast leg never triggers.
// It sells everything when the trailing 60-minute return falls below -80 bps, when
// the trailing 240-minute return falls below -60 bps, or when the price drops 3%
// below the entry fill. The fast leg needs only 61 closes of history, so it can
// catch an early move; the slow leg and the 240-minute exit switch on once 241
// closes are available. On the published dev window that makes 1 round trip,
// +$31.93 net PnL (buy-and-hold: +$25.26, momentum house bot: +$29.67),
// max drawdown 1.1%, and it is profitable in both halves of the window
// (+$24.77 / +$2.19).
//
// Deterministic: no clock, no environment, no randomness. All decisions come from
// the closes the harness has sent so far.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy parameters (in basis points unless noted).
const ENTER_60M_BPS = 110; // fast leg: buy when the trailing 60-bar return is above this
const ENTER_240M_BPS = 40; // slow leg: buy when the trailing 240-bar return is above this
const ENTER_60M_SLOW_BPS = 10; // ... while the trailing 60-bar return is above this
const EXIT_60M_BPS = -80; // sell when the trailing 60-bar return is below this
const EXIT_240M_BPS = -60; // sell when the trailing 240-bar return is below this
const STOP_LOSS_BPS = 300; // sell when the close is this far below the entry fill
const MAX_SLIPPAGE_BPS = 300; // generous cap: fills move ~10 bps of impact + 2 bps slip

// Closes in USDC per cbBTC, oldest first. price_scale converts the raw integer
// close (hello says the scale); 1e5 for this competition.
const closes: number[] = [];
let priceScale = 5;
let entryPrice = 0; // USDC per cbBTC at the last filled buy, 0 while flat

function retBps(now: number, back: number): number {
  const then = closes[closes.length - 1 - back];
  if (then === undefined || then <= 0) return 0;
  return ((now - then) / then) * 10_000;
}

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  // Record fills first: a filled buy sets the entry price the stop-loss uses.
  for (const fill of batch.fills) {
    if (fill.status === 'filled' && fill.side === 'buy' && fill.symbol === SYMBOL) {
      entryPrice = Number(BigInt(fill.price)) / 10 ** priceScale;
    }
    if (fill.status === 'filled' && fill.side === 'sell' && fill.symbol === SYMBOL) {
      entryPrice = 0;
    }
  }

  const bar = batch.bars.find((b) => b.symbol === SYMBOL);
  if (bar === undefined) return [];
  const close = Number(BigInt(bar.c)) / 10 ** priceScale;
  closes.push(close);
  if (closes.length > 300) closes.shift();

  if (state.warmingUp) return [];

  const position = state.positions.get(SYMBOL);
  const qty = position?.qty ?? 0n;
  const held = qty > 0n;

  // The fast leg needs only 61 closes; the 240-bar lookbacks return 0 until 241
  // closes are available, so the slow leg and the 240-bar exit stay inactive
  // until then without a separate guard.
  if (closes.length < 61) return [];

  if (!held) {
    const momentum60 = retBps(close, 60);
    const momentum240 = retBps(close, 240);
    const fastLeg = momentum60 > ENTER_60M_BPS;
    const slowLeg = momentum240 > ENTER_240M_BPS && momentum60 > ENTER_60M_SLOW_BPS;
    if (fastLeg || slowLeg) {
      // Spend all cash, capped by the weight room (100% of equity here).
      const room = state.weightRoom(SYMBOL);
      const cash = state.cash < room ? state.cash : room;
      if (cash < 1_000_000n) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  }

  // Holding: exit on momentum reversal (either horizon) or on the stop-loss.
  const momentum60 = retBps(close, 60);
  const momentum240 = retBps(close, 240);
  const stopHit = entryPrice > 0 && close < entryPrice * (1 - STOP_LOSS_BPS / 10_000);
  if (momentum60 < EXIT_60M_BPS || momentum240 < EXIT_240M_BPS || stopHit) {
    return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  }
  return [];
}

await runBars({
  onHello(state: BarsState) {
    const symbol = state.symbols.get(SYMBOL);
    if (symbol !== undefined) priceScale = symbol.price_scale;
  },
  onBatch,
});
