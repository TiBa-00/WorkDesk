// PDF-Vorlagen. Neutral und druckfreundlich: weiß, keine Farbflächen (Konzept 10.1).
import * as L from './logic.js';
// Jahresübersicht mit Überstundenkonto steht in yearpdf.js (Datei sonst zu groß zum Hochladen)
import { yearTablePDF, euroYearPDF } from './yearpdf.js';
import { specialsBlock, defsFor } from './infobox.js';
import * as G from './gehalt.js';
import { addSalaryPage, salaryYearPDF } from './gehaltpdf.js'; // Abrechnungsart „Gehalt“
export { specialsBlock, defsFor, otHeader, otSection, flowTable, frameClose, remarkBox };

const fmtWage = cents => (cents % 100 === 0 ? String(cents / 100) : L.formatAmount(cents, 100, 2)) + ' €/h';

export function fit(doc, text, width) {
  let s = String(text || '');
  if (doc.getTextWidth(s) <= width) return s;
  while (s.length && doc.getTextWidth(s + '…') > width) s = s.slice(0, -1);
  return s + '…';
}

export function cellText(doc, text, x, w, y, align, pad = 1.6) {
  doc.__span?.(x, w, y);
  const s = fit(doc, text, w - 2 * pad);
  if (align === 'right') doc.text(s, x + w - pad, y, { align: 'right' });
  else if (align === 'center') doc.text(s, x + w / 2, y, { align: 'center' });
  else doc.text(s, x + pad, y);
}

/**
 * Zelle mit fester Höhe (Sauerwald-Vorlage, Tabellen mit fester Zeilenhöhe): passt der Text nicht,
 * erst kleinere Schrift, dann zweizeilig; nur wenn auch das nicht reicht, am Ende gekürzt.
 */
function shrinkCell(doc, text, x, w, yTop, h, size, pad = 1.6) {
  const inner = w - 2 * pad;
  text = String(text || '');
  for (const s of [size, size - 1, size - 2]) {
    doc.setFontSize(s);
    if (doc.getTextWidth(text) <= inner) { cellText(doc, text, x, w, yTop + h - 1.9, 'left', pad); doc.setFontSize(size); return; }
  }
  let s2 = Math.min(7.5, size - 2), lh = s2 * 0.3528 * 1.08;
  doc.setFontSize(s2);
  let lines = doc.splitTextToSize(text, inner);
  if (lines.length > 2) { s2 = 7; lh = s2 * 0.3528 * 1.08; doc.setFontSize(s2); lines = doc.splitTextToSize(text, inner); }
  const max = Math.max(2, Math.floor((h - 0.8) / lh));
  if (lines.length > max) lines = [...lines.slice(0, max - 1), fit(doc, lines.slice(max - 1).join(' '), inner)];
  const b1 = yTop + (h - lines.length * lh) / 2 + lh * 0.78;
  lines.forEach((t, i) => { doc.__span?.(x, w, b1 + i * lh); doc.text(t, x + pad, b1 + i * lh); });
  doc.setFontSize(size);
}

