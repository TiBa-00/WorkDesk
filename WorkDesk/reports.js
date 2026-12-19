// PDF-Vorlagen. Neutral und druckfreundlich: weiß, keine Farbflächen (Konzept 10.1).
import * as L from './logic.js';

const fmtWage = cents => (cents % 100 === 0 ? String(cents / 100) : L.formatAmount(cents, 100, 2)) + ' €/h';

function fit(doc, text, width) {
  let s = String(text || '');
  if (doc.getTextWidth(s) <= width) return s;
  while (s.length && doc.getTextWidth(s + '…') > width) s = s.slice(0, -1);
  return s + '…';
}

function cellText(doc, text, x, w, y, align, pad = 1.6) {
  doc.__span?.(x, w, y);
  const s = fit(doc, text, w - 2 * pad);
  if (align === 'right') doc.text(s, x + w - pad, y, { align: 'right' });
  else if (align === 'center') doc.text(s, x + w / 2, y, { align: 'center' });
  else doc.text(s, x + pad, y);
}

function footer(doc, label) {
  const pages = doc.getNumberOfPages();
  const { width, height } = doc.internal.pageSize;
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120);
    doc.text(label, 14, height - 7);
    doc.text(`Seite ${i} von ${pages}`, width - 14, height - 7, { align: 'right' });
    doc.setTextColor(0);
  }
}

const noteLines = notes => String(notes || '').split('\n').map(s => s.trim()).filter(Boolean);

/** Mehrere Einträge eines Tages zu einer Zeile zusammenfassen. */
/** Stunden je Stundenlohn (Zettel-Einträge + Überstundenverrechnung zum Monatslohn); Monatslohn zuerst. */
function wageGroups(d, allocMin = 0) {
  const g = new Map();
  const add = (w, m) => { if (m) g.set(w, (g.get(w) || 0) + m); };
  for (const e of d.entries) add(e.ownWage ? e.wageCents : d.wageCents, L.entryMinutes(e));
  add(d.wageCents, allocMin);
  return [...g].sort((a, b) => (a[0] === d.wageCents ? -1 : b[0] === d.wageCents ? 1 : a[0] - b[0]))
    .map(([w, m]) => ({ w, m, cents: L.payCents(m, w) }));
}

function byDay(entries) {
  const days = new Map();
  for (const e of [...entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))) {
    const d = L.parseDate(e.date).day;
    const prev = days.get(d);
    const minutes = L.entryMinutes(e);
    // eigener Stundenlohn: hinter die Tätigkeit schreiben
    const note = e.ownWage ? `${e.note || ''} (${fmtWage(e.wageCents)})`.trim() : e.note;
    const cents = L.payCents(minutes, e.wageCents || 0);
    if (!prev) days.set(d, { notes: [note].filter(Boolean), start: e.start, end: e.end, breakMinutes: e.breakMinutes || 0, minutes, split: !!e.splitPart, cents, own: !!e.ownWage, ownMinutes: e.ownWage ? minutes : 0 });
    else {
      if (note) prev.notes.push(note);
      prev.end = e.end;
      prev.breakMinutes += e.breakMinutes || 0;
      prev.minutes += minutes;
      prev.cents += cents;
      prev.own ||= !!e.ownWage;
      if (e.ownWage) prev.ownMinutes += minutes;
    }
  }
  return days;
}

/** Hochgeladene Unterschrift auf eine Linie setzen, Seitenverhältnis bleibt erhalten. */
function drawSignature(doc, sig, x, yLine, maxW, maxH) {
  const k = Math.min(maxW / sig.width, maxH / sig.height);
  const w = sig.width * k, h = sig.height * k;
  doc.addImage(sig.dataUrl, 'PNG', x, yLine - h + 1.2, w, h);
}

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

/** Unterschriftsfelder je nach Einstellung des Arbeitgebers; ein einzelnes Feld steht rechts. */
function signatures(doc, x1, x2, y, d, maxH = 11) {
  const w = (x2 - x1 - 16) / 2;
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110).setLineWidth(0.3);
  if (d.signEmployee !== false) {
    const x = d.signEmployer === false ? x2 - w : x1;
    doc.line(x, y, x + w, y);
    doc.text('Datum, Unterschrift Mitarbeiter', x, y + 4);
    if (d.signature) {
      doc.setFontSize(10).setTextColor(0).text(today(), x + 1, y - 1.6);
      drawSignature(doc, d.signature, x + 24, y, Math.min(w - 26, 46), maxH); // nicht in den Text darüber ragen
      doc.setFontSize(8.5).setTextColor(110);
    }
  }
  if (d.signEmployer !== false) {
    doc.line(x2 - w, y, x2, y);
    doc.text('Datum, Unterschrift Arbeitgeber', x2 - w, y + 4);
  }
  doc.setTextColor(0);
}

/** Daten für eine Abrechnung: Einträge des Monats bzw. Jahres mit dem jeweils gültigen Lohn und Kilometersatz. */
export function reportData(state, employer, year, month, yearly, template = employer.template) {
  const prefix = yearly ? `${year}-` : `${year}-${String(month).padStart(2, '0')}-`;
  const entries = state.entries
    .filter(e => e.employerId === employer.id && e.date.startsWith(prefix))
    .map(e => {
      const p = L.parseDate(e.date);
      const s = L.settingsFor(employer, p.year, p.month);
      // eigener Stundenlohn für diesen Eintrag bleibt erhalten (ownWage), sonst der des Monats
      return { ...e, wageCents: e.wageCents > 0 ? e.wageCents : s?.hourlyWageCents || 0, ownWage: e.wageCents > 0, route: e.route ? { ...e.route, rateMillis: s?.kilometerRateMillis || 0 } : null };
    });
  return {
    person: state.settings.personName || '', year, month, yearly, employer, entries, template,
    travel: employer.travelEnabled || entries.some(e => e.route?.kmTenths),
    wageCents: L.settingsFor(employer, year, yearly ? 12 : month)?.hourlyWageCents || 0,
    signEmployee: employer.signEmployee, signEmployer: employer.signEmployer,
    signature: employer.autoSign && (employer.signEmployee || template === 'sauerwald') ? state.settings.signature : null,
    texts: L.templateTexts(state.settings, yearly ? 'yearly' : template),
    summary: yearly && template !== 'yearly' ? L.yearSummary(state, employer, year) : null,
    // Jahresabrechnung ohne Überstundenkonto: Sonderleistungen werden vom Verdienst abgezogen
    specials: template === 'yearly' ? L.specialsIn(state, employer.id, prefix) : [],
    yearSpecials: yearly && template !== 'yearly' ? L.yearSpecialsReport(state, employer, year) : [],
  };
}

export function reportFileName(d, ext) {
  const what = d.yearly ? `Jahresübersicht ${d.year}` : `Stundenzettel ${L.MONTH_NAMES[d.month - 1]} ${d.year}`;
  return L.safeFileName(`${d.employer.name} ${what}`) + '.' + ext;
}

/** Passendes PDF: Jahr → Übersicht; Monat → Vorlage des Arbeitgebers (Jahresvorlage → Monatsübersicht). */
export function buildPDF(jsPDF, d, overrides = null) {
  const texts = [];
  const J = trackedPDF(jsPDF, overrides, texts);
  const doc = d.yearly && d.summary ? yearTablePDF(J, d)
    : d.yearly || d.template === 'yearly' ? overviewPDF(J, d)
    : d.template === 'sauerwald' ? sauerwaldPDF(J, d) : monthlyPDF(J, d);
  if (d.overtime && !d.payLater) addOvertimePage(doc, d);
  if (d.settle) addSettlePage(doc, d); // spätere Auszahlung: Verrechnung der Sonderleistungen auf eigenem Blatt
  addFreeTexts(doc, overrides?.__added, texts);
  doc.__texts = texts;
  return doc;
}

