// Zufallssimulation ganzer Jahre: Abrechnen (wie in der App), Sonderleistungen, Geld erhalten, Lohnwechsel,
// Neu-Abrechnen, Löschen. Nach jedem Schritt werden Invarianten geprüft (nichts doppelt, nichts verloren).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import * as R from '../reports.js';
import { checkClosing, checkYear } from '../check.js';

function rng(seed) { // mulberry32: gut gemischt, auch bei aufeinanderfolgenden Startwerten
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pad = n => String(n).padStart(2, '0');
const stats = { pruefungen: 0, jahresPruefungen: 0, minusAusgleich: 0, auswahl: 0, geteilt: 0, nachtGeteilt: 0, auslagen: 0, auslagenMitOffenerSonderleistung: 0, autoGeteilt: 0 };

/** closingBase wie in views.js */
function base(state, e, m) {
  const key = L.closingKey(e.id, m.year, m.month);
  const list = L.entriesInMonth(state.entries, e.id, m.year, m.month);
  const wage = L.settingsFor(e, m.year, m.month)?.hourlyWageCents || 0;
  const eqOf = x => L.equivMinutes(e, x, wage);
  const worked = list.reduce((s, x) => s + eqOf(x), 0);
  const limit = L.monthLimitMinutes(e, m.year, m.month);
  const reports = L.reportsFor(state.reports, e.id, m.year, m.month);
  const monthEnd = `${m.year}-${pad(m.month)}-${pad(L.daysInMonth(m.year, m.month))}`;
  const before = L.overtimeBalanceExcept(e, state.overtime.filter(t => !t.date || t.date <= monthEnd), key);
  return { key, list, worked, wage, limit, reports, last: reports.at(-1), before, unit: L.unit(e), eqOf, monthEnd };
}

/** readClosing + finishClosing wie in app.js (ohne Oberfläche) */
function close(state, e, m, raw, R = null) {
  const b = base(state, e, m);
  let c;
  if (e.payLater) c = { ...b, paid: 0, diff: b.worked, banked: [], split: null };
  else {
    let paid = L.floorUnit(raw, b.unit);
    if (b.limit !== null && paid > b.limit) paid = b.limit;
    let pick = paid > 0 && paid < b.worked ? L.pickPaidDays(b.list, paid, b.unit, b.eqOf) : null;
    if (pick && R && R() < 0.5) { const own = randomSelection(b, paid, R); if (own) { pick = own; stats.auswahl++; } } // eigene Auswahl in der Tabelle
    else if (pick?.split) stats.autoGeteilt++;
    if (pick) paid = pick.minutes;
    if (pick) sheetCheck(b, pick, paid);
    let diff = b.worked - paid;
    const need = Math.max(0, -diff);
    if (need > 0 && need < L.ALLOC_MIN) { paid = b.worked; diff = 0; }
    c = { ...b, paid, diff, banked: pick?.bank || [], split: pick?.split || null };
  }
  appCheck(state, e, m, c);
  const report = { id: L.uuid(), employerId: e.id, year: m.year, month: m.month, version: (b.last?.version || 0) + 1, createdAt: new Date().toISOString(),
    workedMinutes: c.worked, paidMinutes: c.paid, paidCents: L.closingCents(e, c.list, c, c.wage), wageCents: c.wage,
    specialMinutes: L.monthSpecialMinutes(state, e.id, `${m.year}-${pad(m.month)}`) };
  state.overtime = state.overtime.filter(t => t.reportKey !== c.key);
  if (c.diff) state.overtime.push({ id: L.uuid(), employerId: e.id, date: b.monthEnd, minutes: c.diff, kind: 'closing', reportKey: c.key });
  state.reports.push(report);
  return { c, report };
}

/** Rechenprüfung der App (check.js) vor dem Buchen: PDF-Daten wie closingData in app.js – darf nie Alarm geben. */
function appCheck(state, e, m, c) {
  const ym = `${m.year}-${pad(m.month)}`;
  c.after = c.before + c.diff;
  c.credited = !e.payLater && c.paid === 0 && c.worked > 0;
  c.need = e.payLater ? 0 : Math.max(0, -c.diff);
  c.allocations = [];
  if (c.need) {
    const a = L.allocateCompensation(e, state.entries, m.year, m.month, c.need);
    if (a.error) return; // ohne passende Tage bucht die App nicht – dann nichts zu prüfen
    c.allocations = a.items;
  }
  const d = R.reportData(state, e, m.year, m.month, false);
  const { kept, banked } = L.sheetEntries(d.entries, c);
  d.entries = kept;
  d.settle = e.payLater ? L.settleInfo(state, e, ym, c) : null;
  const { history } = L.periodHistory(state, e, m, c.key, c.diff);
  d.overtime = { banked, paidCents: L.closingCents(e, c.list, c, c.wage), history,
    specials: state.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(ym)),
    conv: state.overtime.filter(t => t.employerId === e.id && t.kind === 'wage' && t.date.startsWith(ym)), moves: L.monthMoves(state, e, ym, c.key) };
  const res = checkClosing(state, e, m, c, d);
  stats.pruefungen++;
  const bad = res.filter(r => !r.ok);
  assert.deepEqual(bad, [], `Rechenprüfung ${ym}: falscher Alarm`);
}