export function footer(doc, label) {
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

export const noteLines = notes => String(notes || '').split('\n').map(s => s.trim()).filter(Boolean);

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
    const part = { start: e.start, end: e.end, breakMinutes: e.breakMinutes || 0 };
    if (!prev) days.set(d, { notes: [note].filter(Boolean), start: e.start, end: e.end, breakMinutes: e.breakMinutes || 0, minutes, split: !!e.splitPart, cents, own: !!e.ownWage, ownMinutes: e.ownWage ? minutes : 0, parts: [part] });
    else {
      prev.parts.push(part);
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

/**
 * Sauerwald-Zettel hat keine Pausenspalte: steht zwischen Beginn und Ende mehr als gearbeitet (Pause oder Lücke
 * zwischen zwei Einträgen), steht im PDF als Ende „Beginn + gearbeitete Zeit“. Gibt das neue Ende zurück oder null.
 */
function shownEnd(x) {
  const s = L.timeToMinutes(x.start), e = L.timeToMinutes(x.end);
  if (s === null || e === null) return null;
  const span = e - s > 0 ? e - s : e - s + 1440;
  return span === x.minutes ? null : L.minutesToTime((s + x.minutes) % 1440);
}

/** Überstundenblatt (nur Sauerwald): Tage mit Pause bzw. Lücke mit den tatsächlichen Zeiten und dem Eintrag im Stundenzettel. */
export function pauseDays(d) {
  if (d.template !== 'sauerwald') return [];
  const alloc = new Set((d.allocations || []).map(a => L.parseDate(a.date).day));
  return [...byDay(d.entries)].filter(([day, x]) => !alloc.has(day) && shownEnd(x)).sort((a, b) => a[0] - b[0]).map(([day, x]) => {
    const s0 = L.timeToMinutes(x.start), e0 = L.timeToMinutes(x.end);
    const pause = (e0 - s0 > 0 ? e0 - s0 : e0 - s0 + 1440) - x.minutes; // eingetragene Pausen und Lücken zwischen Einträgen
    return { date: `${d.year}-${pad2(d.month)}-${pad2(day)}`, note: x.notes.join('; '), start: x.start, end: x.end, pause, minutes: x.minutes, shown: shownEnd(x) };
  });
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
export function signatures(doc, x1, x2, y, d, maxH = 11, employerLeft = false) {
  const w = (x2 - x1 - 16) / 2;
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110).setLineWidth(0.3);
  if (d.signEmployee !== false) {
    const x = employerLeft ? x2 - w : d.signEmployer === false ? x2 - w : x1;
    doc.line(x, y, x + w, y);
    doc.text('Datum, Unterschrift Mitarbeiter', x, y + 4);
    if (d.signature) {
      doc.setFontSize(10).setTextColor(0).text(today(), x + 1, y - 1.6);
      drawSignature(doc, d.signature, x + 24, y, Math.min(w - 26, 46), maxH); // nicht in den Text darüber ragen
      doc.setFontSize(8.5).setTextColor(110);
    }
  }
  if (d.signEmployer !== false) {
    const x = employerLeft ? x1 : x2 - w;
    doc.line(x, y, x + w, y);
    doc.text('Datum, Unterschrift Arbeitgeber', x, y + 4);
  }
  doc.setTextColor(0);
}

/** Saison: „Jahres…“ im Titel wird „Saison…“ (Jahresübersicht → Saisonübersicht, Jahresbericht → Saisonbericht). */
const seasonTexts = (t, season) => (season ? { ...t, title: String(t.title || '').replace(/^Jahres/, 'Saison').replace(/^Jahr\b/, 'Saison') } : t);

/** Daten für eine Abrechnung: Einträge des Monats bzw. Jahres mit dem jeweils gültigen Lohn und Kilometersatz. */
export function reportData(state, employer, year, month, yearly, template = employer.template) {
  // Jahr bzw. Saison (Startmonat des Arbeitgebers); year ist beim Jahresbericht der Schlüssel des Zeitraums
  const per = L.period(employer, year);
  const prefix = yearly ? per : `${year}-${String(month).padStart(2, '0')}-`;
  const inScope = date => (yearly ? L.inPeriod(per, date) : date.startsWith(prefix));
  const entries = state.entries
    .filter(e => e.employerId === employer.id && inScope(e.date))
    .map(e => {
      const p = L.parseDate(e.date);
      const s = L.settingsFor(employer, p.year, p.month);
      // eigener Stundenlohn für diesen Eintrag bleibt erhalten (ownWage), sonst der des Monats
      return { ...e, wageCents: e.wageCents > 0 ? e.wageCents : s?.hourlyWageCents || 0, ownWage: e.wageCents > 0, route: e.route ? { ...e.route, rateMillis: s?.kilometerRateMillis || 0 } : null };
    });
  return {
    person: state.settings.personName || '', year, month, yearly, employer, entries, template,
    markedDays: entries.filter(e => e.marked && !yearly).map(e => L.parseDate(e.date).day), // grün in der Vorschau (auch für Tage, die aufs Konto gehen)
    travel: employer.travelEnabled || entries.some(e => e.route?.kmTenths),
    wageCents: (yearly ? L.settingsFor(employer, per.months[11].year, per.months[11].month) : L.settingsFor(employer, year, month))?.hourlyWageCents || 0,
    period: per,
    signEmployee: employer.signEmployee, signEmployer: employer.signEmployer,
    signature: employer.autoSign && (employer.signEmployee || template === 'sauerwald') ? state.settings.signature : null,
    texts: seasonTexts(L.templateTexts(state.settings, yearly ? 'yearly' : template), yearly && L.isSeason(employer)),
    summary: yearly && template !== 'yearly' ? L.yearSummary(state, employer, year) : null,
    // Jahresabrechnung ohne Überstundenkonto: Sonderleistungen werden vom Verdienst abgezogen
    specials: template === 'yearly' ? L.specialsIn(state, employer.id, prefix) : [],
    // Jahresabrechnung in Euro: Übertrag, Geld erhalten, Auslagen, Korrekturen → Auszuzahlen
    account: template === 'yearly' && yearly ? L.yearAccount(state, employer, year) : null,
    yearSpecials: yearly && template !== 'yearly' ? L.yearSpecialsReport(state, employer, year) : [],
    yearAdvances: yearly && template !== 'yearly' ? L.yearAdvancesReport(state, employer, year) : [],
    salary: G.isSalaried(employer) ? (yearly ? G.salaryYear(state, employer, year) : G.salaryMonth(state, employer, year, month)) : null,
    salaryHistory: G.isSalaried(employer) && !yearly ? G.salaryHistory(state, employer, year, month) : null,
  };
}

export function reportFileName(d, ext) {
  const what = d.yearly ? `${d.period ? d.period.word : 'Jahres'}übersicht ${d.period ? d.period.label.replace('/', '-') : d.year}` : `Stundenzettel ${L.MONTH_NAMES[d.month - 1]} ${d.year}`;
  return L.safeFileName(`${d.employer.name} ${what}`) + '.' + ext;
}

/** Passendes PDF: Jahr → Übersicht; Monat → Vorlage des Arbeitgebers (Jahresvorlage → Monatsübersicht). */
export function buildPDF(jsPDF, d, overrides = null) {
  const texts = [];
  const J = trackedPDF(jsPDF, overrides, texts);
  const doc = d.salary ? (d.yearly ? salaryYearPDF(J, d) : monthlyPDF(J, d)) : d.yearly && d.summary ? yearTablePDF(J, d)
    : d.yearly ? euroYearPDF(J, d) : d.template === 'yearly' ? overviewPDF(J, d)
    : d.template === 'sauerwald' ? sauerwaldPDF(J, d) : monthlyPDF(J, d);
  doc.__mainPages = doc.getNumberOfPages(); // danach: Überstundenblatt bzw. Verrechnung (als eigene PDF teilbar)
  if (d.salary && !d.yearly) addSalaryPage(doc, d); // Gehalt: Übersicht mit Stundenlohn statt Überstundenblatt
  else if (d.overtime && !d.payLater) addOvertimePage(doc, d);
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
const MARK_FILL = [200, 240, 205]; // grün: selbst markierter Arbeitstag – nur in der Vorschau
/** Zeile hinterlegen; zwei Farben (markiert + gelb/orange/blau) abwechselnd als Streifen. */
export function fillRow(doc, x, y, w, h, fills) {
  if (!fills.length) return;
  if (fills.length === 1) { doc.setFillColor(...fills[0]).rect(x, y, w, h, 'F'); return; }
  for (let sx = x, i = 0; sx < x + w; sx += 5, i++) doc.setFillColor(...fills[i % 2]).rect(sx, y, Math.min(5, x + w - sx), h, 'F');
}
/** Farben eines Tages: gelb/blau/orange wie bisher, dazu grün, wenn markiert (beides nur in der Vorschau, gelb bei „Nichts auszahlen“ auch im PDF). */
const dayFills = (d, base, day) => [...(d.previewMarks && d.markedDays?.includes(day) ? [MARK_FILL] : []), ...(base ? [base] : [])];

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
export const signedHm = m => (m > 0 ? '+' : '') + hm(m);

const ddmm = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const pad2 = n => String(n).padStart(2, '0');

// Überstundenblätter: jeder Abschnitt in einem Rahmen (wie der Info-Kasten). otSection öffnet, frameClose schließt.
let FR = null;
export const resetFrame = () => { FR = null; }; // neues Blatt ohne offenen Rahmen
function frameClose(doc, y) {
  if (!FR) return y;
  const now = doc.getNumberOfPages(), y1 = y + 3.5;
  const strong = FR.strong, fw = FR.width || 182; // schmale Tabellen: Rahmen nur so breit wie nötig
  const draw = (a, b) => doc.setDrawColor(strong ? 70 : 150).setLineWidth(strong ? 0.8 : 0.35).roundedRect(14, a, fw, b - a, 2, 2, 'S').setDrawColor(0).setLineWidth(0.2);
  // Hervorgehoben (Kontoauszug): ganz leicht grau hinterlegt – im PDF vor den Text gesetzt, damit alles lesbar bleibt
  const under = (pg, at, a, b) => {
    const content = doc.internal.pages[pg], n = content.length;
    doc.setPage(pg); doc.setFillColor(243, 243, 243).roundedRect(14, a, 182, b - a, 2, 2, 'F');
    content.splice(at, 0, 'q', ...content.splice(n), 'Q');
  };
  const segs = [];
  for (let pg = FR.page; pg <= now; pg++) segs.push([pg, pg === FR.page ? FR.y0 : 12, pg === now ? y1 : 264]);
  for (const [pg, a, b] of segs) { if (strong) under(pg, pg === FR.page ? FR.at : 0, a, b); doc.setPage(pg); draw(a, b); }
  doc.setPage(now);
  FR = null;
  return y1;
}

/**
 * Tabelle mit umbrechender Textspalte (Spalte wrap) und Seitenumbruch (Kopf wird wiederholt).
 * rows: { cells, bold, muted, fill, rule }. Gibt das neue y zurück.
 */
function flowTable(doc, cols, rows, y, { mx = 18, wrap = 1, size = 9.5, base = 6.6, limit = 262, cont = '' } = {}) {
  const tw = cols.reduce((s, c) => s + c[1], 0);
  const lh = size * 0.3528 * 1.15;
  const hh = cols.some(c => c[0].includes('\n')) ? 9.6 : 6.5; // Spaltenkopf mit „\n“ zweizeilig, unten bündig
  const head = () => {
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w, a]) => { const ls = t.split('\n'); ls.forEach((l, k) => cellText(doc, l, x, w, y + hh - 2 - (ls.length - 1 - k) * 3.4, a)); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + hh, mx + tw, y + hh);
    y += hh;
  };
  head();
  for (const r of rows) {
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(size);
    const lines = doc.splitTextToSize(String(r.cells[wrap] ?? ''), cols[wrap][1] - 3.2);
    const subW = tw - cols.slice(0, wrap).reduce((s, c) => s + c[1], 0) - 3.2;
    const subL = r.sub ? (doc.setFontSize(7.6), doc.splitTextToSize(r.sub, subW)) : [];
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(size);
    const rh = Math.max(base, lines.length * lh + 2.6) + subL.length * 3.3;
    if (y + rh > limit) { // neue Seite: Titel „(Fortsetzung)“ und Kopfzeile wiederholen
      doc.addPage('a4', 'portrait'); y = 18;
      if (cont) { doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(0).text(`${cont} (Fortsetzung)`, mx, y); y += 2.5; }
      head(); doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(size);
    }
    if (r.fills?.length) fillRow(doc, mx, y, tw, rh, r.fills);
    else if (r.fill) doc.setFillColor(...r.fill).rect(mx, y, tw, rh, 'F');
    const b = y + base - 1.9;
    let x = mx;
    doc.setTextColor(r.muted ? 120 : 0);
    if (r.span) doc.text(String(r.span), mx + 1.6, b); // Zwischenüberschrift über die ganze Zeile, ganz links
    else cols.forEach(([, w, a], i) => {
      if (i === wrap) lines.forEach((t, k) => { doc.__span?.(x, w, b + k * lh); doc.text(t, x + 1.6, b + k * lh); });
      else { if (r.dim === i) doc.setTextColor(150); cellText(doc, r.cells[i] ?? '', x, w, b, a); doc.setTextColor(r.muted ? 120 : 0); }
      x += w;
    });
    if (subL.length) { // Zeile darunter: grauer Kommentar, oder (subValue) normale Umrechnung mit Wert in der letzten Spalte
      const sx = mx + cols.slice(0, wrap).reduce((s, c) => s + c[1], 0) + 1.6, sy = b + lines.length * lh - lh + 3.6;
      doc.setFont('helvetica', 'normal').setFontSize(7.6).setTextColor(r.subValue ? 30 : 110);
      subL.forEach((t, k) => doc.text(t, sx, sy + k * 3.3));
      if (r.subValue) { doc.setFontSize(size); cellText(doc, r.subValue, mx + tw - cols.at(-1)[1], cols.at(-1)[1], sy, cols.at(-1)[2]); }
    }
    doc.setTextColor(0);
    y += rh;
    doc.setLineWidth(r.rule || 0.15).setDrawColor(r.rule ? 0 : 200).line(mx, y, mx + tw, y).setDrawColor(0);
  }
  return y;
}

/** Dauerhinweis unten auf jedem Überstundenblatt: warum aus Euro-Beträgen glatte Stunden werden. */
const roundingNote = d => `Alle Stunden auf ${L.unit(d.employer) === 15 ? 'Viertelstunden' : 'volle Minuten'} gerundet.`;

/**
 * Kopf der Überstunden-Seiten: Titel mit Monat und Jahr groß, darunter grau Arbeitgeber und Name; rechts Stundenlohn und Stand.
 * Monat und Jahr immer groß in der zweiten Zeile (jeden Monat gleich, egal wie lang der Monatsname ist).
 * Gibt zurück, um wie viel der Kopf dadurch höher wird (mm).
 */
function otHeader(doc, d, title, sub, right) {
  const W = 210, mx = 18, dy = 8.5;
  doc.setFont('helvetica', 'bold').setFontSize(20).setTextColor(0).text(title, mx, 22);
  doc.text(`${L.MONTH_NAMES[d.month - 1]} ${d.year}`, mx, 30.5);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(sub, mx, 29 + dy);
  right.forEach(([k, v], i) => {
    doc.setFontSize(8.5).setTextColor(110).text(k, W - mx - 62, 17 + i * 6);
    doc.setFontSize(10).setTextColor(0).text(v, W - mx, 17 + i * 6, { align: 'right' });
  });
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34 + dy, W - mx, 34 + dy);
  return dy;
}

