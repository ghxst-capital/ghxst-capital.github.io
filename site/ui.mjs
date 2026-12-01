export const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]
  );
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD'
});
const currency0 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0
});
export const money = (n) => usd.format(n / 100).replace('-', '−');
export const rounded = (n) => currency0.format(n / 100);
export const signed = (n) =>
  (n > 0 ? '+' : n < 0 ? '−' : '') + usd.format(Math.abs(n) / 100);
export const pct = (n, sign = false) =>
  n === null
    ? '—'
    : (n < 0 ? '−' : sign && n > 0 ? '+' : '') +
      (Math.abs(n) * 100).toFixed(2) +
      '%';
export const tone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'neutral');
export const dateText = (s, year = true) =>
  s
    ? new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        ...(year ? { year: 'numeric' } : {}),
        timeZone: 'UTC'
      }).format(new Date(s + 'T12:00:00Z'))
    : '—';
export const initials = (s) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => Array.from(t)[0])
    .join('')
    .toLocaleUpperCase();
export const palette = [
  '#b7fa78',
  '#a79cff',
  '#6ed9d4',
  '#ffbc79',
  '#f899c4',
  '#85afef',
  '#e7d180',
  '#aeccb3'
];
export const color = (i) => palette[i % palette.length];
const paths = {
  share:
    '<circle cx="18" cy="5.5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="18.5" r="3"/><path d="m8.7 10.5 6.6-3.6m-6.6 6.6 6.6 3.6"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
  lock: '<rect x="5.5" y="10" width="13" height="10.5" rx="2.5"/><path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3m-3.5 4v2"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  rows: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1"/>',
  people:
    '<circle cx="9" cy="8" r="3"/><path d="M3.5 20v-2a5.5 5.5 0 0 1 11 0v2m.5-15a3.3 3.3 0 0 1 0 6m2 3a5 5 0 0 1 3.5 4.8V20"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chart: '<path d="M3 5v14h18M6 14l4-4 4 2 5-6"/>',
  wallet:
    '<path d="M4 8V6a2 2 0 0 1 2-2h11v4M5 8h14a1 1 0 0 1 1 1v10H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z"/><path d="M20 12h-5v4h5"/>',
  pulse: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7.5 3v4M16.5 3v4M3 10h18"/>',
  down: '<path d="m3 6 6.5 6.5 4-4L21 16m-6 0h6v-6"/>',
  up: '<path d="m3 17 6.5-6.5 4 4L21 7m-6 0h6v6"/>',
  deposit:
    '<path d="M12 3v11m-4-4 4 4 4-4M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  withdrawal:
    '<path d="M12 15V4m-4 4 4-4 4 4M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  shield:
    '<path d="m12 3 8 3v5c0 5.2-3.5 8.7-8 11-4.5-2.3-8-5.8-8-11V6z"/><path d="m8.5 12 2.2 2.2 4.7-5"/>',
  laptop:
    '<rect x="4" y="4" width="16" height="13" rx="2"/><path d="m4 17-2 3h20l-2-3"/>',
  key: '<circle cx="8" cy="9" r="4.5"/><path d="m11.5 12.5 7 7H22v-3h-2v-2h-2"/>',
  refresh: '<path d="M20 8a8 8 0 1 0 .2 7M20 3v5h-5"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  check: '<path d="m4 12 5.2 5.2L20 6.5"/>',
  chev: '<path d="m8 10 4 4 4-4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>'
};
export function icon(name, size = 18) {
  return (
    '<svg aria-hidden="true" focusable="false" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[name] || '') +
    '</svg>'
  );
}
export function csvCell(v) {
  const str = String(v ?? '');
  const safe =
    typeof v === 'string' && /^[\s]*[=+@-]/.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}
