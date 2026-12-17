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
  shareFile,
  shiftMonth,
  timeRow,
  toast,
} from './ui.js';
import { monthSheet, overtimeSheet, specialSheet } from './sheets.js';
import { viewSettings, viewEmployerSettings, closingBase, viewClosing, yearSummaryTable, viewYearReport } from './views.js';

export const APP_VERSION = '0.8';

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
const CTX = { get state() { return state; }, commit: label => commit(label), render: () => render() };
const S = () => ({ state, undoInfo, persisted, undoStack, version: APP_VERSION });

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
  const r = state.running;
  if (r && employerById(r.employerId)) {
    const re = employerById(r.employerId);
    html += `<a class="running" href="#/a/${re.id}"><span class="pulse"></span><span class="grow">Eingestempelt bei <b>${esc(re.name)}</b> seit ${L.timeOfDate(new Date(r.rawStart))}</span><span class="chev">›</span></a>`;
  }
  const now = L.currentMonth(new Date());
  const list = activeEmployers().map(e => {
    const minutes = L.entriesInMonth(state.entries, e.id, now.year, now.month).reduce((s, x) => s + L.entryMinutes(x), 0);
    return `<a class="list-row emp" href="#/a/${e.id}"><span class="dot big" style="background:${colorOf(e.color)}"></span>
      <span class="grow"><b>${esc(e.name || 'Ohne Namen')}</b><small class="muted">${MONTHS[now.month - 1]}: ${L.decimalHours(minutes)} h</small></span><span class="chev">›</span></a>`;
  }).join('');
  html += section('Arbeitgeber', (list || '<p class="row-text muted">Noch keiner angelegt.</p>')
    + `<button class="list-row plain accent" data-action="new-employer">+ Arbeitgeber hinzufügen</button>`);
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
    title: `<span class="dot title-dot" style="background:${colorOf(e.color)}"></span>${esc(e.name || 'Ohne Namen')}`,
    right: gearLink(`#/a/${e.id}/einstellungen`),
  });

  // Zeiterfassung
  const r = state.running;
  let stamp;
  if (r && r.employerId === e.id) {
    const raw = new Date(r.rawStart);
    const t = L.timeOfDate(raw);
    stamp = `<p class="row-text">Eingestempelt seit <b>${t}</b> <span class="muted">(gerundet ${L.roundTime(t)})</span>
      ${L.dateKey(raw) !== L.dateKey(new Date()) ? `<br><span class="warn">seit ${fmtDate(L.dateKey(raw))}</span>` : ''}</p>
      <button class="btn primary big" data-action="stamp-out">Gehen</button>
      <button class="btn subtle" data-action="stamp-cancel">Stempeln verwerfen</button>`;
  } else if (r && employerById(r.employerId)) {
    const other = employerById(r.employerId);
    stamp = `<p class="row-text muted">Du bist gerade bei <a href="#/a/${other.id}">${esc(other.name)}</a> eingestempelt.</p>`;
  } else {
    stamp = `<button class="btn primary big" data-action="stamp-in" data-id="${e.id}">Kommen</button>`;
  }
  stamp += `<button class="btn" data-action="new-entry" data-id="${e.id}">Manuell eintragen</button>`;
  html += section('Zeiterfassung', stamp);

  // Dieser Monat
  const now = L.currentMonth(new Date());
  const list = L.entriesInMonth(state.entries, e.id, now.year, now.month);
  const minutes = list.reduce((s, x) => s + L.entryMinutes(x), 0);
  const days = new Set(list.map(x => x.date)).size;
  let stats = `<div class="stats"><div><b>${L.decimalHours(minutes)}</b><small>Stunden</small></div><div><b>${days}</b><small>Arbeitstage</small></div>`;
  const limit = L.monthLimitMinutes(e, now.year, now.month);
  if (limit !== null) {
    const over = minutes - limit;
    stats += over > 0
      ? `<div><b class="warn">+${L.decimalHours(over)}</b><small>über der Grenze</small></div>`
      : `<div><b>${L.decimalHours(-over)}</b><small>bis zur Grenze</small></div>`;
  }
  stats += `</div>`;
  const bal = L.overtimeBalance(e, state.overtime);
  if (bal !== 0) stats += `<div class="row"><span>Überstundenkonto</span><b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></div>`;
  html += section(monthTitle(now), stats);

  // Monat und Jahr
  const monthBox = section('Monat', `<div class="month-nav"><button data-action="month-prev" aria-label="Vormonat">‹</button><strong>${monthTitle(viewMonth)}</strong><button data-action="month-next" aria-label="Nächster Monat">›</button></div>
    <div class="btn-row three"><a class="btn" href="#/a/${e.id}/monat/${monthKey(viewMonth)}">Tabelle</a>
    <button class="btn" data-action="report" data-scope="month" data-kind="pdf">PDF</button>
    <button class="btn" data-action="report" data-scope="month" data-kind="xlsx">Excel</button></div>
    ${closingInfo(e, viewMonth)}`);
  const yearBox = section('Jahresabrechnung', `<div class="month-nav"><button data-action="year-prev" aria-label="Vorjahr">‹</button><strong>${viewYear}</strong><button data-action="year-next" aria-label="Nächstes Jahr">›</button></div>
    <div class="btn-row three"><a class="btn" href="#/a/${e.id}/jahr/${viewYear}">Tabelle</a>
    <button class="btn" data-action="report" data-scope="year" data-kind="pdf">PDF</button>
    <button class="btn" data-action="report" data-scope="year" data-kind="xlsx">Excel</button></div>`,
    'PDF und Excel öffnen sich zuerst als Vorschau. Teilen, senden oder sichern geht von dort aus.');
  html += e.monthlyReportRequired ? monthBox + yearBox : yearBox + monthBox;
  const specials = state.specials.filter(x => x.employerId === e.id && x.date.startsWith(`${viewYear}-`)).sort((a, b) => a.date.localeCompare(b.date));
  html += section(`Sonderleistungen ${viewYear}`,
    specials.map(x => `<div class="row special-row"><button class="del" data-action="del-special" data-id="${x.id}" aria-label="${esc(x.description)} löschen">−</button>
      <button class="list-row plain" data-action="edit-special" data-id="${x.id}"><span class="grow">${fmtDate(x.date)} · ${esc(x.description)}<small class="muted block">${L.euro(x.amountCents)}${x.offset ? '' : ' · nicht verrechnet'}</small></span>
      ${x.offset ? `<span class="negative nowrap">-${L.hours(x.minutes)}</span>` : ''}<span class="chev">›</span></button></div>`).join('')
    + `<button class="list-row plain accent" data-action="new-special" data-id="${e.id}">+ Sonderleistung / Sonderausgabe</button>`,
    'Zum Beispiel ein Gerät, das der Arbeitgeber für dich gekauft hat und das mit dem Überstundenkonto verrechnet wird.');
  return html;
}

