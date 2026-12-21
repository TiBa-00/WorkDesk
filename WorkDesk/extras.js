// Erinnerungen (Kalender-Datei und Hinweise beim Öffnen) und Jahresabschluss.
import * as L from './logic.js';
import { esc, MONTHS, monthTitle, monthKey, fmtDate, timeRow, wireTimePickers, setTimePicker, section, openSheet, loadJsPDF, openViewer, toast } from './ui.js';
import * as R from './reports.js';
import * as store from './store.js';
import { allocFor } from './tools.js';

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
  closingInfo.set(c.key, { target: c.target, worked: c.worked, limit: c.limit, need: c.need, banked: c.banked || [], split: c.split || null, credited: !!c.credited, allocations: c.allocations || [] });
  const own = closingPicks.get(c.key)?.target === c.target;
  if (own && (c.banked?.length || c.split)) return pickInfo(c);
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
      ${sp.length || euroOnly ? box('Sonderleistungen', po.deducted ? `- ${L.euro(po.deducted)}` : L.euro(0)) : ''}
      ${po.received ? box('Geld erhalten', `- ${L.euro(po.received)}`) : ''}${po.advanced || (euroOnly && L.advancesOn(e)) ? box('Auslagen', po.advanced ? `+ ${L.euro(po.advanced)}` : L.euro(0)) : ''}${po.corrected ? box('Korrekturen', L.signedEuro(po.corrected)) : ''}
      ${!euroOnly && sp.length ? box('Auszuzahlen', L.euro(po.due)) : ''}</div>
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



// ---------- Arbeitstag markieren ----------
/** Schalter ganz unten im Eintrag: in der Vorschau grün, verschickte PDFs bleiben weiß. */
export const markField = (v, e) => (e.docOnly ? '' : `<div class="card mark-card"><label class="row"><span><b>Arbeitstag markieren</b>
  <small class="muted block">In der Vorschau grün hinterlegt – beim Abschicken bleibt die PDF weiß.</small></span><input type="checkbox" class="switch" name="marked" ${v.marked ? 'checked' : ''}></label></div>`);

// ---------- Tage für die Abrechnung selbst wählen (Tabelle in der Abrechnung) ----------
// closingInfo: Ziel der laufenden Abrechnung (aus bankedInfo). closingPicks: übernommene eigene Auswahl
// { target, off: [Daten aufs Konto], split: {date, keep} | null }. pickDraft: Auswahl, während die Tabelle offen ist.
const closingInfo = new Map(), closingPicks = new Map();
let pickDraft = null;
const q15 = L.roundQuarter; // auf die nächste Viertelstunde (genau in der Mitte: aufrunden)

// Rechnung der eigenen Auswahl steht in logic.js (selectionDays / selectionResult), damit sie mitgeprüft wird.
const pickDays = b => L.selectionDays(b.list, b.eqOf);
const pickResult = L.selectionResult;
/** Für readClosing: eigene Auswahl, solange das Ziel (Auszahlung) gleich geblieben ist und die Tage noch passen. */
export function manualPick(b, target) {
  const pick = closingPicks.get(b.key);
  if (!pick) return null;
  const days = pickDays(b), dates = new Set(days.map(d => d.date));
  const sd = pick.split && days.find(d => d.date === pick.split.date);
  if (pick.target !== target || pick.off.some(d => !dates.has(d)) || (pick.split && (!sd || !sd.splittable || pick.split.keep <= 0 || pick.split.keep >= sd.minutes))) {
    closingPicks.delete(b.key); // Betrag oder Tage geändert: wieder automatisch
    return null;
  }
  return pickResult(days, pick);
}
function pickInfo(c) {
  const short = d => { const p = L.parseDate(d); return `${L.WEEKDAYS_SHORT[p.weekday]} ${p.day}.`; };
  const dh = L.decimalHours, sp = c.split;
  const parts = [...c.banked.map(d => `${short(d)} aufs Konto`), ...(sp ? [`${short(sp.date)} geteilt (${dh(sp.keep)} h abrechnen)`] : [])];
  return `<b>✎ Selbst gewählt in der Tabelle:</b> ${parts.join(' · ')} · zusammen ${dh(c.worked - c.paid)} h aufs Konto${c.paid !== c.target ? ` · <span class="warn">auf dem Zettel ${dh(c.paid)} h, Ziel ${dh(c.target)} h</span>` : ''}
    <br><a href="#/a/${c.employerId || c.key.split(':')[0]}/monat/${c.key.split(':')[1]}/abschluss/waehlen" class="link-strong">Tage ändern</a> · <button type="button" class="link link-strong" data-action="pick-auto" data-key="${esc(c.key)}">Wieder automatisch wählen</button>`;
}

