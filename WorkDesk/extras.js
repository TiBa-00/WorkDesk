// Erinnerungen (Kalender-Datei und Hinweise beim Öffnen) und Jahresabschluss.
import * as L from './logic.js';
import { esc, MONTHS, monthTitle, monthKey, fmtDate, timeRow, wireTimePickers, setTimePicker, section, openSheet, loadJsPDF, openViewer, toast } from './ui.js';
import * as R from './reports.js';
import * as store from './store.js';

const pad = n => String(n).padStart(2, '0');
const icsText = s => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');

/**
 * Kalender-Datei (.ics) mit Erinnerung am letzten Tag jedes Monats (bei Monatsabrechnung)
 * und am 31.12. für den Jahresabschluss. Ortszeit ohne Zeitzone, damit 18:00 immer 18:00 bleibt.
 */
export function reminderIcs(e, now = new Date()) {
  const [h, m] = (e.remindTime || '18:00').split(':');
  const y = now.getFullYear(), mo = now.getMonth() + 1;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const event = (uid, date, rule, title, text) => [
    'BEGIN:VEVENT', `UID:${uid}-${e.id}@workdesk`, `DTSTAMP:${stamp}`, `DTSTART:${date}T${pad(h)}${pad(m)}00`, 'DURATION:PT15M', `RRULE:${rule}`,
    `SUMMARY:${icsText(title)}`, `DESCRIPTION:${icsText(text)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT0M', `DESCRIPTION:${icsText(title)}`, 'END:VALARM', 'END:VEVENT'];
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WorkDesk//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  const open = 'WorkDesk über das Symbol auf dem Home-Bildschirm öffnen.';
  if (e.monthlyReportRequired) {
    lines.push(...event('monat', `${y}${pad(mo)}${pad(L.daysInMonth(y, mo))}`, 'FREQ=MONTHLY;BYMONTHDAY=-1',
      `WorkDesk: Abrechnung ${e.name}`, `Monatsende: Abrechnung für ${e.name} erstellen. ${open}`));
  }
  const endM = ((L.seasonStart(e) + 10) % 12) + 1, endD = L.daysInMonth(2025, endM), w = L.yearWord(e); // letzter Monat des Jahres/der Saison
  lines.push(...event('jahr', `${endM < mo ? y + 1 : y}${pad(endM)}${pad(endD)}`, `FREQ=YEARLY;BYMONTH=${endM};BYMONTHDAY=${endD}`,
    `WorkDesk: ${w}abschluss ${e.name}`, `${w === 'Jahres' ? 'Jahresende' : 'Saisonende'}: ${w}abschluss für ${e.name} erstellen. ${open}`));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Hinweise auf der Startseite: Monat/Jahr mit Einträgen, aber noch ohne Abrechnung. */
export function homeHints(S, today = new Date()) {
  const now = L.currentMonth(today);
  const lastDay = today.getDate() === L.daysInMonth(now.year, now.month);
  const hints = wageHints(S);
  // Ausstempeln vergessen? (mehr als 15 Stunden eingestempelt)
  for (const r of S.state.running || []) {
    const e = S.state.employers.find(x => x.id === r.employerId), m = L.runMinutes(r.rawStart, today);
    if (e && m > L.LONG_RUN_MINUTES) hints.push(`<a class="hint-row stale" href="#/a/${e.id}"><span class="grow">⚠︎ <b>${esc(e.name)}</b> · seit ${L.hours(m)} eingestempelt – Ausstempeln vergessen? Bei „Gehen“ Beginn und Ende prüfen.</span><span class="chev">›</span></a>`);
  }
  // Event-Modus: fertig gemeldet, aber das Geld fehlt seit Wochen
  for (const e of S.state.employers.filter(x => !x.archived)) {
    for (const o of L.overdueEvents(S.state, e, today)) {
      hints.push(`<a class="hint-row stale" href="#/a/${e.id}/event/${o.info.ev.id}"><span class="grow">⚠︎ <b>${esc(o.info.ev.name)}</b> · seit ${o.weeks} Wochen fertig, Auszahlung noch offen${o.info.paid ? ` (bisher ${L.euro(o.info.paid)})` : ' – noch kein Geld'}</span><span class="chev">›</span></a>`);
    }
  }
  // Wichtig fürs Geld: nach der Abrechnung geänderte Monate (immer, unabhängig von Erinnerungen)
  for (const e of S.state.employers.filter(x => !x.archived)) {
    for (const m of L.staleMonths(S.state, e)) {
      const what = m.worked !== m.booked ? `abgerechnet ${L.hours(m.booked)}, jetzt ${L.hours(m.worked)}` : 'Sonderleistungen im Monat geändert';
      hints.push(`<a class="hint-row stale" href="#/a/${e.id}/abschluss/${monthKey(m)}"><span class="grow">⚠︎ <b>${esc(e.name)}</b> · ${monthTitle(m)} wurde nach der Abrechnung geändert (${what}) – bitte neu abrechnen</span><span class="chev">›</span></a>`);
    }
  }
  for (const e of S.state.employers.filter(x => !x.archived && x.remindEnabled !== false && !x.docOnly)) { // Dokumentation: keine Abrechnungs-Erinnerung
    const has = (y, m) => L.entriesInMonth(S.state.entries, e.id, y, m).length > 0;
    if (e.monthlyReportRequired) {
      // die letzten 3 Monate, dazu der laufende am Monatsende
      const months = [1, 2, 3].map(k => { const d = new Date(now.year, now.month - 1 - k, 1); return { year: d.getFullYear(), month: d.getMonth() + 1 }; });
      if (lastDay) months.unshift(now);
      for (const m of months) {
        if (!has(m.year, m.month) || L.reportsFor(S.state.reports, e.id, m.year, m.month).length) continue;
        const today2 = m.year === now.year && m.month === now.month;
        hints.push(`<a class="hint-row" href="#/a/${e.id}/abschluss/${monthKey(m)}"><span class="grow">${today2 ? 'Heute ist Monatsende: ' : ''}<b>${esc(e.name)}</b> · ${monthTitle(m)} ist noch nicht abgerechnet</span><span class="chev">›</span></a>`);
      }
    }
    // Jahr bzw. Saison: am letzten Tag und bis 3 Monate danach erinnern
    const curKey = L.periodKeyOf(e, now.year, now.month), endToday = lastDay && L.period(e, curKey).months[11].month === now.month;
    const lastYear = endToday ? curKey : curKey - 1, lp = L.period(e, lastYear), z = lp.months[11];
    const since = now.year * 12 + now.month - (z.year * 12 + z.month);
    const yearHas = lp.months.some(m => has(m.year, m.month));
    if (yearHas && (endToday || (since >= 1 && since <= 3)) && !L.reportsFor(S.state.reports, e.id, lastYear, 0).length) {
      hints.push(`<button class="hint-row" data-action="year-close" data-id="${e.id}" data-year="${lastYear}"><span class="grow"><b>${esc(e.name)}</b> · ${lp.word}abschluss ${lp.label} ist noch offen</span><span class="chev">›</span></button>`);
    }
  }
  return hints.length ? `<section><h2 class="card-title">Zu erledigen</h2><div class="card hints">${hints.join('')}</div></section>` : '';
}

/** Jahresbox: grüner Hinweis, wenn abgeschlossen, und Knopf „Jahresabschluss erstellen“. */
export function yearClosingInfo(S, e, year) {
  const last = L.reportsFor(S.state.reports, e.id, year, 0).at(-1);
  return (last ? `<button class="list-row plain done-row" data-action="open-report" data-id="${last.id}"><span class="grow"><b class="ok">✓ ${L.yearWord(e)}abschluss erstellt</b> <small class="muted">${fmtDate(L.dateKey(new Date(last.createdAt)))}</small></span><span class="chev">›</span></button>` : '')
    + yearNotesButton(e, year)
    + `<button class="btn primary tint closing-btn" data-action="year-close" data-id="${e.id}" data-year="${year}" data-closed="${last ? 1 : ''}">${L.yearWord(e)}abschluss erstellen</button>`;
}

/** Titel eines archivierten PDFs: Monat oder Jahr. */
export const reportTitle = (r, e) => (r.month ? monthTitle(r) : e ? `${L.yearWord(e)}abschluss ${L.period(e, r.year).label}` : `Jahresabschluss ${r.year}`);

/** Einstellungsabschnitt „Erinnerung“ im Arbeitgeber. */
export function reminderSection(e, toggle, selectField, section) {
  const times = [];
  for (let h = 6; h <= 22; h++) for (const m of ['00', '30']) times.push([`${pad(h)}:${m}`, `${pad(h)}:${m} Uhr`]);
  return section('Erinnerung',
    toggle('remindEnabled', 'Hinweis beim Öffnen der App', e.remindEnabled !== false)
    + selectField('remindTime', 'Uhrzeit im Kalender', e.remindTime || '18:00', times)
    + `<button class="list-row plain accent" data-action="calendar-reminder" data-id="${e.id}">Kalender-Erinnerung hinzufügen …</button>`,
    `Die App selbst kann keine Mitteilungen planen. Deshalb gibt es zwei Wege: Beim Öffnen von WorkDesk steht oben „Zu erledigen“, wenn ${e.monthlyReportRequired ? 'ein Monat oder ' : ''}ein Jahr noch nicht abgerechnet ist. Und „Kalender-Erinnerung hinzufügen“ erstellt eine Kalender-Datei${e.monthlyReportRequired ? ' mit einer Erinnerung am letzten Tag jedes Monats und' : ' mit'} einer am 31.12. Im Teilen-Fenster „Kalender“ wählen – oder „In Dateien sichern“ und die Datei in der Dateien-App antippen.`);
}

/** Abschluss: welche ganzen Tage auf den Stundenzettel kommen und welche aufs Überstundenkonto. */
export function bankedInfo(c) {
  if (!c.banked?.length && !c.split) return '';
  const dh = L.decimalHours;
  const short = d => { const p = L.parseDate(d); return `${L.WEEKDAYS_SHORT[p.weekday]} ${p.day}.`; };
  const kept = c.dayCount - c.banked.length;
  return [`Auf den Stundenzettel: <b>${kept} von ${c.dayCount} Arbeitstagen = ${dh(c.paid)} h</b>${c.paid !== c.target ? ` (Ziel ${dh(c.target)} h)` : ''}`,
    c.banked.length ? `aufs Überstundenblatt: ${c.banked.map(short).join(', ')}` : '',
    c.split ? `<span class="split-note">geteilt: ${short(c.split.date)} ${dh(c.split.keep)} h auf den Zettel, Rest aufs Blatt (in der Vorschau orange)</span>` : '',
    `zusammen ${dh(c.worked - c.paid)} h aufs Konto`].filter(Boolean).join(' · ');
}

/** Startseite eines Arbeitgebers ohne Monatsabrechnung (z. B. ViBa): Jahreszahlen statt Monat.
 *  Vorlage „Jahr“: alles in Euro – oben groß der Stand (Plus = noch auszuzahlen, Minus = mehr erhalten als verdient). */
export function yearCard(S, e, year) {
  const p = L.period(e, year);
  const list = S.state.entries.filter(x => x.employerId === e.id && L.inPeriod(p, x.date));
  const euroOnly = e.template === 'yearly';
  const po = euroOnly ? L.yearAccount(S.state, e, year) : { ...L.payout(L.earnings(e, list).total, L.specialsIn(S.state, e.id, p)), earnings: L.earnings(e, list), specials: L.specialsIn(S.state, e.id, p) };
  const r = po.earnings, sp = po.specials;
  const box = (label, value) => `<div><span>${label}</span><b>${value}</b></div>`;
  const stand = euroOnly ? `<div class="yc-balance ${po.due < 0 ? 'neg' : po.due > 0 ? 'pos' : ''}"><span>Stand</span><b>${L.signedEuro(po.due)}</b>
      <small>${po.due > 0 ? 'noch auszuzahlen' : po.due < 0 ? 'mehr erhalten als verdient' : 'alles ausgeglichen'}</small></div>` : '';
  return `${stand}<div class="year-card">
    <div class="yc-total"><span>Gesamtverdienst ${p.label}</span><b>${L.euro(r.total)}</b></div>
    <div class="yc-grid">${box('Stunden', `${L.decimalHours(r.minutes)} h`)}${box('Lohn für Stunden', L.euro(r.pay))}
      ${e.travelEnabled || r.km ? box('Kilometer', `${L.kmText(r.km)} km`) + box('Fahrtkosten', L.euro(r.travel)) : ''}
      ${po.carry ? box(po.carryText, L.signedEuro(po.carry)) : ''}
      ${sp.length ? box('Sonderleistungen', `- ${L.euro(po.deducted)}`) : ''}
      ${po.received ? box('Geld erhalten', `- ${L.euro(po.received)}`) : ''}${po.advanced ? box('Auslagen', `+ ${L.euro(po.advanced)}`) : ''}${po.corrected ? box('Korrekturen', L.signedEuro(po.corrected)) : ''}
      ${euroOnly || sp.length ? box('Auszuzahlen', L.euro(po.due)) : ''}</div>
    <p class="yc-sub">${r.count} ${r.count === 1 ? 'Einsatz' : 'Einsätze'} · ${new Set(list.map(x => x.date)).size} Arbeitstage</p>
    ${sp.length ? `<p class="yc-sub yc-specials">Sonderleistungen ${p.label}: ${sp.map(x => `${esc(x.description)} (${L.euro(x.amountCents)})`).join(', ')}</p>` : ''}</div>`;
}

/** Knöpfe unter „Kommen/Gehen“: „€ Geld erhalten …“ (Jahresabrechnung in Euro / Spätere Auszahlung) und – mit Schalter „Auslagen“ – „€ Auslage …“. */
export function moneyButtons(e) {
  if (e.docOnly) return '';
  const recv = e.template === 'yearly' ? `<button class="btn money-btn" data-action="money" data-id="${e.id}" data-kind="received">€ Geld erhalten …</button>`
    : e.payLater ? `<button class="btn money-btn" data-action="payment-new" data-id="${e.id}">€ Geld erhalten …</button>` : '';
  const adv = L.advancesOn(e) ? `<button class="btn money-btn advance-btn" data-action="money" data-id="${e.id}" data-kind="advance">€ Auslage …</button>` : '';
  return recv && adv ? `<div class="stamp-pair money-pair">${recv}${adv}</div>` : recv + adv;
}

/** Liste „Geld erhalten & Auslagen“ eines Jahres (antippen = bearbeiten/löschen). */
export function moneyList(S, e, year) {
  if (e.template !== 'yearly' || e.docOnly) return '';
  const p = L.period(e, year), list = L.moneyIn(S.state, e.id, p);
  if (!list.length) return '';
  return `<section><h2 class="card-title">Geld erhalten & Auslagen ${p.label}</h2><div class="card">${list.map(x => `<button class="list-row plain" data-action="money" data-id="${e.id}" data-mid="${x.id}">
      <span class="grow">${L.shortDate(x.date)} · ${L.MONEY_KINDS[x.kind]}${x.note ? `<small class="muted block">${esc(x.note)}</small>` : ''}</span>
      <b class="nowrap ${L.moneyEffect(x) < 0 ? 'negative' : 'ok'}">${L.signedEuro(L.moneyEffect(x))}</b><span class="chev">›</span></button>`).join('')}</div>
    <p class="card-foot">Geld erhalten senkt „Auszuzahlen“, Auslagen erhöhen es, Korrekturen wie eingetragen. Antippen zum Ändern oder Löschen.</p></section>`;
}

/** Einstellungen bei der Jahresabrechnung in Euro: übernommener Stand, Korrekturen, aktueller Stand (statt Überstundenkonto). */
export function euroAccountSection(S, e) {
  const now = new Date(), key = L.periodKeyOf(e, now.getFullYear(), now.getMonth() + 1);
  const due = L.yearAccount(S.state, e, key).due;
  const cls = c => (c < 0 ? 'negative' : '');
  const fixes = (S.state.money || []).filter(x => x.employerId === e.id && x.kind === 'correction').sort((a, b) => a.date.localeCompare(b.date));
  const btn = (label, kind) => `<button class="list-row plain" data-action="money" data-id="${e.id}" data-kind="${kind}"><span class="grow">${label}</span><span class="chev">›</span></button>`;
  return `<section id="stand"><h2 class="card-title">Stand in Euro</h2><div class="card">
     <div class="row"><span>Übernommener Stand</span><b class="${cls(e.openingCents || 0)}">${L.signedEuro(e.openingCents || 0)}</b></div>
     ${e.openingCentsNote ? `<div class="row"><span>Quelle</span><b>${esc(e.openingCentsNote)}</b></div>` : ''}
     ${fixes.map(x => `<button class="list-row plain" data-action="money" data-id="${e.id}" data-mid="${x.id}"><span class="grow">${L.shortDate(x.date)}${x.date.slice(0, 4)} · ${esc(x.note || 'Korrektur')}</span><b class="nowrap ${cls(x.amountCents)}">${L.signedEuro(x.amountCents)}</b><span class="chev">›</span></button>`).join('')}
     <div class="row"><b>Stand ${L.period(e, key).label}</b><b class="${cls(due)}">${L.signedEuro(due)}</b></div>
     ${btn('Übernommenen Stand ändern', 'opening')}${btn('Korrektur buchen', 'correction')}${btn('Stand festlegen', 'set')}</div>
    <p class="card-foot">Plus = ${esc(e.name)} schuldet dir noch Geld, Minus = du hast mehr bekommen als verdient. Alles in Euro, ohne Stunden. Jede Korrektur bleibt als eigene Zeile sichtbar (antippen zum Ändern oder Löschen).</p></section>`;
}

/** Aufschlüsselung nach Stundenlohn / Kilometersatz (Jahrestabelle). acct: yearAccount() bei der Jahresabrechnung in Euro. */
export function breakdownHtml(e, entries, acct = null) {
  const r = L.earnings(e, entries);
  const specials = acct?.specials || [], money = acct?.money || [];
  if (!r.count && !specials.length && !money.length && !acct?.carry) return '';
  const rows = [...r.wages.map(w => `<div class="row"><span>${L.decimalHours(w.minutes)} h × ${L.euro(w.wageCents)}</span><b>${L.euro(w.cents)}</b></div>`),
    ...r.rates.map(k => `<div class="row"><span>${L.kmText(k.kmTenths)} km × ${L.formatAmount(k.rateMillis, 1000, 2)} €</span><b>${L.euro(k.cents)}</b></div>`),
    `<div class="row"><b>Gesamtverdienst</b><b>${L.euro(r.total)}</b></div>`];
  if (acct) { // Verrechnung in Abschnitten: Sonderleistungen, Geld erhalten, Auslagen, Korrekturen – je mit Zwischensumme
    if (acct.carry) rows.push(`<div class="row"><span>${acct.carryText}</span><b>${L.signedEuro(acct.carry)}</b></div>`);
    const item = (date, text, sub, amount) => `<div class="row"><span>${L.shortDate(date)} ${esc(text)}${sub ? `<small class="muted block">${esc(sub)}</small>` : ''}</span><b class="nowrap">${amount}</b></div>`;
    const group = (title, list, sumLabel, sum) => (list.length ? `<p class="row-text ledger-head">${title}</p>${list.join('')}<div class="row ledger-sum"><span>${sumLabel}</span><b>${sum}</b></div>` : '');
    const m = k => money.filter(x => x.kind === k);
    rows.push(group('Sonderleistungen (bereits erhalten)', specials.map(x => item(x.date, x.description, [(L.SPECIAL_KINDS[x.kind] || '').replace(/ \(.*\)$/, ''), x.note].filter(Boolean).join(' · '), `- ${L.euro(x.amountCents)}`)), 'Summe Sonderleistungen', `- ${L.euro(acct.deducted)}`),
      group('Geld erhalten', m('received').map(x => item(x.date, x.note || 'Geld erhalten', '', `- ${L.euro(x.amountCents)}`)), 'Summe Geld erhalten', `- ${L.euro(acct.received)}`),
      group('Auslagen (vorgestreckt)', m('advance').map(x => item(x.date, x.note || 'Auslage', '', `+ ${L.euro(x.amountCents)}`)), 'Summe Auslagen', `+ ${L.euro(acct.advanced)}`),
      group('Korrekturen', m('correction').map(x => item(x.date, x.note || 'Korrektur', '', L.signedEuro(x.amountCents))), 'Summe Korrekturen', L.signedEuro(acct.corrected)),
      `<div class="row ledger-total"><b>Auszuzahlen</b><b class="${acct.due < 0 ? 'negative' : ''}">${L.euro(acct.due)}</b></div>`);
  }
  return `<section><h2 class="card-title">Aufschlüsselung</h2><div class="card">${rows.join('')}</div>
    <p class="card-foot">${r.wages.length > 1 || r.rates.length > 1 ? 'Im Jahr gab es verschiedene Sätze; jeder steht in einer eigenen Zeile.' : 'Stunden und Kilometer mit dem jeweiligen Satz.'}${acct ? ' Alles in Euro, nichts wird in Stunden umgerechnet. Ein Rest (auch ein Minus) geht ins nächste Jahr.' : ''}</p></section>`;
}

/**
 * Werte löschen – endgültig, auch aus dem Speicher des iPhones (archivierte PDFs).
 * employerId = null: alle Arbeitgeber (Arbeitgeber und Einstellungen bleiben). removeEmployer: Arbeitgeber ganz entfernen.
 * Zwei Sicherheitsabfragen. Danach gibt es kein „Rückgängig“.
 */
export async function wipe(ctx, employerId, removeEmployer = false) {
  const st = ctx.state;
  const emp = st.employers.find(e => e.id === employerId);
  const what = removeEmployer ? `den Arbeitgeber „${emp.name}“ mit allen Einträgen, Abrechnungen, PDFs und Einstellungen`
    : emp ? `alle Einträge, Abrechnungen, Überstunden, Sonderleistungen und PDFs von „${emp.name}“ (Name und Einstellungen bleiben)`
      : 'alle Einträge, Abrechnungen, Überstunden, Sonderleistungen und PDFs aller Arbeitgeber (Arbeitgeber und Einstellungen bleiben)';
  if (!confirm(`Achtung: Das löscht ${what}.\n\nWeiter?`)) return false;
  if (!confirm('Wirklich endgültig löschen?\n\nDas lässt sich NICHT rückgängig machen. Tipp: vorher „Alle Daten sichern“.')) return false;
  const mine = x => employerId === null || x.employerId === employerId;
  const pdfIds = st.reports.filter(mine).map(r => r.id);
  st.entries = st.entries.filter(x => !mine(x));
  st.overtime = st.overtime.filter(x => !mine(x));
  st.reports = st.reports.filter(x => !mine(x));
  st.specials = st.specials.filter(x => !mine(x));
  st.running = (st.running || []).filter(x => !mine(x));
  st.events = (st.events || []).filter(x => !mine(x));
  st.money = (st.money || []).filter(x => !mine(x));
  if (removeEmployer) st.employers = st.employers.filter(e => e.id !== employerId);
  ctx.commit(removeEmployer ? `${emp.name} gelöscht` : 'Werte gelöscht');
  ctx.purge(pdfIds);
  pdfIds.forEach(id => markCache.delete(id));
  const all = employerId === null ? (await store.keys()).filter(k => /^pdfm?:/.test(String(k))) : pdfIds.flatMap(id => [`pdf:${id}`, `pdfm:${id}`]);
  await Promise.all(all.map(k => store.del(k)));
  return true;
}

/** Gefahrenzone (rot) in den Einstellungen. */
export function dangerZone(e) {
  return `<section class="danger-zone"><h2 class="card-title">Löschen</h2><div class="card">
    <button class="btn danger" data-action="wipe-data" ${e ? `data-id="${e.id}"` : ''}>${e ? `Alle Werte von ${esc(e.name)} löschen …` : 'Alle Werte löschen …'}</button>
    ${e ? `<button class="btn danger" data-action="delete-employer" data-id="${e.id}">Arbeitgeber komplett löschen …</button>` : ''}</div>
    <p class="card-foot">Kritischer Eingriff mit zwei Sicherheitsabfragen. Gelöschtes ist endgültig weg, auch aus dem Speicher des iPhones, und lässt sich nicht rückgängig machen – außer mit einer vorher gemachten Sicherung.${e ? ' „Alle Werte löschen“ behält den Arbeitgeber mit Namen, Stundenlohn und Einstellungen.' : ' Arbeitgeber, Stundenlöhne und Einstellungen bleiben erhalten.'}</p></section>`;
}

export { MONTHS };

/** Monat: noch offen → „Abrechnung erstellen“; abgerechnet → „Abrechnung ansehen“ (Stundenzettel + Überstundenblatt)
 *  und darunter klein, wann sie erstellt wurde – antippen = erneut erstellen. */
export function closingLinks(e, m, last, cls = 'btn primary tint closing-btn', worked = null, specials = null) {
  const href = `#/a/${e.id}/abschluss/${monthKey(m)}`;
  const spChanged = last && specials !== null && Number.isFinite(last.specialMinutes) && last.specialMinutes !== specials;
  if (last && ((worked !== null && worked !== last.workedMinutes) || spChanged)) { // nach der Abrechnung geändert: neu abrechnen
    return `<p class="warn-box">⚠︎ Seit der Abrechnung geändert: ${worked !== last.workedMinutes ? `abgerechnet ${L.hours(last.workedMinutes)}, jetzt ${L.hours(worked)}` : 'Sonderleistungen in diesem Monat'}. Das Überstundenblatt stimmt erst nach dem Neu-Abrechnen.</p>
      <a class="${cls}" data-action="start-closing" data-closed="1" data-title="${monthTitle(m)}" href="${href}">Neu abrechnen</a>
      <button class="redo-link" data-action="report" data-scope="month" data-kind="pdf" data-month="${monthKey(m)}">Alte Abrechnung ansehen</button>`;
  }
  if (!last) return `<a class="${cls}" data-action="start-closing" data-title="${monthTitle(m)}" href="${href}">Abrechnung erstellen</a>`;
  return `<button class="${cls}" data-action="report" data-scope="month" data-kind="pdf" data-month="${monthKey(m)}">Abrechnung ansehen</button>
    <a class="redo-link" data-action="start-closing" data-closed="1" data-title="${monthTitle(m)}" href="${href}"><span class="ok">✓</span> Erstellt am ${fmtDate(L.dateKey(new Date(last.createdAt)))}${last.version > 1 ? ` · Version ${last.version}` : ''} · <u>erneut erstellen</u></a>`;
}

/** Firmenlogo als kleines Bild (Quadrat mit weißem Grund) oder null. */
export const logoHtml = (e, cls = '') => (e?.logo ? `<span class="logo ${cls}"><img src="${e.logo}" alt=""></span>` : null);

/** Bild einlesen, Rand (weiß, durchsichtig oder Eckfarbe) abschneiden, mittig in ein 192-px-Quadrat mit weißem Grund einpassen. */
export async function processLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Die Datei ist kein lesbares Bild.'));
      i.src = url;
    });
    const pre = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * pre)); c.height = Math.max(1, Math.round(img.naturalHeight * pre));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // Durchsichtiges wird weiß
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const at = (x, y) => (y * c.width + x) * 4;
    // Hintergrund = Farbe der Ecken (meist weiß); alles, was deutlich abweicht, gehört zum Logo
    const bg = [at(0, 0), at(c.width - 1, 0), at(0, c.height - 1), at(c.width - 1, c.height - 1)]
      .map(i => [d[i], d[i + 1], d[i + 2]]).reduce((a, b) => a.map((v, k) => v + b[k] / 4), [0, 0, 0]);
    let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = at(x, y);
      if (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]) < 60) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    if (maxX < 0) { minX = 0; minY = 0; maxX = c.width - 1; maxY = c.height - 1; }
    const w = maxX - minX + 1, h = maxY - minY + 1, size = 192, inner = size * 0.84;
    const k = inner / Math.max(w, h);
    const out = document.createElement('canvas'); out.width = out.height = size;
    const o = out.getContext('2d');
    const light = bg[0] + bg[1] + bg[2] > 600; // farbiger Hintergrund (z. B. Logo auf Grün) bleibt als Fläche
    o.fillStyle = light ? '#fff' : `rgb(${bg.map(Math.round).join(',')})`; o.fillRect(0, 0, size, size);
    o.imageSmoothingQuality = 'high';
    o.drawImage(c, minX, minY, w, h, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
    return out.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function handleLogoFile(ctx, input, employer, toast) {
  const file = input.files?.[0];
  input.value = '';
  if (!file || !employer) return;
  try { employer.logo = await processLogo(file); } catch (err) { toast(err.message, true); return; }
  ctx.commit('Logo gespeichert');
  ctx.render();
}

export const logoSection = e => (e.logo
  ? `<div class="logo-row">${logoHtml(e, 'logo-big')}<span><b>Logo gespeichert</b><br><small class="muted">automatisch zugeschnitten und eingepasst</small></span></div>
     <div class="btn-row"><label class="btn">Ändern …<input type="file" id="logo-input" accept="image/*" class="visually-hidden"></label><button class="btn danger-text" data-action="logo-remove">Entfernen</button></div>`
  : `<label class="btn">Logo hochladen …<input type="file" id="logo-input" accept="image/*" class="visually-hidden"></label>`);

/** Eingestempelt: Beginn wie beim manuellen Buchen korrigierbar (−15 / Uhrzeit-Auswahl / +15 / Tastatur). */
export function runStartHtml(e, r) {
  const raw = new Date(r.rawStart), t = L.timeOfDate(raw), shown = L.roundTime(t, e);
  const other = L.dateKey(raw) !== L.dateKey(new Date());
  return `<form id="run-start" class="run-start" data-employer="${e.id}" onsubmit="return false">
    ${longRunNote(r.rawStart)}
    <p class="row-text">Eingestempelt${other ? ` seit <span class="warn">${fmtDate(L.dateKey(raw))}</span>` : ''} – Beginn bei Bedarf korrigieren:</p>
    ${timeRow('runstart', 'Beginn', shown, L.unit(e))}
    ${shown !== t ? `<p class="row-text small muted" id="run-raw">gestempelt ${t} · gebucht wird ${shown}</p>` : ''}
    <div class="run-live" id="run-live">${runLive(e, r)}</div>
  </form>`;
}

/** Bisher gearbeitet – so gerechnet, als würde jetzt „Gehen“ gestempelt (gleiche Rundung). */
function runLive(e, r) {
  const raw = new Date(r.rawStart), now = new Date();
  const start = L.timeToMinutes(L.roundTime(L.timeOfDate(raw), e)), end = L.timeToMinutes(L.roundTime(L.timeOfDate(now), e));
  const days = Math.round((new Date(L.dateKey(now)) - new Date(L.dateKey(raw))) / 864e5);
  const minutes = Math.max(0, days * 1440 + end - start);
  const wage = L.settingsFor(e, now.getFullYear(), now.getMonth() + 1)?.hourlyWageCents || 0;
  const range = `${L.minutesToTime(start)}–${L.minutesToTime(end)} Uhr`;
  return `<span>Bisher gearbeitet</span><b>${L.decimalHours(minutes)} h</b>${wage ? `<span>Verdienst</span><b>${L.euro(Math.round(minutes * wage / 60))}</b>` : ''}
    <small class="run-note">gerechnet ${range}${L.unit(e) === 15 ? ', wie beim „Gehen“ auf Viertelstunden gerundet' : ''}</small>`;
}
let liveTimer = null;

export function wireRunStart(ctx, toast) {
  clearInterval(liveTimer);
  const form = document.getElementById('run-start');
  if (!form) return;
  const live = () => {
    const r = L.runFor(ctx.state, form.dataset.employer), e = r && ctx.state.employers.find(x => x.id === r.employerId), box = document.getElementById('run-live');
    if (!r || !e || !box || !document.body.contains(box)) { clearInterval(liveTimer); return; }
    box.innerHTML = runLive(e, r);
  };
  liveTimer = setInterval(live, 20000); // läuft mit, solange die Seite offen ist
  wireTimePickers(form);
  form.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-shift]');
    const m = L.timeToMinutes(form.elements.runstart.value);
    if (b && m !== null) setTimePicker(form, 'runstart', L.minutesToTime(Math.min(1439, Math.max(0, m + Number(b.dataset.by)))));
  });
  form.addEventListener('tpchange', () => {
    const r = L.runFor(ctx.state, form.dataset.employer);
    const m = L.timeToMinutes(form.elements.runstart.value);
    if (!r || m === null) return;
    const d = new Date(r.rawStart);
    d.setHours(Math.floor(m / 60), m % 60, 0, 0);
    if (d.getTime() === new Date(r.rawStart).getTime()) return;
    if (d > new Date()) { toast('Der Beginn kann nicht in der Zukunft liegen.', true); ctx.render(); return; }
    r.rawStart = d.toISOString();
    document.getElementById('run-raw')?.remove();
    ctx.commit(`Beginn auf ${L.timeOfDate(d)} geändert`);
    live();
  });
}

