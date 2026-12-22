# Funding rate table

## Goal

Compare public perpetual futures funding across Gate, KuCoin, Coinbase, Kraken, HTX and Hyperliquid through a typed Node.js library, CLI and portable HTML snapshot.

## Decisions

- Inspect the six installed SDKs before implementing the REST adapters. Prefer published rates and settlement intervals for comparable linear perpetual contracts. Represent missing markets as empty cells.
- Express rates as decimal fractions and annualize without compounding. Rank normalized eight-hour rates across available venues.
- Fetch venues concurrently with individual deadlines. Preserve per-venue failures in every snapshot.
- Render one snapshot as a terminal table, JSON, CSV or self-contained, interactive HTML.

## Acceptance criteria

- The ESM package ships declarations and a runnable Node 20+ binary.
- Filtering, alias handling, normalization, sorting, partial failures and exit statuses work on fixture data.
- The HTML artifact works offline and safely renders untrusted text.
- The README documents units, SDKs, CLI output from a clean install, library usage and embedding.

## Test plan

Run typecheck, build and offline tests. Exercise live BTC and ETH requests on permitted public non-production endpoints where available. Pack and install the tarball in a fresh directory, check CLI output and HTML, and report any upstream limitations.

## SDK inspection

Use Coinbase Advanced Trade Global's USDC book summaries and their explicitly eight-hour funding field. Use Kraken's latest hourly relative funding observation. Support a testnet switch for verification. The Gate and Hyperliquid SDKs provide working testnet REST clients. Report unavailable venues as errors and keep the six-venue live assertions strict.
