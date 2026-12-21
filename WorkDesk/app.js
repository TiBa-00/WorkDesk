import * as L from './logic.js';
import * as store from './store.js';
import * as R from './reports.js';
import * as X from './xlsx.js';
import {
  MONTHS,
  THEMES,
  colorOf,
  esc,
  fmtDate,
  fmtDateTime,
  gearLink,
  header,
  isStandalone,
  loadJsPDF,
  monthKey,
  monthTitle,
  openSheet,
  openViewer,
  processSignature,
  section,
  shareFile, pdfParts,
  shiftMonth,
  timeRow,
  toast,
  hoursMeter,
  wireTimePickers,
  setTimePicker,
} from './ui.js';
import { yearNotesSheet, monthSheet, overtimeSheet, specialSheet, customPaidSheet, paymentSheet, moneySheet, templateSheet } from './sheets.js';
import { checkAllocations, longCheck, longRunNote, offerBackup, otHint, previewTemplate, splitOf, pdfBuilder, markCache, loadMarks, saveMark, otRow, previewOvertime, ownWageField, ownWageOf, reminderIcs, homeHints, yearClosingInfo, reportTitle, bankedInfo, yearCard, moneyButtons, markField, manualPick, pickActions, allocSheet, wipe, closingLinks, logoHtml, handleLogoFile, runStartHtml, wireRunStart, specialsLink, specialsView } from './extras.js';
import { routeFields, wireRoute, routePoints, routeLine } from './route.js';
import { initNav, go } from './nav.js';
import { docEmployer, eventPage, eventField, eventOf, eventActions, addSampleEvents, homeEvents } from './events.js';
import { viewSettings, viewEmployerSettings, closingBase, viewClosing, viewYearReport, viewMonthTable, viewYearTable, paymentsSection } from './views.js';

const TABLE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/></svg>';
export const APP_VERSION = '1.42';

let state;
let loadFailed = false;
let undoInfo = null;          // Stand vor der letzten Wiederherstellung (bleibt gespeichert)
let persisted = false;
let saveTimer = null;
let undoStack = [];           // Rückgängig für Änderungen von Hand (bis die App geschlossen wird)
let stableSnap = '';
let typing = false;
let viewMonth = L.currentMonth(new Date());
let viewYear = viewMonth.year;
let selectMode = false;
const selected = new Set();
const pdfCache = new Map();    // archivierte PDFs (Bericht-ID → Bytes), damit Sicherung und Teilen ohne Warten klappen
const main = document.getElementById('main');
/** Lesender Zugriff für die Ansichten in views.js. */
/** Zugriff für die Eingabefenster in sheets.js. */
const CTX = { get state() { return state; }, commit: label => commit(label), render: () => render(),
  purge: ids => { undoStack = []; hideUndo(); ids.forEach(id => pdfCache.delete(id)); }, backup: () => backup() };
const S = () => ({ state, undoInfo, persisted, undoStack, version: APP_VERSION, selectMode, selected });

const employerById = id => state.employers.find(e => e.id === id);
const activeEmployers = () => state.employers.filter(e => !e.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
// ---------- Speichern und Rückgängig ----------

const dataSnap = () => JSON.stringify(L.backupData(state));

function changed() {
  state.meta.changedAt = new Date().toISOString();
  scheduleSave();
  if (!persisted && navigator.storage?.persist) navigator.storage.persist().then(p => { persisted = p; });
}

/** Nach einer abgeschlossenen Änderung: alten Stand merken, speichern, kurz „Rückgängig“ anbieten. */
function commit(label) {
  endTyping();
  undoStack.push({ label, snap: stableSnap });
  if (undoStack.length > 50) undoStack.shift();
  stableSnap = dataSnap();
  changed();
  showUndo();
}

/** Beim Tippen: der Stand vor dem ersten Buchstaben wird einmal gemerkt. */
function startTyping(label) {
  if (typing) return;
  typing = true;
  undoStack.push({ label, snap: stableSnap });
  showUndo();
}

function endTyping() {
  if (!typing) return;
  typing = false;
  stableSnap = dataSnap();
}

function undo() {
  endTyping();
  const last = undoStack.pop();
  if (!last) return;
  const meta = state.meta;
  state = L.normalizeState({ ...JSON.parse(last.snap), meta });
  stableSnap = last.snap;
  changed();
  applyTheme();
  render();
  toast(`Rückgängig gemacht: ${last.label}`);
  if (undoStack.length) showUndo(); else hideUndo();
}

let undoTimer;
function showUndo() {
  const pill = document.getElementById('undo-pill');
  if (!undoStack.length) return hideUndo();
  pill.querySelector('span').textContent = undoStack.at(-1).label;
  pill.hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(hideUndo, 8000);
}

function hideUndo() {
  document.getElementById('undo-pill').hidden = true;
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}

async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (loadFailed) return;
  try { await store.set('state', state); } catch (err) { toast('Speichern fehlgeschlagen: ' + err.message, true); }
}

// ---------- Bausteine ----------

// ---------- Übersicht (Startseite) ----------

function viewHome() {
  let html = `<div class="topbar"><span></span>${gearLink('#/einstellungen')}</div><h1 class="large-title">Work<span class="accent">Desk</span></h1>`;
  if (!isStandalone()) {
    html += `<div class="banner"><b>Tipp:</b> In Safari auf <b>Teilen → Zum Home-Bildschirm</b> tippen und WorkDesk nur noch von dort öffnen. Safari und das Home-Bildschirm-Symbol haben getrennte Daten.</div>`;
  }
  for (const r of state.running) {
    const re = employerById(r.employerId);
    const rv = state.events.find(x => x.id === r.eventId); // Event-Modus: auf welches Event
    if (re) html += `<a class="running" href="#/a/${re.id}"><span class="pulse"></span><span class="grow">Eingestempelt bei <b>${esc(re.name)}</b>${rv ? ` · ${esc(rv.name)}` : ''} seit ${L.timeOfDate(new Date(r.rawStart))}</span><span class="chev">›</span></a>`;
  }
  html += homeHints(S());
  const now = L.currentMonth(new Date());
  const list = activeEmployers().map(e => {
    const p = !e.monthlyReportRequired && L.period(e, L.periodKeyOf(e, now.year, now.month)); // nur Jahresabrechnung: Stunden im Jahr bzw. in der Saison
    const minutes = (p ? state.entries.filter(x => x.employerId === e.id && L.inPeriod(p, x.date)) : L.entriesInMonth(state.entries, e.id, now.year, now.month)).reduce((s, x) => s + L.entryMinutes(x), 0);
    return `<a class="list-row emp" href="#/a/${e.id}">${logoHtml(e) || `<span class="dot big" style="background:${colorOf(e.color)}"></span>`}
      <span class="grow"><b>${esc(e.name || 'Ohne Namen')}</b><small class="muted">${p ? p.name : MONTHS[now.month - 1]}: ${L.decimalHours(minutes)} h</small></span><span class="chev">›</span></a>`;
  }).join('');
  html += section('Arbeitgeber', (list || '<p class="row-text muted">Noch keiner angelegt.</p>')
    + `<button class="list-row plain accent" data-action="new-employer">+ Arbeitgeber hinzufügen</button>`) + homeEvents(S());
  html += `<a class="btn" href="#/auswertung/${now.year}">Jahresauswertung ${now.year}</a>`;
  html += backupSection();
  return html;
}

function backupSection() {
  const last = state.meta.lastBackupAt;
  const dirty = state.employers.length > 0 && (!last || (state.meta.changedAt || '') > last);
  const status = last ? `Zuletzt gesichert: ${fmtDateTime(last)}` : 'Noch nie gesichert';
  return section('Datensicherung',
    `<p class="row-text ${dirty ? 'warn' : 'muted'}" id="backup-status">${esc(status)}${dirty ? ' · seitdem geändert' : ''}</p>
     <button class="btn primary" data-action="backup">Alle Daten sichern</button>`,
    'Erstellt die Datei „WorkDesk Sicherung“ mit allen Daten. Im Teilen-Fenster „In Dateien sichern“ wählen, den Ordner WorkDesk in iCloud Drive öffnen und die alte Datei ersetzen.');
}

// ---------- Arbeitgeber ----------

