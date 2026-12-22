import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {JSDOM} from 'jsdom';
import {buildRow, formatCsv, formatTerminalTable, normalizeRate, renderStaticHtml} from '../dist/index.js';
import {parseCliArgs, runCli} from '../dist/command.js';

const generatedAt = Date.UTC(2026, 0, 1);
const quote = (asset, exchange, rate) => ({asset, exchange, exchangeSymbol:asset + '_USDT', observedAt:generatedAt,
  fundingRate:rate, intervalHours:8, ...normalizeRate(rate,8)});
const snapshot = {
  generatedAt, assets:['BTC','ETH','SOL'], exchanges:['gate','htx'], errors:[],
  rows:[
    buildRow('BTC',{gate:quote('BTC','gate',0),htx:quote('BTC','htx',0.001)}),
    buildRow('ETH',{gate:quote('ETH','gate',-0.002)}), buildRow('SOL',{})
  ]
};

test('CSV preserves precision, CRLF, missing values, quotes and multiline fields', () => {
  const csv = formatCsv({...snapshot, rows:[{...snapshot.rows[0],asset:'B,"T\r\nC'},snapshot.rows[2]]});
  assert.equal(csv, 'asset,gate_rate8h,htx_rate8h,long_exchange,short_exchange,spread8h,spreadApr\r\n' +
    '"B,""T\r\nC",0,0.001,gate,htx,0.001,1.095\r\nSOL,,,,,,\r\n');
  const table = formatTerminalTable(snapshot,{unit:'bps'});
  assert.match(table, /gate 8h bps/);
  assert.match(table, /BTC\s+0\.00\s+10\.00\s+gate\s+htx\s+0\.1000%\s+109\.50%/);
});

test('portable HTML escapes text, sorts numerically, filters and switches units offline', () => {
  const unsafe = '</script><img src=x onerror="alert(1)"> &';
  const page = renderStaticHtml({...snapshot, rows:[...snapshot.rows, buildRow(unsafe,{})],
    errors:[{exchange:'htx',message:unsafe}]},{title:unsafe});
  const dom = new JSDOM(page, {runScripts:'dangerously'});
  const doc = dom.window.document;
  assert.equal(doc.doctype.name,'html');
  assert.equal(doc.title,unsafe);
  assert.equal(doc.querySelector('aside li').textContent,'htx · ' + unsafe);
  assert.equal(doc.querySelectorAll('script').length,1);
  assert.equal(doc.querySelectorAll('[src],link,form').length,0);
  assert.deepEqual([...doc.querySelectorAll('input')].map(e => e.type),['search']);
  const rows = () => [...doc.querySelector('tbody').rows];
  assert.ok(rows().every(r => r.cells.length === doc.querySelectorAll('thead th').length));
  const select = doc.querySelector('#units');
  const change = type => new dom.window.Event(type);
  for (const [unit, expected] of [['bps','10.00'],['apr','109.50%'],['percent','0.1000%']]) {
    select.value = unit;
    select.dispatchEvent(change('change'));
    assert.equal(rows()[0].cells[2].textContent,expected);
  }
  const header = doc.querySelectorAll('thead button')[1];
  header.click();
  assert.equal(rows()[0].cells[0].textContent,'BTC');
  header.click();
  assert.equal(rows()[0].cells[0].textContent,'ETH');
  assert.equal(rows()[1].cells[0].textContent,'BTC');
  const search = doc.querySelector('#search');
  search.value = 'bt';
  search.dispatchEvent(change('input'));
  assert.deepEqual(rows().filter(r => !r.hidden).map(r => r.cells[0].textContent),['BTC']);
  assert.equal(doc.querySelector('time').dateTime, new Date(generatedAt).toISOString());
  dom.window.close();
});

test('CLI validates arguments before fetching and preserves stdout and exit status', async t => {
  const parsed = parseCliArgs(['--assets','xbt,eth','--exchanges','htx,gate','--sort','max-apr','--format','html']);
  assert.deepEqual(parsed.assets,['BTC','ETH']);
  assert.deepEqual(parsed.exchanges,['htx','gate']);
  for (const args of [['--format','xml'],['--sort','apr'],['--assets','ETH,'],['--exchanges','fake'],['--out'],['--bad'],['BTC']]) {
    assert.throws(() => parseCliArgs(args));
  }
  let stdout = '', stderr = '';
  const io = {stdout:s => {stdout += s}, stderr:s => {stderr += s}, fetch:async () => snapshot};
  assert.equal(await runCli(['--format','json','--sort','asset'], io),0);
  assert.deepEqual(JSON.parse(stdout).rows.map(r => r.asset),['BTC','ETH','SOL']);
  assert.equal(stderr,'');
  const dir = await mkdtemp(join(tmpdir(),'funding-cli-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  const path = join(dir,'rates.html');
  stdout = '';
  assert.equal(await runCli(['--format','html','--out',path], io),0);
  assert.equal(stdout,'');
  assert.match(await readFile(path,'utf8'),/^<!doctype html>/);
  io.fetch = async () => ({...snapshot,rows:[snapshot.rows[2]],errors:[{exchange:'htx',message:'timed out'}]});
  assert.equal(await runCli(['--format','csv'],io),1);
  assert.match(stderr,/htx: timed out/);
  io.fetch = async () => assert.fail('help should complete offline');
  assert.equal(await runCli(['--help'], io),0);
  assert.match(stdout,/Usage: funding-rate-table/);
  assert.equal(await runCli(['--assets'],io),1);
});