function closingInfo(e, m) {
  const reports = L.reportsFor(state.reports, e.id, m.year, m.month);
  const last = reports.at(-1);
  return (last ? `<button class="list-row plain" data-action="open-report" data-id="${last.id}"><span class="grow"><span class="ok">✓</span> Abgeschlossen am ${fmtDateTime(last.createdAt)}${last.version > 1 ? ` · Version ${last.version}` : ''}</span><span class="chev">›</span></button>` : '')
    + `<a class="btn primary" href="#/a/${e.id}/abschluss/${monthKey(m)}">${last ? 'Abrechnung erneut abschließen' : 'Abrechnung fertig machen'}</a>`;
}

// ---------- Monatsabschluss ----------

/** Ausgleichstage der gerade offenen Abrechnung (bearbeitbar, bis die Seite verlassen wird). */
let closingAlloc = { key: '', need: -1, items: [], edited: false };
/** Entwurf der Eingaben je Monat, damit ein Abstecher in die Tabelle nichts löscht. */
const closingDrafts = new Map();

function saveClosingDraft() {
  const host = document.getElementById('closing');
  if (!host) return;
  closingDrafts.set(`${host.dataset.employerId}:${host.dataset.month}`, {
    mode: host.dataset.mode, paid: document.getElementById('close-paid').value, euro: document.getElementById('close-euro').value,
    note: document.getElementById('close-note').value, sign: document.getElementById('close-sign')?.checked,
  });
}

function restoreClosingDraft() {
  const host = document.getElementById('closing');
  const draft = host && closingDrafts.get(`${host.dataset.employerId}:${host.dataset.month}`);
  if (!draft) return;
  document.getElementById('close-paid').value = draft.paid;
  document.getElementById('close-euro').value = draft.euro;
  document.getElementById('close-note').value = draft.note;
  const sign = document.getElementById('close-sign');
  if (sign && draft.sign !== undefined) sign.checked = draft.sign;
  if (draft.mode === 'euro') showPaidMode('euro');
}

function showPaidMode(mode) {
  const host = document.getElementById('closing');
  host.dataset.mode = mode;
  host.querySelectorAll('[data-action="paid-mode"]').forEach(x => x.classList.toggle('selected', x.dataset.mode === mode));
  host.querySelectorAll('[data-paid-input]').forEach(x => { x.hidden = x.dataset.paidInput !== mode; });
}

function paidFromInputs(c) {
  const host = document.getElementById('closing');
  if (host.dataset.mode === 'euro') {
    const cents = L.parseAmount(document.getElementById('close-euro').value, 100);
    if (cents === null || !c.wage) return null;
    return L.floorQuarter(Math.floor(cents * 60 / c.wage));
  }
  return L.parseAmount(document.getElementById('close-paid').value, 60);
}

function readClosing(e, m) {
  const b = closingBase(S(), e, m);
  const raw = paidFromInputs(b);
  let paid = raw === null ? null : L.floorQuarter(raw);
  let capped = '';
  if (paid !== null && b.limit !== null && paid > b.limit) { paid = b.limit; capped = `Auf die Monatsgrenze von ${L.decimalHours(b.limit)} h begrenzt.`; }
  else if (paid !== null && paid !== raw) capped = `Auf ${L.decimalHours(paid)} h abgerundet (volle Viertelstunden).`;
  if (paid === null) return document.getElementById('closing').dataset.mode === 'euro'
    ? 'Bitte den Betrag in Euro als Zahl eintragen (und einen Stundenlohn hinterlegen).'
    : 'Bitte die ausgezahlten Stunden als Zahl eintragen (z. B. 34,5).';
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
    ...b, paid, diff, after: b.before + diff, need, held, capped,
    allocations: need ? closingAlloc.items.filter(a => a.date && a.minutes > 0).map(a => ({ date: a.date, minutes: a.minutes })) : [],
    credited: paid === 0 && b.worked > 0,
    note: document.getElementById('close-note')?.value.trim() || '',
    sign: !!document.getElementById('close-sign')?.checked,
  };
}

