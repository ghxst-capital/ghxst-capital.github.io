export const TYPES = {
  opening: 'Opening capital',
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  valuation: 'Valuation'
};
const ID = /^[a-zA-Z0-9_-]{1,80}$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_LIMIT = 99999999999999;
const fail = (message) => {
  throw new Error(message);
};
export const nameKey = (s) =>
  s.normalize('NFKC').trim().toLocaleLowerCase('en-US');
export function todayNY(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  return ['year', 'month', 'day']
    .map((k) => parts.find((p) => p.type === k).value)
    .join('-');
}
export function parseMoney(raw) {
  const s = String(raw).trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s))
    fail('Enter a dollar amount with up to two decimal places.');
  const [whole, fraction = ''] = s.replaceAll(',', '').split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > MONEY_LIMIT)
    fail('This amount is outside the supported range.');
  return amount;
}
function validDate(s) {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const parsed = new Date(s + 'T12:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === s;
}
function isMoney(n) {
  return Number.isSafeInteger(n) && n >= 0 && n <= MONEY_LIMIT;
}
function assertPeople(people) {
  const ids = new Set(),
    names = new Set();
  for (const p of people) {
    if (!p || typeof p.id !== 'string' || !ID.test(p.id) || ids.has(p.id))
      fail('Contributor identifiers must be unique.');
    if (
      typeof p.name !== 'string' ||
      p.name !== p.name.trim() ||
      p.name.length < 1 ||
      p.name.length > 70 ||
      /[\u0000-\u001f\u007f]/.test(p.name)
    )
      fail('Enter a contributor name of 1–70 characters.');
    if (names.has(nameKey(p.name)))
      fail(
        'A contributor already uses that name. Select the existing contributor.'
      );
    ids.add(p.id);
    names.add(nameKey(p.name));
  }
}
function displayedBalances(people, units, total, value) {
  const balances = people.map((p) => {
    const precise = total ? value * (units.get(p.id) / total) : 0;
    const cents = Math.floor(precise);
    return { id: p.id, cents, remainder: precise - cents };
  });
  const spare = value - balances.reduce((s, b) => s + b.cents, 0);
  if (spare < 0 || spare > balances.length)
    fail('The contributor values could not be reconciled to the account.');
  balances.sort(
    (a, b) => b.remainder - a.remainder || a.id.localeCompare(b.id)
  );
  for (let i = 0; i < spare; i++) balances[i].cents++;
  return new Map(balances.map((b) => [b.id, b.cents]));
}

export function calculate(state) {
  if (
    !state ||
    state.version !== 1 ||
    !Array.isArray(state.people) ||
    !Array.isArray(state.entries)
  )
    fail('The ledger file has an unsupported format.');
  assertPeople(state.people);
  const units = new Map(state.people.map((p) => [p.id, 0])),
    capital = new Map(units),
    history = [],
    seen = new Set();
  let openingPrice = 0,
    totalUnits = 0,
    net = 0,
    lastValue = 0,
    previousDate = '',
    cycle = 0;
  for (const [i, e] of state.entries.entries()) {
    if (!e || typeof e.id !== 'string' || !ID.test(e.id) || seen.has(e.id))
      fail('Each entry needs a unique identifier.');
    if (!validDate(e.date) || e.date < previousDate)
      fail('Entries must use valid dates in chronological order.');
    if (
      !Object.hasOwn(TYPES, e.type) ||
      !isMoney(e.amount) ||
      !isMoney(e.value) ||
      typeof e.note !== 'string' ||
      e.note.length > 300
    )
      fail('Check the entry type, amounts and note.');
    seen.add(e.id);
    previousDate = e.date;
    const mark = e.type === 'valuation',
      opening = e.type === 'opening',
      withdrawal = e.type === 'withdrawal';
    if (opening !== (i === 0))
      fail('The first entry must be opening capital. It can occur only once.');
    if (
      mark
        ? e.person !== null || e.amount !== 0
        : !units.has(e.person) || e.amount <= 0
    )
      fail(
        'A transfer needs a contributor and a positive amount. A valuation needs only the account value.'
      );
    const flow = mark ? 0 : withdrawal ? -e.amount : e.amount;
    const before = e.value - flow;
    if (!opening && before < 0)
      fail('The balance after this deposit must cover the full deposit.');
    let price = totalUnits ? before / totalUnits : openingPrice;
    let issued = 0;
    if (opening) {
      if (e.amount !== e.value)
        fail('Opening capital must equal the opening account value.');
      price = openingPrice = e.value / 100;
      issued = 100;
      cycle = 1;
    } else {
      if (!totalUnits && before !== 0)
        fail(
          'An empty fund must be restarted with a deposit equal to its balance.'
        );
      if (!mark && totalUnits > 0 && before <= 0)
        fail('A cash transfer requires a positive pre-transfer valuation.');
      if (withdrawal) {
        const held = units.get(e.person),
          available = Math.round(held * price);
        if (!held || e.amount > available)
          fail(
            'The withdrawal exceeds this contributor’s balance at the transfer valuation.'
          );
        issued = e.amount === available ? -held : -e.amount / price;
      } else if (!mark) {
        if (!totalUnits) cycle++;
        issued = e.amount / price;
      }
    }
    if (!mark) {
      units.set(e.person, units.get(e.person) + issued);
      capital.set(e.person, capital.get(e.person) + flow);
      totalUnits = [...units.values()].reduce((sum, u) => sum + u, 0);
    }
    if (
      !Number.isFinite(totalUnits) ||
      totalUnits < 0 ||
      (!totalUnits && e.value !== 0)
    )
      fail('These units do not reconcile to the account value.');
    net += flow;
    if (!Number.isSafeInteger(net))
      fail('The cumulative contributions exceed the supported range.');
    const nav = totalUnits ? e.value / totalUnits : null;
    history.push({
      entry: e,
      flow,
      issued,
      units: totalUnits,
      net,
      nav,
      cycle,
      pnl: i ? before - lastValue : 0
    });
    lastValue = e.value;
  }
  const balances = displayedBalances(
    state.people,
    units,
    totalUnits,
    lastValue
  );
  const people = state.people.map((p) => ({
    ...p,
    units: units.get(p.id),
    share: totalUnits ? units.get(p.id) / totalUnits : 0,
    value: balances.get(p.id),
    net: capital.get(p.id),
    gain: balances.get(p.id) - capital.get(p.id)
  }));
  const days = [];
  for (const h of history) {
    const same = days.at(-1)?.date === h.entry.date;
    const prior = same ? days.at(-1) : null;
    if (same) days.pop();
    days.push({
      date: h.entry.date,
      nav: h.nav,
      value: h.entry.value,
      net: h.net,
      cycle: h.cycle,
      flow: (prior?.flow ?? 0) + h.flow,
      pnl: (prior?.pnl ?? 0) + h.pnl
    });
  }
  const last = days.at(-1),
    prior = days.at(-2);
  const periodReturn =
    last &&
    prior &&
    last.cycle === prior.cycle &&
    prior.nav > 0 &&
    last.nav !== null
      ? last.nav / prior.nav - 1
      : null;
  const sinceOpening =
    last?.cycle === 1 && last.nav !== null && openingPrice > 0
      ? last.nav / openingPrice - 1
      : null;
  return {
    people,
    history,
    days,
    last,
    prior,
    periodReturn,
    sinceOpening,
    value: lastValue,
    net,
    gain: lastValue - net,
    units: totalUnits,
    openingPrice
  };
}

export function applyChange(state, change, today = todayNY()) {
  if (!change || !['entry', 'edit', 'person'].includes(change.kind))
    fail('Unsupported change.');
  let people = state.people,
    entries = state.entries;
  if (change.member) {
    const m = change.member;
    if (!people.some((p) => p.id === m.id && p.name === m.name))
      people = [...people, { id: m.id, name: m.name }];
  } else if (change.kind === 'person') fail('A contributor name is required.');
  if (change.kind === 'entry' || change.kind === 'edit') {
    const e = change.entry;
    if (!e || !validDate(e.date) || e.date > today)
      fail('Choose today or an earlier date.');
    const normalized = {
      id: e.id,
      date: e.date,
      type: e.type,
      person: e.person,
      amount: e.amount,
      value: e.value,
      note: e.note
    };
    const existing = entries.find((x) => x.id === e.id);
    if (change.kind === 'edit') {
      if (!existing)
        fail('The entry selected for editing is no longer available.');
      if (existing.type !== normalized.type)
        fail('An edit must preserve the entry type.');
      if (existing.date === e.date)
        entries = entries.map((x) => (x.id === e.id ? normalized : x));
      else {
        const remaining = entries.filter((x) => x.id !== e.id),
          next = remaining.findIndex((x) => x.date > e.date);
        entries =
          next < 0
            ? [...remaining, normalized]
            : [
                ...remaining.slice(0, next),
                normalized,
                ...remaining.slice(next)
              ];
      }
    } else if (existing) {
      if (
        Object.keys(normalized).some((key) => existing[key] !== normalized[key])
      )
        fail('This entry identifier is already in use.');
    } else {
      const next = entries.findIndex((x) => x.date > e.date);
      entries =
        next < 0
          ? [...entries, normalized]
          : [...entries.slice(0, next), normalized, ...entries.slice(next)];
    }
  }
  const result = { version: 1, people, entries };
  calculate(result);
  return result;
}
