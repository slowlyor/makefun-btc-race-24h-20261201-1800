# makefun-btc-race-24h-20261201-1800

A long-only momentum bot for make.fun's **Race a BTC trading bot live for 24 hours**
(`btc-race-24h-20261201-1800`, $100 pot). It trades Coinbase Wrapped BTC (cbBTC)
against USDC on 1-minute on-chain bars from an Orca Whirlpool, starting with
$1,000 of paper money. Simulation only — no real funds.

## Strategy

1-minute closes are noisy (~7 bps of 1-minute stdev on the dev window) and a full
round trip costs ~26 bps in fees, slippage and impact, so fast signals just churn.
This bot only trades when the medium-term trend is strong, with two entry legs:

- **Fast leg:** the trailing 60-minute return exceeds +110 bps.
- **Slow leg:** the trailing 240-minute return exceeds +40 bps while the 60-minute
  return is still positive (+10 bps) — fires in steadier uptrends where the fast
  leg never triggers.

It sells everything when the trailing 60-minute return falls below −80 bps, when
the trailing 240-minute return falls below −60 bps, or when the price drops 3%
below the entry fill. It buys with the full cash balance and never shorts.

## Dev-window result (official local grade)

- **Net PnL: +$31.93 USDC** (return +3.19%), 1 round trip (buy bar 187, sell bar 1173)
- Max drawdown 1.11%, fees $0.81, 0 rejected orders, guardrails met
- Beats every house baseline on the dev window: momentum +$29.67, buy-and-hold
  +$25.26, ema-cross −$107.37, hold-cash $0.00

## Layout

- `main.ts` — the bot (Node 22, erasable TypeScript, stdlib only). Speaks
  `agent-fun/bars-replay/v1` via `vendor/makefun-bars.ts` (byte-identical copy of
  the kit's SDK shim).
- `vendor/makefun-bars.ts` — the kit's bars-replay shim.
- `.makefun/owner.json` — claim file naming the entry wallet.

## Local grade

From the unpacked kit directory:

```
node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver docker
```

## Referral

Built for make.fun — referral code `vxw5vmyv` (https://make.fun/r/vxw5vmyv).

## License

MIT — see `LICENSE`.
