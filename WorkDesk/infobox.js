// Info-Kasten „Sonderleistungen und Auslagen“ (Monatsblätter und Jahresbericht): eingerahmt, Stunden ohne Minus,
// eigene Notiz kursiv, Hinweise der App grau; bleibt zusammen oder läuft mit „(Fortsetzung)“ weiter.
import * as L from './logic.js';

const hm = L.hours;

/** Höhe einer Zeile der Info-Box (Posten mit Umbruch, eigene Notiz kursiv, Hinweis der App grau, Eurobetrag unter den Stunden). */
function boxRowLayout(doc, cols, r) {
  const pw = cols[1][1] - 3.2;
  doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(9);
  const lines = r.span ? [] : doc.splitTextToSize(String(r.cells[1] || ''), pw);
  doc.setFont('helvetica', 'italic').setFontSize(8.4);
  const notes = r.note ? doc.splitTextToSize(`„${r.note}“`, pw) : [];
  doc.setFont('helvetica', 'normal').setFontSize(7.6);
  const infos = r.info ? doc.splitTextToSize(r.info, pw) : [];
  const h = Math.max(6.2 + Math.max(0, lines.length - 1) * 3.9 + notes.length * 3.7 + infos.length * 3.3, r.under ? 9.8 : 0);
  return { lines, notes, infos, h };
}
const boxHeadH = cols => (cols.some(c => c[0].includes('\n')) ? 9.6 : 6.5);

/** Neue Seite im Kasten: Rahmen der alten Seite abschließen, oben Titel „(Fortsetzung)“. Gibt y zurück. */
function boxBreak(doc, x, y, segs, title) {
  segs.at(-1).y1 = y + 2; doc.addPage('a4', 'portrait'); y = 14; segs.push({ page: doc.getNumberOfPages(), y0: y });
  doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(0).text(`${title} (Fortsetzung)`, x, y + 6.5);
  return y + 8.5;
}
/** Tabelle in der Info-Box; bei Seitenwechsel Kopfzeile neu. Merkt sich je Seite den Bereich für den Rahmen (segs). */
function boxTable(doc, x, y, cols, rows, limit, segs, title = '') {
  const tw = cols.reduce((a, c) => a + c[1], 0);
  const head = () => {
    const hh = boxHeadH(cols);
    let cx = x;
    doc.setFont('helvetica', 'bold').setFontSize(8.3).setTextColor(90);
    for (const [t, w, al] of cols) {
      const ls = t.split('\n'), top = y + hh - 2 - (ls.length - 1) * 3.4;
      ls.forEach((l, k) => doc.text(l, al === 'right' ? cx + w - 1.6 : cx + 1.6, top + k * 3.4, { align: al === 'right' ? 'right' : 'left' }));
      cx += w;
    }
    y += hh;
    doc.setTextColor(0).setDrawColor(0).setLineWidth(0.4).line(x, y, x + tw, y);
  };
  head();
  for (const r of rows) {
    const { lines, notes, infos, h } = boxRowLayout(doc, cols, r);
    if (y + h > limit) { y = boxBreak(doc, x, y, segs, title); head(); } // Seitenwechsel nur zwischen zwei Posten
    const b = y + 4.3;
    if (r.span) { doc.setFont('helvetica', 'bold').setFontSize(8.6).setTextColor(110).text(String(r.span), x + 1.6, b); }
    else {
      let cx = x;
      cols.forEach(([, w, al], i) => {
        doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(9).setTextColor(0);
        if (i === 1) lines.forEach((t, k) => doc.text(t, cx + 1.6, b + k * 3.9));
        else if (r.cells[i]) doc.text(String(r.cells[i]), al === 'right' ? cx + w - 1.6 : cx + 1.6, b, { align: al === 'right' ? 'right' : 'left' });
        cx += w;
      });
      if (r.under) { // Eurobetrag in Klammern unter den Stunden
        let ux = x; for (let i = 0; i < r.under.col; i++) ux += cols[i][1];
        doc.setFont('helvetica', 'normal').setFontSize(8.2).setTextColor(70).text(r.under.text, ux + cols[r.under.col][1] - 1.6, b + 3.9, { align: 'right' });
      }
      let sy = b + Math.max(0, lines.length - 1) * 3.9 + 3.8;
      const px = x + cols[0][1] + 1.6;
      // eigene Notiz: kursiv, dunkel, in Anführungszeichen – hebt sich von den grauen Hinweisen der App ab
      if (notes.length) { doc.setFont('helvetica', 'italic').setFontSize(8.4).setTextColor(25); notes.forEach(t => { doc.text(t, px, sy); sy += 3.7; }); }
      if (infos.length) { doc.setFont('helvetica', 'normal').setFontSize(7.6).setTextColor(125); infos.forEach(t => { doc.text(t, px, sy - 0.2); sy += 3.3; }); }
    }
    doc.setTextColor(0);
    y += h;
    doc.setDrawColor(200).setLineWidth(0.15).line(x, y, x + tw, y).setDrawColor(0);
  }
  return y;
}