/** In der Vorschau eingefügte Texte (leere Felder beschriften) – reiner Text, ohne Berechnung. */
function addFreeTexts(doc, added, texts) {
  for (const a of added || []) {
    if (!a.text.trim() || a.page > doc.getNumberOfPages()) continue;
    doc.setPage(a.page);
    doc.setFont('helvetica', 'normal').setFontSize(a.size).setTextColor(0);
    texts.push({ key: 'add:' + a.id, id: a.id, added: true, text: a.text, original: '', x: a.x, y: a.y, align: 'left', page: a.page, size: a.size, width: doc.getTextWidth(a.text) });
    doc.__plainText(a.text, a.x, a.y);
  }
}

/**
 * jsPDF mit Mitschrift: jeder Text bekommt eine fortlaufende Nummer. Mit `overrides` ({Nummer: neuer Text})
 * lassen sich einzelne Texte ersetzen, ohne dass etwas neu berechnet wird (Bearbeiten in der Vorschau).
 */
function trackedPDF(jsPDF, overrides, texts) {
  return function (opts) {
    const doc = new jsPDF(opts);
    const original = doc.text.bind(doc);
    doc.__plainText = original;
    // Linien und Spaltenbreiten merken, damit die Vorschau Zeilen und Spalten erkennt (Text einfügen).
    const geom = doc.__geom = { lines: [], spans: [] };
    const page = () => doc.getCurrentPageInfo().pageNumber;
    const line = doc.line.bind(doc), rect = doc.rect.bind(doc);
    doc.line = (x1, y1, x2, y2, style) => { geom.lines.push({ page: page(), x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) }); return line(x1, y1, x2, y2, style); };
    doc.rect = (x, y, w, h, style) => {
      if (style !== 'F') {
        const p = page();
        geom.lines.push({ page: p, x1: x, y1: y, x2: x + w, y2: y }, { page: p, x1: x, y1: y + h, x2: x + w, y2: y + h },
          { page: p, x1: x, y1: y, x2: x, y2: y + h }, { page: p, x1: x + w, y1: y, x2: x + w, y2: y + h });
      }
      return rect(x, y, w, h, style);
    };
    doc.__span = (x, w, y) => geom.spans.push({ page: page(), x1: x, x2: x + w, y });
    let n = 0;
    doc.text = (text, x, y, options, transform) => {
      if (typeof text !== 'string' || !text.trim()) return original(text, x, y, options, transform);
      const key = String(n++);
      const value = overrides && key in overrides ? overrides[key] : text;
      texts.push({
        key, text: value, original: text, x, y, align: options?.align || 'left',
        page: doc.getCurrentPageInfo().pageNumber, size: doc.getFontSize(), width: doc.getTextWidth(value || ' '), bold: doc.getFont().fontStyle === 'bold',
      });
      return original(value, x, y, options, transform);
    };
    return doc;
  };
}

// Farben nur für die Markierungen, die der Nutzer ausdrücklich im PDF haben möchte.
const CREDIT_FILL = [255, 236, 150];   // gelb: gearbeitet, nicht ausgezahlt → Überstundenkonto
const ALLOC_NOTE = 'Überstundenverrechnung';
const ALLOC_FILL = [200, 222, 255]; // blau: Ausgleichstage – nur in der Vorschau, nicht im fertigen PDF
const SPLIT_FILL = [255, 214, 165]; // orange: geteilter Tag – nur in der Vorschau

function legend(doc, x, y, items, width = 90) {
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(70);
  let yy = y;
  items.forEach(([fill, text]) => {
    doc.setFillColor(...fill).rect(x, yy - 2.6, 3.2, 3.2, 'F');
    doc.splitTextToSize(text, width - 5).forEach((t, k) => doc.text(t, x + 4.6, yy + k * 3.4));
    yy += doc.splitTextToSize(text, width - 5).length * 3.4 + 1.2;
  });
  doc.setTextColor(0);
}

const hm = L.hours; // Dezimalstunden wie überall: "15,25 h"
const signedHm = m => (m > 0 ? '+' : '') + hm(m);

/**
 * Überstundenkonto für den Chef (Konzept 8.4): eigene Seite, getrennt von der Arbeitszeit.
 * Stand vorher → Veränderung → neuer Stand, Zusammensetzung, Ausgleichstage, Sonderleistungen, Jahresverlauf.
 */
