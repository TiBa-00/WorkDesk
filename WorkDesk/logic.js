// Reine Rechen- und Datenlogik. Keine Oberfläche, damit sie sich testen lässt.
import { holidays } from './holidays.js';
export { holidays };

export const BACKUP_FORMAT = 1;
export const FIRST_MONTH = { year: 2027, month: 1 };

export const DEFAULT_SETTINGS = { homeAddress: '', activeEmployerId: '', accent: 'blue', appearance: 'system', personName: '', signature: null, templateTexts: {}, presetTexts: [], checkEnabled: true };

export const DEFAULT_EMPLOYER = {
  id: '', createdAt: null, archived: false,
  name: '', street: '', postalCode: '', city: '',
  contactPerson: '', contractReference: '', costCenter: '',
  stateCode: 'NW', color: 'blue',
  monthlyReportRequired: true, autoPrepareMonthlyReport: false, payLater: false, remindEnabled: true, remindTime: '18:00', defaultStart: '', quarterHours: true, suggestRecent: true, suggestCount: 10, warnNoNote: true,
  monthlyLimitEnabled: false, travelEnabled: false,
  openingOvertimeMinutes: 0, openingOvertimeNote: '',
  openingCents: 0, openingCentsNote: '', advancesEnabled: null, // null = automatisch (an bei Jahresabrechnung in Euro) // Jahresabrechnung in Euro: übernommener Stand (Plus = sie schuldet dir)
  template: 'monthly', signEmployee: true, signEmployer: true, autoSign: false,
  allocationMaxMinutes: 480, allocationOnHolidays: false,
  monthSettings: [], activities: [], seasonStart: 1,
  docOnly: false, // nur Dokumentation mit Events: kein Stundenlohn, keine Abrechnung, kein Überstundenkonto
  splitPdf: false, // Monatsabrechnung: Überstundenblatt als eigene PDF teilen
  payReminderWeeks: 4, // Event-Modus: erinnern, wenn ein fertiges Event so viele Wochen ohne abgeschlossene Auszahlung ist (0 = nie)
};

/** Ein Arbeitseintrag. start/end sind die bestätigten Zeiten (HH:MM); beim Stempeln bleiben Roh- und gerundete Zeit erhalten. */
export const DEFAULT_ENTRY = {
  id: '', employerId: '', date: '', start: '', end: '', breakMinutes: 0, note: '', route: null, marked: false, // marked: nur in der Vorschau grün
  rawStart: null, rawEnd: null, roundedStart: null, roundedEnd: null, createdAt: null, updatedAt: null, history: [],
};

// Beträge als Ganzzahlen: Cent, Kilometersatz in 1/1000 €, Grenzen in Cent oder Minuten.
export const DEFAULT_MONTH = {
  year: 2027, month: 1, hourlyWageCents: 0, limitKind: 'earnings', limitValue: 0, kilometerRateMillis: 0, updatedAt: null,
};

export function uuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** Liest deutsche Eingaben wie "13,90" oder "1.000,50"; gibt Wert × scale zurück, 0 bei leer, null bei ungültig. */
export function parseAmount(text, scale) {
  let s = String(text ?? '').trim();
  if (s === '') return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d{1,9}(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * scale);
}

