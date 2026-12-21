// Allgemeine Bausteine der Oberfläche: Formularteile, Meldungen, Vorschau, Teilen, Unterschrift.
import { trackModal } from './nav.js';
// Ohne Zugriff auf den App-Zustand.
import * as L from './logic.js';

export const THEMES = {
  blue:   { name: 'Blau',    accent: '#2e7be6', light: '#7cc0fa' },
  green:  { name: 'Grün',    accent: '#1f9d5c', light: '#7fd9a6' },
  violet: { name: 'Violett', accent: '#7a5cdb', light: '#b9a6f5' },
  orange: { name: 'Orange',  accent: '#e07b1f', light: '#f6bd7f' },
  red:    { name: 'Rot',     accent: '#d6454c', light: '#f39a9e' },
  teal:   { name: 'Türkis',  accent: '#14979c', light: '#79d6d9' },
};

export const STATES = [
  ['BW', 'Baden-Württemberg'], ['BY', 'Bayern'], ['BE', 'Berlin'], ['BB', 'Brandenburg'], ['HB', 'Bremen'],
  ['HH', 'Hamburg'], ['HE', 'Hessen'], ['MV', 'Mecklenburg-Vorpommern'], ['NI', 'Niedersachsen'],
  ['NW', 'Nordrhein-Westfalen'], ['RP', 'Rheinland-Pfalz'], ['SL', 'Saarland'], ['SN', 'Sachsen'],
  ['ST', 'Sachsen-Anhalt'], ['SH', 'Schleswig-Holstein'], ['TH', 'Thüringen'],
];

export const MONTHS = L.MONTH_NAMES;
export const GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const colorOf = key => (THEMES[key] || THEMES.blue).accent;
export const monthTitle = m => `${MONTHS[m.month - 1]} ${m.year}`;
export const monthKey = m => `${m.year}-${String(m.month).padStart(2, '0')}`;
export const otClass = minutes => (minutes < 0 ? 'negative' : 'muted');
export const shiftMonth = (m, by) => { const d = new Date(m.year, m.month - 1 + by, 1); return { year: d.getFullYear(), month: d.getMonth() + 1 }; };

export function fmtDateTime(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : 'unbekannt';
}

export function fmtDate(iso) {
  const p = L.parseDate(iso);
  return `${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.${p.year}`;
}

export function isStandalone() {
  return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
}

export function section(title, body, foot = '') {
  return `<section>${title ? `<h2 class="card-title">${esc(title)}</h2>` : ''}<div class="card">${body}</div>${foot ? `<p class="card-foot">${foot}</p>` : ''}</section>`;
}

/** Kopfzeile: Zurück-Link, Titel, rechts optional ein Knopf. */
export function header({ back, title, right = '' }) {
  return `<div class="topbar">${back ? `<a class="back" href="${back.href}">‹ ${esc(back.label)}</a>` : '<span></span>'}${right}</div>
    <h1 class="large-title">${title}</h1>`;
}

export const gearLink = href => `<a class="icon-btn" href="${href}" aria-label="Einstellungen">${GEAR}</a>`;

export const row = (label, value, cls = 'muted', id = '') => `<div class="row"><span>${esc(label)}</span><span class="${cls}" ${id ? `id="${id}"` : ''}>${esc(value)}</span></div>`;

export function textField(field, label, value, extra = '') {
  return `<label class="field"><span>${esc(label)}</span><input data-field="${field}" data-label="${esc(label)}" value="${esc(value)}" autocomplete="off" ${extra}></label>`;
}

export function selectField(field, label, value, options, rerender = false) {
  const opts = options.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('');
  return `<label class="field"><span>${esc(label)}</span><select data-field="${field}" data-label="${esc(label)}" ${rerender ? 'data-rerender' : ''}>${opts}</select></label>`;
}

export function toggle(field, label, checked) {
  return `<label class="row"><span>${esc(label)}</span><input type="checkbox" class="switch" data-field="${field}" data-label="${esc(label)}" data-rerender ${checked ? 'checked' : ''}></label>`;
}

export const navLink = (label, href) => `<a class="list-row" href="${href}"><span class="grow">${esc(label)}</span><span class="chev">›</span></a>`;
export const navButton = (label, action, attrs = '') => `<button class="list-row plain" data-action="${action}" ${attrs}><span class="grow">${esc(label)}</span><span class="chev">›</span></button>`;

export function openSheet({ title, body, submitLabel, danger = false, onSubmit }) {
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
  trackModal(dialog);
  return form;
}

let toastTimer;
export function toast(message, error = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 3000);
}

/**
 * Teilen-Fenster (iPhone) oder Download. Mit `parts` (z. B. Stundenzettel + Überstundenblatt) werden zwei Dateien
 * geteilt – aber nur, wenn das Gerät beide auf einmal senden kann; sonst wie bisher die eine Datei `blob`.
 */
