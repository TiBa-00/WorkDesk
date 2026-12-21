// Zufallsprüfung der Jahresabrechnung in Euro (z. B. ViBa Grafik): Verdienst, Sonderleistungen, Geld erhalten,
// Auslagen, Korrekturen, übernommener Stand und Übertrag ins nächste Jahr. Jede Zahl wird unabhängig nachgerechnet,
// in einigen Läufen auch gegen den Text der erzeugten PDF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as L from '../logic.js';
import * as R from '../reports.js';
import { checkYear } from '../check.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pad = n => String(n).padStart(2, '0');
const sum = (l, f) => l.reduce((s, x) => s + f(x), 0);

/** Verdienst eines Eintrags, unabhängig von L.earnings gerechnet: Minuten × Lohn (eigener oder des Monats) + km × Satz des Monats. */
function entryEuro(e, x) {
  const [y, m] = x.date.split('-').map(Number);
  const s = L.settingsFor(e, y, m) || {};
  const minutes = L.entryMinutes(x), wage = x.wageCents > 0 ? x.wageCents : s.hourlyWageCents || 0;
  const km = x.route?.kmTenths || 0;
  return L.payCents(minutes, wage) + L.travelCents(km, s.kilometerRateMillis || 0);
}

function pdfText(doc, name) {
  const file = `/tmp/wd/euro-${name}.pdf`;
  writeFileSync(file, new Uint8Array(doc.output('arraybuffer')));
  try { return execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' '); } catch { return null; }
}