/**
 * Tabelle in der Abrechnung („Tage in der Tabelle wählen“): nur antippen (aufs Konto) und doppelt antippen (aufteilen).
 * Geht bei jeder Wahl in der Abrechnung; was auf dem Stundenzettel bleibt, wird ausgezahlt – höchstens bis zur Monatsgrenze.
 * Start: eigene Auswahl, sonst die Tage der gerade gewählten Auszahlung. null = nichts zu wählen (Spätere Auszahlung, keine Arbeit).
 * Ergebnis: { key, target (Ziel aus der Abrechnung oder null), cap, worked, unit, days, draft, res, state(date) → 'off' | 'split' | '' }.
 */
export function pickView(state, e, m, b) {
  const key = L.closingKey(e.id, m.year, m.month), info = closingInfo.get(key);
  const days = info && !e.payLater ? pickDays(b) : [];
  if (!days.length) { pickDraft = null; return null; }
  const cap = info.limit === null || info.limit === undefined || info.target > info.limit ? info.worked : Math.min(info.worked, info.limit);
  const goal = info.target > 0 && info.target < info.worked ? info.target : null;
  const own = closingPicks.get(key) || null;
  // Entwurf neu, wenn Monat, Auszahlung oder die übernommene Auswahl (from) sich geändert haben
  if (!pickDraft || pickDraft.key !== key || pickDraft.base !== info.target || pickDraft.from !== own) {
    let start;
    if (own?.target === info.target) start = { off: [...own.off], split: own.split && { ...own.split } };
    else if (goal) { const auto = L.pickPaidDays(b.list, goal, b.unit, b.eqOf); start = { off: auto.bank, split: auto.split }; }
    else start = { off: info.target === 0 ? days.map(d => d.date) : [], split: null }; // „Nichts auszahlen“: alle gelb, sonst alle abrechnen
    pickDraft = { key, base: info.target, from: own, ...start };
  }
  const res = pickResult(days, pickDraft);
  return { key, target: goal, cap, worked: info.worked, limit: info.limit, unit: b.unit, days, draft: pickDraft, res,
    state: date => (pickDraft.split?.date === date ? 'split' : pickDraft.off.includes(date) ? 'off' : '') };
}
/** Auszahlung aus der Tabellen-Auswahl, die die Abrechnung beim nächsten Anzeigen übernimmt. */
const pickedPaid = new Map();
export const takePickedPaid = key => { const v = pickedPaid.get(key); pickedPaid.delete(key); return v; };

