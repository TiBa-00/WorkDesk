import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const at = (h, m, s = 0) => new Date(2027, 0, 4, h, m, s);

test('Rundung wie im Konzept', () => {
  const cases = [[[8, 6], [8, 0]], [[8, 8], [8, 15]], [[8, 22], [8, 15]], [[8, 24], [8, 30]], [[16, 37], [16, 30]], [[16, 38], [16, 45]]];
  for (const [[h, m], [eh, em]] of cases) assert.equal(L.roundToQuarterHour(at(h, m)).getTime(), at(eh, em).getTime(), `${h}:${m}`);
  assert.equal(L.roundToQuarterHour(at(8, 7, 59)).getTime(), at(8, 0).getTime());
});

test('Beträge lesen', () => {
  assert.equal(L.parseAmount('13,90', 100), 1390);
  assert.equal(L.parseAmount('1.000,50', 100), 100050);
  assert.equal(L.parseAmount('1.000', 100), 100000);
  assert.equal(L.parseAmount('0.30', 1000), 300);
  assert.equal(L.parseAmount('0,300', 1000), 300);
  assert.equal(L.parseAmount('40,5', 60), 2430);
  assert.equal(L.parseAmount('', 100), 0);
  assert.equal(L.parseAmount('abc', 100), null);
  assert.equal(L.parseAmount('-5', 100), null);
});

test('Anzeige', () => {
  assert.equal(L.euro(123456), '1.234,56 €');
  assert.equal(L.hours(-90), '-1,50 h');
  assert.equal(L.minutesWithin(60300, 1390), 2602);
  assert.equal(L.minutesWithin(60000, 0), null);
});

test('Späterer Lohn ändert frühere Monate nicht', () => {
  const e = L.newEmployer('Test');
  e.monthSettings.push({ ...L.DEFAULT_MONTH, year: 2027, month: 3, hourlyWageCents: 1600 });
  e.monthSettings.push({ ...L.DEFAULT_MONTH, year: 2027, month: 1, hourlyWageCents: 1500 });
  assert.equal(L.settingsFor(e, 2026, 12), null);
  assert.equal(L.settingsFor(e, 2027, 2).hourlyWageCents, 1500);
  assert.equal(L.settingsFor(e, 2028, 1).hourlyWageCents, 1600);
});

test('Startmonat frühestens Januar 2027', () => {
  assert.deepEqual(L.displayMonth(new Date(2026, 11, 17)), { year: 2027, month: 1 });
  assert.deepEqual(L.displayMonth(new Date(2027, 4, 2)), { year: 2027, month: 5 });
});

test('Startdaten', () => {
  const s = L.seedState();
  assert.deepEqual(s.employers.map(e => [e.name, e.color]), [['Sauerwald-Transporte', 'green'], ['Skiverleih', 'blue'], ['ViBa Grafik', 'orange']]);
  assert.equal(s.settings.activeEmployerId, s.employers[0].id);
});

test('Sicherung hin und zurück', () => {
  const s = L.seedState();
  s.employers[0].openingOvertimeMinutes = -90;
  s.employers[0].monthSettings.push({ ...L.DEFAULT_MONTH, hourlyWageCents: 1390 });
  s.settings.accent = 'green';
  const back = L.parseBackup(JSON.stringify(L.makeBackup(s)));
  assert.deepEqual(back.data, L.backupData(s));
});

test('Fremde oder neuere Dateien werden abgelehnt, alte ergänzt', () => {
  assert.throws(() => L.parseBackup('{}'), /keine WorkDesk-Sicherung/);
  assert.throws(() => L.parseBackup('kein json'), /keine WorkDesk-Sicherung/);
  assert.throws(() => L.parseBackup(JSON.stringify({ app: 'WorkDesk', format: 99, data: { employers: [] } })), /neueren/);
  const old = L.parseBackup(JSON.stringify({ app: 'WorkDesk', format: 1, data: { employers: [{ id: 'a', name: 'Alt' }] } }));
  assert.equal(old.data.employers[0].travelEnabled, false);
  assert.deepEqual(old.data.employers[0].monthSettings, []);
  assert.equal(old.data.settings.accent, 'blue');
});

test('Einträge: Dauer mit Pause und über Mitternacht', () => {
  assert.equal(L.entryMinutes({ start: '03:45', end: '15:30', breakMinutes: 30 }), 675);
  assert.equal(L.entryMinutes({ start: '22:00', end: '02:00' }), 240);
  assert.equal(L.decimalHours(675), '11,25');
  assert.equal(L.roundTime('03:52'), '03:45');
  assert.equal(L.roundTime('23:53'), '00:00');
  assert.equal(L.shortTime('03:45'), '3:45');
});