function checkAllocations(c, m) {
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

function renderAllocList(emptyOk = false) {
  const list = document.getElementById('alloc-list');
  if (!list) return;
  if (emptyOk && !closingAlloc.items.length) { list.innerHTML = ''; return; }
  list.innerHTML = closingAlloc.items.map((a, i) => `<div class="field alloc-row">
      <input type="date" data-alloc="${i}" data-alloc-field="date" value="${esc(a.date)}">
      <input inputmode="decimal" class="alloc-hours" data-alloc="${i}" data-alloc-field="minutes" value="${L.formatAmount(a.minutes, 60, 2)}">
      <span class="muted">h</span><button class="del" data-action="alloc-remove" data-index="${i}" aria-label="Tag entfernen">−</button></div>`).join('')
    || '<p class="row-text muted">Keine freien Tage gefunden. Bitte mit „+ Tag“ selbst eintragen.</p>';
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
  if (typeof c === 'string') { ['close-amount', 'close-diff', 'close-after'].forEach(id => set(id, '–')); return; }
  set('close-amount', `${L.decimalHours(c.paid)} h · ${L.euro(L.payCents(c.paid, c.wage))}`);
  set('close-diff', c.diff ? `${c.diff > 0 ? '+' : ''}${L.hours(c.diff)} ${c.diff > 0 ? 'aufs Konto' : 'vom Konto'}` : '±0', c.diff < 0 ? 'negative' : '');
  set('close-after', L.hours(c.after), c.after < 0 ? 'negative' : '');
  document.getElementById('close-credit').hidden = !c.credited;
  const cap = document.getElementById('close-capped');
  cap.textContent = c.capped;
  cap.hidden = !c.capped;
  section.hidden = !c.need && !c.held;
  if (closingAlloc.key !== c.key) closingAlloc = { key: c.key, need: -1, items: c.last?.allocations ? c.last.allocations.map(a => ({ ...a })) : [], edited: !!c.last?.allocations?.length };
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
    ? `Aufzustocken wären nur ${L.decimalHours(c.held)} h, also weniger als 2 Stunden. Dafür wird kein Tag erzeugt: Sie bleiben auf dem Überstundenkonto und werden nicht ausgezahlt. Mit „+ Tag“ kannst du selbst einen Tag eintragen.`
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
  d.allocations = c.allocations;
  d.credited = c.credited;
  const specials = state.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(monthKey(m)));
  const specialSum = specials.reduce((s, x) => s + x.minutes, 0);
  // Verlauf des Jahres: Buchungen ohne den bisherigen Abschluss dieses Monats, dazu die neue Veränderung
  const others = state.overtime.filter(t => t.employerId === e.id && t.reportKey !== c.key);
  const carryIn = (e.openingOvertimeMinutes || 0) + others.filter(t => t.date && t.date < `${m.year}-01-01`).reduce((s, t) => s + t.minutes, 0);
  let balance = carryIn;
  const history = [];
  for (let month = 1; month <= m.month; month++) {
    const prefix = `${m.year}-${String(month).padStart(2, '0')}-`;
    const change = others.filter(t => t.date?.startsWith(prefix)).reduce((s, t) => s + t.minutes, 0) + (month === m.month ? c.diff : 0);
    balance += change;
    history.push({ month, change, balance });
  }
  d.overtime = {
    before: c.before + specialSum, after: c.after, worked: c.worked, paid: c.paid, wageCents: c.wage,
    allocations: c.allocations, credited: c.credited, specials, carryIn, history, remark: c.note,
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
  const jsPDF = await loadJsPDF();
  const d = closingData(e, m, c);
  const bytes = new Uint8Array(R.buildPDF(jsPDF, d).output('arraybuffer'));
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const viewer = openViewer({
    title: `Vorschau ${monthTitle(m)}`, blob, fileName: R.reportFileName(d, 'pdf'),
    action: { label: 'Abrechnen', onClick: () => finishClosing(e, m, c, d, bytes, blob, viewer) },
  });
}

/**
 * Abrechnen: alles ohne Warten buchen, dann sofort das Teilen-Fenster öffnen
 * (iOS erlaubt Teilen nur direkt nach dem Tippen). Das PDF wird danach im Hintergrund gespeichert.
 */
function finishClosing(e, m, c, d, bytes, blob, viewer) {
  const version = (c.last?.version || 0) + 1;
  const now = new Date().toISOString();
  const report = {
    id: L.uuid(), employerId: e.id, year: m.year, month: m.month, version, createdAt: now,
    workedMinutes: c.worked, paidMinutes: c.paid, wageCents: c.wage, before: c.before, after: c.after, note: c.note, signed: !!d.signature,
    allocations: c.allocations, credited: c.credited,
    fileName: R.reportFileName(d, 'pdf').replace(/\.pdf$/, version > 1 ? ` (Version ${version}).pdf` : '.pdf'),
  };
  pdfCache.set(report.id, bytes);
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
  viewer.setShare(blob, report.fileName, `${monthTitle(m)} · abgerechnet`);
  shareFile(blob, report.fileName).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); });
  commit(`Abrechnung ${monthTitle(m)}`);
  location.hash = `#/a/${e.id}`;
  store.set(`pdf:${report.id}`, bytes).catch(err => toast('Das PDF konnte nicht im Archiv gespeichert werden: ' + err.message, true));
}

// ---------- Sonderleistungen ----------

function openArchived(id) {
  const report = state.reports.find(r => r.id === id);
  const bytes = pdfCache.get(id);
  if (!report || !bytes) return toast('Dieses PDF ist auf diesem Gerät nicht vorhanden.', true);
  openViewer({ title: `${monthTitle(report)} · Version ${report.version}`, blob: new Blob([bytes], { type: 'application/pdf' }), fileName: report.fileName });
}

// ---------- Tabellen ----------

