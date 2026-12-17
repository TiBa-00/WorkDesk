import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import * as L from '../logic.js';
import * as R from '../reports.js';
import * as X from '../xlsx.js';

function sample() {
  const s = L.seedState();
  const [sauer, , viba] = s.employers;
  sauer.monthSettings.push({ ...L.DEFAULT_MONTH, hourlyWageCents: 1700 });
  viba.monthSettings.push({ ...L.DEFAULT_MONTH, hourlyWageCents: 1500, kilometerRateMillis: 300 });
  s.settings.personName = 'Max Mustermann';
  s.entries.push({ ...L.DEFAULT_ENTRY, id: 'a', employerId: sauer.id, date: '2027-01-08', start: '03:45', end: '15:30', note: 'TL Oberweißbach' });
  s.entries.push({ ...L.DEFAULT_ENTRY, id: 'b', employerId: sauer.id, date: '2027-01-22', start: '04:00', end: '16:00', note: 'TL Oberweißbach' });
  s.entries.push({ ...L.DEFAULT_ENTRY, id: 'c', employerId: viba.id, date: '2027-02-11', start: '09:00', end: '13:30', note: 'Druckabnahme',
    route: { from: 'Zuhause', stops: ['Druckerei Arnsberg'], roundTrip: true, kmTenths: 426, manual: true } });
  return { s, sauer, viba };
}

test('Abrechnungsdaten und Dateinamen', () => {
  const { s, sauer, viba } = sample();
  const d = R.reportData(s, sauer, 2027, 1, false);
  assert.equal(d.entries.length, 2);
  assert.equal(d.wageCents, 1700);
  assert.equal(R.reportFileName(d, false, 'pdf'), 'Sauerwald-Transporte Stundenzettel Januar 2027.pdf');
  const y = R.reportData(s, viba, 2027, 1, true);
  assert.equal(y.entries[0].route.rateMillis, 300);
  assert.equal(R.reportFileName(y, true, 'xlsx'), 'ViBa Grafik Jahresübersicht 2027.xlsx');
});

test('Excel-Dateien entstehen', () => {
  const { s, sauer, viba } = sample();
  const a = X.reportXlsx(R.reportData(s, sauer, 2027, 1, false), 'sauerwald');
  const b = X.reportXlsx(R.reportData(s, viba, 2027, 1, true), 'yearly');
  assert.equal(String.fromCharCode(a[0], a[1]), 'PK');
  writeFileSync('/tmp/wd/test-sauerwald.xlsx', a);
  writeFileSync('/tmp/wd/test-viba.xlsx', b);
});