test('Überstundenkonto mit Korrekturen', () => {
  const e = { ...L.newEmployer('A'), openingOvertimeMinutes: 120 };
  const ot = [{ employerId: e.id, minutes: -300 }, { employerId: 'x', minutes: 999 }];
  assert.equal(L.overtimeBalance(e, ot), -180);
  assert.equal(L.signedHours(-180), '-3,00 h');
  assert.equal(L.signedHours(90), '+1,50 h');
});

test('Sicherung enthält Einträge, Korrekturen und laufendes Stempeln', () => {
  const s = L.seedState();
  s.entries.push({ ...L.DEFAULT_ENTRY, id: 'e1', employerId: s.employers[0].id, date: '2027-01-08', start: '03:45', end: '15:30', note: 'TL' });
  s.overtime.push({ id: 'o1', employerId: s.employers[0].id, date: '2027-01-10', minutes: -90, note: 'Korr', createdAt: null, kind: 'correction', reportKey: null, specialId: null });
  s.running = [{ employerId: s.employers[1].id, rawStart: '2027-01-09T07:52:00.000Z' }, { employerId: s.employers[0].id, rawStart: '2027-01-09T08:10:00.000Z' }];
  const back = L.parseBackup(JSON.stringify(L.makeBackup(s)));
  assert.deepEqual(back.data, L.backupData(s));
  assert.equal(s.employers[2].template, 'yearly');
  assert.equal(s.employers[1].signEmployee, false);
});

test('Abschluss: Kontostand ohne frühere Buchungen desselben Monats', () => {
  const e = { ...L.newEmployer('A'), openingOvertimeMinutes: 600 };
  const key = L.closingKey(e.id, 2027, 1);
  const ot = [{ employerId: e.id, minutes: -300, reportKey: key }, { employerId: e.id, minutes: 60, reportKey: null }];
  assert.equal(L.overtimeBalanceExcept(e, ot, key), 660);
  assert.equal(L.overtimeBalance(e, ot), 360);
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  assert.deepEqual(L.base64ToBytes(L.bytesToBase64(bytes)), bytes);
});

test('Grenze auf Viertelstunden abgerundet', () => {
  const e = { ...L.newEmployer('A'), monthlyLimitEnabled: true, monthSettings: [{ ...L.DEFAULT_MONTH, hourlyWageCents: 1700, limitValue: 60300 }] };
  assert.equal(L.monthLimitMinutes(e, 2027, 1), 2115); // 35,47 h → 35,25 h
});

test('Feiertage NRW 2027', () => {
  const h = L.holidays(2027, 'NW');
  for (const d of ['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-06', '2027-05-17', '2027-05-27', '2027-11-01', '2027-12-25']) assert.ok(h.has(d), d);
  assert.ok(!h.has('2027-10-31'));
  assert.ok(L.holidays(2027, 'SN').has('2027-11-17'));
});

