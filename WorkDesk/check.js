// Rechenprüfung: rechnet Abrechnung, Zwischen-PDF und Jahresbericht vor der Vorschau unabhängig nach.
// Nur Rechnung, keine Oberfläche (Fenster und Meldung: extras.js) – so läuft dieselbe Prüfung auch in den Zufallstests.
// Ergebnis: Liste von { ok, label, found?, expected?, unit ('h' | '€'), hint?, date? }.
import * as L from './logic.js';

const dh = L.decimalHours;
const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
const pad = n => String(n).padStart(2, '0');
export const fmtValue = (v, unit) => (unit === '€' ? L.euro(v) : unit === 'n' ? String(v) : `${dh(v)} h`);

/** Vergleich: gleich → erfüllt (mit Wert im Text), sonst Fehler mit beiden Zahlen. */
function same(label, found, expected, unit = 'h', extra = {}) {
  return found === expected ? { ok: true, label: `${label}: ${fmtValue(found, unit)}` } : { ok: false, label, found, expected, unit, ...extra };
}
const pass = label => ({ ok: true, label });

/** Verdienst eines Eintrags in Euro, unabhängig von L.earnings: Minuten × Lohn (eigener oder des Monats) + km × Satz des Monats. */
function entryEuro(e, x) {
  const p = L.parseDate(x.date), s = L.settingsFor(e, p.year, p.month) || {};
  return L.payCents(L.entryMinutes(x), x.wageCents > 0 ? x.wageCents : s.hourlyWageCents || 0) + L.travelCents(x.route?.kmTenths || 0, s.kilometerRateMillis || 0);
}

/**
 * Monatsabrechnung (Vorschau vor „Buchen & senden“). c = Abrechnung (readClosing), d = PDF-Daten (closingData):
 * d.entries = Zeilen auf dem Stundenzettel, d.overtime.banked = Zeilen auf dem Überstundenblatt.
 */
