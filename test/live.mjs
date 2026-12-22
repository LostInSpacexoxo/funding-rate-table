import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchFundingTable} from '../dist/fetchers.js';
import {EXCHANGES} from '../dist/types.js';

test('live BTC and ETH funding across six venues', async t => {
  const assets = ['BTC', 'ETH'];
  const snap = await fetchFundingTable({assets, testnet: process.env.FUNDING_TABLE_TESTNET === '1'});
  let observed = 0;
  for (const exchange of EXCHANGES) {
    await t.test(exchange, child => {
      const problem = snap.errors.find(e => e.exchange === exchange);
      if (problem && /\b451\b|(?:restricted|unavailable|not available) in (?:your|this) (?:region|country|jurisdiction)/i.test(problem.message)) {
        child.skip(problem.message);
        return;
      }
      assert.equal(problem, undefined, problem?.message);
      for (const asset of assets) {
        const q = snap.rows.find(row => row.asset === asset)?.quotes[exchange];
        assert.ok(q, 'Missing ' + asset);
        assert.ok(Number.isFinite(q.fundingRate) && Number.isFinite(q.rate8h) && Number.isFinite(q.annualizedApr));
        assert.ok(Number.isFinite(q.intervalHours) && q.intervalHours > 0);
        observed++;
      }
    });
  }
  assert.ok(observed >= assets.length, 'At least one venue must return real observations');
});
