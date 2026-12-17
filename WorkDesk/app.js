import * as L from './logic.js';
import * as store from './store.js';
import * as R from './reports.js';
import * as X from './xlsx.js';

const APP_VERSION = '0.2';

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

const TEMPLATES = [['sauerwald', 'Sauerwald-Zettel'], ['monthly', 'Monatsnachweis'], ['yearly', 'Jahresübersicht']];
const MONTHS = L.MONTH_NAMES;

let state;
let loadFailed = false;
let undoInfo = null;          // Stand vor der letzten Wiederherstellung (bleibt gespeichert)
let persisted = false;
let saveTimer = null;
let undoStack = [];           // Rückgängig für Änderungen von Hand (bis die App geschlossen wird)
let stableSnap = '';
let typing = false;
let viewMonth = L.displayMonth(new Date());
const main = document.getElementById('main');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const colorOf = key => (THEMES[key] || THEMES.blue).accent;
const employerById = id => state.employers.find(e => e.id === id);
const activeEmployers = () => state.employers.filter(e => !e.archived).sort((a, b) => a.name.localeCompare(b.name, 'de'));
const monthTitle = m => `${MONTHS[m.month - 1]} ${m.year}`;
const otClass = minutes => (minutes < 0 ? 'negative' : 'muted');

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

function currentEmployer() {
  const list = activeEmployers();
  return list.find(e => e.id === state.settings.activeEmployerId) || list[0] || null;
}

// ---------- Speichern und Rückgängig ----------

const dataSnap = () => JSON.stringify(L.backupData(state));

function changed() {
  state.meta.changedAt = new Date().toISOString();
  scheduleSave();
  if (!persisted && navigator.storage?.persist) navigator.storage.persist().then(p => { persisted = p; });
}

/** Nach einer abgeschlossenen Änderung: alten Stand merken, speichern. */
function commit(label) {
  endTyping();
  undoStack.push({ label, snap: stableSnap });
  if (undoStack.length > 50) undoStack.shift();
  stableSnap = dataSnap();
  changed();
  updateUndo();
}

/** Beim Tippen: der Stand vor dem ersten Buchstaben wird einmal gemerkt. */
function startTyping(label) {
  if (typing) return;
  typing = true;
  undoStack.push({ label, snap: stableSnap });
  updateUndo();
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
  toast(`Rückgängig: ${last.label}`);
}

