import {
  applyChange,
  calculate,
  parseMoney,
  todayNY,
  TYPES
} from './ledger.mjs';
import { connection, pairedConnection } from './storage.mjs';
import { DATA_REPO, LOCAL, OWNER, PAGES } from './config.mjs';
import {
  color,
  csvCell,
  dateText,
  esc,
  icon,
  initials,
  money,
  pct,
  signed,
  tone
} from './ui.mjs';
import { drawChart } from './chart.mjs';
import { InactiveLink, viewerConnection } from './sharing.mjs';
import { showSharing } from './share-dialog.mjs';

const $ = (s) => document.querySelector(s),
  main = $('#workspace'),
  nav = $('#nav'),
  dialog = $('#dialog');
const viewNames = {
  overview: 'Overview',
  activity: 'Activity',
  contributors: 'Contributors'
};
const shared = new URLSearchParams(location.search).has('view');
let checkingShared = false,
  sharedWarning = '';
let api,
  packet,
  model,
  view = 'overview',
  period = 'ALL',
  metric = 'nav',
  query = '',
  filter = 'all',
  pending = false;
let observer,
  restoreFocus,
  toastTimer,
  connectionError = '',
  generation = 0;
const action = (a, text, cls = 'btn', glyph = '') =>
  '<button type="button" class="' +
  cls +
  '" data-action="' +
  a +
  '">' +
  (glyph ? icon(glyph) : '') +
  text +
  '</button>';
const link = (href, text, cls = 'btn') =>
  '<a class="' +
  cls +
  '" target="_top" href="' +
  esc(href) +
  '">' +
  text +
  '</a>';
function toast(s) {
  const el = $('#toast');
  el.textContent = s;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 3500);
}
const names = () => new Map(model.people.map((p) => [p.id, p.name]));
const labelFor = (t) =>
  t === 'opening'
    ? 'Opening capital'
    : t === 'valuation'
      ? 'Market valuation'
      : TYPES[t];
const entryIcon = (t) =>
  t === 'valuation' ? 'pulse' : t === 'withdrawal' ? 'withdrawal' : 'deposit';