export async function shareFile(blob, name, parts = null) {
  if (parts) {
    const files = parts.map(p => new File([p.blob], p.name, { type: 'application/pdf' }));
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files });
        return;
      } catch (err) {
        if (err.name !== 'NotAllowedError') throw err;
      }
    } else if (!navigator.canShare) { parts.forEach(p => download(p.blob, p.name)); return; } // ohne Teilen-Fenster (PC): zwei Downloads
  }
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
  download(blob, name);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- PDF in zwei Dateien teilen ----------
const pdfStr = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; };
const strBytes = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
export const pdfPageCount = bytes => Number(/\/Type \/Pages[^>]*\/Count (\d+)/.exec(pdfStr(bytes))?.[1] || 0);

/**
 * Nur die Seiten from…to (1-basiert) eines von jsPDF erzeugten PDFs behalten. Geändert werden nur die Seitenliste,
 * die Querverweis-Tabelle und startxref – der Inhalt der Seiten bleibt Byte für Byte gleich (auch bearbeitete Texte).
 */
export function pdfPages(bytes, from, to) {
  const s = pdfStr(bytes);
  const at = s.indexOf('/Type /Pages');
  const objStart = s.lastIndexOf('\n', s.lastIndexOf(' 0 obj', at)) + 1, objEnd = s.indexOf('endobj', at);
  const obj = s.slice(objStart, objEnd);
  const kids = /\/Kids \[([^\]]*)\]/.exec(obj)[1].match(/\d+ 0 R/g).slice(from - 1, to);
  const neu = obj.replace(/\/Kids \[[^\]]*\]/, `/Kids [${kids.join(' ')} ]`).replace(/\/Count \d+/, `/Count ${kids.length}`);
  const delta = neu.length - obj.length;
  const sx = s.lastIndexOf('startxref'), xref = parseInt(s.slice(sx + 9), 10);
  const head = /^xref\s*\n0 (\d+)\s*\n/.exec(s.slice(xref));
  const n = Number(head[1]);
  const rows = s.slice(xref + head[0].length).split('\n').slice(0, n).map(r => {
    const [, off, gen, kind] = /^(\d{10}) (\d{5}) ([nf])/.exec(r);
    return `${String(kind === 'n' && Number(off) > objStart ? Number(off) + delta : Number(off)).padStart(10, '0')} ${gen} ${kind} `;
  });
  const trailer = s.slice(s.indexOf('trailer', xref), sx);
  return strBytes(`${s.slice(0, objStart)}${neu}${s.slice(objEnd, xref)}xref\n0 ${n}\n${rows.join('\n')}\n${trailer}startxref\n${xref + delta}\n%%EOF`);
}

/** Zwei Dateien (Stundenzettel + zweites Blatt) – oder null, wenn es kein zweites Blatt gibt oder nicht geteilt werden soll. */
export function pdfParts(bytes, split, name) {
  if (!split || !bytes) return null;
  const total = pdfPageCount(bytes);
  if (total <= split.main) return null;
  const second = name.includes('Stundenzettel') ? name.replace('Stundenzettel', split.word) : name.replace(/\.pdf$/, `_${split.word}.pdf`);
  const pdf = b => new Blob([b], { type: 'application/pdf' });
  return [{ blob: pdf(pdfPages(bytes, 1, split.main)), name }, { blob: pdf(pdfPages(bytes, split.main + 1, total)), name: second }];
}

let jsPDFPromise = null;
/** Alle Texte im PDF über L.pdfSafe (nur druckbare Zeichen): jedes neue PDF-Dokument bekommt geschützte Text-Funktionen. */
function safeText(JsPDF) {
  if (JsPDF.safe) return JsPDF.safe;
  const fix = t => (typeof t === 'string' ? L.pdfSafe(t) : Array.isArray(t) ? t.map(fix) : t);
  JsPDF.safe = function (...args) {
    const doc = new JsPDF(...args);
    for (const m of ['text', 'splitTextToSize', 'getTextWidth']) {
      const o = doc[m];
      if (typeof o === 'function') doc[m] = function (t, ...r) { return o.call(this, fix(t), ...r); };
    }
    return doc;
  };
  return JsPDF.safe;
}

export function loadJsPDF() {
  if (window.jspdf) return Promise.resolve(safeText(window.jspdf.jsPDF));
  jsPDFPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => resolve(safeText(window.jspdf.jsPDF));
    s.onerror = () => { jsPDFPromise = null; reject(new Error('PDF-Modul konnte nicht geladen werden.')); };
    document.head.append(s);
  });
  return jsPDFPromise;
}

let pdfjsPromise = null;
export function loadPdfJs() {
  pdfjsPromise ??= import('./vendor/pdfjs/pdf.min.mjs').then(m => {
    m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', location.href).href;
    return m;
  }).catch(err => { pdfjsPromise = null; throw err; });
  return pdfjsPromise;
}

export function fmtCell(cell) {
  if (cell === null || cell === undefined || cell === '') return '';
  const v = typeof cell === 'object' ? cell.v : cell;
  const s = typeof cell === 'object' ? cell.s : '';
  if (typeof v === 'number' && /eur/i.test(s)) return L.formatAmount(Math.round(v * 100), 100, 2) + ' €';
  if (typeof v === 'number' && /num/i.test(s)) return L.formatAmount(Math.round(v * 100), 100, 2);
  return String(v);
}