function updateUndo() {
  document.querySelectorAll('.undo-btn').forEach(b => {
    b.hidden = undoStack.length === 0;
    b.setAttribute('aria-label', undoStack.length ? `Rückgängig: ${undoStack.at(-1).label}` : 'Rückgängig');
  });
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

function titleBar(html) {
  return `<div class="titlebar"><h1 class="large-title">${html}</h1>
    <button class="undo-btn" data-action="undo" ${undoStack.length ? '' : 'hidden'}>↶ Rückgängig</button></div>`;
}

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

// ---------- Startseite ----------

function viewStart() {
  let html = titleBar('Work<span class="accent">Desk</span>');
  if (!isStandalone()) {
    html += `<div class="banner"><b>Tipp:</b> In Safari auf <b>Teilen → Zum Home-Bildschirm</b> tippen und WorkDesk nur noch von dort öffnen. Safari und das Home-Bildschirm-Symbol haben getrennte Daten.</div>`;
  }
  const emp = currentEmployer();
  if (!emp) {
    return html + section('', `<p class="row-text">Lege zuerst einen Arbeitgeber an.</p><button class="btn primary" data-action="new-employer">Arbeitgeber anlegen</button>`) + backupSection();
  }
  const chips = activeEmployers().map(e =>
    `<button class="chip ${e.id === emp.id ? 'selected' : ''}" data-action="select-employer" data-id="${e.id}" style="--chip:${colorOf(e.color)}">${esc(e.name || 'Ohne Namen')}</button>`).join('');
  html += section('Aktiver Arbeitgeber', `<div class="chips">${chips}</div>`);
  html += stampSection(emp);
  html += entriesSection(emp);
  html += exportSection(emp);
  html += section(`Werte für ${monthTitle(viewMonth)}`, monthRows(emp, viewMonth));
  html += backupSection();
  return html;
}

function stampSection(emp) {
  const r = state.running;
  let body;
  if (r) {
    const re = employerById(r.employerId);
    const raw = new Date(r.rawStart);
    const t = L.timeOfDate(raw);
    body = `<p class="row-text">Eingestempelt bei <b>${esc(re?.name || '?')}</b> seit <b>${t}</b> <span class="muted">(gerundet ${L.roundTime(t)})</span>
      ${L.dateKey(raw) !== L.dateKey(new Date()) ? `<br><span class="warn">seit ${fmtDate(L.dateKey(raw))}</span>` : ''}</p>
      <button class="btn primary big" data-action="stamp-out">Gehen</button>
      <button class="btn subtle" data-action="stamp-cancel">Stempeln verwerfen</button>`;
  } else {
    body = `<button class="btn primary big" data-action="stamp-in">Kommen</button>`;
  }
  body += `<button class="btn" data-action="new-entry">Manuell eintragen</button>`;
  return section('Zeiterfassung', body, r ? '' : `Stempelt bei ${esc(emp.name)}.`);
}

function entriesSection(emp) {
  const list = L.entriesInMonth(state.entries, emp.id, viewMonth.year, viewMonth.month);
  const nav = `<div class="month-nav"><button data-action="month-prev" aria-label="Vormonat">‹</button><strong>${monthTitle(viewMonth)}</strong><button data-action="month-next" aria-label="Nächster Monat">›</button></div>`;
  const rows = list.map(e => {
    const km = e.route?.kmTenths ? ` · ${L.formatAmount(e.route.kmTenths, 10, 1)} km` : '';
    return `<button class="list-row plain entry" data-action="edit-entry" data-id="${e.id}">
      <span class="date">${L.shortDate(e.date)}</span>
      <span class="grow ellipsis">${esc(e.note)}<small class="muted">${L.shortTime(e.start)}–${L.shortTime(e.end)}${e.breakMinutes ? ` · ${e.breakMinutes} min Pause` : ''}${km}</small></span>
      <span class="nowrap">${L.decimalHours(L.entryMinutes(e))} h</span></button>`;
  }).join('');
  let sum = '';
  if (list.length) {
    const minutes = list.reduce((s, e) => s + L.entryMinutes(e), 0);
    const wage = L.settingsFor(emp, viewMonth.year, viewMonth.month)?.hourlyWageCents || 0;
    sum = `<div class="row"><b>Summe</b><b>${L.decimalHours(minutes)} h${wage ? ` · ${L.euro(L.payCents(minutes, wage))}` : ''}</b></div>`;
    if (emp.travelEnabled) {
      const km = list.reduce((s, e) => s + (e.route?.kmTenths || 0), 0);
      const rate = L.settingsFor(emp, viewMonth.year, viewMonth.month)?.kilometerRateMillis || 0;
      sum += row('Fahrten', `${L.formatAmount(km, 10, 1)} km · ${L.euro(L.travelCents(km, rate))}`);
    }
  }
  return section('Einträge', nav + (rows || '<p class="row-text muted">Keine Einträge in diesem Monat.</p>') + sum);
}

function exportSection(emp) {
  const yearly = emp.template === 'yearly';
  const label = yearly ? `Jahresübersicht ${viewMonth.year}` : `Stundenzettel ${monthTitle(viewMonth)}`;
  const hint = state.settings.personName ? '' : ' <a href="#/einstellungen">Deinen Namen für die Zettel eintragen</a>.';
  return section('Abrechnung', `<p class="row-text">${esc(label)}</p>
    <div class="btn-row"><button class="btn primary" data-action="export" data-kind="pdf">PDF</button>
    <button class="btn" data-action="export" data-kind="xlsx">Excel / Numbers</button></div>`,
    'Öffnet das Teilen-Fenster: senden, drucken oder „In Dateien sichern“.' + hint);
}

function monthRows(emp, m) {
  const s = L.settingsFor(emp, m.year, m.month);
  let html = '';
  if (!s) {
    html += `<p class="row-text muted">Noch kein Stundenlohn hinterlegt. <a href="#/arbeitgeber/${emp.id}">Jetzt eintragen</a></p>`;
  } else {
    html += row('Stundenlohn', L.euro(s.hourlyWageCents));
    if (emp.monthlyLimitEnabled) {
      if (s.limitKind === 'hours') {
        html += row('Monatsgrenze', L.hours(s.limitValue));
      } else {
        html += row('Monatsgrenze', L.euro(s.limitValue));
        const max = L.minutesWithin(s.limitValue, s.hourlyWageCents);
        if (max !== null) html += row('entspricht höchstens', L.hours(max));
      }
    }
    if (emp.travelEnabled) html += row('Kilometersatz', L.formatAmount(s.kilometerRateMillis, 1000, 2) + ' €/km');
  }
  const bal = L.overtimeBalance(emp, state.overtime);
  html += `<a class="list-row" href="#/arbeitgeber/${emp.id}"><span class="grow">Überstundenkonto</span><span class="${otClass(bal)}">${L.hours(bal)}</span><span class="chev">›</span></a>`;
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

function viewEmployers() {
  const list = arr => arr.map(e =>
    `<a class="list-row" href="#/arbeitgeber/${e.id}"><span class="dot" style="background:${colorOf(e.color)}"></span><span class="grow">${esc(e.name || 'Ohne Namen')}</span><span class="chev">›</span></a>`).join('');
  const active = activeEmployers();
  const archived = state.employers.filter(e => e.archived);
  return titleBar('Arbeitgeber')
    + section('Aktiv', list(active) || '<p class="row-text muted">Noch keiner angelegt.</p>')
    + (archived.length ? section('Archiviert', list(archived)) : '')
    + `<button class="btn primary" data-action="new-employer">Neuer Arbeitgeber</button>`;
}

function viewEmployer(id) {
  const e = employerById(id);
  if (!e) return `<a class="back" href="#/arbeitgeber">‹ Arbeitgeber</a><p class="muted">Diesen Arbeitgeber gibt es nicht mehr.</p>`;
  const colors = Object.entries(THEMES).map(([k, t]) => [k, t.name]);
  const settings = [...e.monthSettings].sort((a, b) => L.compareMonth(b, a));
  const ot = Math.abs(e.openingOvertimeMinutes);
  const bal = L.overtimeBalance(e, state.overtime);
  const corrections = state.overtime.filter(t => t.employerId === e.id).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));

  let html = `<div class="titlebar"><a class="back" href="#/arbeitgeber">‹ Arbeitgeber</a><button class="undo-btn" data-action="undo" ${undoStack.length ? '' : 'hidden'}>↶ Rückgängig</button></div>
    <h1 class="large-title" id="emp-title">${esc(e.name || 'Ohne Namen')}</h1><div data-employer="${e.id}">`;

  html += section('Stammdaten',
    textField('name', 'Name', e.name)
    + textField('street', 'Straße', e.street, 'placeholder="Straße und Nr."')
    + textField('postalCode', 'PLZ', e.postalCode, 'inputmode="numeric"')
    + textField('city', 'Ort', e.city)
    + textField('contactPerson', 'Ansprechpartner', e.contactPerson, 'placeholder="optional"')
    + textField('contractReference', 'Personal-Nr.', e.contractReference, 'placeholder="optional"')
    + textField('costCenter', 'Kostenstelle', e.costCenter, 'placeholder="optional"')
    + selectField('stateCode', 'Bundesland', e.stateCode, STATES)
    + selectField('color', 'Farbe', e.color, colors));

  html += section('Abrechnung',
    selectField('template', 'Vorlage', e.template, TEMPLATES, true)
    + (e.template !== 'sauerwald'
      ? toggle('signEmployee', 'Unterschrift Mitarbeiter', e.signEmployee) + toggle('signEmployer', 'Unterschrift Arbeitgeber', e.signEmployer)
      : '')
    + toggle('monthlyReportRequired', 'Monatliche Abrechnung', e.monthlyReportRequired)
    + (e.monthlyReportRequired
      ? toggle('autoPrepareMonthlyReport', 'Monatsabschluss vorbereiten', e.autoPrepareMonthlyReport)
      : '<p class="row-text muted">Einträge werden fortlaufend in der Jahresübersicht gesammelt.</p>')
    + toggle('monthlyLimitEnabled', 'Monatsobergrenze anwenden', e.monthlyLimitEnabled)
    + toggle('travelEnabled', 'Fahrtkosten erfassen', e.travelEnabled),
    e.template === 'sauerwald' ? 'Der Sauerwald-Zettel hat seine eigene Unterschriftszeile.' : '');

  html += section('Stundenlohn, Grenze, Kilometersatz',
    settings.map(s =>
      `<button class="list-row plain" data-action="edit-month" data-key="${s.year}-${s.month}"><span class="grow">ab ${monthTitle(s)}</span><span class="muted">${L.euro(s.hourlyWageCents)} / Std.</span><span class="chev">›</span></button>`).join('')
    + `<button class="list-row plain accent" data-action="new-month">+ Werte ab einem Monat festlegen</button>`,
    'Ein Eintrag gilt ab seinem Monat, bis ein neuerer folgt.');

  html += section('Standard-Tätigkeiten',
    e.activities.map(a =>
      `<div class="row"><span>${esc(a.title)}</span><button class="del" data-action="del-activity" data-act="${a.id}" aria-label="${esc(a.title)} entfernen">−</button></div>`).join('')
    + `<div class="inline-add"><input id="new-activity" placeholder="Neue Tätigkeit" autocomplete="off"><button data-action="add-activity">Hinzufügen</button></div>`);

  html += section('Überstundenkonto',
    `<label class="field"><span>Anfangsbestand</span><select data-ot="sign" data-label="Anfangsbestand"><option value="plus" ${e.openingOvertimeMinutes >= 0 ? 'selected' : ''}>Guthaben</option><option value="minus" ${e.openingOvertimeMinutes < 0 ? 'selected' : ''}>Minusstunden</option></select></label>
     <label class="field"><span>Stunden</span><input data-ot="h" data-label="Anfangsbestand" inputmode="numeric" value="${Math.floor(ot / 60)}"></label>
     <label class="field"><span>Minuten</span><input data-ot="m" data-label="Anfangsbestand" inputmode="numeric" value="${ot % 60}"></label>
     ${textField('openingOvertimeNote', 'Quelle', e.openingOvertimeNote, 'placeholder="z. B. Liste 2026"')}
     ${row('Anfangsbestand 01.01.2027', L.hours(e.openingOvertimeMinutes), otClass(e.openingOvertimeMinutes), 'ot-total')}
     ${corrections.map(t => `<div class="row"><span>${t.date ? fmtDate(t.date) : ''} · ${esc(t.note || 'Korrektur')}</span>
        <span class="nowrap ${t.minutes < 0 ? 'negative' : ''}">${L.signedHours(t.minutes)}</span>
        <button class="del" data-action="del-ot" data-id="${t.id}" aria-label="Korrektur entfernen">−</button></div>`).join('')}
     <div class="row"><b>Kontostand</b><b id="ot-balance" class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></div>
     <div class="btn-row"><button class="btn" data-action="ot-correct">Korrektur buchen</button><button class="btn" data-action="ot-set">Stand festlegen</button></div>`,
    'Korrekturen bleiben als eigene Zeilen sichtbar. „Stand festlegen“ bucht die Differenz zum gewünschten Kontostand.');

  html += `<button class="btn" data-action="toggle-archive">${e.archived ? 'Wieder aktivieren' : 'Archivieren'}</button>
    <p class="card-foot">Arbeitgeber werden archiviert statt gelöscht, damit keine Daten verloren gehen.</p></div>`;
  return html;
}