test('Ausgleichstage: Priorität Sa, Fr, Mo …, 2–13 h je Tag, Viertelstunden', () => {
  const e = { ...L.newEmployer('A'), stateCode: 'NW', allocationMaxMinutes: 480 };
  const entries = [{ employerId: e.id, date: '2027-02-06' }]; // Sa belegt
  for (let run = 0; run < 200; run++) {
    const a = L.allocateCompensation(e, entries, 2027, 2, 20 * 60);
    assert.equal(a.error, null);
    assert.deepEqual(a.items.map(x => x.date), ['2027-02-13', '2027-02-20', '2027-02-27']);
    assert.equal(a.items.reduce((s, x) => s + x.minutes, 0), 1200);
    for (const x of a.items) assert.ok(x.minutes >= 120 && x.minutes <= 480 && x.minutes % 15 === 0, String(x.minutes));
    assert.equal(new Set(a.items.map(x => x.minutes)).size, 3, 'ungleichmäßig: ' + a.items.map(x => x.minutes));
  }
  // krumme Minuten: Rest landet auf einem Tag, Summe stimmt, nie über dem Maximum
  for (let run = 0; run < 200; run++) {
    const a = L.allocateCompensation(e, entries, 2027, 2, 1007);
    assert.equal(a.items.reduce((s, x) => s + x.minutes, 0), 1007);
    for (const x of a.items) assert.ok(x.minutes >= 120 && x.minutes <= 480);
  }
  assert.deepEqual(L.allocateCompensation(e, entries, 2027, 2, 90), { items: [], error: 'small' });
  assert.equal(L.allocateCompensation(e, entries, 2027, 2, 30 * 8 * 60).error, 'days');
  // 25 h bei max. 13 h: 2 Tage, nur 750/750 oder 720/780 usw. möglich – nie gleich, wenn es anders geht
  for (let run = 0; run < 100; run++) {
    const m = L.allocateCompensation({ ...e, allocationMaxMinutes: 780 }, entries, 2027, 2, 1500).items.map(x => x.minutes);
    assert.equal(m[0] + m[1], 1500); assert.ok(m.every(x => x <= 780 && x >= 120)); assert.notEqual(m[0], m[1]);
  }
  // 26 h bei max. 13 h: statt 2 × 13 h ein dritter Tag, ungleich verteilt
  for (let run = 0; run < 100; run++) {
    const m = L.allocateCompensation({ ...e, allocationMaxMinutes: 780 }, entries, 2027, 2, 1560).items.map(x => x.minutes);
    assert.ok(m.length >= 3, String(m)); assert.equal(m.reduce((a, b) => a + b, 0), 1560);
    assert.equal(new Set(m).size, m.length); assert.ok(m.every(x => x <= 780 && x >= 120));
  }
  // 4 h: zwei gleiche 2-h-Tage wären nötig → lieber 1 Tag mit 4 h
  assert.deepEqual(L.allocateCompensation(e, entries, 2027, 2, 240).items.map(x => x.minutes), [240]);
  assert.equal(L.specialMinutes(136000, 1700), 4800);
  assert.equal(L.specialMinutes(80000, 1700), 2820); // 47,06 h → 47,00 h (Viertelstunde, zu deinen Gunsten)
  assert.equal(L.specialMinutes(80000, 1700, 1), 2823); // minutengenau abgerundet
  assert.equal(L.specialMinutes(60000, 1500), 2400);
});

test('Ganze Tage für den Stundenzettel: möglichst nah ans Ziel, nie darüber, kein Tag geteilt', () => {
  const day = (d, h) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, start: '08:00', end: L.minutesToTime(480 + h * 60), breakMinutes: 0 });
  const ten = Array.from({ length: 10 }, (_, i) => day(i + 1, 5));
  let r = L.pickPaidDays(ten, 35 * 60);
  assert.equal(r.minutes, 35 * 60); assert.equal(r.keep.length, 7); assert.equal(r.bank.length, 3);
  r = L.pickPaidDays(Array.from({ length: 5 }, (_, i) => day(i + 1, 10)), 35 * 60);
  assert.equal(r.minutes, 30 * 60); assert.equal(r.bank.length, 2);
  r = L.pickPaidDays([day(1, 7.75), day(2, 4.5), day(3, 11), day(4, 8), day(5, 6.25), day(6, 9.5)], 2115);
  assert.ok(r.minutes <= 2115 && r.minutes >= 2085); assert.equal(r.keep.length + r.bank.length, 6);
  // zwei Einträge am selben Tag zählen als ein Tag
  r = L.pickPaidDays([day(1, 3), { ...day(1, 3), start: '14:00', end: '17:00' }, day(2, 4)], 5 * 60);
  assert.deepEqual(r.keep, ['2026-12-02']); assert.deepEqual(r.bank, ['2026-12-01']);
  assert.equal(L.pickPaidDays(ten, 60 * 60).bank.length, 0);
});

test('Ein Tag pro Monat darf geteilt werden: mindestens 6 h bleiben, Uhrzeit wird mitgekürzt', () => {
  const mk = (d, s, e) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, start: s, end: e, breakMinutes: 0, note: `T${d}` });
  const days = [mk(1, '04:00', '16:00'), mk(2, '06:00', '14:00'), mk(3, '06:00', '14:00'), mk(4, '06:00', '16:00'), mk(5, '06:00', '13:00')];
  const r = L.pickPaidDays(days, 2115);
  assert.equal(r.minutes, 2115);
  assert.ok(r.split && r.split.keep >= 360 && r.split.keep % 15 === 0);
  const { kept, banked } = L.sheetEntries(days, { ...r, banked: r.bank });
  const k = kept.find(x => x.date === r.split.date), b = banked.find(x => x.date === r.split.date);
  assert.equal(k.end, b.start); assert.ok(b.note.endsWith('(aufgeteilt / Rest)'));
  assert.equal(kept.reduce((s, x) => s + L.entryMinutes(x), 0), 2115);
  assert.equal(kept.reduce((s, x) => s + L.entryMinutes(x), 0) + banked.reduce((s, x) => s + L.entryMinutes(x), 0), 45 * 60);
  // Tage bis 6 h werden nie geteilt
  const short = Array.from({ length: 10 }, (_, i) => mk(i + 1, '07:00', '12:00'));
  assert.equal(L.pickPaidDays(short, 2115).split, null);
});

