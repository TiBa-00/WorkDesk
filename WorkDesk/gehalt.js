// Abrechnungsart „Gehalt“: Stunden aufschreiben, jeden Monat ein festes Gehalt (aus den Werten ab einem Monat),
// dazu Extras („€ Extra erhalten …“, z. B. Bonus, Trinkgeld). WorkDesk rechnet daraus den Stundenlohn aus.
// Kein Überstundenkonto, keine Grenze, keine Sonderleistungen. Nur Rechnen – keine Oberfläche (auch in Node nutzbar).
import * as L from './logic.js';

const p2 = n => String(n).padStart(2, '0');
export const isSalaried = e => !!e?.salaried;

/** Gehalt eines Monats laut Einstellungen (Werte ab einem Monat). */
export const salaryCentsFor = (e, year, month) => L.settingsFor(e, year, month)?.salaryCents || 0;

/** Stundenlohn aus Geld und Minuten (Cent pro Stunde) oder null ohne Stunden. */
export const perHourCents = (cents, minutes) => (minutes > 0 ? Math.round(cents * 60 / minutes) : null);

/** Ein Monat: Stunden, Tage, Gehalt, Extras, Summe und ausgerechneter Stundenlohn. */
export function salaryMonth(state, e, year, month) {
  const mk = `${year}-${p2(month)}`;
  const list = L.entriesInMonth(state.entries, e.id, year, month);
  const minutes = list.reduce((s, x) => s + L.entryMinutes(x), 0);
  const days = new Set(list.map(x => x.date)).size;
  const salaryCents = salaryCentsFor(e, year, month);
  const extras = (state.money || []).filter(x => x.employerId === e.id && x.kind === 'received' && (x.date || '').startsWith(mk))
    .sort((a, b) => (a.date + (a.createdAt || '')).localeCompare(b.date + (b.createdAt || '')));
  const extraCents = extras.reduce((s, x) => s + x.amountCents, 0);
  const totalCents = salaryCents + extraCents;
  return { year, month, key: mk, minutes, days, salaryCents, extras, extraCents, totalCents, perHour: perHourCents(totalCents, minutes),
    closed: L.reportsFor(state.reports, e.id, year, month).length > 0 };
}

/** Jahr bzw. Saison: alle Monate bis heute (spätere Monate ohne Gehalt), Summen und Ø-Stundenlohn. */
export function salaryYear(state, e, key, today = L.dateKey(new Date())) {
  const per = L.period(e, key), now = today.slice(0, 7);
  const months = per.months.map(m => {
    const r = salaryMonth(state, e, m.year, m.month);
    return `${m.year}-${p2(m.month)}` > now ? { ...r, salaryCents: 0, totalCents: r.extraCents, perHour: perHourCents(r.extraCents, r.minutes), future: true } : r;
  });
  const sum = k => months.reduce((s, m) => s + m[k], 0);
  const minutes = sum('minutes'), totalCents = sum('totalCents');
  return { per, months, minutes, days: sum('days'), salaryCents: sum('salaryCents'), extraCents: sum('extraCents'), totalCents, perHour: perHourCents(totalCents, minutes) };
}

/** Bis zum Monat im Jahr bzw. in der Saison (Verlauf auf dem Übersichtsblatt). */
export function salaryHistory(state, e, year, month) {
  const y = salaryYear(state, e, L.periodKeyOf(e, year, month), `${year}-${p2(month)}-${p2(L.daysInMonth(year, month))}`);
  const mk = `${year}-${p2(month)}`;
  const months = y.months.filter(m => m.key <= mk);
  const minutes = months.reduce((s, m) => s + m.minutes, 0), totalCents = months.reduce((s, m) => s + m.totalCents, 0);
  return { per: y.per, months, minutes, totalCents, perHour: perHourCents(totalCents, minutes) };
}

/** €/h zum Anzeigen: „9,36 €/h“ oder „–“. */
export const fmtPerHour = c => (c === null || c === undefined ? '–' : `${L.euro(c)}/h`);