function selectBar(count) {
  return selectMode
    ? `<div class="select-bar"><span>${count} ausgewählt</span><button class="btn danger-text slim" data-action="delete-selected" ${count ? '' : 'disabled'}>Löschen</button></div>`
    : '';
}

function entryCells(e, travel) {
  return `<td class="note">${esc(e.note)}</td><td>${L.shortTime(e.start)}</td><td>${L.shortTime(e.end)}</td>
    <td>${e.breakMinutes || ''}</td><td class="num">${L.decimalHours(L.entryMinutes(e))}</td>
    ${travel ? `<td class="num">${e.route?.kmTenths ? L.formatAmount(e.route.kmTenths, 10, 1) : ''}</td>` : ''}`;
}

function rowAttrs(e) {
  return selectMode
    ? `data-action="toggle-select" data-id="${e.id}" class="${selected.has(e.id) ? 'picked' : ''}"`
    : `data-action="edit-entry" data-id="${e.id}"`;
}

const checkCell = e => (selectMode ? `<td class="check"><span class="box ${selected.has(e.id) ? 'on' : ''}"></span></td>` : '');

function viewMonthTable(e, m, fromClosing = false) {
  const travel = e.travelEnabled || state.entries.some(x => x.employerId === e.id && x.route?.kmTenths);
  const list = L.entriesInMonth(state.entries, e.id, m.year, m.month);
  const prev = shiftMonth(m, -1), next = shiftMonth(m, 1);
  let html = header({
    back: fromClosing ? { href: `#/a/${e.id}/abschluss/${monthKey(m)}`, label: 'Abrechnung' } : { href: `#/a/${e.id}`, label: e.name },
    title: `<a class="arrow" href="#/a/${e.id}/monat/${monthKey(prev)}" aria-label="Vormonat">‹</a>${monthTitle(m)}<a class="arrow" href="#/a/${e.id}/monat/${monthKey(next)}" aria-label="Nächster Monat">›</a>`,
    right: `<button class="pill-btn" data-action="toggle-select-mode">${selectMode ? 'Fertig' : 'Auswählen'}</button>`,
  });
  const cols = 6 + (travel ? 1 : 0) + (selectMode ? 1 : 0);
  let body = '';
  for (let day = 1; day <= L.daysInMonth(m.year, m.month); day++) {
    const iso = `${monthKey(m)}-${String(day).padStart(2, '0')}`;
    const wd = new Date(m.year, m.month - 1, day).getDay();
    const label = `${L.WEEKDAYS_SHORT[wd]} ${day}.`;
    const items = list.filter(x => x.date === iso);
    const weekend = wd === 0 || wd === 6 ? ' weekend' : '';
    if (!items.length) {
      body += `<tr class="empty${weekend}" ${selectMode ? '' : `data-action="new-entry" data-id="${e.id}" data-date="${iso}"`}>${selectMode ? '<td></td>' : ''}<td class="day">${label}</td><td colspan="${cols - 1 - (selectMode ? 1 : 0)}"></td></tr>`;
    } else {
      items.forEach((x, i) => { body += `<tr ${rowAttrs(x)}>${checkCell(x)}<td class="day">${i ? '' : label}</td>${entryCells(x, travel)}</tr>`; });
    }
  }
  const minutes = list.reduce((s, x) => s + L.entryMinutes(x), 0);
  const km = list.reduce((s, x) => s + (x.route?.kmTenths || 0), 0);
  html += `<div class="table-wrap"><table class="grid"><thead><tr>${selectMode ? '<th></th>' : ''}<th>Tag</th><th>Bemerkung</th><th>Von</th><th>Bis</th><th>Pause</th><th class="num">Std.</th>${travel ? '<th class="num">km</th>' : ''}</tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr>${selectMode ? '<td></td>' : ''}<td colspan="5">Summe</td><td class="num">${L.decimalHours(minutes)}</td>${travel ? `<td class="num">${L.formatAmount(km, 10, 1)}</td>` : ''}</tr></tfoot></table></div>`;
  html += selectBar(list.filter(x => selected.has(x.id)).length);
  const closed = L.reportsFor(state.reports, e.id, m.year, m.month).at(-1);
  if (closed) html += `<p class="card-foot warn">Dieser Monat ist abgeschlossen (Version ${closed.version}). Nach Änderungen bitte erneut abschließen, dann entsteht Version ${closed.version + 1}.</p>`;
  html += `<p class="card-foot">${selectMode ? 'Zeilen antippen, um sie auszuwählen.' : 'Zeile antippen zum Bearbeiten, leeren Tag antippen zum Eintragen. Pause in Minuten.'}</p>`;
  html += `<div class="btn-row"><button class="btn" data-action="report" data-scope="month" data-kind="pdf" data-month="${monthKey(m)}">PDF ansehen</button>
    <button class="btn" data-action="report" data-scope="month" data-kind="xlsx" data-month="${monthKey(m)}">Excel ansehen</button></div>
    <a class="btn primary" href="#/a/${e.id}/abschluss/${monthKey(m)}">${closed ? 'Zur Abrechnung (erneut abschließen)' : 'Abrechnung fertig machen'}</a>`;
  return html;
}