function top() {
  nav.hidden = !model;
  nav.innerHTML = model
    ? Object.entries(viewNames)
        .map(
          ([id, text]) =>
            '<button type="button" data-action="view-' +
            id +
            '" ' +
            (id === view ? 'aria-current="page"' : '') +
            '>' +
            icon(
              { overview: 'grid', activity: 'rows', contributors: 'people' }[
                id
              ],
              16
            ) +
            text +
            '</button>'
        )
        .join('')
    : '';
  $('#account').innerHTML =
    icon('lock', 15) + (model ? 'Private ledger' : 'Private access');
  $('#account').dataset.action = model ? 'account' : 'access';
  $('#account').hidden = shared;
  $('#viewer-badge').hidden = !shared;
  if (shared) $('#viewer-badge').innerHTML = icon('shield', 15) + 'Read-only';
}
function gate(message = '') {
  observer?.disconnect();
  top();
  main.innerHTML =
    '<section class="gate"><div class="gate-info"><div class="gate-lock">' +
    icon('lock', 22) +
    '</div><h1>Open your <br>portfolio.</h1><p>Your portfolio history and new entries are saved in a private GitHub ledger.</p><div class="gate-buttons">' +
    link(
      LOCAL + '/open',
      icon('laptop') + 'Open on this Mac',
      'btn primary large'
    ) +
    action('github', 'Connect with GitHub', 'btn large', 'key') +
    '</div>' +
    (message
      ? '<p class="error" role="alert">' +
        esc(message) +
        '</p>' +
        link(LOCAL + '/local', 'Open local dashboard', 'text-button')
      : '') +
    '</div><div class="gate-art" aria-hidden="true"><div class="brand-seal"><img src="./mark.svg" alt=""><b>GHXST</b></div></div></section>';
}
function heading(title, secondary, buttons = '') {
  return (
    '<div class="heading"><div><h1>' +
    title +
    '</h1><p>' +
    secondary +
    '</p></div><div class="actions">' +
    buttons +
    '</div></div>'
  );
}
function stat(label, glyph, value, detail, cls = '') {
  return (
    '<article class="stat"><div class="stat-label">' +
    icon(glyph, 16) +
    label +
    '</div><strong class="' +
    cls +
    '">' +
    value +
    '</strong><div class="stat-foot">' +
    detail +
    '</div></article>'
  );
}
function chartPanel() {
  return (
    '<section class="panel chart-panel"><div class="panel-title"><h2>Performance</h2><div class="segmented" aria-label="Chart period">' +
    ['1M', '3M', 'ALL']
      .map(
        (p) =>
          '<button type="button" data-action="period-' +
          p +
          '" aria-pressed="' +
          (p === period) +
          '">' +
          (p === 'ALL' ? 'All' : p) +
          '</button>'
      )
      .join('') +
    '</div></div><div class="plot-toolbar"><label class="metric-select"><select id="metric" aria-label="Chart measurement"><option value="nav" ' +
    (metric === 'nav' ? 'selected' : '') +
    '>Unit price</option><option value="value" ' +
    (metric === 'value' ? 'selected' : '') +
    '>Portfolio value</option></select>' +
    icon('chev', 13) +
    '</label><span class="plot-caption">' +
    (metric === 'nav' ? 'Adjusted for cash flows' : 'Includes cash flows') +
    '</span></div><div class="plot-wrap"><div class="plot" tabindex="0" aria-label="Chart. Use left and right arrow keys to inspect recorded dates."></div><div class="plot-tip" hidden></div></div></section>'
  );
}
function ownership() {
  const ordered = [...model.people].sort((a, b) => b.share - a.share),
    active = ordered.filter((p) => p.units > 0);
  let start = 0;
  const gradients = active.map((p) => {
    const end = start + 100 * p.share;
    const s = color(model.people.indexOf(p)) + ' ' + start + '% ' + end + '%';
    start = end;
    return s;
  });
  const donut = gradients.length
    ? 'conic-gradient(' + gradients.join(',') + ')'
    : '#343c36';
  return (
    '<section class="panel owners"><div class="panel-title"><h2>Ownership</h2>' +
    action('view-contributors', 'View all', 'text-button') +
    '</div><div class="ring-wrap"><div class="ring" style="background:' +
    donut +
    '"><div><b>' +
    active.length +
    '</b><span>' +
    (active.length === 1 ? 'investor' : 'investors') +
    '</span></div></div></div><div class="legend">' +
    (active
      .slice(0, 3)
      .map(
        (p) =>
          '<div><span class="owner-dot" style="background:' +
          color(model.people.indexOf(p)) +
          '"></span><span class="truncate">' +
          esc(p.name) +
          '</span><strong>' +
          pct(p.share) +
          '</strong></div>'
      )
      .join('') || '<p class="muted">No outstanding units</p>') +
    (active.length > 3
      ? '<div class="muted">+' + (active.length - 3) + ' more</div>'
      : '') +
    '</div></section>'
  );
}
function activityTable(list, compact = false) {
  const byId = names();
  if (!list.length)
    return (
      '<div class="empty">' +
      (query || filter !== 'all'
        ? 'No entries match these filters.'
        : 'Your first entry will appear here.') +
      '</div>'
    );
  return (
    '<div class="table-scroll"><table class="activity-table"><thead><tr><th>Entry</th><th>Contributor</th><th>Date</th><th class="num">Cash flow</th><th class="num">Market P&amp;L</th><th class="num">Account value</th></tr></thead><tbody>' +
    list
      .map((h) => {
        const e = h.entry;
        const nameStart = shared
          ? '<span class="entry-name">'
          : '<button class="entry-name entry-edit" data-action="edit-' +
            esc(e.id) +
            '" aria-label="Edit ' +
            esc(labelFor(e.type)) +
            ' on ' +
            dateText(e.date) +
            '">';
        return (
          '<tr><td>' +
          nameStart +
          '<i class="entry-icon ' +
          (e.type === 'valuation' ? 'is-mark' : '') +
          '">' +
          icon(entryIcon(e.type), 16) +
          '</i><span>' +
          labelFor(e.type) +
          (compact || !e.note ? '' : '<small>' + esc(e.note) + '</small>') +
          '</span>' +
          (shared ? '</span>' : '</button>') +
          '</td><td>' +
          esc(byId.get(e.person) || '—') +
          '</td><td>' +
          dateText(e.date) +
          '</td><td class="num">' +
          (e.type === 'valuation' ? '—' : signed(h.flow)) +
          '</td><td class="num ' +
          tone(h.pnl) +
          '">' +
          (e.type === 'opening' ? '—' : signed(h.pnl)) +
          '</td><td class="num">' +
          money(e.value) +
          '</td></tr>'
        );
      })
      .join('') +
    '</tbody></table></div>'
  );
}
function overview() {
  const { last, prior } = model;
  const foot =
    last && prior
      ? '<span class="change ' +
        tone(last.pnl) +
        '">' +
        icon(last.pnl < 0 ? 'down' : last.pnl > 0 ? 'up' : 'pulse', 15) +
        signed(last.pnl) +
        (model.periodReturn === null
          ? ''
          : ' (' + pct(model.periodReturn, true) + ')') +
        '</span><span>since ' +
        dateText(prior.date, false) +
        '</span>'
      : 'First recorded balance';
  const opening = model.history[0]?.entry.date;
  main.innerHTML =
    heading(
      'Portfolio overview',
      icon('calendar', 15) +
        'Latest valuation <span class="sep">/</span> ' +
        dateText(last?.date),
      shared
        ? action('viewer-refresh', 'Refresh', 'btn', 'refresh')
        : action('share', 'Share', 'btn', 'share') +
            action('valuation', 'Record value', 'btn', 'chart') +
            action('deposit', 'Add deposit', 'btn primary', 'plus')
    ) +
    '<div class="stats">' +
    stat('Portfolio value', 'wallet', money(model.value), foot) +
    stat(
      'Net contributions',
      'deposit',
      money(model.net),
      model.people.length + ' contributors'
    ) +
    stat(
      'Investment P&amp;L',
      'pulse',
      signed(model.gain),
      opening ? 'Since ' + dateText(opening) : 'Since inception',
      tone(model.gain)
    ) +
    '</div>' +
    '<div class="analysis-grid">' +
    chartPanel() +
    ownership() +
    '</div>' +
    '<section class="panel recent"><div class="panel-title"><h2>Recent activity</h2>' +
    action('view-activity', 'View all activity', 'text-button') +
    '</div>' +
    activityTable([...model.history].reverse().slice(0, 5), true) +
    '</section>';
  const panel = $('.chart-panel');
  const draw = () => {
    if (panel.isConnected) drawChart(panel, model, period, metric);
  };
  draw();
  observer = new ResizeObserver(draw);
  observer.observe(panel);
}
function filtersResults() {
  const by = names(),
    q = query.toLocaleLowerCase().trim();
  const shown = [...model.history]
    .reverse()
    .filter(
      ({ entry: e }) =>
        (filter === 'all' ||
          (filter === 'deposit'
            ? ['opening', 'deposit'].includes(e.type)
            : e.type === filter)) &&
        (!q ||
          [
            by.get(e.person),
            e.date,
            dateText(e.date),
            TYPES[e.type],
            e.note
          ].some((s) => s?.toLocaleLowerCase().includes(q)))
    );
  $('#entries-list').innerHTML = activityTable(shown);
  $('#entry-count').textContent =
    shown.length + (shown.length === 1 ? ' entry' : ' entries');
}
function activities() {
  main.innerHTML =
    heading(
      'Activity',
      'Cash transfers and recorded valuations.',
      action('export', 'Export CSV', 'btn', 'download') +
        (shared ? '' : action('deposit', 'Add entry', 'btn primary', 'plus'))
    ) +
    '<section class="panel"><div class="activity-tools"><label class="search">' +
    icon('search') +
    '<input id="search" type="search" placeholder="Search activity" aria-label="Search activity" value="' +
    esc(query) +
    '"></label><select id="filter" aria-label="Filter entries">' +
    [
      ['all', 'All entries'],
      ['deposit', 'Deposits'],
      ['withdrawal', 'Withdrawals'],
      ['valuation', 'Valuations']
    ]
      .map(
        ([k, v]) =>
          '<option value="' +
          k +
          '"' +
          (filter === k ? ' selected' : '') +
          '>' +
          v +
          '</option>'
      )
      .join('') +
    '</select><span id="entry-count"></span></div><div id="entries-list"></div></section>';
  filtersResults();
}
function contributors() {
  main.innerHTML =
    heading(
      'Contributors',
      'Ownership and investment results by contributor.',
      shared ? '' : action('person', 'Add contributor', 'btn primary', 'plus')
    ) +
    '<section class="panel"><div class="panel-title"><h2>Investor balances</h2><span class="muted">' +
    dateText(model.last?.date) +
    '</span></div><div class="table-scroll"><table class="investor-table"><thead><tr><th>Contributor</th><th class="num">Ownership</th><th class="num">Net contributions</th><th class="num">Current value</th><th class="num">Investment P&amp;L</th></tr></thead><tbody>' +
    model.people
      .map(
        (p, i) =>
          '<tr><td><span class="entry-name"><i class="avatar" style="--c:' +
          color(i) +
          '">' +
          esc(initials(p.name)) +
          '</i>' +
          esc(p.name) +
          '</span></td><td class="num">' +
          pct(p.share) +
          '</td><td class="num">' +
          money(p.net) +
          '</td><td class="num">' +
          money(p.value) +
          '</td><td class="num ' +
          tone(p.gain) +
          '">' +
          signed(p.gain) +
          '</td></tr>'
      )
      .join('') +
    '</tbody><tfoot><tr><th>Total</th><td class="num">' +
    pct(model.units ? 1 : 0) +
    '</td><td class="num">' +
    money(model.net) +
    '</td><td class="num">' +
    money(model.value) +
    '</td><td class="num ' +
    tone(model.gain) +
    '">' +
    signed(model.gain) +
    '</td></tr></tfoot></table></div></section>';
}
function paint() {
  observer?.disconnect();
  top();
  if (!model) {
    gate(connectionError);
    return;
  }
  ({ overview, activity: activities, contributors })[view]();
  main.insertAdjacentHTML(
    'beforeend',
    (shared
      ? '<p id="shared-warning" class="form-error" role="status"></p>'
      : '') +
      '<footer><span><i></i>Manual valuations</span><span>' +
      (shared ? 'Checks for updates every 2 min · ' : '') +
      'USD · US dollars</span></footer>'
  );
  if (shared) $('#shared-warning').textContent = sharedWarning;
}
function setPacket(p) {
  const m = calculate(p.state);
  packet = p;
  model = m;
  paint();
}
async function connect(mode, token) {
  const id = ++generation,
    client = connection(mode, token);
  const p = await client.read();
  if (id !== generation) return;
  api = client;
  connectionError = '';
  setPacket(p);
}
function openDialog(title, content) {
  if (!dialog.open) restoreFocus = document.activeElement;
  $('#dialog-body').innerHTML =
    '<div class="dialog-head"><h2>' +
    title +
    '</h2>' +
    action('close', icon('close', 20), 'icon-button') +
    '</div>' +
    content;
  $('#dialog-body .icon-button').setAttribute('aria-label', 'Close dialog');
  dialog.setAttribute('aria-label', title);
  if (!dialog.open) dialog.showModal();
  const focus =
    dialog.querySelector('[autofocus],input:not([type=hidden]),select') ||
    dialog.querySelector('button');
  focus?.focus();
}
const errorBox = '<p class="form-error" role="alert" hidden></p>';
function errorText(message) {
  const el = dialog.querySelector('.form-error');
  if (el) {
    el.hidden = false;
    el.textContent = message;
  }
}
function closeDialog() {
  if (!pending) dialog.close();
}
dialog.addEventListener('close', () => {
  if (restoreFocus?.isConnected) restoreFocus.focus();
  else main.focus({ preventScroll: true });
});
dialog.addEventListener('cancel', (e) => {
  if (pending) e.preventDefault();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) {
    const b = dialog.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      closeDialog();
  }
});
function ghDialog() {
  const tokenLink =
    'https://github.com/settings/personal-access-tokens/new?name=Ghxst+portfolio&target_name=' +
    encodeURIComponent(OWNER) +
    '&contents=write';
  openDialog(
    'Connect with GitHub',
    '<form id="github-form"><p class="intro">Use a fine-grained token for <b>' +
      esc(DATA_REPO) +
      '</b> with Contents read and write access. The token stays in this tab and connects directly to GitHub.</p><a href="' +
      tokenLink +
      '" target="_blank" rel="noreferrer" class="inline-link">Create a repository token on GitHub</a><label>GitHub token<input type="password" name="token" autocomplete="off" spellcheck="false" required autofocus></label>' +
      errorBox +
      '<div class="form-actions">' +
      action('close', 'Cancel') +
      '<button class="btn primary" type="submit">Open portfolio</button></div></form>'
  );
}
function accountDialog() {
  if (!model) {
    ghDialog();
    return;
  }
  openDialog(
    'Private ledger',
    '<div class="detail-list"><div><span>Storage</span><b>Private GitHub repository</b></div><div><span>Connection</span><b>' +
      (api.mode === 'mac' ? 'Paired Mac' : 'GitHub token') +
      '</b></div><div><span>Valuation source</span><b>Manual entry</b></div><div><span>Last valuation</span><b>' +
      dateText(model.last?.date) +
      '</b></div></div>' +
      errorBox +
      '<div class="form-actions">' +
      action('disconnect', 'Disconnect') +
      action('refresh', 'Refresh ledger', 'btn primary', 'refresh') +
      '</div>'
  );
}
let changeId, personId;
function entryForm(kind, original = null) {
  changeId = original?.id || crypto.randomUUID();
  personId = crypto.randomUUID();
  const isValue = kind === 'valuation';
  const title = original
    ? 'Edit ' + TYPES[kind].toLowerCase()
    : {
        deposit: 'Add deposit',
        withdrawal: 'Record withdrawal',
        valuation: 'Record valuation'
      }[kind];
  const tabs = original
    ? ''
    : '<div class="type-tabs" aria-label="Entry type">' +
      ['deposit', 'withdrawal', 'valuation']
        .map(
          (k) =>
            '<button type="button" data-action="form-' +
            k +
            '" aria-pressed="' +
            (kind === k) +
            '">' +
            TYPES[k] +
            '</button>'
        )
        .join('') +
      '</div>';
  openDialog(
    title,
    '<form id="entry-form" data-kind="' +
      kind +
      '" data-edit="' +
      (original ? 'yes' : 'no') +
      '">' +
      tabs +
      (!isValue
        ? '<label>Contributor<select name="person">' +
          model.people
            .map(
              (p) =>
                '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'
            )
            .join('') +
          '<option value="__new">+ New contributor</option></select></label><label id="new-name" ' +
          (model.people.length ? 'hidden' : '') +
          '>New contributor name<input name="newname" maxlength="70" autocomplete="off" ' +
          (model.people.length ? '' : 'required') +
          '></label>'
        : '') +
      '<div class="' +
      (isValue ? '' : 'field-pair') +
      '"><label>Date<input name="date" type="date" required value="' +
      todayNY() +
      '" max="' +
      todayNY() +
      '"></label>' +
      (!isValue
        ? '<label>Transfer amount<div class="currency-input"><span>$</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" required></div></label>'
        : '') +
      '</div>' +
      '<label>' +
      (isValue ? 'Total account value' : 'Account value after transfer') +
      '<div class="currency-input"><span>$</span><input name="value" inputmode="decimal" autocomplete="off" placeholder="0.00" required></div></label>' +
      '<p class="field-hint">' +
      (isValue
        ? 'Enter the total portfolio balance shown by your brokerage.'
        : 'Use the brokerage balance immediately after this transfer. This sets the price of the units exchanged.') +
      '</p>' +
      '<label>Note <small>Optional</small><input name="note" maxlength="300" placeholder="Add a note" autocomplete="off"></label><p class="date-hint" hidden></p>' +
      errorBox +
      '<div class="form-actions">' +
      action('close', 'Cancel') +
      '<button type="submit" class="btn primary">Save ' +
      (original ? 'changes' : isValue ? 'valuation' : kind) +
      '</button></div></form>'
  );
  if (original) {
    const fields = $('#entry-form').elements;
    fields.date.value = original.date;
    fields.value.value = (original.value / 100).toFixed(2);
    fields.note.value = original.note;
    if (!isValue) {
      fields.person.value = original.person;
      fields.amount.value = (original.amount / 100).toFixed(2);
    }
  }
  updateDateHint();
}
function updateDateHint() {
  const form = $('#entry-form');
  if (!form) return;
  const d = form.elements.date.value,
    el = form.querySelector('.date-hint'),
    original =
      form.dataset.edit === 'yes'
        ? packet.state.entries.find((e) => e.id === changeId)
        : null;
  const existing =
    original?.date !== d && model.history.some((h) => h.entry.date === d);
  el.hidden = !existing && !(d < model.last?.date);
  el.textContent =
    (existing ? 'This entry follows the other entries on this date. ' : '') +
    (d < model.last?.date
      ? 'Later ownership balances will be recalculated.'
      : '');
}
function personForm() {
  personId = crypto.randomUUID();
  openDialog(
    'Add contributor',
    '<form id="person-form"><label>Contributor name<input name="name" maxlength="70" autocomplete="off" required autofocus></label><p class="field-hint">Ownership begins with their first deposit.</p>' +
      errorBox +
      '<div class="form-actions">' +
      action('close', 'Cancel') +
      '<button class="btn primary" type="submit">Add contributor</button></div></form>'
  );
}
function changeFrom(form) {
  const data = new FormData(form);
  const member = (name) => ({
    id: personId,
    name: String(name).trim().normalize('NFC')
  });
  if (form.id === 'person-form')
    return { kind: 'person', member: member(data.get('name')) };
  const t = form.dataset.kind,
    isMark = t === 'valuation',
    fresh = !isMark && data.get('person') === '__new';
  const m = fresh ? member(data.get('newname')) : null;
  return {
    kind: form.dataset.edit === 'yes' ? 'edit' : 'entry',
    ...(m ? { member: m } : {}),
    entry: {
      id: changeId,
      date: String(data.get('date')),
      type: t,
      person: isMark ? null : fresh ? m.id : data.get('person'),
      amount: isMark ? 0 : parseMoney(data.get('amount')),
      value: parseMoney(data.get('value')),
      note: String(data.get('note') || '').trim()
    }
  };
}
async function submit(form) {
  if (shared || pending) return;
  const btn = form.querySelector('[type=submit]');
  const label = btn.textContent;
  pending = true;
  btn.disabled = true;
  btn.textContent = form.id === 'github-form' ? 'Connecting…' : 'Saving…';
  form.querySelector('.form-error').hidden = true;
  try {
    if (form.id === 'github-form') {
      const token = form.elements.token.value.trim();
      if (!token.startsWith('github_pat_'))
        throw new Error(
          'Use a fine-grained GitHub token starting with github_pat_.'
        );
      await connect('github', token);
      form.elements.token.value = '';
    } else {
      const change = changeFrom(form);
      applyChange(packet.state, change);
      const saved = await api.save(packet, change);
      setPacket(saved);
      toast(
        change.kind === 'person'
          ? 'Contributor added.'
          : TYPES[change.entry.type] + ' saved.'
      );
    }
    dialog.close();
  } catch (e) {
    errorText(e.message);
    if (
      api &&
      /ledger changed|New entries|connection and retry|unavailable|could not open or save/i.test(
        e.message
      ) &&
      !form.querySelector('[data-action="refresh-form"]')
    ) {
      form
        .querySelector('.form-error')
        .insertAdjacentHTML(
          'afterend',
          action('refresh-form', 'Reload saved entries', 'text-button')
        );
    }
  } finally {
    pending = false;
    btn.disabled = false;
    btn.textContent = label;
  }
}
function exportCSV() {
  const by = names(),
    rows = [
      [
        'Date',
        'Type',
        'Contributor',
        'Cash flow (USD)',
        'Account value after (USD)',
        'Note'
      ],
      ...model.history.map(({ entry: e, flow }) => [
        e.date,
        TYPES[e.type],
        by.get(e.person) || '',
        flow / 100,
        e.value / 100,
        e.note
      ])
    ];
  const url = URL.createObjectURL(
    new Blob(
      ['\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n')],
      { type: 'text/csv;charset=utf-8' }
    )
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ghxst-ledger-' + (model.last?.date || todayNY()) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function act(a) {
  if (pending) return;
  if (shared) {
    if (a === 'viewer-refresh') return refreshShared(true);
    if (
      ![
        'view-overview',
        'view-activity',
        'view-contributors',
        'period-1M',
        'period-3M',
        'period-ALL',
        'export'
      ].includes(a)
    )
      return;
  }
  if (a === 'close') return closeDialog();
  if (a === 'account' || a === 'access') return accountDialog();
  if (a === 'github') return ghDialog();
  if (!model) return;
  if (a === 'share') return showSharing(api, openDialog);
  if (a.startsWith('view-')) {
    view = a.slice(5);
    paint();
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    return;
  }
  if (a.startsWith('period-')) {
    period = a.slice(7);
    paint();
    main
      .querySelector('[data-action="' + a + '"]')
      ?.focus({ preventScroll: true });
    return;
  }
  if (a.startsWith('form-')) return entryForm(a.slice(5));
  if (a.startsWith('edit-')) {
    const e = packet.state.entries.find((e) => e.id === a.slice(5));
    if (e) return entryForm(e.type, e);
  }
  if (a === 'deposit' || a === 'valuation') return entryForm(a);
  if (a === 'person') return personForm();
  if (a === 'export') return exportCSV();
  if (a === 'refresh' || a === 'refresh-form') {
    pending = true;
    try {
      const editing = $('#entry-form')?.dataset.edit === 'yes';
      const previous =
        editing && packet.state.entries.find((e) => e.id === changeId);
      const latest = await api.read();
      const current =
        editing && latest.state.entries.find((e) => e.id === changeId);
      setPacket(latest);
      if (a === 'refresh') dialog.close();
      else if (
        previous &&
        current &&
        JSON.stringify(previous) !== JSON.stringify(current)
      ) {
        entryForm(current.type, current);
        errorText(
          'Another editor updated this entry. The form now shows the saved values. Review them before making your correction.'
        );
      } else {
        errorText('Latest entries loaded. Review the amounts and save again.');
        updateDateHint();
      }
      toast('Ledger refreshed.');
    } catch (e) {
      errorText(e.message);
    } finally {
      pending = false;
    }
    return;
  }
  if (a === 'disconnect') {
    generation++;
    api?.close?.();
    api = packet = model = null;
    history.replaceState(null, '', location.pathname);
    view = 'overview';
    query = '';
    filter = 'all';
    dialog.close();
    gate();
    return;
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b) void act(b.dataset.action);
});
document.addEventListener('submit', (e) => {
  if (e.target.closest('#dialog')) {
    e.preventDefault();
    void submit(e.target);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    query = e.target.value;
    filtersResults();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'filter') {
    filter = e.target.value;
    filtersResults();
  }
  if (e.target.id === 'metric') {
    metric = e.target.value;
    paint();
    $('#metric')?.focus({ preventScroll: true });
  }
  if (e.target.name === 'person') {
    const show = e.target.value === '__new';
    $('#new-name').hidden = !show;
    $('#new-name input').required = show;
    if (show) $('#new-name input').focus();
  }
  if (e.target.name === 'date') updateDateHint();
});
const pair =
  new URLSearchParams(location.hash.slice(1)).get('pair') ||
  history.state?.pair;
