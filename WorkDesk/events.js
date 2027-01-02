// Dokumentation mit Events: Arbeitgeber ohne Stundenlohn und ohne Abrechnung (Schalter „Nur Dokumentation“).
// Events anlegen, darauf buchen (Kommen/Gehen oder manuell), abschließen, Geld bekommen (auch mehrfach, auch vorher).
// Übersicht nur pro Jahr (Kalenderjahr): Stunden, erhaltenes Geld, effektiver Stundenlohn je Event, Summen.
import * as L from './logic.js';
import { esc, section, fmtDate, openSheet, openViewer, loadJsPDF, toast, header } from './ui.js';
import { buildXlsx, XLSX_MIME } from './xlsx.js';
import { runStartHtml } from './extras.js';

const today = () => L.dateKey(new Date());

// „Kommen“ im Event-Modus: erst ein Event wählen (bei mehreren laufenden Events)
if (typeof document !== 'undefined') {
  document.addEventListener('click', ev => {
    const b = ev.target.closest?.('[data-action="stamp-in"]');
    const sel = document.getElementById('stamp-event');
    if (b && sel && !sel.value) { ev.preventDefault(); ev.stopImmediatePropagation(); toast('Bitte zuerst oben das Event wählen.', true); sel.focus(); }
  }, true);
}
const evsOf = (st, e) => (st.events || []).filter(x => x.employerId === e.id);
const byNewest = (st, a, b) => L.eventInfo(st, b).first.localeCompare(L.eventInfo(st, a).first);
const span = i => (i.first && i.last && i.first !== i.last ? `${fmtDate(i.first)} – ${fmtDate(i.last)}` : i.first ? fmtDate(i.first) : 'noch keine Zeiten');
const perHour = cents => (cents === null ? '–' : `${L.euro(cents)}/h`);
// läuft → (abgeschlossen) nicht angezahlt / angezahlt → „Auszahlung abgeschlossen“ = erledigt (erst dann grün)
const status = i => (i.ev.settled ? 'erledigt' : !i.ev.closed ? 'läuft' : i.paid ? 'angezahlt' : 'nicht angezahlt');
const statusCls = i => (i.ev.settled ? 'ok' : i.ev.closed && !i.paid ? 'negative' : 'warn'); // grün erst bei „Auszahlung abgeschlossen“; fertig ohne Geld rot; sonst orange

/** Auswahlfeld „Event“ im Buchungsfenster (nur bei Dokumentation). Offene Events, dazu das bisherige des Eintrags. */
export function eventField(st, emp, v) {
  if (!emp?.docOnly) return '';
  const list = evsOf(st, emp).filter(x => !x.closed || x.id === v.eventId).sort((a, b) => byNewest(st, a, b));
  if (!list.length) return '<p class="warn-box">Lege zuerst ein Event an (Arbeitgeberseite → „+ Neues Event“).</p>';
  const sel = v.eventId || (list.length === 1 ? list[0].id : '');
  return `<div class="card"><label class="field event-pick"><span>Event</span>${eventSelect('eventId', list, sel, x => (x.closed ? ' (abgeschlossen)' : ''))}</label></div>`;
}
/** Dropdown der Events: ein Event → voreingestellt; mehrere → „Event wählen …“, bis eins gewählt ist. */
function eventSelect(name, list, sel, extra = () => '') {
  const pick = sel || (list.length === 1 ? list[0].id : '');
  return `<select ${name.startsWith('#') ? `id="${name.slice(1)}"` : `name="${name}"`}>${pick ? '' : '<option value="" selected disabled>Event wählen …</option>'}
    ${list.map(x => `<option value="${x.id}" ${x.id === pick ? 'selected' : ''}>${esc(x.name)}${extra(x)}</option>`).join('')}</select>`;
}
/** Gewähltes Event beim Sichern (null, wenn kein Dokumentations-Arbeitgeber). */
export const eventOf = (emp, el) => (emp?.docOnly ? el.eventId?.value || '' : null);

/** Arbeitgeberseite im Dokumentations-Modus: Zeiterfassung mit Event-Auswahl, laufende/abgeschlossene Events, Jahresübersicht. */
export function docEmployer(S, e, stamp, r) {
  const st = S.state;
  const open = evsOf(st, e).filter(x => !x.closed).sort((a, b) => byNewest(st, a, b));
  const runEv = r && evsOf(st, e).find(x => x.id === r.eventId);
  const unsettled = evsOf(st, e).some(x => !x.settled);
  // „€ Geld bekommen …“ direkt unter Kommen/Gehen (wie „Geld erhalten“ beim nicht angemeldeten Job), solange ein Event noch nicht ausbezahlt ist
  const pay = unsettled ? `<button class="btn money-btn" data-action="event-pay" data-id="${e.id}">€ Geld bekommen …</button>` : '';
  let box;
  if (r) box = `${runEv ? `<p class="row-text">Eingestempelt auf <b>${esc(runEv.name)}</b></p>` : ''}${stamp}${pay}`;
  else if (open.length) {
    box = `<label class="field event-pick"><span>Event</span>${eventSelect('#stamp-event', open, '')}</label>${stamp}${pay}`;
  } else box = `<p class="row-text muted">Noch kein laufendes Event. Lege eins an, dann kannst du darauf stempeln oder Zeiten eintragen.</p>${pay}`;
  let html = section('Zeiterfassung', `<div class="stamp-box">${box}</div>`);
  const year = new Date().getFullYear();
  const shown = evsOf(st, e).filter(x => !x.settled).map(x => L.eventInfo(st, x))
    .sort((a, b) => Number(a.ev.closed) - Number(b.ev.closed) || b.first.localeCompare(a.first));
  const all = evsOf(st, e).length;
  html += section('Laufende und offene Events', (shown.map(i => eventRow(e, i)).join('') || '<p class="row-text muted">Keine laufenden oder offenen Events.</p>')
    + `<button class="list-row plain accent" data-action="event-new" data-id="${e.id}">+ Neues Event</button>
       <a class="list-row" href="#/a/${e.id}/alle"><span class="grow">Alle Events anzeigen${all ? ` <small class="muted">(${all})</small>` : ''}</span><span class="chev">›</span></a>`,
  'Laufende Events oben. Ist das Geld vollständig da, tippst du im Event auf „Auszahlung abgeschlossen“ – dann steht es nur noch unter „Alle Events“.');
  const y = L.eventsYear(st, e, year);
  html += section(`Jahr ${year}`, `<div class="row"><span>Stunden</span><b>${L.hours(y.minutes)}</b></div>
      <div class="row"><span>Geld bekommen</span><b>${L.euro(y.paid)}</b></div>
      <div class="row"><span>Ø pro Stunde</span><b>${perHour(y.perHour)}</b></div>
      <a class="btn table-btn" href="#/a/${e.id}/events/${year}">Jahresübersicht ${year}<span class="chev">›</span></a>`);
  return html;
}