function viewEmployer(e) {
  let html = header({
    back: { href: '#/', label: 'Übersicht' },
    title: `${logoHtml(e, 'title-logo') || `<span class="dot title-dot" style="background:${colorOf(e.color)}"></span>`}${esc(e.name || 'Ohne Namen')}`,
    right: gearLink(`#/a/${e.id}/einstellungen`),
  });

  // Zeiterfassung
  const r = L.runFor(state, e.id);
  let stamp;
  if (r) {
    stamp = `${runStartHtml(e, r)}
      <button class="btn primary big" data-action="stamp-out">Gehen</button>
      <button class="btn subtle" data-action="stamp-cancel">Stempeln verwerfen</button>`;
  } else {
    // Standard-Beginn eingestellt: „Kommen“ und „Gehen“ nebeneinander; nur „Gehen“ = Beginn aus den Einstellungen
    stamp = e.defaultStart ? `<div class="stamp-pair"><button class="btn primary big" data-action="stamp-in" data-id="${e.id}">Kommen</button><button class="btn primary big" data-action="quick-out" data-id="${e.id}">Gehen</button></div><p class="row-text small muted center">Nur „Gehen“: Beginn ${e.defaultStart} Uhr (Einstellung), Ende jetzt – vor dem Sichern änderbar</p>`
      : `<button class="btn primary big" data-action="stamp-in" data-id="${e.id}">Kommen</button>`;
  }
  const todays = state.entries.filter(x => x.employerId === e.id && x.date === L.dateKey(new Date()));
  if (todays.length) stamp += todays.map(x => `<button class="list-row plain today-row" data-action="edit-entry" data-id="${x.id}"><span class="grow">Heute: <b>${L.shortTime(x.start)}–${L.shortTime(x.end)}</b> ${esc(x.note || '')}</span><span class="chev">›</span></button>`).join('');
  stamp += `<button class="btn" data-action="new-entry" data-id="${e.id}">Manuell eintragen</button>`;
  stamp += moneyButtons(e);
  if (e.docOnly) return html + docEmployer(S(), e, stamp, r); // nur Dokumentation: Events statt Abrechnung
  html += section('Zeiterfassung', `<div class="stamp-box">${stamp}</div>`);

  // Dieser Monat
  const now = L.currentMonth(new Date());
  const list = L.entriesInMonth(state.entries, e.id, now.year, now.month);
  const minutes = L.monthEquivMinutes(state, e, now.year, now.month);
  const days = new Set(list.map(x => x.date)).size;
  const limit = L.monthLimitMinutes(e, now.year, now.month);
  let stats = hoursMeter(minutes, limit, L.settingsFor(e, now.year, now.month)?.hourlyWageCents || 0, `${days} ${days === 1 ? 'Arbeitstag' : 'Arbeitstage'}`, list.reduce((s, x) => s + L.entryCents(e, x), 0));
  const bal = L.overtimeBalance(e, state.overtime);
  // wie bei allen Arbeitgebern: nur abgerechnete Stunden; bei „Geld später erhalten“ auch bei 0 zeigen (Zahlungen ziehen sofort ab)
  if (e.payLater || bal !== 0) stats += otRow(bal, L.settingsFor(e, now.year, now.month)?.hourlyWageCents || 0) + otHint(e);
  html += e.monthlyReportRequired ? section(monthTitle(now), stats) : section(L.period(e, L.viewKey(e, now.year)).name, yearCard(S(), e, L.viewKey(e, now.year)) + stats.slice(stats.indexOf('<div class="row">') >= 0 ? stats.indexOf('<div class="row">') : stats.length));

  // Monat und Jahr
  const monthBox = section('Monat', `<div class="month-nav"><button data-action="month-prev" aria-label="Vormonat">‹</button><strong>${monthTitle(viewMonth)}</strong><button data-action="month-next" aria-label="Nächster Monat">›</button></div>
    <a class="btn table-btn" href="#/a/${e.id}/monat/${monthKey(viewMonth)}">${TABLE_ICON}Tabelle ${MONTHS[viewMonth.month - 1]}<span class="chev">›</span></a>
    ${docButtons('month')}
    ${closingInfo(e, viewMonth)}`);
  const yk = L.viewKey(e, viewYear), yp = L.period(e, yk); // Jahr oder Saison (Startmonat)
  const yearBox = section(`${yp.word}abrechnung`, `<div class="month-nav"><button data-action="year-prev" aria-label="Vorjahr">‹</button><strong>${yp.label}</strong><button data-action="year-next" aria-label="Nächstes Jahr">›</button></div>
    <a class="btn table-btn" href="#/a/${e.id}/jahr/${yk}">${TABLE_ICON}Tabelle ${yp.label}<span class="chev">›</span></a>
    ${docButtons('year')}
    ${yearClosingInfo(S(), e, yk)}`,
    'PDF und Excel öffnen sich zuerst als Vorschau. Teilen, senden oder sichern geht von dort aus.');
  html += e.monthlyReportRequired ? monthBox + yearBox : yearBox + monthBox;
  html += paymentsSection(S(), e, yk);
  html += specialsLink(S(), e);
  return html;
}

const docButtons = scope => `<div class="doc-row"><button class="btn doc-btn" data-action="report" data-scope="${scope}" data-kind="pdf"><span class="doc-ico pdf">PDF</span>PDF</button>
  <button class="btn doc-btn" data-action="report" data-scope="${scope}" data-kind="xlsx"><span class="doc-ico xls">XLS</span>Excel / Numbers</button></div>`;

const closingInfo = (e, m) => closingLinks(e, m, L.reportsFor(state.reports, e.id, m.year, m.month).at(-1), undefined,
  L.monthEquivMinutes(state, e, m.year, m.month), L.monthSpecialMinutes(state, e.id, monthKey(m))); // wertgleich, wie in der Abrechnung

// ---------- Monatsabschluss ----------

/** Ausgleichstage der gerade offenen Abrechnung (bearbeitbar, bis die Seite verlassen wird). */
let closingAlloc = { key: '', need: -1, items: [], edited: false };
/** Entwurf der Eingaben je Monat, damit ein Abstecher in die Tabelle nichts löscht. */
const closingDrafts = new Map();

function saveClosingDraft() {
  const host = document.getElementById('closing');
  if (!host) return;
  closingDrafts.set(`${host.dataset.employerId}:${host.dataset.month}`, {
    mode: host.dataset.mode, over: host.dataset.over, paid: document.getElementById('close-paid')?.value, euro: document.getElementById('close-euro')?.value,
    note: document.getElementById('close-note').value, sign: document.getElementById('close-sign')?.checked,
  });
}

function restoreClosingDraft() {
  const host = document.getElementById('closing');
  const draft = host && closingDrafts.get(`${host.dataset.employerId}:${host.dataset.month}`);
  if (!draft) return;
  if (draft.paid !== undefined && document.getElementById('close-paid')) {
    document.getElementById('close-paid').value = draft.paid;
    document.getElementById('close-euro').value = draft.euro;
  }
  document.getElementById('close-note').value = draft.note;
  const sign = document.getElementById('close-sign');
  if (sign && draft.sign !== undefined) sign.checked = draft.sign;
  if (draft.mode === 'euro') showPaidMode('euro');
  host.dataset.over = draft.over || '';
}

function showPaidMode(mode) {
  const host = document.getElementById('closing');
  host.dataset.mode = mode;
  host.querySelectorAll('[data-action="paid-mode"]').forEach(x => x.classList.toggle('selected', x.dataset.mode === mode));
  host.querySelectorAll('[data-paid-input]').forEach(x => { x.hidden = x.dataset.paidInput !== mode; });
  host.querySelectorAll('[data-label-h]').forEach(x => { x.textContent = mode === 'euro' ? x.dataset.labelE : x.dataset.labelH; });
}

function paidFromInputs(c) {
  const host = document.getElementById('closing');
  if (host.dataset.mode === 'euro') {
    const cents = L.parseAmount(document.getElementById('close-euro').value, 100);
    if (cents === null || !c.wage) return null;
    return L.floorUnit(Math.floor(cents * 60 / c.wage + 0.3), c.unit); // +0,3 min gleicht Cent-Rundung aus
  }
  return L.parseAmount(document.getElementById('close-paid').value, 60);
}