test('Laufendes Stempeln: altes Einzelobjekt wird zur Liste, je Arbeitgeber höchstens eins', () => {
  const s = L.seedState();
  const old = L.parseBackup(JSON.stringify({ ...L.makeBackup(s), data: { ...L.backupData(s), running: { employerId: s.employers[0].id, rawStart: '2027-01-09T07:52:00.000Z' } } }));
  assert.equal(old.data.running.length, 1);
  assert.equal(L.runFor(old.data, s.employers[0].id).rawStart, '2027-01-09T07:52:00.000Z');
  assert.equal(L.runFor(old.data, s.employers[1].id), null);
  const dup = L.normalizeState({ ...L.backupData(s), running: [{ employerId: 'a', rawStart: 'x' }, { employerId: 'a', rawStart: 'y' }, { employerId: 'b', rawStart: 'z' }, null] });
  assert.deepEqual(dup.running.map(x => x.rawStart), ['x', 'z']);
});

test('Sonderleistungen werden chronologisch abgearbeitet (älteste zuerst)', () => {
  const e = { id: 'E', openingOvertimeMinutes: 0 };
  const sp = (id, date, minutes) => ({ id, employerId: 'E', date, offset: true, minutes });
  const ot = (date, minutes, specialId = null) => ({ employerId: 'E', date, minutes, specialId });
  const st = { specials: [sp('tab', '2026-12-02', 2400), sp('pc', '2026-12-09', 1800)], overtime: [ot('2026-12-02', -2400, 'tab'), ot('2026-12-09', -1800, 'pc')], reports: [], entries: [] };
  let r = L.specialLedger(st, e, { extra: [{ date: '2026-12-20', minutes: 3000 }] });
  assert.deepEqual(r.items.get('tab'), { total: 2400, remaining: 0, doneDate: '2026-12-20' });
  assert.equal(r.items.get('pc').remaining, 1200);
  assert.equal(r.balance, -1200);
  // Guthaben vorhanden: Sonderleistung sofort verrechnet, Konto wird nur kleiner
  r = L.specialLedger({ ...st, overtime: [ot('2026-11-30', 30000), ...st.overtime] }, e);
  assert.equal(r.items.get('tab').doneDate, '2026-12-02');
  assert.equal(r.items.get('pc').doneDate, '2026-12-09');
  assert.equal(r.balance, 30000 - 4200);
  // teilweise Guthaben
  r = L.specialLedger({ ...st, overtime: [ot('2026-11-30', 600), ...st.overtime] }, e);
  assert.equal(r.items.get('tab').remaining, 1800);
  assert.equal(r.items.get('pc').remaining, 1800);
  // until: Stand an einem Datum
  assert.equal(L.specialLedger(st, e, { until: '2026-12-05' }).balance, -2400);
});

test('Geld erhalten: Betrag und Stundenlohn überstehen Speichern und Laden', () => {
  const s = L.seedState();
  s.overtime.push({ id: 'p1', employerId: s.employers[1].id, date: '2027-02-26', minutes: -1080, kind: 'payment', amountCents: 27000, wageCents: 1500, reportKey: null, specialId: null, note: 'Lohn erhalten', createdAt: null });
  const back = L.parseBackup(JSON.stringify(L.makeBackup(s)));
  const p = back.data.overtime.find(t => t.id === 'p1');
  assert.equal(p.amountCents, 27000);
  assert.equal(p.wageCents, 1500);
  const emp = back.data.employers[1];
  assert.equal(emp.seasonStart, 11); // Skiverleih: Saison November–Oktober
  const y = L.yearSummary(back.data, emp, 2026); // Saison 2026/27
  assert.equal(y.period.label, '2026/27');
  assert.equal(y.months.find(m => m.year === 2027 && m.month === 2).paymentCents, 27000);
});