export function addOvertimePage(doc, d) {
  const o = d.overtime;
  doc.addPage('a4', 'portrait');
  const W = 210, mx = 18;
  const monthName = L.MONTH_NAMES[d.month - 1];
  const prevName = L.MONTH_NAMES[(d.month + 10) % 12];
  // Neuer Stundenlohn ab diesem Monat: Stand Ende Vormonat ohne Umrechnung zeigen, Umrechnung als eigene Zeile
  const conv = o.conv || [];
  const before = o.before - conv.reduce((s, t) => s + t.minutes, 0);
  const change = o.after - before;

  doc.setFont('helvetica', 'bold').setFontSize(20).text('Überstundenkonto', mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
  doc.text(`${d.employer.name}${d.person ? ' · ' + d.person : ''} · Abrechnung ${monthName} ${d.year}`, mx, 29);
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);

  // Drei Kästen: vorher → Veränderung → neu
  const boxes = [[`Stand Ende ${prevName}`, hm(before)], [`Veränderung ${monthName}`, change ? signedHm(change) : '±0,00 h'], [`Neuer Stand`, hm(o.after)]];
  const gap = 8, bw = (W - 2 * mx - 2 * gap) / 3;
  boxes.forEach(([k, v], i) => {
    const x = mx + i * (bw + gap);
    doc.setLineWidth(i === 2 ? 0.8 : 0.3).roundedRect(x, 40, bw, 24, 2.5, 2.5);
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100).text(k, x + 4, 46.5);
    doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(0).text(v, x + 4, 57.5);
    if (i < 2) doc.setFont('helvetica', 'normal').setFontSize(14).setTextColor(150).text('›', x + bw + gap / 2, 54, { align: 'center' }).setTextColor(0);
  });

  // Zusammensetzung
  let y = 76;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text(`So setzt sich ${monthName} zusammen`, mx, y);
  y += 7;
  const line = (label, value, opts = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(10.5).setTextColor(opts.muted ? 110 : 0);
    doc.text(label, mx + 2, y);
    doc.text(value, W - mx - 2, y, { align: 'right' });
    doc.setTextColor(0);
    y += 6.6;
  };
  for (const t of conv) {
    line(`Neuer Stundenlohn ab ${t.date.slice(8, 10)}.${t.date.slice(5, 7)}.: ${hm(t.before)} zu ${L.euro(t.oldWage)} = ${hm(t.after)} zu ${L.euro(t.newWage)}`, signedHm(t.minutes));
    if (Math.abs(t.exact - t.after) > 1e-6) line(`   gleicher Geldwert ${L.euro(L.payCents(t.before, t.oldWage))}; auf die Viertelstunde zu deinen Gunsten aufgerundet`, '', { muted: true });
  }
  const own = [...new Map([...(d.entries || []), ...(o.banked || [])].filter(x => x.ownWage).map(x => [x.id, x])).values()].sort((a, b) => a.date.localeCompare(b.date));
  line(own.length ? `Gearbeitet (wertgleich zu ${L.euro(o.wageCents)})` : 'Gearbeitet', hm(o.worked));
  for (const x of own) {
    const eq = L.equivMinutes(d.employer, x, o.wageCents);
    line(`   ${x.date.slice(8, 10)}.${x.date.slice(5, 7)}. ${(x.note || '').slice(0, 38)}: ${hm(L.entryMinutes(x))} mit anderem Stundenlohn ${L.euro(x.wageCents)} = ${hm(eq)}`, '', { muted: true });
  }
  line('Ausgezahlt', `${hm(o.paid)}  (${L.euro(o.paidCents ?? L.payCents(o.paid, o.wageCents))})`);
  const diff = o.worked - o.paid;
  line(diff >= 0 ? 'Mehr gearbeitet als ausgezahlt, aufs Konto' : 'Mehr ausgezahlt als gearbeitet, vom Konto', signedHm(diff), { muted: !diff });
  for (const x of o.specials || []) line(`Verrechnet: ${x.description} (${L.euro(x.amountCents)})`, signedHm(-x.minutes));
  doc.setLineWidth(0.4).line(mx, y - 4.2, W - mx, y - 4.2);
  y += 1;
  line(`Veränderung ${monthName}`, change ? signedHm(change) : '±0,00 h', { bold: true });

  if (o.banked?.length) {
    y += 6;
    doc.setFont('helvetica', 'bold').setFontSize(11.5).text('Gearbeitet, nicht ausgezahlt (aufs Überstundenkonto)', mx, y);
    y += 3;
    const cols = [['Datum', 24, 'left'], ['Tätigkeit / Bemerkung', 78, 'left'], ['Beginn', 18, 'center'], ['Ende', 18, 'center'], ['Pause', 14, 'center'], ['Stunden', 22, 'right']];
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.5, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.5, W - mx, y + 6.5);
    y += 6.5;
    doc.setFont('helvetica', 'normal').setFontSize(9.5);
    const rh = Math.min(6.6, 95 / o.banked.length);
    for (const e of o.banked) {
      const p = L.parseDate(e.date);
      if (d.previewMarks) doc.setFillColor(...SPLIT_FILL).rect(mx, y, W - 2 * mx, rh, 'F'); // Vorschau: alle verschobenen Tage orange
      const vals = [`${L.WEEKDAYS_SHORT[p.weekday]} ${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.`, (e.ownWage ? `${e.note || ''} (${fmtWage(e.wageCents)})` : e.note || ''), L.shortTime(e.start), L.shortTime(e.end), e.breakMinutes ? `${e.breakMinutes} min` : '–', L.decimalHours(L.entryMinutes(e))];
      x = mx;
      cols.forEach(([, w, a], i) => { cellText(doc, vals[i], x, w, y + rh - 1.8, a); x += w; });
      y += rh;
      doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
    }
    doc.setFont('helvetica', 'bold');
    cellText(doc, 'Summe', mx, 60, y + 4.8, 'left');
    cellText(doc, L.decimalHours(o.banked.reduce((s, e) => s + L.entryMinutes(e), 0)), W - mx - 22, 22, y + 4.8, 'right');
    y += 9;
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100);
    doc.text('Tatsächlich gearbeitet. Diese Tage stehen nicht im Stundenzettel, sie wurden dem Überstundenkonto gutgeschrieben.', mx, y);
    doc.setTextColor(0);
    y += 3;
  }

  if (o.credited) {
    y += 4;
    doc.setFillColor(...CREDIT_FILL).roundedRect(mx, y - 4.5, W - 2 * mx, 13, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'normal').setFontSize(9.5);
    doc.splitTextToSize(`In diesem Monat wurde nichts ausgezahlt. Alle ${hm(o.worked)} gearbeiteten Stunden wurden dem Überstundenkonto gutgeschrieben (im Stundenzettel gelb markiert).`, W - 2 * mx - 6)
      .forEach((t, i) => doc.text(t, mx + 3, y + i * 4.6));
    y += 15;
  }

  if (o.allocations?.length) {
    y += 6;
    doc.setFont('helvetica', 'bold').setFontSize(11.5).text('Überstundenverrechnung (Stunden vom Konto ausgezahlt)', mx, y);
    y += 3;
    const cols = [['Datum', 40], ['Tag', 30], ['Stunden', 34]];
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w], i) => { cellText(doc, t, x, w, y + 4.5, i === 2 ? 'right' : 'left'); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.5, mx + 104, y + 6.5);
    y += 6.5;
    doc.setFont('helvetica', 'normal').setFontSize(10);
    for (const a of o.allocations) {
      const p = L.parseDate(a.date);
      cellText(doc, a.date.split('-').reverse().join('.'), mx, 40, y + 4.9, 'left');
      cellText(doc, ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][p.weekday], mx + 40, 30, y + 4.9, 'left');
      cellText(doc, hm(a.minutes), mx + 70, 34, y + 4.9, 'right');
      y += 7;
    }
    doc.setFont('helvetica', 'bold');
    cellText(doc, 'Summe', mx, 70, y + 4.5, 'left');
    cellText(doc, hm(o.allocations.reduce((s, a) => s + a.minutes, 0)), mx + 70, 34, y + 4.5, 'right');
    y += 9;
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100);
    doc.text('Diese Tage stehen im Stundenzettel als „Überstundenverrechnung“ (keine geleistete Arbeitszeit).', mx, y);
    doc.setTextColor(0);
    y += 4;
  }

  const history = (o.history || []).filter(h => h.change || h.month === d.month);
  if (history.length && y > 200) { doc.addPage('a4', 'portrait'); y = 14; }
  if (history.length) {
    y += 9;
    doc.setFont('helvetica', 'bold').setFontSize(11.5).text(`Verlauf ${d.year}`, mx, y);
    y += 3;
    const cols = [['Monat', 40, 'left'], ['Veränderung', 34, 'right'], ['Stand', 34, 'right']];
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.5, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.5, mx + 108, y + 6.5);
    y += 6.5;
    const rowH = Math.min(6.4, (250 - y) / (history.length + 1));
    doc.setFontSize(9.5);
    cellText(doc, `Übertrag ${d.year - 1}`, mx, 40, y + rowH - 1.6, 'left');
    cellText(doc, hm(o.carryIn), mx + 74, 34, y + rowH - 1.6, 'right');
    y += rowH;
    for (const h of history) {
      doc.setFont('helvetica', h.month === d.month ? 'bold' : 'normal');
      cellText(doc, L.MONTH_NAMES[h.month - 1], mx, 40, y + rowH - 1.6, 'left');
      cellText(doc, h.change ? signedHm(h.change) : '–', mx + 40, 34, y + rowH - 1.6, 'right');
      cellText(doc, hm(h.balance), mx + 74, 34, y + rowH - 1.6, 'right');
      y += rowH;
      doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, mx + 108, y).setDrawColor(0);
    }
  }

  if (o.remark) {
    y += 8;
    doc.setFont('helvetica', 'normal').setFontSize(10);
    doc.splitTextToSize(`Bemerkung: ${o.remark}`, W - 2 * mx).slice(0, 3).forEach((t, i) => doc.text(t, mx, y + i * 4.8));
  }
  if (o.settle?.rows.length) { // Sonderleistungen chronologisch, wie bei späterer Auszahlung
    y += o.remark ? 16 : 8;
    const need = 20 + o.settle.rows.length * 7.2 + 20;
    if (y + need > 255) { signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false }); doc.addPage('a4', 'portrait'); y = 20; }
    specialsTable(doc, o.settle.rows, y, W, mx);
  }
  signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false }); // Überstundenblatt: nur Mitarbeiter-Unterschrift
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${d.employer.name} · Überstundenkonto ${monthName} ${d.year}`, 14, 290);
  doc.setTextColor(0);
}

/** Tabelle: Sonderleistungen, chronologisch abgearbeitet (Erhalten, Betrag, Stunden, abgearbeitet, offen, Status). Gibt das neue y zurück. */
function specialsTable(doc, rows, y, W, mx) {
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text('Sonderleistungen (der Reihe nach abgearbeitet)', mx, y); y += 4;
  const cols = [['Erhalten', 17, 'left'], ['Sonderleistung', 43, 'left'], ['Betrag', 21, 'right'], ['Stunden', 19, 'right'], ['Abgearbeitet', 24, 'right'], ['Offen', 19, 'right'], ['Status', 31, 'left']];
  const day = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
  const row = (vals, bold) => {
    let x = mx;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(9);
    vals.forEach((v, i) => { cellText(doc, v, x, cols[i][1], y + 5, cols[i][2]); x += cols[i][1]; });
    y += 7.2;
    doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
  };
  row(cols.map(c => c[0]), true);
  for (const r of rows) {
    const done = !r.remaining;
    row([day(r.special.date), r.special.description, L.euro(r.special.amountCents), hm(r.total), hm(r.total - r.remaining), done ? '–' : hm(r.remaining), done ? `erledigt ${day(r.doneDate)}` : 'offen']);
  }
  y += 6;
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90);
  ['Gearbeitete Stunden werden zuerst mit der ältesten noch offenen Sonderleistung verrechnet.',
    'Ist das Überstundenkonto beim Erhalt einer Sonderleistung im Plus, wird sie sofort damit verrechnet.',
    'Stunden einer Sonderleistung = Betrag ÷ Stundenlohn am Tag des Erhalts, auf Viertelstunden abgerundet (zugunsten des Mitarbeiters).',
    'Eurowerte = Stunden × Stundenlohn.']
    .forEach(t => { doc.text(t, mx, y); y += 4.6; });
  doc.setTextColor(0);
  return y;
}

/** Zweites Blatt bei späterer Auszahlung: Überstundenkonto mit chronologischer Verrechnung der Sonderleistungen. */
export function addSettlePage(doc, d) {
  const o = d.settle;
  doc.addPage('a4', 'portrait');
  const W = 210, mx = 18, monthName = L.MONTH_NAMES[d.month - 1];
  const eur = (min, wage = o.wage) => `${min < 0 ? '-' : ''}${L.euro(L.payCents(Math.abs(min), wage))}`;
  doc.setFont('helvetica', 'bold').setFontSize(20).text('Überstunden – Verrechnung', mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
  doc.text(`${d.employer.name}${d.person ? ' · ' + d.person : ''} · ${monthName} ${d.year}`, mx, 29);
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);

  let y = 44;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text('Überstundenkonto', mx, y); y += 7;
  const line = (label, value, opts = {}) => {
    doc.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(10.5);
    doc.text(fit(doc, label, 118), mx + 2, y);
    doc.text(value, W - mx - 2, y, { align: 'right' });
    y += 6.6;
  };
  line(`Stand am ${L.shortDate(o.first).replace(/^\S+ /, '')}${d.year}`, `${hm(o.startBalance)}  (${eur(o.startBalance)})`);
  for (const r of o.received) line(`Sonderleistung erhalten ${L.shortDate(r.special.date)}: ${r.special.description} (${L.euro(r.special.amountCents)})`, signedHm(-r.special.minutes));
  for (const t of o.payments) line(`Geld erhalten ${L.shortDate(t.date)}`, `${signedHm(t.minutes)}  (${eur(t.minutes)})`);
  for (const t of o.others) line(t.note || 'Korrektur', signedHm(t.minutes));
  line(`Gearbeitet im ${monthName}`, `${signedHm(o.worked)}  (${eur(o.worked)})`);
  doc.setLineWidth(0.4).line(mx, y - 4.2, W - mx, y - 4.2);
  line(`Stand am ${L.shortDate(o.last).replace(/^\S+ /, '')}${d.year}`, `${hm(o.endBalance)}  (${eur(o.endBalance)})`, { bold: true });

  if (o.rows.length) y = specialsTable(doc, o.rows, y + 8, W, mx);
  else {
    y += 8;
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90).text('Keine offenen Sonderleistungen. Offene Stunden werden später ausgezahlt.', mx, y);
    doc.setTextColor(0);
  }
  signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false });
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${d.employer.name} · Überstunden – Verrechnung ${monthName} ${d.year}`, 14, 290);
  doc.setTextColor(0);
}