function readClosing(e, m) {
  const b = closingBase(S(), e, m);
  const extra = { note: document.getElementById('close-note')?.value.trim() || '', sign: !!document.getElementById('close-sign')?.checked };
  // Spätere Auszahlung: nichts ausgezahlt, alles aufs Konto, keine gelbe Markierung, keine Ausgleichstage.
  if (e.payLater) return { ...b, ...extra, paid: 0, diff: b.worked, after: b.before + b.worked, need: 0, held: 0, capped: '', allocations: [], credited: false };
  const raw = paidFromInputs(b);
  let paid = raw === null ? null : L.floorUnit(raw, b.unit);
  let capped = '';
  const overOk = document.getElementById('closing').dataset.over === '1';
  if (paid !== null && b.limit !== null && paid > b.limit && overOk) capped = `Grenze bewusst überschritten: ${L.decimalHours(paid - b.limit)} h über ${L.decimalHours(b.limit)} h.`;
  else if (paid !== null && b.limit !== null && paid > b.limit) { paid = b.limit; capped = `Auf die Monatsgrenze von ${L.decimalHours(b.limit)} h begrenzt.`; }
  else if (paid !== null && paid !== raw) capped = `Auf ${L.decimalHours(paid)} h abgerundet (volle Viertelstunden).`;
  if (paid === null) return document.getElementById('closing').dataset.mode === 'euro'
    ? 'Bitte den Betrag in Euro als Zahl eintragen (und einen Stundenlohn hinterlegen).'
    : 'Bitte die ausgezahlten Stunden als Zahl eintragen (z. B. 34,5).';
  // Weniger als gearbeitet: nur ganze Tage auf den Stundenzettel, der Rest aufs Konto (Überstundenblatt).
  const target = paid;
  const pick = paid > 0 && paid < b.worked ? manualPick(b, paid) || L.pickPaidDays(b.list, paid, b.unit, b.eqOf) : null;
  if (pick) paid = pick.minutes;
  let diff = b.worked - paid;
  let need = Math.max(0, -diff);
  // Unter 2 h kann kein Tag erzeugt werden: ohne selbst eingetragenen Tag bleibt der Rest auf dem Konto.
  let held = 0;
  const ownDays = closingAlloc.key === b.key && closingAlloc.items.some(a => a.minutes > 0);
  if (need > 0 && need < L.ALLOC_MIN && !ownDays) {
    held = need;
    paid = b.worked;
    diff = 0;
    need = 0;
  }
  return {
    ...b, paid, target, banked: pick?.bank || [], split: pick?.split || null, dayCount: pick ? pick.keep.length + pick.bank.length : 0, diff, after: b.before + diff, need, held, capped,
    allocations: need ? closingAlloc.items.filter(a => a.date && a.minutes > 0).map(a => ({ date: a.date, minutes: a.minutes })) : [],
    credited: paid === 0 && b.worked > 0,
    note: document.getElementById('close-note')?.value.trim() || '',
    sign: !!document.getElementById('close-sign')?.checked,
  };
}


function renderAllocList(emptyOk = false) {
  const list = document.getElementById('alloc-list');
  if (!list) return;
  if (emptyOk && !closingAlloc.items.length) { list.innerHTML = ''; return; }
  list.innerHTML = closingAlloc.items.map((a, i) => `<div class="field alloc-row">
      <input type="date" data-alloc="${i}" data-alloc-field="date" value="${esc(a.date)}">
      <input inputmode="decimal" class="alloc-hours" data-alloc="${i}" data-alloc-field="minutes" value="${L.formatAmount(a.minutes, 60, 2)}">
      <span class="muted">h</span><button class="del" data-action="alloc-remove" data-index="${i}" aria-label="Tag entfernen">−</button></div>`).join('')
    || '<p class="row-text muted">Keine freien Tage gefunden. Bitte mit „+ Eigener Überstundentag“ eintragen.</p>';
}

function updateClosing(fromAllocInput = false) {
  const host = document.getElementById('closing');
  if (!host) return;
  const e = employerById(host.dataset.employerId);
  const [y, mo] = host.dataset.month.split('-').map(Number);
  const m = { year: y, month: mo };
  const c = readClosing(e, m);
  const set = (id, text, cls = '') => { const el = document.getElementById(id); el.textContent = text; el.className = cls; };
  const section = document.getElementById('alloc-section');
  if (typeof c === 'string') { ['close-amount', 'close-diff', 'close-after'].forEach(id => document.getElementById(id) && set(id, '–')); return; }
  if (e.payLater) { set('close-diff', `+${L.hours(c.diff)}`); set('close-after', L.hours(c.after), c.after < 0 ? 'negative' : ''); return; }
  set('close-amount', `${L.decimalHours(c.paid)} h · ${L.euro(L.closingCents(e, c.list, c, c.wage))}`);
  set('close-diff', c.diff ? `${c.diff > 0 ? '+' : ''}${L.hours(c.diff)} ${c.diff > 0 ? 'aufs Konto' : 'vom Konto'}` : '±0', c.diff < 0 ? 'negative' : '');
  set('close-after', L.hours(c.after), c.after < 0 ? 'negative' : '');
  document.getElementById('close-credit').hidden = !c.credited;
  // Nur der gerade gültige Vorschlag ist hervorgehoben; passt keiner, dann „Eigener Wert“.
  const chips = [...document.querySelectorAll('#closing [data-action="set-paid"].chip')];
  const hit = chips.find(x => Number(x.dataset.min) === (c.target ?? c.paid) + c.held);
  const days = document.getElementById('close-days');
  if (days) { days.innerHTML = bankedInfo(c); days.hidden = !c.banked?.length && !c.split; }
  chips.forEach(x => x.classList.toggle('selected', x === hit));
  const overSel = host.dataset.over === '1' && c.limit !== null && c.paid > c.limit;
  document.querySelector('#closing [data-action="custom-paid"]').classList.toggle('selected', !hit && !overSel);
  const cap = document.getElementById('close-capped');
  cap.textContent = c.capped;
  cap.hidden = !c.capped;
  document.querySelector('#closing .over-hint')?.classList.toggle('selected', overSel);
  cap.classList.toggle('over-ok', overSel);
  section.hidden = !c.need && !c.held;
  if (closingAlloc.key !== c.key) closingAlloc = { key: c.key, need: -1, items: [], edited: false };
  if (c.need && !fromAllocInput && (closingAlloc.need !== c.need) && !closingAlloc.edited) {
    const result = L.allocateCompensation(e, state.entries, y, mo, c.need);
    closingAlloc.items = result.items;
    closingAlloc.error = result.error;
    closingAlloc.need = c.need;
    renderAllocList();
  } else if (c.need && !fromAllocInput && !document.querySelector('#alloc-list .alloc-row')) {
    renderAllocList();
  }
  const sum = closingAlloc.items.reduce((s, a) => s + (a.minutes || 0), 0);
  const small = c.held > 0;
  if (small && closingAlloc.key === c.key && !document.querySelector('#alloc-list .alloc-row') && !closingAlloc.items.length) renderAllocList(true);
  set('alloc-sum', small ? `${L.decimalHours(c.held)} h bleiben auf dem Konto` : `${L.decimalHours(sum)} von ${L.decimalHours(c.need)} h`, sum === c.need || small ? '' : 'warn');
  const msg = document.getElementById('alloc-msg');
  msg.hidden = !(small || (closingAlloc.error === 'days' && !closingAlloc.edited));
  msg.className = 'row-text small warn';
  msg.textContent = small
    ? `Aufzustocken wären nur ${L.decimalHours(c.held)} h, also weniger als 2 Stunden. Dafür wird kein Tag erzeugt: Sie bleiben auf dem Überstundenkonto und werden nicht ausgezahlt. Mit „+ Eigener Überstundentag“ kannst du selbst einen Tag eintragen.`
    : 'Im Monat gibt es nicht genug freie Tage für die Verteilung (2 bis 13 h je Tag). Bitte Tage selbst eintragen oder weniger aufstocken.';
}

function closingData(e, m, c) {
  const d = R.reportData(state, e, m.year, m.month, false);
  if (c.sign && state.settings.signature) {
    d.signature = state.settings.signature;
    d.signEmployee = true;
  } else {
    d.signature = null;
  }
  d.allocations = c.allocations.map(a => ({ ...a, ...L.earlyShift(e, a.date, a.minutes) }));
  d.credited = c.credited;
  const { kept, banked } = L.sheetEntries(d.entries, c);
  d.entries = kept;
  d.bankedDays = banked.filter(x => !x.splitPart).map(x => L.parseDate(x.date).day); // leere Zeilen in der Vorschau orange
  d.payLater = !!e.payLater;
  d.settle = e.payLater ? L.settleInfo(state, e, monthKey(m), c) : null;
  const specials = state.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(monthKey(m)));
  const specialSum = specials.reduce((s, x) => s + x.minutes, 0);
  const { carryIn, history, period } = L.periodHistory(state, e, m, c.key, c.diff); // Verlauf im Jahr bzw. in der Saison
  d.overtime = {
    before: c.before + specialSum, after: c.after, worked: c.worked, paid: c.paid, wageCents: c.wage,
    allocations: c.allocations, credited: c.credited, specials, carryIn, history, period, remark: c.note, banked, settle: L.settleInfo(state, e, monthKey(m), c, false),
    paidCents: L.closingCents(e, c.list, c, c.wage), conv: state.overtime.filter(t => t.employerId === e.id && t.kind === 'wage' && t.date.startsWith(monthKey(m))),
    moves: L.monthMoves(state, e, monthKey(m), c.key),
    date: `${monthKey(m)}-${String(L.daysInMonth(m.year, m.month)).padStart(2, '0')}`,
  };
  return d;
}

const closingPage = () => {
  const host = document.getElementById('closing');
  const [y, mo] = host.dataset.month.split('-').map(Number);
  return { e: employerById(host.dataset.employerId), m: { year: y, month: mo } };
};