function viewYearTable(e, year) {
  const travel = e.travelEnabled || state.entries.some(x => x.employerId === e.id && x.route?.kmTenths);
  const all = state.entries.filter(x => x.employerId === e.id && x.date.startsWith(`${year}-`));
  let html = header({
    back: { href: `#/a/${e.id}`, label: e.name },
    title: `<a class="arrow" href="#/a/${e.id}/jahr/${year - 1}" aria-label="Vorjahr">‹</a>Jahr ${year}<a class="arrow" href="#/a/${e.id}/jahr/${year + 1}" aria-label="Nächstes Jahr">›</a>`,
    right: `<button class="pill-btn" data-action="toggle-select-mode">${selectMode ? 'Fertig' : 'Auswählen'}</button>`,
  });
  if (e.template !== 'yearly') html += yearSummaryTable(S(), e, year);
  html += `<h2 class="card-title">Einsätze</h2>`;
  const cols = 6 + (travel ? 1 : 0) + (selectMode ? 1 : 0);
  let body = '';
  for (let month = 1; month <= 12; month++) {
    const list = L.entriesInMonth(all, e.id, year, month);
    const minutes = list.reduce((s, x) => s + L.entryMinutes(x), 0);
    body += `<tr class="month-head"><td colspan="${cols}"><a href="#/a/${e.id}/monat/${year}-${String(month).padStart(2, '0')}">${MONTHS[month - 1]}</a>
      <span class="muted">${list.length ? `${list.length} Einsätze · ${L.decimalHours(minutes)} h` : '–'}</span></td></tr>`;
    for (const x of list) {
      const p = L.parseDate(x.date);
      body += `<tr ${rowAttrs(x)}>${checkCell(x)}<td class="day">${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.</td>${entryCells(x, travel)}</tr>`;
    }
  }
  const minutes = all.reduce((s, x) => s + L.entryMinutes(x), 0);
  const km = all.reduce((s, x) => s + (x.route?.kmTenths || 0), 0);
  html += `<div class="table-wrap"><table class="grid"><thead><tr>${selectMode ? '<th></th>' : ''}<th>Datum</th><th>Bemerkung</th><th>Von</th><th>Bis</th><th>Pause</th><th class="num">Std.</th>${travel ? '<th class="num">km</th>' : ''}</tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr>${selectMode ? '<td></td>' : ''}<td colspan="5">Jahr ${year} · ${all.length} Einsätze</td><td class="num">${L.decimalHours(minutes)}</td>${travel ? `<td class="num">${L.formatAmount(km, 10, 1)}</td>` : ''}</tr></tfoot></table></div>`;
  html += selectBar(all.filter(x => selected.has(x.id)).length);
  html += `<p class="card-foot">${selectMode ? 'Zeilen antippen, um sie auszuwählen.' : 'Zeile antippen zum Bearbeiten. Monatsnamen antippen für die Monatstabelle.'}</p>`;
  html += `<div class="btn-row"><button class="btn primary" data-action="report" data-scope="year" data-kind="pdf" data-year="${year}">PDF ansehen</button>
    <button class="btn" data-action="report" data-scope="year" data-kind="xlsx" data-year="${year}">Excel ansehen</button></div>`;
  return html;
}

// ---------- Einstellungen eines Arbeitgebers ----------

// ---------- App-Einstellungen ----------

// ---------- Navigation ----------