test('Verrechnung: Stand = Summe aller Buchungen, nie Guthaben und offene Sonderleistung zugleich (500 Zufallsfolgen)', () => {
  let seed = 7;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let run = 0; run < 500; run++) {
    const e = { id: 'E', openingOvertimeMinutes: (rnd(3) - 1) * 15 * rnd(40) };
    const specials = [], overtime = [];
    for (let i = 0; i < 1 + rnd(15); i++) {
      const date = `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`;
      const kind = rnd(4);
      if (kind === 0) { const id = 's' + i, m = 15 * (1 + rnd(200)); specials.push({ id, employerId: 'E', date, offset: true, minutes: m }); overtime.push({ employerId: 'E', date, minutes: -m, specialId: id }); }
      else if (kind === 1) overtime.push({ employerId: 'E', date, minutes: -15 * rnd(60), kind: 'payment' });
      else overtime.push({ employerId: 'E', date, minutes: 15 * (rnd(120) - 20), kind: 'closing' });
    }
    const st = { specials, overtime, reports: [], entries: [] };
    const r = L.specialLedger(st, e);
    assert.equal(r.balance, L.overtimeBalance(e, overtime), `Lauf ${run}`);
    const open = specials.filter(x => r.items.get(x.id).remaining > 0);
    if (r.balance > 0) assert.equal(open.length, 0, `Lauf ${run}: Guthaben trotz offener Sonderleistung`);
    for (const x of specials) { const it = r.items.get(x.id); assert.ok(it.remaining >= 0 && it.remaining <= it.total); assert.equal(!it.remaining, !!it.doneDate); }
    // offene Sonderleistungen: immer die jüngsten (älteste wird zuerst abgearbeitet)
    const sorted = specials.slice().sort((a, b) => a.date.localeCompare(b.date));
    const firstOpen = sorted.findIndex(x => r.items.get(x.id).remaining > 0);
    if (firstOpen >= 0) for (const x of sorted.slice(firstOpen + 1)) assert.ok(r.items.get(x.id).remaining > 0 || r.items.get(x.id).doneDate === x.date, `Lauf ${run}: Reihenfolge`);
  }
});

// ---------- 1.14: anderer Stundenlohn je Eintrag, Lohnwechsel ----------
const wEmp = (extra = {}) => ({ ...L.DEFAULT_EMPLOYER, id: 'w', name: 'W', template: 'sauerwald', quarterHours: true,
  monthSettings: [{ year: 2026, month: 1, hourlyWageCents: 1700 }, { year: 2027, month: 1, hourlyWageCents: 2000 }], ...extra });
const ent = (date, start, end, wageCents) => ({ ...L.DEFAULT_ENTRY, id: date + start, employerId: 'w', date, start, end, note: 'x', ...(wageCents ? { wageCents } : {}) });

test('Eintrag mit anderem Stundenlohn: wertgleich, auf Viertelstunden aufgerundet', () => {
  const e = wEmp();
  assert.equal(L.equivMinutes(e, ent('2026-12-05', '08:00', '12:00', 2000), 1700), 285); // 4 h × 20 € = 80 € → 4,7059 h → 4,75 h
  assert.equal(L.equivMinutes(e, ent('2026-12-05', '08:00', '12:00', 3400), 1700), 480); // doppelter Lohn: genau 8 h
  assert.equal(L.equivMinutes(e, ent('2026-12-05', '08:00', '12:00'), 1700), 240);
  assert.equal(L.entryCents(e, ent('2026-12-05', '08:00', '12:00', 2000)), 8000);
  assert.equal(L.equivMinutes({ ...e, quarterHours: false }, ent('2026-12-05', '08:00', '12:00', 2000), 1700), 283); // minutengenau aufgerundet
  // Auszahlung: echter Eurobetrag (Tag zu 20 €, Rest zu 17 €)
  const list = [ent('2026-12-05', '08:00', '12:00', 2000), ent('2026-12-06', '08:00', '16:00')];
  assert.equal(L.closingCents(e, list, { paid: 285 + 480, banked: [], split: null }, 1700), 8000 + 13600);
  assert.equal(L.closingCents(e, list, { paid: 285 + 480 + 60, banked: [], split: null }, 1700), 8000 + 13600 + 1700);
  assert.equal(L.closingCents(e, list, { paid: 480, banked: ['2026-12-05'], split: null }, 1700), 13600);
  assert.equal(L.closingCents(e, list, { paid: 0 }, 1700), 0); // nichts ausgezahlt / spätere Auszahlung
});