/** Zufällige eigene Auswahl wie in der Tabelle: Tage aufs Konto, evtl. ein Tag geteilt (Viertelstunden, auch „Halb“).
 *  Wie in der App: nie mehr als das Ziel, mindestens ein Tag mit Stunden. Sonst null (dann automatisch). */
function randomSelection(b, target, R) {
  const days = L.selectionDays(b.list, b.eqOf);
  for (let tries = 0; tries < 20; tries++) {
    const off = days.filter(() => R() < 0.5).map(d => d.date);
    const cand = days.filter(d => d.splittable && d.minutes >= 30);
    let split = null;
    if (cand.length && R() < 0.6) {
      const d = cand[Math.floor(R() * cand.length)];
      const keep = R() < 0.3 ? L.halfKeep(d.minutes) : L.roundQuarter(15 + R() * (d.minutes - 30));
      if (keep > 0 && keep < d.minutes) split = { date: d.date, keep };
    }
    const res = L.selectionResult(days, { off, split });
    if (res.minutes > 0 && res.minutes <= target) return res;
  }
  return null;
}

/** Stundenzettel + Überstundenblatt = gearbeitet; geteilter Tag: vorne auf den Zettel, Rest aufs Blatt, Uhrzeiten passen. */
function sheetCheck(b, pick, paid) {
  const { kept, banked } = L.sheetEntries(b.list, { banked: pick.bank, split: pick.split });
  const sum = l => l.reduce((s, x) => s + L.entryMinutes(x), 0);
  assert.equal(sum(kept) + sum(banked), sum(b.list), 'Zettel + Blatt = alle gearbeiteten Minuten');
  assert.equal(kept.length + banked.length, b.list.length + (pick.split ? 1 : 0), 'jeder Eintrag genau einmal (geteilter Tag zweimal)');
  const eq = l => l.reduce((s, x) => s + (x.splitPart ? L.entryMinutes(x) : b.eqOf(x)), 0);
  if (paid > 0) assert.equal(eq(kept), paid, 'Stundenzettel = ausgezahlt (wertgleich)');
  else assert.equal(banked.length, 0, 'kein Tag passt: wie „Nichts auszahlen“, alle Tage gelb auf dem Zettel');
  if (pick.split) {
    const k = kept.find(x => x.splitPart), r = banked.find(x => x.splitPart);
    stats.geteilt++; if (L.timeToMinutes(k.end) < L.timeToMinutes(k.start) || L.timeToMinutes(r.end) < L.timeToMinutes(r.start)) stats.nachtGeteilt++;
    assert.equal(L.entryMinutes(k), pick.split.keep, 'geteilter Tag: Teil auf dem Zettel');
    assert.equal(k.end, r.start, 'geteilter Tag: Rest beginnt, wo der Zettel endet');
    assert.ok(r.note.endsWith('(aufgeteilt / Rest)'), 'geteilter Tag: Rest gekennzeichnet');
  }
  for (const d of pick.bank) assert.ok(!kept.some(x => x.date === d), 'Tag aufs Konto steht nicht auf dem Zettel');
}