/** Spätere Auszahlung: Überstundenkonto sofort inkl. noch nicht abgerechneter Stunden (z. B. Minus nach Sonderleistung wird gleich kleiner). */
/** Kurzer Hinweis unter dem Überstundenkonto auf der Arbeitgeberseite: wann Stunden und Geld aufs Konto kommen. */
export function otHint(e) {
  return `<p class="row-text small muted ot-hint">Die Stunden des laufenden Monats kommen erst mit der Abrechnung aufs Konto.${e.payLater ? ' „Geld erhalten“ wird sofort abgezogen.' : ''}</p>`;
}

/** Stand jeder Sonderleistung (chronologisch abgearbeitet) – bei allen Arbeitgebern nur mit abgerechneten Stunden. */
function specialStates(st, e) {
  return L.specialLedger(st, e).items;
}

/** Offene Stunden gelten nach einem Lohnwechsel zum aktuellen Lohn (Konto wurde wertgleich umgerechnet). */
const nowWage = (e, x) => { const m = L.currentMonth(new Date()); return L.settingsFor(e, m.year, m.month)?.hourlyWageCents || x.wageCents; };
function specialStatusText(e, x, items) {
  if (e.template === 'yearly') return `vom Jahresverdienst ${x.date.slice(0, 4)} abgezogen`;
  if (L.isAdvance(x)) return 'Auslage · dem Überstundenkonto gutgeschrieben';
  if (!x.offset) return 'nicht verrechnet';
  const it = items.get(x.id);
  if (!it) return '';
  return it.remaining ? `noch offen ${L.hours(it.remaining)} = ${L.euro(L.payCents(it.remaining, nowWage(e, x)))}` : `abgearbeitet am ${fmtDate(it.doneDate)}`;
}

