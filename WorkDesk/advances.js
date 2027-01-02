// Sonderleistungen, Auslagen und „Geld erhalten“: Seite in Blöcken, offene Positionen auf der Arbeitgeberseite,
// Standard-Auslagen (Einstellungen und Schnellwahl im Fenster). Ausgelagert aus extras.js (Platz).
import * as L from './logic.js';
import * as M from './money.js';
import { esc, fmtDate, section } from './ui.js';

/** Stand jeder Sonderleistung (chronologisch abgearbeitet) – bei allen Arbeitgebern nur mit abgerechneten Stunden. */
const specialStates = (st, e) => L.specialLedger(st, e).items;
/** Offene Stunden gelten nach einem Lohnwechsel zum aktuellen Lohn (Konto wurde wertgleich umgerechnet). */
const nowWage = (e, x) => { const m = L.currentMonth(new Date()); return L.settingsFor(e, m.year, m.month)?.hourlyWageCents || x.wageCents; };

function specialStatusText(S, e, x, items) {
  if (e.template === 'yearly') return `vom Jahresverdienst ${x.date.slice(0, 4)} abgezogen`;
  if (L.isAdvance(x)) return 'dem Überstundenkonto gutgeschrieben';
  if (!x.offset) return 'nicht verrechnet';
  const it = items.get(x.id);
  if (!it) return '';
  return it.remaining ? `noch offen ${L.hours(it.remaining)} = ${L.euro(L.payCents(it.remaining, nowWage(e, x)))}` : `abgearbeitet am ${fmtDate(it.doneDate)}`;
}
/** Offen = noch nicht erledigt: Sonderleistung mit Reststunden, Euro-Auslage noch nicht ausgezahlt. */
const isOpen = (S, e, x, items) => e.template !== 'yearly' && x.offset && !L.isAdvance(x) && !!items.get(x.id)?.remaining;

/** Nach einer Preis-Korrektur (fixOf): aktueller Betrag und Stunden. */
function specialNow(st, x) {
  const f = st.overtime.filter(t => t.fixOf === x.id).sort((a, b) => a.date.localeCompare(b.date));
  return { cents: f.at(-1)?.amountCents ?? x.amountCents, minutes: x.minutes - f.reduce((a, t) => a + t.minutes, 0), fixed: f.length > 0 };
}
function specialRow(S, e, x, items) {
  const open = isOpen(S, e, x, items), note = M.noteOf(x), now = specialNow(S.state, x);
  return `<div class="row special-row"><button class="del" data-action="del-special" data-id="${x.id}" aria-label="${esc(x.description)} löschen">−</button>
    <button class="list-row plain" data-action="edit-special" data-id="${x.id}"><span class="grow">${fmtDate(x.date)} · ${esc(x.description)}${note ? ` <span class="muted note-normal">· ${esc(note)}</span>` : ''}
      <small class="muted block">${L.euro(now.cents)}${x.offset && now.minutes ? ` = ${L.isAdvance(x) ? L.signedHours(-now.minutes) : L.hours(now.minutes)}` : ''}${now.fixed ? ` (korrigiert, ursprünglich ${L.euro(x.amountCents)})` : ''} · <span class="${open ? 'warn' : 'ok'}">${specialStatusText(S, e, x, items)}</span></small></span>
    <span class="chev">›</span></button></div>`;
}
/** Zeile „Geld erhalten“ / Auslage / Korrektur der Euro-Jahresabrechnung (antippen = bearbeiten). */
const moneyRow = (e, x) => `<button class="list-row plain" data-action="money" data-id="${e.id}" data-mid="${x.id}">
    <span class="grow">${fmtDate(x.date)} · ${esc(M.nameOf(x, L.MONEY_KINDS[x.kind]))}${M.noteOf(x) ? ` <span class="muted note-normal">· ${esc(M.noteOf(x))}</span>` : ''}</span>
    <b class="nowrap ${L.moneyEffect(x) < 0 ? 'negative' : 'ok'}">${L.signedEuro(L.moneyEffect(x))}</b><span class="chev">›</span></button>`;
