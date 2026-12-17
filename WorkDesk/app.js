import * as L from './logic.js';
import * as store from './store.js';
import * as R from './reports.js';
import * as X from './xlsx.js';

const APP_VERSION = '0.4';

const THEMES = {
  blue:   { name: 'Blau',    accent: '#2e7be6', light: '#7cc0fa' },
  green:  { name: 'Grün',    accent: '#1f9d5c', light: '#7fd9a6' },
  violet: { name: 'Violett', accent: '#7a5cdb', light: '#b9a6f5' },
  orange: { name: 'Orange',  accent: '#e07b1f', light: '#f6bd7f' },
  red:    { name: 'Rot',     accent: '#d6454c', light: '#f39a9e' },
  teal:   { name: 'Türkis',  accent: '#14979c', light: '#79d6d9' },
};

const STATES = [
  ['BW', 'Baden-Württemberg'], ['BY', 'Bayern'], ['BE', 'Berlin'], ['BB', 'Brandenburg'], ['HB', 'Bremen'],
  ['HH', 'Hamburg'], ['HE', 'Hessen'], ['MV', 'Mecklenburg-Vorpommern'], ['NI', 'Niedersachsen'],
  ['NW', 'Nordrhein-Westfalen'], ['RP', 'Rheinland-Pfalz'], ['SL', 'Saarland'], ['SN', 'Sachsen'],
  ['ST', 'Sachsen-Anhalt'], ['SH', 'Schleswig-Holstein'], ['TH', 'Thüringen'],
];

