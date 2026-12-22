import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fetchFundingTable, type FetchOptions } from './fetchers.js';
import { formatCsv, formatTerminalTable, renderStaticHtml } from './format.js';
import { normalizeAsset, sortRows, type RowSort } from './math.js';
import { EXCHANGES, type FundingTableSnapshot } from './types.js';

export const HELP = `Usage: funding-rate-table [options]

  --assets BTC,ETH,SOL       Comma-separated base assets
  --exchanges gate,kucoin    Venues: gate, kucoin, coinbase, kraken, htx, hyperliquid
  --format table|json|csv|html    Output format (default: table)
  --sort spread|asset|max-apr     Row order (default: spread)
  --out <file>               Write the snapshot to a file
  --testnet                  Use public testnets (gate and hyperliquid)
  --help                     Show this help`;

const formats = ['table','json','csv','html'] as const;
const sorts: readonly RowSort[] = ['spread','asset','max-apr'];

function choice<T extends string>(input: string, allowed: readonly T[], flag: string): T {
  const match = allowed.find(value => value === input);
  if (!match) throw new Error(`Invalid ${flag} value. Choose from ${allowed.join(', ')}`);
  return match;
}

export function parseCliArgs(args: string[]) {
  const {values} = parseArgs({args, options: {
    assets: {type: 'string'}, exchanges: {type: 'string'}, out: {type: 'string'},
    format: {type: 'string', default: 'table'}, sort: {type: 'string', default: 'spread'},
    help: {type: 'boolean'}, testnet: {type: 'boolean'},
  }});
  const assets = values.assets?.split(',').map(normalizeAsset);
  if (assets?.some(a => !/^[A-Z0-9][A-Z0-9._-]*$/.test(a))) throw new Error('Invalid asset list');
  if (values.out !== undefined && !values.out.trim()) throw new Error('Empty output path');
  return {
    assets, exchanges: values.exchanges?.split(',').map(e => choice(e.trim(), EXCHANGES, '--exchanges')),
    format: choice(values.format, formats, '--format'), sort: choice(values.sort, sorts, '--sort'),
    out: values.out, help: values.help, testnet: values.testnet,
  };
}

interface CommandIO {
  stdout(text: string): void;
  stderr(text: string): void;
  fetch(options: FetchOptions): Promise<FundingTableSnapshot>;
}
const defaultIO: CommandIO = {
  stdout: text => process.stdout.write(text), stderr: text => process.stderr.write(text), fetch: fetchFundingTable,
};

export async function runCli(args: string[], io: CommandIO = defaultIO): Promise<number> {
  try {
    const {assets, exchanges, testnet, format, sort, out, help} = parseCliArgs(args);
    if (help) {
      io.stdout(HELP + '\n');
      return 0;
    }
    const result = await io.fetch({assets, exchanges, testnet});
    const snapshot = {...result, rows: sortRows(result.rows, sort)};
    let output: string;
    switch (format) {
      case 'json': output = JSON.stringify(snapshot, null, 2) + '\n'; break;
      case 'csv': output = formatCsv(snapshot); break;
      case 'html': output = renderStaticHtml(snapshot, {title: testnet ? 'Testnet perpetual funding rates' : undefined}) + '\n'; break;
      case 'table': output = formatTerminalTable(snapshot) + '\n'; break;
    }
    if (out !== undefined) await writeFile(out, output);
    else io.stdout(output);
    if (format === 'csv' || out !== undefined) {
      for (const e of snapshot.errors) io.stderr(e.exchange + ': ' + e.message + '\n');
    }
    return snapshot.rows.some(row => Object.keys(row.quotes).length > 0) ? 0 : 1;
  } catch (error) {
    io.stderr('funding-rate-table: ' + (error instanceof Error ? error.message : String(error)) + '\n');
    return 1;
  }
}