/** Zahlung bei „Spätere Auszahlung“ (vom Konto abgezogen). */
const paymentRow = t => `<div class="row"><button class="del" data-action="payment-del" data-id="${t.id}" aria-label="Zahlung vom ${fmtDate(t.date)} löschen">−</button>
    <span class="grow">${fmtDate(t.date)} · ${L.euro(t.amountCents || 0)}${t.note ? ` <span class="muted note-normal">· ${esc(t.note)}</span>` : ''}</span><span class="negative nowrap">-${L.hours(-t.minutes)}</span></div>`;

/** Arbeitgeberseite: nur ein Knopf zur Liste, mit kurzer Zusammenfassung. */
export function specialsLink(S, e) {
  if (e.salaried) return ''; // Gehalt: keine Sonderleistungen (kein Überstundenkonto)
  const st = S.state, list = st.specials.filter(x => x.employerId === e.id);
  const items = specialStates(st, e);
  const open = e.template === 'yearly' ? [] : list.filter(x => x.offset && items.get(x.id)?.remaining);
  const openMin = open.reduce((s, x) => s + items.get(x.id).remaining, 0);
  const info = !list.length ? 'noch keine' : open.length ? `${open.length} offen · ${L.hours(openMin)}` : 'alle abgearbeitet';
  return section('Sonderleistungen', `<a class="list-row plain" href="#/a/${e.id}/sonderleistungen"><span class="grow">Sonderleistungen, Auslagen &amp; Geld erhalten<small class="muted block">${info}</small></span><span class="chev">›</span></a>`);
}

/**
 * Eigene Seite je Jahr bzw. Saison, aufklappbar, in Blöcken: Sonderleistungen · Auslagen · Geld erhalten.
 * Ist der Jahresabschluss gemacht, steht Erledigtes nur noch im Abschluss-PDF – hier bleiben die offenen Positionen.
 */
