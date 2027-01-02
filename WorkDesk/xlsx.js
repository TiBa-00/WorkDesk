// Kleine Excel-Ausgabe (.xlsx) ohne fremde Bibliothek. Numbers öffnet die Datei ebenfalls.
import * as L from './logic.js';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Stil-Nummern aus styles.xml
const ST = { text: 0, bold: 1, num: 2, numBold: 3, eur: 4, eurBold: 5 };

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP ohne Kompression (Methode "stored"). */
export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint16(10, 0, true); local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true); cd.setUint16(12, 0, true); cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = i => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

function sheetXml({ rows, widths = [] }) {
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
    if (cell === null || cell === undefined || cell === '') return '';
    const v = typeof cell === 'object' ? cell.v : cell;
    const s = typeof cell === 'object' ? ST[cell.s] || 0 : 0;
    const ref = colName(c) + (r + 1);
    if (typeof v === 'number') return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${body}</sheetData></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="2" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function buildXlsx(sheets) {
  const n = sheets.length;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return zip(files);
}

/** Tabelle zur Abrechnung: Monatsvorlagen mit allen Tagen, Jahresübersicht mit allen Einsätzen und Monatsblatt. */
export const reportXlsx = d => buildXlsx(reportSheets(d));

/** Tabellenblätter einer Abrechnung (auch für die Vorschau in der App). */
export function reportSheets(d) {
  const yearly = d.yearly;
  const travel = d.travel || d.entries.some(e => e.route);
  const head = ['Datum', 'Tätigkeit / Bemerkung', 'Beginn', 'Ende', 'Pause (min)', 'Stunden', ...(travel ? ['Strecke', 'km', 'Fahrtkosten'] : [])].map(v => ({ v, s: 'bold' }));
  const sorted = [...d.entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const line = e => {
    const minutes = L.entryMinutes(e);
    const km = e.route?.kmTenths || 0;
    return [L.shortDate(e.date) + e.date.slice(0, 4), e.ownWage ? `${e.note || ''} (${L.euro(e.wageCents)}/h)`.trim() : e.note, e.start, e.end, e.breakMinutes || 0, { v: minutes / 60, s: 'num' },
      ...(travel ? [L.routeText(e.route), km ? { v: km / 10, s: 'num' } : '', km ? { v: L.travelCents(km, e.route.rateMillis) / 100, s: 'eur' } : ''] : [])];
  };
  let rows = [];
  if (yearly) {
    rows = sorted.map(line);
  } else {
    const n = L.daysInMonth(d.year, d.month);
    for (let day = 1; day <= n; day++) {
      const iso = `${d.year}-${String(d.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const list = sorted.filter(e => e.date === iso);
      if (list.length) rows.push(...list.map(line));
      else rows.push([L.shortDate(iso) + d.year]);
    }
  }
  const minutes = sorted.reduce((s, e) => s + L.entryMinutes(e), 0);
  const pay = sorted.reduce((s, e) => s + L.payCents(L.entryMinutes(e), e.wageCents), 0);
  const kmT = sorted.reduce((s, e) => s + (e.route?.kmTenths || 0), 0);
  const travelC = sorted.reduce((s, e) => s + L.travelCents(e.route?.kmTenths || 0, e.route?.rateMillis || 0), 0);
  const per = d.period || L.period({}, d.year), season = per.months[0].month !== 1; // Jahr oder Saison
  const mName = (y, m) => L.MONTH_NAMES[m - 1] + (season ? ` ${y}` : '');
  const title = yearly ? `${d.employer.name} – ${per.word}übersicht ${per.label}` : `${d.employer.name} – Stundenzettel ${L.MONTH_NAMES[d.month - 1]} ${d.year}`;
  const main = {
    name: yearly ? `Einsätze ${d.year}` : `${L.MONTH_NAMES[d.month - 1]} ${d.year}`,
    widths: [14, 40, 9, 9, 11, 10, ...(travel ? [44, 9, 13] : [])],
    rows: [
      [{ v: title, s: 'bold' }], ['Mitarbeiter', d.person], [], head, ...rows, [],
      [{ v: 'Summe Stunden', s: 'bold' }, '', '', '', '', { v: minutes / 60, s: 'numBold' }, ...(travel ? ['', { v: kmT / 10, s: 'numBold' }, { v: travelC / 100, s: 'eurBold' }] : [])],
      // Gehalt: festes Gehalt und Extras, daraus der Stundenlohn (kein Stundenlohn × Stunden)
      ...(d.salary && !yearly ? [['Gehalt', { v: d.salary.salaryCents / 100, s: 'eur' }], ...d.salary.extras.map(x => [`Extra ${L.shortDate(x.date)}`, { v: x.amountCents / 100, s: 'eur' }, x.note || '']),
        [{ v: 'Zusammen bekommen', s: 'bold' }, { v: d.salary.totalCents / 100, s: 'eurBold' }], [{ v: 'Stundenlohn (ausgerechnet)', s: 'bold' }, d.salary.perHour === null ? '–' : { v: d.salary.perHour / 100, s: 'eurBold' }]]
        : d.salary ? [] : [...(yearly ? [] : [['Stundenlohn', { v: d.wageCents / 100, s: 'eur' }]]), [{ v: 'Vergütung', s: 'bold' }, { v: pay / 100, s: 'eurBold' }]]),
      ...(travel ? [[{ v: 'Gesamt mit Fahrtkosten', s: 'bold' }, { v: (pay + travelC) / 100, s: 'eurBold' }]] : []),
      // Sonderleistungen / Sonderausgaben (bereits erhalten) werden abgezogen
      ...((d.specials || []).length || d.account ? [[],
        ...(d.account?.carry ? [[{ v: d.account.carryText, s: 'bold' }, '', { v: d.account.carry / 100, s: 'eur' }]] : []),
        ...((d.specials || []).length ? [[{ v: 'Sonderleistungen / Sonderausgaben (bereits erhalten)', s: 'bold' }],
          ...d.specials.map(x => [L.shortDate(x.date) + x.date.slice(0, 4), x.description, { v: -x.amountCents / 100, s: 'eur' }, L.SPECIAL_KINDS[x.kind] || ''])] : []),
        // Geld erhalten (−), Auslagen (+), Korrekturen (±) mit Notiz
        ...(d.account?.money.length ? [[{ v: 'Geld erhalten, Auslagen und Korrekturen', s: 'bold' }],
          ...d.account.money.map(x => [L.shortDate(x.date) + x.date.slice(0, 4), x.note || '', { v: L.moneyEffect(x) / 100, s: 'eur' }, L.MONEY_KINDS[x.kind]])] : []),
        [{ v: 'Auszuzahlen', s: 'bold' }, '', { v: (d.account ? d.account.due : L.payout(pay + travelC, d.specials).due) / 100, s: 'eurBold' }]] : []),
    ],
  };
  if (!yearly) return [main];
  if (d.salary) { // Gehalt: Monate mit Stunden, Gehalt, Extras, Summe und ausgerechnetem Stundenlohn
    const y = d.salary, eur = c => ({ v: c / 100, s: 'eur' }), ph = c => (c === null ? '–' : eur(c));
    return [{ name: `${per.word}übersicht`, widths: [16, 11, 12, 12, 12, 12],
      rows: [[{ v: `${d.employer.name} – ${per.word}übersicht ${per.label}`, s: 'bold' }], ['Mitarbeiter', d.person], [],
        ['Monat', 'Stunden', 'Gehalt', 'Extras', 'Summe', 'Ø €/h'].map(v => ({ v, s: 'bold' })),
        ...y.months.map(m => [mName(m.year, m.month), { v: m.minutes / 60, s: 'num' }, eur(m.salaryCents), eur(m.extraCents), eur(m.totalCents), ph(m.perHour)]),
        [{ v: per.label, s: 'bold' }, { v: y.minutes / 60, s: 'numBold' }, { v: y.salaryCents / 100, s: 'eurBold' }, { v: y.extraCents / 100, s: 'eurBold' }, { v: y.totalCents / 100, s: 'eurBold' },
          y.perHour === null ? '–' : { v: y.perHour / 100, s: 'eurBold' }],
        ...(y.extraCents ? [[], [{ v: 'Extras', s: 'bold' }], ...y.months.flatMap(m => m.extras).map(x => [L.shortDate(x.date) + x.date.slice(0, 4), x.note || '', eur(x.amountCents)])] : [])] }, main];
  }
  if (d.summary) {
    const s = d.summary;
    const hrs = m => ({ v: m / 60, s: 'num' });
    const pm = s.wages.length > 1; // Stundenlohn je Monat
    const summarySheet = {
      name: `${per.word}übersicht`, widths: s.wages.length > 1 ? [14, 12, 12, 12, 13, 13, 12, 50] : [14, 12, 12, 13, 13, 12, 50],
      rows: [
        [{ v: `${d.employer.name} – ${per.word}übersicht ${per.label}`, s: 'bold' }],
        ['Stundenlohn', s.wages.length === 1 ? { v: s.wages[0] / 100, s: 'eur' } : 'je Monat verschieden (siehe Spalte)'],
        ...(s.generalNote ? [[{ v: 'Notiz', s: 'bold' }, s.generalNote]] : []), [],
        [...(pm ? ['Monat', 'Stundenlohn'] : ['Monat']), 'Gearbeitet', 'Ausgezahlt', 'Sonderl./Auslagen', 'Überstunden Zu-/Abgang', 'Stand', 'Bemerkung'].map(v => ({ v, s: 'bold' })),
        [`Übertrag aus ${per.prevLabel}`, ...(pm ? [''] : []), '', '', '', '', { v: s.carryIn / 60, s: 'numBold' }],
        ...s.months.map(m => [{ v: mName(m.year, m.month), s: 'bold' }, ...(pm ? [m.wage && (m.worked || m.closed) ? { v: m.wage / 100, s: 'eur' } : ''] : []), hrs(m.worked), m.paid !== null ? hrs(m.paid) : m.open ? 'offen' : '', m.sonder ? hrs(m.sonder) : '', m.closed ? hrs(m.overtime) : m.open ? 'offen' : '', m.balance !== null ? hrs(m.balance) : '', m.note]),
        [{ v: 'Stunden', s: 'bold' }, ...(pm ? [''] : []), { v: s.totals.worked / 60, s: 'numBold' }, { v: s.totals.paid / 60, s: 'numBold' }, { v: s.totals.sonder / 60, s: 'numBold' }, { v: (s.totals.overtime + s.conversion) / 60, s: 'numBold' }, { v: s.endBalance / 60, s: 'numBold' }],
        [{ v: 'in Euro', s: 'bold' }, ...(pm ? [''] : []), { v: s.totals.workedCents / 100, s: 'eurBold' }, { v: s.totals.paidCents / 100, s: 'eurBold' }, '', { v: s.totals.overtimeCents / 100, s: 'eurBold' }, { v: L.carryValue(s).cents / 100, s: 'eurBold' }],
        [],
        [`Überstunden aus ${per.prevLabel}`, '', '', '', ...(pm ? [''] : []), { v: s.carryIn / 60, s: 'num' }],
        ...(s.corrections ? [['Korrekturen', '', '', '', ...(pm ? [''] : []), { v: s.corrections / 60, s: 'num' }]] : []),
        ...s.conversions.map(c => [`Umrechnung neuer Stundenlohn ${c.date.slice(8, 10)}.${c.date.slice(5, 7)}.: ${L.decimalHours(c.before)} h zu ${L.formatAmount(c.oldWage, 100, 2)} € → ${L.decimalHours(c.after)} h zu ${L.formatAmount(c.newWage, 100, 2)} €`, '', '', '', ...(pm ? [''] : []), { v: c.minutes / 60, s: 'num' }]),
        [{ v: `Stand am ${per.last.split('-').reverse().join('.')} (Std.)`, s: 'bold' }, '', '', '', ...(pm ? [''] : []), { v: s.endBalance / 60, s: 'numBold' }],
        [`Wert (${L.formatAmount(L.carryValue(s).wage, 100, 2)} €/h)`, '', '', '', ...(pm ? [''] : []), { v: L.carryValue(s).cents / 100, s: 'eur' }],
        ...((d.yearSpecials || []).length ? [[], [{ v: `Sonderleistungen ${per.label}`, s: 'bold' }],
          [{ v: 'Erhalten', s: 'bold' }, { v: 'Sonderleistung', s: 'bold' }, { v: 'Betrag', s: 'bold' }, { v: 'Stunden', s: 'bold' }, { v: `Stand ${per.last.split('-').reverse().join('.')}`, s: 'bold' }],
          ...d.yearSpecials.map(r => [`${r.special.date.slice(8, 10)}.${r.special.date.slice(5, 7)}.${r.special.date.slice(0, 4)}`, r.special.description + (r.carried ? ' (Vorjahr)' : ''),
            { v: r.special.amountCents / 100, s: 'eur' }, r.special.offset ? { v: r.special.minutes / 60, s: 'num' } : '', L.specialStatus(r)])] : []),
        // Auslagen (vom Mitarbeiter vorgestreckt): Plusstunden aufs Konto
        ...((d.yearAdvances || []).length ? [[], [{ v: `Auslagen (vom Mitarbeiter vorgestreckt) ${per.label}`, s: 'bold' }],
          [{ v: 'Datum', s: 'bold' }, { v: 'Auslage', s: 'bold' }, { v: 'Betrag', s: 'bold' }, { v: 'Stunden', s: 'bold' }, { v: 'Notiz', s: 'bold' }],
          ...d.yearAdvances.map(x => [`${x.date.slice(8, 10)}.${x.date.slice(5, 7)}.${x.date.slice(0, 4)}`, x.description, { v: x.amountCents / 100, s: 'eur' }, { v: -x.minutes / 60, s: 'num' }, x.note || '']),
          [{ v: 'Summe Auslagen', s: 'bold' }, '', { v: d.yearAdvances.reduce((s2, x) => s2 + x.amountCents, 0) / 100, s: 'eurBold' }, { v: -d.yearAdvances.reduce((s2, x) => s2 + x.minutes, 0) / 60, s: 'numBold' }]] : []),
      ],
    };
    return [summarySheet, main];
  }
  const months = per.months.map(({ year: py, month: pm2 }) => {
    const name = mName(py, pm2);
    const list = sorted.filter(e => L.parseDate(e.date).month === pm2 && L.parseDate(e.date).year === py);
    const m = list.reduce((s, e) => s + L.entryMinutes(e), 0);
    const p = list.reduce((s, e) => s + L.payCents(L.entryMinutes(e), e.wageCents), 0);
    const k = list.reduce((s, e) => s + (e.route?.kmTenths || 0), 0);
    const t = list.reduce((s, e) => s + L.travelCents(e.route?.kmTenths || 0, e.route?.rateMillis || 0), 0);
    return [name, list.length, { v: m / 60, s: 'num' }, { v: p / 100, s: 'eur' }, { v: k / 10, s: 'num' }, { v: t / 100, s: 'eur' }, { v: (p + t) / 100, s: 'eur' }];
  });
  const monthSheet = {
    name: 'Monate', widths: [14, 10, 10, 13, 10, 13, 13],
    rows: [[{ v: `${d.employer.name} – Monatsübersicht ${per.label}`, s: 'bold' }], [],
      ['Monat', 'Einsätze', 'Stunden', 'Vergütung', 'km', 'Fahrtkosten', 'Gesamt'].map(v => ({ v, s: 'bold' })), ...months,
      [{ v: per.name, s: 'bold' }, { v: sorted.length, s: 'bold' }, { v: minutes / 60, s: 'numBold' }, { v: pay / 100, s: 'eurBold' },
        { v: kmT / 10, s: 'numBold' }, { v: travelC / 100, s: 'eurBold' }, { v: (pay + travelC) / 100, s: 'eurBold' }]],
  };
  return [main, monthSheet];
}