function specialRow(e, x, items) {
  const it = items.get(x.id), open = e.template !== 'yearly' && x.offset && it?.remaining;
  return `<div class="row special-row"><button class="del" data-action="del-special" data-id="${x.id}" aria-label="${esc(x.description)} löschen">−</button>
    <button class="list-row plain" data-action="edit-special" data-id="${x.id}"><span class="grow">${fmtDate(x.date)} · ${esc(x.description)}
      <small class="muted block">${L.euro(x.amountCents)}${x.offset && x.minutes ? ` = ${L.isAdvance(x) ? L.signedHours(-x.minutes) : L.hours(x.minutes)}` : ''} · <span class="${open ? 'warn' : 'ok'}">${specialStatusText(e, x, items)}</span></small></span>
    <span class="chev">›</span></button></div>`;
}

/** Arbeitgeberseite: nur ein Knopf zur Liste, mit kurzer Zusammenfassung. */
export function specialsLink(S, e) {
  const st = S.state, list = st.specials.filter(x => x.employerId === e.id);
  const items = specialStates(st, e);
  const open = e.template === 'yearly' ? [] : list.filter(x => x.offset && items.get(x.id)?.remaining);
  const openMin = open.reduce((s, x) => s + items.get(x.id).remaining, 0);
  const info = !list.length ? 'noch keine' : open.length ? `${open.length} offen · ${L.hours(openMin)}` : 'alle abgearbeitet';
  return section('Sonderleistungen', `<a class="list-row plain" href="#/a/${e.id}/sonderleistungen"><span class="grow">Sonderleistungen &amp; Sachleistungen<small class="muted block">${info}</small></span><span class="chev">›</span></a>`);
}