/** Fenster „Tag aufteilen“: Halb, ganz abrechnen, ganz aufs Konto, passend zum Ziel, eigene Eingabe (auf Viertelstunden gerundet). */
function splitSheet(ctx, e, day, pv) {
  const total = day.minutes, x = day.list[0], dh = L.decimalHours;
  const maxDay = Math.min(L.ALLOC_MAX || 780, e.allocationMaxMinutes || 480);
  const others = pickResult(pv.days, { ...pv.draft, off: pv.draft.off.filter(d => d !== day.date).concat(day.date), split: pv.draft.split?.date === day.date ? null : pv.draft.split });
  const goal = pv.target ?? (pv.cap < pv.worked ? pv.cap : null); // „Passend“: Ziel aus der Abrechnung bzw. Monatsgrenze
  const fitKeep = goal === null ? 0 : Math.max(0, Math.min(total, Math.floor((goal - others.minutes) / 15) * 15));
  const cur = pv.draft.split?.date === day.date ? pv.draft.split.keep : pv.draft.off.includes(day.date) ? 0 : total;
  let mode = 'keep', warned = '';
  const p = L.parseDate(day.date);
  const form = openSheet({
    title: 'Tag aufteilen', submitLabel: 'Übernehmen',
    body: `<div class="card"><div class="row"><span>${L.WEEKDAYS_SHORT[p.weekday]} ${fmtDate(day.date)} · ${esc(x.note || 'Eintrag')}</span><b>${dh(total)} h</b></div>
        <div class="row"><span class="muted">${L.shortTime(x.start)} – ${L.shortTime(x.end)}${x.breakMinutes ? `, ${x.breakMinutes} min Pause` : ', keine Pause'}</span><span></span></div></div>
      <div class="card"><div class="segmented"><button type="button" class="selected" data-split-mode="keep">Eingabe = abrechnen</button><button type="button" data-split-mode="bank">Eingabe = aufs Konto</button></div>
        <label class="field"><span><b id="split-label">Davon abrechnen (Stundenzettel)</b></span><input name="hours" inputmode="decimal" value="${L.formatAmount(cur, 60, 2)}" autocomplete="off"></label>
        <div class="chips small"><button type="button" class="chip plain" data-split-set="half">Halb</button><button type="button" class="chip plain" data-split-set="${total}">Ganz abrechnen</button>
          <button type="button" class="chip plain" data-split-set="0">Ganz aufs Konto</button>${fitKeep > 0 && fitKeep < total ? `<button type="button" class="chip plain" data-split-set="${fitKeep}">Passend ${pv.target === null ? 'zur Grenze' : 'zum Ziel'}: ${dh(fitKeep)} h</button>` : ''}</div>
        <p class="row-text small muted" id="split-round"></p>
        <div class="row"><span>Auf den Stundenzettel</span><b id="split-keep">–</b></div>
        <div class="row"><span>Aufs Überstundenkonto</span><b id="split-bank">–</b></div></div>
      <div class="warn-box" id="split-warn" hidden></div>
      <p class="card-foot">Der vordere Teil kommt auf den Stundenzettel, der Rest aufs Überstundenblatt („aufgeteilt / Rest“). In der Vorschau orange, die verschickte PDF bleibt weiß. Pro Monat kann ein Tag aufgeteilt werden.</p>`,
    onSubmit: () => {
      const keep = read();
      if (keep === null) return 'Bitte die Stunden als Zahl eintragen (z. B. 2,5).';
      const warn = warnFor(keep);
      if (warn && warned !== `${keep}`) { warned = `${keep}`; show(); return 'Bitte die Warnung prüfen – nochmal „Übernehmen“ tippen, um es trotzdem so zu machen.'; }
      const d = pv.draft;
      if (keep >= total) { d.off = d.off.filter(v => v !== day.date); if (d.split?.date === day.date) d.split = null; }
      else if (keep <= 0) { if (!d.off.includes(day.date)) d.off.push(day.date); if (d.split?.date === day.date) d.split = null; }
      else {
        if (d.split && d.split.date !== day.date && !confirm(`Pro Monat kann nur ein Tag aufgeteilt werden.\n\n${fmtDate(d.split.date)} wird wieder ganz abgerechnet. Weiter?`)) return 'Nicht geändert.';
        d.off = d.off.filter(v => v !== day.date);
        d.split = { date: day.date, keep };
      }
      ctx.render();
    },
  });
  const el = form.elements;
  // Eingabe lesen, auf Viertelstunden runden; Ergebnis = Minuten auf dem Stundenzettel
  function read() {
    const v = L.parseAmount(el.hours.value, 60);
    if (v === null) return null;
    const r = Math.min(total, q15(v));
    return mode === 'keep' ? r : total - r;
  }
  function warnFor(keep) {
    if (keep <= 0 || keep >= total) return '';
    const w = [];
    if (keep < L.ALLOC_MIN) w.push(`nur ${dh(keep)} h auf dem Stundenzettel`);
    if (total - keep < L.ALLOC_MIN) w.push(`nur ${dh(total - keep)} h aufs Überstundenkonto`);
    if (keep > maxDay) w.push(`${dh(keep)} h auf dem Stundenzettel – mehr als die eingestellten höchstens ${dh(maxDay)} h pro Tag`);
    return w.length ? `⚠ ${w.join(', ')}. Üblich sind mindestens 2 h${maxDay ? ` und höchstens ${dh(maxDay)} h` : ''} pro Tag. Trotzdem so übernehmen? Dann nochmal auf „Übernehmen“ tippen.` : '';
  }
  function show() {
    const keep = read(), raw = L.parseAmount(el.hours.value, 60);
    form.querySelector('#split-round').textContent = raw !== null && raw !== q15(raw) ? `Auf die Viertelstunde gerundet: ${dh(Math.min(total, q15(raw)))} h` : '';
    const at = m => L.shortTime(L.minutesToTime(L.timeToMinutes(x.start) + m));
    form.querySelector('#split-keep').textContent = keep === null ? '–' : keep <= 0 ? '–' : `${L.shortTime(x.start)} – ${keep >= total ? L.shortTime(x.end) : at(keep)} · ${dh(Math.max(0, keep))} h`;
    form.querySelector('#split-bank').textContent = keep === null ? '–' : keep >= total ? '–' : `${keep <= 0 ? L.shortTime(x.start) : at(keep)} – ${L.shortTime(x.end)} · ${dh(total - Math.max(0, keep))} h`;
    const w = keep === null ? '' : warnFor(keep), box = form.querySelector('#split-warn');
    box.textContent = w; box.hidden = !w;
  }
  form.querySelectorAll('[data-split-mode]').forEach(btn => btn.addEventListener('click', () => {
    const keep = read();
    mode = btn.dataset.splitMode;
    form.querySelectorAll('[data-split-mode]').forEach(o => o.classList.toggle('selected', o === btn));
    form.querySelector('#split-label').textContent = mode === 'keep' ? 'Davon abrechnen (Stundenzettel)' : 'Davon aufs Überstundenkonto';
    if (keep !== null) el.hours.value = L.formatAmount(mode === 'keep' ? keep : total - keep, 60, 2);
    show();
  }));
  form.querySelectorAll('[data-split-set]').forEach(btn => btn.addEventListener('click', () => {
    // Halb: auf Viertelstunden, der größere Teil bleibt in der Abrechnung (4,75 h → 2,50 h abrechnen, 2,25 h aufs Konto)
    const keep = btn.dataset.splitSet === 'half' ? L.halfKeep(total) : Number(btn.dataset.splitSet);
    el.hours.value = L.formatAmount(mode === 'keep' ? keep : total - keep, 60, 2);
    show();
  }));
  form.addEventListener('input', show);
  show();
}

