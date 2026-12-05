# makefun-token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/932798562-hash/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/932798562-hash/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over the sealed DefiLlama snapshot of 14 November 2026, v3. It ranks 198 launchable pre-token protocols by expected implied value: a regression fitted on the protocols that already trade — every candidate term kept or dropped by held-out validation — times each protocol's launch odds from a **survival model**: a logistic curve for the probability of having launched by a given age, fitted on all 645 protocols whose listing day is known, with the winner chosen by held-out Brier score and its Brier scores (holdout, walk-forward, base-rate benchmark) published on the dashboard. The odds on the board are the conditional probability of launching within the next 365 days given no launch yet: (F(age + 365) − F(age)) / (1 − F(age)). Before anything is written, the program recomputes the whole board with the same model code and prints the proof — rows matched, combined value, checksum, watchlist and ledger counts — on the dashboard cover and to stdout. Wrapped, staked, bridged, versioned and exchange products are set aside, and every ranked protocol carries a costed five-step farm plan with a verdict on whether the expected airdrop covers the cost. The dashboard is sortable and filterable, with a per-protocol detail view and a reprice sandbox.

What changed from v2: the launch odds. v2 used the tokenized share of a protocol's category-and-age cell (31–79%, with no out-of-sample test of the odds themselves); v3 replaces it with the survival model above (held-out Brier 0.198 vs 0.251 for the base rate on the same holdouts). The fitted value model is unchanged — held-out validation again selects log(market cap) = 6.96 + 0.522 × log(TVL) — and the board's 198 protocols, the 40/40 watchlist coverage and the farm plans carry over.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=89k0z65b&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