const originalSite = 'https://nikspiks-101.github.io/ghxst-capital-management/';
async function refreshShared(manual = false) {
  if (checkingShared) return;
  checkingShared = true;
  const refresh = main.querySelector('[data-action=viewer-refresh]');
  if (refresh) refresh.disabled = true;
  try {
    const fresh = await api.read();
    sharedWarning = '';
    if (packet?.sha !== fresh.sha) setPacket(fresh);
    else if ($('#shared-warning')) $('#shared-warning').textContent = '';
    if (manual) toast('Shared portfolio is up to date.');
  } catch (e) {
    if (!model || e instanceof InactiveLink) {
      observer?.disconnect();
      model = packet = null;
      query = '';
      top();
      main.innerHTML =
        '<section class="shared-empty"><div class="gate-lock">' +
        icon('shield', 22) +
        '</div><h1>Shared portfolio</h1><p>' +
        esc(e.message) +
        '</p>' +
        action('viewer-refresh', 'Check again', 'btn', 'refresh') +
        '</section>';
    } else {
      sharedWarning = 'Showing the last loaded portfolio. ' + e.message;
      $('#shared-warning').textContent = sharedWarning;
      if (manual) toast('Could not refresh the shared view.');
    }
  } finally {
    checkingShared = false;
    if (refresh) refresh.disabled = false;
  }
}
if (
  window.parent === window &&
  new URL('.', location.href).href === originalSite
) {
  location.replace(PAGES);
} else if (shared) {
  document.title = 'Shared portfolio · Ghxst Capital Management';
  const fragment = location.hash;
  api = viewerConnection(fragment.slice(1));
  top();
  document.querySelector('.skip').addEventListener('click', (e) => {
    e.preventDefault();
    main.focus();
  });
  window.addEventListener('hashchange', () => {
    if (location.hash !== fragment) location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshShared();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) void refreshShared();
  });
  setInterval(() => {
    if (!document.hidden) void refreshShared();
  }, 120000);
  await refreshShared();
} else if (location.hash === '#mac' && window.parent !== window) {
  try {
    api = await pairedConnection();
    setPacket(await api.read());
  } catch (e) {
    connectionError = e.message;
    gate(connectionError);
  }
} else if (
  pair &&
  /^[A-Za-z0-9_-]{43}$/.test(pair) &&
  location.hostname === '127.0.0.1'
) {
  history.replaceState({ pair }, '', location.pathname + location.search);
  try {
    await connect('mac', pair);
  } catch (e) {
    connectionError = e.message;
    gate(connectionError);
  }
} else {
  gate();
}
