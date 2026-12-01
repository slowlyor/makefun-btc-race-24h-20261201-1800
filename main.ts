// Breakout + dip-rebound BTC bot for make.fun btc-race-24h-20261201-1800.
//
// Strategy (designed from the kit's dev window, not copied from any baseline):
//   * One asset (CBBTC vs USDC), long only, at most one open position, full size.
//   * Two entry modes, both gated by a 30-bar cooldown after any sell:
//       A. Range breakout: when the latest close prints above every close of the
//          previous 120 minutes by at least 5 bps, the market has broken out of its
//          recent range — buy with all available cash.
//       B. Dip rebound: when the price has fallen at least 40 bps over the last
//          30 minutes but is still above its 240-minute average (an uptrend that
//          just dipped), buy the dip with all available cash.
//   * Exits, decided on each new close:
//       - trailing stop: sell everything once the close falls 100 bps (1%) below
//         the highest close seen since entry;
//       - dip entries additionally take profit at +80 bps above the entry fill.
//   * A full-size round trip costs ~26 bps in fees, slippage and impact, so both
//     entries only fire on moves that are large relative to that cost, and the
//     30-bar cooldown keeps the bot from churning in a sideways market.
//   * Deterministic: no randomness, no wall clock, no environment reads; every
//     decision comes from the bars the harness sent. Prices are compared as raw
//     integer units, so no scale conversion is needed for ratios.
//
// Protocol: agent-fun/bars-replay/v1 via the kit SDK shim in vendor/.
// Orders decided on a batch fill at the next bar's open; max_slippage_bps of 150
// bounds how far the fill may move from the latest close we were sent.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy parameters (in basis points unless noted).
const BREAKOUT_LOOKBACK = 120; // minutes of closes the breakout must exceed
const BREAKOUT_EDGE_BPS = 5; // close must beat the range high by this much
const DIP_LOOKBACK = 30; // minutes over which the dip is measured
const DIP_DROP_BPS = 40; // minimum 30-minute drop that counts as a dip
const TREND_LOOKBACK = 240; // minutes for the uptrend average in dip mode
const TRAIL_STOP_BPS = 100; // sell when the close trails the peak by this much
const DIP_TAKE_PROFIT_BPS = 80; // dip entries bank profit at this gain
const REENTRY_COOLDOWN = 30; // bars to wait after a sell before buying again
const MAX_SLIPPAGE_BPS = 150; // reject a fill that moved this far from the close

// The position we hold, tracked from our own decisions (the account the harness
// sends each batch is the authority for cash and quantity). The entry fill price
// is read back from the fills each batch reports, so exits are measured against
// the price actually paid, not the close the buy was decided on.
let entryClose = 0; // close at the bar the buy was decided on
let entryFill = 0; // price the buy actually filled at (0 until the fill lands)
let peakClose = 0; // highest close seen while holding
let mode: 'breakout' | 'dip' | '' = ''; // which entry mode opened the position
let cooldownUntil = -1; // seq before which no new buy is allowed
let havePosition = false;

// History of closes, one per bar that carried CBBTC, as plain numbers.
const closes: number[] = [];

function rangeHigh(from: number, to: number): number {
  let hi = 0;
  for (let i = from; i < to; i++) if (closes[i] > hi) hi = closes[i];
  return hi;
}

function average(from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += closes[i];
  return sum / (to - from);
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    // Only act on a fresh bar for our symbol; a batch without CBBTC carries no
    // new information, and during warm-up no order may trade anyway.
    if (!batch.bars.some((b) => b.symbol === SYMBOL)) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(Number(close));
    const n = closes.length;
    const idx = n - 1;

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : pos.qty;
    havePosition = qty > 0n;
    // Pick up the price our buy actually filled at, for exits measured in bps.
    for (const f of batch.fills) {
      if (f.symbol === SYMBOL && f.side === 'buy' && f.status === 'filled') entryFill = Number(f.price);
    }
    if (havePosition && peakClose > 0) {
      if (Number(close) > peakClose) peakClose = Number(close);
    }

    // --- exits -------------------------------------------------------------
    if (havePosition) {
      const c = Number(close);
      const trailHit = peakClose > 0 && ((peakClose - c) / peakClose) * 10_000 >= TRAIL_STOP_BPS;
      const dipProfit =
        mode === 'dip' && entryFill > 0 && ((c - entryFill) / entryFill) * 10_000 >= DIP_TAKE_PROFIT_BPS;
      if (trailHit || dipProfit) {
        cooldownUntil = state.seq + REENTRY_COOLDOWN;
        havePosition = false;
        mode = '';
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // --- entries -----------------------------------------------------------
    if (state.warmingUp) return [];
    if (state.seq <= cooldownUntil) return [];
    if (state.cash <= 0n) return [];

    const c = Number(close);
    // Mode A: range breakout above the previous 120 closes.
    if (n > BREAKOUT_LOOKBACK) {
      const hi = rangeHigh(n - 1 - BREAKOUT_LOOKBACK, n - 1);
      if (hi > 0 && ((c - hi) / hi) * 10_000 >= BREAKOUT_EDGE_BPS) {
        entryClose = c;
        peakClose = c;
        mode = 'breakout';
        havePosition = true;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    // Mode B: sharp dip inside a longer uptrend.
    if (n > TREND_LOOKBACK && n > DIP_LOOKBACK) {
      const dropBps = ((closes[n - 1 - DIP_LOOKBACK] - c) / closes[n - 1 - DIP_LOOKBACK]) * 10_000;
      if (dropBps >= DIP_DROP_BPS && c > average(n - TREND_LOOKBACK, n)) {
        entryClose = c;
        peakClose = c;
        mode = 'dip';
        havePosition = true;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