async function previewClosing() {
  const { e, m } = closingPage();
  const c = readClosing(e, m);
  if (typeof c === 'string') return toast(c, true);
  const err = checkAllocations(c, m);
  if (err) return toast(err, true);
  const d = closingData(e, m, c);
  const jsPDF = await loadJsPDF();
  // Vorschau: Ausgleichstage blau markiert. Beim Buchen wird ohne Markierung neu erzeugt (mit allen Textänderungen).
  const build = pdfBuilder(jsPDF, { ...d, previewMarks: true });
  const final = pdfBuilder(jsPDF, d);
  const first = build(null);
  const viewer = openViewer({
    title: `Vorschau ${monthTitle(m)}`, blob: first.blob, fileName: R.reportFileName(d, 'pdf'), build, initial: first, presets: state.settings.presetTexts, favorites: e.activities.map(a => a.title), split: splitOf(e, first.main, c.credited),
    action: { label: 'Buchen & senden', onClick: (cur, ov) => { const f = final(ov); finishClosing(e, m, c, d, f.bytes, f.blob, viewer, f.main, cur.bytes); } },
  });
}

/**
 * Buchen & senden: alles ohne Warten buchen, dann sofort das Teilen-Fenster öffnen
 * (iOS erlaubt Teilen nur direkt nach dem Tippen). Das PDF wird danach im Hintergrund gespeichert.
 */
function finishClosing(e, m, c, d, bytes, blob, viewer, main, marked) {
  const version = (c.last?.version || 0) + 1;
  const now = new Date().toISOString();
  const report = {
    id: L.uuid(), employerId: e.id, year: m.year, month: m.month, version, createdAt: now,
    workedMinutes: c.worked, paidMinutes: c.paid, paidCents: L.closingCents(e, c.list, c, c.wage), wageCents: c.wage, before: c.before, after: c.after, note: c.note, signed: !!d.signature,
    specialMinutes: L.monthSpecialMinutes(state, e.id, monthKey(m)), // zum Erkennen späterer Änderungen
    allocations: c.allocations, credited: c.credited, banked: c.banked, split: c.split, mainPages: main, // Seiten des Stundenzettels (fürs Teilen als zwei PDFs)
    fileName: R.reportFileName(d, 'pdf').replace(/\.pdf$/, version > 1 ? `_Version_${version}.pdf` : '.pdf'),
  };
  pdfCache.set(report.id, bytes);
  saveMark(report.id, marked); // Ansicht mit Markierungen (geteilt wird das weiße PDF)
  state.overtime = state.overtime.filter(t => t.reportKey !== c.key);
  if (c.diff) {
    state.overtime.push({
      id: L.uuid(), employerId: e.id, date: d.overtime.date, minutes: c.diff, kind: 'closing', reportKey: c.key, createdAt: now,
      note: `Abrechnung ${monthTitle(m)}${c.note ? ' – ' + c.note : ''}`,
    });
  }
  state.reports.push(report);
  closingAlloc = { key: '', need: -1, items: [], edited: false };
  closingDrafts.delete(`${e.id}:${monthKey(m)}`);
  viewMonth = m;
  viewer.setShare(blob, report.fileName, `${monthTitle(m)} · abgerechnet`, bytes);
  shareFile(blob, report.fileName, pdfParts(bytes, splitOf(e, main, c.credited), report.fileName)).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); }).finally(() => offerBackup(CTX)); // danach: sichern anbieten
  commit(`Abrechnung ${monthTitle(m)}`);
  go(`#/a/${e.id}`);
  store.set(`pdf:${report.id}`, bytes).catch(err => toast('Das PDF konnte nicht im Archiv gespeichert werden: ' + err.message, true));
}

/** Jahresabschluss: Vorschau (Texte änderbar), „Abschließen & senden“ archiviert das PDF als neue Version. */
async function previewYearClosing(e, year) {
  const d = R.reportData(state, e, year, 12, true);
  const build = pdfBuilder(await loadJsPDF(), d);
  const first = build(null);
  const viewer = openViewer({
    title: `${L.yearWord(e)}abschluss ${L.period(e, year).label}`, blob: first.blob, fileName: R.reportFileName(d, 'pdf'), build, initial: first, presets: state.settings.presetTexts, favorites: e.activities.map(a => a.title),
    action: {
      label: 'Abschließen & senden',
      onClick: cur => {
        const version = (L.reportsFor(state.reports, e.id, year, 0).at(-1)?.version || 0) + 1;
        const report = { id: L.uuid(), employerId: e.id, year, month: 0, yearly: true, version, createdAt: new Date().toISOString(),
          fileName: R.reportFileName(d, 'pdf').replace(/\.pdf$/, version > 1 ? `_Version_${version}.pdf` : '.pdf') };
        pdfCache.set(report.id, cur.bytes);
        state.reports.push(report);
        viewer.setShare(cur.blob, report.fileName, `${L.yearWord(e)}abschluss ${L.period(e, year).label} · erstellt`);
        shareFile(cur.blob, report.fileName).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); }).finally(() => offerBackup(CTX));
        viewYear = L.viewYearOf(e, year);
        commit(`${L.yearWord(e)}abschluss ${L.period(e, year).label}`);
        render();
        store.set(`pdf:${report.id}`, cur.bytes).catch(err => toast('Das PDF konnte nicht im Archiv gespeichert werden: ' + err.message, true));
      },
    },
  });
}

// ---------- Sonderleistungen ----------

function openArchived(id) {
  const report = state.reports.find(r => r.id === id);
  const bytes = pdfCache.get(id);
  if (!report || !bytes) return toast('Dieses PDF ist auf diesem Gerät nicht vorhanden.', true);
  const blob = new Blob([bytes], { type: 'application/pdf' }), mk = markCache.get(id);
  openViewer({ title: `${reportTitle(report, employerById(report.employerId))} · Version ${report.version}`, blob, fileName: report.fileName, initial: { blob, bytes, texts: [], geom: null }, split: splitOf(employerById(report.employerId), report.mainPages, report.credited), show: mk && new Blob([mk], { type: 'application/pdf' }) });
}

// ---------- Tabellen ----------

// ---------- Einstellungen eines Arbeitgebers ----------

// ---------- App-Einstellungen ----------

// ---------- Navigation ----------

