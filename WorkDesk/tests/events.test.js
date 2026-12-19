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
