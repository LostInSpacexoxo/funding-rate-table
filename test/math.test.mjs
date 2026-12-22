import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAsset, normalizeRate, buildRow, sortRows } from '../dist/math.js';

test('settlement intervals scale signed decimal rates without compounding', () => {
  for (const hours of [1, 4, 8]) {
    const rate = -0.0001 * hours;
    const {rate8h, annualizedApr} = normalizeRate(rate, hours);
    assert.ok(Math.abs(rate8h + 0.0008) < 1e-12);
    assert.ok(Math.abs(annualizedApr + 0.876) < 1e-12);
  }
  assert.deepEqual(normalizeRate(0, 8), {rate8h: 0, annualizedApr: 0});
  for (const interval of [0, -1, NaN, Infinity]) assert.throws(() => normalizeRate(1, interval));
  assert.throws(() => normalizeRate(NaN, 1));
  assert.equal(normalizeAsset(' xbt '), 'BTC');
  assert.equal(normalizeAsset('xdg'), 'DOGE');
});

test('spread requires two venues, ties use distinct legs and missing scores sort last', () => {
  const quote = (exchange, rate) => ({exchange, ...normalizeRate(rate, 8)});
  const btc = buildRow('BTC', {gate: quote('gate', -0.0002), htx: quote('htx', 0.0001)});
  const eth = buildRow('ETH', {gate: quote('gate', 0.001)});
  const arb = buildRow('ARB', {});
  assert.equal(btc.highest.exchange, 'htx');
  assert.equal(btc.lowest.exchange, 'gate');
  assert.ok(Math.abs(btc.spread8h - 0.0003) < 1e-12);
  assert.ok(Math.abs(btc.spreadApr - 0.3285) < 1e-12);
  assert.equal(eth.spread8h, undefined);
  const tie = buildRow('SOL', {gate: quote('gate', 0), htx: quote('htx', 0)});
  assert.equal(tie.spread8h, 0);
  assert.notEqual(tie.lowest.exchange, tie.highest.exchange);
  const rows = [eth, btc, arb];
  for (const [mode, expected] of [['spread', [btc,arb,eth]], ['max-apr',[eth,btc,arb]], ['asset',[arb,btc,eth]]]) {
    assert.deepEqual(sortRows(rows, mode), expected);
  }
  assert.deepEqual(rows, [eth,btc,arb]);
});