function route() {
  return location.hash.replace(/^#\/?/, '').split('#')[0].split('/').filter(Boolean).map(decodeURIComponent);
}

function render() {
  endTyping();
  L.syncWageConversions(state); // neuer Stundenlohn: Überstundenkonto wertgleich umrechnen
  const [page, id, sub, arg] = route();
  let html;
  const e = page === 'a' ? employerById(id) : null;
  if (page === 'a' && !e) html = header({ back: { href: '#/', label: 'Übersicht' }, title: 'Nicht gefunden' }) + '<p class="muted">Diesen Arbeitgeber gibt es nicht mehr.</p>';
  else if (e && sub === 'einstellungen') html = viewEmployerSettings(S(), e);
  else if (e && sub === 'monat' && /^\d{4}-\d{2}$/.test(arg || '')) {
    const [y, m] = arg.split('-').map(Number);
    viewMonth = { year: y, month: m };
    html = viewMonthTable(S(), e, viewMonth, route()[4] === 'abschluss');
  } else if (e && sub === 'abschluss' && /^\d{4}-\d{2}$/.test(arg || '')) {
    const [y, m] = arg.split('-').map(Number);
    html = viewClosing(S(), e, { year: y, month: m });
  } else if (e && sub === 'sonderleistungen') html = specialsView(S(), e, header);
  else if (e && sub === 'jahr' && /^\d{4}$/.test(arg || '')) {
    viewYear = L.viewYearOf(e, Number(arg));
    html = viewYearTable(S(), e, Number(arg));
  } else if (e && /^(events?|alle)$/.test(sub)) html = eventPage(S(), e, sub, arg);
  else if (e) html = viewEmployer(e);
  else if (page === 'einstellungen') html = viewSettings(S());
  else if (page === 'auswertung' && /^\d{4}$/.test(id || '')) html = viewYearReport(S(), Number(id));
  else html = viewHome();
  main.innerHTML = html;
  wireRunStart(CTX, toast);
  restoreClosingDraft();
  updateClosing();
}

/** Arbeitgeber der aktuellen Seite (für Aktionen ohne eigenes data-id). */
const pageEmployer = () => { const [page, id] = route(); return page === 'a' ? employerById(id) : null; };

// ---------- Fenster, Meldungen ----------

function applyTheme() {
  const key = THEMES[state.settings.accent] ? state.settings.accent : 'blue';
  const t = THEMES[key];
  const root = document.documentElement;
  root.style.setProperty('--accent', t.accent);
  root.style.setProperty('--accent-light', t.light);
  if (state.settings.appearance === 'light' || state.settings.appearance === 'dark') root.dataset.appearance = state.settings.appearance;
  else delete root.dataset.appearance;
  document.querySelector('link[rel="apple-touch-icon"]').href = `icons/icon-${key}-180.png`;
}

// ---------- Dateien teilen und Vorschau ----------

/** Teilen-Fenster (iPhone) oder Download. Ohne vorheriges await, damit iOS das Teilen erlaubt. */
async function openReport(e, scope, kind, period) {
  const yearly = scope === 'year';
  const year = yearly ? (period?.year ?? L.viewKey(e, viewYear)) : (period?.year ?? viewMonth.year);
  const month = yearly ? 12 : (period?.month ?? viewMonth.month);
  const data = R.reportData(state, e, year, month, yearly);
  const title = yearly ? L.period(e, year).name : monthTitle({ year, month });
  // Abgerechneter Monat: das archivierte Abrechnungs-PDF zeigen (mit Überstundenblatt auf Seite 2)
  const done = !yearly && kind === 'pdf' && L.reportsFor(state.reports, e.id, year, month).at(-1);
  if (done && pdfCache.has(done.id)) return openArchived(done.id);
  try {
    if (kind === 'pdf') {
      if (!yearly && !done) previewOvertime(state, e, { year, month }, data); // Zwischenstand-Überstundenblatt
      const jsPDF = await loadJsPDF();
      const build = pdfBuilder(jsPDF, { ...data, previewMarks: true }), final = pdfBuilder(jsPDF, data); // ansehen markiert, teilen weiß
      const first = build(null);
      openViewer({ title, blob: first.blob, fileName: R.reportFileName(data, 'pdf'), build, final, initial: first, presets: state.settings.presetTexts, favorites: e.activities.map(a => a.title), split: !yearly && splitOf(e, first.main) });
    } else {
      openViewer({ title: `${title} · Excel`, blob: new Blob([X.reportXlsx(data)], { type: X.XLSX_MIME }), fileName: R.reportFileName(data, 'xlsx'), sheets: X.reportSheets(data) });
    }
  } catch (err) {
    toast('Erstellen fehlgeschlagen: ' + err.message, true);
  }
}

// ---------- Sicherung und Wiederherstellung ----------

async function backup() {
  const now = new Date();
  const files = state.reports.filter(r => pdfCache.has(r.id))
    .map(r => ({ reportId: r.id, name: r.fileName, base64: L.bytesToBase64(pdfCache.get(r.id)) }));
  const json = JSON.stringify(L.makeBackup(state, now, files), null, 2);
  try {
    await shareFile(new Blob([json], { type: 'application/json' }), L.BACKUP_FILE_NAME);
    state.meta.lastBackupAt = now.toISOString();
    await saveNow();
    render();
    toast('Sicherung erstellt');
  } catch (err) {
    if (err.name !== 'AbortError') toast('Sicherung fehlgeschlagen: ' + err.message, true);
  }
}

async function replaceState(data, meta) {
  // Den jetzigen Stand zuerst aufbewahren; klappt das nicht, wird nichts ersetzt.
  const previous = { savedAt: new Date().toISOString(), data: L.backupData(state), meta: { ...state.meta } };
  await store.set('beforeRestore', previous);
  const next = L.normalizeState({ ...data, meta });
  await store.set('state', next);
  undoInfo = previous;
  undoStack.push({ label: 'Wiederherstellung', snap: stableSnap });
  state = next;
  stableSnap = dataSnap();
  applyTheme();
}

async function handleRestoreFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  let backupFile;
  try {
    backupFile = L.parseBackup(await file.text());
  } catch (err) {
    toast(err.message, true);
    return;
  }
  const n = backupFile.data.employers.length;
  const m = backupFile.data.entries.length;
  openSheet({
    title: 'Wiederherstellen', submitLabel: 'Ersetzen', danger: true,
    body: `<div class="card"><p class="row-text">Sicherung vom <b>${esc(fmtDateTime(backupFile.createdAt))}</b> mit ${n} Arbeitgeber${n === 1 ? '' : 'n'} und ${m} Einträge${m === 1 ? '' : 'n'}.</p>
      <p class="row-text">Die Daten auf diesem iPhone werden dadurch ersetzt. Der jetzige Stand wird vorher aufbewahrt und lässt sich in den Einstellungen zurückholen.</p></div>`,
    onSubmit: async () => {
      try {
        for (const f of backupFile.files) {
          const bytes = L.base64ToBytes(f.base64);
          await store.set(`pdf:${f.reportId}`, bytes);
          pdfCache.set(f.reportId, bytes);
        }
        await replaceState(backupFile.data, { changedAt: backupFile.createdAt, lastBackupAt: backupFile.createdAt });
      } catch (err) {
        return 'Wiederherstellen fehlgeschlagen, deine Daten sind unverändert: ' + err.message;
      }
      go('#/');
      render();
      toast('Daten wiederhergestellt');
    },
  });
}

// ---------- Unterschrift ----------

/** Bild verkleinern, Ränder abschneiden, hellen Hintergrund durchsichtig machen. */
async function handleSignatureFile(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    state.settings.signature = await processSignature(file);
  } catch (err) {
    toast(err.message, true);
    return;
  }
  commit('Unterschrift hochgeladen');
  render();
  toast('Unterschrift gespeichert');
}

// ---------- Einträge ----------

function noteSuggestions(emp) {
  // Standard-Tätigkeiten immer (zuerst, mit Stern); auf Wunsch die letzten N anderen
  const std = emp.activities.map(a => a.title).filter(Boolean);
  const recent = emp.suggestRecent === false ? [] : [...new Set(state.entries.filter(e => e.employerId === emp.id && e.note?.trim())
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start)).map(e => e.note.trim()))].filter(n => !std.includes(n)).slice(0, Number(emp.suggestCount) || 10);
  return [...std.map(t => ({ t, std: true })), ...recent.map(t => ({ t }))];
}