function route() {
  return location.hash.replace(/^#\/?/, '').split('#')[0].split('/').filter(Boolean).map(decodeURIComponent);
}

function render() {
  endTyping();
  const [page, id, sub, arg] = route();
  let html;
  const e = page === 'a' ? employerById(id) : null;
  if (page === 'a' && !e) html = header({ back: { href: '#/', label: 'Übersicht' }, title: 'Nicht gefunden' }) + '<p class="muted">Diesen Arbeitgeber gibt es nicht mehr.</p>';
  else if (e && sub === 'einstellungen') html = viewEmployerSettings(S(), e);
  else if (e && sub === 'monat' && /^\d{4}-\d{2}$/.test(arg || '')) {
    const [y, m] = arg.split('-').map(Number);
    viewMonth = { year: y, month: m };
    html = viewMonthTable(e, viewMonth, route()[4] === 'abschluss');
  } else if (e && sub === 'abschluss' && /^\d{4}-\d{2}$/.test(arg || '')) {
    const [y, m] = arg.split('-').map(Number);
    html = viewClosing(S(), e, { year: y, month: m });
  } else if (e && sub === 'jahr' && /^\d{4}$/.test(arg || '')) {
    viewYear = Number(arg);
    html = viewYearTable(e, viewYear);
  } else if (e) html = viewEmployer(e);
  else if (page === 'einstellungen') html = viewSettings(S());
  else if (page === 'auswertung' && /^\d{4}$/.test(id || '')) html = viewYearReport(S(), Number(id));
  else html = viewHome();
  main.innerHTML = html;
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
  const year = yearly ? (period?.year ?? viewYear) : (period?.year ?? viewMonth.year);
  const month = yearly ? 12 : (period?.month ?? viewMonth.month);
  const data = R.reportData(state, e, year, month, yearly);
  const title = yearly ? `Jahr ${year}` : monthTitle({ year, month });
  try {
    if (kind === 'pdf') {
      const jsPDF = await loadJsPDF();
      openViewer({ title, blob: R.buildPDF(jsPDF, data).output('blob'), fileName: R.reportFileName(data, 'pdf') });
    } else {
      openViewer({ title: `${title} · Excel`, blob: new Blob([X.reportXlsx(data)], { type: X.XLSX_MIME }), fileName: R.reportFileName(data, 'xlsx'), sheets: X.reportSheets(data) });
    }
  } catch (err) {
    toast('Erstellen fehlgeschlagen: ' + err.message, true);
  }
}

async function previewTemplate(key, name) {
  try {
    const jsPDF = await loadJsPDF();
    const data = R.sampleData(key, name || 'Muster GmbH', state.settings.personName || 'Max Mustermann', state.settings);
    openViewer({ title: `Vorschau ${L.TEMPLATE_INFO[key].name}`, blob: R.buildPDF(jsPDF, data).output('blob'), fileName: `Vorschau ${L.TEMPLATE_INFO[key].name}.pdf` });
  } catch (err) {
    toast('Vorschau fehlgeschlagen: ' + err.message, true);
  }
}

function templateSheet(key) {
  const info = L.TEMPLATE_INFO[key];
  const t = L.templateTexts(state.settings, key);
  const form = openSheet({
    title: info.name, submitLabel: 'Sichern',
    body: `<div class="card">
        <label class="field stack"><span>Überschrift</span><input name="title" value="${esc(t.title)}" autocomplete="off"></label>
        <label class="field stack"><span>Hinweistext${key === 'sauerwald' ? ' (Anm., bis zu zwei Zeilen)' : ''}</span><textarea name="notes" rows="3">${esc(t.notes)}</textarea></label></div>
      <p class="card-foot">Erscheint bei allen Arbeitgebern mit dieser Vorlage.</p>
      <button type="button" class="btn" data-preview>Vorschau mit diesen Texten</button>
      <button type="button" class="btn danger-text" data-reset>Standard wiederherstellen</button>`,
    onSubmit: f => {
      state.settings.templateTexts = { ...state.settings.templateTexts, [key]: { title: f.elements.title.value.trim(), notes: f.elements.notes.value } };
      commit(`Vorlage „${info.name}“ angepasst`);
      render();
    },
  });
  form.querySelector('[data-reset]').onclick = () => {
    form.elements.title.value = info.title;
    form.elements.notes.value = info.notes;
  };
  form.querySelector('[data-preview]').onclick = async () => {
    const jsPDF = await loadJsPDF();
    const settings = { ...state.settings, templateTexts: { ...state.settings.templateTexts, [key]: { title: form.elements.title.value, notes: form.elements.notes.value } } };
    const data = R.sampleData(key, 'Muster GmbH', state.settings.personName || 'Max Mustermann', settings);
    document.getElementById('sheet').close();
    openViewer({ title: `Vorschau ${info.name}`, blob: R.buildPDF(jsPDF, data).output('blob'), fileName: `Vorschau ${info.name}.pdf` });
    document.getElementById('viewer').addEventListener('close', () => templateSheetWith(key, settings.templateTexts[key]), { once: true });
  };
}

/** Nach der Vorschau mit den eingegebenen (noch nicht gesicherten) Texten zurück ins Formular. */
function templateSheetWith(key, texts) {
  templateSheet(key);
  const form = document.querySelector('#sheet form');
  form.elements.title.value = texts.title;
  form.elements.notes.value = texts.notes;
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
      location.hash = '#/';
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
  const recent = state.entries.filter(e => e.employerId === emp.id && e.note)
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start)).map(e => e.note);
  return [...new Set([...emp.activities.map(a => a.title), ...recent])].slice(0, 8);
}