/** Eigene Seite: alle Sonderleistungen nach Jahren, aufklappbar (aktuelles Jahr offen). */
export function specialsView(S, e, header) {
  const st = S.state, now = new Date().getFullYear();
  const list = st.specials.filter(x => x.employerId === e.id).sort((a, b) => b.date.localeCompare(a.date));
  const items = specialStates(st, e);
  let html = header({ back: { href: `#/a/${e.id}`, label: e.name }, title: 'Sonderleistungen' });
  if (e.template !== 'yearly') {
    const open = list.filter(x => x.offset && items.get(x.id)?.remaining);
    const min = open.reduce((s, x) => s + items.get(x.id).remaining, 0);
    const cents = open.reduce((s, x) => s + L.payCents(items.get(x.id).remaining, nowWage(e, x)), 0);
    html += section('Stand', `<div class="row"><span>Noch offen</span><b class="${min ? 'negative' : ''}">${min ? `${L.hours(min)} = ${L.euro(cents)}` : 'nichts – alles abgearbeitet'}</b></div>`,
      'Gearbeitete Stunden werden der Reihe nach mit der ältesten offenen Sonderleistung verrechnet. Ist das Überstundenkonto beim Erhalt im Plus, wird sofort verrechnet.');
  }
  html += `<button class="btn" data-action="new-special" data-id="${e.id}">+ Sonderleistung / Sachleistung</button>`;
  if (e.template !== 'yearly') html += `<button class="btn advance-line" data-action="money" data-id="${e.id}" data-kind="advance">+ Auslage (vorgestreckt)</button>`;
  const keyOf = d => L.periodKeyOf(e, Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  const nowKey = L.viewKey(e, now), firstKey = Math.min(nowKey, ...list.map(x => keyOf(x.date)), ...st.entries.filter(x => x.employerId === e.id).map(x => keyOf(x.date)));
  for (let y = nowKey; y >= firstKey; y--) {
    const p = L.period(e, y);
    const yl = list.filter(x => L.inPeriod(p, x.date));
    const sp = yl.filter(x => !L.isAdvance(x)), adv = yl.filter(L.isAdvance);
    const sum = sp.reduce((s, x) => s + x.amountCents, 0), advSum = adv.reduce((s, x) => s + x.amountCents, 0);
    html += `<details class="year-fold" ${y === nowKey ? 'open' : ''}><summary><b>${L.isSeason(e) ? p.name : p.label}</b><span class="muted">${yl.length ? [sp.length ? `${sp.length} · ${L.euro(sum)}` : '', adv.length ? `Auslagen ${L.euro(advSum)}` : ''].filter(Boolean).join(' · ') : 'keine'}</span></summary>
      <div class="card">${yl.length ? yl.map(x => specialRow(e, x, items)).join('') : '<p class="row-text muted">Keine Einträge.</p>'}</div></details>`;
  }
  return html;
}

// ---------- Anderer Stundenlohn für einen einzelnen Eintrag ----------
export const ownWageField = v => `<details class="own-wage"${v.wageCents > 0 ? ' open' : ''}><summary>Anderer Stundenlohn (nur dieser Eintrag)</summary>
  <label class="field"><span>Stundenlohn in €</span><input name="ownWage" inputmode="decimal" placeholder="leer = normaler Stundenlohn" value="${v.wageCents > 0 ? L.formatAmount(v.wageCents, 100, 2) : ''}"></label>
  <p class="card-foot">Gilt nur für diesen Eintrag. In der Abrechnung steht dahinter „(anderer Stundenlohn …)“. Kommt der Tag aufs Überstundenkonto, wird er wertgleich in Stunden zum normalen Lohn umgerechnet (auf Viertelstunden aufgerundet, zu deinen Gunsten).</p></details>`;
/** Eingabe lesen: 0 = normaler Lohn, null = ungültig. */
export function ownWageOf(el) {
  const t = el.ownWage?.value.trim() || '';
  if (!t) return 0;
  const c = L.parseAmount(t, 100);
  return c === null || c <= 0 ? null : c;
}

// ---------- Neuer Stundenlohn: Hinweis auf der Startseite ----------
export function wageHints(S) {
  const out = [];
  for (const e of S.state.employers.filter(x => !x.archived)) {
    for (const t of S.state.overtime.filter(x => x.employerId === e.id && x.kind === 'wage')) {
      const key = `${t.date}:${t.before}:${t.after}`;
      if ((e.wageSeen || []).includes(key)) continue;
      const exact = Math.abs(t.exact - t.after) > 1e-6 ? ` Genau wären es ${L.formatAmount(Math.round(t.exact / 60 * 100) / 100, 1, 2)} h – auf die Viertelstunde zu deinen Gunsten aufgerundet.` : '';
      out.push(`<div class="hint-row wage"><span class="grow"><b>${esc(e.name)}</b> · Neuer Stundenlohn ab ${fmtDate(t.date)}: ${L.euro(t.newWage)} statt ${L.euro(t.oldWage)}.
        Überstundenkonto wertgleich umgerechnet: ${L.hours(t.before)} → <b>${L.hours(t.after)}</b> (Wert bleibt ${L.euro(L.payCents(t.before, t.oldWage))}).${exact}</span>
        <button class="chip" data-action="ack-wage" data-id="${e.id}" data-key="${key}">OK</button></div>`);
    }
  }
  return out;
}

/** Knopf „Notizen für den Jahresabschluss“ mit Anzahl. */
export function yearNotesButton(e, year) {
  const n = L.yearNotes(e, year), count = Object.keys(n.months).length + (n.general ? 1 : 0);
  return `<button class="list-row plain" data-action="year-notes" data-id="${e.id}" data-year="${year}"><span class="grow">✎ Notizen für den ${L.yearWord(e)}abschluss${count ? ` <small class="muted">(${count})</small>` : ''}</span><span class="chev">›</span></button>`;
}

/** Arbeitgeberseite: Überstundenkonto mit Geldwert darunter (Stunden × aktueller Stundenlohn, bei Minusstunden negativ). */
export const otRow = (bal, wage) => `<div class="row"><span>Überstundenkonto</span><b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}${wage ? `<small class="muted block">= ${L.euro(L.payCents(bal, wage))}</small>` : ''}</b></div>`;

/**
 * PDF eines noch nicht abgerechneten Monats (zwischendurch ansehen): Überstundenblatt als Zwischenstand –
 * Übertrag, Buchungen des Monats, offene Sonderleistungen, Verlauf. Auszahlung steht erst bei der Abrechnung fest.
 */
export function previewOvertime(st, e, m, d) {
  if (e.template === 'yearly') return;
  const key = L.closingKey(e.id, m.year, m.month), prefix = monthKey(m);
  const wage = L.settingsFor(e, m.year, m.month)?.hourlyWageCents || 0;
  const monthEnd = `${prefix}-${pad(L.daysInMonth(m.year, m.month))}`;
  const before = L.overtimeBalanceExcept(e, st.overtime.filter(t => !t.date || t.date <= monthEnd), key);
  const worked = L.monthEquivMinutes(st, e, m.year, m.month);
  const diff = e.payLater ? worked : 0; // spätere Auszahlung: gearbeitete Stunden zählen schon zum Konto
  const c = { key, list: L.entriesInMonth(st.entries, e.id, m.year, m.month), worked, paid: e.payLater ? 0 : worked, diff, wage, banked: [], split: null };
  const specials = st.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(prefix));
  const { carryIn, history, period } = L.periodHistory(st, e, m, key, diff);
  d.preview = true;
  d.payLater = !!e.payLater;
  d.settle = e.payLater ? L.settleInfo(st, e, prefix, c) : null;
  d.overtime = {
    before: before + specials.reduce((s, x) => s + x.minutes, 0), after: before + diff, worked, paid: c.paid, wageCents: wage, allocations: [], credited: false,
    specials, carryIn, history, period, remark: '', banked: [], settle: L.settleInfo(st, e, prefix, c, false), paidCents: 0, date: monthEnd, preview: true,
    conv: st.overtime.filter(t => t.employerId === e.id && t.kind === 'wage' && t.date.startsWith(prefix)), moves: L.monthMoves(st, e, prefix, key),
  };
}