/** Eintrag anlegen, bearbeiten oder nach „Gehen“ bestätigen. */
function entrySheet(existing, stamp, preset = {}) {
  const emp0 = employerById(existing?.employerId || stamp?.employerId || preset.employerId) || activeEmployers()[0];
  const v = existing ? { ...existing }
    : stamp ? { employerId: emp0.id, date: L.dateKey(stamp.rawStart), start: L.roundTime(L.timeOfDate(stamp.rawStart), emp0), end: L.roundTime(L.timeOfDate(stamp.rawEnd), emp0), breakMinutes: 0, note: '', route: null }
    : { employerId: emp0.id, date: preset.date || L.dateKey(new Date()), start: preset.start ?? (emp0.defaultStart || ''), end: preset.end || '', breakMinutes: 0, note: '', route: null };
  if (!existing) v.eventId = stamp?.eventId || preset.eventId;
  const employers = state.employers.filter(e => !e.archived || e.id === v.employerId);
  const route = v.route || { from: 'Zuhause', stops: [], roundTrip: true, kmTenths: 0 };
  const suggestions = noteSuggestions(emp0);

  let body = `<div class="card">
      <label class="field"><span>Arbeitgeber</span><select name="employerId">${employers.map(e => `<option value="${e.id}" ${e.id === v.employerId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Datum</span><input type="date" name="date" value="${esc(v.date)}"></label></div>${eventField(state, emp0, v)}`;
  if (stamp) {
    body += longRunNote(stamp.rawStart, stamp.rawEnd) + `<p class="card-foot">Gestempelt ${L.timeOfDate(stamp.rawStart)}–${L.timeOfDate(stamp.rawEnd)}, auf Viertelstunden gerundet. Mit −15 / +15 oder direkt in der Uhrzeit korrigieren.</p>`;
  } else if (existing?.rawStart) {
    body += `<p class="card-foot">Ursprünglich gestempelt ${L.timeOfDate(new Date(existing.rawStart))}–${existing.rawEnd ? L.timeOfDate(new Date(existing.rawEnd)) : '?'}.</p>`;
  }
  body += `<h2 class="card-title">Arbeitszeit</h2><div class="card">
      ${timeRow('start', 'Beginn', v.start, L.unit(emp0))}${timeRow('end', 'Ende', v.end, L.unit(emp0))}
      <label class="field"><span>Pause (Minuten)</span><input name="breakMinutes" inputmode="numeric" value="${v.breakMinutes || 0}"></label>
      <div class="chips small">${[0, 15, 30, 45, 60].map(m => `<button type="button" class="chip plain" data-pause="${m}">${m} min</button>`).join('')}</div>
      <div class="row"><span>Arbeitszeit</span><b id="sheet-duration">–</b></div>
      <div class="row" id="sheet-pay-row" hidden><span>Verdienst</span><b id="sheet-pay">–</b></div>${emp0.docOnly ? '' : ownWageField(v)}</div>
    <h2 class="card-title">Bemerkung</h2><div class="card">
      <input name="note" class="note-input" placeholder="Was hast du gemacht?" value="${esc(v.note)}" autocomplete="off">
      ${suggestions.length ? `<div class="chips small">${suggestions.map(s => `<button type="button" class="chip plain${s.std ? ' std' : ''}" data-note="${esc(s.t)}">${s.std ? '<span class="star">★</span>' : ''}${esc(s.t)}</button>`).join('')}</div>` : ''}</div>
    <div data-travel ${emp0.travelEnabled ? '' : 'hidden'}>
      <h2 class="card-title">Fahrt</h2>${routeFields(route, state.settings)}</div>
    ${markField(v, emp0)}${existing ? '<button type="button" class="btn danger-text" data-sheet-delete>Eintrag löschen</button>' : ''}`;

  const form = openSheet({
    title: existing ? 'Eintrag bearbeiten' : stamp || preset.end ? 'Gehen bestätigen' : 'Neuer Eintrag',
    submitLabel: 'Sichern',
    body,
    onSubmit: f => {
      const el = f.elements;
      const employerId = el.employerId.value;
      const emp = employerById(employerId);
      const date = el.date.value;
      const start = el.start.value;
      const end = el.end.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Bitte ein Datum wählen.';
      if (L.timeToMinutes(start) === null || L.timeToMinutes(end) === null) return 'Bitte Beginn und Ende eintragen.';
      const breakText = el.breakMinutes.value.trim();
      const breakMinutes = breakText === '' ? 0 : Number(breakText);
      if (!Number.isInteger(breakMinutes) || breakMinutes < 0) return 'Bitte die Pause in ganzen Minuten eintragen.';
      if (breakMinutes >= L.entryMinutes({ start, end })) return 'Die Pause ist so lang wie die Arbeitszeit oder länger.';
      const long = longCheck(f, L.entryMinutes({ start, end }) - breakMinutes);
      if (long) return long;
      const wageCents = ownWageOf(el);
      if (wageCents === null) return 'Bitte den anderen Stundenlohn als Betrag eintragen (z. B. 20,00) oder leer lassen.';
      const note = el.note.value.trim(), eventId = eventOf(emp, el);
      if (eventId === '') return 'Bitte zuerst ein Event anlegen und wählen.';
      if (!note && !confirm('Ohne Bemerkung buchen?\n\nDu hast nicht eingetragen, was du gemacht hast.')) { el.note.focus(); return 'Trag eine Bemerkung ein – oder tippe „Sichern“ und bestätige „OK“.'; }
      let newRoute = null;
      if (emp.travelEnabled) {
        const kmTenths = L.parseAmount(el.km.value, 10);
        if (kmTenths === null) return 'Bitte die Kilometer prüfen (z. B. 42,6).';
        const stops = el.stops.value.split('\n').map(s => s.trim()).filter(Boolean);
        if (kmTenths > 0 || stops.length) newRoute = { from: el.from.value.trim() || 'Zuhause', stops, roundTrip: el.roundTrip.checked, kmTenths, manual: true, points: routePoints(f), line: routeLine(f) };
      } else if (existing?.route) {
        newRoute = existing.route; // Fahrtdaten bleiben erhalten, auch wenn Fahrtkosten später ausgeschaltet wurden
      }
      const now = new Date().toISOString();
      const fields = { employerId, date, start, end, breakMinutes, note, route: newRoute, wageCents, marked: !!el.marked?.checked, ...(eventId !== null ? { eventId } : {}) };
      if (existing) {
        const target = state.entries.find(x => x.id === existing.id);
        const before = { employerId: target.employerId, date: target.date, start: target.start, end: target.end, breakMinutes: target.breakMinutes, note: target.note, route: target.route, wageCents: target.wageCents || 0 };
        target.history = [...(target.history || []), { at: now, before }];
        Object.assign(target, fields, { updatedAt: now });
        commit('Eintrag geändert');
      } else {
        const entry = { ...L.DEFAULT_ENTRY, id: L.uuid(), createdAt: now, updatedAt: now, ...fields, history: [] };
        if (stamp) {
          Object.assign(entry, { rawStart: stamp.rawStart.toISOString(), rawEnd: stamp.rawEnd.toISOString(), roundedStart: v.start, roundedEnd: v.end });
          state.running = state.running.filter(x => x.employerId !== stamp.employerId);
        }
        state.entries.push(entry);
        commit(stamp ? 'Gehen gestempelt' : 'Eintrag angelegt');
      }
      render();
    },
  });

  const updateDuration = () => {
    const el = form.elements;
    const start = el.start.value, end = el.end.value;
    const out = form.querySelector('#sheet-duration');
    if (L.timeToMinutes(start) === null || L.timeToMinutes(end) === null) { out.textContent = '–'; form.querySelector('#sheet-pay-row').hidden = true; return; }
    const minutes = L.entryMinutes({ start, end, breakMinutes: Number(el.breakMinutes.value) || 0 });
    out.textContent = `${L.decimalHours(minutes)} h${L.timeToMinutes(end) <= L.timeToMinutes(start) ? ' (über Mitternacht)' : ''}`;
    // Verdienst = Stunden × Stundenlohn des Monats
    const [y, mo] = (el.date.value || L.dateKey(new Date())).split('-').map(Number);
    const wage = ownWageOf(el) || L.settingsFor(employerById(el.employerId?.value) || emp0, y, mo)?.hourlyWageCents || 0;
    form.querySelector('#sheet-pay-row').hidden = !wage;
    form.querySelector('#sheet-pay').innerHTML = `${L.euro(Math.round(minutes * wage / 60))} <small class="muted">(${L.euro(wage)}/h)</small>`;
  };
  updateDuration();
  wireTimePickers(form);
  wireRoute(form, state.settings);
  form.addEventListener('tpchange', updateDuration);
  form.addEventListener('input', updateDuration);
  form.addEventListener('change', ev => {
    if (ev.target.name === 'employerId') form.querySelector('[data-travel]').hidden = !employerById(ev.target.value)?.travelEnabled;
  });
  form.addEventListener('click', ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.shift) {
      const input = form.elements[b.dataset.shift];
      const m = L.timeToMinutes(input.value) ?? L.timeToMinutes(L.roundTime(L.timeOfDate(new Date())));
      setTimePicker(form, b.dataset.shift, L.minutesToTime(m + Number(b.dataset.by)));
    } else if (b.dataset.pause !== undefined) {
      form.elements.breakMinutes.value = b.dataset.pause;
      updateDuration();
    } else if (b.dataset.note !== undefined) {
      form.elements.note.value = b.dataset.note;
    } else if ('sheetDelete' in b.dataset) {
      if (!confirm(`Eintrag vom ${fmtDate(existing.date)} löschen?`)) return;
      state.entries = state.entries.filter(x => x.id !== existing.id);
      commit('Eintrag gelöscht');
      document.getElementById('sheet').close();
      render();
    }
  });
}

// ---------- Werte ab Monat ----------

// ---------- Überstunden ----------

function addActivity(host) {
  const input = document.getElementById('new-activity');
  const title = input.value.trim();
  if (!title) return;
  employerById(host.dataset.employer).activities.push({ id: L.uuid(), title, createdAt: new Date().toISOString() });
  commit(`Tätigkeit „${title}“`);
  render();
  document.getElementById('new-activity')?.focus();
}

// ---------- Aktionen ----------

const hostEmployer = b => employerById(b.closest('[data-employer]')?.dataset.employer) || pageEmployer();

const actions = {
  ...pickActions(CTX, closingBase),
  ...eventActions(CTX),
  'undo': () => undo(),
  'set-paid': b => {
    const { e, m } = closingPage();
    document.getElementById('closing').dataset.over = '';
    const min = Number(b.dataset.min);
    document.getElementById('close-paid').value = L.formatAmount(min, 60, 2);
    document.getElementById('close-euro').value = L.formatAmount(L.payCents(min, closingBase(S(), e, m).wage), 100, 2);
    updateClosing();
    saveClosingDraft();
  },
  'paid-mode': b => {
    const { e, m } = closingPage();
    const wage = closingBase(S(), e, m).wage;
    if (b.dataset.mode === 'euro') {
      const min = L.parseAmount(document.getElementById('close-paid').value, 60);
      if (min !== null) document.getElementById('close-euro').value = L.formatAmount(L.payCents(min, wage), 100, 2);
    } else {
      const min = paidFromInputs({ wage });
      if (min !== null) document.getElementById('close-paid').value = L.formatAmount(min, 60, 2);
    }
    showPaidMode(b.dataset.mode);
    updateClosing();
    saveClosingDraft();
  },
  'pay-over-limit': b => {
    const { e, m } = closingPage();
    const base = closingBase(S(), e, m);
    const min = Number(b.dataset.min);
    if (!confirm(`Wirklich alle ${L.decimalHours(min)} h (${L.euro(L.payCents(min, base.wage))}) auszahlen?\n\nDas sind ${L.decimalHours(min - base.limit)} h mehr als deine Monatsgrenze von ${L.decimalHours(base.limit)} h.`)) return;
    document.getElementById('closing').dataset.over = '1';
    actions['set-paid']({ dataset: { min } });
    document.getElementById('closing').dataset.over = '1';
    updateClosing();
    saveClosingDraft();
  },
  'custom-paid': () => {
    const { e, m } = closingPage();
    document.getElementById('closing').dataset.over = '';
    customPaidSheet(closingBase(S(), e, m), (mode, value) => {
      document.getElementById(mode === 'euro' ? 'close-euro' : 'close-paid').value = value;
      showPaidMode(mode);
      updateClosing();
      saveClosingDraft();
    });
  },
  'alloc-regen': () => { closingAlloc.edited = false; closingAlloc.need = -1; updateClosing(); },
  'alloc-add': () => {
    const { e, m } = closingPage();
    const c = readClosing(e, m);
    if (typeof c === 'string') return;
    if (closingAlloc.key !== c.key) closingAlloc = { key: c.key, need: -1, items: [], edited: true };
    allocSheet(e, m, c.list, closingAlloc.items, (c.held || c.need) - closingAlloc.items.reduce((s, a) => s + (a.minutes || 0), 0), it => {
      closingAlloc.items.push(it);
      closingAlloc.edited = true;
      renderAllocList();
      updateClosing(true);
    });
  },
  'alloc-remove': b => { closingAlloc.items.splice(Number(b.dataset.index), 1); closingAlloc.edited = true; renderAllocList(); updateClosing(true); },
  'preset-add': () => openSheet({
    title: 'Standardtext', submitLabel: 'Hinzufügen',
    body: `<div class="card"><label class="field"><span>Text</span><input name="t" placeholder="z. B. TL Brilon" autocomplete="off"></label></div>
      <p class="card-foot">Erscheint beim Bearbeiten eines PDFs in der Auswahl.</p>`,
    onSubmit: f => {
      const t = f.elements.t.value.trim();
      if (!t) return 'Bitte einen Text eingeben.';
      if (!state.settings.presetTexts.includes(t)) state.settings.presetTexts.push(t);
      commit(`Standardtext „${t}“ hinzugefügt`);
      render();
    },
  }),
  'preset-del': b => {
    const t = state.settings.presetTexts[Number(b.dataset.index)];
    state.settings.presetTexts = state.settings.presetTexts.filter(x => x !== t);
    commit(`Standardtext „${t}“ gelöscht`);
    render();
  },
  'year-close': b => {
    if (b.dataset.closed && !confirm(`Der Jahresabschluss ${b.dataset.year} ist schon erstellt.\n\nNochmal erstellen? Es entsteht eine neue Version, die alte bleibt im Archiv.`)) return;
    previewYearClosing(employerById(b.dataset.id), Number(b.dataset.year));
  },
  'calendar-reminder': b => {
    const e = employerById(b.dataset.id);
    shareFile(new Blob([reminderIcs(e)], { type: 'text/calendar' }), L.safeFileName(`WorkDesk Erinnerung ${e.name}`) + '.ics')
      .catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); });
  },
  'start-closing': b => {
    if (b.dataset.closed && !confirm(`${b.dataset.title} ist schon abgerechnet.\n\nNochmal abrechnen? Es entsteht eine neue Version, die alte bleibt im Archiv, und die Überstunden werden neu gebucht.`)) return;
    go(b.getAttribute('href'));
  },
  'payment-new': b => paymentSheet(CTX, employerById(b.dataset.id)),
  money: b => moneySheet(CTX, employerById(b.dataset.id), b.dataset.kind, b.dataset.mid),
  'payment-del': b => {
    const t = state.overtime.find(x => x.id === b.dataset.id);
    if (!t || !confirm(`Zahlung vom ${fmtDate(t.date)} über ${L.euro(t.amountCents || 0)} löschen? Die Stunden kommen wieder aufs Konto.`)) return;
    state.overtime = state.overtime.filter(x => x.id !== t.id);
    commit(`Zahlung vom ${fmtDate(t.date)} gelöscht`);
    render();
  },
  'del-special': b => {
    const x = state.specials.find(s => s.id === b.dataset.id);
    if (!x || !confirm(`„${x.description}“ löschen? Die Verrechnung mit dem Überstundenkonto wird zurückgenommen.`)) return;
    state.specials = state.specials.filter(s => s.id !== x.id);
    state.overtime = state.overtime.filter(t => t.specialId !== x.id);
    commit(`Sonderleistung „${x.description}“ gelöscht`);
    render();
  },
  'new-special': b => specialSheet(CTX, employerById(b.dataset.id), null, b.dataset.date),
  'edit-special': b => { const x = state.specials.find(s => s.id === b.dataset.id); specialSheet(CTX, employerById(x.employerId), x); },
  'closing-preview': () => previewClosing(),
  'open-report': b => openArchived(b.dataset.id),
  'month-prev': () => { viewMonth = shiftMonth(viewMonth, -1); render(); },
  'month-next': () => { viewMonth = shiftMonth(viewMonth, 1); render(); },
  'year-prev': () => { viewYear -= 1; render(); },
  'year-next': () => { viewYear += 1; render(); },
  'stamp-in': b => {
    const emp = employerById(b.dataset.id);
    // schon woanders eingestempelt: kurz nachfragen (gleichzeitig ist erlaubt)
    const others = state.running.filter(x => x.employerId !== emp.id && employerById(x.employerId));
    if (others.length && !confirm(`Achtung: Du bist schon bei ${others.map(x => `${employerById(x.employerId).name} (seit ${L.timeOfDate(new Date(x.rawStart))})`).join(' und ')} eingestempelt.\n\nTrotzdem zusätzlich bei ${emp.name} einstempeln?`)) return;
    state.running = [...state.running.filter(x => x.employerId !== emp.id), { employerId: emp.id, rawStart: new Date().toISOString(), eventId: document.getElementById('stamp-event')?.value }];
    commit('Kommen gestempelt');
    render();
    toast(`Kommen ${L.timeOfDate(new Date())} · ${emp.name}`);
  },
  'quick-out': b => { const e = employerById(b.dataset.id); entrySheet(null, null, { employerId: e.id, start: e.defaultStart, end: L.roundTime(L.timeOfDate(new Date()), e) }); },
  'stamp-out': () => { const r = L.runFor(state, pageEmployer()?.id); if (r) entrySheet(null, { employerId: r.employerId, rawStart: new Date(r.rawStart), rawEnd: new Date(), eventId: r.eventId }); },
  'stamp-cancel': () => {
    if (!confirm('Das laufende Stempeln verwerfen?')) return;
    state.running = state.running.filter(x => x.employerId !== pageEmployer()?.id);
    commit('Stempeln verworfen');
    render();
  },
  'new-entry': b => entrySheet(null, null, { employerId: b.dataset.id, date: b.dataset.date, eventId: b.dataset.event }),
  'edit-entry': b => entrySheet(state.entries.find(e => e.id === b.dataset.id), null),
  'toggle-select-mode': () => { selectMode = !selectMode; selected.clear(); render(); },
  'toggle-select': b => { const id = b.dataset.id; if (selected.has(id)) selected.delete(id); else selected.add(id); render(); },
  'delete-selected': () => {
    const n = selected.size;
    if (!n || !confirm(`${n} Eintr${n === 1 ? 'ag' : 'äge'} löschen?`)) return;
    state.entries = state.entries.filter(e => !selected.has(e.id));
    selected.clear();
    selectMode = false;
    commit(`${n} Eintr${n === 1 ? 'ag' : 'äge'} gelöscht`);
    render();
  },
  'report': b => {
    const e = pageEmployer();
    const period = b.dataset.month ? { year: Number(b.dataset.month.slice(0, 4)), month: Number(b.dataset.month.slice(5)) }
      : b.dataset.year ? { year: Number(b.dataset.year) } : null;
    openReport(e, b.dataset.scope, b.dataset.kind, period);
  },
  'preview-template': b => previewTemplate(state, b.dataset.template, b.dataset.name),
  'edit-template': b => templateSheet(CTX, b.dataset.template),
  'new-employer': () => openSheet({
    title: 'Neuer Arbeitgeber', submitLabel: 'Anlegen',
    body: `<div class="card"><label class="field"><span>Name</span><input name="name" autocomplete="off" placeholder="z. B. Muster GmbH"></label></div>`,
    onSubmit: form => {
      const name = form.elements.name.value.trim();
      if (!name) return 'Bitte einen Namen eingeben.';
      const e = L.newEmployer(name);
      state.employers.push(e);
      commit(`Arbeitgeber „${name}“ angelegt`);
      go(`#/a/${e.id}/einstellungen`);
    },
  }),
  'new-month': b => monthSheet(CTX, hostEmployer(b), null),
  'edit-month': b => {
    const e = hostEmployer(b);
    const [y, m] = b.dataset.key.split('-').map(Number);
    monthSheet(CTX, e, e.monthSettings.find(s => s.year === y && s.month === m));
  },
  'add-activity': b => addActivity(b.closest('[data-employer]')),
  'del-activity': b => {
    const e = hostEmployer(b);
    e.activities = e.activities.filter(a => a.id !== b.dataset.act);
    commit('Tätigkeit entfernt');
    render();
  },
  'ot-opening': b => overtimeSheet(CTX, hostEmployer(b), 'opening'),
  'ot-correct': b => overtimeSheet(CTX, hostEmployer(b), 'correct'),
  'ot-set': b => overtimeSheet(CTX, hostEmployer(b), 'set'),
  'year-notes': b => yearNotesSheet(CTX, employerById(b.dataset.id), Number(b.dataset.year)),
  'ack-wage': b => { const e = employerById(b.dataset.id); e.wageSeen = [...(e.wageSeen || []), b.dataset.key]; commit('Hinweis gelesen'); render(); },
  'del-ot': b => {
    if (!confirm('Diese Korrektur entfernen?')) return;
    state.overtime = state.overtime.filter(t => t.id !== b.dataset.id);
    commit('Überstunden-Korrektur entfernt');
    render();
  },
  'wipe-data': async b => { if (await wipe(CTX, b.dataset.id || null)) { toast('Werte gelöscht'); render(); } },
  'delete-employer': async b => { if (await wipe(CTX, b.dataset.id, true)) { go('#/'); toast('Arbeitgeber gelöscht'); render(); } },
  'toggle-archive': b => {
    const e = hostEmployer(b);
    e.archived = !e.archived;
    commit(e.archived ? 'Archiviert' : 'Wieder aktiviert');
    go(e.archived ? '#/' : `#/a/${e.id}`);
    render();
  },
  'examples-load': () => {
    const emp = state.employers.find(e => /sauerwald/i.test(e.name)) || activeEmployers()[0];
    if (!emp) return toast('Kein Arbeitgeber vorhanden.', true);
    const { entries, monthSetting } = L.exampleData(emp);
    state.entries.push(...entries);
    if (!L.settingsFor(emp, 2026, 10)) emp.monthSettings.push(monthSetting);
    viewMonth = { year: 2026, month: 12 };
    viewYear = 2026;
    commit('Beispieldaten geladen');
    go(`#/a/${emp.id}`);
    toast(`${entries.length} Beispiel-Einträge bei ${emp.name}`);
  },
  'examples-remove': () => {
    if (!confirm('Alle Beispiel-Einträge entfernen? Deine eigenen Einträge bleiben.')) return;
    state.entries = state.entries.filter(e => !e.example);
    state.employers.forEach(e => { e.monthSettings = e.monthSettings.filter(s => !s.example); });
    commit('Beispieldaten entfernt');
    render();
  },
  'backup': () => backup(),
  'check-update': async () => {
    toast('Suche nach Update …');
    await saveNow();
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
      for (const key of await caches.keys()) await caches.delete(key);
    } catch { /* ohne Offline-Speicher einfach neu laden */ }
    location.reload();
  },
  'logo-remove': b => { delete hostEmployer(b).logo; commit('Logo entfernt'); render(); },
  'sig-remove': () => {
    if (!confirm('Unterschrift entfernen?')) return;
    state.settings.signature = null;
    commit('Unterschrift entfernt');
    render();
  },
  'theme': b => { state.settings.accent = b.dataset.theme; commit('Farbe'); applyTheme(); render(); },
  'appearance': b => { state.settings.appearance = b.dataset.value; commit('Erscheinungsbild'); applyTheme(); render(); },
  'undo-restore': () => {
    const info = undoInfo;
    openSheet({
      title: 'Zurückholen', submitLabel: 'Zurückholen', danger: true,
      body: `<div class="card"><p class="row-text">Die Daten vom ${esc(fmtDateTime(info.savedAt))} ersetzen den jetzigen Stand. Der jetzige Stand wird wiederum aufbewahrt.</p></div>`,
      onSubmit: async () => {
        try { await replaceState(info.data, info.meta); } catch (err) { return 'Fehlgeschlagen: ' + err.message; }
        render();
        toast('Früheren Stand zurückgeholt');
      },
    });
  },
};

