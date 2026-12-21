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
    travel: employer.travelEnabled || entries.some(e => e.route?.kmTenths),
    wageCents: (yearly ? L.settingsFor(employer, per.months[11].year, per.months[11].month) : L.settingsFor(employer, year, month))?.hourlyWageCents || 0,
    period: per,
    signEmployee: employer.signEmployee, signEmployer: employer.signEmployer,
    signature: employer.autoSign && (employer.signEmployee || template === 'sauerwald') ? state.settings.signature : null,
    texts: seasonTexts(L.templateTexts(state.settings, yearly ? 'yearly' : template), yearly && L.isSeason(employer)),
    summary: yearly && template !== 'yearly' ? L.yearSummary(state, employer, year) : null,
    // Jahresabrechnung ohne Überstundenkonto: Sonderleistungen werden vom Verdienst abgezogen
    specials: template === 'yearly' ? L.specialsIn(state, employer.id, prefix) : [],
    yearSpecials: yearly && template !== 'yearly' ? L.yearSpecialsReport(state, employer, year) : [],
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
  const doc = d.yearly && d.summary ? yearTablePDF(J, d)
    : d.yearly || d.template === 'yearly' ? overviewPDF(J, d)
    : d.template === 'sauerwald' ? sauerwaldPDF(J, d) : monthlyPDF(J, d);
  doc.__mainPages = doc.getNumberOfPages(); // danach: Überstundenblatt bzw. Verrechnung (als eigene PDF teilbar)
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

const ddmm = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const pad2 = n => String(n).padStart(2, '0');

/**
 * Tabelle mit umbrechender Textspalte (Spalte wrap) und Seitenumbruch (Kopf wird wiederholt).
 * rows: { cells, bold, muted, fill, rule }. Gibt das neue y zurück.
 */
function flowTable(doc, cols, rows, y, { mx = 18, wrap = 1, size = 9.5, base = 6.6, limit = 262 } = {}) {
  const tw = cols.reduce((s, c) => s + c[1], 0);
  const lh = size * 0.3528 * 1.15;
  const head = () => {
    let x = mx;
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(90);
    cols.forEach(([t, w, a]) => { cellText(doc, t, x, w, y + 4.5, a); x += w; });
    doc.setTextColor(0).setLineWidth(0.4).line(mx, y + 6.5, mx + tw, y + 6.5);
    y += 6.5;
  };
  head();
  for (const r of rows) {
    doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(size);
    const lines = doc.splitTextToSize(String(r.cells[wrap] ?? ''), cols[wrap][1] - 3.2);
    const rh = Math.max(base, lines.length * lh + 2.6);
    if (y + rh > limit) { doc.addPage('a4', 'portrait'); y = 18; head(); doc.setFont('helvetica', r.bold ? 'bold' : 'normal').setFontSize(size); }
    if (r.fill) doc.setFillColor(...r.fill).rect(mx, y, tw, rh, 'F');
    const b = y + base - 1.9;
    let x = mx;
    doc.setTextColor(r.muted ? 120 : 0);
    cols.forEach(([, w, a], i) => {
      if (i === wrap) lines.forEach((t, k) => { doc.__span?.(x, w, b + k * lh); doc.text(t, x + 1.6, b + k * lh); });
      else cellText(doc, r.cells[i] ?? '', x, w, b, a);
      x += w;
    });
    doc.setTextColor(0);
    y += rh;
    doc.setLineWidth(r.rule || 0.15).setDrawColor(r.rule ? 0 : 200).line(mx, y, mx + tw, y).setDrawColor(0);
  }
  return y;
}

/** Dauerhinweis unten auf jedem Überstundenblatt: warum aus Euro-Beträgen glatte Stunden werden. */
const roundingNote = d => (L.unit(d.employer) === 15
  ? 'Hinweis: Alle Stundenwerte sind auf Viertelstunden (15 Minuten) gerundet. Euro-Beträge (Sonderleistungen, erhaltenes Geld, Umrechnung bei neuem Stundenlohn) werden dafür in Stunden umgerechnet und immer zugunsten des Mitarbeiters auf die Viertelstunde gerundet – deshalb ergibt z. B. ein Betrag von 222,00 € eine glatte Stundenzahl.'
  : 'Hinweis: Alle Stundenwerte sind auf volle Minuten gerundet. Euro-Beträge (Sonderleistungen, erhaltenes Geld, Umrechnung bei neuem Stundenlohn) werden dafür in Stunden umgerechnet und immer zugunsten des Mitarbeiters gerundet.');