function eventRow(e, i, base = `#/a/${e.id}/event`) {
  return `<a class="list-row" href="${base}/${i.ev.id}"><span class="grow"><b>${esc(i.ev.name)}</b>
    <small class="muted block">${span(i)} · ${L.hours(i.minutes)} · ${i.paid ? `${L.euro(i.paid)} bekommen` : 'noch kein Geld'}</small></span>
    <span class="chip-s ${statusCls(i)}">${status(i)}</span><span class="chev">›</span></a>`;
}

/** Seiten: /event/<id> (ein Event) und /events/<Jahr> (Jahresübersicht). */
export function eventPage(S, e, sub, arg) {
  // Ein Event kann aus der Jahresübersicht (/events/<Jahr>/<id>) oder aus „Alle Events“ (/alle/<id>) geöffnet sein:
  // dann führen „‹“ und Zurückwischen genau dorthin zurück.
  const id = location.hash.slice(1).split('#')[0].split('/')[5];
  if (sub === 'alle') return arg ? eventView(S, e, arg, { href: `#/a/${e.id}/alle`, label: 'Alle Events' }) : allView(S, e);
  if (sub === 'events' && id) return eventView(S, e, id, { href: `#/a/${e.id}/events/${arg}`, label: `Jahr ${arg}` });
  return sub === 'events' ? yearView(S, e, Number(arg) || new Date().getFullYear()) : eventView(S, e, arg);
}

/** Alle Events (läuft, nicht angezahlt, angezahlt, erledigt), nach Jahren auf- und zuklappbar, neuestes Jahr offen. */
function allView(S, e) {
  const st = S.state;
  let html = header({ back: { href: `#/a/${e.id}`, label: e.name }, title: 'Alle Events' });
  const all = evsOf(st, e).map(x => L.eventInfo(st, x));
  if (!all.length) return html + '<p class="row-text muted">Noch keine Events. Lege eins auf der Arbeitgeberseite an („+ Neues Event“).</p>';
  const now = new Date().getFullYear(), yr = i => L.eventYear(i) || now;
  const years = [...new Set([...all.map(yr), ...(all.some(i => !i.ev.settled && yr(i) < now) ? [now] : [])])].sort((a, b) => b - a);
  for (const y of years) {
    const list = all.filter(i => yr(i) === y).sort((a, b) => b.first.localeCompare(a.first));
    const carried = y === now ? all.filter(i => yr(i) < y && !i.ev.settled) : []; // offen aus Vorjahren: im aktuellen Jahr mit dabei
    const open = list.filter(i => !i.ev.settled).length;
    html += `<details class="year-fold" ${y === years[0] ? 'open' : ''}><summary><b>${y}</b><span class="muted">${list.length} ${list.length === 1 ? 'Event' : 'Events'}${open ? ` · <span class="warn">${open} offen</span>` : ''}${carried.length ? ` · <span class="warn">${carried.length} aus Vorjahren</span>` : ''}</span></summary>
      <div class="card ev-list">${list.map(i => foldRow(e, i, `#/a/${e.id}/alle/${i.ev.id}`)).join('')}${carried.length ? `<p class="row-text small muted">Noch offen aus Vorjahren:</p>${carried.map(i => foldRow(e, i, `#/a/${e.id}/alle/${i.ev.id}`)).join('')}` : ''}</div></details>`;
  }
  return html + `<p class="card-foot">Tippe ein Event an für Stunden, Geld und Notizen. Summen je Jahr stehen in der <a href="#/a/${e.id}/events/${years[0]}">Jahresübersicht</a>.</p>`;
}

/** Aufklappbare Zeile: zugeklappt Name, Zeitraum, Status – aufgeklappt Stunden, Geld, €/h, Notizen. */
function foldRow(e, i, href) {
  const days = i.list.filter(x => x.note);
  return `<details class="ev-fold"><summary><span class="grow"><b>${esc(i.ev.name)}</b><small class="muted block">${span(i)}${i.days ? ` · ${i.days} ${i.days === 1 ? 'Tag' : 'Tage'}` : ''}</small></span><span class="chip-s ${statusCls(i)}">${status(i)}</span></summary>
    <div class="ev-more"><div class="row"><span>Gearbeitet</span><b>${L.hours(i.minutes)}${i.days ? ` <small class="muted">an ${i.days} ${i.days === 1 ? 'Tag' : 'Tagen'}</small>` : ''}</b></div>
    <div class="row"><span>Geld bekommen</span><b>${L.euro(i.paid)}</b></div>
    <div class="row"><span>Ø pro Stunde</span><b>${perHour(i.perHour)}</b></div>
    ${i.ev.note ? `<p class="row-text"><b>Notiz:</b> ${esc(i.ev.note)}</p>` : ''}${days.length ? `<p class="row-text note-days">${days.map(x => `<span class="block"><b>${fmtDate(x.date)}:</b> ${esc(x.note)}</span>`).join('')}</p>` : ''}
    <a class="list-row plain accent" href="${href}"><span class="grow">Event öffnen</span><span class="chev">›</span></a></div></details>`;
}