document.addEventListener('click', ev => {
  // Links innerhalb der App über die Navigation, damit Zurückwischen und „‹ Zurück“ dasselbe tun
  const a = ev.target.closest('a[href^="#"]');
  if (a && !a.dataset.action && !a.closest('#sheet, #viewer')) { ev.preventDefault(); go(a.getAttribute('href')); return; }
  const b = ev.target.closest('[data-action]');
  if (!b || b.closest('#sheet') || b.closest('#viewer')) return;
  ev.preventDefault();
  actions[b.dataset.action]?.(b);
});

document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.closest('#sheet')) return;
  if (t.dataset.alloc !== undefined) {
    const item = closingAlloc.items[Number(t.dataset.alloc)];
    if (t.dataset.allocField === 'date') item.date = t.value;
    else item.minutes = L.parseAmount(t.value, 60) ?? 0;
    closingAlloc.edited = true;
    updateClosing(true);
    return;
  }
  if (t.closest('#closing')) { updateClosing(); saveClosingDraft(); return; }
  const host = t.closest('[data-employer]');
  if (host && t.dataset.field && t.type !== 'checkbox' && t.tagName !== 'SELECT') {
    startTyping(t.dataset.label || 'Eingabe');
    employerById(host.dataset.employer)[t.dataset.field] = t.value;
    changed();
  } else if (t.dataset.setting) {
    startTyping(t.dataset.label || 'Einstellung');
    state.settings[t.dataset.setting] = t.value;
    changed();
  }
});