// ---------------------------------------------------------------------------
// Sauerwald Transporte: Nachbau des Papierzettels. Spalten 8+? und Nachtst. bleiben leer.
export function sauerwaldPDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const texts = d.texts || L.templateTexts({}, 'sauerwald');
  const days = byDay(d.entries);
  const alloc = new Map((d.allocations || []).map(a => [L.parseDate(a.date).day, a]));
  const worked = [...days.values()].reduce((s, x) => s + x.minutes, 0);
  const total = worked + [...alloc.values()].reduce((s, a) => s + a.minutes, 0);
  const groups = d.credited ? [] : wageGroups(d, total - worked);
  const mixed = groups.length > 1;
  // Mehrere Stundenlöhne: je Lohn eine Zeile untereinander, dafür Tabelle etwas niedriger (Unterschrift/Anm. bleiben frei)
  const extra = mixed ? groups.length * 5.6 : 0;

  doc.setFont('helvetica', 'bold').setFontSize(11);
  doc.text(texts.title, 20, 18);
  doc.setFont('helvetica', 'normal').setFontSize(11);
  doc.text('Mitarbeiter:', 20, 31);
  doc.text('Monat:', 20, 41);
  doc.setFontSize(12);
  doc.text(d.person || '', 71, 30);
  doc.text(`${L.MONTH_NAMES[d.month - 1]} ${d.year}`, 71, 40);
  doc.setLineWidth(0.4);
  doc.line(69, 31.5, 128, 31.5);
  doc.line(69, 41.5, 128, 41.5);

  const xs = [20, 30, 92, 110, 128, 147, 166, 187];
  const top = 52, rows = 31, h = 6.2 - extra / rows, bottom = top + rows * h;
  doc.setFontSize(10);
  doc.text('Tag', 21, top - 1.6);
  [['Von', 2], ['Bis', 3], ['Stunden', 4], ['8+?', 5], ['Nachtst.', 6]].forEach(([t, i]) => doc.text(t, xs[i] + 1.5, top - 1.6));
  for (let day = 1; day <= rows; day++) {
    const fill = d.credited && days.has(day) ? CREDIT_FILL : d.previewMarks && alloc.has(day) ? ALLOC_FILL
      : d.previewMarks && (d.bankedDays?.includes(day) || d.entries.some(x => x.splitPart && L.parseDate(x.date).day === day)) ? SPLIT_FILL : null;
    if (fill) doc.setFillColor(...fill).rect(xs[1], top + (day - 1) * h, xs[7] - xs[1], h, 'F');
  }
  doc.setLineWidth(0.45);
  doc.rect(xs[0], top, xs[7] - xs[0], rows * h);
  xs.slice(1, -1).forEach(x => doc.line(x, top, x, bottom));
  for (let r = 1; r < rows; r++) doc.line(xs[0], top + r * h, xs[7], top + r * h);

  for (let day = 1; day <= rows; day++) {
    const y = top + day * h - 1.9;
    doc.setFont('helvetica', 'normal').setFontSize(9.5);
    doc.text(String(day), xs[1] - 1.2, y, { align: 'right' });
    const a = alloc.get(day);
    if (a) {
      doc.setFontSize(10);
      cellText(doc, ALLOC_NOTE, xs[1], xs[2] - xs[1], y);
      if (a.start) { cellText(doc, L.shortTime(a.start), xs[2], xs[3] - xs[2], y); cellText(doc, L.shortTime(a.end), xs[3], xs[4] - xs[3], y); }
      cellText(doc, L.decimalHours(a.minutes), xs[4], xs[5] - xs[4], y);
      continue;
    }
    const x = days.get(day);
    if (!x) continue;
    doc.setFontSize(10);
    cellText(doc, x.notes.join('; '), xs[1], xs[2] - xs[1], y);
    cellText(doc, L.shortTime(x.start), xs[2], xs[3] - xs[2], y);
    cellText(doc, L.shortTime(x.end), xs[3], xs[4] - xs[3], y);
    cellText(doc, L.decimalHours(x.minutes), xs[4], xs[5] - xs[4], y);
  }

  doc.setFontSize(10.5);
  doc.text(`${L.decimalHours(total)} h`, xs[4] + 1.5, bottom + 5.2);
  doc.setLineWidth(0.45);
  doc.line(xs[4], bottom + 6.6, xs[7], bottom + 6.6);
  doc.line(xs[4], bottom + 7.4, xs[7], bottom + 7.4);

  const amount = d.credited ? 0 : groups.reduce((s, g) => s + g.cents, 0);
  doc.setFontSize(11);
  doc.text('Summe:', 20, bottom + 17);
  doc.setFontSize(12);
  let sy = bottom + 17, colL = 0, colR = 0;
  if (mixed) {
    // je Stundenlohn: „11,00 × 15 €/h = 165,00 €“, darunter die Gesamtsumme
    const lines = groups.map(g => [`${L.decimalHours(g.m)} × ${fmtWage(g.w)} =`, L.euro(g.cents)]);
    const lw = Math.max(...lines.map(([l]) => doc.getTextWidth(l)));
    const vw = Math.max(...lines.map(([, v]) => doc.getTextWidth(v)));
    colL = 36 + lw; colR = colL + 2 + Math.max(vw, doc.setFont('helvetica', 'bold').getTextWidth(L.euro(groups.reduce((s, g) => s + g.cents, 0))));
    doc.setFont('helvetica', 'normal');
    lines.forEach(([l, v]) => { doc.text(l, colL, sy, { align: 'right' }); doc.text(v, colR, sy, { align: 'right' }); sy += 5.6; });
  }
  const left = d.credited ? `${L.decimalHours(worked)} h nicht ausgezahlt, ins Überstundenkonto  `
    : mixed ? `${L.decimalHours(total)} h = ` : `${L.decimalHours(total)} × ${fmtWage(d.wageCents)} = `;
  const result = L.euro(amount);
  let rx;
  if (mixed) { // Gesamtsumme in derselben Spalte wie die Einzelbeträge
    doc.text(left.trim(), colL, sy, { align: 'right' });
    rx = colR - doc.setFont('helvetica', 'bold').getTextWidth(result);
    doc.setLineWidth(0.25).line(36, sy - 4.3, colR, sy - 4.3);
  } else {
    doc.text(left, 36, sy);
    rx = 36 + doc.getTextWidth(left);
  }
  doc.setFont('helvetica', 'bold').text(result, rx, sy);
  doc.setLineWidth(0.35).line(rx, sy + 1.6, rx + doc.getTextWidth(result), sy + 1.6);
  const sb = bottom + extra; // Unterschrift und Anmerkungen unter den Summenzeilen

  doc.setFont('helvetica', 'normal').setFontSize(11);
  doc.text('Unters.:', 20, sb + 29);
  doc.setLineWidth(0.6).line(36, sb + 30, 112, sb + 30);
  if (d.signature) drawSignature(doc, d.signature, 38, sb + 30, 70, mixed ? 9 : 13);
  if (d.credited) legend(doc, 118, sb + 25, [[CREDIT_FILL, 'Nicht ausgezahlt, dem Überstundenkonto gutgeschrieben']], 70);

  const notes = noteLines(texts.notes);
  if (notes.length) {
    doc.setFontSize(10.5);
    doc.text('Anm:', 20, sb + 39);
    notes.slice(0, 2).forEach((line, i) => doc.text(fit(doc, line, 140), 46, sb + 39 + i * 6));
  }
  return doc;
}