/** Kontoauszug des Überstundenblatts (wie closingData + addOvertimePage / addSettlePage) muss aufgehen. */
function statement(state, e, r, msg) {
  const { c, report } = r;
  const prefix = `${report.year}-${pad(report.month)}`, first = `${prefix}-01`;
  const prevBal = L.overtimeBalance(e, state.overtime.filter(t => t.date < first && t.reportKey !== c.key));
  // Verlauf auf dem Überstundenblatt: letzter Stand = neuer Kontostand, Übertrag = Stand vor dem Zeitraum
  const h = L.periodHistory(state, e, report, c.key, c.diff);
  const lastH = h.history.at(-1);
  assert.equal(lastH.month, report.month, `${msg}: Verlauf endet im abgerechneten Monat`);
  assert.equal(h.carryIn, L.overtimeBalance(e, state.overtime.filter(t => t.date < h.period.first)), `${msg}: Verlauf-Übertrag`);
  assert.equal(lastH.balance, L.overtimeBalance(e, state.overtime.filter(t => t.date <= `${prefix}-31` && t.reportKey !== c.key)) + c.diff, `${msg}: Verlauf-Stand`);
  if (e.payLater) {
    const st = L.settleInfo(state, e, prefix, c);
    assert.ok(st, `${msg}: Verrechnungsblatt immer da`);
    assert.equal(st.startBalance, prevBal, `${msg}: Übertrag = Stand Ende Vormonat`);
    const sum = st.startBalance - st.received.reduce((s, x) => s + x.special.minutes, 0) - st.advances.reduce((s, x) => s + x.minutes, 0) + st.payments.reduce((s, t) => s + t.minutes, 0)
      + st.others.reduce((s, t) => s + t.minutes, 0) + st.worked;
    assert.equal(sum, st.endBalance, `${msg}: Kontoauszug (später) geht auf`);
    assert.equal(st.endBalance, prevBal + state.overtime.filter(t => t.date.startsWith(prefix)).reduce((s, t) => s + t.minutes, 0), `${msg}: Neuer Stand = alle Buchungen`);
    return;
  }
  const specials = state.specials.filter(x => x.offset && x.date.startsWith(prefix));
  const specialSum = specials.reduce((s, x) => s + x.minutes, 0);
  const conv = state.overtime.filter(t => t.kind === 'wage' && t.date.startsWith(prefix));
  const moves = L.monthMoves(state, e, prefix, c.key);
  const oBefore = c.before + specialSum;
  const pre = oBefore - conv.reduce((s, t) => s + t.minutes, 0) - moves.reduce((s, t) => s + t.minutes, 0);
  assert.equal(pre, prevBal, `${msg}: Übertrag aus dem Vormonat stimmt`);
  const after = pre + conv.reduce((s, t) => s + t.minutes, 0) - specialSum + moves.reduce((s, t) => s + t.minutes, 0) + c.diff;
  assert.equal(after, c.before + c.diff, `${msg}: Kontoauszug geht auf`);
}