// ---------- Einstellungen ----------

function viewSettings() {
  const swatches = Object.entries(THEMES).map(([k, t]) =>
    `<button class="swatch ${k === state.settings.accent ? 'selected' : ''}" data-action="theme" data-theme="${k}" style="--sw:${t.accent}"><span></span>${t.name}</button>`).join('');
  const modes = [['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, t]) =>
    `<button class="${state.settings.appearance === v ? 'selected' : ''}" data-action="appearance" data-value="${v}">${t}</button>`).join('');

  return titleBar('Einstellungen')
    + section('Mitarbeiter', `<label class="field"><span>Name</span><input data-setting="personName" data-label="Name" value="${esc(state.settings.personName)}" placeholder="Vor- und Nachname" autocomplete="name"></label>`,
      'Steht auf allen Stundenzetteln.')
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
  return location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
}

function render() {
  endTyping();
  const [page = 'start', id] = route();
  let html;
  if (page === 'arbeitgeber' && id) html = viewEmployer(id);
  else if (page === 'arbeitgeber') html = viewEmployers();
  else if (page === 'einstellungen') html = viewSettings();
  else html = viewStart();
  main.innerHTML = html;
  const tab = ['arbeitgeber', 'einstellungen'].includes(page) ? page : 'start';
  document.querySelectorAll('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.page === tab));
}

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

// ---------- Dateien teilen ----------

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

async function exportReport(kind) {
  const emp = currentEmployer();
  if (!emp) return;
  const yearly = emp.template === 'yearly';
  const data = R.reportData(state, emp, viewMonth.year, viewMonth.month, yearly);
  try {
    let blob;
    if (kind === 'pdf') {
      const jsPDF = window.jspdf ? window.jspdf.jsPDF : await loadJsPDF();
      const doc = emp.template === 'sauerwald' ? R.sauerwaldPDF(jsPDF, data) : yearly ? R.yearlyPDF(jsPDF, data) : R.monthlyPDF(jsPDF, data);
      blob = doc.output('blob');
    } else {
      blob = new Blob([X.reportXlsx(data, emp.template)], { type: X.XLSX_MIME });
    }
    await shareFile(blob, R.reportFileName(data, yearly, kind));
  } catch (err) {
    if (err.name !== 'AbortError') toast('Export fehlgeschlagen: ' + err.message, true);
  }
}

// ---------- Wiederherstellen ----------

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
      location.hash = '#/start';
      render();
      toast('Daten wiederhergestellt');
    },
  });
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
function entrySheet(existing, stamp) {
  const emp0 = employerById(existing?.employerId || stamp?.employerId) || currentEmployer();
  const v = existing ? { ...existing }
    : stamp ? { employerId: emp0.id, date: L.dateKey(stamp.rawStart), start: L.roundTime(L.timeOfDate(stamp.rawStart)), end: L.roundTime(L.timeOfDate(stamp.rawEnd)), breakMinutes: 0, note: '', route: null }
    : { employerId: emp0.id, date: L.dateKey(new Date()), start: '', end: '', breakMinutes: 0, note: '', route: null };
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
      const p = L.parseDate(date);
      viewMonth = { year: p.year, month: p.month };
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

function overtimeSheet(emp, mode) {
  const bal = L.overtimeBalance(emp, state.overtime);
  const setMode = mode === 'set';
  openSheet({
    title: setMode ? 'Kontostand festlegen' : 'Korrektur buchen', submitLabel: 'Sichern',
    body: `${setMode ? `<p class="card-foot">Aktueller Kontostand: <b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></p>` : ''}
      <div class="card">
      <label class="field"><span>Datum</span><input type="date" name="date" value="${L.dateKey(new Date())}"></label>
      <label class="field"><span>${setMode ? 'Neuer Stand' : 'Art'}</span><select name="sign">
        <option value="plus">${setMode ? 'Guthaben' : 'Plus (dazu)'}</option><option value="minus">${setMode ? 'Minusstunden' : 'Minus (abziehen)'}</option></select></label>
      <label class="field"><span>Stunden</span><input name="h" inputmode="numeric" value="0"></label>
      <label class="field"><span>Minuten</span><input name="m" inputmode="numeric" value="0"></label>
      <label class="field"><span>Notiz</span><input name="note" placeholder="${setMode ? 'optional' : 'z. B. Ausgleich besprochen'}" autocomplete="off"></label></div>`,
    onSubmit: f => {
      const el = f.elements;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
      const h = el.h.value.trim() === '' ? 0 : Number(el.h.value);
      const m = el.m.value.trim() === '' ? 0 : Number(el.m.value);
      if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) return 'Bitte ganze Stunden und Minuten (0–59) eintragen.';
      const value = (h * 60 + m) * (el.sign.value === 'minus' ? -1 : 1);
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
      commit(setMode ? 'Überstunden-Stand festgelegt' : 'Überstunden korrigiert');
      render();
    },
  });
}

