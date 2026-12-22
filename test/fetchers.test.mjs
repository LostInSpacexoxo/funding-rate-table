import test from 'node:test';
import assert from 'node:assert/strict';
import { RestClient as Gate } from 'gateio-api';
import { FuturesClient as Kucoin } from 'kucoin-api';
import { CBAdvancedTradeGlobalClient as Coinbase } from 'coinbase-api';
import { DerivativesClient as Kraken } from '@siebly/kraken-api';
import { FuturesClient as Htx } from '@siebly/htx-api';
import { RestClient as Hyperliquid } from '@siebly/hyperliquid-api';
import { fetchFundingTable } from '../dist/fetchers.js';

test('six public SDK responses preserve contract units, identity, zero and per-asset failures', async t => {
  const mock = (cls, method, fn) => t.mock.method(cls.prototype, method, fn);
  mock(Gate, 'getFuturesContracts', ({settle}) => {
    assert.equal(settle, 'usdt');
    return [{name:'BTC_USDT', funding_rate:'0', funding_interval:14400, funding_next_apply:123}];
  });
  mock(Kucoin, 'getSymbols', () => ({data:[{baseCurrency:'XBT',symbol:'XBTUSDTM',quoteCurrency:'USDT',
    status:'Open',fundingFeeRate:-0.001,currentFundingRateGranularity:3600000, fundingRateGranularity:28800000}]}));
  // Exercise the Global client's public JSON-RPC envelope and result extraction offline.
  const globalClient = new Coinbase({customFetchFn: async (url, request) => {
    assert.equal(new URL(url).pathname, '/api/v2');
    assert.equal(request.method, 'POST');
    assert.equal(new Headers(request.headers).has('authorization'), false);
    const rpc = JSON.parse(request.body);
    assert.equal(rpc.method, 'public/get_book_summary_by_currency');
    assert.deepEqual(rpc.params, {currency:'USDC',kind:'future'});
    return Response.json({jsonrpc:'2.0', id:rpc.id,
      result:[{instrument_name:'BTC_USDC-PERPETUAL',funding_8h:0.0004,current_funding:0.8}]});
  }});
  mock(Coinbase, 'getBookSummaryByCurrency', globalClient.getBookSummaryByCurrency.bind(globalClient));
  mock(Kraken, 'getTickers', () => ({tickers:[
    {symbol:'PF_XBTUSD',tag:'perpetual',fundingRate:100},
    {symbol:'PF_ETHUSD',tag:'perpetual'},
    {symbol:'PI_XBTUSD',tag:'perpetual'}
  ]}));
  mock(Kraken, 'getHistoricalFundingRates', ({symbol}) => {
    if (symbol === 'PF_ETHUSD') throw new Error('market unavailable');
    assert.equal(symbol, 'PF_XBTUSD');
    return {rates:[{timestamp:'2026-01-02T00:00:00Z',relativeFundingRate:0.0003},
      {timestamp:'2026-01-01T23:00:00Z',relativeFundingRate:0.0001}]};
  });
  mock(Htx, 'getLinearSwapFundingRates', () => ({data:[{contract_code:'BTC-USDT',symbol:'BTC',
    funding_rate:'0.0002', funding_time:'43200000', next_funding_time:null}]}));
  mock(Htx, 'getLinearSwapHistoricalFundingRate', () => ({data:{data:[{funding_time:'28800000'}]}}));
  mock(Hyperliquid, 'getPerpAssetContexts', () => [{universe:[{name:'OLD',isDelisted:true},{name:'BTC'}]},
    [{funding:1},{funding:'-0.0001',markPx:'92000',openInterest:'2'}]]);
  const snapshot = await fetchFundingTable({assets:['XBT','BTC','ETH']});
  assert.deepEqual(snapshot.assets, ['BTC','ETH']);
  const q = snapshot.rows[0].quotes;
  assert.equal(Object.keys(q).length, 6);
  assert.equal(q.gate.intervalHours, 4);
  assert.equal(q.gate.nextFundingTime, 123000);
  assert.equal(q.gate.rate8h, 0);
  assert.equal(q.kucoin.rate8h, -0.008);
  assert.equal(q.coinbase.rate8h, 0.0004);
  assert.equal(q.kraken.fundingRate, 0.0003);
  assert.equal(q.htx.intervalHours, 4);
  assert.equal(q.hyperliquid.openInterestUsd, 184000);
  assert.deepEqual(snapshot.errors,[{exchange:'kraken',message:'PF_ETHUSD: market unavailable'}]);
});

test('one stalled venue is bounded and malformed rates do not become zero', async t => {
  t.mock.method(Gate.prototype, 'getFuturesContracts', () => new Promise(() => {}));
  t.mock.method(Hyperliquid.prototype, 'getPerpAssetContexts', () => [{universe:[{name:'BTC'},{name:'ETH'}]},
    [{funding:''},{funding:'0'}]]);
  const snap = await fetchFundingTable({exchanges:['gate','hyperliquid'],assets:['BTC','ETH'],timeoutMs:25});
  assert.match(snap.errors[0].message, /Timed out/);
  assert.match(snap.errors[1].message, /BTC: invalid/);
  assert.equal(snap.rows[1].quotes.hyperliquid.rate8h,0);
  assert.deepEqual(snap.rows[0].quotes,{});
});
