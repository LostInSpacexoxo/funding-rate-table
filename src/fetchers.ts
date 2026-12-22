import { RestClient as GateClient } from 'gateio-api';
import { FuturesClient as KucoinClient } from 'kucoin-api';
import { CBAdvancedTradeGlobalClient } from 'coinbase-api';
import { DerivativesClient as KrakenClient } from '@siebly/kraken-api';
import { FuturesClient as HtxClient } from '@siebly/htx-api';
import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { buildRow, normalizeAsset, normalizeRate } from './math.js';
import { EXCHANGES, type ExchangeId, type FundingQuote, type FundingTableSnapshot } from './types.js';

export const DEFAULT_ASSETS = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'AVAX', 'LINK', 'ARB'] as const;
const HOUR = 3_600_000;

export interface FetchOptions {
  assets?: readonly string[];
  exchanges?: readonly ExchangeId[];
  /** Wall-clock budget per venue, including discovery and follow-up requests. */
  timeoutMs?: number;
  testnet?: boolean;
}

interface Observation {
  asset: string;
  symbol: string;
  rate: unknown;
  hours: number;
  mark?: unknown;
  index?: unknown;
  next?: unknown;
  interestUsd?: unknown;
}

interface VenueContext {
  wanted(asset: string): boolean;
  add(observation: Observation): void;
  error(message: string): void;
  network: { timeout: number; signal: AbortSignal; maxRedirects: number };
  testnet: boolean;
}

function numeric(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object') return 'Request failed';
  const e = error as {code?: unknown; message?: string; body?: {msg?: string; message?: string; error?: {message?: string}}};
  return [e.code, e.message, e.body?.msg, e.body?.message, e.body?.error?.message]
    .filter(x => typeof x === 'string' || typeof x === 'number').join(' ').trim() || 'Request failed';
}

const adapters: Record<ExchangeId, (ctx: VenueContext) => Promise<void>> = {
  async gate(ctx) {
    const client = new GateClient({useTestnet: ctx.testnet}, ctx.network);
    const contracts = await client.getFuturesContracts({settle: 'usdt'});
    for (const c of contracts) {
      if (!c.name?.endsWith('_USDT') || c.in_delisting || c.type === 'inverse') continue;
      ctx.add({asset: c.name.slice(0, -5), symbol: c.name, rate: c.funding_rate,
        hours: Number(c.funding_interval) / 3600, next: Number(c.funding_next_apply) * 1000,
        mark: c.mark_price, index: c.index_price});
    }
  },

  async kucoin(ctx) {
    const {data} = await new KucoinClient({}, ctx.network).getSymbols();
    for (const c of data) {
      if (c.quoteCurrency !== 'USDT' || c.isInverse || c.expireDate || c.status !== 'Open') continue;
      ctx.add({asset: c.baseCurrency, symbol: c.symbol, rate: c.fundingFeeRate,
        hours: (c.currentFundingRateGranularity || c.fundingRateGranularity) / HOUR,
        mark: c.markPrice, index: c.indexPrice});
    }
  },

  async coinbase(ctx) {
    const client = new CBAdvancedTradeGlobalClient({}, ctx.network);
    const books = await client.getBookSummaryByCurrency({currency: 'USDC', kind: 'future'});
    for (const book of books) {
      const match = /^(.+)_USDC-PERPETUAL$/.exec(book.instrument_name);
      if (!match?.[1]) continue;
      ctx.add({asset: match[1], symbol: book.instrument_name, rate: book.funding_8h,
        hours: 8, mark: book.mark_price});
    }
  },

  async kraken(ctx) {
    const client = new KrakenClient({}, ctx.network);
    const {tickers} = await client.getTickers();
    await Promise.all(tickers.map(async t => {
      const asset = /^PF_(.+)USD$/i.exec(t.symbol)?.[1];
      if (!asset || !ctx.wanted(asset) || t.suspended || t.tag !== 'perpetual') return;
      try {
        // The ticker's fundingRate is absolute. History publishes the relative hourly rate.
        const {rates} = await client.getHistoricalFundingRates({symbol: t.symbol});
        const latest = rates.reduce<typeof rates[number] | undefined>((best, r) =>
          !best || Date.parse(r.timestamp) > Date.parse(best.timestamp) ? r : best, undefined);
        ctx.add({asset, symbol: t.symbol, rate: latest?.relativeFundingRate, hours: 1,
          mark: t.markPrice, index: t.indexPrice});
      } catch (error) {
        ctx.error(t.symbol + ': ' + errorMessage(error));
      }
    }));
  },

  async htx(ctx) {
    const client = new HtxClient({}, ctx.network);
    const {data} = await client.getLinearSwapFundingRates();
    await Promise.all(data.map(async c => {
      if (!c.contract_code.endsWith('-USDT') || !ctx.wanted(c.symbol)) return;
      try {
        const settlement = Number(c.funding_time);
        let interval = Number(c.next_funding_time) - settlement;
        if (!(interval > 0)) {
          // The deprecated next_funding_time can be null. Measure the current period.
          const page = await client.getLinearSwapHistoricalFundingRate({contract_code: c.contract_code, page_size: 2});
          const previous = page.data.data.map(r => Number(r.funding_time)).filter(t => t > 0 && t < settlement);
          interval = settlement - Math.max(...previous);
        }
        ctx.add({asset: c.symbol, symbol: c.contract_code, rate: c.funding_rate,
          hours: interval / HOUR, next: settlement});
      } catch (error) {
        ctx.error(c.contract_code + ': ' + errorMessage(error));
      }
    }));
  },

  async hyperliquid(ctx) {
    const client = new HyperliquidClient({testnet: ctx.testnet}, ctx.network);
    const [meta, contexts] = await client.getPerpAssetContexts();
    meta.universe.forEach((market, i) => {
      const c = contexts[i];
      if (market.isDelisted) return;
      ctx.add({asset: market.name, symbol: market.name, rate: c?.funding, hours: 1,
        mark: c?.markPx, index: c?.oraclePx, interestUsd: Number(c?.openInterest) * Number(c?.markPx)});
    });
  },
};