export function checkClosing(state, e, m, c, d) {
  const out = [], ym = `${m.year}-${pad(m.month)}`, first = `${ym}-01`, last = `${ym}-${pad(L.daysInMonth(m.year, m.month))}`;
  const kept = d.entries, banked = d.overtime?.banked || [];
  const allocSum = sum(c.allocations || [], a => a.minutes);
  // 1) Stundenzettel + Überstundenblatt = alles Gearbeitete (nichts doppelt, nichts verloren)
  out.push(same('Stundenzettel + Überstundenblatt = gearbeitet', sum(kept, L.entryMinutes) + sum(banked, L.entryMinutes), sum(c.list, L.entryMinutes), 'h',
    { hint: 'Ein Arbeitstag steht doppelt oder fehlt. Meist wurde ein Eintrag geändert, nachdem die Abrechnung geöffnet wurde.' }));
  if (e.payLater) { // spätere Auszahlung: alles aufs Konto, Verrechnungsblatt muss aufgehen
    out.push(same('Ganze Arbeitszeit aufs Konto', c.diff, c.worked));
    const st = d.settle;
    if (st) {
      const calc = st.startBalance - sum(st.received, r => r.special.minutes) - sum(st.advances || [], x => x.minutes) + sum(st.payments, t => t.minutes) + sum(st.others, t => t.minutes) + st.worked;
      out.push(same('Verrechnungsblatt: Übertrag + Buchungen = neuer Stand', calc, st.endBalance, 'h', { hint: 'Eine Buchung im Monat (Geld erhalten, Sonderleistung, Auslage, Korrektur) passt nicht zum Konto.' }));
      out.push(same('Neuer Stand = Überstundenkonto', st.endBalance, c.after));
    }
  } else {
    // 2) Stundenzettel = ausgezahlt (bei „Nichts auszahlen“: alles gelb auf dem Zettel, ausgezahlt 0)
    const eqm = x => (x.splitPart ? L.entryMinutes(x) : L.equivMinutes(e, x, c.wage));
    if (c.credited) out.push(same('Nichts ausgezahlt: alle Tage gelb auf dem Stundenzettel', sum(kept, eqm), c.worked));
    else out.push(same('Stundenzettel = ausgezahlt', sum(kept, eqm) + allocSum, c.paid, 'h', { hint: 'Die Tage auf dem Stundenzettel ergeben nicht den ausgezahlten Betrag.' }));
    // 3) Euro: Zeilen des Zettels je Stundenlohn × Lohn (wie auf dem Zettel) = gebuchter Betrag
    let cents = 0;
    if (c.paid > 0) {
      const groups = new Map(), add = (w, mm) => groups.set(w, (groups.get(w) || 0) + mm);
      for (const x of kept) add(x.splitPart || !L.hasOwnWage(x) ? c.wage : x.wageCents, L.entryMinutes(x));
      add(c.wage, allocSum + Math.max(0, c.paid - sum(kept, eqm) - allocSum));
      cents = [...groups].reduce((s, [w, mm]) => s + L.payCents(mm, w), 0);
    }
    out.push(same('Euro-Betrag (Stunden × Stundenlohn)', cents, d.overtime.paidCents, '€'));
    // 4) Monatsgrenze (außer ausdrücklich bestätigt)
    if (c.limit !== null && c.limit !== undefined) {
      const confirmed = String(c.capped || '').startsWith('Grenze bewusst');
      out.push(c.paid <= c.limit || confirmed ? pass(confirmed ? 'Monatsgrenze bewusst überschritten (bestätigt)' : 'Monatsgrenze eingehalten')
        : { ok: false, label: 'Monatsgrenze', found: c.paid, expected: c.limit, unit: 'h', hint: 'Es wird mehr ausgezahlt als die Grenze erlaubt.' });
    }
    // 5) Überstundentage: Summe passt, im Monat, an freien Tagen, keiner doppelt
    if (c.need) {
      const busy = new Set(c.list.map(x => x.date)), dates = (c.allocations || []).map(a => a.date);
      out.push(same('Überstundentage = Aufstockung vom Konto', allocSum, c.need));
      const wrong = dates.find(x => !x.startsWith(ym) || busy.has(x));
      out.push(!wrong && new Set(dates).size === dates.length ? pass('Überstundentage an freien Tagen im Monat')
        : { ok: false, label: 'Überstundentage', found: 0, expected: 0, unit: 'h', hint: wrong ? `Der ${wrong.split('-').reverse().join('.')} ist kein freier Tag in diesem Monat.` : 'Ein Überstundentag ist doppelt.', date: wrong });
    } else out.push(pass('Überstundentage: keine nötig'));
    // 6) Aufgeteilter Tag: Teil auf dem Zettel + Rest = ganzer Tag
    if (c.split) {
      const k = kept.find(x => x.splitPart), r = banked.find(x => x.splitPart), whole = c.list.find(x => x.date === c.split.date);
      out.push(k && r && whole ? same(`Aufgeteilter Tag ${c.split.date.slice(8, 10)}.${c.split.date.slice(5, 7)}.: Zettel + Rest = Tag`, L.entryMinutes(k) + L.entryMinutes(r), L.entryMinutes(whole), 'h', { date: c.split.date })
        : { ok: false, label: 'Aufgeteilter Tag', found: 0, expected: 0, unit: 'h', hint: 'Der aufgeteilte Tag fehlt auf dem Stundenzettel oder dem Überstundenblatt.', date: c.split.date });
    }
    // 7) Kontoauszug auf dem Überstundenblatt: Übertrag + Buchungen im Monat = neuer Stand
    const o = d.overtime;
    const prev = L.overtimeBalance(e, state.overtime.filter(t => (t.date || '') < first && t.reportKey !== c.key));
    const calc = prev + sum(o.conv || [], t => t.minutes) - sum(o.specials || [], x => x.minutes) + sum(o.moves || [], t => t.minutes) + c.diff;
    out.push(same('Überstundenblatt: Übertrag + Buchungen = neuer Stand', calc, c.after, 'h', { hint: 'Eine Buchung im Monat (Korrektur, Sonderleistung, Auslage, Lohnwechsel) passt nicht zum Konto – zum Beispiel doppelt gebucht.' }));
    // 8) Sonderleistungen und Auslagen: Verrechnung (älteste zuerst) endet beim selben Stand
    const led = L.specialLedger(state, e, { excludeKey: c.key, extra: [{ date: last, minutes: c.diff }], until: last }).balance;
    out.push(same('Sonderleistungen und Auslagen verrechnet', led, c.after));
    // 9) Verlauf im Jahr endet beim neuen Stand
    const h = o.history?.at(-1);
    if (h) out.push(same('Verlauf endet beim neuen Stand', h.balance, c.after));
  }
  return out;
}

/** Zwischen-PDF eines Monats (noch nicht abgerechnet): Stunden der Einträge und Kontostand. */
export function checkMonth(state, e, m, data) {
  const out = [];
  const list = L.entriesInMonth(state.entries, e.id, m.year, m.month);
  out.push(same('Stunden im PDF = Summe der Einträge', sum(data.entries, L.entryMinutes), sum(list, L.entryMinutes)));
  if (e.template === 'yearly') out.push(same('Verdienst im Monat', sum(data.entries, x => entryEuro(e, x)), sum(list, x => entryEuro(e, x)), '€'));
  else out.push(same('Sonderleistungen und Auslagen verrechnet', L.specialLedger(state, e).balance, L.overtimeBalance(e, state.overtime)));
  return out;
}