// ---------------------------------------------------------------------------
// Monatsnachweis: jeder Tag des Monats als Zeile, gefüllt nur an Arbeitstagen.
export function monthlyPDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const texts = d.texts || L.templateTexts({}, 'monthly');
  const W = 210, mx = 18;
  const days = byDay(d.entries);
  const alloc = new Map((d.allocations || []).map(a => [L.parseDate(a.date).day, a]));
  const n = L.daysInMonth(d.year, d.month);
  const worked = [...days.values()].reduce((s, x) => s + x.minutes, 0);
  const allocTotal = [...alloc.values()].reduce((s, a) => s + a.minutes, 0);
  const total = worked + allocTotal;

  doc.setFont('helvetica', 'bold').setFontSize(20);
  doc.text(fit(doc, texts.title, 105), mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
  doc.text(d.employer.name, mx, 28.5);
  doc.setTextColor(0);

  const info = [['Mitarbeiter', d.person || ''], ['Monat', `${L.MONTH_NAMES[d.month - 1]} ${d.year}`], ['Stundenlohn', L.euro(d.wageCents)]];
  info.forEach(([k, v], i) => {
    doc.setFontSize(8.5).setTextColor(110).text(k, 128, 17 + i * 6.2);
    doc.setFontSize(10).setTextColor(0).text(v, W - mx, 17 + i * 6.2, { align: 'right' });
  });
  doc.setLineWidth(0.5).line(mx, 35, W - mx, 35);

  const cols = [['Tag', 9, 'right'], ['', 9, 'left'], ['Tätigkeit / Bemerkung', 84, 'left'], ['Beginn', 17, 'center'], ['Ende', 17, 'center'], ['Pause', 14, 'center'], ['Stunden', 24, 'right']];
  // Summenblock rechts unten: je Stundenlohn eine Zeile; Tabelle so hoch, dass er über der Unterschrift (268) endet
  const groups = d.credited ? [] : wageGroups(d, allocTotal);
  const sumRows = [['Arbeitstage', String(days.size)], ['Stunden gearbeitet', `${L.decimalHours(worked)} h`],
    ...(allocTotal ? [['+ Überstundenverrechnung', `${L.decimalHours(allocTotal)} h`]] : []),
    ...(d.credited ? [['nicht ausgezahlt', 'Überstundenkonto']]
      : groups.length > 1 ? groups.map(g => [`${L.decimalHours(g.m)} h × ${L.euro(g.w)}`, L.euro(g.cents)]) : [['× Stundenlohn', L.euro(d.wageCents)]])];
  const tableEnd = Math.min(232, 268 - 12 - 8 - sumRows.length * 6 - 2);
  const top = 42, headH = 7, h = Math.min(6.3, (tableEnd - top - headH) / n);
  let x = mx;
  doc.setFont('helvetica', 'bold').setFontSize(8.5);
  cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, top + 4.7, a); x += w; });
  doc.setLineWidth(0.5).line(mx, top + headH, W - mx, top + headH);

  for (let day = 1; day <= n; day++) {
    const yTop = top + headH + (day - 1) * h;
    const y = yTop + h - 1.9;
    const wd = new Date(d.year, d.month - 1, day).getDay();
    const weekend = wd === 0 || wd === 6;
    const e = days.get(day);
    const a = alloc.get(day);
    if (d.credited && e) doc.setFillColor(...CREDIT_FILL).rect(mx, yTop, W - 2 * mx, h, 'F');
    else if (d.previewMarks && a) doc.setFillColor(...ALLOC_FILL).rect(mx, yTop, W - 2 * mx, h, 'F');
    else if (d.previewMarks && (e?.split || d.bankedDays?.includes(day))) doc.setFillColor(...SPLIT_FILL).rect(mx, yTop, W - 2 * mx, h, 'F');
    doc.setFont('helvetica', e || a ? 'bold' : 'normal').setFontSize(9).setTextColor(weekend && !e && !a ? 140 : 0);
    x = mx;
    cellText(doc, String(day), x, cols[0][1], y, 'right'); x += cols[0][1];
    doc.setFont('helvetica', 'normal');
    cellText(doc, L.WEEKDAYS_SHORT[wd], x, cols[1][1], y, 'left'); x += cols[1][1];
    doc.setTextColor(0);
    if (a) {
      const vals = [ALLOC_NOTE, a.start ? L.shortTime(a.start) : '', a.end ? L.shortTime(a.end) : '', '–', L.decimalHours(a.minutes)];
      cols.slice(2).forEach(([, w, al], i) => { cellText(doc, vals[i], x, w, y, al); x += w; });
    } else if (e) {
      const vals = [e.notes.join('; '), L.shortTime(e.start), L.shortTime(e.end), e.breakMinutes ? `${e.breakMinutes} min` : '–', L.decimalHours(e.minutes)];
      cols.slice(2).forEach(([, w, a], i) => { cellText(doc, vals[i], x, w, y, a); x += w; });
    }
    doc.setLineWidth(0.15).setDrawColor(190).line(mx, yTop + h, W - mx, yTop + h);
    doc.setDrawColor(0);
  }
  let y = top + headH + n * h;
  doc.setLineWidth(0.5).line(mx, y, W - mx, y);

  const notes = noteLines(texts.notes);
  let ny = y + 8;
  if (d.credited) { legend(doc, mx, ny, [[CREDIT_FILL, 'Nicht ausgezahlt, dem Überstundenkonto gutgeschrieben']], 100); ny += 7.5; }
  if (notes.length) {
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(90);
    doc.splitTextToSize(notes.join(' '), 95).slice(0, 5).forEach((line, i) => doc.text(line, mx, ny + i * 4.2));
    doc.setTextColor(0);
  }

  const rows = sumRows;
  y += 8;
  doc.setFont('helvetica', 'normal').setFontSize(10);
  rows.forEach(([k, v]) => { doc.text(k, 125, y); doc.text(v, W - mx, y, { align: 'right' }); y += 6; });
  doc.setLineWidth(0.3).line(125, y - 3.6, W - mx, y - 3.6);
  doc.setFont('helvetica', 'bold').setFontSize(11.5);
  doc.text('Betrag', 125, y + 1.5);
  doc.text(L.euro(d.credited ? 0 : groups.length > 1 ? groups.reduce((s, g) => s + g.cents, 0) : L.payCents(total, d.wageCents)), W - mx, y + 1.5, { align: 'right' });

  signatures(doc, mx, W - mx, 268, d, Math.max(6, Math.min(11, 268 - (y + 4))));
  footer(doc, `${d.employer.name} · ${texts.title} ${L.MONTH_NAMES[d.month - 1]} ${d.year}`);
  return doc;
}