/** Eigener Überstundentag (Ausgleichstag selbst anlegen): Datum und Stunden, Warnung bei ungewöhnlichen Werten. */
export function allocSheet(e, m, list, items, open, onAdd, cur = null, onDelete = null) {
  const key = `${m.year}-${String(m.month).padStart(2, '0')}`, dh = L.decimalHours;
  const maxDay = Math.min(L.ALLOC_MAX || 780, e.allocationMaxMinutes || 480);
  const worked = new Map(); list.forEach(x => worked.set(x.date, (worked.get(x.date) || 0) + L.entryMinutes(x)));
  const used = new Set(items.map(a => a.date));
  const hol = L.holidays(m.year, e.stateCode), n = L.daysInMonth(m.year, m.month);
  const iso = d => `${key}-${String(d).padStart(2, '0')}`;
  const sunday = date => L.parseDate(date).weekday === 0;
  const special = date => (hol.has(date) ? `Feiertag (${hol.get(date)})` : sunday(date) ? 'Sonntag' : '');
  // Vorschlag: erster freier Werktag, sonst erster freier Tag
  const days = Array.from({ length: n }, (_, k) => iso(k + 1)).filter(d => !worked.has(d) && !used.has(d));
  let date = cur?.date || days.find(d => !special(d)) || days[0] || '';
  // Monatskalender: Arbeitstage und schon vergebene Überstundentage gesperrt, Sonn- und Feiertage grau (mit Warnung wählbar)
  const first = (L.parseDate(iso(1)).weekday + 6) % 7;
  let cells = '<span></span>'.repeat(first);
  for (let d = 1; d <= n; d++) {
    const t = iso(d), cls = worked.has(t) ? 'busy' : used.has(t) ? 'used' : special(t) ? 'grey' : '';
    cells += `<button type="button" class="cal-day ${cls}" data-cal-day="${t}">${d}</button>`;
  }
  let warned = '';
  const form = openSheet({
    title: cur ? 'Überstundentag ändern' : 'Eigener Überstundentag', submitLabel: cur ? 'Sichern' : 'Hinzufügen',
    body: `<div class="card"><div class="field"><span>Datum</span><b id="cal-date"></b></div>
        <div class="cal"><div class="cal-head">${MONTHS[m.month - 1]} ${m.year}</div>
          <div class="cal-grid">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<span class="cal-wd">${w}</span>`).join('')}${cells}</div>
          <div class="cal-legend"><span><i class="cal-l busy"></i>gearbeitet</span><span><i class="cal-l used"></i>schon Überstundentag</span><span><i class="cal-l grey"></i>Sonn-/Feiertag</span></div>
          <p class="row-text small" id="cal-info"></p></div>
        <input type="hidden" name="date" value="${date}">
        <label class="field"><span>Stunden</span><input name="hours" inputmode="decimal" value="${cur ? L.formatAmount(cur.minutes, 60, 2) : open > 0 ? L.formatAmount(Math.min(open, maxDay), 60, 2) : ''}" autocomplete="off"></label>
        <div class="row"><span>Noch zu verteilen</span><b>${dh(Math.max(0, open))} h</b></div></div>
      ${cur ? '<button type="button" class="btn danger-btn" data-alloc-del>Überstundentag löschen</button>' : ''}
      <div class="warn-box" id="alloc-warn" hidden></div>
      <p class="card-foot">Erscheint im Stundenzettel als „Überstundenverrechnung“ (in der Vorschau blau). An Arbeitstagen geht das nicht – der Stundenzettel hat pro Tag nur eine Zeile. Sonn- und Feiertage sowie Tage außerhalb der Regeln (unter 2 h, über ${dh(maxDay)} h) sind möglich – dann kommt erst eine Warnung.</p>`,
    onSubmit: f => {
      const v = L.parseAmount(f.elements.hours.value, 60);
      date = f.elements.date.value;
      if (!date.startsWith(key)) return `Bitte einen Tag im ${MONTHS[m.month - 1]} wählen.`;
      if (worked.has(date)) return `Am ${fmtDate(date)} hast du gearbeitet. Bitte einen freien Tag wählen.`;
      if (used.has(date)) return `Der ${fmtDate(date)} ist schon ein Überstundentag.`;
      if (v === null || v <= 0) return 'Bitte die Stunden als Zahl eintragen (z. B. 6,5).';
      const minutes = q15(v), sp = special(date);
      const w = [sp ? `${fmtDate(date)} ist ein ${sp}` : '', minutes < L.ALLOC_MIN ? `nur ${dh(minutes)} h – üblich sind mindestens 2 h` : '', minutes > maxDay ? `${dh(minutes)} h – mehr als die eingestellten höchstens ${dh(maxDay)} h pro Tag` : '',
        minutes > open ? `mehr als noch zu verteilen ist (${dh(Math.max(0, open))} h)` : ''].filter(Boolean);
      if (w.length && warned !== `${date}:${minutes}`) {
        warned = `${date}:${minutes}`;
        const box = form.querySelector('#alloc-warn'); box.textContent = `⚠ ${w.join('; ')}. Trotzdem so übernehmen? Dann nochmal auf „${cur ? 'Sichern' : 'Hinzufügen'}“ tippen.`; box.hidden = false;
        return 'Bitte die Warnung prüfen.';
      }
      onAdd({ date, minutes });
    },
  });
  const info = form.querySelector('#cal-info');
  const show = (msg = '') => {
    form.elements.date.value = date;
    form.querySelectorAll('.cal-day').forEach(b => b.classList.toggle('sel', b.dataset.calDay === date));
    const p = date && L.parseDate(date);
    form.querySelector('#cal-date').textContent = date ? `${L.WEEKDAYS_SHORT[p.weekday]} ${fmtDate(date)}` : '–';
    const sp = date && special(date);
    info.textContent = msg || (sp ? `⚠ ${sp} – beim Hinzufügen kommt eine Warnung.` : '');
    info.className = `row-text small${msg || sp ? ' warn' : ''}`;
  };
  form.querySelector('[data-alloc-del]')?.addEventListener('click', () => { form.closest('dialog').close(); onDelete?.(); });
  form.querySelector('.cal-grid').addEventListener('click', ev => {
    const b = ev.target.closest('[data-cal-day]');
    if (!b) return;
    const t = b.dataset.calDay;
    if (worked.has(t)) return show(`Am ${fmtDate(t)} hast du gearbeitet (${dh(worked.get(t))} h) – dafür geht kein Überstundentag, der Stundenzettel hat pro Tag nur eine Zeile.`);
    if (used.has(t)) return show(`Der ${fmtDate(t)} ist schon ein Überstundentag.`);
    date = t; warned = ''; form.querySelector('#alloc-warn').hidden = true;
    show();
  });
  show();
}

/** Aktionen der Tabellen-Auswahl (werden in app.js zu den übrigen Aktionen gelegt). */
export function pickActions(ctx, closingBase) {
  let last = { date: '', at: 0 };
  const view = () => {
    const [, eid, , ym] = location.hash.replace(/^#\/?/, '').split('#')[0].split('/'); // #/a/<id>/monat/<JJJJ-MM>/abschluss
    const e = ctx.state.employers.find(x => x.id === eid), [y, mo] = ym.split('-').map(Number), m = { year: y, month: mo };
    return { e, m, pv: pickView(ctx.state, e, m, closingBase(ctx, e, m)) };
  };
  return {
    'pick-day': b => {
      const { e, pv } = view();
      if (!pv) return;
      const date = b.dataset.date, now = Date.now(), d = pv.draft;
      const day = pv.days.find(x => x.date === date);
      if (last.date === date && now - last.at < 450) { // doppelt angetippt: aufteilen (erstes Antippen zurücknehmen)
        Object.assign(d, last.prev);
        last = { date: '', at: 0 };
        ctx.render();
        if (!day.splittable) { toast('Dieser Tag lässt sich nicht aufteilen (mehrere Einträge oder anderer Stundenlohn).'); return; }
        return splitSheet(ctx, e, day, view().pv);
      }
      last = { date, at: now, prev: { off: [...d.off], split: d.split && { ...d.split } } };
      if (d.split?.date === date) d.split = null; else if (d.off.includes(date)) d.off = d.off.filter(v => v !== date); else d.off.push(date);
      ctx.render();
    },
    'pick-auto': b => {
      const key = b.dataset.key || view().pv?.key;
      closingPicks.delete(key); pickDraft = null;
      if (b.dataset.key) document.getElementById('close-paid')?.dispatchEvent(new Event('input', { bubbles: true })); // Abrechnung neu rechnen
      else ctx.render();
    },
    'pick-apply': () => {
      const { e, m, pv } = view();
      if (!pv) return;
      const r = pv.res.minutes, dh = L.decimalHours;
      if (r > pv.cap) { toast(`Auf dem Stundenzettel sind ${dh(r)} h – mehr als die Monatsgrenze (${dh(pv.cap)} h). Bitte noch einen Tag antippen oder aufteilen.`); return; }
      // Was auf dem Stundenzettel bleibt, wird ausgezahlt. Alles gelb = „Nichts auszahlen“, nichts gelb = alles abrechnen.
      const paid = L.floorUnit(r, pv.unit), none = !pv.draft.off.length && !pv.draft.split;
      if (none && pv.draft.base >= pv.worked) { // nichts gelb: gewählte Auszahlung (z. B. bis zur Grenze) bleibt
        closingPicks.delete(pv.key); pickDraft = null;
        location.hash = `#/a/${e.id}/abschluss/${m.year}-${String(m.month).padStart(2, '0')}`; return;
      }
      if (!r || none) closingPicks.delete(pv.key);
      else closingPicks.set(pv.key, { target: paid, off: [...pv.draft.off], split: pv.draft.split && { ...pv.draft.split } });
      pickedPaid.set(pv.key, { paid: r ? paid : 0, over: pv.limit !== null && pv.limit !== undefined && paid > pv.limit });
      pickDraft = null;
      location.hash = `#/a/${e.id}/abschluss/${m.year}-${String(m.month).padStart(2, '0')}`;
    },
    'pick-cancel': () => { const { e, m } = view(); pickDraft = null; location.hash = `#/a/${e.id}/abschluss/${m.year}-${String(m.month).padStart(2, '0')}`; },
  };
}


/** Stand der laufenden Abrechnung für die normale Tabelle (gelb = aufs Konto, orange = geteilt, blau = Überstundentag). */
export const closingView = key => { const i = closingInfo.get(key); return i && { ...i, allocations: i.need ? allocFor(key) : [] }; };
