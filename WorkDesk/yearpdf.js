// Jahresübersicht für Arbeitgeber mit Überstundenkonto (Monatsübersicht, Konto, Sonderleistungen, Auslagen).
// Eigene Datei, damit reports.js unter der Upload-Grenze bleibt; die Hilfsfunktionen kommen aus reports.js.
import * as L from './logic.js';
import { cellText, fillRow, fit, footer, ledgerTable, noteLines, paragraph, signatures, signedHm } from './reports.js';

// ---------------------------------------------------------------------------
// Jahresübersicht nach dem Aufbau der Numbers-Tabelle: Monat · Gearbeitet · Ausgezahlt · Überstunden · Bemerkung.
export function yearTablePDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const texts = d.texts || L.templateTexts({}, 'yearly');
  const s = d.summary, t = s.totals;
  const W = 210, mx = 16;
  const h = m => L.decimalHours(m);
  const signed = m => (m > 0 ? '+' : m < 0 ? '-' : '') + L.decimalHours(Math.abs(m));
  const carry = L.carryValue(s);
  const per = s.period, season = L.isSeason(d.employer);
  const dmy = iso => iso.split('-').reverse().join('.');

  doc.setFont('helvetica', 'bold').setFontSize(20).text(`${texts.title} ${per.label}`, mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
  doc.text(`${d.employer.name}${d.person ? ' · ' + d.person : ''}`, mx, 29);
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);

  // Kennzahlen-Leiste: Gearbeitet, Ausgezahlt, Überstunden am Jahresende (Übertrag aus dem Vorjahr nur klein)
  const tiles = [['Gearbeitet', L.hours(t.worked), L.euro(t.workedCents)], ['Ausgezahlt', L.hours(t.paid), L.euro(t.paidCents)],
    [`Überstunden am ${dmy(per.last)}`, L.hours(s.endBalance), [s.endBalance && carry.wage ? L.euro(carry.cents) : '', s.carryIn ? `davon ${L.hours(s.carryIn)} aus ${per.prevLabel}` : ''].filter(Boolean).join(' · ')]];
  const tw = (W - 2 * mx - 8) / 3;
  tiles.forEach(([k, v, sub], i) => {
    const x = mx + i * (tw + 4);
    doc.setFillColor(...(i === 2 ? [236, 242, 252] : [246, 246, 246])).roundedRect(x, 39, tw, 19, 2, 2, 'F');
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100).text(k, x + 3.5, 44.5);
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(i === 2 && s.endBalance < 0 ? 180 : 0).text(v, x + 3.5, 51.5);
    if (sub) doc.setFont('helvetica', 'normal').setFontSize(7.8).setTextColor(80).text(sub, x + 3.5, 56);
  });
  doc.setTextColor(0);

  // Monatstabelle: Bemerkung wird umgebrochen, die Zeile so hoch wie nötig (notfalls weiter auf der nächsten Seite)
  const cols = [['Monat', 25, 'left'], ['€/h', 16, 'right'], ['Gearbeitet', 22, 'right'], ['Ausgezahlt', 22, 'right'], ['Überstunden', 24, 'right'], ['Bemerkung', 69, 'left']];
  let y = 65, x = mx;
  const head = () => {
    x = mx;
    doc.setFillColor(235, 235, 235).rect(mx, y, W - 2 * mx, 7, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(70);
    cols.forEach(([c, w, a]) => { cellText(doc, c, x, w, y + 4.8, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 7, W - mx, y + 7);
    y += 7;
  };
  head();
  for (const m of s.months) {
    doc.setFont('helvetica', 'normal').setFontSize(8.5);
    const noteL = m.note ? doc.splitTextToSize(m.note, cols[5][1] - 3.2) : [];
    const rh = Math.max(7.6, 7.6 + (noteL.length - 1) * 3.6);
    if (y + rh > 278) { doc.addPage(); y = 18; head(); }
    const base = y + 5.1;
    x = mx;
    doc.setFont('helvetica', 'normal').setFontSize(9.8).setTextColor(m.worked || m.closed ? 0 : 150);
    cellText(doc, L.MONTH_NAMES[m.month - 1] + (season ? ` ${String(m.year).slice(2)}` : ''), x, cols[0][1], base, 'left'); x += cols[0][1];
    cellText(doc, (m.worked || m.closed) && m.wage ? L.formatAmount(m.wage, 100, 2) : '–', x, cols[1][1], base, 'right'); x += cols[1][1];
    cellText(doc, m.worked || m.closed ? h(m.worked) : '–', x, cols[2][1], base, 'right'); x += cols[2][1];
    if (m.closed) {
      cellText(doc, h(m.paid), x, cols[3][1], base, 'right'); x += cols[3][1];
      cellText(doc, signed(m.overtime), x, cols[4][1], base, 'right'); x += cols[4][1];
    } else {
      doc.setTextColor(150);
      cellText(doc, m.worked ? 'offen' : '–', x, cols[3][1], base, 'right'); x += cols[3][1];
      cellText(doc, m.worked ? 'offen' : '–', x, cols[4][1], base, 'right'); x += cols[4][1];
    }
    doc.setTextColor(0).setFontSize(8.5);
    doc.__span?.(x, cols[5][1], base);
    noteL.forEach((line, k) => doc.text(line, x + 1.6, base + k * 3.6));
    y += rh;
    doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
  }
  // Summe
  if (y + 30 > 278) { doc.addPage(); y = 18; }
  x = mx;
  doc.setFont('helvetica', 'bold').setFontSize(10);
  ['Summe', '', h(t.worked), h(t.paid), signed(t.overtime), ''].forEach((v, i) => { cellText(doc, v, x, cols[i][1], y + 5.4, cols[i][2]); x += cols[i][1]; });
  y += 7.6;
  doc.setLineWidth(0.6).line(mx, y, W - mx, y);

  // Abstimmung des Überstundenkontos in einer Zeile
  const parts = [`${L.hours(s.carryIn)} aus ${per.prevLabel}`, `${signed(t.overtime)} h in ${per.label}`,
    ...(s.corrections ? [`${signed(s.corrections)} h Korrekturen`] : []),
    ...s.conversions.map(c => `${signed(c.minutes)} h Umrechnung neuer Lohn (${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.)`)];
  y = paragraph(doc, `Überstundenkonto: ${parts.join('   ')}   =   ${L.hours(s.endBalance)} am ${dmy(per.last)}${carry.wage && s.endBalance ? ` (${L.euro(carry.cents)})` : ''}`, y + 6, W, mx, { size: 8.8, lh: 4.2, color: 60, limit: 278 });

  const notes = [
    s.generalNote ? `Notiz: ${s.generalNote}` : '',
    'Überstunden = gearbeitete minus ausgezahlte Stunden des abgeschlossenen Monats, abzüglich verrechneter Sonderleistungen. Negative Werte sind Ausgleich aus dem Überstundenkonto.',
    ...s.conversions.map(c => `Neuer Stundenlohn ab ${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.${c.date.slice(0, 4)}: Überstundenkonto ${L.hours(c.before)} zu ${L.euro(c.oldWage)} (= ${L.euro(L.payCents(c.before, c.oldWage))}) wertgleich umgerechnet auf ${L.hours(c.after)} zu ${L.euro(c.newWage)}${Math.abs(c.exact - c.after) > 1e-6 ? ' (auf die Viertelstunde zugunsten des Mitarbeiters aufgerundet)' : ''}.`),
    s.months.some(m => m.ownWage) ? 'Tage mit anderem Stundenlohn sind wertgleich in Stunden zum Monatslohn umgerechnet (siehe Bemerkungen).' : '',
    s.months.some(m => m.worked && !m.closed) ? '„offen“: Monat ist noch nicht abgeschlossen.' : '',
    ...noteLines(texts.notes),
  ].filter(Boolean);
  y += 4;
  notes.forEach((line, i) => { // Notiz (falls vorhanden) zuerst und dunkler, alles vollständig, notfalls auf neuer Seite
    const big = i === 0 && !!s.generalNote;
    y = paragraph(doc, line, y, W, mx, { size: big ? 10 : 8.3, lh: big ? 4.8 : 4, color: big ? 0 : 100, limit: 278 });
    if (big) y += 3;
  });
  doc.setTextColor(0);
  // Sonderleistungen des Jahres mit Stand zum Jahresende
  const ys = d.yearSpecials || [], ya = d.yearAdvances || [];
  if (ys.length) {
    if (y + 16 + ys.length * 6.4 > 250) { doc.addPage(); y = 16; } else y += 5;
    doc.setFont('helvetica', 'bold').setFontSize(11).text(`Sonderleistungen ${per.label}`, mx, y); y += 3;
    const sc = [['Erhalten', 22, 'left'], ['Sonderleistung', 52, 'left'], ['Betrag', 22, 'right'], ['Stunden', 20, 'right'], ['Stand Ende ' + d.year, 58, 'left']];
    const srow = (vals, bold) => {
      let x = mx; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(8.8);
      vals.forEach((v, i) => { cellText(doc, v, x, sc[i][1], y + 4.6, sc[i][2]); x += sc[i][1]; });
      y += 6.4; doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
    };
    srow(sc.map(c => c[0]), true);
    ys.forEach(r => srow([`${r.special.date.slice(8, 10)}.${r.special.date.slice(5, 7)}.${r.special.date.slice(0, 4)}`,
      r.special.description + (r.carried ? ' (Vorjahr)' : ''), L.euro(r.special.amountCents), r.special.offset ? L.hours(r.special.minutes) : '–', L.specialStatus(r)]));
    const open = ys.reduce((s2, r) => s2 + (r.special.offset ? r.remaining : 0), 0);
    doc.setFont('helvetica', 'normal').setFontSize(8.8).setTextColor(60);
    doc.text(`Erhalten ${d.year}: ${L.euro(ys.filter(r => !r.carried).reduce((s2, r) => s2 + r.special.amountCents, 0))}${open ? ` · noch offen: ${L.hours(open)}` : ' · alles abgearbeitet'}`, mx, y + 5);
    doc.setTextColor(0); y += 8;
  }
  // Auslagen (vom Mitarbeiter vorgestreckt) als eigener Abschnitt, darunter Strich und Summe
  if (ya.length) {
    if (y + 16 + ya.length * 6.4 > 250) { doc.addPage(); y = 16; } else y += 5;
    doc.setFont('helvetica', 'bold').setFontSize(11).text(`Auslagen (vom Mitarbeiter vorgestreckt) ${per.label}`, mx, y); y += 3;
    const ac = [['Datum', 22, 'left'], ['Auslage', 64, 'left'], ['Betrag', 22, 'right'], ['Stunden', 20, 'right'], ['Notiz', 46, 'left']];
    const arow = (vals, bold) => {
      let x = mx; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(8.8);
      vals.forEach((v, i) => { cellText(doc, v, x, ac[i][1], y + 4.6, ac[i][2]); x += ac[i][1]; });
      y += 6.4; doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
    };
    arow(ac.map(c => c[0]), true);
    ya.forEach(x => arow([`${x.date.slice(8, 10)}.${x.date.slice(5, 7)}.${x.date.slice(0, 4)}`, x.description, L.euro(x.amountCents), signedHm(-x.minutes), x.note || '']));
    doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(90);
    doc.text('Betrag ÷ Stundenlohn, auf Viertelstunden aufgerundet (zugunsten des Mitarbeiters), sofort dem Überstundenkonto gutgeschrieben.', mx, y + 4.6);
    doc.setTextColor(0); y += 7;
  }
  if (ya.length) { // Summe: erhaltene Sonderleistungen gegen Auslagen
    const sp = ys.filter(r => !r.carried).map(r => r.special);
    const spC = sp.reduce((s2, x) => s2 + x.amountCents, 0), spM = sp.reduce((s2, x) => s2 + (x.offset ? x.minutes : 0), 0);
    const adC = ya.reduce((s2, x) => s2 + x.amountCents, 0), adM = -ya.reduce((s2, x) => s2 + x.minutes, 0);
    if (y + 30 > 250) { doc.addPage(); y = 16; } else y += 4;
    const sc2 = [['', 108, 'left'], ['Betrag', 32, 'right'], ['Stunden', 34, 'right']];
    const line = (vals, { bold = false, rule = 0 } = {}) => {
      if (rule) doc.setLineWidth(rule).line(mx, y, W - mx, y);
      let x = mx; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(9.2);
      vals.forEach((v, i) => { cellText(doc, v, x, sc2[i][1], y + 4.8, sc2[i][2]); x += sc2[i][1]; });
      y += 6.6;
    };
    line([`Sonderleistungen erhalten ${per.label}`, spC ? `- ${L.euro(spC)}` : '–', spM ? signedHm(-spM) : '–']);
    line([`Auslagen vorgestreckt ${per.label}`, `+ ${L.euro(adC)}`, signedHm(adM)]);
    const net = adC - spC, netM = adM - spM;
    line([net >= 0 ? 'Verbleibend zugunsten des Mitarbeiters' : 'Verbleibend zugunsten des Arbeitgebers', L.euro(Math.abs(net)), signedHm(netM)], { bold: true, rule: 0.5 });
    doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(90);
    doc.text('Beides ist bereits im Überstundenkonto verrechnet (Stand siehe oben).', mx, y + 3.5);
    doc.setTextColor(0); y += 6;
  }
  if (y > 250) doc.addPage(); // Unterschriften nicht überdecken
  signatures(doc, mx, W - mx, 272, d);
  footer(doc, `${d.employer.name} · ${texts.title} ${d.year}`);
  return doc;
}

/**
 * Jahresübersicht ohne Überstundenkonto (z. B. ViBa, alles in Euro). Auch bei vielen Einsätzen übersichtlich:
 * Seite 1 Überblick (Kennzahlen, Monate kompakt, Aufschlüsselung), danach alle Einsätze einmal, nach Monaten
 * gruppiert (Stundenlohn je Einsatz, Monatssumme), zum Schluss die Verrechnung mit den Unterschriften.
 */
export function euroYearPDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const texts = d.texts || L.templateTexts({}, 'yearly');
  const W = 297, H = 210, mx = 14;
  const travel = d.travel;
  const entries = [...d.entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(e => {
    const minutes = L.entryMinutes(e), kmTenths = e.route?.kmTenths || 0;
    return { ...e, minutes, pay: L.payCents(minutes, e.wageCents), kmTenths, travel: L.travelCents(kmTenths, e.route?.rateMillis || 0) };
  });
  const sum = (list, k) => list.reduce((s, e) => s + e[k], 0);
  const totals = { minutes: sum(entries, 'minutes'), pay: sum(entries, 'pay'), km: sum(entries, 'kmTenths'), travel: sum(entries, 'travel') };
  const total = totals.pay + totals.travel;
  const per = d.period || L.period({}, d.year), season = per.months[0].month !== 1;
  const dmy = iso => iso.split('-').reverse().join('.');
  const title = `${texts.title} ${per.label}`;
  const header = () => {
    doc.setFont('helvetica', 'bold').setFontSize(20).text(fit(doc, title, 190), mx, 20);
    doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(`${d.employer.name}${d.person ? ' · ' + d.person : ''}`, mx, 27);
    const addr = [d.employer.name, d.employer.street, [d.employer.postalCode, d.employer.city].filter(Boolean).join(' ')].filter(Boolean);
    doc.setFontSize(9);
    addr.forEach((line, i) => doc.text(line, W - mx, 15 + i * 4.6, { align: 'right' }));
    doc.text(`Zeitraum ${dmy(per.first)}–${dmy(per.last)}`, W - mx, 15 + addr.length * 4.6 + 1.5, { align: 'right' });
    doc.setTextColor(0).setLineWidth(0.5).line(mx, 33, W - mx, 33);
  };
  const wageOf = list => { const w = [...new Set(list.map(e => e.wageCents || 0))]; return w.length > 1 ? 'versch.' : L.formatAmount(w[0] || 0, 100, 2); };
  const monthName = m => L.MONTH_NAMES[m.month - 1] + (season ? ` ${m.year}` : '');
  const inMonth = m => entries.filter(e => L.parseDate(e.date).month === m.month && L.parseDate(e.date).year === m.year);

  // ---------- Seite 1: Überblick ----------
  header();
  const kpis = [['Einsätze', String(entries.length)], ['Arbeitsstunden', `${L.decimalHours(totals.minutes)} h`], ['Vergütung', L.euro(totals.pay)],
    ...(travel ? [['Gefahrene Kilometer', `${L.kmText(totals.km)} km`], ['Fahrtkosten', L.euro(totals.travel)]] : []), ['Gesamtverdienst', L.euro(total)]];
  const gap = 4, bw = Math.min(42, (W - 2 * mx - gap * (kpis.length - 1)) / kpis.length);
  kpis.forEach(([k, v], i) => {
    const x = mx + i * (bw + gap);
    doc.setLineWidth(i === kpis.length - 1 ? 0.6 : 0.25).roundedRect(x, 39, bw, 17, 2, 2);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100).text(k, x + 3.5, 44.5);
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(0).text(v, x + 3.5, 52.5);
  });
  let y = 66;
  doc.setFont('helvetica', 'bold').setFontSize(11).text('Monatsübersicht', mx, y); y += 3;
  const mcols = travel
    ? [['Monat', 34, 'left'], ['Einsätze', 16, 'right'], ['€/h', 16, 'right'], ['Stunden', 18, 'right'], ['Vergütung', 24, 'right'], ['km', 16, 'right'], ['Fahrtkosten', 22, 'right'], ['Gesamt', 26, 'right']]
    : [['Monat', 50, 'left'], ['Einsätze', 22, 'right'], ['€/h', 20, 'right'], ['Stunden', 26, 'right'], ['Vergütung', 36, 'right']];
  const mw = mcols.reduce((s, c) => s + c[1], 0);
  const mrow = (vals, { bold = false, color = 0, size = 9, h = 5.6, rule = 0.15 } = {}) => {
    let x = mx; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
    mcols.forEach(([, w, a], i) => { cellText(doc, vals[i], x, w, y + h - 1.6, a); x += w; });
    y += h; doc.setTextColor(0);
    if (rule) doc.setLineWidth(rule).setDrawColor(rule > 0.3 ? 0 : 200).line(mx, y, mx + mw, y).setDrawColor(0);
  };
  mrow(mcols.map(c => c[0]), { color: 90, size: 8.3, h: 6.2, rule: 0.4 });
  for (const m of per.months) {
    const list = inMonth(m);
    mrow(list.length ? [monthName(m), String(list.length), wageOf(list), L.decimalHours(sum(list, 'minutes')), L.euro(sum(list, 'pay')),
      ...(travel ? [sum(list, 'kmTenths') ? L.kmText(sum(list, 'kmTenths')) : '–', sum(list, 'travel') ? L.euro(sum(list, 'travel')) : '–', L.euro(sum(list, 'pay') + sum(list, 'travel'))] : [])]
      : [monthName(m), ...mcols.slice(1).map(() => '–')], { color: list.length ? 0 : 150 });
  }
  y -= 0; doc.setLineWidth(0.4).line(mx, y, mx + mw, y);
  mrow([per.name, String(entries.length), '', L.decimalHours(totals.minutes), L.euro(totals.pay), ...(travel ? [L.kmText(totals.km), L.euro(totals.travel), L.euro(total)] : [])], { bold: true, h: 6.4, rule: 0 });
  const monthsEnd = y;

  // Aufschlüsselung rechts: Gesamtverdienst, davon ab/dazu, Auszuzahlen
  const acct = d.account || null, specials = d.specials || [], money = acct?.money || [];
  const po = acct || L.payout(total, specials);
  const count = k => money.filter(x => x.kind === k).length;
  const lines = [['Gesamtverdienst', L.euro(total), 'first']];
  if (acct?.carry) lines.push([acct.carryText, L.signedEuro(acct.carry)]);
  if (po.deducted) lines.push([`Sonderleistungen (${specials.length}×)`, `- ${L.euro(po.deducted)}`]);
  if (acct?.received) lines.push([`Geld erhalten (${count('received')}×)`, `- ${L.euro(acct.received)}`]);
  if (acct?.advanced) lines.push([`Auslagen (${count('advance')}×)`, `+ ${L.euro(acct.advanced)}`]);
  if (acct?.corrected) lines.push([`Korrekturen (${count('correction')}×)`, L.signedEuro(acct.corrected)]);
  lines.push([po.due < 0 ? 'Noch zurückzuzahlen' : 'Noch auszuzahlen', L.euro(Math.abs(po.due)), true]);
  const bx = mx + mw + 12, bw2 = W - mx - bx;
  doc.setFont('helvetica', 'bold').setFontSize(11).text('Aufschlüsselung', bx, 66);
  lines.forEach(([l, v, strong], i) => {
    const yy = 75 + i * 7 + (strong === true ? 2.5 : 0);
    if (strong === true) { // der Wert, auf den es ankommt: eingerahmt und größer
      doc.setFillColor(242, 242, 242).setLineWidth(0.8).roundedRect(bx - 2, yy - 6.4, bw2 + 4, 10, 1.6, 1.6, 'FD');
      doc.setFont('helvetica', 'bold').setFontSize(11.5);
    } else doc.setFont('helvetica', strong ? 'bold' : 'normal').setFontSize(9.5);
    cellText(doc, l, bx, bw2 - 30, yy, 'left', 0);
    cellText(doc, v, bx + bw2 - 30, 30, yy, 'right', 0);
  });
  const refY = 75 + lines.length * 7 + 5;
  const hasLedger = acct && (specials.length || money.length || acct.carry);

  // Notizen und Erläuterungen unter der Monatsübersicht
  const yn = L.yearNotes(d.employer, d.year);
  const own = [yn.general ? `Notiz: ${yn.general}` : '', ...Object.entries(yn.months).map(([m, t]) => `${L.MONTH_NAMES[m - 1]}: ${t}`)].filter(Boolean);
  const explain = [travel ? 'Fahrtkosten = gefahrene Kilometer × Kilometersatz des jeweiligen Monats.' : '',
    hasLedger ? 'Ein Rest (auch ein Minus) wird ins nächste Jahr übertragen.' : '', ...noteLines(texts.notes)].filter(Boolean);
  y = monthsEnd + 7;
  own.forEach(t => { y = paragraph(doc, t, y, W, mx, { size: 9.5, lh: 4.6, limit: H - 20 }); });
  explain.forEach(t => { y = paragraph(doc, t, y, W, mx, { size: 8.3, lh: 4, color: 100, limit: H - 20 }); });

  // ---------- Alle Einsätze, nach Monaten ----------
  doc.addPage(); header();
  const listPage = doc.getCurrentPageInfo().pageNumber; // Einsätze direkt nach dem Überblick
  const cols = travel
    ? [['Datum', 20, 'left', 'date'], ['Tätigkeit / Bemerkung', 58, 'left', 'note'], ['Zeit', 22, 'center', 'time'], ['Std.', 13, 'right', 'hours'], ['€/h', 14, 'right', 'wage'],
      ['Vergütung', 22, 'right', 'pay'], ['Fahrtstrecke', 46, 'left', 'route'], ['km', 12, 'right', 'km'], ['€/km', 12, 'right', 'rate'], ['Fahrtkosten', 21, 'right', 'travel'], ['Gesamt', 25, 'right', 'total']]
    : [['Datum', 24, 'left', 'date'], ['Tätigkeit / Bemerkung', 118, 'left', 'note'], ['Zeit', 28, 'center', 'time'], ['Pause', 18, 'right', 'pause'], ['Std.', 22, 'right', 'hours'],
      ['€/h', 22, 'right', 'wage'], ['Vergütung', 34, 'right', 'pay']];
  const tw = cols.reduce((s, c) => s + c[1], 0);
  y = 41;
  doc.setFont('helvetica', 'bold').setFontSize(11).text('Alle Einsätze', mx, y); y += 2.5;
  const headRow = () => {
    let x = mx; doc.setFont('helvetica', 'bold').setFontSize(8.3).setTextColor(90);
    cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.4, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.4, mx + tw, y + 6.4); y += 6.4;
  };
  const newPage = () => { doc.addPage(); header(); y = 40; headRow(); };
  headRow();
  for (const m of per.months) {
    const list = inMonth(m);
    if (!list.length) continue;
    if (y + 7 + 6 > H - 16) newPage();
    // Monatsband: Name links, Summen rechts
    doc.setFillColor(238, 240, 244).rect(mx, y, tw, 6.6, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(9.2).text(`${monthName(m)} ${season ? '' : per.label}`.trim(), mx + 1.6, y + 4.6);
    doc.setFont('helvetica', 'normal').setFontSize(8.6).setTextColor(60)
      .text(`${list.length} ${list.length === 1 ? 'Einsatz' : 'Einsätze'} · ${L.decimalHours(sum(list, 'minutes'))} h · ${L.euro(sum(list, 'pay') + sum(list, 'travel'))}`, mx + tw - 1.6, y + 4.6, { align: 'right' });
    doc.setTextColor(0); y += 6.6;
    doc.setLineWidth(0.12).setDrawColor(205).line(mx, y, mx + tw, y).setDrawColor(0); // Zeilenlinie: auch für „Text bearbeiten“ (Zellen finden)
    for (const e of list) {
      doc.setFont('helvetica', 'normal').setFontSize(8.8);
      const noteCol = cols.find(c => c[3] === 'note'), routeCol = cols.find(c => c[3] === 'route');
      const notesL = doc.splitTextToSize(e.note || '', noteCol[1] - 3.2);
      const routeL = routeCol ? doc.splitTextToSize(L.routeText(e.route) || '–', routeCol[1] - 3.2) : [];
      const rh = 2.8 + Math.max(1, notesL.length, routeL.length) * 3.9;
      if (y + rh > H - 16) newPage();
      const p = L.parseDate(e.date);
      const vals = { date: `${L.WEEKDAYS_SHORT[p.weekday]} ${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.`, time: `${L.shortTime(e.start)}–${L.shortTime(e.end)}`,
        hours: L.decimalHours(e.minutes), wage: L.formatAmount(e.wageCents || 0, 100, 2), pay: L.euro(e.pay), pause: e.breakMinutes ? `${e.breakMinutes} min` : '–',
        km: e.kmTenths ? L.kmText(e.kmTenths) : '–', rate: e.kmTenths ? L.formatAmount(e.route?.rateMillis || 0, 1000, 2) : '–', travel: e.travel ? L.euro(e.travel) : '–', total: L.euro(e.pay + e.travel) };
      if (d.previewMarks && e.marked) fillRow(doc, mx, y, tw, rh, [[200, 240, 205]]); // markiert: nur in der Vorschau grün
      let x = mx;
      for (const [, w, a, k] of cols) {
        doc.setFont('helvetica', k === 'wage' && e.ownWage ? 'bold' : 'normal').setFontSize(8.8);
        if (k === 'note' || k === 'route') (k === 'note' ? notesL : routeL).forEach((t, i) => doc.text(t, x + 1.6, y + 4.3 + i * 3.9));
        else cellText(doc, vals[k], x, w, y + 4.3, a);
        x += w;
      }
      y += rh; doc.setLineWidth(0.12).setDrawColor(205).line(mx, y, mx + tw, y).setDrawColor(0);
    }
  }
  if (y + 8 > H - 16) newPage();
  doc.setLineWidth(0.4).line(mx, y, mx + tw, y);
  const tot = { date: 'Summe', hours: L.decimalHours(totals.minutes), pay: L.euro(totals.pay), km: L.kmText(totals.km), travel: L.euro(totals.travel), total: L.euro(total) };
  let x = mx; doc.setFont('helvetica', 'bold').setFontSize(9);
  cols.forEach(([, w, a, k]) => { if (tot[k]) cellText(doc, tot[k], x, w, y + 5, a); x += w; });
  y += 9;
  if (entries.some(e => e.ownWage)) { doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(100).text('Fett gedruckter Stundenlohn: für diesen Einsatz vereinbart.', mx, y); doc.setTextColor(0); y += 5; }

  // ---------- Verrechnung, darunter die Unterschriften (Arbeitgeber links, Mitarbeiter rechts) ----------
  let ledgerPage = null;
  if (hasLedger) { doc.addPage(); header(); ledgerPage = ledgerTable(doc, acct, total, 44, W, H, mx, header); y = doc.__ledgerEnd; }
  if (y > H - 36) { doc.addPage(); header(); }
  signatures(doc, mx, W - mx, H - 26, d, 11, true);

  // Verweise auf Seite 1
  const last = doc.getCurrentPageInfo().pageNumber;
  doc.setPage(1);
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90);
  doc.text([...(po.due < 0 ? ['Der Mitarbeiter hat mehr erhalten als verdient.'] : []), `Alle Einsätze mit Stundenlohn: ab Seite ${listPage}`,
    ...(ledgerPage ? [`Einzelheiten zur Verrechnung: Seite ${ledgerPage}`] : [])], bx, refY);
  doc.setTextColor(0); doc.setPage(last);
  footer(doc, `${d.employer.name} · ${title}`);
  return doc;
}