// ---------------------------------------------------------------------------
// Übersicht (Jahr oder Monat, Querformat): Kennzahlen, alle Einsätze, beim Jahr eine Monatsübersicht.
// Fahrtspalten erscheinen nur, wenn der Arbeitgeber Fahrtkosten hat.
export function overviewPDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const texts = d.texts || L.templateTexts({}, 'yearly');
  const W = 297, H = 210, mx = 14;
  const travel = d.travel;
  const entries = [...d.entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(e => {
    const minutes = L.entryMinutes(e);
    const kmTenths = e.route?.kmTenths || 0;
    return { ...e, minutes, pay: L.payCents(minutes, e.wageCents), kmTenths, travel: L.travelCents(kmTenths, e.route?.rateMillis || 0) };
  });
  const sum = k => entries.reduce((s, e) => s + e[k], 0);
  const totals = { minutes: sum('minutes'), pay: sum('pay'), km: sum('kmTenths'), travel: sum('travel') };
  const km = t => L.kmText(t);
  const title = d.yearly ? `${texts.title} ${d.year}` : `Übersicht ${L.MONTH_NAMES[d.month - 1]} ${d.year}`;
  const period = d.yearly ? `01.01.–31.12.${d.year}` : `${L.MONTH_NAMES[d.month - 1]} ${d.year}`;

  function header() {
    doc.setFont('helvetica', 'bold').setFontSize(20).text(fit(doc, title, 190), mx, 20);
    doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
    doc.text(`${d.employer.name}${d.person ? ' · ' + d.person : ''}`, mx, 27);
    const addr = [d.employer.name, d.employer.street, [d.employer.postalCode, d.employer.city].filter(Boolean).join(' ')].filter(Boolean);
    doc.setFontSize(9);
    addr.forEach((line, i) => doc.text(line, W - mx, 15 + i * 4.6, { align: 'right' }));
    doc.text(`Zeitraum ${period}`, W - mx, 15 + addr.length * 4.6 + 1.5, { align: 'right' });
    doc.setTextColor(0).setLineWidth(0.5).line(mx, 33, W - mx, 33);
  }
  header();

  const kpis = [['Einsätze', String(entries.length)], ['Arbeitsstunden', `${L.decimalHours(totals.minutes)} h`], ['Vergütung', L.euro(totals.pay)]];
  if (travel) kpis.push(['Gefahrene Kilometer', `${km(totals.km)} km`], ['Fahrtkosten', L.euro(totals.travel)], ['Gesamt', L.euro(totals.pay + totals.travel)]);
  const gap = 4, bw = Math.min(42, (W - 2 * mx - gap * (kpis.length - 1)) / kpis.length);
  kpis.forEach(([k, v], i) => {
    const x = mx + i * (bw + gap);
    doc.setLineWidth(i === kpis.length - 1 ? 0.6 : 0.25).roundedRect(x, 39, bw, 17, 2, 2);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100).text(k, x + 3.5, 44.5);
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(0).text(v, x + 3.5, 52.5);
  });

  const cols = travel
    ? [['Datum', 22, 'left', 'date'], ['Tätigkeit / Bemerkung', 70, 'left', 'note'], ['Zeit', 24, 'center', 'time'], ['Std.', 15, 'right', 'hours'],
      ['Fahrtstrecke', 82, 'left', 'route'], ['km', 16, 'right', 'km'], ['€/km', 15, 'right', 'rate'], ['Fahrtkosten', 25, 'right', 'travel']]
    : [['Datum', 24, 'left', 'date'], ['Tätigkeit / Bemerkung', 135, 'left', 'note'], ['Zeit', 28, 'center', 'time'], ['Pause', 20, 'right', 'pause'],
      ['Stunden', 26, 'right', 'hours'], ['Vergütung', 36, 'right', 'pay']];
  let y = 64;
  doc.setFont('helvetica', 'bold').setFontSize(11).text('Einsätze', mx, y);
  y += 3;
  const headRow = () => {
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.6, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.8, W - mx, y + 6.8);
    y += 6.8;
  };
  headRow();
  if (!entries.length) {
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(130).text('Keine Einsätze in diesem Zeitraum.', mx + 1.6, y + 6);
    doc.setTextColor(0);
    y += 9;
  }
  for (const e of entries) {
    doc.setFont('helvetica', 'normal').setFontSize(9);
    const noteCol = cols.find(c => c[3] === 'note');
    const routeCol = cols.find(c => c[3] === 'route');
    const notesL = doc.splitTextToSize(e.note || '', noteCol[1] - 3.2); // vollständig, Zeile wird so hoch wie nötig
    const routeL = routeCol ? doc.splitTextToSize(L.routeText(e.route) || '–', routeCol[1] - 3.2) : [];
    const lines = Math.max(1, notesL.length, routeL.length);
    const rh = 3 + lines * 4.1;
    if (y + rh > H - 16) { doc.addPage(); header(); y = 40; headRow(); doc.setFont('helvetica', 'normal').setFontSize(9); }
    const p = L.parseDate(e.date);
    const base = y + 4.6;
    const vals = {
      date: `${L.WEEKDAYS_SHORT[p.weekday]} ${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.`,
      time: `${L.shortTime(e.start)}–${L.shortTime(e.end)}`, hours: L.decimalHours(e.minutes),
      pause: e.breakMinutes ? `${e.breakMinutes} min` : '–', pay: L.euro(e.pay),
      km: e.kmTenths ? km(e.kmTenths) : '–', rate: e.kmTenths ? L.formatAmount(e.route.rateMillis, 1000, 2) : '–', travel: e.kmTenths ? L.euro(e.travel) : '–',
    };
    let x = mx;
    for (const [, w, a, key] of cols) {
      if (key === 'note') notesL.forEach((t, k) => doc.text(t, x + 1.6, base + k * 4.1));
      else if (key === 'route') routeL.forEach((t, k) => doc.text(t, x + 1.6, base + k * 4.1));
      else cellText(doc, vals[key], x, w, base, a);
      x += w;
    }
    y += rh;
    doc.setLineWidth(0.15).setDrawColor(190).line(mx, y, W - mx, y).setDrawColor(0);
  }
  doc.setFont('helvetica', 'bold').setFontSize(9);
  y += 5;
  const tot = { date: 'Summe', hours: L.decimalHours(totals.minutes), km: km(totals.km), travel: L.euro(totals.travel), pay: L.euro(totals.pay) };
  let x = mx;
  cols.forEach(([, w, a, key]) => { if (tot[key]) cellText(doc, tot[key], x, w, y, a); x += w; });
  doc.setLineWidth(0.4).line(mx, y - 4.4, W - mx, y - 4.4);

  const notes = noteLines(texts.notes);
  if (!d.yearly) for (const x of d.specials || []) notes.push(`Sonderleistung ${L.shortDate(x.date)} ${x.description}: ${L.euro(x.amountCents)} – wird in der Jahresabrechnung vom Verdienst abgezogen.`);
  if (d.yearly) {
    doc.addPage(); header();
    y = 44;
    doc.setFont('helvetica', 'bold').setFontSize(11).text('Monatsübersicht', mx, y);
    y += 3;
    const wageSet = [...new Set(entries.map(e => e.wageCents || 0))];
    const perMonth = wageSet.length > 1; // Stundenlohn wechselt: eigene Spalte
    const wageOf = list => [...new Set(list.map(e => e.wageCents || 0))].map(w => L.formatAmount(w, 100, 2)).join(' / ');
    const mcols = travel
      ? [['Monat', 30, 'left'], ['Einsätze', 16, 'right'], ...(perMonth ? [['€/h', 18, 'right']] : []), ['Stunden', 20, 'right'], ['Vergütung', 26, 'right'], ['km', 20, 'right'], ['Fahrtkosten', 26, 'right'], ['Gesamt', 28, 'right']]
      : [['Monat', 50, 'left'], ['Einsätze', 26, 'right'], ...(perMonth ? [['€/h', 22, 'right']] : []), ['Stunden', 30, 'right'], ['Vergütung', 40, 'right']];
    const mw = mcols.reduce((s, c) => s + c[1], 0);
    x = mx;
    doc.setFontSize(8.5).setTextColor(90);
    mcols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.6, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.8, mx + mw, y + 6.8);
    y += 6.8;
    doc.setFont('helvetica', 'normal').setFontSize(9.5);
    for (let m = 1; m <= 12; m++) {
      const list = entries.filter(e => L.parseDate(e.date).month === m);
      const s = k => list.reduce((a, e) => a + e[k], 0);
      const vals = list.length
        ? [L.MONTH_NAMES[m - 1], String(list.length), ...(perMonth ? [wageOf(list)] : []), L.decimalHours(s('minutes')), L.euro(s('pay')),
          s('kmTenths') ? km(s('kmTenths')) : '–', s('travel') ? L.euro(s('travel')) : '–', L.euro(s('pay') + s('travel'))]
        : [L.MONTH_NAMES[m - 1], '–', ...(perMonth ? ['–'] : []), '–', '–', '–', '–', '–'];
      doc.setTextColor(list.length ? 0 : 150);
      x = mx;
      mcols.forEach(([, w, a], i) => { cellText(doc, vals[i], x, w, y + 4.9, a); x += w; });
      y += 7;
      doc.setLineWidth(0.15).setDrawColor(190).line(mx, y, mx + mw, y).setDrawColor(0);
    }
    doc.setTextColor(0).setFont('helvetica', 'bold');
    const tv = ['Jahr ' + d.year, String(entries.length), ...(perMonth ? [''] : []), L.decimalHours(totals.minutes), L.euro(totals.pay), km(totals.km), L.euro(totals.travel), L.euro(totals.pay + totals.travel)];
    x = mx;
    doc.setLineWidth(0.4).line(mx, y, mx + mw, y);
    mcols.forEach(([, w, a], i) => { cellText(doc, tv[i], x, w, y + 5.2, a); x += w; });
    // Aufschlüsselung nach Stundenlohn und Kilometersatz (bei Wechsel im Jahr je Satz eine Zeile)
    const group = (key, val, amount) => [...entries.reduce((m, e) => { const k = key(e); if (k === null) return m; const g = m.get(k) || [0, 0]; g[0] += val(e); g[1] += amount(e); return m.set(k, g); }, new Map())].sort((a, b) => a[0] - b[0]);
    const lines = [...group(e => e.wageCents || 0, e => e.minutes, e => e.pay).map(([w, [m, c]]) => [`${L.decimalHours(m)} h × ${L.euro(w)}`, L.euro(c)]),
      ...(travel ? group(e => (e.kmTenths ? e.route.rateMillis || 0 : null), e => e.kmTenths, e => e.travel).map(([r, [k, c]]) => [`${L.kmText(k)} km × ${L.formatAmount(r, 1000, 2)} €`, L.euro(c)]) : []),
      ['Gesamtverdienst', L.euro(totals.pay + totals.travel), true]];
    const specials = d.specials || [];
    if (specials.length) { // Sonderleistungen / Sonderausgaben: bereits erhalten, werden abgezogen
      const po = L.payout(totals.pay + totals.travel, specials);
      lines.push(...specials.map(x => [`${L.shortDate(x.date)} ${x.description}`, `- ${L.euro(x.amountCents)}`]), ['Auszuzahlen', L.euro(po.due), true]);
    }
    const bx = mx + mw + 10, bw2 = W - mx - bx;
    doc.setFont('helvetica', 'bold').setFontSize(11).text('Aufschlüsselung', bx, 44);
    lines.forEach(([l, v, strong], i) => {
      const yy = 53 + i * 7;
      if (strong) doc.setLineWidth(0.4).line(bx, yy - 4.6, bx + bw2, yy - 4.6);
      doc.setFont('helvetica', strong ? 'bold' : 'normal').setFontSize(9.5);
      cellText(doc, l, bx, bw2 - 24, yy, 'left', 0);
      cellText(doc, v, bx + bw2 - 24, 24, yy, 'right', 0);
    });
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100);
    const explain = [travel ? 'Fahrtkosten = gefahrene Kilometer × Kilometersatz des jeweiligen Monats.' : '',
      specials.length ? 'Sonderleistungen/Sonderausgaben (Sachleistungen, Vorschüsse) wurden bereits erhalten und sind vom Gesamtverdienst abgezogen.' : '', ...notes].filter(Boolean);
    explain.forEach((line, i) => doc.text(fit(doc, line, mw), mx, y + 14 + i * 4.4));
    doc.setTextColor(0);
    signatures(doc, mx, mx + mw, H - 26, d);
  } else {
    if (notes.length) {
      doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100);
      notes.forEach((line, i) => doc.text(fit(doc, line, W - 2 * mx), mx, y + 9 + i * 4.4));
      doc.setTextColor(0);
    }
    if (y + 40 > H - 12) { doc.addPage(); header(); }
    signatures(doc, mx, W - mx - 100, H - 26, d);
  }
  footer(doc, `${d.employer.name} · ${title}`);
  return doc;
}