function eventView(S, e, id, back = { href: `#/a/${e.id}`, label: e.name }) {
  const ev = evsOf(S.state, e).find(x => x.id === id);
  let html = header({ back, title: ev ? esc(ev.name) : 'Event' });
  if (!ev) return html + '<p class="muted">Dieses Event gibt es nicht mehr.</p>';
  const i = L.eventInfo(S.state, ev);
  const due = L.overdueEvents(S.state, e).find(o => o.info.ev.id === ev.id);
  if (due) html += `<p class="warn-box">Seit ${due.weeks} Wochen fertig gemeldet, die Auszahlung ist noch offen${i.paid ? ` (bisher ${L.euro(i.paid)})` : ' – noch kein Geld eingetragen'}. Nachfragen?</p>`;
  // Kommen/Gehen direkt im Event (Stempeln gilt je Arbeitgeber: Gehen auch auf der Arbeitgeberseite, Hinweis auf der Startseite)
  if (!ev.closed) {
    const r = L.runFor(S.state, e.id), other = r && r.eventId !== ev.id && evsOf(S.state, e).find(x => x.id === r.eventId);
    const box = r && r.eventId === ev.id
      ? `${runStartHtml(e, r)}<button class="btn primary big" data-action="stamp-out">Gehen</button><button class="btn subtle" data-action="stamp-cancel">Stempeln verwerfen</button>`
      : r ? `<p class="row-text">Du bist gerade auf <b>${other ? esc(other.name) : 'ein anderes Event'}</b> eingestempelt. Erst dort „Gehen“, dann kannst du hier „Kommen“.</p>${other ? `<a class="list-row plain accent" href="#/a/${e.id}/event/${other.id}"><span class="grow">Zu „${esc(other.name)}“</span><span class="chev">›</span></a>` : ''}`
        : `<input type="hidden" id="stamp-event" value="${ev.id}"><button class="btn primary big" data-action="stamp-in" data-id="${e.id}">Kommen</button>`;
    const pay = ev.settled ? '' : `<button class="btn money-btn" data-action="event-pay" data-id="${e.id}" data-event="${ev.id}">€ Geld bekommen …</button>`;
    html += section('Zeiterfassung', `<div class="stamp-box">${box}${pay}</div>`);
  }
  html += section('Überblick', `<div class="row"><span>Status</span><b class="${statusCls(i)}">${status(i)}</b></div>
    <div class="row"><span>Zeitraum</span><span>${span(i)}</span></div>
    <div class="row"><span>Gearbeitet</span><b>${L.hours(i.minutes)}${i.days ? ` <small class="muted">an ${i.days} ${i.days === 1 ? 'Tag' : 'Tagen'}</small>` : ''}</b></div>
    <div class="row"><span>Geld bekommen</span><b>${L.euro(i.paid)}</b></div>
    <div class="row"><span>Ø pro Stunde</span><b>${perHour(i.perHour)}</b></div>
    ${ev.note ? `<p class="row-text"><b>Notiz:</b> ${esc(ev.note)}</p>` : ''}`);
  html += section('Zeiten', i.list.map(x => `<div class="row ev-entry"><button class="list-row plain grow" data-action="edit-entry" data-id="${x.id}"><span class="grow">${fmtDate(x.date)} · ${L.shortTime(x.start)}–${L.shortTime(x.end)}${x.breakMinutes ? ` <small class="muted">(${x.breakMinutes} min Pause)</small>` : ''}${x.note ? `<small class="muted block">${esc(x.note)}</small>` : ''}</span><b>${L.hours(L.entryMinutes(x))}</b></button>
      <button class="mini-btn" data-action="event-proof" data-id="${e.id}" data-event="${ev.id}" data-entry="${x.id}" aria-label="Diese Buchung als PDF">PDF</button></div>`).join('')
    + (ev.closed ? '' : `<button class="list-row plain accent" data-action="new-entry" data-id="${e.id}" data-event="${ev.id}">+ Zeit eintragen</button>`)
    || '<p class="row-text muted">Noch keine Zeiten.</p>');
  html += section('Geld bekommen', i.payments.map(p => `<div class="row">${ev.settled ? '' : `<button class="del" data-action="event-pay-del" data-event="${ev.id}" data-pay="${p.id}" aria-label="Zahlung löschen">−</button>`}
      <span class="grow">${fmtDate(p.date)}${p.note ? `<small class="muted block">${esc(p.note)}</small>` : ''}</span><b>${L.euro(p.amountCents)}</b></div>`).join('')
    + (ev.settled ? `<p class="row-text small muted">Auszahlung abgeschlossen – für weitere Zahlungen erst „Auszahlung wieder öffnen“.</p>`
      : ev.closed ? `<button class="list-row plain accent" data-action="event-pay" data-id="${e.id}" data-event="${ev.id}">€ Geld bekommen …</button>` : '') // offenes Event: Knopf oben unter Kommen/Gehen
    || '<p class="row-text muted">Noch kein Geld eingetragen.</p>');
  html += ev.closed && !ev.settled ? `<button class="btn primary" data-action="event-settle" data-event="${ev.id}">✓ Auszahlung abgeschlossen</button>` : '';
  html += ev.settled ? `<p class="card-foot">Auszahlung abgeschlossen${ev.settledAt ? ` am ${fmtDate(ev.settledAt.slice(0, 10))}` : ''}.</p>` : '';
  html += `<div class="btn-row">${ev.settled ? `<button class="btn" data-action="event-unsettle" data-event="${ev.id}">Auszahlung wieder öffnen</button>` : ev.closed ? `<button class="btn" data-action="event-reopen" data-event="${ev.id}">Wieder öffnen</button>` : `<button class="btn primary" data-action="event-close" data-event="${ev.id}">Event abschließen</button>`}
    <button class="btn" data-action="event-rename" data-id="${e.id}" data-event="${ev.id}">Bearbeiten</button></div>
    ${i.list.length ? `<button class="btn primary big-pdf" data-action="event-proof" data-id="${e.id}" data-event="${ev.id}">📄 Ganzes Event als PDF</button>` : ''}
    <button class="btn danger-text" data-action="event-del" data-event="${ev.id}">Event löschen</button>`;
  return html;
}

function yearView(S, e, year) {
  const y = L.eventsYear(S.state, e, year);
  let html = header({ back: { href: `#/a/${e.id}`, label: e.name },
    title: `<a class="arrow" href="#/a/${e.id}/events/${year - 1}" aria-label="Vorjahr">‹</a>Jahr ${year}<a class="arrow" href="#/a/${e.id}/events/${year + 1}" aria-label="Nächstes Jahr">›</a>` });
  html += `<div class="stats card boxed"><div><b>${L.hours(y.minutes).replace(' h', '')}</b><small>Stunden</small></div>
    <div><b>${L.euro(y.paid)}</b><small>Geld bekommen</small></div><div><b>${y.perHour === null ? '–' : L.euro(y.perHour)}</b><small>Ø pro Stunde</small></div></div>`;
  const rows = y.events.map(i => foldRow(e, i, `#/a/${e.id}/events/${year}/${i.ev.id}`)).join('');
  html += `<h2 class="card-title">Events ${year}</h2><div class="card ev-list">${rows || '<p class="row-text muted">Keine Events in diesem Jahr.</p>'}${y.loose.length ? `<div class="row"><span class="muted">Ohne Event</span><b>${L.hours(y.looseMinutes)}</b></div>` : ''}</div>
    ${y.carried.length ? `<h2 class="card-title">Noch offen aus Vorjahren</h2><div class="card ev-list">${y.carried.map(i => foldRow(e, i, `#/a/${e.id}/events/${year}/${i.ev.id}`)).join('')}</div>
    <p class="card-foot">Läuft noch oder Auszahlung nicht abgeschlossen – wird jedes Jahr mitgenommen, bis du „Auszahlung abgeschlossen“ tippst. Stunden und Geld zählen zum Jahr des Events, nicht in die Summe oben.</p>` : ''}
    <p class="card-foot">Ein Event zählt zu dem Jahr, in dem es stattfand – auch wenn das Geld erst im nächsten Jahr kommt. Ø pro Stunde = Geld ÷ Stunden der Events, für die schon Geld und Stunden eingetragen sind.</p>
    ${yearNoteBox(e, year)}
    <div class="btn-row"><button class="btn primary" data-action="event-report" data-id="${e.id}" data-year="${year}" data-kind="pdf">PDF ansehen</button>
    <button class="btn" data-action="event-report" data-id="${e.id}" data-year="${year}" data-kind="xlsx">Excel ansehen</button></div>`;
  return html;
}