/** Abschnittstitel; bei wenig Platz vorher neue Seite. Gibt y (Tabellenanfang) zurück. */
function otSection(doc, text, y, need = 30, strong = false, width = 182) {
  y = frameClose(doc, y);
  if (y + need > 258) { doc.addPage('a4', 'portrait'); y = 14; }
  y += 11;
  const page = doc.getNumberOfPages();
  FR = { page, y0: y - 7, strong, width, at: doc.internal.pages[page].length }; // at: hier kommt beim Schließen der graue Hintergrund hin
  doc.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(0).text(text, 18, y);
  return y + 2.5;
}

/**
 * Überstundenkonto für den Chef: Kontoauszug des Monats (Übertrag → Buchungen → neuer Stand),
 * dann nicht ausgezahlte Tage, Überstundenverrechnung, offene Sonderleistungen, Jahresverlauf, Bemerkung.
 * Kommt bei jeder Monatsabrechnung, auch wenn sich nichts geändert hat.
 */
export function addOvertimePage(doc, d) {
  FR = null; // kein offener Rahmen aus einem anderen PDF
  const o = d.overtime;
  doc.addPage('a4', 'portrait');
  const W = 210, mx = 18;
  const monthName = L.MONTH_NAMES[d.month - 1];
  const prevName = L.MONTH_NAMES[(d.month + 10) % 12];
  const last = `${d.year}-${pad2(d.month)}-${pad2(L.daysInMonth(d.year, d.month))}`;
  const prevLast = d.month === 1 ? `${d.year - 1}-12-31` : `${d.year}-${pad2(d.month - 1)}-${pad2(L.daysInMonth(d.year, d.month - 1))}`;
  const conv = o.conv || [];
  const moves = o.moves || [];
  // Stand Ende Vormonat: ohne Lohn-Umrechnung und ohne Korrekturen/Zahlungen dieses Monats (die stehen als eigene Zeilen da)
  const before = o.before - conv.reduce((s, t) => s + t.minutes, 0) - moves.reduce((s, t) => s + t.minutes, 0);
  const change = o.after - before;
  const paidCents = o.paidCents ?? L.payCents(o.paid, o.wageCents);

  const dy = otHeader(doc, d, 'Überstundenkonto', `${d.employer.name}${d.person ? ' · ' + d.person : ''}${o.preview ? ' · Zwischenstand, noch nicht abgerechnet' : ''}`,
    [['Stundenlohn', L.euro(o.wageCents)], [o.preview ? 'Stand jetzt' : 'Neuer Stand', hm(o.after)]]);

  let y = 35 + dy;
  // 0) Überstundenverrechnung immer ganz oben: Tage ohne Arbeit, mit Überstunden bezahlt
  if (o.allocations?.length) {
    y = otSection(doc, 'Überstunden genommen', y, 30, false, 4 + 104 + 4); // Rahmen so breit wie die Tabelle
    const arows = o.allocations.map(a => ({ cells: [a.date.split('-').reverse().join('.'), ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][L.parseDate(a.date).weekday], hm(a.minutes)] }));
    arows.push({ cells: ['Summe', '', hm(o.allocations.reduce((s, a) => s + a.minutes, 0))], bold: true });
    y = flowTable(doc, [['Datum', 40, 'left'], ['Tag', 30, 'left'], ['Stunden', 34, 'right']], arows, y);
    y = paragraph(doc, 'Tage nicht gearbeitet.', y + 4.5, W, mx, { size: 8, lh: 3.8, color: 100 });
  }

  // 1) Gearbeitet, nicht ausgezahlt (aufs Überstundenkonto) – zuerst, dann versteht man den Kontoauszug
  if (o.banked?.length) {
    y = otSection(doc, 'Gearbeitet, nicht ausgezahlt (aufs Überstundenkonto)', y);
    const eq = e => (e.ownWage ? L.equivMinutes(d.employer, e, o.wageCents) : L.entryMinutes(e));
    const brows = o.banked.map(e => {
      const p = L.parseDate(e.date), fills = d.previewMarks ? [...(e.marked ? [MARK_FILL] : []), SPLIT_FILL] : [];
      const own = e.ownWage && e.wageCents !== o.wageCents; // anderer Stundenlohn: wertgleich umgerechnet, damit wird weitergerechnet
      return { cells: [`${L.WEEKDAYS_SHORT[p.weekday]} ${ddmm(e.date)}`, e.ownWage ? `${e.note || ''} (${fmtWage(e.wageCents)})` : e.note || '', L.shortTime(e.start), L.shortTime(e.end), e.breakMinutes ? `${e.breakMinutes} min` : '–',
        own ? `(${L.decimalHours(L.entryMinutes(e))})` : L.decimalHours(L.entryMinutes(e))], fills, dim: own ? 5 : undefined,
      sub: own ? `${hm(L.entryMinutes(e))} zu ${fmtWage(e.wageCents)} entsprechen ${hm(eq(e))} zu ${fmtWage(o.wageCents)} (gleicher Geldwert)` : '', subValue: own ? L.decimalHours(eq(e)) : '' };
    });
    brows.push({ cells: ['Summe', '', '', '', '', L.decimalHours(o.banked.reduce((s, e) => s + eq(e), 0))], bold: true });
    y = flowTable(doc, [['Datum', 24, 'left'], ['Tätigkeit / Bemerkung', 78, 'left'], ['Beginn', 18, 'center'], ['Ende', 18, 'center'], ['Pause', 14, 'center'], ['Stunden', 22, 'right']], brows, y, { cont: 'Gearbeitet, nicht ausgezahlt' });
    y = paragraph(doc, 'Tatsächlich gearbeitet. Diese Tage stehen nicht im Stundenzettel, sie wurden dem Überstundenkonto gutgeschrieben.', y + 4.5, W, mx, { size: 8, lh: 3.8, color: 100 });
  }

  // Sauerwald: Tage mit Pause – der Stundenzettel hat keine Pausenspalte, dort ist die Endzeit um die Pause früher
  const pauses = pauseDays(d);
  if (pauses.length) {
    y = otSection(doc, 'Bemerkung zu Pausen', y, 26 + pauses.length * 6.6);
    y = flowTable(doc, [['Datum', 22, 'left'], ['Tätigkeit', 60, 'left'], ['Beginn', 16, 'center'], ['Ende', 16, 'center'], ['Pause', 16, 'center'], ['Stunden', 18, 'right'], ['Stundenzettel', 26, 'right']],
      pauses.map(p => ({ cells: [`${L.WEEKDAYS_SHORT[L.parseDate(p.date).weekday]} ${ddmm(p.date)}`, p.note, L.shortTime(p.start), L.shortTime(p.end), `${p.pause} min`, L.decimalHours(p.minutes), `${L.shortTime(p.start)}–${L.shortTime(p.shown)}`] })),
      y, { cont: 'Bemerkung zu Pausen' });
    y = paragraph(doc, 'Der Stundenzettel hat keine Spalte für Pausen. Dort ist deshalb die Endzeit um die Pause früher eingetragen – die Stunden sind gleich.', y + 4, W, mx, { size: 8, lh: 3.8, color: 100 });
  }

  // 2) Kontoauszug
  y = otSection(doc, `Kontoauszug ${monthName}${o.preview ? ' (Zwischenstand)' : ''}`, y, 50, true); // hervorgehoben: das Wichtigste
  let run = before;
  const rows = [{ cells: [ddmm(prevLast), `Übertrag aus ${prevName}`, '', hm(before)], bold: true }];
  for (const t of conv) {
    run += t.minutes;
    rows.push({ cells: [ddmm(t.date), `Neuer Stundenlohn: ${hm(t.before)} zu ${L.euro(t.oldWage)} = ${hm(t.after)} zu ${L.euro(t.newWage)} (gleicher Geldwert ${L.euro(L.payCents(t.before, t.oldWage))}${Math.abs(t.exact - t.after) > 1e-6 ? ', auf Viertelstunden gerundet' : ''})`, signedHm(t.minutes), hm(run)] });
  }
  const evs = [...(o.specials || []).map(x => ({ date: x.date || last, min: -x.minutes, text: L.isAdvance(x)
    ? `Auslage (vom Mitarbeiter vorgestreckt): ${x.description} (${L.euro(x.amountCents)} = ${signedHm(-x.minutes)})`
    : `Sonderleistung erhalten: ${x.description} (${L.euro(x.amountCents)} = ${hm(x.minutes)})` })),
    ...moves.map(t => ({ date: t.date, text: t.kind === 'payment' ? `Geld erhalten: ${L.euro(t.amountCents || 0)}` : t.note || 'Korrektur', min: t.minutes }))]
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const ev of evs) { run += ev.min; rows.push({ cells: [ddmm(ev.date), ev.text, signedHm(ev.min), hm(run)] }); }
  const diff = o.worked - o.paid;
  run += diff;
  const own = [...new Map([...(d.entries || []), ...(o.banked || [])].filter(x => x.ownWage).map(x => [x.id, x])).values()].sort((a, b) => a.date.localeCompare(b.date));
  const wq = own.length ? ' (wertgleich)' : '';
  if (o.preview) rows.push({ cells: ['', `Bisher gearbeitet ${hm(o.worked)}${wq} – noch nicht abgerechnet (was ausgezahlt wird und was aufs Konto geht, steht erst bei der Abrechnung fest)`, '–', hm(run)] });
  else rows.push({ cells: [ddmm(last), o.credited ? `Gearbeitet ${hm(o.worked)}${wq}, nichts ausgezahlt – alles aufs Überstundenkonto`
    : diff < 0 ? `Gearbeitet ${hm(o.worked)}${wq}, ausgezahlt ${hm(o.paid)} (${L.euro(paidCents)}) – Rest vom Überstundenkonto`
      : `Gearbeitet ${hm(o.worked)}${wq}, ausgezahlt ${hm(o.paid)} (${L.euro(paidCents)})`, diff ? signedHm(diff) : '±0,00 h', hm(run)] });
  rows.push({ cells: [o.preview ? '' : ddmm(last), o.preview ? 'Stand jetzt' : 'Neuer Stand', '', hm(o.after)], bold: true, fill: [226, 226, 226], rule: 0.5 });
  if (o.wageCents && o.after) rows.push({ cells: ['', `Wert des Kontos (${hm(o.after)} × ${L.euro(o.wageCents)})`, '', L.euro(L.payCents(o.after, o.wageCents))], bold: true, rule: 0.5 });
  y = flowTable(doc, [['Datum', 22, 'left'], ['Vorgang', 104, 'left'], ['Stunden\nZu-/Abgang', 24, 'right'], ['Stand', 24, 'right']], rows, y, { cont: `Kontoauszug ${monthName}` });

  // Hinweise unter dem Kontoauszug (klein)
  const hints = [ // anderer Stundenlohn: nur für Tage auf dem Stundenzettel (aufs Konto gerutschte stehen oben mit Umrechnung)
    ...own.filter(x => !(o.banked || []).some(b => b.id === x.id)).map(x => `${ddmm(x.date)} ${x.note || 'Eintrag'}: ${hm(L.entryMinutes(x))} mit anderem Stundenlohn ${fmtWage(x.wageCents)} = ${hm(L.equivMinutes(d.employer, x, o.wageCents))} zu ${fmtWage(o.wageCents)}`),
    !change && !o.preview ? 'In diesem Monat hat sich am Überstundenkonto nichts geändert.' : '',
    o.credited ? 'Im Stundenzettel sind die nicht ausgezahlten Tage gelb markiert.' : '',
  ].filter(Boolean);
  y += 4.5;
  hints.forEach(t => { y = paragraph(doc, t, y, W, mx, { size: 8.5, lh: 4, color: 80 }); });

  // Sonderleistungen (offen, in diesem Monat erhalten oder fertig abgearbeitet) und Auslagen des Monats: ein Block
  y = frameClose(doc, y);
  y = specialsBlock(doc, o.settle?.rows || [], (o.specials || []).filter(L.isAdvance), y, W, mx,
    { first: `${d.year}-${pad2(d.month)}-01`, last, wageNow: o.wageCents, startLabel: ddmm(prevLast), doneLabel: `im ${monthName.slice(0, 3)}.`, wide: true });

  const history = (o.history || []).filter(h => h.change || h.month === d.month);
  if (history.length) {
    const per = o.period || L.period({}, d.year), season = per.months[0].month !== 1;
    y = otSection(doc, `Verlauf ${season ? per.name : per.label}`, y, 14 + (history.length + 1) * 6.2, false, 4 + 108 + 4);
    y = flowTable(doc, [['Monat', 40, 'left'], ['Veränderung', 34, 'right'], ['Stand', 34, 'right']],
      [{ cells: [`Übertrag ${season ? 'Saison ' : ''}${per.prevLabel}`, '', hm(o.carryIn)], muted: true }, ...history.map(h => ({ cells: [L.MONTH_NAMES[h.month - 1] + (season && h.year ? ` ${h.year}` : ''), h.change ? signedHm(h.change) : '–', hm(h.balance)], bold: h.month === d.month }))],
      y, { wrap: 0, size: 9.2, base: 6.2 });
  }

  y = frameClose(doc, y);
  if (o.remark) y = remarkBox(doc, o.remark, y, W, mx);
  // kurzer Hinweis links – darf neben die Unterschrift (die steht rechts), dafür keine eigene Seite
  y = paragraph(doc, roundingNote(d), y + 7, W, mx, { size: 7.8, lh: 3.6, color: 110, limit: 274 });
  if (y > 278) doc.addPage('a4', 'portrait');
  signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false }); // Überstundenblatt: nur Mitarbeiter-Unterschrift
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${d.employer.name} · Überstundenkonto ${monthName} ${d.year}`, 14, 290);
  doc.setTextColor(0);
}

/** Absatz vollständig umbrechen; reicht der Platz bis zur Unterschrift (262) nicht, auf neuer Seite weiter. Gibt y zurück. */
/** Bemerkungen zur Abrechnung: eingerahmt wie die übrigen Abschnitte, Überschrift „Bemerkung:“, jede Bemerkung ein eigener Punkt. */
function remarkBox(doc, text, y, W, mx) {
  const items = String(text).split('\n').map(t => t.trim()).filter(Boolean);
  if (!items.length) return y;
  const lh = 4.6, gap = 1.4, tw = W - 2 * mx - 5;
  doc.setFont('helvetica', 'normal').setFontSize(9.5);
  const blocks = items.map(t => doc.splitTextToSize(t, tw)), content = blocks.reduce((a, b) => a + b.length * lh + gap, 0);
  // Kasten endet spätestens bei 260 mm, über der Unterschrift (knapp: bis 2 mm näher an den Kasten darüber); sonst nächste Seite
  const pull = Math.min(2, Math.max(0, y + content + 12.5 - 260));
  y = otSection(doc, 'Bemerkung:', y - pull, content + 10.4) + 1.8;
  for (const [n, b] of blocks.entries()) {
    if (n && y + b.length * lh > 258) y = otSection(doc, 'Bemerkung: (Fortsetzung)', frameClose(doc, y - lh - gap), 20) + 1.8; // sehr viele Bemerkungen
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(0).text('•', mx + 0.5, y);
    b.forEach((t, k) => doc.text(t, mx + 5, y + k * lh));
    y += b.length * lh + gap;
  }
  return frameClose(doc, y - lh - gap - 0.3);
}

export function paragraph(doc, text, y, W, mx, { size = 10, lh = 4.8, color = 0, bold = false, limit = 262 } = {}) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
  for (const t of doc.splitTextToSize(text, W - 2 * mx)) {
    if (y > limit) { doc.addPage('a4', 'portrait'); y = 20; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color); }
    doc.text(t, mx, y); y += lh;
  }
  doc.setTextColor(0);
  return y;
}


/** Verrechnung der Euro-Jahresabrechnung (z. B. ViBa): Abschnitte mit Zwischensumme, unten Strich und „Auszuzahlen“. Gibt die Anfangsseite zurück. */
export function ledgerTable(doc, acct, total, y, W, H, mx, header) {
  const tw = W - 2 * mx, cols = [['Datum', 24, 'left'], ['Beschreibung', 92, 'left'], ['Art / Notiz', tw - 24 - 92 - 34, 'left'], ['Betrag', 34, 'right']];
  const day = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  const room = need => { if (y + need > H - 34) { doc.addPage(); header(); y = 44; } };
  const row = (vals, { bold = false, line = 'thin', size = 9 } = {}) => {
    room(7);
    let x = mx;
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    vals.forEach((v, i) => { if (v) cellText(doc, v, x, cols[i][1], y + 4.4, cols[i][2]); x += cols[i][1]; });
    y += 6.2;
    if (line === 'thin') doc.setLineWidth(0.15).setDrawColor(205).line(mx, y, mx + tw, y).setDrawColor(0);
  };
  const strong = (label, amount, width = 0.35) => { room(8); doc.setLineWidth(width).line(mx, y, mx + tw, y); row(['', label, '', amount], { bold: true, line: 'none', size: width > 0.4 ? 10.5 : 9 }); };
  const groups = [acct.specials.length, ...['received', 'advance', 'correction'].map(k => acct.money.filter(x => x.kind === k).length)].filter(Boolean);
  const need = 12 + (acct.carry ? 6.2 : 0) + 6.2 + groups.reduce((s, c) => s + 8 + c * 6.2 + 6.2, 0) + 11;
  room(Math.min(need, H - 34 - 44));
  const page = doc.getCurrentPageInfo().pageNumber;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text('Verrechnung', mx, y); y += 3;
  row(cols.map(c => c[0]), { bold: true });
  if (acct.carry) row(['', acct.carryText, '', L.signedEuro(acct.carry)]);
  row(['', 'Gesamtverdienst (Stunden + Fahrtkosten)', '', L.euro(total)], { bold: true });
  const group = (title, items, sumLabel, sum) => {
    if (!items.length) return;
    y += 2.5; room(19);
    doc.setFont('helvetica', 'bold').setFontSize(9.5).text(title, mx, y + 4); y += 5.5;
    items.forEach(v => row(v));
    strong(sumLabel, sum, 0.25);
  };
  const m = k => acct.money.filter(x => x.kind === k);
  group('Sonderleistungen (bereits erhalten, werden abgezogen)', acct.specials.map(x => [day(x.date), x.description, [(L.SPECIAL_KINDS[x.kind] || '').replace(/ \(.*\)$/, ''), x.note].filter(Boolean).join(' · '), `- ${L.euro(x.amountCents)}`]),
    'Summe Sonderleistungen', `- ${L.euro(acct.deducted)}`);
  group('Geld erhalten (wird abgezogen)', m('received').map(x => [day(x.date), x.note || 'Geld erhalten', '', `- ${L.euro(x.amountCents)}`]), 'Summe Geld erhalten', `- ${L.euro(acct.received)}`);
  group('Auslagen (vom Mitarbeiter vorgestreckt, werden dazugerechnet)', m('advance').map(x => [day(x.date), x.title || x.note || 'Auslage', x.title ? x.note || '' : '', `+ ${L.euro(x.amountCents)}`]), 'Summe Auslagen', `+ ${L.euro(acct.advanced)}`);
  group('Korrekturen', m('correction').map(x => [day(x.date), x.note || 'Korrektur', '', L.signedEuro(x.amountCents)]), 'Summe Korrekturen', L.signedEuro(acct.corrected));
  y += 3;
  // Ergebnis eingerahmt: das ist der Wert, auf den es ankommt
  room(14); y += 2;
  doc.setFillColor(242, 242, 242).setLineWidth(0.8).roundedRect(mx, y, tw, 10, 1.6, 1.6, 'FD');
  doc.setFont('helvetica', 'bold').setFontSize(11.5);
  cellText(doc, acct.due < 0 ? 'Noch zurückzuzahlen (vom Mitarbeiter, mehr erhalten als verdient)' : 'Noch auszuzahlen', mx + cols[0][1], tw - cols[0][1] - 40, y + 6.6, 'left');
  cellText(doc, L.euro(Math.abs(acct.due)), mx + tw - 40, 40, y + 6.6, 'right');
  y += 12;
  doc.__ledgerEnd = y; // wo die Verrechnung endet (Unterschriften darunter)
  return page; // Seite, auf der die Verrechnung beginnt (für den Verweis)
}

/** Zweites Blatt bei späterer Auszahlung: Überstundenkonto als Kontoauszug, offene Sonderleistungen, Bemerkung. Immer dabei. */
export function addSettlePage(doc, d) {
  FR = null; // kein offener Rahmen aus einem anderen PDF
  const o = d.settle;
  doc.addPage('a4', 'portrait');
  const W = 210, mx = 18, monthName = L.MONTH_NAMES[d.month - 1];
  const eur = (min, wage = o.wage) => `${min < 0 ? '-' : ''}${L.euro(L.payCents(Math.abs(min), wage))}`;
  const dayBefore = (() => { const t = new Date(`${o.first}T12:00:00`); t.setDate(0); return L.dateKey(t); })();
  const dy = otHeader(doc, d, 'Überstunden – Verrechnung', `${d.employer.name}${d.person ? ' · ' + d.person : ''}${d.preview ? ' · Zwischenstand, noch nicht abgerechnet' : ''}`,
    [['Stundenlohn', L.euro(o.wage)], [d.preview ? 'Stand jetzt' : 'Neuer Stand', hm(o.endBalance)]]);

  let y = otSection(doc, `Kontoauszug ${monthName}`, 33 + dy, 0, true) - 2.5; // hervorgehoben
  y += 2.5;
  const ev = [
    ...o.received.map(r => ({ date: r.special.date, text: `Sonderleistung erhalten: ${r.special.description} (${L.euro(r.special.amountCents)} = ${hm(r.special.minutes)})`, min: -r.special.minutes })),
    ...(o.advances || []).map(x => ({ date: x.date, text: `Auslage (vom Mitarbeiter vorgestreckt): ${x.description} (${L.euro(x.amountCents)} = ${signedHm(-x.minutes)})`, min: -x.minutes })),
    ...o.payments.map(t => ({ date: t.date, text: `Geld erhalten: ${L.euro(t.amountCents || L.payCents(-t.minutes, t.wageCents || o.wage))}`, min: t.minutes })),
    ...o.others.map(t => ({ date: t.date || o.first, text: t.note || 'Korrektur', min: t.minutes, first: t.kind === 'wage' })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (b.first ? 1 : 0) - (a.first ? 1 : 0));
  ev.push({ date: o.last, text: d.preview ? `Bisher gearbeitet im ${monthName} (noch nicht abgerechnet)` : `Gearbeitet im ${monthName}`, min: o.worked });
  let run = o.startBalance;
  const rows = [{ cells: [ddmm(dayBefore), 'Übertrag aus dem Vormonat', '', `${hm(o.startBalance)} (${eur(o.startBalance)})`], bold: true }];
  for (const e of ev) { run += e.min; rows.push({ cells: [ddmm(e.date), e.text, e.min ? signedHm(e.min) : '±0,00 h', hm(run)] }); }
  rows.push({ cells: [d.preview ? '' : ddmm(o.last), d.preview ? 'Stand jetzt' : 'Neuer Stand', '', `${hm(o.endBalance)} (${eur(o.endBalance)})`], bold: true, fill: [226, 226, 226], rule: 0.5 });
  y = flowTable(doc, [['Datum', 20, 'left'], ['Vorgang', 92, 'left'], ['Stunden\nZu-/Abgang', 24, 'right'], ['Stand', 38, 'right']], rows, y, { cont: `Kontoauszug ${monthName}` });
  y += 4.5;
  if (o.endBalance === o.startBalance && !o.worked && !o.payments.length && !o.others.length && !o.received.length && !(o.advances || []).length) y = paragraph(doc, 'In diesem Monat hat sich am Überstundenkonto nichts geändert.', y, W, mx, { size: 8.5, lh: 4, color: 80 });

  y = frameClose(doc, y);
  y = specialsBlock(doc, o.rows, o.advances || [], y, W, mx, { first: o.first, last: o.last, wageNow: o.wage, startLabel: ddmm(dayBefore), doneLabel: `im ${monthName.slice(0, 3)}.`, wide: true });
  y = frameClose(doc, y);
  if (d.overtime?.remark) y = remarkBox(doc, d.overtime.remark, y, W, mx);
  // kurzer Hinweis links – darf neben die Unterschrift (die steht rechts), dafür keine eigene Seite
  y = paragraph(doc, roundingNote(d), y + 7, W, mx, { size: 7.8, lh: 3.6, color: 110, limit: 274 });
  if (y > 278) doc.addPage('a4', 'portrait');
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
  // Zeilenhöhen: normal 6,2 mm. Sehr lange Bemerkungen (mehr als 2 kleine Zeilen) bekommen eine höhere Zeile,
  // dafür werden die übrigen etwas schmaler – die Seite bleibt gleich lang, kein Text wird abgeschnitten.
  const top = 52, rows = 31, total0 = rows * 6.2 - extra, noteW = 62 - 3.2;
  doc.setFont('helvetica', 'normal').setFontSize(7);
  const need = Array.from({ length: rows }, (_, i) => {
    const x = !alloc.has(i + 1) && days.get(i + 1);
    const n = x ? doc.splitTextToSize(x.notes.join('; '), noteW).length : 0;
    return n > 1 ? n * 2.67 + 1.6 : 0;
  });
  const big = need.filter(Boolean);
  const h = Math.max(4.6, (total0 - big.reduce((s, v) => s + v, 0)) / (rows - big.length));
  const rowH = need.map(v => Math.max(h, v));
  const rowTop = rowH.reduce((a, v, i) => [...a, a[i] + v], [top]);
  const bottom = rowTop[rows];
  doc.setFontSize(10);
  doc.text('Tag', 21, top - 1.6);
  [['Von', 2], ['Bis', 3], ['Stunden', 4], ['8+?', 5], ['Nachtst.', 6]].forEach(([t, i]) => doc.text(t, xs[i] + 1.5, top - 1.6));
  for (let day = 1; day <= rows; day++) {
    const fill = d.credited && days.has(day) ? CREDIT_FILL : d.previewMarks && alloc.has(day) ? ALLOC_FILL
      : d.previewMarks && (d.bankedDays?.includes(day) || d.entries.some(x => x.splitPart && L.parseDate(x.date).day === day)) ? SPLIT_FILL : null;
    fillRow(doc, xs[1], rowTop[day - 1], xs[7] - xs[1], rowH[day - 1], dayFills(d, fill, day));
  }
  doc.setLineWidth(0.45);
  doc.rect(xs[0], top, xs[7] - xs[0], bottom - top);
  xs.slice(1, -1).forEach(x => doc.line(x, top, x, bottom));
  for (let r = 1; r < rows; r++) doc.line(xs[0], rowTop[r], xs[7], rowTop[r]);

  for (let day = 1; day <= rows; day++) {
    const y = rowTop[day] - Math.max(1.9, rowH[day - 1] / 2 - 1.3);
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
    shrinkCell(doc, x.notes.join('; '), xs[1], xs[2] - xs[1], rowTop[day - 1], rowH[day - 1], 10); // lang: kleiner, notfalls mehrzeilig
    cellText(doc, L.shortTime(x.start), xs[2], xs[3] - xs[2], y);
    cellText(doc, L.shortTime(shownEnd(x) || x.end), xs[3], xs[4] - xs[3], y); // ohne Pausenspalte: Ende = Beginn + gearbeitete Zeit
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

  const info = [['Mitarbeiter', d.person || ''], ['Monat', `${L.MONTH_NAMES[d.month - 1]} ${d.year}`], d.salary ? ['Gehalt', L.euro(d.salary.salaryCents)] : ['Stundenlohn', L.euro(d.wageCents)]];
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
    ...(d.salary ? [['Gehalt', L.euro(d.salary.salaryCents)], ...(d.salary.extraCents ? [['+ Extras', L.euro(d.salary.extraCents)]] : [])]
      : d.credited ? [['nicht ausgezahlt', 'Überstundenkonto']]
      : groups.length > 1 ? groups.map(g => [`${L.decimalHours(g.m)} h × ${L.euro(g.w)}`, L.euro(g.cents)]) : [['× Stundenlohn', L.euro(d.wageCents)]])];
  const tableEnd = Math.min(232, 268 - 12 - 8 - sumRows.length * 6 - 2);
  const top = 42, headH = 7;
  // Lange Bemerkungen: Zeile wird höher (Umbruch). Passt es nicht mehr auf die Seite, geht die Tabelle auf Seite 2 weiter.
  doc.setFont('helvetica', 'normal').setFontSize(9);
  const lineH = 3.6, noteW = cols[2][1] - 3.2;
  const wrapped = Array.from({ length: n }, (_, i) => (days.has(i + 1) && !alloc.has(i + 1) ? doc.splitTextToSize(days.get(i + 1).notes.join('; '), noteW) : null));
  const extraOf = base => wrapped.map(w => (w && w.length > 1 ? Math.max(base, w.length * lineH + 2.4) - base : 0));
  let h = Math.min(6.3, (tableEnd - top - headH) / n);
  const sumExtra = extraOf(h).reduce((s, v) => s + v, 0);
  if (sumExtra) h = Math.max(4.8, Math.min(6.3, (tableEnd - top - headH - sumExtra) / n));
  const rowH = extraOf(h).map(v => h + v);
  let x = mx;
  const tableHead = t => {
    x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(0);
    cols.forEach(([c, w, a]) => { cellText(doc, c, x, w, t + 4.7, a); x += w; });
    doc.setLineWidth(0.5).line(mx, t + headH, W - mx, t + headH);
    return t + headH;
  };
  let yTop = tableHead(top);

  for (let day = 1; day <= n; day++) {
    const rh = rowH[day - 1];
    if (yTop + rh > 284) { doc.addPage('a4', 'portrait'); yTop = tableHead(16); }
    const multi = wrapped[day - 1]?.length > 1;
    const y = multi ? yTop + 3.9 : yTop + rh - 1.9;
    const hh = rh;
    const wd = new Date(d.year, d.month - 1, day).getDay();
    const weekend = wd === 0 || wd === 6;
    const e = days.get(day);
    const a = alloc.get(day);
    const base = d.credited && e ? CREDIT_FILL : d.previewMarks && a ? ALLOC_FILL : d.previewMarks && (e?.split || d.bankedDays?.includes(day)) ? SPLIT_FILL : null;
    fillRow(doc, mx, yTop, W - 2 * mx, hh, dayFills(d, base, day));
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
      cols.slice(2).forEach(([, w, a], i) => {
        if (i === 0 && multi) wrapped[day - 1].forEach((t, k) => { doc.__span?.(x, w, y + k * lineH); doc.text(t, x + 1.6, y + k * lineH); });
        else cellText(doc, vals[i], x, w, y, a);
        x += w;
      });
    }
    doc.setLineWidth(0.15).setDrawColor(190).line(mx, yTop + hh, W - mx, yTop + hh);
    doc.setDrawColor(0);
    yTop += hh;
  }
  let y = yTop;
  doc.setLineWidth(0.5).line(mx, y, W - mx, y);
  // Summenblock und Unterschrift brauchen Platz bis 268: sonst auf eine neue Seite
  if (y + 8 + sumRows.length * 6 + 2 > 256.5) { doc.addPage('a4', 'portrait'); y = 20; } // gleiche Rechnung wie tableEnd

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
  doc.text(d.salary ? 'Stundenlohn' : 'Betrag', 125, y + 1.5);
  doc.text(d.salary ? G.fmtPerHour(d.salary.perHour) : L.euro(d.credited ? 0 : groups.length > 1 ? groups.reduce((s, g) => s + g.cents, 0) : L.payCents(total, d.wageCents)), W - mx, y + 1.5, { align: 'right' });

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
  const per = d.period || L.period({}, d.year);
  const dmy = iso => iso.split('-').reverse().join('.');
  const title = d.yearly ? `${texts.title} ${per.label}` : `Übersicht ${L.MONTH_NAMES[d.month - 1]} ${d.year}`;
  const period = d.yearly ? `${dmy(per.first)}–${dmy(per.last)}` : `${L.MONTH_NAMES[d.month - 1]} ${d.year}`;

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
    if (d.previewMarks && e.marked) fillRow(doc, mx, y, W - 2 * mx, rh, [MARK_FILL]);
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
  // Jahresübersicht steht in yearpdf.js (euroYearPDF); hier nur die Monatsübersicht der Jahresvorlage
  if (notes.length) {
    doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100);
    notes.forEach((line, i) => doc.text(fit(doc, line, W - 2 * mx), mx, y + 9 + i * 4.4));
    doc.setTextColor(0);
  }
  if (y + 40 > H - 12) { doc.addPage(); header(); }
  signatures(doc, mx, W - mx - 100, H - 26, d);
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