/**
 * „Zur Info: Sonderleistungen und Auslagen“ – eingerahmt, damit es nicht wie ein zweites Konto aussieht.
 * Zahlen aus Sicht „noch abzuarbeiten“ (ohne Minus): Stunden (Betrag), offen am Anfang, abgearbeitet im Zeitraum, noch offen.
 * Eigene Notiz kursiv, Hinweise der App klein und grau. Monatsblatt: alles nach Datum. Jahresbericht (split): Abgeschlossen / Noch offen.
 * rows: Sonderleistungen mit Stand ({ special, total, remaining, doneDate, openBefore, conv }), advances: Auslagen. Gibt das neue y zurück.
 */
export function specialsBlock(doc, rows, advances, y, W, mx, { title = 'Zur Info: Sonderleistungen und Auslagen', sub = 'Diese Stunden sind im Kontoauszug oben schon enthalten – sie werden nicht noch einmal abgezogen.',
  end = '', limit = 258, split = false, first = '', last = '9999', wageNow = 0, startLabel = '', doneLabel = '', wide = false } = {}) {
  if (!rows.length && !advances.length) return y;
  const yearOf = first.slice(0, 4);
  const day = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${yearOf && iso.slice(0, 4) !== yearOf ? iso.slice(2, 4) : ''}`;
  const pos = m => (m ? hm(m) : '–');
  const older = r => r && first && r.special.date < first && r.openBefore != null;
  const inScope = c => c.date >= first && c.date <= last;
  const convDelta = r => (r.conv || []).filter(inScope).reduce((a, c) => a + c.from - c.to, 0);
  // Preis nachträglich korrigiert (fixes): used = so viel weniger (minus: mehr) abzuarbeiten, der Rest wurde wieder gutgeschrieben
  const fixes = r => r.fixes || [], fixUsed = r => fixes(r).filter(inScope).reduce((a, f) => a + f.used, 0);
  const original = r => r.total + fixes(r).reduce((a, f) => a + f.minutes, 0);
  const done = r => (older(r) ? r.openBefore : original(r)) - convDelta(r) - fixUsed(r) - r.remaining; // im Zeitraum abgearbeitet
  const fixInfo = r => { let prev = r.special.amountCents; return fixes(r).map(f => { const from = prev; prev = f.cents ?? prev; return inScope(f) ? `Preis am ${day(f.date)} korrigiert: ${L.euro(from)} auf ${L.euro(prev)} – `
    + (f.minutes < 0 ? `${hm(-f.minutes)} mehr abzuarbeiten` : [f.used ? `${hm(f.used)} weniger abzuarbeiten` : 'war schon abgearbeitet', f.minutes > f.used ? `${hm(f.minutes - f.used)} wieder gutgeschrieben` : ''].filter(Boolean).join(', ')) : ''; }).filter(Boolean); };
  const wageInfo = x => (wageNow && x.wageCents && x.wageCents !== wageNow ? `umgerechnet zu ${L.euro(x.wageCents)}/h` : ''); // ohne wageNow (Lohnwechsel im Jahr): steht in der Spalte €/h
  const convInfo = r => (r.conv || []).filter(inScope).map(c => `neuer Stundenlohn ab ${day(c.date)}: offen ${hm(c.from)} = ${hm(c.to)} (gleicher Geldwert)`);
  const spRow = r => ({ cells: [day(r.special.date), `Sonderleistung: ${r.special.description}`, hm(r.total), older(r) ? pos(r.openBefore) : '', done(r) ? `-${hm(done(r))}` : '', pos(r.remaining)],
    under: { col: 2, text: `(${L.euro(fixes(r).at(-1)?.cents ?? r.special.amountCents)})` }, note: r.special.note,
    info: [wageInfo(r.special), ...convInfo(r), ...fixInfo(r), !r.remaining && r.doneDate ? `abgearbeitet am ${day(r.doneDate)}` : ''].filter(Boolean).join(' · ') });
  const advRow = x => ({ cells: [day(x.date), `Auslage: ${x.description}`, hm(-x.minutes), '', '', '–'], under: { col: 2, text: `(${L.euro(x.amountCents)})` }, note: x.note,
    info: [wageInfo(x), 'vom Mitarbeiter vorgestreckt, sofort gutgeschrieben'].filter(Boolean).join(' · ') });
  // wide (Überstundenblätter): Inhalt so breit wie die anderen Tabellen, Rahmen 4 mm außen – wie die übrigen Abschnitte
  const tw = W - 2 * mx, iw = wide ? tw : tw - 8, x0 = wide ? mx : mx + 4;
  const cols = [['Datum', 15, 'left'], ['Posten', iw - 15 - 22 - 3 * 21, 'left'], ['Stunden\n(Betrag)', 22, 'right'],
    [`offen\n${startLabel}`, 21, 'right'], [`abgearb.\n${doneLabel}`, 21, 'right'], ['noch\noffen', 21, 'right']];
  const openSum = rows.reduce((a, r) => a + r.remaining, 0);
  const sumRow = label => ({ cells: ['', label, '', '', '', pos(openSum)], bold: true });
  const tables = [];
  if (split) { // Jahresbericht: erst alles Abgeschlossene (Sonderleistungen, dann Auslagen), dann die offenen mit Summe
    const group = (label, list) => (list.length ? [{ cells: [], span: label }, ...list] : []);
    const doneRows = [...group('Sonderleistungen', rows.filter(r => !r.remaining).map(spRow)), ...group('Auslagen', advances.map(advRow))];
    if (doneRows.length) tables.push({ head: 'Abgeschlossen', rows: [...doneRows, { cells: ['', 'Alle abgeschlossen und verrechnet', '', '', '', '–'], bold: true }] });
    const open = rows.filter(r => r.remaining);
    tables.push({ head: 'Noch offen', rows: open.length ? [...open.map(spRow), sumRow(`Noch abzuarbeiten${end}`)] : [{ cells: ['', 'Keine offenen Sonderleistungen', '', '', '', '–'], bold: true }] });
  } else { // Monatsblatt: alles nach Datum, Sonderleistungen und Auslagen gemischt
    const items = [...rows.map(r => ({ date: r.special.date, row: spRow(r) })), ...advances.map(a => ({ date: a.date, row: advRow(a) }))].sort((a, b) => a.date.localeCompare(b.date));
    tables.push({ head: '', rows: [...items.map(i => i.row), ...(rows.length ? [sumRow(openSum ? 'Noch abzuarbeiten' : 'Alles abgearbeitet')] : [])] });
  }
  // ganzer Kasten zusammen: passt er nicht mehr, auf neuer Seite beginnen (sehr lange Listen laufen danach mit Kopfzeile weiter)
  const need = 8 + 13.5 + tables.reduce((a, t) => a + (t.head ? 7 : 0) + boxHeadH(cols) + t.rows.reduce((b, r) => b + boxRowLayout(doc, cols, r).h, 0), 0) + 3;
  // Passt er auf eine Seite, bleibt er zusammen (sonst komplett auf die nächste Seite, mit Verweis hier).
  // Ist er sowieso länger als eine Seite, beginnt er gleich hier (wenn noch etwas Platz ist) und läuft mit „(Fortsetzung)“ weiter.
  const fitsOnePage = need <= limit - 14;
  if ((fitsOnePage ? y + need > limit : y + 60 > limit) && y > 60) { // passt nicht mehr: Verweis an dieser Stelle, Kasten auf der nächsten Seite
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90).text(`${title.replace(/^Zur Info: /, '')}: siehe nächste Seite.`, mx, y + 8);
    doc.setTextColor(0); doc.addPage('a4', 'portrait'); y = 6;
  }
  y += wide ? 4.5 : 8; // wide: gleicher Abstand wie zwischen den übrigen Rahmen
  const segs = [{ page: doc.getNumberOfPages(), y0: y }];
  doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(0).text(title, x0, y + 7);
  doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(90).text(sub, x0, y + 11.8);
  doc.setTextColor(0);
  y += 13.5;
  for (const t of tables) {
    // Zwischenüberschrift und Kopfzeile nie allein unten auf der Seite: mindestens der erste Posten muss mit
    if (y + (t.head ? 6.5 : 0) + boxHeadH(cols) + boxRowLayout(doc, cols, t.rows[0]).h > limit) y = boxBreak(doc, x0, y, segs, title);
    if (t.head) { y += 5.5; doc.setFont('helvetica', 'bold').setFontSize(9.2).setTextColor(60).text(t.head, x0, y); doc.setTextColor(0); y += 1; }
    y = boxTable(doc, x0, y, cols, t.rows, limit, segs, title);
  }
  y += 3;
  segs.at(-1).y1 = y;
  const now = doc.getNumberOfPages();
  for (const g of segs) { doc.setPage(g.page); doc.setDrawColor(150).setLineWidth(0.35).roundedRect(wide ? mx - 4 : mx, g.y0, wide ? tw + 8 : tw, g.y1 - g.y0, 2, 2, 'S').setDrawColor(0); }
  doc.setPage(now);
  return y;
}
/** Kurze Erklärung im Jahresbericht – nur für das, was vorkommt. */
export const defsFor = (sp, adv) => [sp ? 'Sonderleistung = Sachleistung vom Arbeitgeber erhalten.' : '', adv ? 'Auslage = vom Mitarbeiter vorgestreckt.' : ''].filter(Boolean);