function updateOpening(host) {
  const e = employerById(host.dataset.employer);
  const sign = host.querySelector('[data-ot="sign"]').value;
  const h = parseInt(host.querySelector('[data-ot="h"]').value.replace(/\D/g, ''), 10) || 0;
  const m = Math.min(59, parseInt(host.querySelector('[data-ot="m"]').value.replace(/\D/g, ''), 10) || 0);
  e.openingOvertimeMinutes = (h * 60 + m) * (sign === 'minus' ? -1 : 1);
  const total = document.getElementById('ot-total');
  total.textContent = L.hours(e.openingOvertimeMinutes);
  total.className = otClass(e.openingOvertimeMinutes);
  const bal = L.overtimeBalance(e, state.overtime);
  const balance = document.getElementById('ot-balance');
  balance.textContent = L.hours(bal);
  balance.className = bal < 0 ? 'negative' : '';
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

const hostEmployer = b => employerById(b.closest('[data-employer]').dataset.employer);

const actions = {
  'undo': () => undo(),
  'select-employer': b => { state.settings.activeEmployerId = b.dataset.id; changed(); render(); },
  'month-prev': () => { viewMonth = viewMonth.month === 1 ? { year: viewMonth.year - 1, month: 12 } : { ...viewMonth, month: viewMonth.month - 1 }; render(); },
  'month-next': () => { viewMonth = viewMonth.month === 12 ? { year: viewMonth.year + 1, month: 1 } : { ...viewMonth, month: viewMonth.month + 1 }; render(); },
  'stamp-in': () => {
    const emp = currentEmployer();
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
  'new-entry': () => entrySheet(null, null),
  'edit-entry': b => entrySheet(state.entries.find(e => e.id === b.dataset.id), null),
  'export': b => exportReport(b.dataset.kind),
  'new-employer': () => openSheet({
    title: 'Neuer Arbeitgeber', submitLabel: 'Anlegen',
    body: `<div class="card"><label class="field"><span>Name</span><input name="name" autocomplete="off" placeholder="z. B. Muster GmbH"></label></div>`,
    onSubmit: form => {
      const name = form.elements.name.value.trim();
      if (!name) return 'Bitte einen Namen eingeben.';
      const e = L.newEmployer(name);
      state.employers.push(e);
      if (!state.settings.activeEmployerId) state.settings.activeEmployerId = e.id;
      commit(`Arbeitgeber „${name}“ angelegt`);
      location.hash = '#/arbeitgeber/' + e.id;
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
    render();
  },
  'backup': () => backup(),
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
  if (!b || b.closest('#sheet')) return;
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
    if (t.dataset.field === 'name') document.getElementById('emp-title').textContent = t.value || 'Ohne Namen';
    changed();
  } else if (host && t.dataset.ot && t.tagName !== 'SELECT') {
    startTyping('Anfangsbestand');
    updateOpening(host);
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
  } else if (host && t.dataset.field && (t.type === 'checkbox' || t.tagName === 'SELECT')) {
    employerById(host.dataset.employer)[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
    commit(t.dataset.label || 'Einstellung');
    if ('rerender' in t.dataset) render();
  } else if (host && t.dataset.ot === 'sign') {
    updateOpening(host);
    commit('Anfangsbestand');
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

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
  else if (!document.getElementById('sheet').open && !typing) render(); // z. B. Stempelzeit aktualisieren
});
window.addEventListener('pagehide', () => saveNow());
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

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
  setTimeout(() => loadJsPDF().catch(() => {}), 1500); // vorladen, damit „Teilen“ sofort klappt
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.getElementById('splash').addEventListener('click', ev => ev.currentTarget.classList.add('hide'));
init();