/** Kopf der Überstunden-Seiten: Titel links, rechts Stundenlohn und neuer Stand (klein). */
function otHeader(doc, d, title, sub, right) {
  const W = 210, mx = 18;
  doc.setFont('helvetica', 'bold').setFontSize(20).setTextColor(0).text(title, mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(sub, mx, 29);
  right.forEach(([k, v], i) => {
    doc.setFontSize(8.5).setTextColor(110).text(k, W - mx - 62, 17 + i * 6);
    doc.setFontSize(10).setTextColor(0).text(v, W - mx, 17 + i * 6, { align: 'right' });
  });
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);
}

/** Abschnittstitel; bei wenig Platz vorher neue Seite. Gibt y (Tabellenanfang) zurück. */
function otSection(doc, text, y, need = 30) {
  if (y + need > 258) { doc.addPage('a4', 'portrait'); y = 14; }
  y += 9;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(0).text(text, 18, y);
  return y + 2.5;
}

/**
 * Überstundenkonto für den Chef: Kontoauszug des Monats (Übertrag → Buchungen → neuer Stand),
 * dann nicht ausgezahlte Tage, Überstundenverrechnung, offene Sonderleistungen, Jahresverlauf, Bemerkung.
 * Kommt bei jeder Monatsabrechnung, auch wenn sich nichts geändert hat.
 */
