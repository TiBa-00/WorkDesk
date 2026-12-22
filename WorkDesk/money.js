// Auslagen, Sonderleistungen, Geld erhalten: kleine reine Helfer (ohne Anzeige), auch für Rechenprüfung und Tests.
// Auslagen werden immer in Stunden umgerechnet (aufgerundet) und sofort mit dem Überstundenkonto bzw. offenen
// Sonderleistungen verrechnet – es gibt keine Auslagen in Euro neben dem Konto.
import * as L from './logic.js';

export const sumCents = list => list.reduce((s, x) => s + (x.amountCents || 0), 0);
/** Name und Notiz einer Auslage / Geldbuchung (ältere Einträge haben nur eine Notiz). */
export const nameOf = (x, fallback = 'Auslage') => x.description || x.title || x.note || fallback;
export const noteOf = x => (x.description || x.title ? x.note || '' : '');

/** Erledigt (abgerechnet)? Ja, sobald der Monat danach abgerechnet ist (die Buchung steht dann in der Abrechnungs-PDF). */
export function settled(state, e, x) {
  const p = L.parseDate(x.date);
  return L.reportsFor(state.reports, e.id, p.year, p.month).some(r => (r.createdAt || '') >= (x.createdAt || ''));
}