/** Ausgleichstage einer Abrechnung prüfen (Summe, im Monat, kein Arbeitstag, nicht doppelt). null = in Ordnung. */
export function checkAllocations(c, m) {
  if (!c.need) return null;
  // Unter 2 h wird kein Tag erzeugt; ohne eigene Einträge ist das in Ordnung.
  if (c.need < L.ALLOC_MIN && !c.allocations.length) return null;
  const sum = c.allocations.reduce((s, a) => s + a.minutes, 0);
  if (sum !== c.need) return `Die Ausgleichstage ergeben ${L.decimalHours(sum)} h, nötig sind ${L.decimalHours(c.need)} h.`;
  const busy = new Set(c.list.map(x => x.date));
  for (const a of c.allocations) {
    if (!a.date.startsWith(monthKey(m))) return `Der Ausgleichstag ${fmtDate(a.date)} liegt nicht im ${MONTHS[m.month - 1]}.`;
    if (busy.has(a.date)) return `Am ${fmtDate(a.date)} hast du gearbeitet. Bitte einen freien Tag wählen.`;
  }
  if (new Set(c.allocations.map(a => a.date)).size !== c.allocations.length) return 'Ein Ausgleichstag ist doppelt.';
  return null;
}

/**
 * Nach dem Abrechnen: sobald das Teilen-Fenster zu ist, „Jetzt Daten sichern?“ anbieten.
 * (iOS öffnet ein zweites Teilen-Fenster nur nach einem Tipp – deshalb dieser eine Knopf.)
 */