const MONTHS = L.MONTH_NAMES;
const GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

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
const main = document.getElementById('main');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colorOf = key => (THEMES[key] || THEMES.blue).accent;
const employerById = id => state.employers.find(e => e.id === id);
const activeEmployers = () => state.employers.filter(e => !e.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
const monthTitle = m => `${MONTHS[m.month - 1]} ${m.year}`;
const monthKey = m => `${m.year}-${String(m.month).padStart(2, '0')}`;
const otClass = minutes => (minutes < 0 ? 'negative' : 'muted');
const shiftMonth = (m, by) => { const d = new Date(m.year, m.month - 1 + by, 1); return { year: d.getFullYear(), month: d.getMonth() + 1 }; };

function fmtDateTime(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'unbekannt';
}

function fmtDate(iso) {
  const p = L.parseDate(iso);
  return `${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.${p.year}`;
}

function isStandalone() {
  return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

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

function section(title, body, foot = '') {
  return `<section>${title ? `<h2 class="card-title">${esc(title)}</h2>` : ''}<div class="card">${body}</div>${foot ? `<p class="card-foot">${foot}</p>` : ''}</section>`;
}

/** Kopfzeile: Zurück-Link, Titel, rechts optional ein Knopf. */
function header({ back, title, right = '' }) {
  return `<div class="topbar">${back ? `<a class="back" href="${back.href}">‹ ${esc(back.label)}</a>` : '<span></span>'}${right}</div>
    <h1 class="large-title">${title}</h1>`;
}

const gearLink = href => `<a class="icon-btn" href="${href}" aria-label="Einstellungen">${GEAR}</a>`;

const row = (label, value, cls = 'muted', id = '') => `<div class="row"><span>${esc(label)}</span><span class="${cls}" ${id ? `id="${id}"` : ''}>${esc(value)}</span></div>`;

function textField(field, label, value, extra = '') {
  return `<label class="field"><span>${esc(label)}</span><input data-field="${field}" data-label="${esc(label)}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;
}

function selectField(field, label, value, options, rerender = false) {
  const opts = options.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('');
  return `<label class="field"><span>${esc(label)}</span><select data-field="${field}" data-label="${esc(label)}" ${rerender ? 'data-rerender' : ''}>${opts}</select></label>`;
}

function toggle(field, label, checked) {
  return `<label class="row"><span>${esc(label)}</span><input type="checkbox" class="switch" data-field="${field}" data-label="${esc(label)}" data-rerender ${checked ? 'checked' : ''}></label>`;
}

const navLink = (label, href) => `<a class="list-row" href="${href}"><span class="grow">${esc(label)}</span><span class="chev">›</span></a>`;
const navButton = (label, action, attrs = '') => `<button class="list-row plain" data-action="${action}" ${attrs}><span class="grow">${esc(label)}</span><span class="chev">›</span></button>`;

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
  if (bal !== 0) stats += `<a class="list-row" href="#/a/${e.id}/einstellungen#ueberstunden"><span class="grow">Überstundenkonto</span><b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b><span class="chev">›</span></a>`;
  html += section(monthTitle(now), stats);

  // Monat und Jahr
  const monthBox = section('Monat', `<div class="month-nav"><button data-action="month-prev" aria-label="Vormonat">‹</button><strong>${monthTitle(viewMonth)}</strong><button data-action="month-next" aria-label="Nächster Monat">›</button></div>
    <div class="btn-row three"><a class="btn" href="#/a/${e.id}/monat/${monthKey(viewMonth)}">Tabelle</a>
    <button class="btn" data-action="report" data-scope="month" data-kind="pdf">PDF</button>
    <button class="btn" data-action="report" data-scope="month" data-kind="xlsx">Excel</button></div>`);
  const yearBox = section('Jahresabrechnung', `<div class="month-nav"><button data-action="year-prev" aria-label="Vorjahr">‹</button><strong>${viewYear}</strong><button data-action="year-next" aria-label="Nächstes Jahr">›</button></div>
    <div class="btn-row three"><a class="btn" href="#/a/${e.id}/jahr/${viewYear}">Tabelle</a>
    <button class="btn" data-action="report" data-scope="year" data-kind="pdf">PDF</button>
    <button class="btn" data-action="report" data-scope="year" data-kind="xlsx">Excel</button></div>`,
    'PDF und Excel öffnen sich zuerst als Vorschau. Teilen, senden oder sichern geht von dort aus.');
  html += e.monthlyReportRequired ? monthBox + yearBox : yearBox + monthBox;
  return html;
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

function viewMonthTable(e, m) {
  const travel = e.travelEnabled || state.entries.some(x => x.employerId === e.id && x.route?.kmTenths);
  const list = L.entriesInMonth(state.entries, e.id, m.year, m.month);
  const prev = shiftMonth(m, -1), next = shiftMonth(m, 1);
  let html = header({
    back: { href: `#/a/${e.id}`, label: e.name },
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
  html += `<p class="card-foot">${selectMode ? 'Zeilen antippen, um sie auszuwählen.' : 'Zeile antippen zum Bearbeiten, leeren Tag antippen zum Eintragen. Pause in Minuten.'}</p>`;
  html += `<div class="btn-row"><button class="btn primary" data-action="report" data-scope="month" data-kind="pdf" data-month="${monthKey(m)}">PDF ansehen</button>
    <button class="btn" data-action="report" data-scope="month" data-kind="xlsx" data-month="${monthKey(m)}">Excel ansehen</button></div>`;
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

function viewEmployerSettings(e) {
  const colors = Object.entries(THEMES).map(([k, t]) => [k, t.name]);
  const settings = [...e.monthSettings].sort((a, b) => L.compareMonth(b, a));
  const bal = L.overtimeBalance(e, state.overtime);
  const corrections = state.overtime.filter(t => t.employerId === e.id).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
  const templates = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => [k, t.name]);

  let html = header({ back: { href: `#/a/${e.id}`, label: e.name }, title: 'Einstellungen' }) + `<div data-employer="${e.id}">`;

  html += section('Stammdaten',
    textField('name', 'Name', e.name)
    + textField('street', 'Straße', e.street, 'placeholder="Straße und Nr."')
    + textField('postalCode', 'PLZ', e.postalCode, 'inputmode="numeric"')
    + textField('city', 'Ort', e.city)
    + textField('contactPerson', 'Ansprechpartner', e.contactPerson, 'placeholder="optional"')
    + textField('contractReference', 'Personal-Nr.', e.contractReference, 'placeholder="optional"')
    + textField('costCenter', 'Kostenstelle', e.costCenter, 'placeholder="optional"')
    + selectField('stateCode', 'Bundesland', e.stateCode, STATES)
    + selectField('color', 'Farbe', e.color, colors, true));

  html += section('Abrechnung',
    selectField('template', 'Vorlage', e.template, templates, true)
    + navButton('Vorschau der Vorlage', 'preview-template', `data-template="${e.template}" data-name="${esc(e.name)}"`)
    + (e.template !== 'sauerwald'
      ? toggle('signEmployee', 'Unterschrift Mitarbeiter', e.signEmployee) + toggle('signEmployer', 'Unterschrift Arbeitgeber', e.signEmployer)
      : '')
    + (e.template === 'sauerwald' || e.signEmployee ? toggle('autoSign', 'Unterschrift automatisch einsetzen', e.autoSign) : '')
    + toggle('monthlyReportRequired', 'Monatliche Abrechnung', e.monthlyReportRequired)
    + (e.monthlyReportRequired ? toggle('autoPrepareMonthlyReport', 'Monatsabschluss vorbereiten', e.autoPrepareMonthlyReport) : '')
    + toggle('monthlyLimitEnabled', 'Monatsobergrenze anwenden', e.monthlyLimitEnabled)
    + toggle('travelEnabled', 'Fahrtkosten erfassen', e.travelEnabled),
    [e.template === 'sauerwald' ? 'Der Sauerwald-Zettel hat seine eigene Unterschriftszeile.' : '',
      e.monthlyReportRequired ? '' : 'Ohne monatliche Abrechnung steht auf der Arbeitgeberseite die Jahresabrechnung oben.',
      e.autoSign && !state.settings.signature ? '<span class="warn">Lade zuerst deine Unterschrift in den Einstellungen hoch.</span>' : ''].filter(Boolean).join(' '));

  html += section('Stundenlohn, Grenze, Kilometersatz',
    settings.map(s =>
      `<button class="list-row plain" data-action="edit-month" data-key="${s.year}-${s.month}"><span class="grow">ab ${monthTitle(s)}</span><span class="muted">${L.euro(s.hourlyWageCents)} / Std.</span><span class="chev">›</span></button>`).join('')
    + `<button class="list-row plain accent" data-action="new-month">+ Werte ab einem Monat festlegen</button>`,
    'Ein Eintrag gilt ab seinem Monat, bis ein neuerer folgt.');

  html += section('Standard-Tätigkeiten',
    e.activities.map(a =>
      `<div class="row"><span>${esc(a.title)}</span><button class="del" data-action="del-activity" data-act="${a.id}" aria-label="${esc(a.title)} entfernen">−</button></div>`).join('')
    + `<div class="inline-add"><input id="new-activity" placeholder="Neue Tätigkeit" autocomplete="off"><button data-action="add-activity">Hinzufügen</button></div>`,
    'Erscheinen beim Eintragen als Vorschläge für die Bemerkung.');

  html += `<section id="ueberstunden"><h2 class="card-title">Überstundenkonto</h2><div class="card">
     ${row('Anfangsbestand 01.01.2027', L.hours(e.openingOvertimeMinutes), otClass(e.openingOvertimeMinutes))}
     ${e.openingOvertimeNote ? row('Quelle', e.openingOvertimeNote) : ''}
     ${corrections.map(t => `<div class="row"><span>${t.date ? fmtDate(t.date) : ''} · ${esc(t.note || 'Korrektur')}</span>
        <span class="nowrap ${t.minutes < 0 ? 'negative' : 'muted'}">${L.signedHours(t.minutes)}</span>
        <button class="del" data-action="del-ot" data-id="${t.id}" aria-label="Korrektur entfernen">−</button></div>`).join('')}
     <div class="row"><b>Kontostand</b><b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></div>
     ${navButton('Anfangsbestand ändern', 'ot-opening')}${navButton('Korrektur buchen', 'ot-correct')}${navButton('Kontostand festlegen', 'ot-set')}</div>
     <p class="card-foot">Die Werte lassen sich nur über diese drei Knöpfe ändern. Jede Korrektur bleibt als eigene Zeile sichtbar.</p></section>`;

  html += `<button class="btn" data-action="toggle-archive">${e.archived ? 'Wieder aktivieren' : 'Archivieren'}</button>
    <p class="card-foot">Arbeitgeber werden archiviert statt gelöscht, damit keine Daten verloren gehen.</p></div>`;
  return html;
}

// ---------- App-Einstellungen ----------

function viewSettings() {
  const swatches = Object.entries(THEMES).map(([k, t]) =>
    `<button class="swatch ${k === state.settings.accent ? 'selected' : ''}" data-action="theme" data-theme="${k}" style="--sw:${t.accent}"><span></span>${t.name}</button>`).join('');
  const modes = [['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, t]) =>
    `<button class="${state.settings.appearance === v ? 'selected' : ''}" data-action="appearance" data-value="${v}">${t}</button>`).join('');
  const templates = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => {
    const custom = state.settings.templateTexts?.[k];
    return `<div class="tpl"><div><b>${esc(t.name)}</b>${custom ? ' <small class="accent">angepasst</small>' : ''}<small class="muted">${esc(t.description)}</small></div>
      <div class="btn-row"><button class="btn slim" data-action="preview-template" data-template="${k}">Vorschau</button><button class="btn slim" data-action="edit-template" data-template="${k}">Anpassen</button></div></div>`;
  }).join('');
  const archived = state.employers.filter(e => e.archived);
  const hasExamples = state.entries.some(e => e.example);

  return header({ back: { href: '#/', label: 'Übersicht' }, title: 'Einstellungen' })
    + section('Mitarbeiter', `<label class="field"><span>Name</span><input data-setting="personName" data-label="Name" value="${esc(state.settings.personName)}" placeholder="Vor- und Nachname" autocomplete="name"></label>`,
      'Steht auf allen Stundenzetteln.')
    + section('Unterschrift', (state.settings.signature
        ? `<div class="sig-preview"><img src="${state.settings.signature.dataUrl}" alt="Deine Unterschrift"></div>
           <div class="btn-row"><label class="btn">Ersetzen …<input type="file" id="signature-input" accept="image/png,image/*" class="visually-hidden"></label>
           <button class="btn danger-text" data-action="sig-remove">Entfernen</button></div>`
        : `<label class="btn">Unterschrift hochladen …<input type="file" id="signature-input" accept="image/png,image/*" class="visually-hidden"></label>`),
      'PNG oder Foto der Unterschrift auf weißem Papier. Ränder und heller Hintergrund werden automatisch entfernt. Pro Arbeitgeber einschalten mit „Unterschrift automatisch einsetzen“.')
    + section('Vorlagen', templates,
      'Bei „Anpassen“ lassen sich Überschrift und Hinweistext ändern. Für ein ganz neues Layout ein Foto des gewünschten Zettels schicken, dann wird es als weitere Vorlage eingebaut.')
    + section('Arbeitgeber', `<button class="list-row plain accent" data-action="new-employer">+ Neuer Arbeitgeber</button>`
      + archived.map(e => navLink(`${e.name} (archiviert)`, `#/a/${e.id}/einstellungen`)).join(''))
    + section('Beispieldaten', hasExamples
        ? `<button class="btn danger-text" data-action="examples-remove">Beispieldaten entfernen</button>`
        : `<button class="btn" data-action="examples-load">Beispieldaten für Sauerwald laden</button>`,
      'Erfundene Einträge von Oktober bis Dezember 2026 mit 17 € Stundenlohn, zum Ausprobieren von Tabelle, Stundenzettel und Jahresabrechnung. Sie sind markiert und lassen sich mit einem Tipp wieder entfernen.')
    + section('Erscheinungsbild', `<div class="swatches">${swatches}</div><div class="segmented">${modes}</div>`,
      'Das Symbol auf dem Home-Bildschirm bekommt die Farbe, die beim Hinzufügen eingestellt war.')
    + section('Daten',
      `<button class="btn primary" data-action="backup">Alle Daten sichern</button>
       <label class="btn">Daten wiederherstellen …<input type="file" id="restore-input" accept=".json,application/json" class="visually-hidden"></label>
       ${undoInfo ? `<button class="btn" data-action="undo-restore">Stand vom ${fmtDateTime(undoInfo.savedAt)} zurückholen</button>` : ''}`,
      'Neues iPhone: WorkDesk zum Home-Bildschirm hinzufügen, hier „Daten wiederherstellen“ tippen und die Sicherung aus iCloud Drive wählen. Achtung: Wenn du das WorkDesk-Symbol löschst, löscht iOS auch die Daten. Vorher sichern.')
    + section('Fahrtkosten', `<label class="field"><span>Heimatadresse</span><input data-setting="homeAddress" data-label="Heimatadresse" value="${esc(state.settings.homeAddress)}" autocomplete="street-address"></label>`,
      'Standard-Startadresse für Fahrten.')
    + section('Rundungsregel', `<p class="row-text">Beim Stempeln werden Beginn und Ende getrennt auf die nächste Viertelstunde gerundet (bis Minute 7 ab, ab Minute 8 auf). Die echte Stempelzeit bleibt gespeichert. Bitte prüfe, ob das zu deinen vertraglichen und rechtlichen Vorgaben passt.</p>`)
    + section('Info', row('Version', APP_VERSION) + row('Speicher', persisted ? 'dauerhaft' : 'normal'));
}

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
  else if (e && sub === 'einstellungen') html = viewEmployerSettings(e);
  else if (e && sub === 'monat' && /^\d{4}-\d{2}$/.test(arg || '')) {
    const [y, m] = arg.split('-').map(Number);
    viewMonth = { year: y, month: m };
    html = viewMonthTable(e, viewMonth);
  } else if (e && sub === 'jahr' && /^\d{4}$/.test(arg || '')) {
    viewYear = Number(arg);
    html = viewYearTable(e, viewYear);
  } else if (e) html = viewEmployer(e);
  else if (page === 'einstellungen') html = viewSettings();
  else html = viewHome();
  main.innerHTML = html;
}

/** Arbeitgeber der aktuellen Seite (für Aktionen ohne eigenes data-id). */
const pageEmployer = () => { const [page, id] = route(); return page === 'a' ? employerById(id) : null; };

// ---------- Fenster, Meldungen ----------

function openSheet({ title, body, submitLabel, danger = false, onSubmit }) {
  const dialog = document.getElementById('sheet');
  dialog.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-head"><button type="button" class="link" data-close>Abbrechen</button><strong>${esc(title)}</strong>
    <button type="submit" class="link strong ${danger ? 'danger' : ''}">${esc(submitLabel)}</button></div>
    <p class="error" hidden></p><div class="sheet-body">${body}</div></form>`;
  const form = dialog.querySelector('form');
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  form.onsubmit = async ev => {
    ev.preventDefault();
    const error = await onSubmit(form);
    if (error) {
      const p = form.querySelector('.error');
      p.textContent = error;
      p.hidden = false;
      dialog.scrollTop = 0;
    } else {
      dialog.close();
    }
  };
  dialog.showModal();
  return form;
}

let toastTimer;
function toast(message, error = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3000);
}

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
async function shareFile(blob, name) {
  const types = [blob.type, 'application/octet-stream'];
  const file = types.map(type => new File([blob], name, { type })).find(f => navigator.canShare?.({ files: [f] }));
  if (file) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name !== 'NotAllowedError') throw err;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

let jsPDFPromise = null;
function loadJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  jsPDFPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => resolve(window.jspdf.jsPDF);
    s.onerror = () => { jsPDFPromise = null; reject(new Error('PDF-Modul konnte nicht geladen werden.')); };
    document.head.append(s);
  });
  return jsPDFPromise;
}

let pdfjsPromise = null;
function loadPdfJs() {
  pdfjsPromise ??= import('./vendor/pdfjs/pdf.min.mjs').then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    return m;
  }).catch(err => { pdfjsPromise = null; throw err; });
  return pdfjsPromise;
}

function fmtCell(cell) {
  if (cell === null || cell === undefined || cell === '') return '';
  const v = typeof cell === 'object' ? cell.v : cell;
  const s = typeof cell === 'object' ? cell.s : '';
  if (typeof v === 'number' && /eur/i.test(s)) return L.formatAmount(Math.round(v * 100), 100, 2) + ' €';
  if (typeof v === 'number' && /num/i.test(s)) return L.formatAmount(Math.round(v * 100), 100, 2);
  return String(v);
}

function sheetsHtml(sheets) {
  return sheets.map(sh => `<h3 class="sheet-name">${esc(sh.name)}</h3><div class="table-wrap"><table class="grid xl">${sh.rows.map(r =>
    `<tr>${r.map(c => `<td class="${typeof c === 'object' && c && /bold/i.test(c.s || '') || (typeof c === 'object' && c?.s === 'bold') ? 'b' : ''} ${typeof (c?.v ?? c) === 'number' ? 'num' : ''}">${esc(fmtCell(c))}</td>`).join('')}</tr>`).join('')}</table></div>`).join('');
}

async function renderPdf(blob, body) {
  try {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    body.innerHTML = '';
    const width = Math.max(280, Math.min(body.clientWidth - 24, 900));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      canvas.className = 'pdf-page';
      body.append(canvas);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    }
  } catch (err) {
    body.innerHTML = `<p class="error">Die Vorschau konnte nicht angezeigt werden (${esc(err.message)}). Mit „Teilen“ lässt sich das PDF trotzdem öffnen.</p>`;
  }
}

/** Vorschau im Vollbild; „Teilen“ erst von hier aus. */
function openViewer({ title, blob, fileName, sheets }) {
  const v = document.getElementById('viewer');
  v.innerHTML = `<div class="viewer-head"><button class="link" data-viewer-close>Schließen</button><strong>${esc(title)}</strong>
    <button class="link strong" data-viewer-share>Teilen</button></div><div class="viewer-body"><p class="muted center">Wird geladen …</p></div>`;
  const body = v.querySelector('.viewer-body');
  v.querySelector('[data-viewer-close]').onclick = () => v.close();
  v.querySelector('[data-viewer-share]').onclick = () => {
    shareFile(blob, fileName).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); });
  };
  v.showModal();
  if (sheets) body.innerHTML = sheetsHtml(sheets);
  else renderPdf(blob, body);
}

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
  const json = JSON.stringify(L.makeBackup(state, now), null, 2);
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
async function processSignature(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Die Datei ist kein lesbares Bild.'));
      i.src = url;
    });
    const pre = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * pre));
    c.height = Math.max(1, Math.round(img.naturalHeight * pre));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height);
    const d = pixels.data;
    let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        if (d[i + 3] < 40 || lum > 170) { d[i + 3] = 0; continue; }
        d[i + 3] = Math.min(d[i + 3], Math.round(255 * Math.min(1, (190 - lum) / 90)));
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) throw new Error('Auf dem Bild ist keine Unterschrift zu erkennen.');
    ctx.putImageData(pixels, 0, 0);
    const pad = 4;
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    const cw = Math.min(c.width, maxX + pad + 1) - minX, ch = Math.min(c.height, maxY + pad + 1) - minY;
    const k = Math.min(1, 900 / cw, 300 / ch);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cw * k));
    out.height = Math.max(1, Math.round(ch * k));
    out.getContext('2d').drawImage(c, minX, minY, cw, ch, 0, 0, out.width, out.height);
    return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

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

function timeRow(name, label, value) {
  return `<div class="field time-field"><span>${label}</span>
    <button type="button" class="step" data-shift="${name}" data-by="-15" aria-label="${label} 15 Minuten früher">−15</button>
    <input type="time" name="${name}" value="${esc(value)}">
    <button type="button" class="step" data-shift="${name}" data-by="15" aria-label="${label} 15 Minuten später">+15</button></div>`;
}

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

function monthSheet(employer, existing) {
  const start = existing ? { year: existing.year, month: existing.month } : L.displayMonth(new Date());
  const src = existing || L.settingsFor(employer, start.year, start.month);
  const kind = src?.limitKind || 'earnings';
  const monthOpts = MONTHS.map((n, i) => `<option value="${i + 1}" ${i + 1 === start.month ? 'selected' : ''}>${n}</option>`).join('');
  let yearOpts = '';
  for (let y = 2026; y <= 2040; y++) yearOpts += `<option ${y === start.year ? 'selected' : ''}>${y}</option>`;
  const dis = existing ? 'disabled' : '';

  let body = `<h2 class="card-title">Gültig ab</h2><div class="card">
      <label class="field"><span>Monat</span><select name="month" ${dis}>${monthOpts}</select></label>
      <label class="field"><span>Jahr</span><select name="year" ${dis}>${yearOpts}</select></label></div>
    <h2 class="card-title">Werte</h2><div class="card">
      <label class="field"><span>Stundenlohn €</span><input name="wage" inputmode="decimal" placeholder="z. B. 13,90" value="${src ? L.formatAmount(src.hourlyWageCents, 100, 2) : ''}"></label>`;
  if (employer.monthlyLimitEnabled) {
    body += `<label class="field"><span>Grenze nach</span><select name="limitKind"><option value="earnings" ${kind === 'earnings' ? 'selected' : ''}>Verdienst (€)</option><option value="hours" ${kind === 'hours' ? 'selected' : ''}>Stunden</option></select></label>
      <label class="field"><span>Grenze</span><input name="limit" inputmode="decimal" placeholder="€ oder Stunden" value="${src ? L.formatAmount(src.limitValue, kind === 'earnings' ? 100 : 60, 2) : ''}"></label>`;
  }
  if (employer.travelEnabled) {
    body += `<label class="field"><span>€ pro km</span><input name="rate" inputmode="decimal" placeholder="z. B. 0,30" value="${src ? L.formatAmount(src.kilometerRateMillis, 1000, 3) : ''}"></label>`;
  }
  body += `</div>`;
  if (existing) body += `<button type="button" class="btn danger-text" data-sheet-delete>Diesen Eintrag löschen</button>`;

  const form = openSheet({
    title: existing ? 'Werte korrigieren' : 'Neue Werte', submitLabel: 'Sichern',
    body,
    onSubmit: f => {
      const el = f.elements;
      const limitKind = el.limitKind ? el.limitKind.value : kind;
      const wage = L.parseAmount(el.wage.value, 100);
      const limit = el.limit ? L.parseAmount(el.limit.value, limitKind === 'earnings' ? 100 : 60) : (src?.limitValue ?? 0);
      const rate = el.rate ? L.parseAmount(el.rate.value, 1000) : (src?.kilometerRateMillis ?? 0);
      if (!(wage > 0) || limit === null || rate === null) return 'Bitte einen Stundenlohn größer 0 eingeben und die Zahlen prüfen.';
      const year = existing ? existing.year : Number(el.year.value);
      const month = existing ? existing.month : Number(el.month.value);
      let target = existing || employer.monthSettings.find(m => m.year === year && m.month === month);
      if (!target) {
        target = { ...L.DEFAULT_MONTH, year, month };
        employer.monthSettings.push(target);
      }
      Object.assign(target, { hourlyWageCents: wage, limitKind, limitValue: limit, kilometerRateMillis: rate, updatedAt: new Date().toISOString() });
      commit(`Werte ab ${monthTitle({ year, month })}`);
      render();
    },
  });
  form.querySelector('[data-sheet-delete]')?.addEventListener('click', () => {
    if (!confirm(`Werte ab ${monthTitle(existing)} löschen?`)) return;
    employer.monthSettings = employer.monthSettings.filter(m => m !== existing);
    commit(`Werte ab ${monthTitle(existing)} gelöscht`);
    document.getElementById('sheet').close();
    render();
  });
}

// ---------- Überstunden ----------

function hoursFields(sign, minutes, signLabels) {
  const abs = Math.abs(minutes);
  return `<label class="field"><span>Art</span><select name="sign">
      <option value="plus" ${sign !== 'minus' ? 'selected' : ''}>${signLabels[0]}</option><option value="minus" ${sign === 'minus' ? 'selected' : ''}>${signLabels[1]}</option></select></label>
    <label class="field"><span>Stunden</span><input name="h" inputmode="numeric" value="${Math.floor(abs / 60)}"></label>
    <label class="field"><span>Minuten</span><input name="m" inputmode="numeric" value="${abs % 60}"></label>`;
}

function readHours(el) {
  const h = el.h.value.trim() === '' ? 0 : Number(el.h.value);
  const m = el.m.value.trim() === '' ? 0 : Number(el.m.value);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) return null;
  return (h * 60 + m) * (el.sign.value === 'minus' ? -1 : 1);
}

function overtimeSheet(emp, mode) {
  const bal = L.overtimeBalance(emp, state.overtime);
  if (mode === 'opening') {
    openSheet({
      title: 'Anfangsbestand', submitLabel: 'Sichern',
      body: `<div class="card">${hoursFields(emp.openingOvertimeMinutes < 0 ? 'minus' : 'plus', emp.openingOvertimeMinutes, ['Guthaben', 'Minusstunden'])}
        <label class="field"><span>Quelle</span><input name="note" value="${esc(emp.openingOvertimeNote)}" placeholder="z. B. Liste 2026" autocomplete="off"></label></div>
        <p class="card-foot">Stand zum 01.01.2027, z. B. aus deiner handschriftlichen Liste.</p>`,
      onSubmit: f => {
        const value = readHours(f.elements);
        if (value === null) return 'Bitte ganze Stunden und Minuten (0–59) eintragen.';
        emp.openingOvertimeMinutes = value;
        emp.openingOvertimeNote = f.elements.note.value.trim();
        commit('Anfangsbestand geändert');
        render();
      },
    });
    return;
  }
  const setMode = mode === 'set';
  openSheet({
    title: setMode ? 'Kontostand festlegen' : 'Korrektur buchen', submitLabel: 'Sichern',
    body: `${setMode ? `<p class="card-foot">Aktueller Kontostand: <b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></p>` : ''}
      <div class="card">
      <label class="field"><span>Datum</span><input type="date" name="date" value="${L.dateKey(new Date())}"></label>
      ${hoursFields('plus', 0, setMode ? ['Guthaben', 'Minusstunden'] : ['Plus (dazu)', 'Minus (abziehen)'])}
      <label class="field"><span>Notiz</span><input name="note" placeholder="${setMode ? 'optional' : 'z. B. Ausgleich besprochen'}" autocomplete="off"></label></div>`,
    onSubmit: f => {
      const el = f.elements;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
      const value = readHours(el);
      if (value === null) return 'Bitte ganze Stunden und Minuten (0–59) eintragen.';
      let minutes = value;
      let note = el.note.value.trim();
      if (setMode) {
        minutes = value - bal;
        if (minutes === 0) return 'Der Kontostand ist bereits so.';
        note = note || `Stand festgelegt auf ${L.hours(value)}`;
      } else if (minutes === 0) {
        return 'Bitte Stunden oder Minuten eintragen.';
      }
      state.overtime.push({ id: L.uuid(), employerId: emp.id, date: el.date.value, minutes, note, createdAt: new Date().toISOString() });
      commit(setMode ? 'Kontostand festgelegt' : 'Überstunden korrigiert');
      render();
    },
  });
}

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
  'new-month': b => monthSheet(hostEmployer(b), null),
  'edit-month': b => {
    const e = hostEmployer(b);
    const [y, m] = b.dataset.key.split('-').map(Number);
    monthSheet(e, e.monthSettings.find(s => s.year === y && s.month === m));
  },
  'add-activity': b => addActivity(b.closest('[data-employer]')),
  'del-activity': b => {
    const e = hostEmployer(b);
    e.activities = e.activities.filter(a => a.id !== b.dataset.act);
    commit('Tätigkeit entfernt');
    render();
  },
  'ot-opening': b => overtimeSheet(hostEmployer(b), 'opening'),
  'ot-correct': b => overtimeSheet(hostEmployer(b), 'correct'),
  'ot-set': b => overtimeSheet(hostEmployer(b), 'set'),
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
  } else if (t.id === 'signature-input') {
    handleSignatureFile(t);
  } else if (host && t.dataset.field && (t.type === 'checkbox' || t.tagName === 'SELECT')) {
    employerById(host.dataset.employer)[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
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
