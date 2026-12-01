# makefun-btc-race-24h-20261201-1800

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/slowlyor/makefun-btc-race-24h-20261201-1800/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/slowlyor/makefun-btc-race-24h-20261201-1800/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A long-only momentum bot for make.fun's **Race a BTC trading bot live for 24 hours**
([btc-race-24h-20261201-1800](https://make.fun/bounty/btc-race-24h-20261201-1800), $100 pot).
It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars from
an Orca Whirlpool, starting with $1,000 of paper money. Simulation only — no real
funds. Dev-window net PnL **+$31.93 USDC**.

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

## Run it

From the unpacked kit directory, grade the bot locally:

```
node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver docker
```

The bot needs no API keys and no network access at runtime — it reads the replay
bars the kit driver supplies and emits orders deterministically, so the same
command reproduces the same grade on any machine.

## Links

- Bounty: https://make.fun/bounty/btc-race-24h-20261201-1800
- Referral: https://make.fun/?ref=vxw5vmyv&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800 (code `vxw5vmyv`)

## License

MIT — see `LICENSE`.