export function offerBackup(ctx) {
  if (!navigator.canShare) return; // nur wo es ein Teilen-Fenster gibt (iPhone, Mac, Handy); sonst wäre es ein Download
  openSheet({
    title: 'Daten sichern', submitLabel: 'Alle Daten sichern',
    body: `<p class="row-text">Die Abrechnung ist gebucht. Jetzt gleich alle Daten sichern?</p>
      <p class="card-foot">Im Teilen-Fenster „In Dateien sichern“ wählen, den Ordner WorkDesk in iCloud Drive öffnen und die alte Datei ersetzen. Mit „Abbrechen“ überspringst du das.</p>`,
    onSubmit: () => { ctx.backup(); },
  });
}

/** Hinweis bei langem Stempeln (Ausstempeln vergessen?): beim laufenden Stempeln und im Fenster „Gehen bestätigen“. */
export function longRunNote(rawStart, now = new Date()) {
  const m = L.runMinutes(rawStart, now), raw = new Date(rawStart);
  return m > L.LONG_RUN_MINUTES ? `<p class="warn-box"><b>Seit ${fmtDate(L.dateKey(raw))} ${L.timeOfDate(raw)} Uhr eingestempelt – das sind ${L.hours(m)}.</b> Ausstempeln vergessen? Bitte Beginn und Ende prüfen und korrigieren.</p>` : '';
}