test('Jahresabrechnung in Euro: 400 Zufallsläufe über vier Jahre, Übertrag, PDF', async () => {
  const { jsPDF } = await import('/tmp/wd/npm/node_modules/jspdf/dist/jspdf.node.js');
  let pdfChecks = 0, minus = 0, carries = 0;
  for (let run = 0; run < 400; run++) {
    const Rn = rng(5000 + run);
    const pick = a => a[Math.floor(Rn() * a.length)];
    const seasonStart = pick([1, 1, 1, 11, 1 + Math.floor(Rn() * 12)]);
    const ms = [{ ...L.DEFAULT_MONTH, year: 2026, month: 1, hourlyWageCents: 1000 + Math.floor(Rn() * 40) * 100, kilometerRateMillis: pick([300, 350, 0]) }];
    if (Rn() < 0.5) ms.push({ ...ms[0], year: 2027, month: 1 + Math.floor(Rn() * 12), hourlyWageCents: ms[0].hourlyWageCents + pick([-200, 300, 500]), kilometerRateMillis: pick([300, 380]) });
    const e = { ...L.DEFAULT_EMPLOYER, id: 'v', name: 'ViBa Sim', template: 'yearly', monthlyReportRequired: false, travelEnabled: true, seasonStart,
      openingCents: Rn() < 0.4 ? Math.floor(Rn() * 200000 - 80000) : 0, monthSettings: ms };
    const state = L.normalizeState({ employers: [e], entries: [], reports: [], specials: [], overtime: [], money: [], settings: { personName: 'Sim' } });
    const emp = state.employers[0];
    const dates = [];
    for (let i = 0; i < 1 + Math.floor(Rn() * 60); i++) dates.push(`${2026 + Math.floor(Rn() * 4)}-${pad(1 + Math.floor(Rn() * 12))}-${pad(1 + Math.floor(Rn() * 28))}`);
    for (const date of dates) {
      const start = 6 * 60 + Math.floor(Rn() * 40) * 15, len = 30 + Math.floor(Rn() * 44) * 15;
      state.entries.push({ ...L.DEFAULT_ENTRY, id: L.uuid(), employerId: 'v', date, start: L.minutesToTime(start), end: L.minutesToTime(start + len), breakMinutes: Rn() < 0.2 ? 30 : 0,
        note: 'x', ...(Rn() < 0.2 ? { wageCents: pick([2500, 4500]) } : {}), route: Rn() < 0.3 ? { from: 'Zuhause', stops: ['K'], roundTrip: true, kmTenths: 10 + Math.floor(Rn() * 900), manual: true } : null });
    }
    const someDate = () => `${2026 + Math.floor(Rn() * 4)}-${pad(1 + Math.floor(Rn() * 12))}-${pad(1 + Math.floor(Rn() * 28))}`;
    for (let i = 0; i < Math.floor(Rn() * 4); i++) state.specials.push({ id: L.uuid(), employerId: 'v', date: someDate(), description: 'S', amountCents: 1000 + Math.floor(Rn() * 900) * 100, kind: pick(['goods', 'money', 'other']), offset: false, minutes: 0, wageCents: 0, note: '' });
    for (let i = 0; i < Math.floor(Rn() * 10); i++) {
      const kind = pick(['received', 'received', 'advance', 'correction']);
      const amountCents = (1 + Math.floor(Rn() * 3000)) * 100 * (kind === 'correction' && Rn() < 0.5 ? -1 : 1) + (Rn() < 0.3 ? Math.floor(Rn() * 99) : 0);
      state.money.push({ id: L.uuid(), employerId: 'v', date: someDate(), kind, amountCents, note: 'n' });
    }
    // fremder Arbeitgeber mit Geld/Einträgen darf nichts verändern
    state.entries.push({ ...L.DEFAULT_ENTRY, id: 'fremd', employerId: 'x', date: '2027-03-03', start: '08:00', end: '12:00', note: 'fremd' });
    state.money.push({ id: 'fremdgeld', employerId: 'x', date: '2027-03-03', kind: 'received', amountCents: 99900, note: '' });

    const firstDate = [...state.entries.filter(x => x.employerId === 'v'), ...state.specials, ...state.money.filter(x => x.employerId === 'v')].map(x => x.date).sort()[0];
    const firstKey = L.periodKeyOf(emp, Number(firstDate.slice(0, 4)), Number(firstDate.slice(5, 7)));
    let carry = emp.openingCents, allTime = emp.openingCents;
    for (let k = firstKey; k <= 2029; k++) {
      const p = L.period(emp, k), inP = x => L.inPeriod(p, x.date);
      const acct = L.yearAccount(state, emp, k);
      const msg = `Lauf ${run} Zeitraum ${p.label}`;
      const total = sum(state.entries.filter(x => x.employerId === 'v' && inP(x)), x => entryEuro(emp, x));
      const sp = sum(state.specials.filter(inP), x => x.amountCents);
      const money = state.money.filter(x => x.employerId === 'v' && inP(x));
      const rec = sum(money.filter(x => x.kind === 'received'), x => x.amountCents), adv = sum(money.filter(x => x.kind === 'advance'), x => x.amountCents);
      const cor = sum(money.filter(x => x.kind === 'correction'), x => x.amountCents);
      assert.equal(acct.earnings.total, total, `${msg}: Gesamtverdienst (Stunden + Fahrtkosten)`);
      assert.equal(acct.carry, carry, `${msg}: Übertrag = Rest des Vorjahres (bzw. übernommener Stand)`);
      assert.deepEqual([acct.deducted, acct.received, acct.advanced, acct.corrected], [sp, rec, adv, cor], `${msg}: Summen`);
      assert.equal(acct.due, carry + total - sp - rec + adv + cor, `${msg}: Noch auszuzahlen`);
      assert.equal(sum(acct.money, L.moneyEffect), -rec + adv + cor, `${msg}: Wirkung der Buchungen`);
      if (k > firstKey && carry) carries++;
      if (acct.due < 0) minus++;
      allTime += total - sp - rec + adv + cor;
      assert.equal(acct.due, allTime, `${msg}: über alle Jahre: Stand + alles Verdiente − alles Erhaltene + Auslagen ± Korrekturen`);
      // Bericht: dieselben Zahlen; in einigen Läufen auch im PDF-Text
      const d = R.reportData(state, emp, k, 12, true);
      assert.equal(d.account.due, acct.due, `${msg}: Bericht nutzt denselben Stand`);
      assert.deepEqual(checkYear(state, emp, k, d).filter(x => !x.ok), [], `${msg}: Rechenprüfung ohne falschen Alarm`);
      if (run % 40 === 0 && k === 2027) {
        const t = pdfText(R.buildPDF(jsPDF, d), `${run}`);
        if (t) {
          const amount = `${L.formatAmount(Math.abs(acct.due), 100, 2)} €`;
          assert.ok(t.includes(`${acct.due < 0 ? 'Noch zurückzuzahlen' : 'Noch auszuzahlen'} ${amount}`), `${msg}: PDF zeigt den Betrag eingerahmt (${amount})`);
          assert.ok(t.includes(`Gesamtverdienst ${L.formatAmount(total, 100, 2)} €`), `${msg}: PDF Gesamtverdienst`);
          pdfChecks++;
        }
      }
      carry = acct.due;
    }
  }
  console.log('Euro-Abdeckung', JSON.stringify({ pdfChecks, minus, carries }));
  assert.ok(pdfChecks >= 8 && minus > 50 && carries > 300, 'Minus-Stände, Überträge und PDFs wirklich geprüft');
});