function check(state, e, msg, r) {
  const bal = L.overtimeBalance(e, state.overtime);
  assert.equal(L.specialLedger(state, e).balance, bal, `${msg}: Verrechnung = Kontostand`);
  const k1 = L.periodKeyOf(e, 2027, 1);
  const ys = [k1, k1 + 1, k1 + 2].map(k => L.yearSummary(state, e, k));
  for (const y of ys) {
    assert.equal(y.months.length, 12, `${msg}: 12 Monate`);
    assert.equal(y.months[0].month, L.seasonStart(e), `${msg}: beginnt im Startmonat`);
    const allClosed = y.months.every(m => !m.count || m.reportPaid !== null);
    if (allClosed) assert.equal(y.carryIn + y.totals.overtime + y.corrections + y.conversion, y.endBalance, `${msg}: Zeitraum ${y.period.label} geht auf`);
  }
  assert.equal(ys[1].carryIn, ys[0].endBalance, `${msg}: Übertrag ${ys[0].period.label} → ${ys[1].period.label}`);
  assert.equal(ys[2].carryIn, ys[1].endBalance, `${msg}: Übertrag ${ys[1].period.label} → ${ys[2].period.label}`);
  assert.equal(ys[2].endBalance, bal, `${msg}: Ende = Kontostand`);
  for (const k of [k1, k1 + 1]) { // Rechenprüfung des Jahresberichts darf nie Alarm geben
    const bad = checkYear(state, e, k, R.reportData(state, e, k, 12, true)).filter(x => !x.ok);
    stats.jahresPruefungen++;
    assert.deepEqual(bad, [], `${msg}: Rechenprüfung Jahr ${k}: falscher Alarm`);
  }
  // Monate lückenlos: jeder Monat 2027–2028 genau einmal in einem Zeitraum
  const seen = ys.flatMap(y => y.months.map(m => `${m.year}-${m.month}`));
  assert.equal(new Set(seen).size, 36, `${msg}: keine Lücke, kein Monat doppelt`);
  for (const t of state.overtime.filter(x => x.kind === 'wage' && x.employerId === e.id)) {
    const step = L.unit(e);
    assert.ok(t.after * t.newWage >= t.before * t.oldWage - 1e-6, `${msg}: Umrechnung nie zu deinen Ungunsten`);
    assert.ok((t.after - step) * t.newWage < t.before * t.oldWage, `${msg}: Umrechnung nur minimal aufgerundet`);
    assert.ok(t.after % step === 0, `${msg}: Umrechnung auf den Takt`);
  }
  if (r && !e.payLater) {
    const { c, report } = r;
    assert.equal(report.workedMinutes - report.paidMinutes, c.diff, `${msg}: Buchung = gearbeitet − ausgezahlt`);
    assert.ok(report.paidCents >= 0, `${msg}: Betrag nicht negativ`);
    if (c.limit !== null && c.paid <= c.limit) {
      const s = L.settingsFor(e, report.year, report.month);
      if (s.limitKind !== 'hours') assert.ok(report.paidCents <= s.limitValue, `${msg}: Grenze in Euro eingehalten (${report.paidCents} ≤ ${s.limitValue})`);
      assert.ok(c.paid <= c.limit, `${msg}: Grenze in Stunden eingehalten`);
    }
    // Auszahlung in Euro = Zettel: Einträge zu ihrem Lohn + Rest zum Monatslohn
    const ownFree = c.list.every(x => !L.hasOwnWage(x));
    if (ownFree) assert.equal(report.paidCents, L.payCents(c.paid, c.wage), `${msg}: ohne eigenen Lohn = Stunden × Lohn`);
  }
}