/** Beispieldaten für die Vorschau einer Vorlage. */
export function sampleData(template, employerName = 'Muster GmbH', person = 'Max Mustermann', settings = {}) {
  const yearly = template === 'yearly';
  const rows = yearly
    ? [['2027-02-11', '09:00', '13:30', 0, 'Druckabnahme Flyer', 426], ['2027-05-20', '08:30', '15:00', 30, 'Fotoshooting Produktbilder', 586], ['2027-09-09', '09:00', '16:30', 30, 'Messestand aufbauen', 1712]]
    : [['2027-01-08', '03:45', '15:30', 30, 'TL Oberweißbach', 0], ['2027-01-15', '08:00', '16:30', 30, 'Lager und Tour', 0], ['2027-01-22', '04:00', '16:00', 30, 'TL Oberweißbach', 0]];
  const entries = rows.map(([date, start, end, breakMinutes, note, kmTenths]) => ({
    ...L.DEFAULT_ENTRY, id: date, employerId: 'x', date, start, end, breakMinutes, note, wageCents: 1500,
    route: kmTenths ? { from: 'Zuhause', stops: ['Kunde'], roundTrip: true, kmTenths, rateMillis: 300 } : null,
  }));
  return {
    person, year: 2027, month: 1, yearly, template, entries, travel: yearly, wageCents: 1500,
    employer: { name: employerName, street: 'Musterstraße 1', postalCode: '12345', city: 'Musterstadt' },
    signEmployee: false, signEmployer: true, signature: null, texts: L.templateTexts(settings, template),
  };
}