export function specialsView(S, e, header) {
  const st = S.state, now = new Date().getFullYear(), yearly = e.template === 'yearly';
  const list = st.specials.filter(x => x.employerId === e.id).sort((a, b) => b.date.localeCompare(a.date));
  const money = (st.money || []).filter(x => x.employerId === e.id).sort((a, b) => b.date.localeCompare(a.date));
  const pays = st.overtime.filter(t => t.employerId === e.id && t.kind === 'payment').sort((a, b) => b.date.localeCompare(a.date));
  const items = specialStates(st, e);
  let html = header({ back: { href: `#/a/${e.id}`, label: e.name }, title: 'Sonderleistungen' });
  if (!yearly) {
    const open = list.filter(x => x.offset && !L.isAdvance(x) && items.get(x.id)?.remaining);
    const min = open.reduce((s, x) => s + items.get(x.id).remaining, 0);
    const cents = open.reduce((s, x) => s + L.payCents(items.get(x.id).remaining, nowWage(e, x)), 0);
    html += section('Stand', `<div class="row"><span>Noch offen</span><b class="${min ? 'negative' : ''}">${min ? `${L.hours(min)} = ${L.euro(cents)}` : 'nichts – alles abgearbeitet'}</b></div>`,
      'Gearbeitete Stunden werden der Reihe nach mit der ältesten offenen Sonderleistung verrechnet. Ist das Überstundenkonto beim Erhalt im Plus, wird sofort verrechnet.');
  }
  const recvBtn = yearly ? `<button class="btn money-btn" data-action="money" data-id="${e.id}" data-kind="received">+ Geld erhalten</button>`
    : e.payLater ? `<button class="btn money-btn" data-action="payment-new" data-id="${e.id}">+ Geld erhalten</button>` : '';
  html += `<div class="specials-btns"><button class="btn" data-action="new-special" data-id="${e.id}">+ Sonderleistung</button>
    <button class="btn advance-line" data-action="money" data-id="${e.id}" data-kind="advance">+ Auslage</button>${recvBtn}</div>`;
  const keyOf = d => L.periodKeyOf(e, Number(d.slice(0, 4)), Number(d.slice(5, 7)));
  const nowKey = L.viewKey(e, now);
  const firstKey = Math.min(nowKey, ...[...list, ...money, ...pays].map(x => keyOf(x.date)), ...st.entries.filter(x => x.employerId === e.id).map(x => keyOf(x.date)));
  for (let y = nowKey; y >= firstKey; y--) {
    const p = L.period(e, y), label = L.isSeason(e) ? p.name : p.label;
    const closed = L.reportsFor(st.reports, e.id, y, 0).at(-1);
    const keep = x => !closed || isOpen(S, e, x, items); // nach dem Jahresabschluss nur Offenes
    const inP = x => L.inPeriod(p, x.date);
    const sp = list.filter(x => inP(x) && !L.isAdvance(x) && keep(x));
    const adv = yearly ? money.filter(x => inP(x) && x.kind === 'advance' && !closed) : list.filter(x => inP(x) && L.isAdvance(x) && keep(x));
    const recv = yearly ? money.filter(x => inP(x) && x.kind !== 'advance' && !closed) : pays.filter(x => inP(x) && !closed);
    const block = (title, rows, sum) => (rows.length ? `<h3 class="block-title">${title}<span class="muted">${sum}</span></h3><div class="card">${rows.join('')}</div>` : '');
    const advSum = M.sumCents(adv), spSum = M.sumCents(sp), recvSum = yearly ? recv.reduce((s, x) => s + L.moneyEffect(x), 0) : M.sumCents(recv);
    const summary = [sp.length ? `${sp.length} Sonderl. ${L.euro(spSum)}` : '', adv.length ? `Auslagen ${L.euro(advSum)}` : '', recv.length ? `erhalten ${L.euro(Math.abs(recvSum))}` : ''].filter(Boolean).join(' · ');
    const body = block('Sonderleistungen', sp.map(x => specialRow(S, e, x, items)), L.euro(spSum))
      + block('Auslagen', adv.map(x => (yearly ? moneyRow(e, x) : specialRow(S, e, x, items))), `+ ${L.euro(advSum)}`)
      + block(yearly ? 'Geld erhalten & Korrekturen' : 'Geld erhalten', recv.map(x => (yearly ? moneyRow(e, x) : paymentRow(x))), yearly ? L.signedEuro(recvSum) : `- ${L.euro(recvSum)}`);
    const closedNote = closed ? `<p class="row-text small muted">${L.yearWord(e)}abschluss ${label} erstellt – Erledigtes steht im Abschluss-PDF. <button class="link link-strong" data-action="open-report" data-id="${closed.id}">PDF öffnen</button></p>` : '';
    html += `<details class="year-fold" ${y === nowKey ? 'open' : ''}><summary><b>${label}</b><span class="muted">${summary || (closed ? 'abgeschlossen' : 'keine')}</span></summary>
      ${closedNote}${body || (closed ? '' : '<div class="card"><p class="row-text muted">Keine Einträge.</p></div>')}</details>`;
  }
  return html;
}

/**
 * Arbeitgeberseite, offene Positionen: bei der Jahresabrechnung in Euro alle Buchungen des Jahres;
 * sonst Auslagen und Zahlungen, bis der Monat abgerechnet ist (Euro-Auslagen: bis sie ausgezahlt sind).
 */
export function openSection(S, e, year) {
  if (e.docOnly) return '';
  const p = L.period(e, year), st = S.state;
  if (e.template === 'yearly') {
    const list = L.moneyIn(st, e.id, p);
    if (!list.length) return '';
    return `<section><h2 class="card-title">Geld erhalten & Auslagen ${p.label}</h2><div class="card">${list.map(x => moneyRow(e, x)).join('')}</div>
      <p class="card-foot">Geld erhalten senkt „Auszuzahlen“, Auslagen erhöhen es, Korrekturen wie eingetragen. Antippen zum Ändern oder Löschen.</p></section>`;
  }
  const items = specialStates(st, e);
  const adv = st.specials.filter(x => x.employerId === e.id && L.isAdvance(x) && L.inPeriod(p, x.date) && !M.settled(st, e, x));
  const pays = st.overtime.filter(t => t.employerId === e.id && t.kind === 'payment' && L.inPeriod(p, t.date) && !M.settled(st, e, t));
  if (!e.payLater && !adv.length && !pays.length) return '';
  const rows = [...adv.map(x => ({ d: x.date, h: specialRow(S, e, x, items) })), ...pays.map(t => ({ d: t.date, h: paymentRow(t) }))].sort((a, b) => a.d.localeCompare(b.d));
  const title = [e.payLater || pays.length ? 'Geld erhalten' : '', adv.length ? 'Auslagen' : ''].filter(Boolean).join(' & ');
  return section(`${title} (noch nicht abgerechnet)`,
    rows.map(r => r.h).join('') || '<p class="row-text muted">Noch nichts eingetragen.</p>',
    'Sobald der Monat abgerechnet ist, verschwindet ein Eintrag hier – er steht dann in der Abrechnungs-PDF und unter „Sonderleistungen“.');
}

