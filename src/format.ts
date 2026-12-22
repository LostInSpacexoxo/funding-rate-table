import type { FundingRow, FundingTableSnapshot } from './types.js';

export type RateUnit = 'percent' | 'bps' | 'apr';
const missing = '—';

function displayRate(rate8h: number | undefined, apr: number | undefined, unit: RateUnit): string {
  const value = unit === 'apr' ? apr : rate8h;
  if (value === undefined) return missing;
  if (unit === 'bps') return (value * 10_000).toFixed(2);
  return (value * 100).toFixed(unit === 'apr' ? 2 : 4) + '%';
}

function legs(row: FundingRow): [string, string] {
  return row.spread8h === undefined ? [missing, missing] : [row.lowest!.exchange, row.highest!.exchange];
}

export function formatTerminalTable(snapshot: FundingTableSnapshot, options: {unit?: RateUnit} = {}): string {
  const unit = options.unit ?? 'percent';
  const label = {percent: '8h %', bps: '8h bps', apr: 'APR %'}[unit];
  const headers = ['Asset', ...snapshot.exchanges.map(e => e + ' ' + label), 'Long', 'Short', 'Spread 8h', 'Spread APR'];
  const rows = snapshot.rows.map(row => [
    row.asset, ...snapshot.exchanges.map(e => displayRate(row.quotes[e]?.rate8h, row.quotes[e]?.annualizedApr, unit)),
    ...legs(row), displayRate(row.spread8h, row.spreadApr, 'percent'), displayRate(row.spread8h, row.spreadApr, 'apr'),
  ]);
  const widths = headers.map((header, i) => rows.reduce((w, r) => Math.max(w, r[i]!.length), header.length));
  const line = (cells: string[]) => cells.map((v, i) =>
    (i === 0 || ['Long','Short'].includes(headers[i]!)) ? v.padEnd(widths[i]!) : v.padStart(widths[i]!)
  ).join('  ').trimEnd();
  return [line(headers), widths.map(n => '-'.repeat(n)).join('  '), ...rows.map(line),
    ...snapshot.errors.map(e => e.exchange + ': ' + e.message.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '))].join('\n');
}

function csvCell(value: string | number | undefined): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function formatCsv(snapshot: FundingTableSnapshot): string {
  const header = ['asset', ...snapshot.exchanges.map(e => e + '_rate8h'), 'long_exchange', 'short_exchange', 'spread8h', 'spreadApr'];
  const rows = snapshot.rows.map(row => [row.asset, ...snapshot.exchanges.map(e => row.quotes[e]?.rate8h),
    ...(row.spread8h === undefined ? ['', ''] : legs(row)), row.spread8h, row.spreadApr]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

const css = `
:root{color-scheme:light dark;--bg:#f4f6f5;--surface:#fff;--ink:#172b28;--muted:#516762;--line:#cbd6d1;--accent:#116856}
@media(prefers-color-scheme:dark){:root{--bg:#11201e;--surface:#182b28;--ink:#e0efea;--muted:#a5bbb4;--line:#38504b;--accent:#89ddbe}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,sans-serif}
main{max-width:96rem;margin:auto;padding:clamp(1rem,4vw,4rem)}h1{font-size:clamp(1.85rem,4vw,3rem);letter-spacing:-.045em;line-height:1.12;margin:0 0 .45rem}
p{margin:.25rem 0;color:var(--muted)}time,td{font-variant-numeric:tabular-nums}.controls{display:flex;flex-wrap:wrap;gap:1rem;margin:2rem 0 1rem}
label{display:grid;gap:.3rem;font-weight:600;font-size:.85rem}input,select{background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:.4rem;padding:.6rem;font:inherit}
.frame{overflow:auto;background:var(--surface);border:1px solid var(--line);border-radius:.65rem}
table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:right;padding:.8rem 1rem;border-bottom:1px solid var(--line)}
thead th{font-size:.85rem;color:var(--muted);background:var(--bg)}tbody tr:last-child>*{border-bottom:0}tbody th,th:first-child{text-align:left}
button{color:inherit;background:transparent;border:0;padding:0;cursor:pointer;font:inherit;font-weight:650}button:hover,th[aria-sort]{color:var(--accent)}
th[aria-sort=ascending] button::after{content:" ↑"}th[aria-sort=descending] button::after{content:" ↓"}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}aside{margin-top:1.5rem}h2{font-size:1rem}ul{padding-left:1.4rem}
`;

// Snapshot text lives in HTML text nodes. The browser only reads numbers from data attributes.
const script = `
const body = document.querySelector('tbody');
const rows = Array.from(body.rows);
const heads = Array.from(document.querySelectorAll('thead th'));
const units = document.querySelector('#units');
let column = -1;
let direction = 1;
function sortTable() {
  const numeric = heads[column].dataset.numeric === 'true';
  const value = cell => numeric ? (cell.dataset.sort === undefined ? null : Number(cell.dataset.sort)) : cell.textContent;
  rows.sort((a,b) => {
    const x = value(a.cells[column]), y = value(b.cells[column]);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return direction * (numeric ? x - y : x.localeCompare(y));
  });
  rows.forEach(row => body.append(row));
}
heads.forEach((head, i) => head.querySelector('button').addEventListener('click', () => {
  direction = column === i ? -direction : (head.dataset.numeric === 'true' ? -1 : 1);
  column = i;
  heads.forEach(h => h.removeAttribute('aria-sort'));
  head.setAttribute('aria-sort', direction === 1 ? 'ascending' : 'descending');
  sortTable();
}));
units.addEventListener('change', () => {
  document.querySelectorAll('[data-rate]').forEach(cell => {
    const apr = units.value === 'apr', bps = units.value === 'bps';
    const value = Number(apr ? cell.dataset.apr : cell.dataset.rate);
    cell.dataset.sort = String(value);
    cell.textContent = (value * (bps ? 10000 : 100)).toFixed(apr || bps ? 2 : 4) + (bps ? '' : '%');
  });
  if (column >= 0) sortTable();
});
document.querySelector('#search').addEventListener('input', event => {
  const query = event.target.value.trim().toUpperCase();
  rows.forEach(row => {row.hidden = !row.cells[0].textContent.toUpperCase().includes(query)});
  document.querySelector('#empty').hidden = rows.some(row => !row.hidden);
});
`;

export function renderStaticHtml(snapshot: FundingTableSnapshot, options: {title?: string} = {}): string {
  const title = escapeHtml(options.title ?? 'Perpetual funding rates');
  const timestamp = new Date(snapshot.generatedAt).toISOString();
  const columns = ['Asset', ...snapshot.exchanges, 'Long', 'Short', 'Spread 8h', 'Spread APR'];
  const headers = columns.map((col, i) => {
    const numeric = (i > 0 && i <= snapshot.exchanges.length) || i >= columns.length - 2;
    return `<th scope="col" data-numeric="${numeric}"><button type="button">${escapeHtml(col)}</button></th>`;
  }).join('');
  const rows = snapshot.rows.map(row => {
    const cells = snapshot.exchanges.map(e => {
      const q = row.quotes[e];
      if (!q || !Number.isFinite(q.rate8h) || !Number.isFinite(q.annualizedApr)) return '<td>—</td>';
      return `<td data-rate="${q.rate8h}" data-apr="${q.annualizedApr}" data-sort="${q.rate8h}">${displayRate(q.rate8h, q.annualizedApr, 'percent')}</td>`;
    });
    const spread = [row.spread8h, row.spreadApr].map((n, i) => Number.isFinite(n)
      ? `<td data-sort="${n}">${displayRate(n, n, i === 0 ? 'percent' : 'apr')}</td>` : '<td>—</td>');
    return `<tr><th scope="row">${escapeHtml(row.asset)}</th>${cells.join('')}${legs(row).map(e => '<td>' + escapeHtml(e) + '</td>').join('')}${spread.join('')}</tr>`;
  }).join('\n');
  const errors = snapshot.errors.map(e => `<li><strong>${escapeHtml(e.exchange)}</strong> · ${escapeHtml(e.message)}</li>`).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${css}</style></head>
<body><main><h1>${title}</h1><p>Generated <time datetime="${timestamp}">${timestamp}</time></p>
<div class="controls"><label>Search by asset<input id="search" type="search" placeholder="BTC, ETH…" autocomplete="off"></label>
<label>Venue rate<select id="units"><option value="percent">8-hour rate (%)</option><option value="bps">8-hour rate (bps)</option><option value="apr">Annualized APR (%)</option></select></label></div>
<div class="frame"><table aria-label="Funding rate comparison"><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table></div>
<p id="empty" hidden>No matching assets.</p>
${errors ? '<aside><h2>Venue errors</h2><ul>' + errors + '</ul></aside>' : ''}
</main><script>${script}</script></body></html>`;
}