async function fetchVenue(exchange: ExchangeId, assets: ReadonlySet<string>, timeout: number, testnet: boolean) {
  const quotes = new Map<string, FundingQuote>();
  const messages: string[] = [];
  if (testnet && exchange !== 'gate' && exchange !== 'hyperliquid') {
    return {quotes, messages: ['No supported funding testnet']};
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timed out after ${timeout} ms`)), timeout);
  const deadline = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {once: true});
  });
  const ctx: VenueContext = {
    wanted: asset => assets.has(normalizeAsset(asset)),
    network: {timeout, signal: controller.signal, maxRedirects: 0},
    testnet,
    error(message) {
      if (!controller.signal.aborted) messages.push(message);
    },
    add(o) {
      const asset = normalizeAsset(o.asset);
      if (!assets.has(asset) || controller.signal.aborted) return;
      const fundingRate = numeric(o.rate);
      if (fundingRate === undefined || !Number.isFinite(o.hours) || o.hours <= 0) {
        messages.push(o.symbol + ': invalid funding rate or interval');
        return;
      }
      quotes.set(asset, {asset, exchange, exchangeSymbol: o.symbol, fundingRate, intervalHours: o.hours,
        ...normalizeRate(fundingRate, o.hours), observedAt: Date.now(), nextFundingTime: numeric(o.next),
        markPrice: numeric(o.mark), indexPrice: numeric(o.index), openInterestUsd: numeric(o.interestUsd)});
    },
  };
  try {
    await Promise.race([adapters[exchange](ctx), deadline]);
  } catch (error) {
    messages.push(errorMessage(error));
  } finally {
    clearTimeout(timer);
  }
  if (!quotes.size && !messages.length) messages.push('No matching perpetual funding quotes');
  return {quotes, messages};
}

export async function fetchFundingTable(options: FetchOptions = {}): Promise<FundingTableSnapshot> {
  const assets = [...new Set((options.assets ?? DEFAULT_ASSETS).map(normalizeAsset))];
  const exchanges = [...new Set(options.exchanges ?? EXCHANGES)];
  const timeout = options.timeoutMs ?? 12_000;
  if (!assets.length || assets.some(a => !/^[A-Z0-9][A-Z0-9._-]*$/.test(a))) throw new Error('Invalid asset list');
  if (!exchanges.length || exchanges.some(e => !EXCHANGES.includes(e))) throw new Error('Invalid exchange list');
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647) throw new RangeError('Invalid timeoutMs');
  const wanted = new Set(assets);
  const venues = await Promise.all(exchanges.map(async exchange =>
    ({exchange, ...await fetchVenue(exchange, wanted, timeout, options.testnet ?? false)})));
  const rows = assets.map(asset => {
    const quotes: Partial<Record<ExchangeId, FundingQuote>> = {};
    for (const venue of venues) {
      const quote = venue.quotes.get(asset);
      if (quote) quotes[venue.exchange] = quote;
    }
    return buildRow(asset, quotes);
  });
  const errors = venues.flatMap(({exchange, messages}) =>
    messages.length ? [{exchange, message: messages.join('; ')}] : []);
  return {generatedAt: Date.now(), assets, exchanges, rows, errors};
}
