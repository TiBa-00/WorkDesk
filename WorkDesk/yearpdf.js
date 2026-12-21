// Jahresübersicht für Arbeitgeber mit Überstundenkonto (Monatsübersicht, Konto, Sonderleistungen, Auslagen).
// Eigene Datei, damit reports.js unter der Upload-Grenze bleibt; die Hilfsfunktionen kommen aus reports.js.
import * as L from './logic.js';
import { cellText, footer, noteLines, paragraph, signatures, signedHm } from './reports.js';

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