/** Eintrag anlegen, bearbeiten oder nach „Gehen“ bestätigen. */
function entrySheet(existing, stamp, preset = {}) {
  const emp0 = employerById(existing?.employerId || stamp?.employerId || preset.employerId) || activeEmployers()[0];
  const v = existing ? { ...existing }
    : stamp ? { employerId: emp0.id, date: L.dateKey(stamp.rawStart), start: L.roundTime(L.timeOfDate(stamp.rawStart)), end: L.roundTime(L.timeOfDate(stamp.rawEnd)), breakMinutes: 0, note: '', route: null }
    : { employerId: emp0.id, date: preset.date || L.dateKey(new Date()), start: '', end: '', breakMinutes: 0, note: '', route: null };
  const employers = state.employers.filter(e => !e.archived || e.id === v.employerId);
  const route = v.route || { from: 'Zuhause', stops: [], roundTrip: true, kmTenths: 0 };
  const suggestions = noteSuggestions(emp0);

  let body = `<div class="card">
      <label class="field"><span>Arbeitgeber</span><select name="employerId">${employers.map(e => `<option value="${e.id}" ${e.id === v.employerId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Datum</span><input type="date" name="date" value="${esc(v.date)}"></label></div>`;
  if (stamp) {
    body += `<p class="card-foot">Gestempelt ${L.timeOfDate(stamp.rawStart)}–${L.timeOfDate(stamp.rawEnd)}, auf Viertelstunden gerundet. Mit −15 / +15 oder direkt in der Uhrzeit korrigieren.</p>`;
  } else if (existing?.rawStart) {
    body += `<p class="card-foot">Ursprünglich gestempelt ${L.timeOfDate(new Date(existing.rawStart))}–${existing.rawEnd ? L.timeOfDate(new Date(existing.rawEnd)) : '?'}.</p>`;
  }
  body += `<h2 class="card-title">Arbeitszeit</h2><div class="card">
      ${timeRow('start', 'Beginn', v.start)}${timeRow('end', 'Ende', v.end)}
      <label class="field"><span>Pause (Minuten)</span><input name="breakMinutes" inputmode="numeric" value="${v.breakMinutes || 0}"></label>
      <div class="chips small">${[0, 15, 30, 45, 60].map(m => `<button type="button" class="chip plain" data-pause="${m}">${m} min</button>`).join('')}</div>
      <div class="row"><span>Arbeitszeit</span><b id="sheet-duration">–</b></div></div>
    <h2 class="card-title">Bemerkung</h2><div class="card">
      <input name="note" class="note-input" placeholder="Was hast du gemacht?" value="${esc(v.note)}" autocomplete="off">
      ${suggestions.length ? `<div class="chips small">${suggestions.map(s => `<button type="button" class="chip plain" data-note="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div>
    <div data-travel ${emp0.travelEnabled ? '' : 'hidden'}>
      <h2 class="card-title">Fahrt</h2><div class="card">
        <label class="field"><span>Start</span><input name="from" value="${esc(route.from || 'Zuhause')}"></label>
        <label class="field stack"><span>Ziele, eins pro Zeile</span><textarea name="stops" rows="2" placeholder="z. B. Druckerei Arnsberg">${esc((route.stops || []).join('\n'))}</textarea></label>
        <label class="row"><span>Hin- und Rückfahrt</span><input type="checkbox" class="switch" name="roundTrip" ${route.roundTrip !== false ? 'checked' : ''}></label>
        <label class="field"><span>Kilometer</span><input name="km" inputmode="decimal" placeholder="z. B. 42,6" value="${route.kmTenths ? L.formatAmount(route.kmTenths, 10, 1) : ''}"></label></div>
      <p class="card-foot">Kilometer bitte vorerst selbst eintragen. Die automatische Routenberechnung folgt.</p></div>
    ${existing ? '<button type="button" class="btn danger-text" data-sheet-delete>Eintrag löschen</button>' : ''}`;

  const form = openSheet({
    title: existing ? 'Eintrag bearbeiten' : stamp ? 'Gehen bestätigen' : 'Neuer Eintrag',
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
      const note = el.note.value.trim();
      if (!note) return 'Bitte eine kurze Bemerkung eintragen, was du gemacht hast.';
      let newRoute = null;
      if (emp.travelEnabled) {
        const kmTenths = L.parseAmount(el.km.value, 10);
        if (kmTenths === null) return 'Bitte die Kilometer prüfen (z. B. 42,6).';
        const stops = el.stops.value.split('\n').map(s => s.trim()).filter(Boolean);
        if (kmTenths > 0 || stops.length) newRoute = { from: el.from.value.trim() || 'Zuhause', stops, roundTrip: el.roundTrip.checked, kmTenths, manual: true };
      } else if (existing?.route) {
        newRoute = existing.route; // Fahrtdaten bleiben erhalten, auch wenn Fahrtkosten später ausgeschaltet wurden
      }
      const now = new Date().toISOString();
      const fields = { employerId, date, start, end, breakMinutes, note, route: newRoute };
      if (existing) {
        const target = state.entries.find(x => x.id === existing.id);
        const before = { employerId: target.employerId, date: target.date, start: target.start, end: target.end, breakMinutes: target.breakMinutes, note: target.note, route: target.route };
        target.history = [...(target.history || []), { at: now, before }];
        Object.assign(target, fields, { updatedAt: now });
        commit('Eintrag geändert');
      } else {
        const entry = { ...L.DEFAULT_ENTRY, id: L.uuid(), createdAt: now, updatedAt: now, ...fields, history: [] };
        if (stamp) {
          Object.assign(entry, { rawStart: stamp.rawStart.toISOString(), rawEnd: stamp.rawEnd.toISOString(), roundedStart: v.start, roundedEnd: v.end });
          state.running = null;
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
    if (L.timeToMinutes(start) === null || L.timeToMinutes(end) === null) { out.textContent = '–'; return; }
    const minutes = L.entryMinutes({ start, end, breakMinutes: Number(el.breakMinutes.value) || 0 });
    out.textContent = `${L.decimalHours(minutes)} h${L.timeToMinutes(end) <= L.timeToMinutes(start) ? ' (über Mitternacht)' : ''}`;
  };
  updateDuration();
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
      input.value = L.minutesToTime(m + Number(b.dataset.by));
      updateDuration();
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
  'undo': () => undo(),
  'set-paid': b => {
    const host = document.getElementById('closing');
    const { e, m } = closingPage();
    const min = Number(b.dataset.min);
    document.getElementById('close-paid').value = L.formatAmount(min, 60, 2);
    document.getElementById('close-euro').value = L.formatAmount(L.payCents(min, closingBase(S(), e, m).wage), 100, 2);
    if (host.dataset.mode === 'euro') actions['paid-mode']({ dataset: { mode: 'hours' } });
    updateClosing();
    saveClosingDraft();
  },
  'paid-mode': b => {
    const host = document.getElementById('closing');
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
  'custom-paid': () => {
    const { e, m } = closingPage();
    const b = closingBase(S(), e, m);
    const form = openSheet({
      title: 'Eigener Wert', submitLabel: 'Übernehmen',
      body: `<div class="card">
          <label class="field"><span>Angabe in</span><select name="mode"><option value="hours">Stunden</option><option value="euro">Euro</option></select></label>
          <label class="field"><span>Ausgezahlt</span><input name="value" inputmode="decimal" placeholder="z. B. 30 oder 30,5" autocomplete="off"></label>
          <div class="row"><span>Ergibt</span><b id="custom-result">–</b></div></div>
        <p class="card-foot">Gearbeitet: ${L.decimalHours(b.worked)} h${b.limit !== null ? ` · Grenze: ${L.decimalHours(b.limit)} h (${L.euro(L.payCents(b.limit, b.wage))})` : ''}. Es wird auf volle Viertelstunden abgerundet${b.limit !== null ? ' und nie über die Grenze ausgezahlt' : ''}.</p>`,
      onSubmit: f => {
        const mode = f.elements.mode.value;
        const value = L.parseAmount(f.elements.value.value, mode === 'euro' ? 100 : 60);
        if (value === null || f.elements.value.value.trim() === '') return 'Bitte eine Zahl eintragen.';
        if (mode === 'euro') {
          if (!b.wage) return 'Für diesen Monat ist kein Stundenlohn hinterlegt.';
          document.getElementById('close-euro').value = L.formatAmount(value, 100, 2);
        } else {
          document.getElementById('close-paid').value = L.formatAmount(value, 60, 2);
        }
        showPaidMode(mode);
        updateClosing();
        saveClosingDraft();
      },
    });
    const update = () => {
      const mode = form.elements.mode.value;
      const value = L.parseAmount(form.elements.value.value, mode === 'euro' ? 100 : 60);
      const out = form.querySelector('#custom-result');
      if (value === null || form.elements.value.value.trim() === '' || (mode === 'euro' && !b.wage)) { out.textContent = '–'; return; }
      let min = L.floorQuarter(mode === 'euro' ? Math.floor(value * 60 / b.wage) : value);
      if (b.limit !== null) min = Math.min(min, b.limit);
      out.textContent = `${L.decimalHours(min)} h · ${L.euro(L.payCents(min, b.wage))}`;
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.elements.value.focus();
  },
  'alloc-regen': () => { closingAlloc.edited = false; closingAlloc.need = -1; updateClosing(); },
  'alloc-add': () => {
    const { e, m } = closingPage();
    const c = readClosing(e, m);
    const open = typeof c === 'string' ? 0 : (c.held || c.need) - closingAlloc.items.reduce((s, a) => s + (a.minutes || 0), 0);
    if (closingAlloc.key !== (typeof c === 'string' ? '' : c.key)) closingAlloc = { key: c.key, need: -1, items: [], edited: true };
    closingAlloc.items.push({ date: `${monthKey(m)}-01`, minutes: Math.max(0, open) });
    closingAlloc.edited = true;
    renderAllocList();
    updateClosing(true);
  },
  'alloc-remove': b => { closingAlloc.items.splice(Number(b.dataset.index), 1); closingAlloc.edited = true; renderAllocList(); updateClosing(true); },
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
    state.running = { employerId: emp.id, rawStart: new Date().toISOString() };
    commit('Kommen gestempelt');
    render();
    toast(`Kommen ${L.timeOfDate(new Date())} · ${emp.name}`);
  },
  'stamp-out': () => entrySheet(null, { employerId: state.running.employerId, rawStart: new Date(state.running.rawStart), rawEnd: new Date() }),
  'stamp-cancel': () => {
    if (!confirm('Das laufende Stempeln verwerfen?')) return;
    state.running = null;
    commit('Stempeln verworfen');
    render();
  },
  'new-entry': b => entrySheet(null, null, { employerId: b.dataset.id, date: b.dataset.date }),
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
  'preview-template': b => previewTemplate(b.dataset.template, b.dataset.name),
  'edit-template': b => templateSheet(b.dataset.template),
  'new-employer': () => openSheet({
    title: 'Neuer Arbeitgeber', submitLabel: 'Anlegen',
    body: `<div class="card"><label class="field"><span>Name</span><input name="name" autocomplete="off" placeholder="z. B. Muster GmbH"></label></div>`,
    onSubmit: form => {
      const name = form.elements.name.value.trim();
      if (!name) return 'Bitte einen Namen eingeben.';
      const e = L.newEmployer(name);
      state.employers.push(e);
      commit(`Arbeitgeber „${name}“ angelegt`);
      location.hash = `#/a/${e.id}/einstellungen`;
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
  'del-ot': b => {
    if (!confirm('Diese Korrektur entfernen?')) return;
    state.overtime = state.overtime.filter(t => t.id !== b.dataset.id);
    commit('Überstunden-Korrektur entfernt');
    render();
  },
  'toggle-archive': b => {
    const e = hostEmployer(b);
    e.archived = !e.archived;
    commit(e.archived ? 'Archiviert' : 'Wieder aktiviert');
    location.hash = e.archived ? '#/' : `#/a/${e.id}`;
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
    location.hash = `#/a/${emp.id}`;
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
  } else if (host && t.dataset.field && (t.type === 'checkbox' || t.tagName === 'SELECT')) {
    employerById(host.dataset.employer)[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.dataset.field === 'allocationMaxMinutes' ? Number(t.value) : t.value;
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
window.addEventListener('hashchange', () => {
  selectMode = false;
  selected.clear();
  render();
  const anchor = location.hash.split('#')[2];
  const el = anchor && document.getElementById(anchor);
  if (el) el.scrollIntoView(); else window.scrollTo(0, 0);
});

// ---------- Start ----------

async function init() {
  try {
    const saved = await store.get('state');
    state = saved ? L.normalizeState(saved) : L.seedState();
    undoInfo = (await store.get('beforeRestore')) || null;
    for (const r of state.reports) {
      const bytes = await store.get(`pdf:${r.id}`);
      if (bytes) pdfCache.set(r.id, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    }
  } catch (err) {
    // Nichts überschreiben: lieber gar nicht speichern als vorhandene Daten verlieren.
    loadFailed = true;
    state = L.normalizeState(null);
    main.innerHTML = `<h1 class="large-title">WorkDesk</h1><div class="banner">Die gespeicherten Daten konnten nicht geladen werden (${esc(err.message)}). Bitte die App schließen und neu öffnen. Es wurde nichts verändert.</div>`;
  }
  stableSnap = dataSnap();
  persisted = (await navigator.storage?.persisted?.().catch(() => false)) || false;
  applyTheme();
  if (!loadFailed) render();
  setTimeout(() => document.getElementById('splash').classList.add('hide'), 1300);
  setTimeout(() => loadJsPDF().catch(() => {}), 1500);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.getElementById('splash').addEventListener('click', ev => ev.currentTarget.classList.add('hide'));
init();