export function addOvertimePage(doc, d) {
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

  otHeader(doc, d, 'Überstundenkonto', `${d.employer.name}${d.person ? ' · ' + d.person : ''} · ${o.preview ? `Zwischenstand ${monthName} ${d.year} – noch nicht abgerechnet` : `Abrechnung ${monthName} ${d.year}`}`,
    [['Stundenlohn', L.euro(o.wageCents)], [o.preview ? 'Stand jetzt' : 'Neuer Stand', hm(o.after)]]);

  // Kontoauszug
  let y = 44;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text(`Kontoauszug ${monthName}${o.preview ? ' (Zwischenstand)' : ''}`, mx, y);
  y += 2.5;
  let run = before;
  const rows = [{ cells: [ddmm(prevLast), `Übertrag aus ${prevName}`, '', hm(before)], bold: true }];
  for (const t of conv) {
    run += t.minutes;
    rows.push({ cells: [ddmm(t.date), `Neuer Stundenlohn: ${hm(t.before)} zu ${L.euro(t.oldWage)} = ${hm(t.after)} zu ${L.euro(t.newWage)} (gleicher Geldwert ${L.euro(L.payCents(t.before, t.oldWage))}${Math.abs(t.exact - t.after) > 1e-6 ? ', auf die Viertelstunde zu deinen Gunsten aufgerundet' : ''})`, signedHm(t.minutes), hm(run)] });
  }
  const evs = [...(o.specials || []).map(x => ({ date: x.date || last, text: `Sonderleistung erhalten: ${x.description} (${L.euro(x.amountCents)} = ${hm(x.minutes)})`, min: -x.minutes })),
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
  rows.push({ cells: [o.preview ? '' : ddmm(last), o.preview ? 'Stand jetzt' : 'Neuer Stand', '', hm(o.after)], bold: true, fill: [244, 244, 244], rule: 0.5 });
  y = flowTable(doc, [['Datum', 22, 'left'], ['Vorgang', 104, 'left'], ['Stunden', 24, 'right'], ['Stand', 24, 'right']], rows, y);

  // Hinweise unter dem Kontoauszug (klein)
  const hints = [
    ...own.map(x => `${ddmm(x.date)} ${x.note || 'Eintrag'}: ${hm(L.entryMinutes(x))} mit anderem Stundenlohn ${fmtWage(x.wageCents)} = ${hm(L.equivMinutes(d.employer, x, o.wageCents))} zu ${fmtWage(o.wageCents)}`),
    !change && !o.preview ? 'In diesem Monat hat sich am Überstundenkonto nichts geändert.' : '',
    o.credited ? 'Im Stundenzettel sind die nicht ausgezahlten Tage gelb markiert.' : '',
    o.wageCents && o.after ? `Wert des Kontos: ${L.euro(L.payCents(o.after, o.wageCents))} (${L.euro(o.wageCents)}/h).` : '',
  ].filter(Boolean);
  y += 4.5;
  hints.forEach(t => { y = paragraph(doc, t, y, W, mx, { size: 8.5, lh: 4, color: 80 }); });

  if (o.banked?.length) {
    y = otSection(doc, 'Gearbeitet, nicht ausgezahlt (aufs Überstundenkonto)', y);
    const brows = o.banked.map(e => {
      const p = L.parseDate(e.date);
      return { cells: [`${L.WEEKDAYS_SHORT[p.weekday]} ${ddmm(e.date)}`, e.ownWage ? `${e.note || ''} (${fmtWage(e.wageCents)})` : e.note || '', L.shortTime(e.start), L.shortTime(e.end), e.breakMinutes ? `${e.breakMinutes} min` : '–', L.decimalHours(L.entryMinutes(e))], fill: d.previewMarks ? SPLIT_FILL : null };
    });
    brows.push({ cells: ['Summe', '', '', '', '', L.decimalHours(o.banked.reduce((s, e) => s + L.entryMinutes(e), 0))], bold: true });
    y = flowTable(doc, [['Datum', 24, 'left'], ['Tätigkeit / Bemerkung', 78, 'left'], ['Beginn', 18, 'center'], ['Ende', 18, 'center'], ['Pause', 14, 'center'], ['Stunden', 22, 'right']], brows, y);
    y = paragraph(doc, 'Tatsächlich gearbeitet. Diese Tage stehen nicht im Stundenzettel, sie wurden dem Überstundenkonto gutgeschrieben.', y + 4.5, W, mx, { size: 8, lh: 3.8, color: 100 });
  }

  if (o.allocations?.length) {
    y = otSection(doc, 'Überstundenverrechnung (Stunden vom Konto ausgezahlt)', y);
    const arows = o.allocations.map(a => ({ cells: [a.date.split('-').reverse().join('.'), ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'][L.parseDate(a.date).weekday], hm(a.minutes)] }));
    arows.push({ cells: ['Summe', '', hm(o.allocations.reduce((s, a) => s + a.minutes, 0))], bold: true });
    y = flowTable(doc, [['Datum', 40, 'left'], ['Tag', 30, 'left'], ['Stunden', 34, 'right']], arows, y);
    y = paragraph(doc, 'Diese Tage stehen im Stundenzettel als „Überstundenverrechnung“ (keine geleistete Arbeitszeit).', y + 4.5, W, mx, { size: 8, lh: 3.8, color: 100 });
  }

  // Sonderleistungen: nur noch offene, in diesem Monat erhaltene oder in diesem Monat fertig abgearbeitete
  if (o.settle?.rows.length) {
    y = otSection(doc, '', y, 20 + o.settle.rows.length * 7.2 + 24) - 2.5;
    y = specialsTable(doc, o.settle.rows, y, W, mx);
  }

  const history = (o.history || []).filter(h => h.change || h.month === d.month);
  if (history.length) {
    const per = o.period || L.period({}, d.year), season = per.months[0].month !== 1;
    y = otSection(doc, `Verlauf ${season ? per.name : per.label}`, y, 14 + (history.length + 1) * 6.2);
    y = flowTable(doc, [['Monat', 40, 'left'], ['Veränderung', 34, 'right'], ['Stand', 34, 'right']],
      [{ cells: [`Übertrag ${season ? 'Saison ' : ''}${per.prevLabel}`, '', hm(o.carryIn)], muted: true }, ...history.map(h => ({ cells: [L.MONTH_NAMES[h.month - 1] + (season && h.year ? ` ${h.year}` : ''), h.change ? signedHm(h.change) : '–', hm(h.balance)], bold: h.month === d.month }))],
      y, { wrap: 0, size: 9.2, base: 6.2 });
  }

  if (o.remark) y = paragraph(doc, `Bemerkung: ${o.remark}`, y + 9, W, mx);
  y = paragraph(doc, roundingNote(d), y + 7, W, mx, { size: 7.8, lh: 3.6, color: 110, limit: 258 });
  if (y > 260) doc.addPage('a4', 'portrait');
  signatures(doc, mx, W - mx, 272, { ...d, signEmployer: false }); // Überstundenblatt: nur Mitarbeiter-Unterschrift
  doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${d.employer.name} · Überstundenkonto ${monthName} ${d.year}`, 14, 290);
  doc.setTextColor(0);
}

/** Absatz vollständig umbrechen; reicht der Platz bis zur Unterschrift (262) nicht, auf neuer Seite weiter. Gibt y zurück. */
function paragraph(doc, text, y, W, mx, { size = 10, lh = 4.8, color = 0, bold = false, limit = 262 } = {}) {
  doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
  for (const t of doc.splitTextToSize(text, W - 2 * mx)) {
    if (y > limit) { doc.addPage('a4', 'portrait'); y = 20; doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color); }
    doc.text(t, mx, y); y += lh;
  }
  doc.setTextColor(0);
  return y;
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

/** Zweites Blatt bei späterer Auszahlung: Überstundenkonto als Kontoauszug, offene Sonderleistungen, Bemerkung. Immer dabei. */
export function addSettlePage(doc, d) {
  const o = d.settle;
  doc.addPage('a4', 'portrait');
  const W = 210, mx = 18, monthName = L.MONTH_NAMES[d.month - 1];
  const eur = (min, wage = o.wage) => `${min < 0 ? '-' : ''}${L.euro(L.payCents(Math.abs(min), wage))}`;
  const dayBefore = (() => { const t = new Date(`${o.first}T12:00:00`); t.setDate(0); return L.dateKey(t); })();
  otHeader(doc, d, 'Überstunden – Verrechnung', `${d.employer.name}${d.person ? ' · ' + d.person : ''} · ${monthName} ${d.year} · ${d.preview ? 'Zwischenstand, noch nicht abgerechnet' : 'Auszahlung später'}`,
    [['Stundenlohn', L.euro(o.wage)], [d.preview ? 'Stand jetzt' : 'Neuer Stand', hm(o.endBalance)]]);

  let y = 44;
  doc.setFont('helvetica', 'bold').setFontSize(11.5).text(`Kontoauszug ${monthName}`, mx, y);
  y += 2.5;
  const ev = [
    ...o.received.map(r => ({ date: r.special.date, text: `Sonderleistung erhalten: ${r.special.description} (${L.euro(r.special.amountCents)} = ${hm(r.special.minutes)})`, min: -r.special.minutes })),
    ...o.payments.map(t => ({ date: t.date, text: `Geld erhalten: ${L.euro(t.amountCents || L.payCents(-t.minutes, t.wageCents || o.wage))}`, min: t.minutes })),
    ...o.others.map(t => ({ date: t.date || o.first, text: t.note || 'Korrektur', min: t.minutes, first: t.kind === 'wage' })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (b.first ? 1 : 0) - (a.first ? 1 : 0));
  ev.push({ date: o.last, text: d.preview ? `Bisher gearbeitet im ${monthName} (noch nicht abgerechnet, wird später ausgezahlt)` : `Gearbeitet im ${monthName} (wird später ausgezahlt)`, min: o.worked });
  let run = o.startBalance;
  const rows = [{ cells: [ddmm(dayBefore), 'Übertrag aus dem Vormonat', '', `${hm(o.startBalance)} (${eur(o.startBalance)})`], bold: true }];
  for (const e of ev) { run += e.min; rows.push({ cells: [ddmm(e.date), e.text, e.min ? signedHm(e.min) : '±0,00 h', hm(run)] }); }
  rows.push({ cells: [d.preview ? '' : ddmm(o.last), d.preview ? 'Stand jetzt' : 'Neuer Stand', '', `${hm(o.endBalance)} (${eur(o.endBalance)})`], bold: true, fill: [244, 244, 244], rule: 0.5 });
  y = flowTable(doc, [['Datum', 20, 'left'], ['Vorgang', 92, 'left'], ['Stunden', 24, 'right'], ['Stand', 38, 'right']], rows, y);
  y += 4.5;
  if (o.endBalance === o.startBalance && !o.worked && !o.payments.length && !o.others.length && !o.received.length) y = paragraph(doc, 'In diesem Monat hat sich am Überstundenkonto nichts geändert.', y, W, mx, { size: 8.5, lh: 4, color: 80 });
  y = paragraph(doc, `Offene Stunden werden später ausgezahlt. Eurowerte = Stunden × ${L.euro(o.wage)}.`, y, W, mx, { size: 8.5, lh: 4, color: 80 });

  if (o.rows.length) {
    y = otSection(doc, '', y, 20 + o.rows.length * 7.2 + 24) - 2.5;
    y = specialsTable(doc, o.rows, y, W, mx);
  }
  if (d.overtime?.remark) y = paragraph(doc, `Bemerkung: ${d.overtime.remark}`, y + 9, W, mx);
  y = paragraph(doc, roundingNote(d), y + 7, W, mx, { size: 7.8, lh: 3.6, color: 110, limit: 258 });
  if (y > 260) doc.addPage('a4', 'portrait');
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
    if (fill) doc.setFillColor(...fill).rect(xs[1], rowTop[day - 1], xs[7] - xs[1], rowH[day - 1], 'F');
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
    if (d.credited && e) doc.setFillColor(...CREDIT_FILL).rect(mx, yTop, W - 2 * mx, hh, 'F');
    else if (d.previewMarks && a) doc.setFillColor(...ALLOC_FILL).rect(mx, yTop, W - 2 * mx, hh, 'F');
    else if (d.previewMarks && (e?.split || d.bankedDays?.includes(day))) doc.setFillColor(...SPLIT_FILL).rect(mx, yTop, W - 2 * mx, hh, 'F');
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
    for (const { year: py, month: m } of per.months) {
      const list = entries.filter(e => L.parseDate(e.date).month === m && L.parseDate(e.date).year === py);
      const s = k => list.reduce((a, e) => a + e[k], 0);
      const vals = list.length
        ? [L.MONTH_NAMES[m - 1] + (per.months[0].month !== 1 ? ` ${py}` : ''), String(list.length), ...(perMonth ? [wageOf(list)] : []), L.decimalHours(s('minutes')), L.euro(s('pay')),
          s('kmTenths') ? km(s('kmTenths')) : '–', s('travel') ? L.euro(s('travel')) : '–', L.euro(s('pay') + s('travel'))]
        : [L.MONTH_NAMES[m - 1] + (per.months[0].month !== 1 ? ` ${py}` : ''), '–', ...(perMonth ? ['–'] : []), '–', '–', '–', '–', '–'];
      doc.setTextColor(list.length ? 0 : 150);
      x = mx;
      mcols.forEach(([, w, a], i) => { cellText(doc, vals[i], x, w, y + 4.9, a); x += w; });
      y += 7;
      doc.setLineWidth(0.15).setDrawColor(190).line(mx, y, mx + mw, y).setDrawColor(0);
    }
    doc.setTextColor(0).setFont('helvetica', 'bold');
    const tv = [per.name, String(entries.length), ...(perMonth ? [''] : []), L.decimalHours(totals.minutes), L.euro(totals.pay), km(totals.km), L.euro(totals.travel), L.euro(totals.pay + totals.travel)];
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
    // Eigene Notizen zum Jahresabschluss (allgemein + je Monat), dann Erläuterungen – alles vollständig umgebrochen
    const yn = L.yearNotes(d.employer, d.year);
    const own = [yn.general ? `Notiz: ${yn.general}` : '', ...Object.entries(yn.months).map(([m, t]) => `${L.MONTH_NAMES[m - 1]}: ${t}`)].filter(Boolean);
    const explain = [travel ? 'Fahrtkosten = gefahrene Kilometer × Kilometersatz des jeweiligen Monats.' : '',
      specials.length ? 'Sonderleistungen/Sonderausgaben (Sachleistungen, Vorschüsse) wurden bereits erhalten und sind vom Gesamtverdienst abgezogen.' : '', ...notes].filter(Boolean);
    const wrapW = own.length ? W - 2 * mx : mw;
    doc.setFontSize(9.5);
    const ownL = own.flatMap(t => doc.splitTextToSize(t, wrapW));
    doc.setFontSize(8.5);
    const expL = explain.flatMap(t => doc.splitTextToSize(t, wrapW));
    let ny = y + 14;
    if (ny + ownL.length * 4.8 + expL.length * 4.4 > H - 36) { doc.addPage(); header(); ny = 44; }
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(0);
    ownL.forEach(t => { if (ny > H - 36) { doc.addPage(); header(); ny = 44; } doc.text(t, mx, ny); ny += 4.8; });
    if (ownL.length) ny += 2;
    doc.setFontSize(8.5).setTextColor(100);
    expL.forEach(t => { if (ny > H - 36) { doc.addPage(); header(); ny = 44; } doc.text(t, mx, ny); ny += 4.4; });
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
    ...s.conversions.map(c => `Neuer Stundenlohn ab ${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.${c.date.slice(0, 4)}: Überstundenkonto ${L.hours(c.before)} zu ${L.euro(c.oldWage)} (= ${L.euro(L.payCents(c.before, c.oldWage))}) wertgleich umgerechnet auf ${L.hours(c.after)} zu ${L.euro(c.newWage)}${Math.abs(c.exact - c.after) > 1e-6 ? ' (auf die Viertelstunde zu deinen Gunsten aufgerundet)' : ''}.`),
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
  const ys = d.yearSpecials || [];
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
  if (y > 250) doc.addPage(); // Unterschriften nicht überdecken
  signatures(doc, mx, W - mx, 272, d);
  footer(doc, `${d.employer.name} · ${texts.title} ${d.year}`);
  return doc;
}
