# funding-rate-table

[![npm](https://img.shields.io/npm/v/funding-rate-table.svg)](https://www.npmjs.com/package/funding-rate-table)

Compare perpetual futures funding across Gate, KuCoin, Coinbase, Kraken, HTX and Hyperliquid. Each row shows the same base asset across venues, its lowest and highest normalized funding rates, and the difference between them. The CLI and TypeScript library use public, keyless market data.

## Install

Requires Node.js 20 or newer. The library exports ES modules and TypeScript declarations.

Run the CLI without installing, or add the library to a project:

```sh
npx funding-rate-table --assets BTC,ETH,SOL
npm install funding-rate-table
```

Or install from GitHub:

```sh
git clone https://github.com/LostInSpacexoxo/funding-rate-table.git
cd funding-rate-table
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node dist/cli.js --help
```

To use a GitHub checkout as a library in another project, build it and install the local checkout directory.

## CLI

```sh
node dist/cli.js
node dist/cli.js --assets BTC,ETH,SOL --exchanges gate,kucoin,coinbase --sort max-apr
node dist/cli.js --assets BTC,ETH --format json --out snapshot.json
node dist/cli.js --format csv --sort asset --out funding.csv
node dist/cli.js --format html --out funding.html
```

The default asset list is BTC, ETH, SOL, XRP, DOGE, AVAX, LINK and ARB. Use `--exchanges` to select columns and `--sort spread|asset|max-apr` to order rows. The default puts the largest eight-hour spread first. Missing scores sort last. Use `--help` for the full option list.

### Live example output

Captured from live public keyless endpoints across all six exchanges (rates change with each snapshot):

```sh
node dist/cli.js --assets BTC,ETH,SOL --format table
```

```text
Asset  gate 8h %  kucoin 8h %  coinbase 8h %  kraken 8h %  htx 8h %  hyperliquid 8h %  Long      Short   Spread 8h  Spread APR
-----  ---------  -----------  -------------  -----------  --------  ----------------  --------  ------  ---------  ----------
BTC      0.0054%      0.0100%        0.0024%      0.0130%  -0.0120%          -0.0074%  htx       kraken    0.0250%      27.40%
SOL      0.0021%      0.0100%        0.0000%     -0.0070%   0.0100%           0.0084%  kraken    htx       0.0170%      18.58%
ETH      0.0023%      0.0100%        0.0000%      0.0052%   0.0074%           0.0016%  coinbase  kucoin    0.0100%      10.95%
```

## Reading the numbers

All rates in the library, JSON and CSV are decimal fractions. For example, 0.0001 equals 0.01% or one basis point. The table shows eight-hour percentages per venue. HTML can also show basis points or annualized APR.

```text
rate8h        = ratePerInterval * (8 / intervalHours)
annualizedApr = ratePerInterval * (24 / intervalHours) * 365
```

A positive rate means longs pay shorts. For two or more quoted venues, the long column identifies the lowest rate and the short column the highest. The eight-hour spread is the highest normalized rate minus the lowest. The APR spread is the difference between the two simple annualizations. These figures assume fixed rates and exclude fees, slippage and basis changes. A dash denotes missing data or a spread with fewer than two observations.

| Venue | Rate used | Interval source |
| --- | --- | --- |
| Gate | USDT contract funding rate | Contract funding interval in seconds |
| KuCoin | Active linear USDT contract funding fee rate | Current funding granularity in milliseconds |
| Coinbase | Advanced Trade Global USDC perpetual book summary, e.g. `BTC_USDC-PERPETUAL` | `funding_8h` already expresses the projected eight-hour rate |
| Kraken | Latest relative funding rate in the linear USD perpetual's history | Hourly settlement |
| HTX | Current linear USDT swap funding rate | Gap between funding timestamps, using the previous settlement when necessary |
| Hyperliquid | Native perpetual asset context funding | Hourly settlement |

Coinbase's Global Derivatives gateway replaced the INTX perpetuals endpoint in October 2026. [Coinbase migration overview](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/overview)

Different venues report current, projected or recently settled funding. Snapshot timestamps are UTC Unix milliseconds. `observedAt` records when the adapter read the quote. `nextFundingTime`, prices and USD open interest are optional. Asset aliases include XBT → BTC and XDG → DOGE.

## Library

```ts
import {
  fetchFundingTable, formatCsv, formatTerminalTable, renderStaticHtml, sortRows,
} from 'funding-rate-table';
import { writeFile } from 'node:fs/promises';

const snapshot = await fetchFundingTable({
  assets: ['BTC', 'ETH'],
  exchanges: ['gate', 'kucoin', 'coinbase', 'kraken', 'htx', 'hyperliquid'],
  timeoutMs: 12000,
});
snapshot.rows = sortRows(snapshot.rows, 'spread');
console.log(formatTerminalTable(snapshot, { unit: 'bps' }));
await writeFile('funding.csv', formatCsv(snapshot));
await writeFile('funding.html', renderStaticHtml(snapshot));
```

Each venue has its own deadline (12 seconds by default). Successful quotes survive timeouts and partial market failures. JSON and the library expose venue diagnostics in `errors`. HTML and terminal output display them alongside the table. The CLI writes CSV diagnostics to stderr and exits nonzero for invalid arguments, output failures or a snapshot with zero quotes.

## Embed the snapshot

Open `funding.html` directly or serve it with a site. The generated document includes its own styles, script and data. Readers can search coins, sort columns and switch rate units offline. Regenerate the file to refresh its observations.

```html
<iframe src="./funding.html" title="Perpetual funding rates"
        width="100%" height="540" sandbox="allow-scripts"></iframe>
```

## Exchange SDKs

This package uses the Siebly TypeScript SDKs because they provide typed REST and WebSocket clients, handle request signing for authenticated integrations, and provide reliable WebSocket reconnects across exchanges. The table uses only their public REST market-data methods.

| SDK | npm | GitHub |
| --- | --- | --- |
| gateio-api | [npm](https://www.npmjs.com/package/gateio-api) | [GitHub](https://github.com/sieblyio/gateio-api) |
| kucoin-api | [npm](https://www.npmjs.com/package/kucoin-api) | [GitHub](https://github.com/sieblyio/kucoin-api) |
| coinbase-api | [npm](https://www.npmjs.com/package/coinbase-api) | [GitHub](https://github.com/sieblyio/coinbase-api) |
| @siebly/kraken-api | [npm](https://www.npmjs.com/package/@siebly/kraken-api) | [GitHub](https://github.com/sieblyio/kraken-api) |
| @siebly/htx-api | [npm](https://www.npmjs.com/package/@siebly/htx-api) | [GitHub](https://github.com/sieblyio/htx-api) |
| @siebly/hyperliquid-api | [npm](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [GitHub](https://github.com/sieblyio/hyperliquid-api) |

## Development

`npm run typecheck` checks the TypeScript sources. `npm test` builds the package and runs the offline tests. `npm run test:live` checks BTC and ETH on all six public exchanges. It requires real observations and only skips a venue for an explicit regional restriction.

For testnet-only access, use the CLI's `--testnet` flag or pass `testnet: true` to the library. This mode supports Gate and Hyperliquid. Setting `FUNDING_TABLE_TESTNET=1` for the live suite keeps the same six-venue assertions, so the four unsupported venues report failures.

MIT licensed.