test('Eigene Tage-Auswahl und Rundung: Viertelstunde, Halb, Teilen', () => {
  // auf die nächste Viertelstunde, genau in der Mitte aufrunden
  assert.equal(L.roundQuarter(143), 150); // 2,38 h → 2,50 h
  assert.equal(L.roundQuarter(142.5), 150); // 2,375 h → 2,50 h (Mitte: aufrunden)
  assert.equal(L.roundQuarter(142), 135); // 2,37 h → 2,25 h
  assert.equal(L.roundQuarter(135), 135);
  // Halb: größerer Teil bleibt auf dem Zettel
  assert.equal(L.halfKeep(285), 150); // 4,75 h → 2,50 + 2,25
  assert.equal(L.halfKeep(480), 240); // 8 h → 4 + 4
  assert.equal(L.halfKeep(465), 240); // 7,75 h → 4,00 + 3,75
  for (let t = 30; t <= 900; t += 15) { const k = L.halfKeep(t); assert.ok(k >= t - k && k - (t - k) <= 15 && k % 15 === 0, `Halb ${t}`); }
  // Auswahl: Tage aufs Konto, ein Tag geteilt, eigener Lohn nicht teilbar
  const list = [
    { ...L.DEFAULT_ENTRY, id: 'a', date: '2027-03-01', start: '08:00', end: '16:00' },
    { ...L.DEFAULT_ENTRY, id: 'b', date: '2027-03-02', start: '22:00', end: '04:00' }, // über Mitternacht
    { ...L.DEFAULT_ENTRY, id: 'c', date: '2027-03-03', start: '08:00', end: '12:00', wageCents: 3000 },
    { ...L.DEFAULT_ENTRY, id: 'd1', date: '2027-03-04', start: '08:00', end: '10:00' }, { ...L.DEFAULT_ENTRY, id: 'd2', date: '2027-03-04', start: '14:00', end: '16:00' },
  ];
  const days = L.selectionDays(list);
  assert.deepEqual(days.map(d => [d.date, d.minutes, d.splittable]), [['2027-03-01', 480, true], ['2027-03-02', 360, true], ['2027-03-03', 240, false], ['2027-03-04', 240, false]]);
  const res = L.selectionResult(days, { off: ['2027-03-03'], split: { date: '2027-03-02', keep: 150 } });
  assert.deepEqual([res.keep, res.bank, res.minutes], [['2027-03-01', '2027-03-02', '2027-03-04'], ['2027-03-03'], 480 + 150 + 240]);
  const { kept, banked } = L.sheetEntries(list, { banked: res.bank, split: res.split });
  const k = kept.find(x => x.splitPart), r = banked.find(x => x.splitPart);
  assert.deepEqual([k.start, k.end, r.start, r.end], ['22:00', '00:30', '00:30', '04:00']); // Teil auf dem Zettel endet nach Mitternacht richtig
  assert.equal(L.entryMinutes(k) + L.entryMinutes(r), 360);
});
