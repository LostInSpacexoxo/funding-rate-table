import type { FundingExtreme, FundingQuote, FundingRow } from './types.js';

export function normalizeAsset(input: string): string {
  const asset = input.trim().toUpperCase();
  if (asset === 'XBT') return 'BTC';
  if (asset === 'XDG') return 'DOGE';
  return asset;
}

export function normalizeRate(ratePerInterval: number, intervalHours: number) {
  const rate8h = ratePerInterval * (8 / intervalHours);
  const annualizedApr = ratePerInterval * (24 / intervalHours) * 365;
  if (intervalHours <= 0 || ![intervalHours, rate8h, annualizedApr].every(Number.isFinite)) {
    throw new RangeError('Funding requires a finite rate and a positive, finite interval');
  }
  return { rate8h, annualizedApr };
}

function extreme({exchange, rate8h, annualizedApr}: FundingQuote): FundingExtreme {
  return {exchange, rate8h, annualizedApr};
}

export function buildRow(asset: string, quotes: FundingRow['quotes']): FundingRow {
  const ordered = Object.values(quotes).sort((a, b) => a.rate8h - b.rate8h);
  const lowest = ordered.at(0);
  const highest = ordered.at(-1);
  if (!lowest || !highest) return {asset, quotes};
  const row: FundingRow = {asset, quotes, lowest: extreme(lowest), highest: extreme(highest)};
  if (ordered.length >= 2) {
    row.spread8h = highest.rate8h - lowest.rate8h;
    row.spreadApr = highest.annualizedApr - lowest.annualizedApr;
  }
  return row;
}

export type RowSort = 'spread' | 'asset' | 'max-apr';
export function sortRows(rows: readonly FundingRow[], mode: RowSort = 'spread'): FundingRow[] {
  const score = (row: FundingRow) => mode === 'max-apr' ? row.highest?.annualizedApr : row.spread8h;
  return [...rows].sort((a, b) => {
    if (mode !== 'asset') {
      const first = score(a) ?? -Infinity;
      const second = score(b) ?? -Infinity;
      if (first !== second) return second - first;
    }
    return a.asset.localeCompare(b.asset, 'en');
  });
}
