// Abrechnungsart „Gehalt“: Stundenlohn = (Gehalt + Extras) ÷ Stunden, je Monat und im Jahr.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import * as G from '../gehalt.js';

function setup() {
  const e = { ...L.DEFAULT_EMPLOYER, id: 'p', salaried: true, monthSettings: [{ ...L.DEFAULT_MONTH, year: 2026, month: 12, salaryCents: 45000 }, { ...L.DEFAULT_MONTH, year: 2027, month: 3, salaryCents: 50000 }] };
  const entry = (date, start, end) => ({ ...L.DEFAULT_ENTRY, id: date + start, employerId: 'p', date, start, end, breakMinutes: 0 });
  const state = { employers: [e], reports: [], money: [{ id: 'b', employerId: 'p', kind: 'received', date: '2027-01-20', amountCents: 5000, note: 'Bonus' }],
    entries: [entry('2026-12-03', '08:00', '13:00'), entry('2026-12-10', '08:00', '14:00'), entry('2027-01-07', '08:00', '13:00'), entry('2027-01-14', '08:00', '14:00'), entry('2027-01-21', '08:00', '12:00'), entry('2027-03-02', '08:00', '18:00')] };
  return { e, state };
}

test('Monat: Gehalt, Extras, Stundenlohn', () => {
  const { e, state } = setup();
  const dez = G.salaryMonth(state, e, 2026, 12), jan = G.salaryMonth(state, e, 2027, 1);
  assert.deepEqual([dez.minutes, dez.salaryCents, dez.extraCents, dez.perHour], [660, 45000, 0, 4091]);
  assert.deepEqual([jan.minutes, jan.days, jan.totalCents, jan.perHour], [900, 3, 50000, 3333]);
});

test('Gehalt ab einem Monat: Erhöhung im März', () => {
  const { e, state } = setup();
  assert.equal(G.salaryMonth(state, e, 2027, 2).salaryCents, 45000);
  assert.equal(G.salaryMonth(state, e, 2027, 3).salaryCents, 50000);
  assert.equal(G.salaryMonth(state, e, 2027, 2).perHour, null); // keine Stunden
});

test('Jahr: spätere Monate ohne Gehalt, Ø über alles', () => {
  const { e, state } = setup();
  const y = G.salaryYear(state, e, 2027, '2027-03-31');
  assert.deepEqual([y.minutes, y.salaryCents, y.extraCents, y.totalCents], [1500, 140000, 5000, 145000]);
  assert.equal(y.perHour, Math.round(145000 * 60 / 1500));
  assert.ok(y.months.slice(3).every(m => m.future && m.salaryCents === 0));
});

test('Verlauf bis zum Monat', () => {
  const { e, state } = setup();
  const h = G.salaryHistory(state, e, 2027, 1);
  assert.deepEqual([h.months.length, h.minutes, h.totalCents], [1, 900, 50000]);
});