/** Notiz zur Jahresübersicht (gleicher Speicher wie die Notizen zum Jahresabschluss). */
function yearNoteBox(e, year) {
  const n = L.yearNotes(e, year).general;
  return section('Notiz zur Jahresübersicht', `${n ? `<p class="row-text pre-line">${esc(n)}</p>` : ''}<button class="list-row plain accent" data-action="event-yearnote" data-id="${e.id}" data-year="${year}">✎ ${n ? 'Notiz bearbeiten' : 'Notiz hinzufügen'} …</button>`,
    'Erscheint unten auf der Jahresübersicht (auch im PDF und in Excel).');
}

function yearNoteSheet(ctx, e, year) {
  const n = L.yearNotes(e, year);
  openSheet({
    title: `Notiz ${year}`, submitLabel: 'Sichern',
    body: `<div class="card"><textarea name="general" rows="5" class="note-area" placeholder="z. B. Saison mit 6 Schützenfesten, Fahrt meist mit Kollegen …">${esc(n.general)}</textarea></div>`,
    onSubmit: f => {
      e.yearNotes = { ...(e.yearNotes || {}), [year]: { ...n, general: f.elements.general.value.trim() } };
      ctx.commit('Notiz gesichert'); ctx.render();
    },
  });
}

// ---------- Eingabefenster ----------
function nameSheet(ctx, e, ev) {
  openSheet({
    title: ev ? 'Event bearbeiten' : 'Neues Event', submitLabel: ev ? 'Sichern' : 'Anlegen',
    body: `<div class="card"><label class="field"><span>Name</span><input name="name" value="${esc(ev?.name || '')}" placeholder="z. B. Schützenfest Brilon" autocomplete="off"></label>
      <label class="field stack"><span>Notiz zum Event</span><textarea name="note" rows="3" class="note-area" placeholder="optional, z. B. Getränkewagen, Ansprechpartner …">${esc(ev?.note || '')}</textarea></label></div>
      <p class="card-foot">Auf ein Event buchst du ganz normal mit Kommen/Gehen oder „Manuell eintragen“, auch an mehreren Tagen. Am Ende schließt du es ab und trägst das Geld ein, sobald es kommt.</p>`,
    onSubmit: f => {
      const name = f.elements.name.value.trim();
      if (!name) return 'Bitte einen Namen eintragen.';
      const note = f.elements.note.value.trim();
      if (ev) { ev.name = name; ev.note = note; ctx.commit('Event geändert'); } else {
        ctx.state.events = [...(ctx.state.events || []), { id: L.uuid(), employerId: e.id, name, closed: false, closedAt: null, createdAt: new Date().toISOString(), note, payments: [] }];
        ctx.commit(`Event „${name}“ angelegt`);
      }
      ctx.render();
    },
  });
}

function paySheet(ctx, e, evId) {
  const st = ctx.state;
  const list = evsOf(st, e).filter(x => !x.settled).sort((a, b) => Number(a.closed) - Number(b.closed) || byNewest(st, a, b)); // abgeschlossene Auszahlung: kein Geld mehr
  if (evId && evsOf(st, e).find(x => x.id === evId)?.settled) { toast('Auszahlung abgeschlossen – erst „Auszahlung wieder öffnen“.', true); return; }
  if (!list.length) { toast(evsOf(st, e).length ? 'Alle Events sind ausgezahlt. Für weitere Zahlungen erst beim Event „Auszahlung wieder öffnen“.' : 'Lege zuerst ein Event an.', true); return; }
  // Vorauswahl: das übergebene, sonst das neueste abgeschlossene ohne Geld, sonst das erste
  const pre = evId || L.eventInfo(st, list.find(x => x.closed && !(x.payments || []).length) || list[0]).ev.id;
  openSheet({
    title: 'Geld bekommen', submitLabel: 'Eintragen',
    body: `<div class="card"><label class="field"><span>Event</span><select name="eventId">${list.map(x => `<option value="${x.id}" ${x.id === pre ? 'selected' : ''}>${esc(x.name)}${x.closed ? '' : ' (läuft noch)'}</option>`).join('')}</select></label>
      <label class="field"><span>Erhalten am</span><input type="date" name="date" value="${today()}"></label>
      <label class="field"><span>Betrag €</span><input name="amount" inputmode="decimal" placeholder="z. B. 180,00" autocomplete="off"></label>
      <label class="field"><span>Notiz</span><input name="note" placeholder="optional, z. B. Überweisung" autocomplete="off"></label></div>
      <p class="card-foot">Mehrere Zahlungen für ein Event sind möglich (z. B. Abschlag und Rest).</p>`,
    onSubmit: f => {
      const el = f.elements;
      const ev = evsOf(st, e).find(x => x.id === el.eventId.value);
      const cents = L.parseAmount(el.amount.value, 100);
      if (!ev) return 'Bitte ein Event wählen.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
      if (!cents || cents <= 0) return 'Bitte den erhaltenen Betrag eintragen (z. B. 180,00).';
      ev.payments = [...(ev.payments || []), { id: L.uuid(), date: el.date.value, amountCents: cents, note: el.note.value.trim() }];
      ctx.commit(`Geld bekommen: ${L.euro(cents)} · ${ev.name}`);
      ctx.render();
    },
  });
}

