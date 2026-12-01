import { dateText, esc, money, pct } from './ui.mjs';
const NS = 'http://www.w3.org/2000/svg';
const time = (s) => Date.parse(s + 'T12:00:00Z');
const compactDate = (s) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(time(s)));
export function drawChart(container, model, period, metric) {
  const chart = container.querySelector('.plot'),
    tip = container.querySelector('.plot-tip');
  const last = model.last;
  if (!last) {
    chart.innerHTML =
      '<p class="empty">Record a valuation to start the chart.</p>';
    return;
  }
  const end = time(last.date),
    cut =
      period === 'ALL'
        ? -Infinity
        : end - (period === '1M' ? 30 : 90) * 86400000;
  const data = model.days.filter(
    (d) => time(d.date) >= cut && d[metric] !== null
  );
  if (!data.length) {
    chart.innerHTML = '<p class="empty">No unit prices in this period.</p>';
    return;
  }
  const W = Math.max(240, Math.floor(chart.clientWidth || 660)),
    H = 205,
    pad = { left: metric === 'nav' ? 62 : 74, right: 12, top: 14, bottom: 26 };
  const right = W - pad.right,
    bottom = H - pad.bottom,
    spanX = right - pad.left,
    spanY = bottom - pad.top;
  const vals = data.map((d) => d[metric]),
    min = Math.min(...vals),
    max = Math.max(...vals);
  const band = Math.max(max - min, max * 0.012, 1),
    low = Math.max(0, min - band * 0.19),
    high = max + band * 0.16;
  const first = time(data[0].date),
    finish = time(data.at(-1).date);
  const coords = data.map((d) => ({
    x:
      finish === first
        ? pad.left + spanX / 2
        : pad.left + ((time(d.date) - first) / (finish - first)) * spanX,
    y: pad.top + ((high - d[metric]) / (high - low)) * spanY,
    d
  }));
  const f = (n) => n.toFixed(2);
  const cur = (v) =>
    metric === 'nav'
      ? money(v)
      : new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          maximumFractionDigits: 0
        }).format(v / 100);
  const grid = Array.from({ length: 4 }, (_, i) => {
    const y = pad.top + (i * spanY) / 3,
      val = high - ((high - low) * i) / 3;
    return (
      '<line x1="' +
      pad.left +
      '" x2="' +
      right +
      '" y1="' +
      f(y) +
      '" y2="' +
      f(y) +
      '" class="gridline"/><text x="' +
      (pad.left - 9) +
      '" y="' +
      f(y + 4) +
      '" text-anchor="end">' +
      esc(cur(val)) +
      '</text>'
    );
  }).join('');
  const ticks =
    finish === first ? 1 : Math.min(W < 420 ? 3 : 5, Math.max(2, data.length));
  const dates = Array.from({ length: ticks }, (_, i) => {
    const k = ticks === 1 ? 0.5 : i / (ticks - 1),
      x = pad.left + k * spanX;
    const label = new Date(first + k * (finish - first))
      .toISOString()
      .slice(0, 10);
    return (
      '<text x="' +
      f(x) +
      '" y="' +
      (H - 3) +
      '" text-anchor="' +
      (ticks === 1
        ? 'middle'
        : i === 0
          ? 'start'
          : i === ticks - 1
            ? 'end'
            : 'middle') +
      '">' +
      compactDate(label) +
      '</text>'
    );
  }).join('');
  const segments = [],
    markers = [];
  for (let i = 0; i < coords.length; i++) {
    const p = coords[i],
      q = coords[i - 1],
      col =
        q && p.d.cycle === q.d.cycle && p.d.nav !== null && q.d.nav !== null
          ? p.d.nav > q.d.nav + 1e-7
            ? '#b2f67a'
            : p.d.nav < q.d.nav - 1e-7
              ? '#ff647e'
              : '#a3aca6'
          : '#a3aca6';
    if (q && (metric !== 'nav' || q.d.cycle === p.d.cycle))
      segments.push(
        '<path d="M' +
          f(q.x) +
          ' ' +
          f(q.y) +
          ' L' +
          f(p.x) +
          ' ' +
          f(p.y) +
          '" stroke="' +
          col +
          '"/>'
      );
    markers.push(
      '<circle cx="' +
        f(p.x) +
        '" cy="' +
        f(p.y) +
        '" r="' +
        (i === coords.length - 1 ? 4 : 2.25) +
        '" fill="' +
        col +
        '"/>'
    );
  }
  const path = 'M' + coords.map((p) => f(p.x) + ' ' + f(p.y)).join(' L');
  const fill =
    metric === 'nav' && new Set(data.map((d) => d.cycle)).size > 1
      ? ''
      : '<path d="' +
        path +
        ' L' +
        f(coords.at(-1).x) +
        ' ' +
        bottom +
        ' L' +
        f(coords[0].x) +
        ' ' +
        bottom +
        ' Z" fill="url(#area)"/>';
  chart.innerHTML =
    '<svg viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" width="100%" height="' +
    H +
    '" role="img" aria-label="' +
    esc(
      (metric === 'nav' ? 'Unit price' : 'Portfolio value') +
        ' from ' +
        dateText(data[0].date) +
        ' to ' +
        dateText(data.at(-1).date) +
        ', ending at ' +
        cur(vals.at(-1))
    ) +
    '"><defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#a8dc7e" stop-opacity=".14"/><stop offset="1" stop-color="#a8dc7e" stop-opacity=".012"/></linearGradient></defs>' +
    grid +
    fill +
    '<g fill="none" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">' +
    segments.join('') +
    '</g>' +
    markers.join('') +
    dates +
    '</svg>';
  const svg = chart.firstElementChild;
  let selected = coords.length - 1;
  function show(index) {
    selected = index;
    const p = coords[index],
      priorIndex = model.days.findIndex((d) => d.date === p.d.date) - 1,
      previous = model.days[priorIndex];
    const rate =
      previous?.nav > 0 && p.d.nav !== null && p.d.cycle === previous.cycle
        ? p.d.nav / previous.nav - 1
        : null;
    tip.textContent =
      dateText(p.d.date) +
      ' · ' +
      cur(p.d[metric]) +
      (rate === null ? '' : ' · Unit return ' + pct(rate, true));
    tip.hidden = false;
    const cursor =
      svg.querySelector('.cursor') ||
      svg.appendChild(document.createElementNS(NS, 'line'));
    cursor.setAttribute('class', 'cursor');
    cursor.setAttribute('x1', p.x);
    cursor.setAttribute('x2', p.x);
    cursor.setAttribute('y1', pad.top);
    cursor.setAttribute('y2', bottom);
  }
  function hide() {
    tip.hidden = true;
    svg.querySelector('.cursor')?.remove();
  }
  chart.onpointermove = (event) => {
    const x = event.clientX - chart.getBoundingClientRect().left;
    let n = 0;
    coords.forEach((p, i) => {
      if (Math.abs(p.x - x) < Math.abs(coords[n].x - x)) n = i;
    });
    show(n);
  };
  chart.onpointerleave = hide;
  chart.onfocus = () => show(selected);
  chart.onblur = hide;
  chart.onkeydown = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      show(
        Math.min(
          coords.length - 1,
          Math.max(0, selected + (e.key === 'ArrowRight' ? 1 : -1))
        )
      );
    }
  };
}