/** Listen je Art: Standard-Sonderleistungen (specialPresets) und Standard-Auslagen (advancePresets). */
const KINDS = {
  special: { field: 'specialPresets', label: 'Standard-Sonderleistungen', ph: 'Neue Standard-Sonderleistung, z. B. Arbeitsschuhe' },
  advance: { field: 'advancePresets', label: 'Standard-Auslagen', ph: 'Neue Standard-Auslage, z. B. Tanken' },
};
/** Die zuletzt benutzten Namen (neueste zuerst, ohne doppelte und ohne Standards) – abschaltbar je Arbeitgeber. */
function recentNames(state, e, kind, n = 5) {
  if (e.recentSpecialsEnabled === false || !state) return [];
  const std = new Set((e[KINDS[kind].field] || []).map(a => a.title.toLowerCase()));
  const src = [...(state.specials || []).filter(x => x.employerId === e.id && (kind === 'advance') === L.isAdvance(x)).map(x => ({ t: x.description, d: x.createdAt || x.date })),
    ...(kind === 'advance' ? (state.money || []).filter(x => x.employerId === e.id && x.kind === 'advance' && x.title).map(x => ({ t: x.title, d: x.createdAt || x.date })) : [])]
    .sort((a, b) => (b.d || '').localeCompare(a.d || ''));
  const out = [];
  for (const { t } of src) if (t && !std.has(t.toLowerCase()) && !out.some(o => o.toLowerCase() === t.toLowerCase())) { out.push(t); if (out.length >= n) break; }
  return out;
}
/** Schnellwahl im Fenster: Standards mit gelbem Stern, dahinter die zuletzt benutzten. */
export function presetChips(e, kind = 'advance', state = null) {
  const std = (e[KINDS[kind].field] || []).map(a => a.title), rec = recentNames(state, e, kind);
  if (!std.length && !rec.length) return '';
  return `<div class="chips small">${std.map(t => `<button type="button" class="chip plain std" data-adv-preset="${esc(t)}"><span class="star">★</span>${esc(t)}</button>`).join('')}${rec.map(t => `<button type="button" class="chip plain" data-adv-preset="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
}
/** Chips im Formular verdrahten: Antippen setzt den Namen. */
export function wirePresets(form, field) {
  form.querySelectorAll('[data-adv-preset]').forEach(b => b.addEventListener('click', () => {
    form.elements[field].value = b.dataset.advPreset;
    form.querySelectorAll('[data-adv-preset]').forEach(x => x.classList.toggle('selected', x === b));
    form.elements[field].dispatchEvent(new Event('input', { bubbles: true }));
  }));
}
/** Einstellungen: Liste der Standard-Sonderleistungen bzw. -Auslagen mit Hinzufügen/Entfernen. */
export const presetsEditor = (e, kind = 'advance') => { const k = KINDS[kind]; return `<div class="adv-presets"><p class="row-text small"><b>${k.label}</b></p>${(e[k.field] || []).map(a =>
  `<div class="row"><span><span class="star">★</span> ${esc(a.title)}</span><button class="del" data-action="del-adv-preset" data-kind="${kind}" data-id="${e.id}" data-preset="${a.id}" aria-label="${esc(a.title)} entfernen">−</button></div>`).join('')}
  <div class="inline-add"><input id="new-${kind}-preset" placeholder="${k.ph}" autocomplete="off"><button data-action="add-adv-preset" data-kind="${kind}" data-id="${e.id}">Hinzufügen</button></div></div>`; };
export const presetField = kind => KINDS[kind].field;