/** Jahresbericht (Vorschau, auch Jahresabschluss). key = Jahr bzw. Saison. */
export function checkYear(state, e, key, d) {
  const out = [];
  const p = L.period(e, key);
  const mine = x => x.employerId === e.id;
  if (e.template === 'yearly') { // in Euro: unabhängig nachgerechnet, mit Übertrag aus allen Vorjahren
    const all = [...state.entries.filter(mine), ...(state.specials || []).filter(mine), ...(state.money || []).filter(mine)];
    const firstDate = all.map(x => x.date).sort()[0];
    const from = firstDate ? Math.min(key, L.periodKeyOf(e, Number(firstDate.slice(0, 4)), Number(firstDate.slice(5, 7)))) : key;
    let carry = e.openingCents || 0, due = carry, total = 0;
    for (let k = from; k <= key; k++) {
      const pk = L.period(e, k), inP = x => mine(x) && L.inPeriod(pk, x.date);
      const money = (state.money || []).filter(inP);
      total = sum(state.entries.filter(inP), x => entryEuro(e, x));
      if (k > from) carry = due;
      due = carry + total - sum((state.specials || []).filter(inP), x => x.amountCents) - sum(money, x => (x.kind === 'received' ? x.amountCents : 0))
        + sum(money, x => (x.kind === 'advance' ? x.amountCents : 0)) + sum(money, x => (x.kind === 'correction' ? x.amountCents : 0));
    }
    const a = d.account || L.yearAccount(state, e, key);
    out.push(same(`Gesamtverdienst ${p.label}`, a.earnings.total, total, '€'));
    out.push(same(`Übertrag in ${p.label}`, a.carry, carry, '€', { hint: 'Der Rest des Vorjahres passt nicht zum Übertrag.' }));
    out.push(same(due < 0 ? 'Noch zurückzuzahlen' : 'Noch auszuzahlen', a.due, due, '€', { hint: 'Verdienst − Sonderleistungen − Geld erhalten + Auslagen ± Korrekturen ergibt einen anderen Betrag.' }));
    out.push(same('Einsätze im Bericht', d.entries.length, state.entries.filter(x => mine(x) && L.inPeriod(p, x.date)).length, 'n'));
    return out;
  }
  const s = d.summary || L.yearSummary(state, e, key);
  const bal = until => L.overtimeBalance(e, state.overtime.filter(t => (t.date || '') <= until));
  const before = L.overtimeBalance(e, state.overtime.filter(t => (t.date || '') < p.first));
  out.push(same(`Übertrag aus ${p.prevLabel}`, s.carryIn, before, 'h', { hint: 'Der Übertrag passt nicht zum Stand am Ende des Vorjahres.' }));
  out.push(same(`Stand am ${p.last.split('-').reverse().join('.')}`, s.endBalance, bal(p.last)));
  // Überstunden-Spalte = was im Monat gebucht ist (Abrechnung, Sonderleistungen/Auslagen, Geld erhalten) – geht immer auf, auch mit offenen Monaten
  out.push(same('Übertrag + Monate + Korrekturen = Stand', s.carryIn + s.totals.overtime + s.corrections + s.conversion, s.endBalance, 'h',
    { hint: 'Eine Monatsbuchung fehlt oder ist doppelt. Prüfe die Monate mit Sonderleistungen, Auslagen oder Korrekturen.' }));
  // Ausgezahlt = nur abgerechnete Stunden (+ Geld erhalten), Sonderleistungen/Auslagen eigene Spalte – unabhängig aus den Daten
  let paidX = 0, sonderX = 0;
  for (const { year: y, month: mo } of p.months) {
    const ym = `${y}-${pad(mo)}`, rep = L.reportsFor(state.reports, e.id, y, mo).at(-1);
    paidX += (rep ? rep.paidMinutes : 0) - sum(state.overtime.filter(t => t.employerId === e.id && t.kind === 'payment' && t.date.startsWith(ym)), t => t.minutes);
    sonderX -= sum(state.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(ym)), x => x.minutes);
  }
  out.push(same('Ausgezahlt = nur abgerechnete Stunden (ohne Sonderleistungen)', s.totals.paid, paidX, 'h', { hint: 'In „Ausgezahlt“ sind Sonderleistungen oder Auslagen mitgezählt.' }));
  out.push(same('Spalte Sonderleistungen/Auslagen', s.totals.sonder, sonderX, 'h', { hint: 'Eine Sonderleistung oder Auslage fehlt in der Spalte oder ist doppelt.' }));
  const openM = s.months.filter(x => x.open);
  out.push(openM.every(x => x.paid === null || x.paymentMinutes) ? pass(openM.length ? `Nicht abgerechnete Monate als „offen“ (${openM.length})` : 'Alle Monate abgerechnet')
    : { ok: false, label: 'Offene Monate', found: 0, expected: 0, unit: 'h', hint: 'Ein nicht abgerechneter Monat zeigt eine Auszahlung.' });
  out.push(same('Gearbeitet = Summe der Einträge', sum(s.months, x => x.worked), sum(state.entries.filter(x => mine(x) && L.inPeriod(p, x.date)), x => L.entryMinutes(x))));
  return out;
}
