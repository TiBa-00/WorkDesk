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
  assert.equal(R.reportFileName(d, 'pdf'), 'Sauerwald-Transporte_Stundenzettel_Januar_2027.pdf');
  const y = R.reportData(s, viba, 2027, 1, true);
  assert.equal(y.entries[0].route.rateMillis, 300);
  assert.equal(R.reportFileName(y, 'xlsx'), 'ViBa_Grafik_Jahresübersicht_2027.xlsx');
});

test('Excel-Dateien entstehen', () => {
  const { s, sauer, viba } = sample();
  const a = X.reportXlsx(R.reportData(s, sauer, 2027, 1, false));
  const b = X.reportXlsx(R.reportData(s, viba, 2027, 1, true));
  assert.equal(String.fromCharCode(a[0], a[1]), 'PK');
  writeFileSync('/tmp/wd/test-sauerwald.xlsx', a);
  writeFileSync('/tmp/wd/test-viba.xlsx', b);
});

test('PDFs für alle Vorlagen, Monat und Jahr, und Vorschau-Beispiele', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  const { s, sauer, viba } = sample();
  const ski = s.employers[1];
  s.settings.templateTexts = { monthly: { title: 'Arbeitszeitnachweis', notes: 'Bitte bis zum 5. abgeben.' } };
  for (const [emp, yearly] of [[sauer, false], [sauer, true], [ski, false], [ski, true], [viba, false], [viba, true]]) {
    const doc = R.buildPDF(jsPDF, R.reportData(s, emp, 2027, 1, yearly));
    const out = new Uint8Array(doc.output('arraybuffer'));
    assert.equal(String.fromCharCode(...out.slice(0, 4)), '%PDF');
    writeFileSync(`/tmp/wd/pdfcheck-${emp.template}-${yearly ? 'jahr' : 'monat'}.pdf`, out);
  }
  for (const t of ['sauerwald', 'monthly', 'yearly']) {
    const doc = R.buildPDF(jsPDF, R.sampleData(t, 'Muster GmbH', 'Max Mustermann', s.settings));
    writeFileSync(`/tmp/wd/pdfcheck-sample-${t}.pdf`, new Uint8Array(doc.output('arraybuffer')));
  }
});

test('Überstundennachweis als eigene Seite', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  const { s, sauer } = sample();
  const d = R.reportData(s, sauer, 2027, 1, false);
  d.allocations = [{ date: '2027-01-09', minutes: 480 }, { date: '2027-01-16', minutes: 300 }];
  d.overtime = { before: 5025, after: 5025 - 780 - 4800, worked: 1425, paid: 1425 + 780, wageCents: 1700, allocations: d.allocations,
    specials: [{ description: 'Tablet', amountCents: 81600, minutes: 4800 }], carryIn: 5025,
    history: [{ month: 1, change: -5580, balance: -555 }], remark: 'Tablet über das Konto verrechnet' };
  const doc = R.buildPDF(jsPDF, d);
  assert.equal(doc.getNumberOfPages(), 2);
  writeFileSync('/tmp/wd/pdfcheck-overtime.pdf', new Uint8Array(doc.output('arraybuffer')));
  const c = R.reportData(s, sauer, 2027, 1, false);
  c.credited = true;
  c.overtime = { before: -600, after: 825, worked: 1425, paid: 0, wageCents: 1700, credited: true, carryIn: -600, history: [] };
  writeFileSync('/tmp/wd/pdfcheck-credited.pdf', new Uint8Array(R.buildPDF(jsPDF, c).output('arraybuffer')));
  const m = R.reportData(s, s.employers[1], 2027, 1, false);
  m.entries = d.entries.map(e => ({ ...e, employerId: s.employers[1].id }));
  m.allocations = d.allocations; m.wageCents = 1700;
  writeFileSync('/tmp/wd/pdfcheck-monthly-alloc.pdf', new Uint8Array(R.buildPDF(jsPDF, m).output('arraybuffer')));
});

test('Jahresübersicht aus Abschlüssen (wie Numbers-Tabelle)', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  const { s, sauer } = sample();
  sauer.openingOvertimeMinutes = 83 * 60 + 45;
  s.reports.push({ id: 'r1', employerId: sauer.id, year: 2027, month: 1, version: 1, workedMinutes: 1425, paidMinutes: 2100, wageCents: 1700, note: 'Thermomix gekauft (=80h)' });
  s.overtime.push({ id: 'o', employerId: sauer.id, date: '2027-01-31', minutes: 1425 - 2100, kind: 'closing', reportKey: 'x', note: '' });
  const sum = L.yearSummary(s, sauer, 2027);
  assert.equal(sum.months[0].overtime, -675);
  assert.equal(sum.carryIn, 5025);
  assert.equal(sum.endBalance, 5025 - 675);
  const d = R.reportData(s, sauer, 2027, 12, true);
  assert.ok(d.summary);
  writeFileSync('/tmp/wd/pdfcheck-yeartable.pdf', new Uint8Array(R.buildPDF(jsPDF, d).output('arraybuffer')));
  const sheets = X.reportSheets(d);
  assert.equal(sheets[0].name, 'Jahresübersicht');
});