export function sheetsHtml(sheets) {
  return sheets.map(sh => `<h3 class="sheet-name">${esc(sh.name)}</h3><div class="table-wrap"><table class="grid xl">${sh.rows.map(r =>
    `<tr>${r.map(c => `<td class="${typeof c === 'object' && c && /bold/i.test(c.s || '') || (typeof c === 'object' && c?.s === 'bold') ? 'b' : ''} ${typeof (c?.v ?? c) === 'number' ? 'num' : ''}">${esc(fmtCell(c))}</td>`).join('')}</tr>`).join('')}</table></div>`).join('');
}

export async function renderPdf(blob, body) {
  try {
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const width = Math.max(280, Math.min(body.clientWidth - 24, 900));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      const wrap = document.createElement('div');
      wrap.className = 'pdf-wrap';
      wrap.dataset.page = i;
      wrap.dataset.mm = base.width * 25.4 / 72;
      wrap.style.width = `${width}px`;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${width}px`;
      canvas.className = 'pdf-page';
      wrap.append(canvas);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      pages.push(wrap);
    }
    body.replaceChildren(...pages);
  } catch (err) {
    body.innerHTML = `<p class="error">Die Vorschau konnte nicht angezeigt werden (${esc(err.message)}). Mit „Teilen“ lässt sich das PDF trotzdem öffnen.</p>`;
  }
}

/** Antippbare Flächen über jedem Text des PDFs (nur im Bearbeiten-Modus). */
function drawTextHits(body, texts, onPick) {
  for (const wrap of body.querySelectorAll('.pdf-wrap')) {
    wrap.querySelectorAll('.text-hit').forEach(x => x.remove());
    const scale = parseFloat(wrap.style.width) / Number(wrap.dataset.mm);
    for (const t of texts.filter(x => x.page === Number(wrap.dataset.page))) {
      const w = Math.max(t.width, 4) * scale, h = t.size * 0.3528 * 1.25 * scale;
      const left = (t.align === 'right' ? t.x - t.width : t.align === 'center' ? t.x - t.width / 2 : t.x) * scale;
      const top = (t.y - t.size * 0.3528 * 0.95) * scale;
      const hit = document.createElement('button');
      hit.type = 'button';
      hit.className = 'text-hit' + (t.added ? ' added' : t.text !== t.original ? ' changed' : '');
      hit.style.cssText = `left:${left - 2}px;top:${top - 1}px;width:${w + 4}px;height:${h + 2}px`;
      hit.setAttribute('aria-label', `Text bearbeiten: ${t.text}`);
      hit.onclick = ev => { ev.stopPropagation(); onPick(t); };
      wrap.append(hit);
    }
  }
}

/**
 * Zelle (Zeile × Spalte) an einer Stelle des PDFs finden – aus den beim Erzeugen gemerkten Linien und Spaltenbreiten.
 * Ergebnis in mm: { left, right, top, bottom } oder null, wenn dort keine Tabelle/kein Feld ist.
 */
function findCell(geom, page, px, py) {
  if (!geom) return null;
  const lines = geom.lines.filter(l => l.page === page);
  const hz = lines.filter(l => l.y2 - l.y1 < 0.05 && l.x1 - 0.5 <= px && px <= l.x2 + 0.5);
  const vt = lines.filter(l => l.x2 - l.x1 < 0.05 && l.y1 - 0.3 <= py && py <= l.y2 + 0.3);
  const above = hz.filter(l => l.y1 <= py).sort((p, q) => q.y1 - p.y1)[0];
  const below = hz.filter(l => l.y1 > py).sort((p, q) => p.y1 - q.y1)[0];
  if (!(above && below && below.y1 - above.y1 >= 3 && below.y1 - above.y1 <= 16)) {
    // Feld mit Unterstrich, z. B. „Mitarbeiter: ____“
    return below && below.y1 - py <= 7 ? { left: below.x1, right: below.x2, top: below.y1 - 6, bottom: below.y1 } : null;
  }
  const top = above.y1, bottom = below.y1;
  const left = vt.filter(l => l.x1 <= px).sort((p, q) => q.x1 - p.x1)[0];
  const right = vt.filter(l => l.x1 > px).sort((p, q) => p.x1 - q.x1)[0];
  if (left && right) return { left: left.x1, right: right.x1, top, bottom };
  // Spalten ohne senkrechte Linien: Breiten aus derselben Tabelle (zusammenhängende Zeilenlinien)
  const ys = hz.map(l => l.y1).sort((p, q) => p - q);
  let lo = top, hi = bottom;
  for (const y of [...ys].reverse()) if (y < lo && lo - y <= 16) lo = y;
  for (const y of ys) if (y > hi && y - hi <= 16) hi = y;
  const span = geom.spans.filter(c => c.page === page && c.x1 <= px && px < c.x2 && c.y > lo && c.y <= hi + 0.5)
    .sort((p, q) => Math.abs(p.y - py) - Math.abs(q.y - py))[0];
  if (span) return { left: span.x1, right: span.x2, top, bottom };
  return { left: below.x1, right: below.x2, top, bottom };
}

const TIME = /^\d{1,2}:\d{2}$/;
const RANGE = /^\d{1,2}:\d{2}\s*[–-]\s*\d{1,2}:\d{2}$/;
const NUMBER = /^[-+±]?\d+([.,]\d+)?\s*(h|min|km|€|Std\.?)?$/;
/** Art einer Spalte aus ihrem Inhalt, sonst aus der Überschrift: time, range (9:00–13:30), number oder text. */
function columnKind(values, header) {
  const v = values.filter(x => x !== '–' && x !== '-');
  const share = re => v.filter(x => re.test(x)).length / v.length;
  if (v.length) {
    if (share(TIME) >= 0.5) return 'time';
    if (share(RANGE) >= 0.5) return 'range';
    if (share(NUMBER) >= 0.5) return 'number';
    return 'text';
  }
  const h = header.trim().toLowerCase();
  if (/^(von|bis|beginn|ende|kommen|gehen)\b/.test(h)) return 'time';
  if (h === 'zeit') return 'range';
  if (/(stunden|std|8\+|nacht|pause|km|€|tag$)/.test(h)) return 'number';
  return 'text';
}
/**
 * Eingabe vom Ziffernfeld → Uhrzeit (es hat keinen Doppelpunkt).
 * Dezimalstunden: 9,5 → 9:30 · 9,25 → 9:15 · 9,75 → 9:45. Minuten: 9,30 → 9:30 · 930 → 9:30 · 9:30. Nur Stunde: 9 → 9:00.
 */
export function fixTime(s) {
  const t = String(s || '').trim();
  const ok = (h, m) => (h < 24 && m < 60 ? `${h}:${String(m).padStart(2, '0')}` : t);
  let m = t.match(/^(\d{1,2})[,.](\d{1,2})$/);
  if (m) {
    const h = Number(m[1]), f = m[2];
    if (f.length === 1) return ok(h, Math.round(Number(f) * 6));
    if (['25', '50', '75'].includes(f)) return ok(h, Number(f) * 0.6);
    return ok(h, Number(f));
  }
  m = t.match(/^(\d{1,2}):(\d{2})$/) || t.match(/^(\d{1,2})(\d{2})$/);
  if (m) return ok(Number(m[1]), Number(m[2]));
  m = t.match(/^(\d{1,2})$/);
  return m ? ok(Number(m[1]), 0) : t;
}
const toTimeInput = s => { const m = fixTime(s || '').match(/^(\d{1,2}):(\d{2})$/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const fromTimeInput = s => (s ? `${Number(s.slice(0, 2))}:${s.slice(3, 5)}` : '');

// Zoomen mit zwei Fingern nur in der PDF-Vorschau, sonst nirgends (Safari: gesturestart; sonst Mehrfinger-touchmove).
const inPdf = t => t?.closest?.('#viewer .viewer-body');
document.addEventListener('gesturestart', ev => { if (!inPdf(ev.target)) ev.preventDefault(); }, { passive: false });
document.addEventListener('touchmove', ev => { if (ev.touches.length > 1 && !inPdf(ev.target)) ev.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', ev => ev.preventDefault(), { passive: false });

/** Nach dem Reinzoomen ins PDF wieder auf normale Größe (iOS: kurz maximum-scale=1 setzen). */
function resetZoom() {
  const meta = document.querySelector('meta[name=viewport]');
  if (!meta || (window.visualViewport?.scale ?? 1) <= 1.01) return;
  const original = meta.content;
  meta.content = `${original}, maximum-scale=1`;
  setTimeout(() => { meta.content = original; }, 400);
}

const leftEdge = t => t.align === 'right' ? t.x - t.width : t.align === 'center' ? t.x - t.width / 2 : t.x;
const inCell = (t, c) => leftEdge(t) >= c.left - 0.5 && leftEdge(t) < c.right && t.y > c.top && t.y <= c.bottom + 0.5;

/**
 * Vorschau im Vollbild. Oben rechts „Teilen“ – oder eine eigene Aktion (z. B. „Abrechnen“),
 * die danach mit setShare() auf „Teilen“ umgestellt werden kann.
 * Mit `build(overrides)` lassen sich Texte im PDF ändern und leere Zellen beschriften (reiner Text, keine Neuberechnung).
 */
export function openViewer({ title, blob, fileName, sheets, action, build, initial, presets = [], split = null, favorites = [], show = null, final = null }) {
  const v = document.getElementById('viewer');
  v.innerHTML = `<div class="viewer-head"><button class="link" data-viewer-close>Schließen</button><strong>${esc(title)}</strong>
    <button class="link strong ${action ? 'action-btn' : ''}" data-viewer-share>${esc(action ? action.label : 'Teilen')}</button></div>
    ${build ? `<div class="viewer-tools"><button class="mini-btn" data-viewer-edit>✎ Text bearbeiten</button>
      <button class="mini-btn" data-viewer-reset hidden>↺ Original</button>
      <span class="hint" hidden>Text oder leeres Feld antippen.</span></div>` : ''}
    <div class="viewer-body"><p class="muted center">Wird geladen …</p></div>`;
  const body = v.querySelector('.viewer-body');
  const button = v.querySelector('[data-viewer-share]');
  const resetBtn = v.querySelector('[data-viewer-reset]');
  let current = initial || { blob, bytes: null, texts: [], geom: null };
  let overrides = { __added: [] };
  let editing = false, nextId = 1;
  // Teilen: immer das weiße PDF – mit `final` neu erzeugt (gleiche Textänderungen, ohne Vorschau-Markierungen)
  const share = () => {
    const out = final ? final(overrides) : current;
    shareFile(out.blob, fileName, pdfParts(out.bytes, split, fileName)).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); });
  };
  const changes = () => Object.keys(overrides).length - 1 + overrides.__added.length;
  const hits = () => { if (editing) drawTextHits(body, current.texts, pick); };
  const rerender = async () => {
    const scroll = v.scrollTop;
    await renderPdf(current.blob, body);
    v.scrollTop = scroll;
    hits();
  };
  const rebuild = () => {
    current = build(overrides);
    if (resetBtn) resetBtn.hidden = !changes();
    rerender();
  };

  // Vorschläge: was in derselben Spalte schon steht (ohne Überschrift) + eigene Standardtexte aus den Einstellungen.
  function suggestions(page, cell) {
    let col = [], header = '';
    if (cell) {
      // Ausdehnung der Tabelle: zusammenhängende Zeilenlinien über und unter der Zelle
      const ys = current.geom.lines.filter(l => l.page === page && l.y2 - l.y1 < 0.05 && l.x1 - 0.5 <= cell.left + 1 && cell.left + 1 <= l.x2 + 0.5)
        .map(l => l.y1).sort((p, q) => p - q);
      let lo = cell.top, hi = cell.bottom;
      for (const y of [...ys].reverse()) if (y < lo && lo - y <= 16) lo = y;
      for (const y of ys) if (y > hi && y - hi <= 16) hi = y;
      const inCol = current.texts.filter(t => t.page === page && !t.added && leftEdge(t) >= cell.left - 0.5 && leftEdge(t) < cell.right);
      col = inCol.filter(t => !t.bold && t.y > lo && t.y <= hi + 0.5).map(t => t.text);
      // Spaltenüberschrift: oberster Text in der Tabelle oder direkt darüber
      header = inCol.filter(t => t.y >= lo - 3 && t.y <= cell.top + 0.5).sort((p, q) => p.y - q.y)[0]?.text || '';
    }
    const uniq = list => [...new Set(list.map(x => x.trim()).filter(Boolean))];
    col = uniq(col).filter(t => t !== header);
    const kind = columnKind(col, header);
    // Textspalten (z. B. Bemerkung): dazu die Standard-Tätigkeiten des Arbeitgebers (★), ohne Doppelte
    const fav = kind === 'text' ? uniq(favorites).filter(t => !col.includes(t)) : [];
    return { col, fav, own: uniq(presets).filter(t => !col.includes(t) && !fav.includes(t)), kind };
  }
  // Angetipptes Feld markieren (solange das Eingabefenster offen ist) und oberhalb des Fensters zeigen.
  function markField(page, rect) {
    body.querySelectorAll('.field-mark').forEach(x => x.remove());
    const wrap = rect && body.querySelector(`.pdf-wrap[data-page="${page}"]`);
    if (!wrap) return;
    const scale = parseFloat(wrap.style.width) / Number(wrap.dataset.mm);
    const mark = document.createElement('div');
    mark.className = 'field-mark';
    mark.style.cssText = `left:${rect.left * scale - 2}px;top:${rect.top * scale - 2}px;width:${(rect.right - rect.left) * scale + 4}px;height:${(rect.bottom - rect.top) * scale + 4}px`;
    wrap.append(mark);
    setTimeout(() => mark.scrollIntoView({ block: 'start', behavior: 'smooth' }), 450); // nach dem Rauszoomen
    document.getElementById('sheet').addEventListener('close', () => mark.remove(), { once: true });
  }
  const textRect = t => ({ left: leftEdge(t) - 0.6, right: leftEdge(t) + Math.max(t.width, 4) + 0.6, top: t.y - t.size * 0.3528 * 1.05, bottom: t.y + t.size * 0.3528 * 0.3 });

  function textSheet({ title: sheetTitle, value, submitLabel, page, cell, mark, extra = '', onSubmit }) {
    const { col, fav, own, kind } = suggestions(page, cell);
    const opts = list => list.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    // Uhrzeit- und Stundenspalten: Ziffernfeld statt Buchstabentastatur, bei Uhrzeiten zusätzlich das Uhrzeit-Rad.
    const numeric = kind !== 'text';
    const input = numeric
      ? `<label class="field stack"><span>${kind === 'number' ? 'Zahl' : 'Ziffern'}</span><input name="t" class="edit-num" inputmode="decimal" autocomplete="off" value="${esc(value)}"
          placeholder="${kind === 'time' ? 'z. B. 9,5 → 9:30' : kind === 'range' ? 'z. B. 9,00-13,30' : 'z. B. 7,75'}"></label>`
      : `<textarea name="t" rows="2" class="edit-text" placeholder="Freitext">${esc(value)}</textarea>`;
    const [v1, v2] = kind === 'range' ? value.split(/\s*[–-]\s*/) : [value, ''];
    const wheel = (n, label, v) => `<div class="field"><span>${label}</span>${timePicker(n, toTimeInput(v), false)}</div>`;
    const wheels = kind === 'time' ? wheel('w1', 'Uhrzeit (Rad)', v1)
      : kind === 'range' ? wheel('w1', 'Von (Rad)', v1) + wheel('w2', 'Bis (Rad)', v2) : '';
    const select = col.length || fav.length || own.length
      ? `<div class="card"><label class="field"><span>Auswahl</span><select name="pick"><option value="">Text wählen …</option>
          ${col.length ? `<optgroup label="Steht schon in dieser Spalte">${opts(col)}</optgroup>` : ''}
          ${fav.length ? `<optgroup label="★ Standard-Tätigkeiten">${opts(fav)}</optgroup>` : ''}
          ${own.length ? `<optgroup label="Meine Standardtexte">${opts(own)}</optgroup>` : ''}</select></label></div>` : '';
    markField(page, mark || cell);
    const form = openSheet({
      title: sheetTitle, submitLabel,
      body: `${select}<div class="card">${input}${wheels}</div>
        ${extra}<p class="card-foot">Nur der Text im PDF ändert sich. In WorkDesk wird nichts neu berechnet.${own.length ? '' : ' Eigene Standardtexte legst du unter Einstellungen → Standardtexte an.'}</p>`,
      onSubmit: f => {
        if (kind === 'time') f.elements.t.value = fixTime(f.elements.t.value);
        if (kind === 'range') f.elements.t.value = f.elements.t.value.split(/\s*[–-]\s*/).map(fixTime).join('–');
        return onSubmit(f);
      },
    });
    const el = form.elements;
    el.pick?.addEventListener('change', ev => { if (ev.target.value) el.t.value = ev.target.value; });
    const fromWheel = () => {
      el.t.value = kind === 'range' ? [el.w1.value, el.w2.value].map(fromTimeInput).join('–') : fromTimeInput(el.w1.value);
    };
    wireTimePickers(form);
    form.addEventListener('tpchange', fromWheel);
    return form;
  }
  const clean = s => s.replace(/\s*\n\s*/g, ' ').trim();

  function pick(t) {
    resetZoom();
    if (t.added) return editAdded(overrides.__added.find(a => a.id === t.id));
    const cell = findCell(current.geom, t.page, t.x, t.y - t.size * 0.3528 * 0.35);
    const form = textSheet({
      title: 'Text ändern', value: t.text, submitLabel: 'Übernehmen', page: t.page, cell, mark: cell && inCell(t, cell) ? cell : textRect(t),
      extra: t.text !== t.original ? '<button type="button" class="btn" data-orig>Ursprünglichen Text wiederherstellen</button>' : '',
      onSubmit: f => {
        const value = clean(f.elements.t.value);
        if (value === t.original) delete overrides[t.key]; else overrides[t.key] = value;
        rebuild();
      },
    });
    form.querySelector('[data-orig]')?.addEventListener('click', () => {
      delete overrides[t.key];
      document.getElementById('sheet').close();
      rebuild();
    });
  }
  // Text in eine leere Zelle: linksbündig, senkrecht mittig, Schriftgröße wie die Nachbarn in der Zeile.
  function editAdded(a) {
    resetZoom();
    const isNew = !overrides.__added.includes(a);
    const form = textSheet({
      title: isNew ? 'Text einfügen' : 'Eingefügten Text ändern', value: a.text, submitLabel: isNew ? 'Einfügen' : 'Übernehmen', page: a.page, cell: a.cell,
      extra: isNew ? '' : '<button type="button" class="btn danger-text" data-remove>Text entfernen</button>',
      onSubmit: f => {
        a.text = clean(f.elements.t.value);
        const list = overrides.__added;
        if (!a.text) { if (isNew) return; list.splice(list.indexOf(a), 1); } else if (isNew) list.push(a);
        rebuild();
      },
    });
    form.querySelector('[data-remove]')?.addEventListener('click', () => {
      overrides.__added.splice(overrides.__added.indexOf(a), 1);
      document.getElementById('sheet').close();
      rebuild();
    });
  }
  body.addEventListener('click', ev => {
    const wrap = editing && !ev.target.closest('.text-hit') && ev.target.closest('.pdf-wrap');
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    const scale = r.width / Number(wrap.dataset.mm);
    const page = Number(wrap.dataset.page);
    const px = (ev.clientX - r.left) / scale, py = (ev.clientY - r.top) / scale;
    const cell = findCell(current.geom, page, px, py);
    if (!cell) { toast('Hier ist kein Feld. Bitte in eine Zeile oder Spalte tippen.'); return; }
    const filled = current.texts.find(t => t.page === page && inCell(t, cell));
    if (filled) { pick(filled); return; }
    const row = current.texts.filter(t => t.page === page && !t.added && t.y > cell.top && t.y <= cell.bottom + 0.5);
    const h = cell.bottom - cell.top;
    const size = row.length ? Math.min(...row.map(t => t.size)) : Math.max(7, Math.min(11, Math.round(h / 0.3528 * 0.5)));
    const y = (cell.top + cell.bottom) / 2 + size * 0.3528 * 0.35;
    editAdded({ id: nextId++, page, x: cell.left + 1.6, y, size, text: '', cell });
  });
  v.querySelector('[data-viewer-close]').onclick = () => v.close();
  v.addEventListener('close', resetZoom, { once: true }); // auch beim Zurückwischen
  button.onclick = action ? () => action.onClick(current, overrides) : share;
  v.querySelector('[data-viewer-edit]')?.addEventListener('click', ev => {
    editing = !editing;
    ev.currentTarget.classList.toggle('on', editing);
    ev.currentTarget.textContent = editing ? '✓ Fertig' : '✎ Text bearbeiten';
    v.querySelector('.viewer-tools .hint').hidden = !editing;
    if (editing) hits(); else body.querySelectorAll('.text-hit').forEach(x => x.remove());
  });
  resetBtn?.addEventListener('click', () => {
    if (!confirm(`Alle ${changes()} Änderungen im PDF verwerfen und zum Original zurück?`)) return;
    overrides = { __added: [] };
    rebuild();
  });
  v.showModal();
  trackModal(v);
  if (sheets) body.innerHTML = sheetsHtml(sheets);
  else renderPdf(show || current.blob, body); // show: Ansicht mit Markierungen, geteilt wird current
  return {
    setShare(newBlob, newName, newTitle, newBytes = null) {
      current = { ...current, blob: newBlob, bytes: newBytes }; // ohne Bytes: als eine Datei teilen
      final = null;
      fileName = newName;
      button.textContent = 'Teilen';
      button.classList.remove('action-btn');
      button.onclick = share;
      v.querySelector('.viewer-tools')?.remove();
      editing = false;
      body.querySelectorAll('.text-hit').forEach(x => x.remove());
      if (newTitle) v.querySelector('.viewer-head strong').textContent = newTitle;
    },
  };
}

export async function processSignature(file) {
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

export function timeRow(name, label, value, step = 15) {
  return `<div class="field time-field"><span>${label}</span>
    <button type="button" class="step" data-shift="${name}" data-by="-15" aria-label="${label} 15 Minuten früher">−15</button>
    ${timePicker(name, value, true, step)}
    <button type="button" class="step" data-shift="${name}" data-by="15" aria-label="${label} 15 Minuten später">+15</button></div>`;
}

/**
 * Uhrzeit-Auswahl: Stunde und Minute als Auswahllisten (auf dem iPhone ein Drehrad), Minuten in 15er-Schritten.
 * Mit ⌨ lässt sich auf das Ziffernfeld umschalten, um eine genaue Zeit zu tippen (9,5 → 9:30).
 * Der Wert steht im versteckten Feld `name` als HH:MM; Änderungen melden sich mit dem Ereignis „tpchange“.
 */
export function timePicker(name, value, keyboard, step = 15) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  const hh = m ? Number(m[1]) : null, mm = m ? Number(m[2]) : null;
  const mins = Array.from({ length: 60 / step }, (_, i) => i * step); // 00/15/30/45 oder jede Minute
  if (mm !== null && !mins.includes(mm)) mins.push(mm), mins.sort((a, b) => a - b);
  const opt = (v, sel) => `<option value="${v}" ${sel ? 'selected' : ''}>${String(v).padStart(2, '0')}</option>`;
  return `<span class="tp" data-tp="${name}"><input type="hidden" name="${name}" value="${m ? `${String(hh).padStart(2, '0')}:${m[2]}` : ''}">
    <span class="tp-sel"><select class="tp-h" aria-label="Stunde"><option value="">--</option>${Array.from({ length: 24 }, (_, i) => opt(i, i === hh)).join('')}</select><b>:</b><select class="tp-m" aria-label="Minute"><option value="">--</option>${mins.map(v => opt(v, v === mm)).join('')}</select></span>
    ${keyboard ? `<input class="tp-kbd" inputmode="decimal" autocomplete="off" placeholder="9,5" hidden><button type="button" class="tp-toggle" aria-label="Uhrzeit mit Tastatur eintragen">⌨︎</button>` : ''}</span>`;
}

/** Setzt eine Uhrzeit-Auswahl auf HH:MM (z. B. nach −15/+15). */
export function setTimePicker(root, name, value) {
  const tp = root.querySelector(`[data-tp="${name}"]`);
  const m = /^(\d{1,2}):(\d{2})$/.exec(value || '');
  if (!tp || !m) return;
  const hidden = tp.querySelector('input[type=hidden]');
  hidden.value = `${m[1].padStart(2, '0')}:${m[2]}`;
  tp.querySelector('.tp-h').value = String(Number(m[1]));
  const sel = tp.querySelector('.tp-m');
  if (![...sel.options].some(o => o.value === String(Number(m[2])))) sel.add(new Option(m[2], String(Number(m[2]))));
  sel.value = String(Number(m[2]));
  const kbd = tp.querySelector('.tp-kbd');
  if (kbd && kbd !== document.activeElement) kbd.value = `${Number(m[1])}:${m[2]}`;
  tp.dispatchEvent(new Event('tpchange', { bubbles: true }));
}

export function wireTimePickers(root) {
  const fromSelects = tp => {
    const h = tp.querySelector('.tp-h'), mi = tp.querySelector('.tp-m');
    if (h.value === '') return;
    if (mi.value === '') mi.value = '0';
    setTimePicker(root, tp.dataset.tp, `${h.value}:${String(mi.value).padStart(2, '0')}`);
  };
  root.addEventListener('change', ev => { const tp = ev.target.closest('.tp'); if (tp && ev.target.tagName === 'SELECT') fromSelects(tp); });
  root.addEventListener('input', ev => {
    const tp = ev.target.closest('.tp');
    if (!tp) return;
    if (ev.target.tagName === 'SELECT') fromSelects(tp);
    else if (ev.target.classList.contains('tp-kbd')) {
      const t = fixTime(ev.target.value);
      if (/^\d{1,2}:\d{2}$/.test(t) && !/^\d{1,2}$/.test(ev.target.value.trim())) setTimePicker(root, tp.dataset.tp, t);
    }
  }, true);
  root.addEventListener('change', ev => {
    if (!ev.target.classList.contains('tp-kbd')) return;
    const t = fixTime(ev.target.value);
    if (/^\d{1,2}:\d{2}$/.test(t)) { setTimePicker(root, ev.target.closest('.tp').dataset.tp, t); ev.target.value = t; }
  });
  root.addEventListener('click', ev => {
    const b = ev.target.closest('.tp-toggle');
    if (!b) return;
    const tp = b.closest('.tp');
    const kbd = tp.querySelector('.tp-kbd');
    const typing = kbd.hidden;
    kbd.hidden = !typing;
    tp.querySelector('.tp-sel').hidden = typing;
    b.textContent = typing ? '◷' : '⌨︎';
    b.setAttribute('aria-label', typing ? 'Uhrzeit mit Rad wählen' : 'Uhrzeit mit Tastatur eintragen');
    if (typing) { const v = tp.querySelector('input[type=hidden]').value; kbd.value = v ? `${Number(v.slice(0, 2))}:${v.slice(3)}` : ''; kbd.focus(); }
  });
}

export function hoursFields(sign, minutes, signLabels) {
  const abs = Math.abs(minutes);
  return `<label class="field"><span>Art</span><select name="sign">
      <option value="plus" ${sign !== 'minus' ? 'selected' : ''}>${signLabels[0]}</option><option value="minus" ${sign === 'minus' ? 'selected' : ''}>${signLabels[1]}</option></select></label>
    <label class="field"><span>Stunden</span><input name="h" inputmode="numeric" value="${Math.floor(abs / 60)}"></label>
    <label class="field"><span>Minuten</span><input name="m" inputmode="numeric" value="${abs % 60}"></label>`;
}

export function readHours(el) {
  const h = el.h.value.trim() === '' ? 0 : Number(el.h.value);
  const m = el.m.value.trim() === '' ? 0 : Number(el.m.value);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || m < 0 || m > 59) return null;
  return (h * 60 + m) * (el.sign.value === 'minus' ? -1 : 1);
}


/** Stundenanzeige „25,50 von 35,00 h“ mit Balken und Eurobetrag (ohne Stundenlohn). */
export function hoursMeter(worked, limit, wageCents, rightNote = '', cents = null) {
  const dh = L.decimalHours;
  const over = limit !== null && worked > limit;
  const pct = limit ? Math.min(100, Math.round(worked / limit * 100)) : 0;
  const money = wageCents ? `<span class="meter-money">${L.euro(cents ?? L.payCents(worked, wageCents))}</span>` : '';
  const left = limit === null ? ''
    : over ? `<span class="warn">${dh(worked - limit)} h über der Grenze</span>`
    : `<span>noch ${dh(limit - worked)} h frei</span>`;
  return `<div class="meter ${over ? 'over' : ''}">
    <div class="meter-top"><span class="meter-big"><b>${dh(worked)}</b>${limit !== null ? `<span class="meter-of"> von </span><b class="meter-max">${dh(limit)}</b>` : ''}<span class="meter-of"> h</span></span>${money}</div>
    ${limit !== null ? `<div class="meter-bar"><span style="width:${pct}%"></span></div>` : ''}
    ${left || rightNote ? `<div class="meter-sub">${left || '<span></span>'}<span>${rightNote}</span></div>` : ''}
  </div>`;
}
