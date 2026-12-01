import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChange,
  calculate,
  parseMoney,
  todayNY
} from '../site/ledger.mjs';
import { csvCell } from '../site/ui.mjs';

const opening = {
  id: 'open',
  person: 'p1',
  date: '2025-01-02',
  type: 'opening',
  amount: 10000,
  value: 10000,
  note: ''
};
const base = () => ({
  version: 1,
  people: [{ id: 'p1', name: 'Investor A' }],
  entries: [{ ...opening }]
});
function edit(state, fields, member, kind = 'entry') {
  return applyChange(
    state,
    {
      kind,
      member,
      entry: {
        note: '',
        person: 'p1',
        type: 'deposit',
        date: '2025-01-03',
        amount: 1000,
        value: 11000,
        id: 'flow',
        ...fields
      }
    },
    '2025-12-31'
  );
}
const b = { id: 'p2', name: 'Investor B' };
test('shares are priced before transfers and every previous row is carried forward', () => {
  let s = edit(base(), { value: 15000, amount: 5000 });
  s = edit(
    s,
    { id: 'b', person: 'p2', date: '2025-01-04', value: 32000, amount: 2000 },
    b
  );
  const m = calculate(s);
  assert.deepEqual(
    m.people.map((p) => p.value),
    [30000, 2000]
  );
  assert.deepEqual(
    m.people.map((p) => p.net),
    [15000, 2000]
  );
  assert.equal(m.gain, 15000);
  assert.equal(m.periodReturn, 1);
});
test('a third contributor and multiple transfers on one date preserve day P&L', () => {
  let s = edit(base(), { person: b.id }, b);
  s = edit(
    s,
    { id: 'c', person: 'p3', amount: 2000, value: 13000 },
    { id: 'p3', name: 'Investor C' }
  );
  const m = calculate(s);
  assert.deepEqual(
    m.people.map((p) => p.value),
    [10000, 1000, 2000]
  );
  assert.equal(m.days.length, 2);
  assert.equal(m.last.pnl, 0);
  assert.equal(m.periodReturn, 0);
});
test('withdrawal at a loss, full redemption and reopening', () => {
  let s = edit(base(), { type: 'withdrawal', amount: 8000, value: 0 });
  let m = calculate(s);
  assert.equal(m.people[0].gain, -2000);
  assert.equal(m.units, 0);
  s = edit(
    s,
    {
      id: 'restart',
      person: b.id,
      amount: 900,
      value: 900,
      date: '2025-01-04'
    },
    b
  );
  m = calculate(s);
  assert.equal(m.people[1].value, 900);
  assert.equal(m.sinceOpening, null);
  assert.equal(m.periodReturn, null);
});
test('displayed ownership balances reconcile to the penny', () => {
  let s = edit(base(), { person: b.id, amount: 10000, value: 20000 }, b);
  s = edit(s, {
    id: 'mark',
    type: 'valuation',
    person: null,
    amount: 0,
    value: 20001
  });
  assert.deepEqual(
    calculate(s).people.map((p) => p.value),
    [10001, 10000]
  );
});
test('market losses remain visible on a day with net deposits', () => {
  const m = calculate(edit(base(), { amount: 4000, value: 13500 }));
  assert.equal(m.last.pnl, -500);
  assert.equal(m.gain, -500);
  assert.ok(Math.abs(m.periodReturn + 0.05) < 1e-10);
});
test('backdated entries are inserted chronologically and same-day edits keep their position', () => {
  let s = edit(base(), { date: '2025-01-09' });
  s = edit(s, {
    id: 'past',
    date: '2025-01-04',
    person: null,
    type: 'valuation',
    amount: 0,
    value: 10200
  });
  s = edit(s, { id: 'later', date: '2025-01-09', value: 12000 });
  s = edit(s, { ...s.entries[2], note: 'Corrected' }, null, 'edit');
  assert.deepEqual(
    s.entries.map((e) => e.id),
    ['open', 'past', 'flow', 'later']
  );
  assert.equal(s.entries[2].note, 'Corrected');
});
test('a historical edit cannot invalidate a later withdrawal', () => {
  let s = edit(base(), { person: b.id, amount: 5000, value: 15000 }, b);
  s = edit(s, {
    id: 'out',
    date: '2025-01-04',
    person: b.id,
    type: 'withdrawal',
    amount: 4000,
    value: 11000
  });
  assert.throws(
    () =>
      edit(s, { ...s.entries[1], amount: 1000, value: 11000 }, null, 'edit'),
    /exceeds/
  );
});
test('retrying a submitted deposit or member is idempotent', () => {
  const change = { person: b.id },
    s = edit(base(), change, b);
  assert.deepEqual(edit(s, change, b), s);
  assert.throws(() => edit(s, { ...change, amount: 999 }, b), /identifier/);
  assert.throws(
    () =>
      applyChange(s, {
        kind: 'person',
        member: { id: 'p3', name: 'INVESTOR B' }
      }),
    /already/
  );
});
test('reject invalid cash, dates, unowned withdrawals and inconsistent founding values', () => {
  for (const fields of [
    { amount: 0 },
    { value: 100, amount: 101 },
    { type: 'withdrawal', amount: 11000, value: 0, person: 'missing' },
    { date: '2025-02-30' },
    { date: '2026-01-04' },
    { type: 'valuation', person: null, amount: 7 },
    { type: 'opening' }
  ])
    assert.throws(() => edit(base(), fields));
  assert.throws(
    () => calculate({ ...base(), entries: [{ ...opening, value: 99 }] }),
    /Opening/
  );
});
test('typed dollars keep exact cents and CSV protects spreadsheet text fields', () => {
  assert.equal(parseMoney('1,234.06'), 123406);
  assert.equal(parseMoney('0.01'), 1);
  for (const bad of ['', '1.111', '0x11', '-0.2', '1,2', 'Infinity', '2e4'])
    assert.throws(() => parseMoney(bad));
  assert.equal(csvCell('=test'), '"\'=test"');
  assert.equal(csvCell(-3), '"-3"');
  assert.equal(todayNY(new Date('2025-02-01T02:00:00Z')), '2025-01-31');
});