// ---------- PDF und Excel der Jahresübersicht ----------
function eventsPDF(jsPDF, st, e, year) {
  const y = L.eventsYear(st, e, year);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, mx = 16;
  doc.setFont('helvetica', 'bold').setFontSize(20).text(`Jahresübersicht ${year}`, mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(`${e.name}${st.settings.personName ? ' · ' + st.settings.personName : ''} · Dokumentation nach Events`, mx, 29);
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);
  const tiles = [['Stunden', L.hours(y.minutes)], ['Geld bekommen', L.euro(y.paid)], ['Ø pro Stunde', y.perHour === null ? '–' : `${L.euro(y.perHour)}/h`]];
  const tw = (W - 2 * mx - 8) / 3;
  tiles.forEach(([k, v], i) => {
    const x = mx + i * (tw + 4);
    doc.setFillColor(...(i === 1 ? [236, 242, 252] : [246, 246, 246])).roundedRect(x, 39, tw, 16, 2, 2, 'F');
    doc.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100).text(k, x + 3.5, 44.5);
    doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(0).text(v, x + 3.5, 51.5);
  });
  const cols = [['Event', 52, 'left'], ['Zeitraum', 36, 'left'], ['Tage', 12, 'right'], ['Stunden', 17, 'right'], ['Geld', 23, 'right'], ['€/h', 14, 'right'], ['Status', 24, 'left']];
  let y0 = 63;
  const head = () => {
    let x = mx;
    doc.setFillColor(235, 235, 235).rect(mx, y0, W - 2 * mx, 7, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(70);
    cols.forEach(([t, w, a]) => { cellAt(doc, t, x, w, y0 + 4.8, a); x += w; });
    doc.setTextColor(0);
    y0 += 7;
  };
  head();
  const looseDays = new Set(y.loose.map(x => x.date)).size;
  const rowOf = i => [i.ev.name, span(i).replace(' – ', '–'), String(i.days), L.decimalHours(i.minutes), L.euro(i.paid), i.perHour === null ? '–' : L.formatAmount(i.perHour, 100, 2), status(i), i.ev.note || ''];
  const rows = [...y.events.map(rowOf), ...(y.loose.length ? [['Ohne Event', '', String(looseDays), L.decimalHours(y.looseMinutes), '', '', '']] : [])];
  const drawRow = r => {
    doc.setFont('helvetica', 'normal').setFontSize(9.2);
    const nameL = doc.splitTextToSize(r[0], cols[0][1] - 3.2);
    // Event-Notiz direkt unter der Zeile, über die ganze Tabellenbreite
    const noteL = r[7] ? doc.setFont('helvetica', 'italic').setFontSize(8.2).splitTextToSize(r[7], W - 2 * mx - 3.2) : [];
    doc.setFont('helvetica', 'normal').setFontSize(9.2);
    const off = 5 + nameL.length * 3.8 + 0.3; // erste Notizzeile unter dem (evtl. umgebrochenen) Namen
    const rh = noteL.length ? off + (noteL.length - 1) * 3.5 + 2.8 : Math.max(7.4, nameL.length * 3.8 + 3.4);
    if (y0 + rh > 270) { doc.addPage(); y0 = 18; head(); doc.setFont('helvetica', 'normal').setFontSize(9.2); }
    let x = mx;
    nameL.forEach((t, k) => doc.text(t, x + 1.6, y0 + 5 + k * 3.8));
    x += cols[0][1];
    cols.slice(1).forEach(([, w, a], k) => { doc.setFontSize(k === 0 ? 8.2 : 9.2); cellAt(doc, r[k + 1], x, w, y0 + 5, a); x += w; });
    if (noteL.length) {
      doc.setFont('helvetica', 'italic').setFontSize(8.2).setTextColor(95);
      noteL.forEach((t, k) => doc.text(t, mx + 1.6, y0 + off + k * 3.5));
      doc.setFont('helvetica', 'normal').setTextColor(0);
    }
    y0 += rh;
    doc.setLineWidth(0.15).setDrawColor(200).line(mx, y0, W - mx, y0).setDrawColor(0);
  };
  rows.forEach(drawRow);
  if (!rows.length) { doc.setFontSize(9.5).setTextColor(120).text('Keine Events in diesem Jahr.', mx + 1.6, y0 + 6); doc.setTextColor(0); y0 += 9; }
  let x = mx;
  doc.setFont('helvetica', 'bold').setFontSize(10);
  ['Summe', '', String(y.events.reduce((t, i) => t + i.days, 0) + looseDays), L.decimalHours(y.minutes), L.euro(y.paid), y.perHour === null ? '–' : L.formatAmount(y.perHour, 100, 2), ''].forEach((v, k) => { cellAt(doc, v, x, cols[k][1], y0 + 5.4, cols[k][2]); x += cols[k][1]; });
  y0 += 7.6;
  doc.setLineWidth(0.6).line(mx, y0, W - mx, y0);
  // Noch offen aus Vorjahren: mitgenommen, bis die Auszahlung abgeschlossen ist (nicht in der Summe)
  if (y.carried.length) {
    y0 += 10;
    if (y0 + 22 > 270) { doc.addPage(); y0 = 20; }
    doc.setFont('helvetica', 'bold').setFontSize(10.5).text('Noch offen aus Vorjahren', mx, y0);
    doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(100).text('nicht in der Summe – zählt zum Jahr des Events', W - mx, y0, { align: 'right' });
    doc.setTextColor(0);
    y0 += 3;
    head();
    y.carried.forEach(i => drawRow(rowOf(i)));
  }
  // Notiz zur Jahresübersicht: eigener Abschnitt, lange Texte und Absätze umgebrochen, darunter eine Trennlinie
  const yn = L.yearNotes(e, year).general;
  const room = h => { if (y0 + h > 282) { doc.addPage(); y0 = 20; } };
  y0 += 9;
  if (yn) {
    room(14);
    doc.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(0).text('Notiz', mx, y0);
    y0 += 5.6;
    doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(40);
    for (const para of yn.split(/\r?\n/)) {
      if (!para.trim()) { y0 += 2.4; continue; }
      for (const t of doc.splitTextToSize(para, W - 2 * mx)) { room(4.7); doc.text(t, mx, y0); y0 += 4.7; }
    }
    y0 += 2.5;
    room(10);
    doc.setLineWidth(0.3).setDrawColor(170).line(mx, y0, W - mx, y0).setDrawColor(0);
    y0 += 6.5;
  }
  const foot = [ // offene/laufende Events stehen schon im Status der Tabelle
    'Ein Event zählt zu dem Jahr, in dem es stattfand. €/h = erhaltenes Geld ÷ gearbeitete Stunden; Ø pro Stunde nur über Events, für die schon Geld und Stunden eingetragen sind. Kein fester Stundenlohn – reine Dokumentation.'].filter(Boolean);
  doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(100);
  for (const n of foot) for (const t of doc.splitTextToSize(n, W - 2 * mx)) { room(4.2); doc.text(t, mx, y0); y0 += 4.2; }
  doc.setTextColor(0);
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${e.name} · Jahresübersicht ${year}`, 14, 290).text(`Seite ${p} von ${n}`, W - 14, 290, { align: 'right' });
  }
  doc.setTextColor(0);
  return doc;
}
/**
 * Nachweis: eine Buchung oder alle Buchungen von heute (für den Chef, ohne Geld) oder ein ganzes Event (mit Stand und Verdienst).
 * Je Tag: Datum, Event, Von, Bis, Pause, Stunden, Bemerkung; Summe; Unterschriftszeile.
 */
/** PDF ganzes Event: Status (fertig gemeldet, Zahlung abgeschlossen/offen), Zahlungen, Verdienst und errechneter Stundenlohn. */
function moneyBlock(doc, i, mx, W, y) {
  const ev = i.ev, d = iso => fmtDate(iso.slice(0, 10)), kx = mx + 40;
  const state = [['Event', ev.closed ? `fertig gemeldet${ev.closedAt ? ` am ${d(ev.closedAt)}` : ''}` : 'läuft noch'],
    ['Zahlung', ev.settled ? `abgeschlossen${ev.settledAt ? ` am ${d(ev.settledAt)}` : ''}` : `offen – ${i.paid ? `bisher ${L.euro(i.paid)} bekommen` : 'noch kein Geld bekommen'}`]];
  if (y + 40 + i.payments.length * 5 > 262) { doc.addPage(); y = 22; }
  doc.setFont('helvetica', 'bold').setFontSize(12).text('Stand und Verdienst', mx, y);
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110).text(`Stand ${fmtDate(today())}`, W - mx, y, { align: 'right' });
  y += 7;
  const label = (k, yy) => doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(110).text(k, mx, yy);
  state.forEach(([k, v], n) => {
    label(k, y);
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...(n === 1 && !ev.settled ? (ev.closed && !i.paid ? [214, 58, 58] : [194, 65, 12]) : [0, 0, 0])).text(v, kx, y); // fertig ohne Geld: rot
    y += 5.6;
  });
  doc.setTextColor(0); y += 1.5;
  i.payments.forEach((p, n) => {
    if (!n) label('Geld bekommen', y);
    const txt = doc.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(0).splitTextToSize(`${fmtDate(p.date)}${p.note ? ` · ${p.note}` : ''}`, W - mx - kx - 32)[0];
    doc.text(txt, kx, y); doc.text(L.euro(p.amountCents), W - mx, y, { align: 'right' }); y += 5;
  });
  doc.setLineWidth(0.3).line(kx, y - 2, W - mx, y - 2); y += 3.5;
  doc.setFont('helvetica', 'bold').setFontSize(10.5).text('Verdienst', kx, y).text(L.euro(i.paid), W - mx, y, { align: 'right' }); y += 6;
  doc.text('Stundenlohn (errechnet)', kx, y).text(i.perHour === null ? '–' : `${L.euro(i.perHour)}/h`, W - mx, y, { align: 'right' }); y += 4.6;
  doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(100)
    .text(i.perHour === null ? (i.minutes ? 'Wird berechnet, sobald Geld eingetragen ist.' : 'Noch keine Stunden gebucht.') : `= Verdienst ÷ ${L.decimalHours(i.minutes)} h${ev.settled ? '' : ' (vorläufig, solange die Zahlung offen ist)'}`, kx, y);
  doc.setTextColor(0);
  return y + 4;
}

function proofPDF(jsPDF, st, e, entries, title, sub, money = null) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, mx = 16;
  const evName = id => (st.events || []).find(x => x.id === id)?.name || '–';
  doc.setFont('helvetica', 'bold').setFontSize(20).text(title, mx, 22);
  doc.setFont('helvetica', 'normal').setFontSize(11).setTextColor(80).text(sub, mx, 29);
  doc.setTextColor(0).setLineWidth(0.5).line(mx, 34, W - mx, 34);
  const evIds = [...new Set(entries.map(x => x.eventId))];
  const evNote = evIds.length === 1 ? (st.events || []).find(x => x.id === evIds[0])?.note : '';
  const info = [['Mitarbeiter', st.settings.personName || ''], ['Auftraggeber', e.name], ...(evNote ? [['Notiz', evNote]] : [])];
  let iy = 41; // Kopfangaben, lange Notiz umgebrochen
  info.forEach(([k, v]) => {
    const ls = doc.setFontSize(10).splitTextToSize(String(v), W - 2 * mx - 30);
    doc.setFontSize(8.5).setTextColor(110).text(k, mx, iy);
    doc.setFontSize(10).setTextColor(0); ls.forEach((t, j) => doc.text(t, mx + 30, iy + j * 4.6));
    iy += Math.max(5.5, ls.length * 4.6 + 1);
  });
  const cols = [['Datum', 24, 'left'], ['Event', 46, 'left'], ['Von', 15, 'left'], ['Bis', 15, 'left'], ['Pause', 16, 'right'], ['Stunden', 18, 'right'], ['Bemerkung', 44, 'left']];
  let y = iy + 3;
  const head = () => {
    let x = mx;
    doc.setFillColor(235, 235, 235).rect(mx, y, W - 2 * mx, 7, 'F');
    doc.setFont('helvetica', 'bold').setFontSize(8.5).setTextColor(70);
    cols.forEach(([t, w, a]) => { cellAt(doc, t, x, w, y + 4.8, a); x += w; });
    doc.setTextColor(0); y += 7;
  };
  head();
  const sorted = [...entries].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  for (const x of sorted) {
    doc.setFont('helvetica', 'normal').setFontSize(9.2);
    const evL = doc.splitTextToSize(evName(x.eventId), cols[1][1] - 3.2), noteL = doc.splitTextToSize(x.note || '', cols[6][1] - 3.2);
    const rh = Math.max(7.4, Math.max(evL.length, noteL.length) * 3.8 + 3.4);
    if (y + rh > 250) { doc.addPage(); y = 18; head(); doc.setFont('helvetica', 'normal').setFontSize(9.2); }
    let cx = mx;
    const p = L.parseDate(x.date);
    cellAt(doc, `${L.WEEKDAYS_SHORT[p.weekday]} ${x.date.split('-').reverse().join('.')}`, cx, cols[0][1], y + 5, 'left'); cx += cols[0][1];
    evL.forEach((t, k) => doc.text(t, cx + 1.6, y + 5 + k * 3.8)); cx += cols[1][1];
    [L.shortTime(x.start), L.shortTime(x.end), x.breakMinutes ? `${x.breakMinutes} min` : '–', L.decimalHours(L.entryMinutes(x))]
      .forEach((v, k) => { cellAt(doc, v, cx, cols[k + 2][1], y + 5, cols[k + 2][2]); cx += cols[k + 2][1]; });
    noteL.forEach((t, k) => doc.text(t, cx + 1.6, y + 5 + k * 3.8));
    y += rh;
    doc.setLineWidth(0.15).setDrawColor(200).line(mx, y, W - mx, y).setDrawColor(0);
  }
  const total = sorted.reduce((s, x) => s + L.entryMinutes(x), 0);
  doc.setFont('helvetica', 'bold').setFontSize(10);
  doc.text(`${sorted.length > 1 ? `Summe (${new Set(sorted.map(x => x.date)).size} ${new Set(sorted.map(x => x.date)).size === 1 ? 'Tag' : 'Tage'})` : 'Dauer'}`, mx + 1.6, y + 5.6);
  doc.text(`${L.decimalHours(total)} h`, mx + cols.slice(0, 6).reduce((s, c) => s + c[1], 0) - 1.6, y + 5.6, { align: 'right' });
  y += 7.6;
  doc.setLineWidth(0.6).line(mx, y, W - mx, y);
  doc.setFont('helvetica', 'normal').setFontSize(8.3).setTextColor(100)
    .text(L.unit(e) === 15 ? 'Zeiten auf Viertelstunden gerundet.' : '', mx, y + 6);
  doc.setTextColor(0);
  if (money) y = moneyBlock(doc, money, mx, W, y + 15);
  if (y > 250) doc.addPage();
  doc.setLineWidth(0.3).line(mx, 272, mx + 75, 272);
  doc.setFontSize(8).setTextColor(110).text('Datum, Unterschrift', mx, 276);
  const sig = e.autoSign ? st.settings.signature : null;
  if (sig) { // Unterschrift automatisch einsetzen (wie bei den Stundenzetteln): Datum + Unterschrift auf der Linie
    const k = Math.min(46 / sig.width, 11 / sig.height);
    doc.setFontSize(10).setTextColor(0).text(fmtDate(today()), mx + 1, 270.4);
    doc.addImage(sig.dataUrl, 'PNG', mx + 24, 272 - sig.height * k + 1.2, sig.width * k, sig.height * k);
  }
  const n = doc.getNumberOfPages();
  for (let pg = 1; pg <= n; pg++) {
    doc.setPage(pg);
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120).text(`${e.name} · ${title}`, 14, 290).text(`Seite ${pg} von ${n}`, W - 14, 290, { align: 'right' });
  }
  doc.setTextColor(0);
  return doc;
}

function cellAt(doc, t, x, w, y, a) {
  t = String(t ?? '');
  if (a === 'right') doc.text(t, x + w - 1.6, y, { align: 'right' }); else doc.text(t, x + 1.6, y);
}

function eventsSheets(st, e, year) {
  const y = L.eventsYear(st, e, year);
  const h = m => ({ v: m / 60, s: 'num' }), eur = c => ({ v: c / 100, s: 'eur' });
  const row = i => [i.ev.name, span(i), i.days, h(i.minutes), eur(i.paid), i.perHour === null ? '' : eur(i.perHour), status(i), i.ev.note || ''];
  return [{
    name: `Events ${year}`, widths: [30, 24, 7, 10, 12, 10, 14, 40],
    rows: [[{ v: `${e.name} – Jahresübersicht ${year}`, s: 'bold' }], ...(L.yearNotes(e, year).general ? [[{ v: 'Notiz', s: 'bold' }, L.yearNotes(e, year).general]] : []), [],
      ['Event', 'Zeitraum', 'Tage', 'Stunden', 'Geld', '€/h', 'Status', 'Notiz'].map(v => ({ v, s: 'bold' })),
      ...y.events.map(row),
      ...(y.loose.length ? [['Ohne Event', '', new Set(y.loose.map(x => x.date)).size, h(y.looseMinutes), '', '', '']] : []),
      [{ v: 'Summe', s: 'bold' }, '', { v: y.events.reduce((t, i) => t + i.days, 0) + new Set(y.loose.map(x => x.date)).size, s: 'bold' }, { v: y.minutes / 60, s: 'numBold' }, { v: y.paid / 100, s: 'eurBold' }, y.perHour === null ? '' : { v: y.perHour / 100, s: 'eurBold' }, ''],
      ...(y.carried.length ? [[], [{ v: 'Noch offen aus Vorjahren (nicht in der Summe)', s: 'bold' }], ...y.carried.map(row)] : []),
    ],
  }];
}

// ---------- Aktionen ----------
export function eventActions(ctx) {
  const st = () => ctx.state;
  const evById = id => (st().events || []).find(x => x.id === id);
  const empById = id => st().employers.find(x => x.id === id);
  return {
    'event-tpl-preview': b => previewEventTemplate(b.dataset.kind, st().settings),
    'event-new': b => nameSheet(ctx, empById(b.dataset.id), null),
    'event-rename': b => nameSheet(ctx, empById(b.dataset.id), evById(b.dataset.event)),
    'event-yearnote': b => yearNoteSheet(ctx, empById(b.dataset.id), Number(b.dataset.year)),
    'event-pay': b => paySheet(ctx, empById(b.dataset.id), b.dataset.event),
    'event-close': b => {
      const ev = evById(b.dataset.event);
      if (st().running.some(r => r.eventId === ev.id)) { toast('Du bist noch auf dieses Event eingestempelt. Erst „Gehen“, dann abschließen.', true); return; }
      ev.closed = true; ev.closedAt = new Date().toISOString(); ctx.commit(`Event „${ev.name}“ abgeschlossen`); ctx.render();
    },
    'event-reopen': b => { const ev = evById(b.dataset.event); ev.closed = false; ev.closedAt = null; ev.settled = false; ev.settledAt = null; ctx.commit(`Event „${ev.name}“ wieder geöffnet`); ctx.render(); },
    'event-settle': b => {
      const ev = evById(b.dataset.event);
      if (!(ev.payments || []).length && !confirm(`Für „${ev.name}“ ist noch kein Geld eingetragen.\n\nTrotzdem als erledigt markieren?`)) return;
      ev.settled = true; ev.settledAt = new Date().toISOString(); ctx.commit(`„${ev.name}“: Auszahlung abgeschlossen`); ctx.render(); toast(`„${ev.name}“ ist erledigt – zu finden unter „Alle Events“.`);
    },
    'event-unsettle': b => { const ev = evById(b.dataset.event); ev.settled = false; ev.settledAt = null; ctx.commit(`„${ev.name}“: Auszahlung wieder offen`); ctx.render(); },
    'event-pay-del': b => {
      const ev = evById(b.dataset.event);
      const p = (ev.payments || []).find(x => x.id === b.dataset.pay);
      if (ev.settled) { toast('Auszahlung abgeschlossen – erst „Auszahlung wieder öffnen“.', true); return; }
      if (!p || !confirm(`Zahlung vom ${fmtDate(p.date)} über ${L.euro(p.amountCents)} löschen?`)) return;
      ev.payments = ev.payments.filter(x => x !== p); ctx.commit('Zahlung gelöscht'); ctx.render();
    },
    'event-del': b => {
      const ev = evById(b.dataset.event);
      const n = st().entries.filter(x => x.eventId === ev.id).length;
      if (n) { toast(`Das Event hat noch ${n} ${n === 1 ? 'Zeit' : 'Zeiten'}. Erst die Zeiten löschen.`, true); return; }
      if (!confirm(`Event „${ev.name}“${(ev.payments || []).length ? ' mit seinen Zahlungen' : ''} löschen?`)) return;
      st().events = st().events.filter(x => x !== ev); ctx.commit('Event gelöscht'); history.back(); ctx.render();
    },
    'event-proof': async b => { // Nachweis: eine Buchung oder heute ohne Geld; ganzes Event mit Stand und Verdienst
      const e = empById(b.dataset.id), ev = evById(b.dataset.event);
      let list, title, sub, info = null; // info: nur beim ganzen Event – mit Stand und Verdienst
      if (b.dataset.entry) {
        const x = st().entries.find(z => z.id === b.dataset.entry);
        list = [x]; title = 'Arbeitsnachweis'; sub = `${evById(x.eventId)?.name || e.name} · ${fmtDate(x.date)}`;
      } else if (b.dataset.today) {
        list = st().entries.filter(x => x.employerId === e.id && x.date === today() && x.eventId); title = 'Arbeitsnachweis'; sub = `${e.name} · ${fmtDate(today())}`;
      } else {
        list = st().entries.filter(x => x.eventId === ev.id); title = 'Einsatznachweis'; sub = `${ev.name}${ev.closed ? '' : ' · Zwischenstand'}`; info = L.eventInfo(st(), ev);
      }
      if (!list.length) { toast('Keine Zeiten vorhanden.', true); return; }
      const file = L.safeFileName(`${e.name} ${title} ${b.dataset.entry || b.dataset.today ? list[0].date : ev.name}`);
      try {
        const doc = proofPDF(await loadJsPDF(), st(), e, list, title, sub, info);
        openViewer({ title, blob: new Blob([new Uint8Array(doc.output('arraybuffer'))], { type: 'application/pdf' }), fileName: `${file}.pdf` });
      } catch (err) { toast('Erstellen fehlgeschlagen: ' + err.message, true); }
    },
    'event-report': async b => {
      const e = empById(b.dataset.id), year = Number(b.dataset.year);
      const name = L.safeFileName(`${e.name} Jahresübersicht ${year}`);
      try {
        if (b.dataset.kind === 'xlsx') {
          const sheets = eventsSheets(st(), e, year);
          openViewer({ title: `Jahr ${year} · Excel`, blob: new Blob([buildXlsx(sheets)], { type: XLSX_MIME }), fileName: `${name}.xlsx`, sheets });
        } else {
          const doc = eventsPDF(await loadJsPDF(), st(), e, year);
          openViewer({ title: `Jahr ${year}`, blob: new Blob([new Uint8Array(doc.output('arraybuffer'))], { type: 'application/pdf' }), fileName: `${name}.pdf` });
        }
      } catch (err) { toast('Erstellen fehlgeschlagen: ' + err.message, true); }
    },
  };
}

// ---------- Beispieldaten (einmalig, eigener Arbeitgeber „Schützenfeste“) ----------
/**
 * Legt einmalig den Arbeitgeber „Schützenfeste“ im Event-Modus mit Beispiel-Events aus 2026 an (berührt 2027 nicht).
 * Kommt nicht wieder, wenn man ihn löscht (Merker in den Einstellungen). true = angelegt.
 */
/** Vorschau der Event-Vorlagen (Einstellungen → Vorlagen) mit Beispieldaten – ändert nichts an deinen Daten. */
export async function previewEventTemplate(kind, settings) {
  try {
    const st = { ...L.seedState(), settings: { ...settings, sampleEventsAdded: false } };
    addSampleEvents(st);
    const e = st.employers.find(x => x.name === 'Schützenfeste'), ev = st.events.find(x => x.name === 'Schützenfest Brilon');
    const jsPDF = await loadJsPDF();
    const doc = kind === 'year' ? eventsPDF(jsPDF, st, e, 2026)
      : proofPDF(jsPDF, st, e, st.entries.filter(x => x.eventId === ev.id), 'Einsatznachweis', ev.name, L.eventInfo(st, ev));
    const name = kind === 'year' ? 'Event-Jahresübersicht' : 'Einsatznachweis (ganzes Event)';
    openViewer({ title: `Vorschau ${name}`, blob: new Blob([new Uint8Array(doc.output('arraybuffer'))], { type: 'application/pdf' }), fileName: `${L.safeFileName(`Vorschau ${name}`)}.pdf` });
  } catch (err) { toast('Vorschau fehlgeschlagen: ' + err.message, true); }
}

export function addSampleEvents(st) {
  if (st.settings.sampleEventsAdded || st.employers.some(e => e.name === 'Schützenfeste')) return false;
  st.settings.sampleEventsAdded = true;
  const now = new Date().toISOString();
  const e = { ...L.DEFAULT_EMPLOYER, id: L.uuid(), createdAt: now, name: 'Schützenfeste', color: 'violet', docOnly: true,
    yearNotes: { 2026: { general: 'Beispieldaten zum Ausprobieren. Löschen: Schützenfeste → Einstellungen → Arbeitgeber löschen.', months: {} } } };
  const ev = (name, closed, note, payments, settled = false) => ({ id: L.uuid(), employerId: e.id, name, closed, closedAt: closed ? now : null, createdAt: now, note,
    settled, settledAt: settled ? now : null,
    payments: payments.map(([date, amountCents, pn]) => ({ id: L.uuid(), date, amountCents, note: pn || '' })) });
  const brilon = ev('Schützenfest Brilon', true, 'Beispiel · Getränkewagen am Festzelt', [['2026-07-28', 25000, 'Abschlag bar'], ['2026-08-15', 16250, 'Rest per Überweisung']], true); // vollständig bezahlt → erledigt
  const olsberg = ev('Schützenfest Olsberg', true, 'Beispiel · Geld kommt laut Kassierer Ende des Jahres', []);
  const kirmes = ev('Kirmes Bestwig', false, 'Beispiel · läuft noch', []);
  const en = (x, date, start, end, breakMinutes, note) => ({ ...L.DEFAULT_ENTRY, id: L.uuid(), employerId: e.id, eventId: x.id, date, start, end, breakMinutes, note, createdAt: now, updatedAt: now });
  st.employers.push(e);
  st.events = [...(st.events || []), brilon, olsberg, kirmes];
  st.entries.push(
    en(brilon, '2026-07-03', '17:00', '23:30', 0, 'Aufbau und Ausschank'),
    en(brilon, '2026-07-04', '10:00', '22:00', 60, 'Ausschank, Mittagspause 1 h'),
    en(brilon, '2026-07-05', '11:00', '18:00', 30, 'Abbau, Kasse gezählt'),
    en(olsberg, '2026-08-22', '14:00', '23:00', 30, ''),
    en(olsberg, '2026-08-23', '11:00', '19:00', 30, 'Frühschoppen'),
    en(kirmes, '2026-12-12', '15:00', '21:00', 0, 'Imbissstand'));
  return true;
}

/** Startseite: laufende und offene Events aller Arbeitgeber im Event-Modus (Auszahlung noch nicht abgeschlossen). */
export function homeEvents(S) {
  const st = S.state;
  const emps = st.employers.filter(e => e.docOnly && !e.archived);
  const rows = emps.flatMap(e => evsOf(st, e).filter(x => !x.settled).map(x => ({ e, i: L.eventInfo(st, x) })))
    .sort((a, b) => Number(a.i.ev.closed) - Number(b.i.ev.closed) || b.i.first.localeCompare(a.i.first));
  if (!rows.length) return '';
  return section('Laufende und offene Events', rows.map(({ e, i }) => `<a class="list-row" href="#/a/${e.id}/event/${i.ev.id}"><span class="grow"><b>${esc(i.ev.name)}</b>
    <small class="muted block">${esc(e.name)} · ${span(i)} · ${L.hours(i.minutes)}${i.paid ? ` · ${L.euro(i.paid)}` : ''}</small></span>
    <span class="chip-s ${statusCls(i)}">${status(i)}</span><span class="chev">›</span></a>`).join(''));
}
