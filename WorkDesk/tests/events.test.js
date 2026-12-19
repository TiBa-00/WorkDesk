// Beispieldaten „Schützenfeste“ (events.js braucht eine kleine Browser-Attrappe)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

globalThis.document ??= { addEventListener() {}, getElementById() { return null }, querySelector() { return null } };
globalThis.window ??= globalThis;
const EV = await import('../events.js');

test('Beispieldaten: einmalig, eigener Arbeitgeber im Event-Modus, nur 2026, kommt nach Löschen nicht wieder', () => {
  const st = L.seedState();
  const before = { entries: st.entries.length, overtime: JSON.stringify(st.overtime), reports: st.reports.length };
  assert.equal(EV.addSampleEvents(st), true);
  assert.equal(EV.addSampleEvents(st), false);
  const e = st.employers.filter(x => x.name === 'Schützenfeste');
  assert.equal(e.length, 1); assert.equal(e[0].docOnly, true);
  const mine = st.entries.filter(x => x.employerId === e[0].id);
  assert.ok(mine.every(x => x.date.startsWith('2026-') && x.eventId));
  assert.equal(st.entries.length - before.entries, mine.length); // nichts anderes geändert
  assert.equal(JSON.stringify(st.overtime), before.overtime); assert.equal(st.reports.length, before.reports);
  const y = L.eventsYear(st, e[0], 2026);
  assert.deepEqual(y.events.map(i => [i.ev.name, i.minutes, i.paid]), [['Schützenfest Brilon', 1440, 41250], ['Schützenfest Olsberg', 960, 0], ['Kirmes Bestwig', 360, 0]]);
  assert.equal(y.perHour, Math.round(41250 * 60 / 1440)); assert.equal(y.unpaid, 1); assert.equal(y.open, 1);
  assert.deepEqual(st.events.filter(x => x.settled).map(x => x.name), ['Schützenfest Brilon']); // bezahlt → Archiv
  assert.equal(L.eventsYear(st, e[0], 2027).events.length, 0); // 2027 bleibt leer
  // gelöscht → nicht wieder anlegen
  const st2 = L.normalizeData(JSON.parse(JSON.stringify(L.backupData(st))));
  st2.employers = st2.employers.filter(x => x.name !== 'Schützenfeste');
  assert.equal(EV.addSampleEvents(st2), false);
});

test('Event-Modus: offene Events gehen ins nächste Jahr mit, Erinnerung bei fehlendem Geld, 15-Stunden-Grenze', () => {
  const st = L.seedState(); EV.addSampleEvents(st);
  const e = st.employers.find(x => x.name === 'Schützenfeste');
  const jan = new Date('2027-01-10T12:00:00');
  const y27 = L.eventsYear(st, e, 2027, jan);
  assert.deepEqual(y27.carried.map(i => i.ev.name), ['Schützenfest Olsberg', 'Kirmes Bestwig']); // offen → mitgenommen
  assert.equal(y27.minutes, 0); assert.equal(y27.paid, 0); // nicht doppelt gezählt
  assert.equal(L.eventsYear(st, e, 2026, jan).carried.length, 0);
  assert.equal(L.eventsYear(st, e, 2028, jan).carried.length, 0); // nicht in die Zukunft
  const ols = st.events.find(x => x.name === 'Schützenfest Olsberg');
  ols.closedAt = '2026-12-01T10:00:00.000Z';
  assert.deepEqual(L.overdueEvents(st, e, new Date('2026-12-20T12:00:00')), []); // 2 Wochen < 4
  assert.deepEqual(L.overdueEvents(st, e, jan).map(o => [o.info.ev.name, o.weeks]), [['Schützenfest Olsberg', 5]]);
  e.payReminderWeeks = 0; assert.equal(L.overdueEvents(st, e, jan).length, 0); // „nie“
  e.payReminderWeeks = 6; assert.equal(L.overdueEvents(st, e, jan).length, 0);
  ols.settled = true; e.payReminderWeeks = 4; assert.equal(L.overdueEvents(st, e, jan).length, 0); // erledigt
  assert.equal(L.eventsYear(st, e, 2027, jan).carried.length, 1); // nur noch Kirmes
  assert.equal(L.runMinutes('2026-12-19T06:00:00.000Z', new Date('2026-12-19T21:01:00.000Z')), 901);
  assert.ok(L.runMinutes('2026-12-19T06:00:00.000Z', new Date('2026-12-19T21:00:00.000Z')) <= L.LONG_RUN_MINUTES);
});
