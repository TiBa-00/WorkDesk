// Jahresübersicht für Arbeitgeber mit Überstundenkonto (Monatsübersicht, Konto, Sonderleistungen, Auslagen).
// Eigene Datei, damit reports.js unter der Upload-Grenze bleibt; die Hilfsfunktionen kommen aus reports.js.
import * as L from './logic.js';
import { cellText, fillRow, fit, footer, ledgerTable, noteLines, paragraph, signatures } from './reports.js';
import { specialsBlock, defsFor } from './infobox.js';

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
  // Stundenlohn: gleich im ganzen Jahr → einmal oben rechts; sonst eigene Spalte je Monat
  const perMonth = s.wages.length > 1;
  if (!perMonth && s.wages.length) doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90).text(`Stundenlohn ${L.euro(s.wages[0])}`, W - mx, 29, { align: 'right' });
  doc.setTextColor(0);
  // Ausgezahlt = nur abgerechnete Stunden; Sonderleistungen (−) und Auslagen (+) eigene Spalte, in den Überstunden schon verrechnet
  // Überstunden = Zu-/Abgang im Monat, Stand = Überstundenkonto am Monatsende (mit Übertrag aus dem Vorjahr)
  const cols = [['Monat', 24, 'left'], ...(perMonth ? [['€/h', 12, 'right']] : []), ['Gearbeitet', 18.5, 'right'], ['Ausgezahlt', 18.5, 'right'], ['Sond./Ausl.', 18.5, 'right'], ['Überstunden\nZu-/Abgang', 20.5, 'right'], ['Stand', 19, 'right']];
  cols.push(['Bemerkung', W - 2 * mx - cols.reduce((a, c) => a + c[1], 0), 'left']);
  const noteW = cols.at(-1)[1];
  let y = 65, x = mx;
  const head = () => {
    x = mx;
    const hh = 9.6; // zweizeilig: „Überstunden / Zu-/Abgang“
    doc.setFillColor(235, 235, 235).rect(mx, y, W - 2 * mx, hh, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(7.8).setTextColor(70); // klein genug, dass alle Spaltenköpfe ganz passen
    cols.forEach(([c, w, a]) => { const ls = c.split('\n'); ls.forEach((l, k) => cellText(doc, l, x, w, y + hh - 2.4 - (ls.length - 1 - k) * 3.3, a)); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + hh, W - mx, y + hh);
    y += hh;
  };
  const line = () => { doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0); };
  // Umrechnung bei neuem Stundenlohn: eigene Zeile zwischen den Monaten (Konto und offene Sonderleistungen)
  const convRow = c => {
    const open = (d.yearSpecials || []).flatMap(r => (r.conv || []).filter(v => v.date === c.date).map(v => `${r.special.description} ${h(v.from)} h auf ${h(v.to)} h`));
    const ox = mx + cols.slice(0, cols.length - 3).reduce((a, c2) => a + c2[1], 0);
    const detail = `Überstundenkonto ${signed(c.before)} h zu ${L.euro(c.oldWage)} = ${signed(c.after)} h zu ${L.euro(c.newWage)} (gleicher Geldwert ${L.euro(L.payCents(Math.abs(c.before), c.oldWage))}${Math.abs(c.exact - c.after) > 1e-6 ? ', auf Viertelstunden gerundet' : ''}).${open.length ? ` Offene Sonderleistung${open.length > 1 ? 'en' : ''}: ${open.join(', ')}.` : ''}`;
    doc.setFont('helvetica', 'normal').setFontSize(8.3);
    const dl = doc.splitTextToSize(detail, W - 2 * mx - 3.2); // ganze Breite
    const rh = 7.4 + dl.length * 3.6;
    if (y + rh > 278) { doc.addPage(); y = 18; head(); }
    doc.setFillColor(236, 242, 252).rect(mx, y, W - 2 * mx, rh, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(8.8).setTextColor(20).text(`Neuer Stundenlohn ab ${dmy(c.date)}: ${L.euro(c.newWage)} statt ${L.euro(c.oldWage)}`, mx + 1.6, y + 4.8);
    doc.setFontSize(9.8).setTextColor(0);
    cellText(doc, signed(c.minutes), ox, cols.at(-3)[1], y + 4.8, 'right');
    cellText(doc, signed(c.balance), ox + cols.at(-3)[1], cols.at(-2)[1], y + 4.8, 'right');
    doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(40);
    dl.forEach((t2, k) => doc.text(t2, mx + 1.6, y + 8.6 + k * 3.6));
    doc.setTextColor(0);
    y += rh; line();
  };
  head();
  { // Übertrag aus dem Vorjahr: Startwert der Spalte „Stand“
    const rh = 7;
    doc.setFillColor(248, 248, 248).rect(mx, y, W - 2 * mx, rh, 'F');
    doc.setFont('helvetica', 'normal').setFontSize(9.2).setTextColor(60).text(`Übertrag aus ${per.prevLabel}`, mx + 1.6, y + 4.8);
    doc.setFont('helvetica', 'bold').setTextColor(0);
    cellText(doc, signed(s.carryIn), mx + cols.slice(0, -2).reduce((a, c) => a + c[1], 0), cols.at(-2)[1], y + 4.8, 'right');
    doc.setFont('helvetica', 'normal');
    y += rh; line();
  }
  for (const m of s.months) {
    for (const c of s.conversions.filter(v => v.date.slice(0, 7) === `${m.year}-${String(m.month).padStart(2, '0')}`)) convRow(c);
    doc.setFont('helvetica', 'normal').setFontSize(8.5);
    const noteL = m.note ? doc.splitTextToSize(m.note, noteW - 3.2) : [];
    const rh = Math.max(7.6, 7.6 + (noteL.length - 1) * 3.6);
    if (y + rh > 278) { doc.addPage(); y = 18; head(); }
    const base = y + 5.1;
    x = mx;
    const col = (v, k, color = 0) => { doc.setTextColor(color); cellText(doc, v, x, cols[k][1], base, cols[k][2]); x += cols[k][1]; };
    doc.setFont('helvetica', 'normal').setFontSize(9.8);
    const any = m.worked || m.closed, k0 = perMonth ? 1 : 0;
    col(L.MONTH_NAMES[m.month - 1] + (season ? ` ${String(m.year).slice(2)}` : ''), 0, any ? 0 : 150);
    if (perMonth) col(any && m.wage ? L.formatAmount(m.wage, 100, 2) : '–', 1, any ? 0 : 150);
    col(any ? h(m.worked) : '–', k0 + 1, any ? 0 : 150);
    col(m.paid !== null ? h(m.paid) : m.open ? 'offen' : '–', k0 + 2, m.paid !== null ? 0 : 150);
    col(m.sonder ? signed(m.sonder) : '–', k0 + 3, m.sonder ? 0 : 150);
    col(m.closed ? signed(m.overtime) + (m.open ? '*' : '') : m.open ? 'offen' : '–', k0 + 4, m.closed ? 0 : 150);
    col(m.balance !== null ? signed(m.balance) : '–', k0 + 5, m.balance !== null ? 0 : 150);
    doc.setTextColor(0).setFontSize(8.5);
    doc.__span?.(x, noteW, base);
    noteL.forEach((ln, k) => doc.text(ln, x + 1.6, base + k * 3.6));
    y += rh; line();
  }
  // Summe (Überstunden einschließlich Umrechnung, wie in den Zeilen)
  if (y + 30 > 278) { doc.addPage(); y = 18; }
  x = mx;
  doc.setLineWidth(0.6).setDrawColor(0).line(mx, y, W - mx, y); // dicker Strich über der Summe
  doc.setFont('helvetica', 'bold').setFontSize(10);
  const sumX = i => mx + cols.slice(0, i).reduce((a, c) => a + c[1], 0), k0 = perMonth ? 1 : 0, si = k0 + 5; // si: Spalte Stand
  // Endstand hervorheben: Feld hinterlegen (vor dem Text), dann fett und etwas größer
  doc.setFillColor(236, 242, 252).roundedRect(sumX(si) + 0.6, y + 0.6, cols[si][1] - 1.2, 12.2, 1.5, 1.5, 'F');
  ['Summe', ...(perMonth ? [''] : []), h(t.worked), h(t.paid), t.sonder ? signed(t.sonder) : '–', signed(t.overtime + s.conversion), '', ''].forEach((v, i) => { if (v) cellText(doc, v, sumX(i), cols[i][1], y + 5.4, cols[i][2]); });
  doc.setFontSize(11);
  cellText(doc, signed(s.endBalance), sumX(si), cols[si][1], y + 5.6, 'right');
  // darunter einmal der Geldwert je Spalte (in Klammern)
  const sonderCents = s.months.reduce((a, m) => a + m.advanceCents - m.specialCents, 0);
  const money = { [k0 + 1]: t.workedCents, [k0 + 2]: t.paidCents, [k0 + 3]: t.sonder ? sonderCents : null, [k0 + 4]: t.overtimeCents };
  const under = (i, c) => doc.text(`(${L.euro(c)})`, sumX(i) + cols[i][1] - 1.6, y + 10.4, { align: 'right' }); // ungekürzt, rechtsbündig
  doc.setFont('helvetica', 'normal').setFontSize(7.4).setTextColor(70);
  for (const [i, c] of Object.entries(money)) if (c !== null) under(+i, c);
  doc.setFont('helvetica', 'bold').setFontSize(7.8).setTextColor(0);
  if (carry.wage) under(si, carry.cents);
  doc.setFont('helvetica', 'normal');
  y += 13.4;
  doc.setLineWidth(0.2);

  // Erklärungen nur für das, was vorkommt
  const hasSp = s.months.some(m => m.specialMinutes), hasAdv = s.months.some(m => m.advanceMinutes);
  const notes = [
    s.generalNote ? `Notiz: ${s.generalNote}` : '',
    defsFor(hasSp, hasAdv).join(' '),
    s.months.some(m => m.ownWage) ? 'Tage mit anderem Stundenlohn sind wertgleich zum Monatslohn umgerechnet (siehe Bemerkung).' : '',
    s.months.some(m => m.open) ? `„offen“: noch nicht abgerechnet.${s.months.some(m => m.open && m.closed) ? ' *: nur schon gebuchte Sonderleistungen/Auslagen.' : ''}` : '',
    ...noteLines(texts.notes),
  ].filter(Boolean);
  y += 4;
  notes.forEach((line, i) => { // Notiz (falls vorhanden) zuerst und dunkler, alles vollständig, notfalls auf neuer Seite
    const big = i === 0 && !!s.generalNote;
    y = paragraph(doc, line, y, W, mx, { size: big ? 10 : 8.3, lh: big ? 4.8 : 4, color: big ? 0 : 100, limit: 278 });
    if (big) y += 3;
  });
  doc.setTextColor(0);
  // Sonderleistungen und Auslagen des Jahres in einem Block (miteinander verrechnet), Summe in Stunden, Rechnung je Posten
  const ys = d.yearSpecials || [], ya = d.yearAdvances || [];
  const prevEnd = (() => { const t = new Date(`${per.first}T12:00:00`); t.setDate(0); return L.dateKey(t); })();
  if (ys.length || ya.length) y = specialsBlock(doc, ys, ya, y - 2, W, mx, { title: `Zur Info: Sonderleistungen und Auslagen ${per.label}`, end: ` Ende ${per.label}`, limit: 256, split: true,
    sub: 'Diese Stunden sind in der Tabelle oben (Spalte Sond./Ausl.) schon enthalten – sie werden nicht noch einmal abgezogen.',
    first: per.first, last: per.last, wageNow: perMonth ? 0 : s.wages[0] || 0, startLabel: `${prevEnd.slice(8, 10)}.${prevEnd.slice(5, 7)}.${prevEnd.slice(2, 4)}`, doneLabel: per.label });
  if (y > 257) doc.addPage(); // Unterschriften nicht überdecken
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
