// Sauerwald-Zettel ohne Pausenspalte: Ende = Beginn + gearbeitete Zeit, Pausen-Tabelle fürs Überstundenblatt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import * as R from '../reports.js';

const E = (day, start, end, breakMinutes, note = '') => ({ ...L.DEFAULT_ENTRY, id: day + start, employerId: 'x', date: `2026-12-${day}`, start, end, breakMinutes, note });
const d = (template, entries) => ({ template, year: 2026, month: 12, entries, allocations: [] });

test('Pause und Lücke: Stundenzettel-Ende und tatsächliche Zeiten', () => {
  const p = R.pauseDays(d('sauerwald', [E('23', '11:00', '17:00', 60, 'Tour'), E('12', '07:00', '11:30', 0, 'Lager'), E('12', '12:15', '15:00', 0, 'Tour'), E('02', '08:00', '14:00', 0)]));
  assert.equal(p.length, 2, 'Tag ohne Pause gehört nicht dazu');
  assert.deepEqual(p.map(x => [x.date, x.pause, x.minutes, x.shown]), [['2026-12-12', 45, 435, '14:15'], ['2026-12-23', 60, 300, '16:00']]);
  assert.equal(p[0].note, 'Lager; Tour');
});

test('Nur Sauerwald, Verrechnungstage nicht', () => {
  assert.equal(R.pauseDays(d('monthly', [E('23', '11:00', '17:00', 60)])).length, 0);
  assert.equal(R.pauseDays({ ...d('sauerwald', [E('23', '11:00', '17:00', 60)]), allocations: [{ date: '2026-12-23', minutes: 300 }] }).length, 0);
});

test('PDF: Stundenzettel 11:00–16:00, Überstundenblatt mit Pausen-Tabelle', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  const x = R.sampleData('sauerwald', 'Sauerwald-Transporte', 'Till Balkenhol', {});
  Object.assign(x, { year: 2026, month: 12, entries: [E('23', '11:00', '17:00', 60, 'Tour Winterberg')] });
  x.overtime = { before: 0, after: 0, worked: 300, paid: 300, wageCents: x.wageCents, conv: [], moves: [], specials: [], banked: [], allocations: [], history: [], carryIn: 0 };
  const raw = R.buildPDF(jsPDF, x).output();
  assert.match(raw, /\(16:00\)/); assert.doesNotMatch(raw, /\(17:00\)[^]*Bemerkung zu Pausen/);
  assert.match(raw, /Bemerkung zu Pausen/); assert.match(raw, /\(60 min\)/); assert.match(raw, /11:00.16:00/);
});