document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.closest('#sheet')) return;
  const host = t.closest('[data-employer]');
  if (t.id === 'restore-input') {
    handleRestoreFile(t);
  } else if (t.id === 'close-sign') {
    saveClosingDraft();
  } else if (t.id === 'signature-input') {
    handleSignatureFile(t);
  } else if (t.id === 'logo-input') {
    handleLogoFile(CTX, t, host && employerById(host.dataset.employer), toast);
  } else if (host && t.dataset.field && (t.type === 'checkbox' || t.tagName === 'SELECT')) {
    employerById(host.dataset.employer)[t.dataset.field] = t.type === 'checkbox' ? t.checked : ['allocationMaxMinutes', 'suggestCount', 'payReminderWeeks'].includes(t.dataset.field) ? Number(t.value) : t.value;
    commit(t.dataset.label || 'Einstellung');
    if ('rerender' in t.dataset) render();
  } else {
    endTyping();
  }
});

document.addEventListener('focusout', ev => { if (!ev.target.closest('#sheet')) endTyping(); });

document.addEventListener('keydown', ev => {
  if (ev.key === 'Enter' && ev.target.id === 'new-activity') {
    ev.preventDefault();
    addActivity(ev.target.closest('[data-employer]'));
  }
});

document.getElementById('undo-pill').querySelector('button').addEventListener('click', () => undo());

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
  else if (!document.getElementById('sheet').open && !document.getElementById('viewer').open && !typing) render();
});
window.addEventListener('pagehide', () => saveNow());
function onRoute(prev) {
  selectMode = false;
  selected.clear();
  // Abrechnung neu geöffnet (nicht aus der eigenen Tabelle zurück): Eingaben und Tage frisch erzeugen.
  const [page, id, sub, arg] = route();
  if (page === 'a' && sub === 'abschluss' && !prev.includes(`/${id}/monat/${arg}/abschluss`)) {
    closingAlloc = { key: '', need: -1, items: [], edited: false };
    closingDrafts.delete(`${id}:${arg}`);
  }
  render();
  const anchor = location.hash.split('#')[2];
  const el = anchor && document.getElementById(anchor);
  if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
}

// ---------- Start ----------

async function init() {
  try {
    const saved = await store.get('state');
    state = saved ? L.normalizeState(saved) : L.seedState();
    if (saved && addSampleEvents(state)) changed(); // einmalig: Beispiel-Arbeitgeber „Schützenfeste“
    undoInfo = (await store.get('beforeRestore')) || null;
    for (const r of state.reports) {
      const bytes = await store.get(`pdf:${r.id}`);
      if (bytes) pdfCache.set(r.id, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    }
    await loadMarks(state);
  } catch (err) {
    // Nichts überschreiben: lieber gar nicht speichern als vorhandene Daten verlieren.
    loadFailed = true;
    state = L.normalizeState(null);
    main.innerHTML = `<h1 class="large-title">WorkDesk</h1><div class="banner">Die gespeicherten Daten konnten nicht geladen werden (${esc(err.message)}). Bitte die App schließen und neu öffnen. Es wurde nichts verändert.</div>`;
  }
  stableSnap = dataSnap();
  persisted = (await navigator.storage?.persisted?.().catch(() => false)) || false;
  applyTheme();
  initNav(onRoute);
  if (!loadFailed) render();
  setTimeout(() => document.getElementById('splash').classList.add('hide'), 1300);
  setTimeout(() => loadJsPDF().catch(() => {}), 1500);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.getElementById('splash').addEventListener('click', ev => ev.currentTarget.classList.add('hide'));
init();