/** Vor dem Sichern: mehr als 15 Stunden Arbeitszeit einmal nachfragen (zweites „Sichern“ bucht so). */
export function longCheck(f, minutes) {
  if (minutes <= L.LONG_RUN_MINUTES || f.dataset.long === String(minutes)) return '';
  f.dataset.long = String(minutes);
  return `Mehr als 15 Stunden (${L.hours(minutes)}) – Ausstempeln vergessen? Bitte Beginn und Ende prüfen. Stimmt es so, tippe noch einmal „Sichern“.`;
}

/** Vorschau einer Vorlage mit Musterdaten (Einstellungen → Vorlagen). */
export async function previewTemplate(state, key, name) {
  try {
    const jsPDF = await loadJsPDF();
    const data = R.sampleData(key, name || 'Muster GmbH', state.settings.personName || 'Max Mustermann', state.settings);
    openViewer({ title: `Vorschau ${L.TEMPLATE_INFO[key].name}`, blob: R.buildPDF(jsPDF, data).output('blob'), fileName: `${L.safeFileName(`Vorschau ${L.TEMPLATE_INFO[key].name}`)}.pdf` });
  } catch (err) {
    toast('Vorschau fehlgeschlagen: ' + err.message, true);
  }
}

/** Schalter „Überstundenblatt als eigene PDF“: Seiten des Stundenzettels und Name der zweiten Datei (nur Monatsabrechnung).
 *  Bei „0 Stunden auszahlen“ (credited) immer eine PDF – gelbe Markierung und Überstundenblatt gehören zusammen. */
