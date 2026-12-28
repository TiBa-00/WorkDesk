// Beispieljahr 2027 (Sauerwald): Lohn 17 € bis April, 18 € ab Mai, offene Sonderleistung beim Lohnwechsel,
// Auslagen, Monat „Nichts auszahlen“, Dezember offen. Jahresübersicht, Rechenprüfung und PDF müssen zusammenpassen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as L from '../logic.js';
import * as R from '../reports.js';
import { checkYear } from '../check.js';

test('Beispieljahr mit Lohnwechsel im Mai: Umrechnung, Sonderleistungen, Summen, PDF', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  const pad = n => String(n).padStart(2, '0');
  const ms = [{ year: 2027, month: 1, hourlyWageCents: 1700, limitKind: 'euro', limitValue: 60300, kilometerRateMillis: 0 },
    { year: 2027, month: 5, hourlyWageCents: 1800, limitKind: 'euro', limitValue: 60300, kilometerRateMillis: 0 }];
  const e = { ...L.DEFAULT_EMPLOYER, id: 'sw', name: 'Sauerwald-Transporte', template: 'sauerwald', quarterHours: true, monthlyLimitEnabled: true, monthSettings: ms };
  const state = { employers: [e], entries: [], reports: [], specials: [], overtime: [], settings: {} };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const notes = ['Tour Meschede', 'Lager Winterberg', 'TL Oberweißbach', 'Tour Brilon', 'TL Olsberg'];

  // Arbeitstage je Monat (Zahl der Tage, ungefähr) – Juli Urlaub
  const daysPer = [5, 4, 5, 4, 5, 6, 2, 5, 6, 6, 5, 4];
  for (let mo = 1; mo <= 12; mo++) {
    const used = new Set();
    while (used.size < daysPer[mo - 1]) used.add(2 + Math.floor(rnd() * 26));
    for (const d of used) {
      const start = (5 + Math.floor(rnd() * 3)) * 60, len = (6 + Math.floor(rnd() * 5)) * 60 + Math.floor(rnd() * 4) * 15;
      state.entries.push({ ...L.DEFAULT_ENTRY, id: L.uuid(), employerId: 'sw', date: `2027-${pad(mo)}-${pad(d)}`, start: L.minutesToTime(start), end: L.minutesToTime(start + len),
        breakMinutes: 30, note: notes[Math.floor(rnd() * notes.length)] });
    }
  }
  // Sonderleistung / Auslage buchen wie das Fenster in der App
  function special(date, description, euro, kind = 'goods', note = '') {
    const p = L.parseDate(date), wage = L.settingsFor(e, p.year, p.month).hourlyWageCents, amountCents = Math.round(euro * 100), adv = kind === 'advance';
    const x = { id: L.uuid(), employerId: 'sw', date, description, amountCents, kind, offset: true, wageCents: wage, note,
      minutes: adv ? -L.advanceMinutes(amountCents, wage, L.unit(e)) : L.specialMinutes(amountCents, wage, L.unit(e)), createdAt: `${date}T12:00:00Z` };
    state.specials.push(x);
    state.overtime.push({ id: L.uuid(), employerId: 'sw', date, minutes: -x.minutes, kind: 'special', specialId: x.id, reportKey: null, note: `Sonderleistung: ${description}` });
  }
  // Abrechnung wie readClosing + Buchen in der App (Auszahlung nie über die Grenze, weniger → ganze Tage aufs Konto)
  function close(mo, choice) {
    const key = L.closingKey('sw', 2027, mo);
    const list = L.entriesInMonth(state.entries, 'sw', 2027, mo), wage = L.settingsFor(e, 2027, mo).hourlyWageCents;
    const eqOf = x => L.equivMinutes(e, x, wage), worked = list.reduce((s, x) => s + eqOf(x), 0), limit = L.monthLimitMinutes(e, 2027, mo);
    const monthEnd = `2027-${pad(mo)}-${pad(L.daysInMonth(2027, mo))}`;
    const before = L.overtimeBalanceExcept(e, state.overtime.filter(t => !t.date || t.date <= monthEnd), key);
    let paid = { gearbeitet: worked, grenze: limit, nichts: 0, minus: Math.max(0, worked + before) }[choice];
    paid = Math.min(L.floorUnit(paid, 15), limit);
    const pick = paid > 0 && paid < worked ? L.pickPaidDays(list, paid, 15, eqOf) : null;
    if (pick) paid = pick.minutes;
    let diff = worked - paid;
    if (diff < 0 && -diff < L.ALLOC_MIN) { paid = worked; diff = 0; }
    state.reports.push({ id: L.uuid(), employerId: 'sw', year: 2027, month: mo, version: 1, createdAt: `${monthEnd}T20:00:00Z`, workedMinutes: worked, paidMinutes: paid,
      paidCents: L.closingCents(e, list, { paid, banked: pick?.bank || [], split: pick?.split || null }, wage), wageCents: wage, before, after: before + diff, note: '' });
    state.overtime = state.overtime.filter(t => t.reportKey !== key);
    if (diff) state.overtime.push({ id: L.uuid(), employerId: 'sw', date: monthEnd, minutes: diff, kind: 'closing', reportKey: key });
    return { worked, paid, diff };
  }
  const plan = { 1: 'grenze', 2: 'gearbeitet', 3: 'grenze', 4: 'grenze', 5: 'gearbeitet', 6: 'gearbeitet', 7: 'gearbeitet', 8: 'gearbeitet', 9: 'gearbeitet', 10: 'nichts', 11: 'gearbeitet' };
  const log = [];
  for (let mo = 1; mo <= 12; mo++) {
    if (mo === 2) special('2027-02-14', 'Reifen', 200, 'advance', 'Winterreifen Transporter');
    if (mo === 3) special('2027-03-10', 'Tablet', 500, 'goods', 'iPad für Lieferscheine');
    if (mo === 6) special('2027-06-03', 'Tanken', 60, 'advance', 'Diesel');
    if (mo === 8) special('2027-08-20', 'Handy', 150);
    L.syncWageConversions(state, `2027-${pad(mo)}-01`);
    if (plan[mo]) log.push([mo, plan[mo], close(mo, plan[mo])]);
  }

  L.syncWageConversions(state, '2027-12-21');
  const d = R.reportData(state, e, 2027, 12, true), s = d.summary;
  assert.deepEqual(checkYear(state, e, 2027, d).filter(r => !r.ok), [], 'Rechenprüfung ohne Alarm');
  assert.equal(s.conversions.length, 1);
  const c = s.conversions[0];
  assert.equal(c.date, '2027-05-01'); assert.equal(c.before, -1095); assert.equal(c.after, -1020); assert.equal(c.minutes, 75);
  const tab = d.yearSpecials.find(r => r.special.description === 'Tablet');
  assert.deepEqual(tab.conv, [{ date: '2027-05-01', from: 780, to: 735, oldWage: 1700, newWage: 1800 }], 'Tablet 13,00 h zu 17 € → 12,25 h zu 18 € (abgerundet)');
  // Spalten: Ausgezahlt ohne Sonderleistungen, Sonderl./Ausl. eigene Spalte, Überstunden-Spalte + Umrechnung = Stand
  assert.equal(s.totals.sonder, 720 - 1755 + 210 - 495); // +12,00 − 29,25 + 3,50 − 8,25 = −22,00 h
  assert.equal(s.carryIn + s.totals.overtime + s.conversion + s.corrections, s.endBalance);
  assert.equal(s.endBalance, L.overtimeBalance(e, state.overtime));
  assert.equal(s.months[11].paid, null, 'Dezember offen'); assert.ok(s.months[11].open);
  assert.equal(s.months[2].note, 'Sonderleistung: Tablet (500,00 € = -29,25 h)');
  assert.ok(!/umgerechnet/.test(s.months[4].note || ''), 'Umrechnung nicht doppelt in der Bemerkung');
  const file = '/tmp/wd-beispieljahr.pdf';
  writeFileSync(file, new Uint8Array(R.buildPDF(jsPDF, d).output('arraybuffer')));
  const t = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' ');
  assert.match(t, /Neuer Stundenlohn ab 01\.05\.2027: 18,00 € statt 17,00 € \+1,25/);
  assert.match(t, /Offene Sonderleistung: Tablet 13,00 h auf 12,25 h/);
  assert.match(t, /Summe 451,25 321,00 -22,00 \+71,50/);
  assert.match(t, /neuer Stundenlohn ab 01\.05\.: offen 13,00 h = 12,25 h \(gleicher Geldwert\)/);
  // Info-Kasten: Stunden ohne Minus, Abarbeitung in Spalten, eigene Notiz, Auslage als vorgestreckt
  assert.match(t, /Zur Info: Sonderleistungen und Auslagen 2027/);
  assert.match(t, /Sonderleistung: Tablet 29,25 h -28,50 h –/); // 29,25 − 0,75 (Lohnwechsel) = 28,50 abgearbeitet
  assert.match(t, /„iPad für Lieferscheine“/);
  assert.match(t, /vom Mitarbeiter vorgestreckt, sofort gutgeschrieben/);
  assert.ok(!/Ausgezahlt = /.test(t), 'keine Spaltendefinitionen mehr');
});