test('Neuer Stundenlohn: Überstundenkonto wertgleich umgerechnet, zu deinen Gunsten gerundet', () => {
  const e = wEmp({ openingOvertimeMinutes: 130 * 60 });
  const st = { employers: [e], entries: [], reports: [], specials: [], overtime: [] };
  assert.deepEqual(L.wageConversions(st, e, '2026-12-31'), []); // vor Januar: noch nichts
  const [c] = L.wageConversions(st, e, '2027-01-01');
  assert.equal(c.before, 7800); assert.equal(c.after, 6630); assert.equal(c.date, '2027-01-01'); // 130 h × 17 = 2.210 € = 110,5 h × 20
  const e2 = wEmp({ openingOvertimeMinutes: 131 * 60 });
  assert.equal(L.wageConversions({ ...st, employers: [e2] }, e2, '2027-02-01')[0].after, 111.5 * 60); // 111,35 h → 111,50 h
  const e3 = wEmp({ openingOvertimeMinutes: -47 * 60 });
  assert.equal(L.wageConversions({ ...st, employers: [e3] }, e3, '2027-02-01')[0].after, -39.75 * 60); // −39,95 h → −39,75 h (weniger Minus)
  // Lohnsenkung: 20 € → 17 €, Stunden steigen, aufgerundet
  const e4 = { ...wEmp(), openingOvertimeMinutes: 100 * 60, monthSettings: [{ year: 2026, month: 1, hourlyWageCents: 2000 }, { year: 2026, month: 8, hourlyWageCents: 1700 }] };
  assert.equal(L.wageConversions({ ...st, employers: [e4] }, e4, '2026-09-01')[0].after, 117.75 * 60); // 117,647 h → 117,75 h
  // Sync: idempotent, Buchungen nach dem Wechsel zählen nicht mit, Dezember-Abrechnung (31.12.) schon
  const s5 = { employers: [e], entries: [], reports: [], specials: [], overtime: [
    { id: 'a', employerId: 'w', date: '2026-12-31', minutes: 600, kind: 'closing' }, { id: 'b', employerId: 'w', date: '2027-01-15', minutes: 120, kind: 'closing' }] };
  assert.equal(L.syncWageConversions(s5, '2027-01-02'), true);
  assert.equal(L.syncWageConversions(s5, '2027-01-02'), false);
  const w = s5.overtime.find(t => t.kind === 'wage');
  assert.equal(w.before, 140 * 60); assert.equal(w.after, 119 * 60); // 140 h × 17 / 20 = 119 h
  assert.equal(L.overtimeBalance(e, s5.overtime), 119 * 60 + 120);
  assert.equal(L.specialLedger(s5, e).balance, 119 * 60 + 120);
  const y = L.yearSummary(s5, e, 2027);
  assert.equal(y.carryIn, 140 * 60); assert.equal(y.conversion, -21 * 60); assert.equal(y.endBalance, 119 * 60 + 120);
  // Umrechnung steht als eigene Zeile in der Übersicht (nicht mehr in der Monats-Bemerkung)
  assert.equal(y.conversions.length, 1); assert.equal(y.conversions[0].minutes, -21 * 60);
  assert.doesNotMatch(y.months[0].note, /umgerechnet/);
});

test('Sicherung: neue Felder überstehen Speichern und Laden (eigener Lohn, Jahresnotizen, Hinweis gelesen, Auszahlung €)', () => {
  const e = { ...L.DEFAULT_EMPLOYER, id: 'w', yearNotes: { 2027: { general: 'Urlaub', months: { 2: 'krank' } } }, wageSeen: ['2027-01-01:7800:6630'] };
  const raw = { employers: [e], entries: [{ ...L.DEFAULT_ENTRY, id: 'a', employerId: 'w', date: '2027-02-03', start: '08:00', end: '12:00', note: 'x', wageCents: 2500 }],
    reports: [{ employerId: 'w', year: 2027, month: 2, workedMinutes: 300, paidMinutes: 300, paidCents: 10000, specialMinutes: 0 }], overtime: [], specials: [] };
  const back = L.normalizeData(JSON.parse(JSON.stringify(raw)));
  assert.equal(back.entries[0].wageCents, 2500);
  assert.deepEqual(L.yearNotes(back.employers[0], 2027), { general: 'Urlaub', months: { 2: 'krank' } });
  assert.deepEqual(back.employers[0].wageSeen, ['2027-01-01:7800:6630']);
  assert.equal(back.reports[0].paidCents, 10000);
});