export function formatAmount(value, scale, digits) {
  return (value / scale).toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export const euro = cents => formatAmount(cents, 100, 2) + ' €';

/** Dauer überall gleich als Dezimalstunden: "15,25 h" (nicht 15:15). */
export function hours(minutes) {
  return `${minutes < 0 ? '-' : ''}${formatAmount(Math.abs(minutes), 60, 2)} h`;
}

/** Wie viele Minuten die Verdienstgrenze beim Stundenlohn hergibt (abgerundet). */
export function minutesWithin(limitCents, hourlyWageCents) {
  if (!(hourlyWageCents > 0)) return null;
  return Math.floor(limitCents * 60 / hourlyWageCents);
}

/** Viertelstunden-Rundung (Konzept 6.2): Sekunden zählen nicht, Minute 1–7 ab, 8–14 auf. */
export function roundToQuarterHour(date) {
  const total = Math.floor(date.getTime() / 60000);
  const rest = ((total % 15) + 15) % 15;
  const rounded = rest < 8 ? total - rest : total + (15 - rest);
  return new Date(rounded * 60000);
}

export const compareMonth = (a, b) => (a.year - b.year) || (a.month - b.month);

export function currentMonth(date = new Date()) {
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

/** Der Monat für die Startseite: frühestens Januar 2027. */
export function displayMonth(date = new Date()) {
  const now = currentMonth(date);
  return compareMonth(now, FIRST_MONTH) < 0 ? { ...FIRST_MONTH } : now;
}

/** Gültige Werte für einen Monat: der jüngste Eintrag, der in diesem Monat oder davor beginnt. */
export function settingsFor(employer, year, month) {
  const wanted = { year, month };
  let best = null;
  for (const s of employer.monthSettings || []) {
    if (compareMonth(s, wanted) > 0) continue;
    if (!best || compareMonth(s, best) > 0 || (compareMonth(s, best) === 0 && (s.updatedAt || '') > (best.updatedAt || ''))) best = s;
  }
  return best;
}

export function newEmployer(name, now = new Date()) {
  return { ...DEFAULT_EMPLOYER, id: uuid(), name, createdAt: now.toISOString(), monthSettings: [], activities: [] };
}

function normalizeEmployer(e) {
  const out = { ...DEFAULT_EMPLOYER, ...e };
  // Saison: Startmonat des Jahresberichts. Skiverleih/Liftstation einmalig auf November voreingestellt (Saison Nov–Okt).
  if (e.seasonStart === undefined && /ski|lift/i.test(e.name || '')) out.seasonStart = 11;
  out.seasonStart = Math.min(12, Math.max(1, Math.round(Number(out.seasonStart)) || 1));
  out.advancesEnabled = typeof out.advancesEnabled === 'boolean' ? out.advancesEnabled : null;
  out.payReminderWeeks = [0, 2, 4, 6, 8, 12].includes(Number(out.payReminderWeeks)) ? Number(out.payReminderWeeks) : 4;
  out.id = typeof e.id === 'string' && e.id ? e.id : uuid();
  out.monthSettings = (Array.isArray(e.monthSettings) ? e.monthSettings : [])
    .filter(m => m && Number.isInteger(m.year) && Number.isInteger(m.month) && m.month >= 1 && m.month <= 12)
    .map(m => ({ ...DEFAULT_MONTH, ...m }));
  out.activities = (Array.isArray(e.activities) ? e.activities : [])
    .filter(a => a && typeof a.title === 'string')
    .map(a => ({ id: a.id || uuid(), title: a.title, createdAt: a.createdAt || null }));
  return out;
}

/** Ergänzt fehlende Felder, damit ältere Sicherungen und Speicherstände lesbar bleiben. */
export function normalizeData(raw = {}) {
  const list = v => (Array.isArray(v) ? v : []).filter(x => x && typeof x === 'object');
  return {
    employers: list(raw.employers).map(normalizeEmployer),
    entries: list(raw.entries)
      .filter(e => typeof e.employerId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
      .map(e => ({ ...DEFAULT_ENTRY, ...e, id: e.id || uuid(), history: Array.isArray(e.history) ? e.history : [] })),
    overtime: list(raw.overtime)
      .filter(t => typeof t.employerId === 'string' && Number.isFinite(t.minutes))
      .map(t => ({ id: t.id || uuid(), employerId: t.employerId, date: t.date || '', minutes: t.minutes, note: t.note || '', createdAt: t.createdAt || null,
        kind: t.kind || 'correction', reportKey: t.reportKey || null, specialId: t.specialId || null, ...(t.fixOf ? { fixOf: t.fixOf, oldCents: t.oldCents } : {}),
        // „Geld erhalten“: Betrag und Stundenlohn behalten (sonst stünde nach dem Neuladen 0,00 € da)
        ...(Number.isFinite(t.amountCents) ? { amountCents: t.amountCents } : {}), ...(Number.isFinite(t.wageCents) ? { wageCents: t.wageCents } : {}) })),
    reports: list(raw.reports).filter(r => typeof r.employerId === 'string' && Number.isInteger(r.year)).map(r => ({ ...r })),
    specials: list(raw.specials).filter(x => typeof x.employerId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date))
      .map(x => ({ id: x.id || uuid(), employerId: x.employerId, date: x.date, description: x.description || '', amountCents: x.amountCents || 0,
        kind: x.kind || 'goods', offset: x.offset !== false, minutes: x.minutes || 0, wageCents: x.wageCents || 0, note: x.note || '', createdAt: x.createdAt || null })),
    // Jahresabrechnung in Euro (z. B. ViBa): Geld erhalten (senkt „Auszuzahlen“) und Auslagen (erhöhen es), je mit Notiz
    money: list(raw.money).filter(x => typeof x.employerId === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isFinite(x.amountCents) && MONEY_KINDS[x.kind])
      .map(x => ({ id: x.id || uuid(), employerId: x.employerId, date: x.date, kind: x.kind, amountCents: x.amountCents, note: x.note || '', createdAt: x.createdAt || null })),
    // Dokumentation: Events mit Zahlungen (Geld bekommen); Einträge verweisen über eventId darauf
    events: list(raw.events).filter(ev => typeof ev.employerId === 'string')
      .map(ev => ({ id: ev.id || uuid(), employerId: ev.employerId, name: String(ev.name || 'Event'), closed: !!ev.closed, closedAt: ev.closedAt || null,
        settled: !!ev.settled, settledAt: ev.settledAt || null, // „Auszahlung abgeschlossen“ → Archiv
        createdAt: ev.createdAt || null, note: ev.note || '',
        payments: list(ev.payments).filter(p => Number.isFinite(p.amountCents) && /^\d{4}-\d{2}-\d{2}$/.test(p.date || ''))
          .map(p => ({ id: p.id || uuid(), date: p.date, amountCents: p.amountCents, note: p.note || '' })) })),
    // laufende Stempelungen: Liste, je Arbeitgeber höchstens eine (früher ein einzelnes Objekt)
    running: (Array.isArray(raw.running) ? raw.running : raw.running ? [raw.running] : [])
      .filter((x, i, a) => x && typeof x.employerId === 'string' && x.rawStart && a.findIndex(y => y?.employerId === x.employerId) === i).map(x => ({ ...x })),
    settings: normalizeSettings(raw.settings),
  };
}

function normalizeSettings(raw) {
  const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  const sig = s.signature;
  if (!s.templateTexts || typeof s.templateTexts !== 'object') s.templateTexts = {};
  s.presetTexts = Array.isArray(s.presetTexts) ? [...new Set(s.presetTexts.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()))] : [];
  if (!(sig && typeof sig.dataUrl === 'string' && sig.dataUrl.startsWith('data:image/png') && sig.width > 0 && sig.height > 0)) s.signature = null;
  return s;
}

export function normalizeState(raw) {
  return {
    ...normalizeData(raw || {}),
    meta: { changedAt: raw?.meta?.changedAt ?? null, lastBackupAt: raw?.meta?.lastBackupAt ?? null },
  };
}

export function backupData(state) {
  return JSON.parse(JSON.stringify({
    employers: state.employers, entries: state.entries, overtime: state.overtime, reports: state.reports, specials: state.specials, running: state.running, settings: state.settings,
    events: state.events || [], money: state.money || [],
  }));
}

/** Eine Sicherungsdatei mit allen Daten. "files" nimmt später die PDFs auf. */
export function makeBackup(state, now = new Date(), files = []) {
  return { app: 'WorkDesk', format: BACKUP_FORMAT, createdAt: now.toISOString(), data: backupData(state), files };
}

export function parseBackup(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { raw = null; }
  if (!raw || raw.app !== 'WorkDesk' || !raw.data || !Array.isArray(raw.data.employers)) {
    throw new Error('Diese Datei ist keine WorkDesk-Sicherung.');
  }
  if (Number(raw.format) > BACKUP_FORMAT) {
    throw new Error('Diese Sicherung stammt aus einer neueren WorkDesk-Version. Bitte die App zuerst neu laden.');
  }
  const created = new Date(raw.createdAt);
  const files = (Array.isArray(raw.files) ? raw.files : []).filter(f => f && typeof f.reportId === 'string' && typeof f.base64 === 'string');
  return { createdAt: isNaN(created) ? null : created.toISOString(), data: normalizeData(raw.data), files };
}

/** Immer derselbe Name, damit die neue Sicherung die alte im Ordner ersetzt. Das Datum steht in der Datei. */
export const BACKUP_FILE_NAME = 'WorkDesk Sicherung.json';

/** Startdaten beim allerersten Öffnen. */
export function seedState(now = new Date()) {
  const state = normalizeState(null);
  state.employers = [
    { name: 'Sauerwald-Transporte', color: 'green', template: 'sauerwald' },
    { name: 'Skiverleih', color: 'blue', template: 'monthly', signEmployee: false, seasonStart: 11 }, // Saison November–Oktober
    { name: 'ViBa Grafik', color: 'orange', template: 'yearly', signEmployee: false, monthlyReportRequired: false, travelEnabled: true },
  ].map(e => ({ ...newEmployer(e.name, now), ...e }));
  state.settings.activeEmployerId = state.employers[0].id;
  return state;
}

// ---------- Zeiten und Beträge für Einträge und Abrechnungen ----------

export const WEEKDAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function timeToMinutes(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Arbeitszeit eines Eintrags in Minuten: Ende − Beginn − Pause; über Mitternacht wird ein Tag addiert. */
export function entryMinutes(entry) {
  const start = timeToMinutes(entry.start);
  const end = timeToMinutes(entry.end);
  if (start === null || end === null) return 0;
  let span = end - start;
  if (span <= 0) span += 1440;
  return Math.max(0, span - (entry.breakMinutes || 0));
}

/** 705 Minuten → "11,75" */
export const decimalHours = minutes => formatAmount(minutes, 60, 2);

/** Zeit wie auf dem Papierzettel: "3:45" */
export function shortTime(text) {
  const m = timeToMinutes(text);
  return m === null ? '' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export const payCents = (minutes, hourlyWageCents) => Math.round(minutes * hourlyWageCents / 60);

/** km in Zehnteln (42,6 km = 426), Satz in 1/1000 € → Cent */
export const travelCents = (kmTenths, rateMillis) => Math.round(kmTenths * rateMillis / 100);

/**
 * Verdienst aus Einträgen: Summen und Aufschlüsselung nach Stundenlohn und Kilometersatz
 * (Satz je Eintrag aus dem Monat des Eintrags). Ergebnis in Minuten, km-Zehnteln und Cent.
 */
/** Stundenlohn eines Eintrags: einmalig eigener (entry.wageCents) oder der des Monats. */
export function entryWage(employer, entry) {
  if (entry.wageCents > 0) return entry.wageCents;
  const p = parseDate(entry.date);
  return settingsFor(employer, p.year, p.month)?.hourlyWageCents || 0;
}
export const hasOwnWage = entry => entry.wageCents > 0;
/** Verdienst eines Eintrags in Cent (Stunden × eigener bzw. Monats-Stundenlohn). */
export const entryCents = (employer, entry) => payCents(entryMinutes(entry), entryWage(employer, entry));

/**
 * Wertgleiche Minuten zum Monatslohn: Eintrag mit eigenem Stundenlohn → so viele normale Minuten, wie er wert ist
 * (z. B. 4 h zu 20 € = 4,75 h zu 17 €). Auf den Takt aufgerundet – zu deinen Gunsten.
 */
export function equivMinutes(employer, entry, monthWage, step = unit(employer)) {
  const m = entryMinutes(entry);
  if (!hasOwnWage(entry) || !(monthWage > 0) || entry.wageCents === monthWage) return m;
  return Math.ceil(m * entry.wageCents / (monthWage * step)) * step;
}

/**
 * Auszuzahlender Betrag einer Abrechnung in Cent: Einträge auf dem Stundenzettel zu ihrem (ggf. eigenen) Stundenlohn,
 * geteilter Tag und Überstundenverrechnung zum Monatslohn. c: { paid, banked, split } in wertgleichen Minuten.
 */
export function closingCents(employer, list, c, wage) {
  if (!(c.paid > 0)) return 0; // nichts ausgezahlt (auch „Spätere Auszahlung“)
  const groups = new Map(); // je Stundenlohn: Stunden × Lohn (wie auf dem Zettel)
  const add = (w, m) => groups.set(w, (groups.get(w) || 0) + m);
  let kept = 0;
  for (const x of list) {
    if (c.banked?.includes(x.date)) continue;
    if (c.split?.date === x.date) { add(wage, c.split.keep); kept += c.split.keep; continue; }
    add(hasOwnWage(x) ? x.wageCents : wage, entryMinutes(x));
    kept += equivMinutes(employer, x, wage);
  }
  add(wage, Math.max(0, c.paid - kept));
  return [...groups].reduce((s, [w, m]) => s + payCents(m, w), 0);
}

/** Monat: wertgleiche Minuten aller Einträge (Grundlage für Auszahlung, Grenze und Überstundenkonto). */
export function monthEquivMinutes(state, employer, year, month) {
  const wage = settingsFor(employer, year, month)?.hourlyWageCents || 0;
  return sumBy(entriesInMonth(state.entries, employer.id, year, month), x => equivMinutes(employer, x, wage));
}

export function earnings(employer, entries) {
  const wages = new Map(), rates = new Map();
  const out = { count: entries.length, minutes: 0, km: 0, pay: 0, travel: 0 };
  for (const x of entries) {
    const p = parseDate(x.date);
    const s = settingsFor(employer, p.year, p.month) || {};
    const minutes = entryMinutes(x), wage = hasOwnWage(x) ? x.wageCents : s.hourlyWageCents || 0;
    const km = x.route?.kmTenths || 0, rate = s.kilometerRateMillis || 0;
    const pay = payCents(minutes, wage), travel = travelCents(km, rate);
    const g = wages.get(wage) || { wageCents: wage, minutes: 0, cents: 0 };
    g.minutes += minutes; g.cents += pay; wages.set(wage, g);
    if (km) { const h = rates.get(rate) || { rateMillis: rate, kmTenths: 0, cents: 0 }; h.kmTenths += km; h.cents += travel; rates.set(rate, h); }
    out.minutes += minutes; out.km += km; out.pay += pay; out.travel += travel;
  }
  out.total = out.pay + out.travel;
  out.wages = [...wages.values()].sort((a, b) => a.wageCents - b.wageCents);
  out.rates = [...rates.values()].sort((a, b) => a.rateMillis - b.rateMillis);
  return out;
}

/** Gearbeitete Minuten in Monaten, die noch nicht abgerechnet sind (für den sofortigen Kontostand bei späterer Auszahlung). */
const ym = date => [Number(date.slice(0, 4)), Number(date.slice(5, 7))];
export const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Neuer Stundenlohn: Überstundenkonto am ersten Tag des Monats mit neuem Lohn wertgleich umrechnen
 * (z. B. 130 h zu 17 € = 2.210 € → 110,50 h zu 20 €), auf den Takt aufgerundet – zu deinen Gunsten
 * (bei Minusstunden also weniger Minus). Erst wenn der Monat begonnen hat. Ergebnis: Kontobuchungen kind 'wage'.
 */
export function wageConversions(state, employer, today = localISO()) {
  if (employer.template === 'yearly') return [];
  const step = unit(employer);
  const changes = [];
  const months = [...new Set((employer.monthSettings || []).map(s => `${s.year}-${String(s.month).padStart(2, '0')}-01`))].sort();
  for (const date of months) {
    if (date > today) break;
    const [y, m] = ym(date);
    const oldWage = settingsFor(employer, m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1)?.hourlyWageCents || 0;
    const newWage = settingsFor(employer, y, m)?.hourlyWageCents || 0;
    if (oldWage > 0 && newWage > 0 && oldWage !== newWage) changes.push({ date, oldWage, newWage });
  }
  if (!changes.length) return [];
  const own = state.overtime.filter(t => t.employerId === employer.id && t.kind !== 'wage');
  // Spätere Auszahlung: noch nicht abgerechnete Stunden zählen schon zum Konto (zum alten Lohn gearbeitet)
  const events = [...own.map(t => ({ date: t.date || '', minutes: t.minutes })), ...(employer.payLater ? unbookedEvents(state, employer) : [])];
  const out = [];
  for (const c of changes) {
    const before = (employer.openingOvertimeMinutes || 0) + sumBy(events.filter(ev => ev.date < c.date), ev => ev.minutes) + sumBy(out, t => t.minutes);
    if (!before) continue;
    const after = Math.ceil(before * c.oldWage / (c.newWage * step)) * step || 0; // nie „-0“
    const exact = before * c.oldWage / c.newWage;
    out.push({
      id: `wage-${employer.id}-${c.date}`, employerId: employer.id, date: c.date, minutes: after - before, kind: 'wage', createdAt: c.date,
      before, after, exact, oldWage: c.oldWage, newWage: c.newWage, reportKey: null, specialId: null,
      note: `Neuer Stundenlohn: ${decimalHours(before)} h zu ${formatAmount(c.oldWage, 100, 2)} € = ${decimalHours(after)} h zu ${formatAmount(c.newWage, 100, 2)} € (gleicher Geldwert)`,
    });
  }
  return out;
}

/** Übrige Buchungen eines Monats fürs Überstundenblatt (Korrekturen, Geld erhalten). */
export const monthMoves = (state, employer, prefix, key) => state.overtime
  .filter(t => t.employerId === employer.id && (t.date || '').startsWith(prefix) && t.reportKey !== key && !t.specialId && t.kind !== 'wage' && t.kind !== 'closing')
  .sort((a, b) => a.date.localeCompare(b.date));

/** Umrechnungen aller Arbeitgeber neu berechnen und ins Überstundenkonto übernehmen (idempotent). true = geändert. */
export function syncWageConversions(state, today = localISO()) {
  const old = JSON.stringify(state.overtime.filter(t => t.kind === 'wage'));
  const fresh = state.employers.flatMap(e => wageConversions(state, e, today));
  state.overtime = [...state.overtime.filter(t => t.kind !== 'wage'), ...fresh];
  return JSON.stringify(fresh) !== old;
}

export function unbookedMinutes(state, employer) {
  const done = new Set(state.reports.filter(r => r.employerId === employer.id).map(r => `${r.year}-${r.month}`));
  return state.entries.filter(x => x.employerId === employer.id && !done.has(`${Number(x.date.slice(0, 4))}-${Number(x.date.slice(5, 7))}`))
    .reduce((s, x) => s + equivMinutes(employer, x, settingsFor(employer, ...ym(x.date))?.hourlyWageCents || 0), 0);
}

/**
 * Sonderleistungen chronologisch abarbeiten (älteste zuerst).
 * Plusstunden (gearbeitet, Gutschriften) zahlen zuerst offene Sonderleistungen ab, der Rest geht aufs Konto.
 * Eine neue Sonderleistung wird sofort mit vorhandenem Guthaben verrechnet; was übrig bleibt, ist offen.
 * extra: zusätzliche Buchungen [{date, minutes}] (z. B. noch nicht abgerechnete Stunden oder die neue Monatsbuchung),
 * excludeKey: Buchung dieses Abschlusses weglassen, until: nur bis zu diesem Datum (JJJJ-MM-TT).
 * Ergebnis: { items: Map(specialId → {total, remaining, doneDate}), balance }
 */
export function specialLedger(state, employer, { extra = [], excludeKey = null, until = '9999' } = {}) {
  const specials = new Map(state.specials.filter(x => x.employerId === employer.id).map(x => [x.id, x]));
  const events = [...state.overtime.filter(t => t.employerId === employer.id && (!excludeKey || t.reportKey !== excludeKey))
    .map(t => ({ date: t.date || '', minutes: t.minutes, specialId: t.specialId, fixOf: t.fixOf, cents: t.amountCents, first: t.kind === 'wage', oldWage: t.oldWage, newWage: t.newWage })), ...extra]
    .filter(ev => ev.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date) || (b.first ? 1 : 0) - (a.first ? 1 : 0) || a.minutes - b.minutes); // Lohn-Umrechnung zuerst // am selben Tag erst Abzüge, dann Plusstunden
  const opening = employer.openingOvertimeMinutes || 0;
  let credit = Math.max(0, opening);
  const queue = opening < 0 ? [{ total: -opening, remaining: -opening, doneDate: null }] : [];
  const items = new Map();
  const u = unit(employer);
  for (let ev of events) {
    if (ev.fixOf && items.has(ev.fixOf)) { // Preis korrigiert: zuerst bei dieser Sonderleistung, Rest wie Plusstunden
      const it = items.get(ev.fixOf), i = queue.indexOf(it), d = ev.minutes, use = d < 0 ? Math.min(credit, -d) : Math.min(d, it.remaining);
      it.total -= d;
      (it.fixes ||= []).push({ date: ev.date, minutes: d, used: d < 0 ? use + d : use, cents: ev.cents });
      if (d < 0) { credit -= use; it.remaining += -d - use; if (it.remaining) { it.doneDate = null; if (i < 0) queue.push(it); } continue; }
      it.remaining -= use;
      if (use && !it.remaining) { it.doneDate = ev.date; queue.splice(i, 1); }
      if (d === use) continue;
      ev = { ...ev, minutes: d - use };
    }
    // Neuer Stundenlohn bei offenen Sonderleistungen: jede einzeln wertgleich umrechnen (abgerundet, zugunsten des Mitarbeiters);
    // der Rest der Konto-Umrechnung bleibt als Guthaben, damit der Stand genau zum Überstundenkonto passt.
    if (ev.first && ev.oldWage && ev.newWage && queue.length) {
      const before = queue.reduce((s, q) => s + q.remaining, 0);
      for (const q of queue) {
        const to = Math.floor(q.remaining * ev.oldWage / ev.newWage / u + 1e-9) * u;
        (q.conv ||= []).push({ date: ev.date, from: q.remaining, to, oldWage: ev.oldWage, newWage: ev.newWage });
        q.remaining = to;
        if (!to) q.doneDate = ev.date;
      }
      credit += ev.minutes - (before - queue.reduce((s, q) => s + q.remaining, 0));
      if (credit < 0) { queue[0].remaining -= credit; queue[0].doneDate = null; credit = 0; } // Rundungsrest bleibt offen
      for (let k = queue.length - 1; k >= 0; k--) if (!queue[k].remaining) queue.splice(k, 1);
      while (credit > 0 && queue.length) { const q = queue[0], use = Math.min(credit, q.remaining); q.remaining -= use; credit -= use; if (!q.remaining) { q.doneDate = ev.date; queue.shift(); } }
      continue;
    }
    let m = Math.abs(ev.minutes);
    if (ev.minutes >= 0) {
      while (m > 0 && queue.length) {
        const q = queue[0], use = Math.min(m, q.remaining);
        q.remaining -= use; m -= use;
        if (!q.remaining) { q.doneDate = ev.date; queue.shift(); }
      }
      credit += m;
    } else {
      const use = Math.min(credit, m);
      credit -= use; m -= use;
      const item = { total: Math.abs(ev.minutes), remaining: m, doneDate: m ? null : ev.date };
      if (ev.specialId && specials.has(ev.specialId)) items.set(ev.specialId, item);
      if (m) queue.push(item);
    }
  }
  return { items, balance: credit - queue.reduce((s, q) => s + q.remaining, 0) };
}

/**
 * Jahresübersicht: alle Sonderleistungen des Jahres plus ältere, die zum Jahresbeginn noch offen waren,
 * mit Stand zum Jahresende (abgearbeitet am … / noch offen).
 */
export function yearSpecialsReport(state, employer, year) {
  if (employer.template === 'yearly') return [];
  const p = period(employer, year), first = p.first, last = p.last;
  const prev = (() => { const d = new Date(`${first}T12:00:00`); d.setDate(0); return dateKey(d); })();
  // nur abgerechnete Stunden (auch bei „Geld später erhalten“): offen bis zur Abrechnung, wie bei allen Arbeitgebern
  const end = specialLedger(state, employer, { until: last });
  const start = specialLedger(state, employer, { until: prev });
  return state.specials
    .filter(x => x.employerId === employer.id && !isAdvance(x) && x.date <= last && (x.date >= first || (x.offset && (start.items.get(x.id)?.remaining || 0) > 0) || end.items.get(x.id)?.fixes?.some(f => f.date >= first)))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(x => ({ special: x, carried: x.date < first, openBefore: x.date < first ? start.items.get(x.id)?.remaining ?? null : null, ...(end.items.get(x.id) || { total: 0, remaining: 0, doneDate: null }) }));
}

/** Auslagen (vom Mitarbeiter vorgestreckt) eines Jahres bzw. einer Saison, nach Datum. */
export function yearAdvancesReport(state, employer, year) {
  if (employer.template === 'yearly') return [];
  const p = period(employer, year);
  return (state.specials || []).filter(x => x.employerId === employer.id && isAdvance(x) && inPeriod(p, x.date)).sort((a, b) => a.date.localeCompare(b.date));
}

/** Status-Text einer Sonderleistung in der Jahresübersicht. */
export function specialStatus(r) {
  if (!r.special.offset) return 'nicht verrechnet';
  if (r.remaining) return `offen ${hours(r.remaining)} (${euro(payCents(r.remaining, r.special.wageCents))})`;
  return r.doneDate ? `abgearbeitet ${r.doneDate.slice(8, 10)}.${r.doneDate.slice(5, 7)}.${r.doneDate.slice(0, 4)}` : 'abgearbeitet';
}

/** Noch nicht abgerechnete Arbeitstage als Buchungen (für den sofortigen Stand). */
export function unbookedEvents(state, employer) {
  const done = new Set(state.reports.filter(r => r.employerId === employer.id).map(r => `${r.year}-${r.month}`));
  return state.entries.filter(x => x.employerId === employer.id && !done.has(`${Number(x.date.slice(0, 4))}-${Number(x.date.slice(5, 7))}`))
    .map(x => ({ date: x.date, minutes: equivMinutes(employer, x, settingsFor(employer, ...ym(x.date))?.hourlyWageCents || 0) }));
}

/**
 * Verrechnung zum Monatsabschluss: Stand des Überstundenkontos und chronologisch abgearbeitete Sonderleistungen.
 * Spätere Auszahlung: eigenes zweites Blatt, sobald Stunden offen sind oder eine Sonderleistung betroffen ist.
 * Sonst (always = false): nur die Sonderleistungs-Tabelle fürs Überstundenblatt, wenn eine betroffen ist.
 */
export function settleInfo(state, employer, monthPrefix, c, always = !!employer.payLater) {
  if (employer.template === 'yearly') return null;
  const first = `${monthPrefix}-01`, last = `${monthPrefix}-${String(daysInMonth(Number(monthPrefix.slice(0, 4)), Number(monthPrefix.slice(5, 7)))).padStart(2, '0')}`;
  const dayBefore = (() => { const d = new Date(`${first}T12:00:00`); d.setDate(0); return dateKey(d); })();
  const opt = { excludeKey: c.key, extra: [{ date: last, minutes: c.diff }] };
  const start = specialLedger(state, employer, { ...opt, until: dayBefore });
  const end = specialLedger(state, employer, { ...opt, until: last });
  const rows = state.specials.filter(x => x.employerId === employer.id && x.offset && x.date <= last && end.items.has(x.id))
    .map(x => ({ special: x, ...end.items.get(x.id), openBefore: start.items.get(x.id)?.remaining ?? null }))
    .filter(r => r.special.date >= first || (r.openBefore ?? 0) > 0 || r.fixes?.some(f => f.date >= first))
    .sort((a, b) => a.special.date.localeCompare(b.special.date));
  // ohne Sonderleistung nur bei späterer Auszahlung, und nur wenn Stunden offen sind oder bewegt wurden
  if (!rows.length && !always) return null; // spätere Auszahlung: Blatt immer (Chef sieht den Stand)
  const inMonth = t => t.employerId === employer.id && t.date >= first && t.date <= last && t.reportKey !== c.key;
  return {
    startBalance: start.balance, endBalance: end.balance, worked: c.diff, wage: c.wage, first, last, rows,
    received: rows.filter(r => r.special.date >= first),
    advances: state.specials.filter(x => x.employerId === employer.id && isAdvance(x) && x.offset && x.date >= first && x.date <= last).sort((a, b) => a.date.localeCompare(b.date)),
    payments: state.overtime.filter(t => inMonth(t) && t.kind === 'payment'),
    others: state.overtime.filter(t => inMonth(t) && t.kind !== 'payment' && !t.specialId),
  };
}

/** Laufende Stempelung eines Arbeitgebers oder null. */
export const runFor = (state, employerId) => (state.running || []).find(x => x.employerId === employerId) || null;

/** Sonderleistungen/Sonderausgaben eines Zeitraums (prefix "JJJJ-" oder "JJJJ-MM-"), nach Datum sortiert. */
/** Sonderleistungen eines Arbeitgebers: prefix „2027-“/„2027-03-“ oder ein Zeitraum aus period(). */
export const specialsIn = (state, employerId, prefix) => (state.specials || [])
  .filter(x => x.employerId === employerId && (typeof prefix === 'string' ? x.date.startsWith(prefix) : inPeriod(prefix, x.date))).sort((a, b) => a.date.localeCompare(b.date));

/** Jahresabrechnung in Euro: Übertrag + Verdienst − Sonderleistungen − Geld erhalten + Auslagen. */
export function payout(total, specials, money = [], carry = 0) {
  const deducted = sumBy(specials, x => x.amountCents);
  const received = sumBy(money.filter(x => x.kind === 'received'), x => x.amountCents);
  const advanced = sumBy(money.filter(x => x.kind === 'advance'), x => x.amountCents);
  const corrected = sumBy(money.filter(x => x.kind === 'correction'), x => x.amountCents);
  return { deducted, received, advanced, corrected, carry, due: carry + total - deducted - received + advanced + corrected };
}

/** Schalter „Auslagen“ (Knopf „€ Auslage …“): selbst gesetzt, sonst an bei der Jahresabrechnung in Euro. */
export const advancesOn = e => (typeof e.advancesEnabled === 'boolean' ? e.advancesEnabled : e.template === 'yearly');
export const MONEY_KINDS = { received: 'Geld erhalten', advance: 'Auslage', correction: 'Korrektur' };
/** Wirkung auf „Auszuzahlen“ in Cent (Korrektur mit Vorzeichen). */
export const moneyEffect = x => (x.kind === 'received' ? -x.amountCents : x.amountCents);
/** Geld erhalten / Auslagen eines Zeitraums aus period(), nach Datum sortiert. */
export const moneyIn = (state, employerId, p) => (state.money || [])
  .filter(x => x.employerId === employerId && inPeriod(p, x.date)).sort((a, b) => a.date.localeCompare(b.date) || String(a.createdAt).localeCompare(String(b.createdAt)));
/** Betrag mit Vorzeichen: „+ 12,00 €“, „− 5,00 €“, „0,00 €“. */
export const signedEuro = c => `${c > 0 ? '+ ' : c < 0 ? '− ' : ''}${euro(Math.abs(c))}`;

/**
 * Stand einer Jahresabrechnung in Euro (Vorlage „Jahr“): der Rest des Vorjahres wird übertragen (auch ein Minus).
 * Ergebnis: payout() + { earnings, specials, money, period, carryText }.
 */
export function yearAccount(state, e, key) {
  const mine = x => x.employerId === e.id;
  const first = [...state.entries.filter(mine), ...(state.specials || []).filter(mine), ...(state.money || []).filter(mine)].reduce((m, x) => (x.date < m ? x.date : m), '9999');
  const from = first === '9999' ? key : Math.min(key, periodKeyOf(e, Number(first.slice(0, 4)), Number(first.slice(5, 7))));
  let carry = e.openingCents || 0, res = null; // übernommener Stand zählt ab dem ersten Jahr
  for (let k = from; k <= key; k++) {
    const p = period(e, k);
    const r = earnings(e, state.entries.filter(x => mine(x) && inPeriod(p, x.date)));
    const specials = specialsIn(state, e.id, p), money = moneyIn(state, e.id, p);
    res = { ...payout(r.total, specials, money, carry), earnings: r, specials, money, period: p, carryText: k === from ? 'Übernommener Stand' : `Übertrag aus ${p.prevLabel}` };
    carry = res.due;
  }
  return res;
}

/** Wert des Übertrags ins neue Jahr (Kontostand Ende Jahr × letzter Stundenlohn des Jahres). */
export function carryValue(summary) {
  const wage = summary.months.filter(m => m.wage).at(-1)?.wage || summary.wages.at(-1) || 0;
  return { wage, cents: payCents(summary.endBalance, wage) };
}

/** km-Zehntel als Text: ganze km ohne Komma. */
export const kmText = t => formatAmount(t, 10, t % 10 ? 1 : 0);

export const daysInMonth = (year, month) => new Date(year, month, 0).getDate();

export function parseDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return { year: y, month: m, day: d, weekday: new Date(y, m - 1, d).getDay() };
}

export function routeText(route) {
  if (!route) return '';
  const stops = [route.from, ...(route.stops || [])].filter(Boolean);
  if (route.roundTrip && route.from) stops.push(route.from);
  return stops.join(' › ');
}

// ---------- Uhrzeiten, Einträge, Überstunden ----------

export function minutesToTime(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export const timeOfDate = date => minutesToTime(date.getHours() * 60 + date.getMinutes());

/** Abrechnungstakt eines Arbeitgebers in Minuten: 15 (Viertelstunden, Standard) oder 1 (minutengenau). */
export const unit = employer => (employer?.quarterHours === false ? 1 : 15);
/** Uhrzeit für einen Ausgleichstag: Beginn 3:00–7:00 (je Tag fest), Ende aus den Minuten. */
export function earlyShift(employer, date, minutes) {
  let h = 2166136261; // FNV-1a über Arbeitgeber und Datum – gleiche Zeit in Vorschau und fertigem PDF
  for (const ch of `${employer?.id || ''}|${date}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const step = unit(employer);
  const start = 180 + (h % (240 / step + 1)) * step;
  return { start: minutesToTime(start), end: minutesToTime(start + minutes) };
}

/** Auf den Takt abrunden. */
export const floorUnit = (minutes, step = 15) => Math.floor(minutes / step) * step;

/** Viertelstunden-Rundung einer Uhrzeit "HH:MM"; minutengenau bei quarterHours === false. */
export function roundTime(text, employer) {
  const m = timeToMinutes(text);
  if (m === null) return '';
  if (unit(employer) === 1) return minutesToTime(m);
  const rest = m % 15;
  return minutesToTime(rest < 8 ? m - rest : m + 15 - rest);
}

export function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** "2027-01-08" → "Fr 08.01." */
export function shortDate(iso) {
  const p = parseDate(iso);
  return `${WEEKDAYS_SHORT[p.weekday]} ${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.`;
}

export function entriesInMonth(entries, employerId, year, month) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  return entries.filter(e => e.employerId === employerId && e.date.startsWith(prefix))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

export function overtimeBalance(employer, overtime) {
  return (employer.openingOvertimeMinutes || 0)
    + overtime.filter(t => t.employerId === employer.id).reduce((sum, t) => sum + t.minutes, 0);
}

/** Mit Vorzeichen: "+2,00 h" / "-1,50 h" */
export const signedHours = minutes => (minutes > 0 ? '+' : '') + hours(minutes);

/** Dateiname ohne verbotene Zeichen, Leerzeichen als „_“ (z. B. Sauerwald-Transporte_Stundenzettel_Dezember_2026). */
export function safeFileName(name) {
  return String(name).replace(/[\\/:*?"<>|]+/g, '-').trim().replace(/\s+/g, '_') || 'WorkDesk';
}

// ---------- Vorlagen, Monatsgrenze, Beispieldaten ----------

export const TEMPLATE_INFO = {
  sauerwald: {
    name: 'Sauerwald-Zettel', description: 'Nachbau des Papierzettels, Tag 1–31, Spalten 8+? und Nachtst.',
    title: 'Sauerwald Transporte - Stundenzettel',
    notes: 'Bei der Zeile "8+" eine 1 einfügen, für jeden Tag mit über 8h\nBei der Zeile "Nachst" alle Stunden zwischen 0-6 Uhr eintragen',
  },
  monthly: { name: 'Monatsnachweis', description: 'Alle Tage des Monats, Bemerkung, Pause, Summe und Betrag.', title: 'Stundennachweis', notes: '' },
  yearly: { name: 'Jahresübersicht', description: 'Kennzahlen, alle Einsätze mit Fahrtstrecke, Monatsübersicht.', title: 'Jahresübersicht', notes: '' },
};

export function templateTexts(settings, key) {
  const own = settings?.templateTexts?.[key] || {};
  const def = TEMPLATE_INFO[key] || TEMPLATE_INFO.monthly;
  return {
    title: typeof own.title === 'string' && own.title.trim() ? own.title.trim() : def.title,
    notes: typeof own.notes === 'string' ? own.notes : def.notes,
  };
}

/** Monatsgrenze in Minuten (bei Verdienstgrenze über den Stundenlohn umgerechnet) oder null. */
export function monthLimitMinutes(employer, year, month) {
  if (!employer.monthlyLimitEnabled) return null;
  const s = settingsFor(employer, year, month);
  if (!s || !(s.limitValue > 0)) return null; // Grenze 0 = keine Grenze eingetragen
  const raw = s.limitKind === 'hours' ? s.limitValue : minutesWithin(s.limitValue, s.hourlyWageCents);
  return raw === null ? null : floorUnit(raw, unit(employer));
}

/** Auf volle Viertelstunden abrunden (damit eine Grenze nie überschritten wird). */
export const floorQuarter = minutes => Math.floor(minutes / 15) * 15;

/** Erfundene Einträge zum Ausprobieren (Oktober bis Dezember 2026). Alle mit example: true markiert. */
export function exampleData(employer, now = new Date()) {
  const rows = [
    ['2026-10-02', '04:00', '14:30', 30, 'TL Oberweißbach'], ['2026-10-09', '03:45', '15:30', 30, 'TL Oberweißbach'],
    ['2026-10-16', '05:00', '13:00', 0, 'Tour Meschede – Arnsberg'], ['2026-10-23', '04:15', '16:00', 45, 'TL Oberweißbach'],
    ['2026-10-30', '06:00', '12:00', 0, 'Lager Winterberg aufräumen'], ['2026-11-06', '04:00', '15:00', 30, 'TL Olsberg'],
    ['2026-11-13', '03:45', '15:45', 30, 'TL Oberweißbach'], ['2026-11-20', '05:30', '14:00', 30, 'Tour Brilon'],
    ['2026-11-27', '04:00', '16:15', 45, 'TL Oberweißbach'], ['2026-12-04', '04:00', '15:30', 30, 'TL Oberweißbach'],
    ['2026-12-11', '05:00', '13:30', 30, 'Tour Meschede – Arnsberg'], ['2026-12-15', '04:15', '12:00', 0, 'Lager Winterberg'],
  ];
  const at = now.toISOString();
  return {
    entries: rows.map(([date, start, end, breakMinutes, note]) => ({
      ...DEFAULT_ENTRY, id: uuid(), employerId: employer.id, date, start, end, breakMinutes, note, createdAt: at, updatedAt: at, history: [], example: true,
    })),
    monthSetting: { ...DEFAULT_MONTH, year: 2026, month: 10, hourlyWageCents: 1700, updatedAt: at, example: true },
  };
}

// ---------- Monatsabschluss ----------

export const closingKey = (employerId, year, month) => `${employerId}:${year}-${String(month).padStart(2, '0')}`;

/** Kontostand ohne die Buchungen eines (früheren) Abschlusses desselben Monats. */
export const SPLIT_KEEP_MIN = 360; // ein geteilter Tag behält mindestens 6 h auf dem Stundenzettel

/**
 * Tage für den Stundenzettel wählen: Summe möglichst nah an `target`, nie darüber.
 * Ganze Tage; zusätzlich darf pro Monat EIN Tag (ein Eintrag, über 6 h) geteilt werden:
 * mindestens 6 h bleiben auf dem Stundenzettel (Beginn bis Beginn+x), der Rest geht aufs Überstundenkonto.
 * Ergebnis: { keep, bank, minutes, split: null | { date, keep: Minuten auf dem Zettel } }
 */
export function pickPaidDays(entries, target, step = 15, minutesOf = entryMinutes) {
  const byDate = new Map();
  for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) || []), e]);
  const days = [...byDate].map(([date, list]) => ({ date, list, minutes: list.reduce((s, e) => s + minutesOf(e), 0), own: list.some(hasOwnWage) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const total = days.reduce((s, d) => s + d.minutes, 0);
  if (target >= total) return { keep: days.map(d => d.date), bank: [], minutes: total, split: null };
  const reachOf = skip => {
    const reach = new Map([[0, []]]); // erreichbare Summe → gewählte Tage
    days.forEach((d, i) => {
      if (i === skip) return;
      for (const [s, idx] of [...reach]) if (s + d.minutes <= target && !reach.has(s + d.minutes)) reach.set(s + d.minutes, [...idx, i]);
    });
    return reach;
  };
  const full = reachOf(-1);
  let best = { minutes: Math.max(...full.keys()), idx: full.get(Math.max(...full.keys())), split: null };
  days.forEach((d, i) => {
    if (d.list.length !== 1 || d.own || d.minutes <= SPLIT_KEEP_MIN || best.minutes === target) return; // Tag mit eigenem Lohn nie teilen
    for (const [s, idx] of reachOf(i)) {
      const part = Math.min(d.minutes - step, floorUnit(target - s, step));
      if (part >= SPLIT_KEEP_MIN && s + part > best.minutes) best = { minutes: s + part, idx: [...idx, i], split: { date: d.date, keep: part } };
    }
  });
  if (!best.minutes) return { keep: days.map(d => d.date), bank: [], minutes: 0, split: null }; // kein Tag passt: wie „Nichts auszahlen“ (alle gelb)
  const chosen = new Set(best.idx);
  return { keep: days.filter((_, i) => chosen.has(i)).map(d => d.date), bank: days.filter((_, i) => !chosen.has(i)).map(d => d.date), minutes: best.minutes, split: best.split };
}

/** Eigene Tage-Auswahl: je Datum Minuten (wertgleich) und ob teilbar. */
export function selectionDays(list, minutesOf = entryMinutes) {
  const by = new Map();
  for (const x of list) by.set(x.date, [...(by.get(x.date) || []), x]);
  return [...by].sort((a, z) => a[0].localeCompare(z[0])).map(([date, l]) => ({ date, list: l, minutes: l.reduce((s, x) => s + minutesOf(x), 0), splittable: l.length === 1 && !hasOwnWage(l[0]) }));
}
/** Eigene Auswahl { off, split } → wie pickPaidDays. */
export function selectionResult(days, sel) {
  const off = new Set(sel.off);
  let minutes = 0;
  const keep = [], bank = [];
  for (const d of days) {
    if (sel.split?.date === d.date) { keep.push(d.date); minutes += sel.split.keep; } else if (off.has(d.date)) bank.push(d.date); else { keep.push(d.date); minutes += d.minutes; }
  }
  return { keep, bank, minutes, split: sel.split ? { ...sel.split } : null };
}
/** Auf die nächste Viertelstunde (genau in der Mitte: aufrunden). 2,38 h → 2,50 h. */
export const roundQuarter = m => Math.round(m / 15) * 15;
/** „Halb“: auf Viertelstunden, der größere Teil bleibt auf dem Stundenzettel (4,75 h → 2,50 h + 2,25 h). */
export const halfKeep = total => Math.ceil(total / 2 / 15) * 15;

/** Einträge für Stundenzettel und Überstundenblatt aufteilen (geteilter Tag: vorne auf den Zettel, Rest aufs Konto). */
export function sheetEntries(entries, c) {
  const kept = [], banked = [];
  for (const e of entries) {
    if (c.split?.date === e.date) {
      const cut = minutesToTime(timeToMinutes(e.start) + c.split.keep);
      kept.push({ ...e, end: cut, breakMinutes: 0, splitPart: true });
      banked.push({ ...e, start: cut, note: `${e.note || ''} (aufgeteilt / Rest)`.trim(), splitPart: true });
    } else if (c.banked?.includes(e.date)) banked.push(e);
    else kept.push(e);
  }
  return { kept, banked };
}

/** Erhaltener Betrag → Minuten (auf die Minute gerundet). */
export const paymentMinutes = (cents, wageCents) => (wageCents > 0 ? Math.round(cents * 60 / wageCents) : 0);

/**
 * Abgerechnete Monate, deren Einträge sich danach geändert haben (gelöscht, ergänzt, Zeiten geändert).
 * Die Überstundenbuchung stammt dann noch aus der alten Abrechnung → neu abrechnen.
 */
export function staleMonths(state, employer) {
  const keys = new Set(state.reports.filter(r => r.employerId === employer.id && r.month > 0).map(r => `${r.year}-${r.month}`));
  return [...keys].map(k => {
    const [year, month] = k.split('-').map(Number);
    const r = reportsFor(state.reports, employer.id, year, month).at(-1);
    const worked = monthEquivMinutes(state, employer, year, month);
    const specials = monthSpecialMinutes(state, employer.id, `${year}-${String(month).padStart(2, '0')}`);
    const specialsChanged = Number.isFinite(r?.specialMinutes) && r.specialMinutes !== specials;
    return r && (worked !== r.workedMinutes || specialsChanged) ? { year, month, booked: r.workedMinutes, worked, specialsChanged } : null;
  }).filter(Boolean).sort((a, b) => a.year - b.year || a.month - b.month);
}

/** Summe der mit dem Konto verrechneten Sonderleistungen eines Monats (Minuten). */
export function monthSpecialMinutes(state, employerId, monthPrefix) {
  return sumBy((state.specials || []).filter(x => x.employerId === employerId && x.offset && x.date.startsWith(`${monthPrefix}-`)), x => x.minutes);
}

export function overtimeBalanceExcept(employer, overtime, reportKey) {
  return overtimeBalance(employer, overtime.filter(t => t.reportKey !== reportKey));
}

export function reportsFor(reports, employerId, year, month) {
  return reports.filter(r => r.employerId === employerId && r.year === year && r.month === month).sort((a, b) => a.version - b.version);
}

export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const sumBy = (list, f) => list.reduce((s, x) => s + f(x), 0);

/**
 * Jahresübersicht wie die Numbers-Tabelle: je Monat gearbeitet, ausgezahlt (aus dem Abschluss),
 * Überstunden (gearbeitet − ausgezahlt) und Bemerkung; dazu Übertrag aus dem Vorjahr und Endstand.
 */
// ---------- Jahr oder Saison (Startmonat je Arbeitgeber) ----------
export const seasonStart = e => { const s = Number(e?.seasonStart); return s >= 1 && s <= 12 ? s : 1; };
export const isSeason = e => seasonStart(e) !== 1;
/** „Jahres“ oder „Saison“ – für Jahresbericht/Saisonbericht, Jahresabschluss/Saisonabschluss usw. */
export const yearWord = e => (isSeason(e) ? 'Saison' : 'Jahres');
/** Zeitraum-Schlüssel eines Monats: Jahr, in dem der Zeitraum beginnt (Saison Nov 2026–Okt 2027 → 2026). */
export const periodKeyOf = (e, year, month) => (month >= seasonStart(e) ? year : year - 1);
const keyShift = e => { const n = new Date(); return periodKeyOf(e, n.getFullYear(), n.getMonth() + 1) - n.getFullYear(); };
/** Die Jahresauswahl der Arbeitgeberseite (Kalenderjahr) → angezeigter Zeitraum, und zurück. */
export const viewKey = (e, viewYear) => viewYear + keyShift(e);
export const viewYearOf = (e, key) => key - keyShift(e);
const p2 = n => String(n).padStart(2, '0');
/** Zeitraum: 12 Monate ab dem Startmonat (label „2027“/„2026/27“). */
export function period(e, key) {
  const s = seasonStart(e);
  const months = Array.from({ length: 12 }, (_, i) => ({ year: key + Math.floor((s - 1 + i) / 12), month: ((s - 1 + i) % 12) + 1 }));
  const a = months[0], z = months[11];
  const label = s === 1 ? String(key) : `${key}/${p2((key + 1) % 100)}`;
  return { key, months, first: `${a.year}-${p2(a.month)}-01`, last: `${z.year}-${p2(z.month)}-${p2(daysInMonth(z.year, z.month))}`,
    label, name: `${s === 1 ? 'Jahr' : 'Saison'} ${label}`, prevLabel: s === 1 ? String(key - 1) : `${key - 1}/${p2(key % 100)}`, word: yearWord(e) };
}
export const inPeriod = (p, date) => date >= p.first && date <= p.last;

/**
 * Verlauf des Überstundenkontos im laufenden Jahr bzw. der Saison bis zum abgerechneten Monat (fürs Überstundenblatt).
 * Buchungen ohne den bisherigen Abschluss dieses Monats, dazu die neue Veränderung diff.
 */
export function periodHistory(state, e, m, key, diff) {
  const p = period(e, periodKeyOf(e, m.year, m.month));
  const others = state.overtime.filter(t => t.employerId === e.id && t.reportKey !== key);
  const carryIn = (e.openingOvertimeMinutes || 0) + sumBy(others.filter(t => t.date && t.date < p.first), t => t.minutes);
  let balance = carryIn;
  const history = [];
  for (const x of p.months) {
    const prefix = `${x.year}-${p2(x.month)}-`;
    const change = sumBy(others.filter(t => t.date?.startsWith(prefix)), t => t.minutes) + (x.year === m.year && x.month === m.month ? diff : 0);
    balance += change;
    history.push({ month: x.month, year: x.year, change, balance });
    if (x.year === m.year && x.month === m.month) break;
  }
  return { carryIn, history, period: p };
}

/** Eigene Notizen für den Jahresabschluss: { general, months: { 1..12: Text } } – jederzeit im Jahr eintragbar. */
export const yearNotes = (employer, year) => ({ general: '', months: {}, ...(employer.yearNotes?.[year] || {}) });

export function yearSummary(state, employer, year, { cal = false } = {}) {
  const per = period(cal ? { ...employer, seasonStart: 1 } : employer, year);
  const start = per.first, end = per.last;
  const ot = state.overtime.filter(t => t.employerId === employer.id);
  const carryIn = (employer.openingOvertimeMinutes || 0) + sumBy(ot.filter(t => t.date && t.date < start), t => t.minutes);
  const inYear = ot.filter(t => t.date >= start && t.date <= end);
  const months = [];
  for (const { year: y, month } of per.months) {
    const list = entriesInMonth(state.entries, employer.id, y, month);
    const worked = sumBy(list, entryMinutes);
    const ownList = list.filter(hasOwnWage);
    const report = reportsFor(state.reports || [], employer.id, y, month).at(-1) || null;
    const wage = report?.wageCents ?? settingsFor(employer, y, month)?.hourlyWageCents ?? 0;
    const prefix = `${y}-${String(month).padStart(2, '0')}-`;
    const specials = (state.specials || []).filter(x => x.employerId === employer.id && x.offset && x.date.startsWith(prefix));
    // Sonderleistungen zählen als ausgezahlt; Auslagen (vom Mitarbeiter vorgestreckt) gehen als Plus aufs Konto
    const specialMinutes = sumBy(specials.filter(x => !isAdvance(x)), x => x.minutes), advanceMinutes = -sumBy(specials.filter(isAdvance), x => x.minutes);
    const notes = [yearNotes(employer, year).months[month], report?.note, // Umrechnung bei neuem Lohn: eigene Zeile in der Übersicht
      ...ownList.map(x => `${x.date.slice(8, 10)}.${x.date.slice(5, 7)}. ${x.note || 'Eintrag'}: ${decimalHours(entryMinutes(x))} h mit anderem Stundenlohn ${formatAmount(x.wageCents, 100, 2)} €${wage ? ` = ${decimalHours(equivMinutes(employer, x, wage))} h zu ${formatAmount(wage, 100, 2)} €` : ''}`)].filter(Boolean); // Sonderleistungen und Auslagen: unten je einmal mit Vorzeichen
    // „Geld erhalten“ (Spätere Auszahlung): zählt im Monat des Zahlungseingangs als ausgezahlt.
    const payments = inYear.filter(t => t.kind === 'payment' && t.date.startsWith(prefix)).sort((a, b) => a.date.localeCompare(b.date));
    const paymentMinutes = -sumBy(payments, t => t.minutes);
    if (payments.length) notes.push('Lohn erhalten ' + payments.map(t => `am ${t.date.slice(8, 10)}.${t.date.slice(5, 7)}.: ${formatAmount(t.amountCents || 0, 100, 2)} €`).join(', '));
    // kurz im Monat: erhaltene Sonderleistungen und Auslagen (ausführlich unten in der Jahresübersicht)
    for (const x of specials) notes.push(`${isAdvance(x) ? 'Auslage' : 'Sonderleistung'}: ${x.description} (${formatAmount(x.amountCents, 100, 2)} € = ${signedHours(-x.minutes)})`);
    const closed = !!report || specials.length > 0 || payments.length > 0;
    months.push({
      month, year: y, worked, count: list.length, wage, closed, note: notes.join('; '), specialMinutes, paymentMinutes, advanceMinutes, sonder: advanceMinutes - specialMinutes,
      workedCents: sumBy(list, x => payCents(entryMinutes(x), hasOwnWage(x) ? x.wageCents : wage)), ownWage: list.some(hasOwnWage),
      specialCents: sumBy(specials.filter(x => !isAdvance(x)), x => x.amountCents), advanceCents: sumBy(specials.filter(isAdvance), x => x.amountCents), paymentCents: sumBy(payments, t => t.amountCents || 0), open: list.length > 0 && !report,
      paid: report || payments.length ? (report ? report.paidMinutes : 0) + paymentMinutes : null, // nur Stunden (Sonderleistungen eigene Spalte)
      overtime: closed ? (report ? report.workedMinutes - report.paidMinutes : 0) - specialMinutes - paymentMinutes + advanceMinutes : null,
      reportPaid: report ? report.paidMinutes : null, reportPaidCents: report?.paidCents ?? null,
      balance: closed ? carryIn + sumBy(inYear.filter(t => t.date <= `${prefix}31`), t => t.minutes) : null, // Kontostand am Monatsende
    });
  }
  const closed = months.filter(m => m.closed);
  return {
    year, period: per, months, carryIn, generalNote: yearNotes(employer, year).general || '',
    totals: {
      worked: sumBy(months, m => m.worked), paid: sumBy(months, m => m.paid || 0), sonder: sumBy(months, m => m.sonder), overtime: sumBy(closed, m => m.overtime),
      workedCents: sumBy(months, m => m.workedCents),
      paidCents: sumBy(closed, m => (m.reportPaidCents ?? payCents(m.reportPaid || 0, m.wage)) + m.paymentCents),
      overtimeCents: sumBy(closed, m => payCents(m.overtime, m.wage)),
    },
    corrections: sumBy(inYear.filter(t => !['closing', 'special', 'payment', 'wage'].includes(t.kind)), t => t.minutes),
    conversions: inYear.filter(t => t.kind === 'wage').sort((a, b) => a.date.localeCompare(b.date))
      .map(t => ({ ...t, balance: carryIn + sumBy(inYear.filter(u => u.date <= t.date), u => u.minutes) })), // Stand nach der Umrechnung
    conversion: sumBy(inYear.filter(t => t.kind === 'wage'), t => t.minutes),
    endBalance: carryIn + sumBy(inYear, t => t.minutes),
    wages: [...new Set(months.filter(m => m.wage).map(m => m.wage))],
  };
}

// ---------- Feiertage, Ausgleichstage, Sonderleistungen ----------

/** Wochentage für Ausgleichstage, wichtigster zuerst (Konzept 8.3): Sa, Fr, Mo, Do, Di, Mi, So. */
export const ALLOCATION_PRIORITY = [6, 5, 1, 4, 2, 3, 0];

/** Ein Tag mit Überstundenverrechnung hat mindestens 2 und höchstens 13 Stunden. */
export const ALLOC_MIN = 120;
export const ALLOC_MAX = 780;

/**
 * Verteilt Stunden aus dem Überstundenkonto auf freie Tage des Monats (ohne eigene Einträge) nach Priorität.
 * Je Tag 2–13 h (höchstens die Einstellung des Arbeitgebers), gleichmäßig in Viertelstunden.
 * Ergebnis: { items: [{date, minutes}], error: null | 'small' (unter 2 h) | 'days' (zu wenig freie Tage) }.
 */
export function allocateCompensation(employer, entries, year, month, minutes, random = Math.random) {
  if (minutes <= 0) return { items: [], error: null };
  if (minutes < ALLOC_MIN) return { items: [], error: 'small' };
  const busy = new Set(entries.filter(e => e.employerId === employer.id).map(e => e.date));
  const hol = employer.allocationOnHolidays ? new Map() : holidays(year, employer.stateCode);
  const max = Math.min(ALLOC_MAX, Math.max(ALLOC_MIN * 2, employer.allocationMaxMinutes || 480));
  const days = [];
  for (let d = 1; d <= daysInMonth(year, month); d++) {
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!busy.has(iso) && !hol.has(iso)) days.push({ iso, rank: ALLOCATION_PRIORITY.indexOf(new Date(year, month - 1, d).getDay()) });
  }
  days.sort((a, b) => a.rank - b.rank || a.iso.localeCompare(b.iso));
  // So wenige Tage wie nötig – aber lieber einen Tag mehr, als gleich viel auf zwei Tage zu schreiben.
  const total = Math.floor(minutes / 15), lo = ALLOC_MIN / 15, hi = Math.floor(max / 15);
  let count = Math.ceil(minutes / max);
  if (days.length < count) return { items: [], error: 'days' };
  let amounts = splitUneven(total, count, lo, hi, random);
  while (!isUneven(amounts) && count < days.length && (count + 1) * lo <= total) {
    count++;
    amounts = splitUneven(total, count, lo, hi, random);
  }
  const rest = minutes % 15;
  const items = days.slice(0, count).map((day, i) => ({ date: day.iso, minutes: amounts[i] * 15 }));
  if (rest) items.reduce((m, x) => (x.minutes < m.minutes ? x : m)).minutes += rest; // Rest unter 15 min auf den kleinsten Tag
  return { items: items.sort((a, b) => a.date.localeCompare(b.date)), error: null };
}

/**
 * Teilt `total` Viertelstunden zufällig und bewusst ungleichmäßig auf `count` Tage (je lo…hi).
 * Es wird mehrmals gewürfelt; bevorzugt eine Verteilung, in der sich alle Tage um mindestens 30 Minuten unterscheiden.
 */
const isUneven = parts => {
  if (parts.length < 2) return true;
  const s = [...parts].sort((a, b) => a - b);
  return s.slice(1).every((v, i) => v - s[i] >= 2);
};

export function splitUneven(total, count, lo, hi, random = Math.random) {
  if (count <= 1) return [total];
  let best = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const weights = Array.from({ length: count }, () => 0.35 + random() * 1.3);
    const sumW = weights.reduce((a, b) => a + b, 0);
    const free = total - count * lo;
    const parts = weights.map(w => Math.min(hi, lo + Math.floor(free * w / sumW)));
    let left = total - parts.reduce((a, b) => a + b, 0);
    for (let guard = 0; left > 0 && guard < 10000; guard++) {
      const i = Math.floor(random() * count);
      if (parts[i] < hi) { parts[i]++; left--; }
    }
    if (left > 0) continue;
    const distinct = new Set(parts).size;
    const sorted = [...parts].sort((a, b) => a - b);
    const gap = Math.min(...sorted.slice(1).map((v, i) => v - sorted[i])); // kleinster Abstand zwischen zwei Tagen
    if (!best || distinct > best.distinct || (distinct === best.distinct && gap > best.gap)) best = { parts, distinct, gap };
    if (distinct === count && gap >= 2) break; // mindestens 30 min Unterschied
  }
  if (best && best.distinct === 1) { // alle gleich: eine Stunde verschieben, wenn die Grenzen es erlauben
    const p = best.parts, shift = Math.min(4, p[0] - lo, hi - p[1]);
    if (shift > 0) { p[0] -= shift; p[1] += shift; }
  }
  return best.parts;
}

export const SPECIAL_KINDS = { goods: 'Sachleistung (z. B. Gerät gekauft)', money: 'Geldzahlung / Vorschuss', other: 'Sonstiges', advance: 'Auslage (vom Mitarbeiter vorgestreckt)' };
/** Auslage: vom Mitarbeiter vorgestreckt – Plusstunden statt Abzug (minutes ist dann negativ = Gutschrift). */
export const isAdvance = x => x?.kind === 'advance';
/** Wirkung einer Sonderleistung/Auslage in Euro: erhalten = +, vorgestreckt = − (aus Sicht „bereits bezahlt“). */
export const specialSignedCents = x => (isAdvance(x) ? -x.amountCents : x.amountCents);
/** Auslage in Stunden: Betrag ÷ Stundenlohn, auf den Takt AUFgerundet – zugunsten des Mitarbeiters. */
export const advanceMinutes = (amountCents, wageCents, step = 15) => (wageCents > 0 ? Math.ceil(Math.round(amountCents * 60 / wageCents * 1000) / 1000 / step - 1e-9) * step : null);

/** Stundenwert einer Sonderleistung: Betrag ÷ Stundenlohn, auf volle Minuten gerundet. */
/** Sonderleistung in Stunden: Betrag ÷ Stundenlohn, auf den Takt (Viertelstunde) abgerundet – also zu deinen Gunsten. */
export const specialMinutes = (amountCents, wageCents, step = 15) => (wageCents > 0 ? Math.floor(Math.round(amountCents * 60 / wageCents * 1000) / 1000 / step) * step : null);

// ---------- Dokumentation mit Events (ohne Stundenlohn, ohne Abrechnung) ----------
/** Einträge eines Events, nach Datum und Beginn. */
export const eventEntries = (state, ev) => state.entries.filter(x => x.eventId === ev.id).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

/** Kennzahlen eines Events: Stunden, Tage, erhaltenes Geld, effektiver Stundenlohn, Zeitraum. */
export function eventInfo(state, ev) {
  const list = eventEntries(state, ev);
  const minutes = sumBy(list, entryMinutes);
  const paid = sumBy(ev.payments || [], p => p.amountCents);
  const dates = list.map(x => x.date).sort();
  const first = dates[0] || (ev.createdAt || '').slice(0, 10), last = dates.at(-1) || first;
  return { ev, list, minutes, paid, first, last, days: new Set(dates).size, payments: [...(ev.payments || [])].sort((a, b) => a.date.localeCompare(b.date)),
    perHour: minutes && paid ? Math.round(paid * 60 / minutes) : null, unpaid: ev.closed && !paid && !ev.settled };
}
/** Ein Event zählt zu dem Jahr, in dem es stattfand (erster Eintrag; ohne Einträge: angelegt am). */
export const eventYear = info => Number((info.first || '').slice(0, 4)) || null;

/** Jahresübersicht der Events (Kalenderjahr): je Event Stunden und Geld, Summen, Ø €/h über bezahlte Events. */
export function eventsYear(state, employer, year, now = new Date()) {
  const all = (state.events || []).filter(ev => ev.employerId === employer.id).map(ev => eventInfo(state, ev))
    .sort((a, b) => a.first.localeCompare(b.first) || a.ev.name.localeCompare(b.ev.name));
  const events = all.filter(i => eventYear(i) === year);
  // Noch offen aus Vorjahren (läuft noch oder Auszahlung nicht abgeschlossen): wird in jedes folgende Jahr mitgenommen,
  // bis die Auszahlung abgeschlossen ist – nur zum Anzeigen, die Summen zählen zum Jahr des Events (keine Doppelzählung).
  const carried = year <= now.getFullYear() ? all.filter(i => (eventYear(i) || year) < year && !i.ev.settled) : [];
  const loose = state.entries.filter(x => x.employerId === employer.id && x.date.startsWith(`${year}-`) && !x.eventId);
  const paidEvents = events.filter(i => i.paid > 0 && i.minutes > 0); // Ø nur über Events mit Geld und Stunden
  const paidMinutes = sumBy(paidEvents, i => i.minutes);
  const paid = sumBy(events, i => i.paid);
  return { year, events, loose, looseMinutes: sumBy(loose, entryMinutes), minutes: sumBy(events, i => i.minutes) + sumBy(loose, entryMinutes), paid,
    perHour: paidMinutes && paid ? Math.round(sumBy(paidEvents, i => i.paid) * 60 / paidMinutes) : null,
    open: events.filter(i => !i.ev.closed).length, unpaid: events.filter(i => i.unpaid).length, carried };
}

// ---------- Text für PDFs ----------
// Die Standardschrift der PDFs kennt nur den Zeichensatz WinAnsi (Latin-1 + € „“ – … usw.).
// Andere Zeichen würden als Zeichensalat gedruckt (z. B. → als „!'“). Darum: ersetzen oder weglassen.
const WIN_ANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const PDF_MAP = { '→': '->', '←': '<-', '⇒': '=>', '↔': '<->', '−': '-', '‑': '-', '≈': '~', '≤': '<=', '≥': '>=', '✓': '', '✔': '', '\u2009': ' ', '\u202f': ' ', '\u2007': ' ' };
export const pdfSafe = text => String(text).replace(/[^\u0000-\u00ff]/gu, ch => (WIN_ANSI.includes(ch) ? ch : ch in PDF_MAP ? PDF_MAP[ch]
  : ch.normalize('NFKD').replace(/[^\u0000-\u00ff]/gu, ''))); // z. B. ő → o, Emoji → weg

/** Erinnerung „Geld fehlt“: Events, seit payReminderWeeks Wochen fertig, Auszahlung offen. */
export function overdueEvents(state, employer, now = new Date()) {
  const w = Number(employer.payReminderWeeks ?? 4);
  if (!employer.docOnly || !w) return [];
  return (state.events || []).filter(ev => ev.employerId === employer.id && ev.closed && !ev.settled && ev.closedAt)
    .map(ev => ({ info: eventInfo(state, ev), weeks: Math.floor((now - new Date(ev.closedAt)) / 6048e5) }))
    .filter(o => o.weeks >= w).sort((a, b) => b.weeks - a.weeks);
}

/** Schutz vor vergessenem Ausstempeln: ab mehr als 15 Stunden nachfragen. */
export const LONG_RUN_MINUTES = 15 * 60;
export const runMinutes = (rawStart, now = new Date()) => Math.floor((now - new Date(rawStart)) / 6e4);

