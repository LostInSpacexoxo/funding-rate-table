export const EXCHANGES = ['gate', 'kucoin', 'coinbase', 'kraken', 'htx', 'hyperliquid'] as const;
export type ExchangeId = typeof EXCHANGES[number];

export interface FundingQuote {
  exchange: ExchangeId;
  asset: string;
  exchangeSymbol: string;
  fundingRate: number;
  intervalHours: number;
  rate8h: number;
  annualizedApr: number;
  nextFundingTime?: number | null;
  markPrice?: number | null;
  indexPrice?: number | null;
  openInterestUsd?: number | null;
  observedAt: number;
}

export type FundingExtreme = Pick<FundingQuote, 'exchange' | 'rate8h' | 'annualizedApr'>;
export interface FundingRow {
  asset: string;
  quotes: Partial<Record<ExchangeId, FundingQuote>>;
  highest?: FundingExtreme;
  lowest?: FundingExtreme;
  spread8h?: number;
  spreadApr?: number;
}

export interface FundingTableSnapshot {
  generatedAt: number;
  assets: string[];
  exchanges: ExchangeId[];
  rows: FundingRow[];
  errors: { exchange: ExchangeId; message: string }[];
}