test('Saison: Zeitraum, Bezeichnung, Zuordnung der Monate', () => {
  const ski = { ...L.DEFAULT_EMPLOYER, id: 's', seasonStart: 11 }, jan = { ...L.DEFAULT_EMPLOYER, id: 'j' };
  const p = L.period(ski, 2026);
  assert.equal(p.first, '2026-11-01'); assert.equal(p.last, '2027-10-31'); assert.equal(p.label, '2026/27'); assert.equal(p.name, 'Saison 2026/27');
  assert.equal(p.prevLabel, '2025/26'); assert.equal(p.word, 'Saison');
  assert.equal(L.periodKeyOf(ski, 2026, 11), 2026); assert.equal(L.periodKeyOf(ski, 2027, 10), 2026); assert.equal(L.periodKeyOf(ski, 2027, 11), 2027);
  const q = L.period(jan, 2027);
  assert.equal(q.first, '2027-01-01'); assert.equal(q.last, '2027-12-31'); assert.equal(q.name, 'Jahr 2027'); assert.equal(q.word, 'Jahres');
  assert.equal(L.period({ seasonStart: 12 }, 1999).label, '1999/00');
  // Voreinstellung: Skiverleih/Liftstation ohne eigene Angabe → November, sonst Januar; eigene Angabe bleibt
  assert.equal(L.normalizeData({ employers: [{ id: 'a', name: 'Skiverleih' }] }).employers[0].seasonStart, 11);
  assert.equal(L.normalizeData({ employers: [{ id: 'a', name: 'Liftstation' }] }).employers[0].seasonStart, 11);
  assert.equal(L.normalizeData({ employers: [{ id: 'a', name: 'Skiverleih', seasonStart: 1 }] }).employers[0].seasonStart, 1);
  assert.equal(L.normalizeData({ employers: [{ id: 'a', name: 'Sauerwald' }] }).employers[0].seasonStart, 1);
  assert.equal(L.normalizeData({ employers: [{ id: 'a', name: 'X', seasonStart: '4' }] }).employers[0].seasonStart, 4);
});

test('Dokumentation mit Events: Stunden, Geld, €/h, Jahr, offen, Sicherung', () => {
  const e = { ...L.DEFAULT_EMPLOYER, id: 'd', name: 'Doku', docOnly: true };
  const en = (id, date, start, end, eventId, breakMinutes = 0) => ({ ...L.DEFAULT_ENTRY, id, employerId: 'd', date, start, end, breakMinutes, note: '', eventId });
  const raw = {
    employers: [e],
    entries: [en('a', '2027-06-11', '16:00', '23:00', 'sf'), en('b', '2027-06-12', '10:00', '18:30', 'sf', 30), en('c', '2027-06-13', '11:00', '15:00', 'sf'),
      en('d', '2027-08-01', '09:00', '17:00', 'mk'), en('x', '2027-09-03', '08:00', '10:00', undefined), en('z', '2026-12-31', '20:00', '23:00', 'sil')],
    events: [
      { id: 'sf', employerId: 'd', name: 'Schützenfest Brilon', closed: true, payments: [{ date: '2027-07-01', amountCents: 15000 }, { date: '2027-07-20', amountCents: 12000, note: 'Rest' }] },
      { id: 'mk', employerId: 'd', name: 'Markt', closed: true, payments: [] },
      { id: 'sil', employerId: 'd', name: 'Silvester', closed: true, payments: [{ date: '2027-01-15', amountCents: 9000 }] },
      { id: 'nn', employerId: 'd', name: 'Kirmes', closed: false, createdAt: '2027-10-01T10:00:00Z', payments: [{ date: '2027-09-30', amountCents: 5000 }] },
    ],
  };
  const st = L.normalizeData(JSON.parse(JSON.stringify(L.backupData(L.normalizeData(raw))))); // durch Sicherung und Laden
  const y = L.eventsYear(st, st.employers[0], 2027);
  assert.deepEqual(y.events.map(i => i.ev.name), ['Schützenfest Brilon', 'Markt', 'Kirmes']); // Silvester zählt zu 2026 (stattgefunden), Geld im Januar egal
  const sf = y.events[0];
  assert.equal(sf.minutes, 7 * 60 + 8 * 60 + 4 * 60); // 7 h + (8,5 h − 30 min) + 4 h = 19 h
  assert.equal(sf.paid, 27000); assert.equal(sf.days, 3); assert.equal(sf.perHour, Math.round(27000 * 60 / 1140)); // 270 € / 19 h = 14,21 €/h
  assert.equal(y.events[1].unpaid, true); // Markt: abgeschlossen, kein Geld
  assert.equal(y.events[2].ev.closed, false); assert.equal(y.events[2].paid, 5000); // Geld auch vor Abschluss
  assert.equal(y.loose.length, 1); assert.equal(y.looseMinutes, 120); // Eintrag ohne Event
  assert.equal(y.minutes, 1140 + 480 + 0 + 120);
  assert.equal(y.paid, 27000 + 5000);
  assert.equal(y.unpaid, 1); assert.equal(y.open, 1);
  assert.equal(y.perHour, Math.round(27000 * 60 / 1140)); // Ø nur über Events mit Geld UND Stunden (Kirmes: Geld, aber noch 0 h → nicht im Ø)
  assert.deepEqual(L.eventsYear(st, st.employers[0], 2026).events.map(i => i.ev.name), ['Silvester']);
  assert.equal(st.employers[0].docOnly, true);
  // Abrechnung unberührt: kein Überstundenkonto, keine Zahlungen im Konto
  assert.equal(L.overtimeBalance(st.employers[0], st.overtime), 0);
});

