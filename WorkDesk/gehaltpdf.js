// PDF für die Abrechnungsart „Gehalt“: Seite 2 der Monatsabrechnung (Stundenlohn des Monats und Verlauf) und die Jahresübersicht.
import * as L from './logic.js';
import * as G from './gehalt.js';
import { otHeader, otSection, flowTable, frameClose, remarkBox, signatures, resetFrame } from './reports.js';

const dm = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const W = 210, mx = 18;
const daysText = n => (n ? ` (an ${n} ${n === 1 ? 'Tag' : 'Tagen'})` : '');
const foot = (doc, text) => doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(text, 14, 290).setTextColor(0);

/** Monatstabelle im Verlauf bzw. in der Jahresübersicht: Monat, Stunden, Gehalt, Extras, Summe, €/h. */
function monthRows(months, total, label) {
  const rows = months.map(m => ({ cells: [L.MONTH_NAMES[m.month - 1], m.minutes ? L.hours(m.minutes) : '–', m.salaryCents ? L.euro(m.salaryCents) : '–',
    m.extraCents ? `+${L.euro(m.extraCents)}` : '–', L.euro(m.totalCents), G.fmtPerHour(m.perHour)], muted: !m.minutes && !m.totalCents }));
  rows.push({ cells: [label, L.hours(total.minutes), L.euro(total.salaryCents), total.extraCents ? `+${L.euro(total.extraCents)}` : '–', L.euro(total.totalCents), G.fmtPerHour(total.perHour)],
    bold: true, fill: [226, 226, 226], rule: 0.5 });
  return rows;
}
const MONTH_COLS = [['Monat', 30, 'left'], ['Stunden', 26, 'right'], ['Gehalt', 29, 'right'], ['Extras', 27, 'right'], ['Summe', 30, 'right'], ['Ø €/h', 28, 'right']];
const sumOf = list => {
  const t = k => list.reduce((s, m) => s + m[k], 0);
  return { minutes: t('minutes'), salaryCents: t('salaryCents'), extraCents: t('extraCents'), totalCents: t('totalCents'), perHour: G.perHourCents(t('totalCents'), t('minutes')) };
};

/** Seite 2 der Monatsabrechnung: was du bekommen hast, geteilt durch die Stunden = Stundenlohn; darunter der Verlauf im Jahr. */
export function addSalaryPage(doc, d) {
  resetFrame();
  const s = d.salary, monthName = L.MONTH_NAMES[d.month - 1];
  doc.addPage('a4', 'portrait');
  const dy = otHeader(doc, d, 'Gehalt – Übersicht', `${d.employer.name}${d.person ? ' · ' + d.person : ''}${d.preview ? ' · Zwischenstand, noch nicht abgerechnet' : ''}`,
    [['Gehalt', L.euro(s.salaryCents)], ['Stundenlohn', G.fmtPerHour(s.perHour)]]);
  let y = otSection(doc, `Stundenlohn ${monthName}`, 33 + dy, 0, true);
  const rows = [
    { cells: ['', `Gearbeitet im ${monthName}${daysText(s.days)}`, L.hours(s.minutes)] },
    { cells: ['', 'Gehalt', L.euro(s.salaryCents)] },
    ...s.extras.map(x => ({ cells: [dm(x.date), `Extra: ${x.note || 'ohne Notiz'}`, `+${L.euro(x.amountCents)}`] })),
    ...(s.extras.length ? [{ cells: ['', 'Zusammen bekommen', L.euro(s.totalCents)], bold: true }] : []),
    { cells: ['', s.minutes ? `Stundenlohn (${L.euro(s.totalCents)} ÷ ${L.decimalHours(s.minutes)} h)` : 'Stundenlohn (keine Stunden in diesem Monat)', G.fmtPerHour(s.perHour)],
      bold: true, fill: [226, 226, 226], rule: 0.5 },
  ];
  y = flowTable(doc, [['Datum', 20, 'left'], ['', 116, 'left'], ['Betrag', 38, 'right']], rows, y, { cont: `Stundenlohn ${monthName}` }) + 4.5;
  y = frameClose(doc, y);

  const hist = (d.salaryHistory?.months || []).filter(m => m.minutes || m.totalCents);
  if (hist.length) {
    y = otSection(doc, `Verlauf ${d.salaryHistory.per.label}`, y, 24 + hist.length * 6.6);
    y = flowTable(doc, MONTH_COLS, monthRows(hist, sumOf(hist), 'Bisher'), y, { cont: 'Verlauf' }) + 4.5;
    y = frameClose(doc, y);
  }
  if (s.remark) remarkBox(doc, s.remark, y, W, mx);
  signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false });
  foot(doc, `${d.employer.name} · Gehalt – Übersicht ${monthName} ${d.year}`);
}

/** Jahres- bzw. Saisonübersicht: alle Monate mit Stunden, Gehalt, Extras und Stundenlohn, darunter alle Extras. */
export function salaryYearPDF(jsPDF, d) {
  resetFrame();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const y0 = d.salary, per = y0.per;
  doc.setFont('helvetica', 'bold').setFontSize(20).setTextColor(0).text(`${per.word}übersicht`, mx, 22).text(per.label, mx, 30.5);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(`${d.employer.name}${d.person ? ' · ' + d.person : ''}`, mx, 37.5);
  [['Bekommen', L.euro(y0.totalCents)], ['Gearbeitet', L.hours(y0.minutes)], ['Ø Stundenlohn', G.fmtPerHour(y0.perHour)]].forEach(([k, v], i) => {
    doc.setFontSize(8.5).setTextColor(110).text(k, W - mx - 62, 17 + i * 6);
    doc.setFontSize(10).setTextColor(0).text(v, W - mx, 17 + i * 6, { align: 'right' });
  });
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 42.5, W - mx, 42.5);
  let y = otSection(doc, 'Monate', 41.5, 0, true);
  y = flowTable(doc, MONTH_COLS, monthRows(y0.months, y0, per.label), y, { cont: 'Monate' }) + 4.5;
  y = frameClose(doc, y);
  const extras = y0.months.flatMap(m => m.extras);
  if (extras.length) {
    y = otSection(doc, 'Extras', y, 24 + extras.length * 6.6);
    y = flowTable(doc, [['Datum', 24, 'left'], ['Notiz', 112, 'left'], ['Betrag', 38, 'right']],
      [...extras.map(x => ({ cells: [`${dm(x.date)}${x.date.slice(2, 4)}`, x.note || '', L.euro(x.amountCents)] })), { cells: ['', 'Summe', L.euro(y0.extraCents)], bold: true, rule: 0.5 }], y, { cont: 'Extras' }) + 4.5;
    y = frameClose(doc, y);
  }
  doc.setFont('helvetica', 'normal').setFontSize(7.8).setTextColor(110)
    .text(doc.splitTextToSize('Stundenlohn = alles, was du bekommen hast (Gehalt und Extras), geteilt durch die gearbeiteten Stunden. Monate ohne Stunden zählen beim Ø mit ihrem Geld.', W - 2 * mx), mx, Math.min(y + 6, 280));
  foot(doc, `${d.employer.name} · ${per.word}übersicht ${per.label}`);
  return doc;
}