test('Zufallssimulation: 300 Jahre Abrechnung ohne Doppelzählung', () => {
  for (let run = 0; run < 300; run++) {
    const R = rng(1000 + run);
    const pick = a => a[Math.floor(R() * a.length)];
    const payLater = R() < 0.35;
    const w1 = 1500 + Math.floor(R() * 6) * 100 + (R() < 0.3 ? 50 : 0);
    const change = R() < 0.6 ? 2 + Math.floor(R() * 14) : null; // Monat 2..15 (bis März 2028)
    const w2 = change ? w1 + pick([-300, 200, 300, 450, 500]) : null;
    const limit = !payLater && R() < 0.5;
    const ms = [{ year: 2027, month: 1, hourlyWageCents: w1, limitKind: R() < 0.7 ? 'euro' : 'hours', limitValue: R() < 0.7 ? 60300 : 3000, kilometerRateMillis: 300 }];
    if (change) ms.push({ ...ms[0], year: change > 12 ? 2028 : 2027, month: change > 12 ? change - 12 : change, hourlyWageCents: w2 });
    const e = { ...L.DEFAULT_EMPLOYER, id: 'e', name: 'Sim', template: payLater ? 'monthly' : pick(['monthly', 'sauerwald']), payLater,
      quarterHours: R() < 0.8, monthlyLimitEnabled: limit, seasonStart: pick([1, 1, 11, 11, 1 + Math.floor(R() * 12)]), openingOvertimeMinutes: Math.floor(R() * 13 - 4) * 300, monthSettings: ms };
    const state = { employers: [e], entries: [], reports: [], specials: [], overtime: [], settings: {} };
    const allowed = new Set(); // Monate mit gelöschter Sonderleistung: Warnung „geändert“ ist dort richtig
    for (let i = 0; i < 15; i++) {
      const year = i < 12 ? 2027 : 2028, month = (i % 12) + 1, m = { year, month };
      const ym = `${year}-${pad(month)}`;
      const n = Math.floor(R() * 12);
      const days = [...new Set(Array.from({ length: n }, () => 1 + Math.floor(R() * 28)))];
      for (const d of days) {
        const night = R() < 0.15; // Nachtschicht über Mitternacht
        const start = night ? 20 * 60 + Math.floor(R() * 12) * 15 : 6 * 60 + Math.floor(R() * 16) * 15, len = 60 + Math.floor(R() * 40) * 15;
        state.entries.push({ ...L.DEFAULT_ENTRY, id: L.uuid(), employerId: 'e', date: `${ym}-${pad(d)}`, start: L.minutesToTime(start), end: L.minutesToTime(night ? start + len : Math.min(start + len, 23 * 60 + 45)),
          breakMinutes: R() < 0.3 ? 30 : 0, note: 'x', ...(R() < 0.15 ? { wageCents: pick([1000, 2000, 2500, 3400]) } : {}) });
      }
      if (R() < 0.15) { // Sonderleistung
        const date = `${ym}-${pad(1 + Math.floor(R() * 28))}`, wage = L.settingsFor(e, year, month).hourlyWageCents;
        const amountCents = 1000 + Math.floor(R() * 800) * 100, minutes = L.specialMinutes(amountCents, wage, L.unit(e));
        const x = { id: L.uuid(), employerId: 'e', date, description: 'S', amountCents, kind: 'goods', offset: true, wageCents: wage, minutes };
        state.specials.push(x);
        state.overtime.push({ id: L.uuid(), employerId: 'e', date, minutes: -minutes, kind: 'special', specialId: x.id, reportKey: null });
      }
      if (R() < 0.15) { // Auslage (vom Mitarbeiter vorgestreckt): sofort Plusstunden, auf den Takt aufgerundet
        const date = `${ym}-${pad(1 + Math.floor(R() * 28))}`, wage = L.settingsFor(e, year, month).hourlyWageCents;
        const amountCents = 500 + Math.floor(R() * 300) * 100, plus = L.advanceMinutes(amountCents, wage, L.unit(e));
        assert.ok(L.payCents(plus, wage) >= amountCents && L.payCents(plus - L.unit(e), wage) < amountCents, 'Auslage: aufgerundet, aber höchstens einen Takt');
        const x = { id: L.uuid(), employerId: 'e', date, description: 'A', amountCents, kind: 'advance', offset: true, wageCents: wage, minutes: -plus };
        stats.auslagen++; if ([...L.specialLedger(state, e).items.values()].some(it => it.remaining)) stats.auslagenMitOffenerSonderleistung++;
        state.specials.push(x);
        state.overtime.push({ id: L.uuid(), employerId: 'e', date, minutes: plus, kind: 'special', specialId: x.id, reportKey: null });
      }
      // Monatsende/Anfang nächster Monat: Lohn-Umrechnung wie beim Öffnen der App
      const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
      L.syncWageConversions(state, `${ym}-28`);
      // Korrektur vor dem Abrechnen (die Abrechnung rechnet immer mit dem aktuellen Stand)
      if (R() < 0.12) state.overtime.push({ id: L.uuid(), employerId: 'e', date: `${ym}-${pad(1 + Math.floor(R() * 28))}`, minutes: pick([-120, 60, 135, 300]), kind: 'correction', reportKey: null, note: 'Korrektur' });
      const b = base(state, e, m);
      // „Minus ausgleichen, Rest auszahlen“: Konto im Minus, mehr gearbeitet als das Minus → gearbeitet − Minus
      const settle = !payLater && b.before < 0 && b.worked > -b.before && R() < 0.5;
      const raw = settle ? b.worked + b.before : pick([b.worked, 0, Math.floor(b.worked * R()), b.worked + Math.floor(R() * 20) * 15, b.worked + 600]);
      const r = close(state, e, m, raw, R);
      if (settle) { // nie mehr ausgezahlt als das Ziel → Konto danach nie im Minus
        stats.minusAusgleich++;
        assert.ok(r.c.before + r.c.diff >= 0, `Lauf ${run} ${ym}: Minus ausgleichen lässt kein Minus übrig (${r.c.before} + ${r.c.diff})`);
        assert.ok(r.c.paid <= L.floorUnit(raw, b.unit), `Lauf ${run} ${ym}: nie mehr als gearbeitet − Minus ausgezahlt`);
      }
      statement(state, e, r, `Lauf ${run} ${ym}`);
      L.syncWageConversions(state, next);
      assert.equal(L.syncWageConversions(state, next), false, 'Umrechnung idempotent');
      check(state, e, `Lauf ${run} ${ym}`, r);
      assert.deepEqual(L.staleMonths(state, e).map(s => `${s.year}-${s.month}`).filter(k => !allowed.has(k)), [], `Lauf ${run} ${ym}: keine falsche Warnung „geändert“`);
      if (payLater && R() < 0.3) { // Geld erhalten (auf den Takt abgerundet)
        const wage = L.settingsFor(e, year, month).hourlyWageCents;
        const cents = 1000 + Math.floor(R() * 600) * 100, minutes = L.specialMinutes(cents, wage, L.unit(e));
        state.overtime.push({ id: L.uuid(), employerId: 'e', date: `${next.slice(0, 8)}05`, minutes: -minutes, kind: 'payment', amountCents: cents, wageCents: wage, reportKey: null });
        assert.ok(L.payCents(minutes, wage) <= cents, 'Geld erhalten: nie mehr Stunden abgezogen als bezahlt');
      }
      if (i > 2 && R() < 0.1) { // älteren Monat neu abrechnen
        const k = Math.floor(R() * i), old = { year: k < 12 ? 2027 : 2028, month: (k % 12) + 1 };
        const ob = base(state, e, old);
        const r2 = close(state, e, old, pick([ob.worked, 0, Math.floor(ob.worked / 2)]));
        L.syncWageConversions(state, next);
        check(state, e, `Lauf ${run} Neu ${old.year}-${old.month}`, r2);
        assert.equal(state.overtime.filter(t => t.reportKey === r2.c.key).length, r2.c.diff ? 1 : 0, 'Neu-Abrechnen ersetzt, doppelt nie');
      }
      if (R() < 0.05 && state.specials.length) { // Sonderleistung löschen
        const x = state.specials.pop();
        allowed.add(`${Number(x.date.slice(0, 4))}-${Number(x.date.slice(5, 7))}`);
        state.overtime = state.overtime.filter(t => t.specialId !== x.id);
        L.syncWageConversions(state, next);
        check(state, e, `Lauf ${run} Löschen`);
      }
    }
  }
  console.log('Abdeckung', JSON.stringify(stats));
  assert.ok(stats.auswahl > 300 && stats.geteilt > 300 && stats.nachtGeteilt > 10 && stats.auslagen > 300 && stats.auslagenMitOffenerSonderleistung > 30 && stats.autoGeteilt > 50 && stats.minusAusgleich > 100 && stats.pruefungen > 4000 && stats.jahresPruefungen > 8000, 'neue Fälle wirklich oft genug geprüft');
});