// ---------------------------------------------------------------------------
// Jahresübersicht nach dem Aufbau der Numbers-Tabelle: Monat · Gearbeitet · Ausgezahlt · Überstunden · Bemerkung.
export function yearTablePDF(jsPDF, d) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const texts = d.texts || L.templateTexts({}, 'yearly');
  const s = d.summary;
  const W = 210, mx = 16;
  const h = m => L.decimalHours(m);
  const signed = m => (m > 0 ? '+' : m < 0 ? '-' : '') + L.decimalHours(Math.abs(m));

  doc.setFont('helvetica', 'bold').setFontSize(20).text(`${texts.title} ${d.year}`, mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80);
  doc.text(`${d.employer.name}${d.person ? ' · ' + d.person : ''}`, mx, 29);
  const wageText = s.wages.length === 1 ? L.euro(s.wages[0]) : s.wages.length ? s.wages.map(w => L.euro(w)).join(' / ') : '–';
  doc.setFontSize(8.5).setTextColor(110).text('Stundenlohn', W - mx, 18, { align: 'right' });
  doc.setFontSize(12).setTextColor(0).setFont('helvetica', 'bold').text(wageText, W - mx, 24, { align: 'right' });
  doc.setLineWidth(0.5).line(mx, 34, W - mx, 34);

  // Wechselt der Stundenlohn im Jahr, steht er als eigene Spalte bei jedem Monat.
  const perMonth = s.wages.length > 1;
  const cols = perMonth
    ? [['Monat', 28, 'left'], ['Stundenlohn', 22, 'right'], ['Gearbeitet', 24, 'right'], ['Ausgezahlt', 24, 'right'], ['Überstunden', 26, 'right'], ['Bemerkung', 54, 'left']]
    : [['Monat', 30, 'left'], ['Gearbeitet', 26, 'right'], ['Ausgezahlt', 26, 'right'], ['Überstunden', 28, 'right'], ['Bemerkung', 68, 'left']];
  const c0 = perMonth ? 1 : 0; // Versatz der Zahlenspalten
  let y = 42, x = mx;
  doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
  cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y, a); x += w; });
  doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 2.2, W - mx, y + 2.2);
  y += 2.2;
  for (const m of s.months) {
    // Bemerkung vollständig: wird umgebrochen, die Zeile wird so hoch wie nötig
    doc.setFont('helvetica', 'normal').setFontSize(8.5);
    const noteL = m.note ? doc.splitTextToSize(m.note, cols[c0 + 4][1] - 3.2) : [];
    const rh = Math.max(8.2, 8.2 + (noteL.length - 1) * 3.6);
    const base = y + 5.4;
    x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(m.worked || m.closed ? 0 : 150);
    cellText(doc, L.MONTH_NAMES[m.month - 1], x, cols[0][1], base, 'left'); x += cols[0][1];
    doc.setFont('helvetica', 'normal');
    if (perMonth) { cellText(doc, (m.worked || m.closed) && m.wage ? L.euro(m.wage) : '–', x, cols[1][1], base, 'right'); x += cols[1][1]; }
    cellText(doc, m.worked || m.closed ? h(m.worked) : '–', x, cols[c0 + 1][1], base, 'right'); x += cols[c0 + 1][1];
    if (m.closed) {
      cellText(doc, h(m.paid), x, cols[c0 + 2][1], base, 'right'); x += cols[c0 + 2][1];
      doc.setFont('helvetica', 'bold');
      cellText(doc, signed(m.overtime), x, cols[c0 + 3][1], base, 'right'); x += cols[c0 + 3][1];
      doc.setFont('helvetica', 'normal');
    } else {
      doc.setTextColor(150);
      cellText(doc, m.worked ? 'offen' : '–', x, cols[c0 + 2][1], base, 'right'); x += cols[c0 + 2][1];
      cellText(doc, m.worked ? 'offen' : '–', x, cols[c0 + 3][1], base, 'right'); x += cols[c0 + 3][1];
      doc.setTextColor(0);
    }
    doc.setFontSize(8.5);
    doc.__span?.(x, cols[c0 + 4][1], base);
    noteL.forEach((t, k) => doc.text(t, x + 1.6, base + k * 3.6));
    y += rh;
    doc.setLineWidth(0.15).setDrawColor(190).line(mx, y, W - mx, y).setDrawColor(0);
  }
  const t = s.totals;
  const totalRow = (label, vals, bold, size) => {
    x = mx;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    [label, ...(perMonth ? [''] : []), ...vals].forEach((v, i) => { cellText(doc, v, x, cols[i][1], y + 5.6, cols[i][2]); x += cols[i][1]; });
    y += 8.2;
  };
  doc.setLineWidth(0.6).line(mx, y, W - mx, y);
  totalRow('Stunden', [h(t.worked), h(t.paid), signed(t.overtime)], true, 10.5);
  totalRow('in Euro', [L.euro(t.workedCents), L.euro(t.paidCents), L.euro(t.overtimeCents)], true, 10.5);

  // Kennzahlen zum Überstundenkonto (bei sehr langen Bemerkungen auf der nächsten Seite)
  if (y + 70 > 250) { doc.addPage(); y = 12; }
  y += 8;
  const carry = L.carryValue(s);
  const boxes = [[`Überstunden aus ${d.year - 1}`, L.hours(s.carryIn)], [`Überstunden ${d.year}`, (t.overtime + s.corrections + s.conversion > 0 ? '+' : '') + L.hours(t.overtime + s.corrections + s.conversion)],
    [`Übertrag ins Jahr ${d.year + 1}`, L.hours(s.endBalance), s.endBalance && carry.wage ? `Wert ${L.euro(carry.cents)} (${L.euro(carry.wage)}/h)` : '']];
  const gap = 5, bw = (W - 2 * mx - 2 * gap) / 3;
  boxes.forEach(([k, v, sub], i) => {
    const bx = mx + i * (bw + gap);
    doc.setLineWidth(i === 2 ? 0.6 : 0.25).roundedRect(bx, y, bw, 22, 2, 2);
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100).text(k, bx + 4, y + 5.8);
    doc.setFont('helvetica', 'bold').setFontSize(14).setTextColor(0).text(v, bx + 4, y + 13.8);
    if (sub) doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(60).text(sub, bx + 4, y + 19).setTextColor(0);
  });
  y += 30;
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100);
  const notes = [
    'Überstunden = gearbeitete minus ausgezahlte Stunden des abgeschlossenen Monats. Negative Werte sind Ausgleich aus dem Überstundenkonto.',
    perMonth ? 'Der Stundenlohn hat sich im Jahr geändert. Die Euro-Werte sind mit dem Stundenlohn des jeweiligen Monats gerechnet.' : '',
    s.corrections ? `Manuelle Korrekturen am Überstundenkonto ${d.year}: ${(s.corrections > 0 ? '+' : '') + L.hours(s.corrections)}.` : '',
    ...s.conversions.map(c => `Neuer Stundenlohn ab ${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.${c.date.slice(0, 4)}: Überstundenkonto ${L.hours(c.before)} zu ${L.euro(c.oldWage)} (= ${L.euro(L.payCents(c.before, c.oldWage))}) wertgleich umgerechnet auf ${L.hours(c.after)} zu ${L.euro(c.newWage)}${Math.abs(c.exact - c.after) > 1e-6 ? ' (auf die Viertelstunde zu deinen Gunsten aufgerundet)' : ''}.`),
    s.months.some(m => m.ownWage) ? 'Tage mit anderem Stundenlohn sind wertgleich in Stunden zum Monatslohn umgerechnet (siehe Bemerkungen).' : '',
    s.months.some(m => m.worked && !m.closed) ? '„offen“: Monat ist noch nicht abgeschlossen.' : '',
    ...noteLines(texts.notes),
  ].filter(Boolean);
  notes.forEach(line => { doc.splitTextToSize(line, W - 2 * mx).forEach(l => { doc.text(l, mx, y); y += 4.2; }); });
  doc.setTextColor(0);
  // Sonderleistungen des Jahres mit Stand zum Jahresende
  const ys = d.yearSpecials || [];
  if (ys.length) {
    if (y + 16 + ys.length * 6.4 > 250) { doc.addPage(); y = 16; } else y += 5;
    doc.setFont('helvetica', 'bold').setFontSize(11).text(`Sonderleistungen ${d.year}`, mx, y); y += 3;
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
  if (y > 250) doc.addPage(); // Unterschriften nicht überdecken
  signatures(doc, mx, W - mx, 272, d);
  footer(doc, `${d.employer.name} · ${texts.title} ${d.year}`);
  return doc;
}
