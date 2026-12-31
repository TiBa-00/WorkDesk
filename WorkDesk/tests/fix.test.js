// Preis einer Sonderleistung nachträglich korrigiert (fixOf): zuerst bei dieser Sonderleistung, Rest wie Plusstunden; Stand passt immer zum Konto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const H = 60;
function setup(opening = 0) {
  const e = { ...L.DEFAULT_EMPLOYER, id: 'x', openingOvertimeMinutes: opening * H };
  const sp = { id: 'tab', employerId: 'x', date: '2026-12-02', description: 'Tablet', amountCents: 80000, kind: 'goods', offset: true, minutes: 80 * H, wageCents: 1000 };
  const state = { employers: [e], specials: [sp], entries: [], reports: [],
    overtime: [{ id: 'o1', employerId: 'x', date: '2026-12-02', minutes: -80 * H, kind: 'special', specialId: 'tab' }] };
  const add = (date, h, extra = {}) => state.overtime.push({ id: date + h, employerId: 'x', date, minutes: h * H, kind: 'correction', ...extra });
  const fix = (date, h, cents) => add(date, h, { fixOf: 'tab', amountCents: cents });
  const check = () => { const r = L.specialLedger(state, e); assert.equal(r.balance, L.overtimeBalance(e, state.overtime), 'Stand = Konto'); return r; };
  return { state, add, fix, check };
}

test('Minus: 800 € → 650 €, 20 h gearbeitet → noch 45 h offen', () => {
  const t = setup(0);
  t.add('2026-12-31', 20);
  t.fix('2027-01-20', 15, 65000);
  const r = t.check(), it = r.items.get('tab');
  assert.deepEqual([it.total / H, it.remaining / H, r.balance / H], [65, 45, -45]);
  assert.deepEqual(it.fixes.map(f => [f.minutes / H, f.used / H, f.cents]), [[15, 15, 65000]]);
});

test('Plus: 100 h, Tablet sofort abgearbeitet; Korrektur kommt als Plusstunden zurück', () => {
  const t = setup(100);
  t.fix('2027-01-20', 15, 65000);
  const r = t.check(), it = r.items.get('tab');
  assert.deepEqual([it.remaining, r.balance / H, it.fixes[0].used], [0, 35, 0]);
  assert.equal(it.doneDate, '2026-12-02');
});

test('Teilweise: noch 10 h offen, Korrektur 15 h → erledigt, 5 h Plus', () => {
  const t = setup(0);
  t.add('2026-12-31', 70);
  t.fix('2027-01-20', 15, 65000);
  const r = t.check(), it = r.items.get('tab');
  assert.deepEqual([it.remaining, it.doneDate, it.fixes[0].used / H, r.balance / H], [0, '2027-01-20', 10, 5]);
});

test('Teurer geworden: erledigte Sonderleistung ist wieder offen', () => {
  const t = setup(80);
  t.fix('2027-01-20', -10, 90000);
  const r = t.check(), it = r.items.get('tab');
  assert.deepEqual([it.total / H, it.remaining / H, it.doneDate, r.balance / H], [90, 10, null, -10]);
  t.add('2027-01-31', 4);
  const r2 = t.check();
  assert.equal(r2.items.get('tab').remaining / H, 6);
});

test('Teurer geworden mit Guthaben: aus dem Plus verrechnet', () => {
  const t = setup(100);
  t.fix('2027-01-20', -10, 90000);
  const r = t.check(), it = r.items.get('tab');
  assert.deepEqual([it.remaining, r.balance / H], [0, 10]);
});