test('Karte: Strecke (Polyline) wird richtig entschlüsselt', async () => {
  const { decodePolyline } = await import('../map.js');
  const p = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.deepEqual(p.map(([a, b]) => [Math.round(a * 1000) / 1000, Math.round(b * 1000) / 1000]), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
  assert.deepEqual(decodePolyline(''), []);
});

test('PDF-Text: Zeichen ohne Glyphe werden ersetzt oder weggelassen', () => {
  assert.equal(L.pdfSafe('Schützenfeste → Einstellungen'), 'Schützenfeste -> Einstellungen');
  assert.equal(L.pdfSafe('Bis − Von − Pause'), 'Bis - Von - Pause');
  assert.equal(L.pdfSafe('Müller „Grüße“ – 12,50 € · 3× ÷ 2 …'), 'Müller „Grüße“ – 12,50 € · 3× ÷ 2 …'); // WinAnsi bleibt
  assert.equal(L.pdfSafe('Fest 🎉 in Győr ✓'), 'Fest  in Gyor ');
});


test('Auslage: aufgerundet, sofort gutgeschrieben, baut offene Sonderleistungen zuerst ab', () => {
  // 45 € ÷ 17 €/h = 2,647 h → auf Viertelstunden AUFgerundet 2,75 h; glatte Beträge bleiben glatt
  assert.equal(L.advanceMinutes(4500, 1700, 15), 165);
  assert.equal(L.advanceMinutes(3400, 1700, 15), 120);
  assert.equal(L.advanceMinutes(100, 1700, 1), 4); // 3,53 min → 4 min
  assert.equal(L.advanceMinutes(100, 0, 15), null);
  // Sonderleistung 300 € zu 17 €/h = 17,5 h offen; Auslage 45 € = +2,75 h baut davon ab
  const e = { id: 'E', openingOvertimeMinutes: 0, template: 'sauerwald' };
  const st = {
    specials: [{ id: 'tab', employerId: 'E', date: '2026-12-02', offset: true, minutes: 1050, kind: 'goods', amountCents: 30000 },
      { id: 'die', employerId: 'E', date: '2026-12-10', offset: true, minutes: -165, kind: 'advance', amountCents: 4500 }],
    overtime: [{ employerId: 'E', date: '2026-12-02', minutes: -1050, specialId: 'tab' }, { employerId: 'E', date: '2026-12-10', minutes: 165, specialId: 'die' }], reports: [], entries: [],
  };
  const r = L.specialLedger(st, e);
  assert.equal(r.items.get('tab').remaining, 1050 - 165);
  assert.equal(r.items.has('die'), false); // Auslage ist keine offene Schuld
  assert.equal(r.balance, -885);
  assert.equal(L.overtimeBalance(e, st.overtime), -885);
  // Jahresübersicht: Auslage nicht bei den Sonderleistungen, sondern eigene Liste
  const ys = L.yearSpecialsReport(st, e, 2026), ya = L.yearAdvancesReport(st, e, 2026);
  assert.deepEqual(ys.map(x => x.special.id), ['tab']);
  assert.deepEqual(ya.map(x => x.id), ['die']);
  assert.equal(L.specialSignedCents(st.specials[1]), -4500);
});