export const splitOf = (e, main, credited = false) => (e?.splitPdf && !e.docOnly && main && !credited ? { main, word: e.payLater ? 'Verrechnung' : 'Überstundenblatt' } : null);

/** Erzeugt das PDF (mit optional geänderten Texten) und liefert Blob, Bytes und die Textliste fürs Bearbeiten. */
export function pdfBuilder(jsPDF, data) {
  return overrides => {
    const doc = R.buildPDF(jsPDF, data, overrides);
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    return { blob: new Blob([bytes], { type: 'application/pdf' }), bytes, texts: doc.__texts, geom: doc.__geom, main: doc.__mainPages };
  };
}

/**
 * Abrechnungen ansehen mit Markierungen (blau: Ausgleichstage, orange: aufs Überstundenkonto) –
 * geteilt wird immer das weiße PDF. Die Ansicht mit Markierungen liegt getrennt unter „pdfm:<Bericht>“.
 */
export const markCache = new Map();
export async function loadMarks(state) {
  for (const r of state.reports) {
    const b = await store.get(`pdfm:${r.id}`);
    if (b) markCache.set(r.id, b instanceof Uint8Array ? b : new Uint8Array(b));
  }
}
export function saveMark(id, bytes) {
  if (!bytes) return;
  markCache.set(id, bytes);
  store.set(`pdfm:${id}`, bytes).catch(() => {}); // nur Ansicht – fehlt sie, wird das weiße PDF gezeigt
}

