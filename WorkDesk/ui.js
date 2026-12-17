// Allgemeine Bausteine der Oberfläche: Formularteile, Meldungen, Vorschau, Teilen, Unterschrift.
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

export async function shareFile(blob, name) {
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
export function loadJsPDF() {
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
/**
 * Vorschau im Vollbild. Oben rechts „Teilen“ – oder eine eigene Aktion (z. B. „Abrechnen“),
 * die danach mit setShare() auf „Teilen“ umgestellt werden kann.
 */
export function openViewer({ title, blob, fileName, sheets, action }) {
  const v = document.getElementById('viewer');
  v.innerHTML = `<div class="viewer-head"><button class="link" data-viewer-close>Schließen</button><strong>${esc(title)}</strong>
    <button class="link strong ${action ? 'action-btn' : ''}" data-viewer-share>${esc(action ? action.label : 'Teilen')}</button></div><div class="viewer-body"><p class="muted center">Wird geladen …</p></div>`;
  const body = v.querySelector('.viewer-body');
  const button = v.querySelector('[data-viewer-share]');
  const share = (b, name) => () => {
    shareFile(b, name).catch(err => { if (err.name !== 'AbortError') toast('Teilen fehlgeschlagen: ' + err.message, true); });
  };
  v.querySelector('[data-viewer-close]').onclick = () => v.close();
  button.onclick = action ? () => action.onClick() : share(blob, fileName);
  v.showModal();
  if (sheets) body.innerHTML = sheetsHtml(sheets);
  else renderPdf(blob, body);
  return {
    setShare(newBlob, newName, newTitle) {
      button.textContent = 'Teilen';
      button.classList.remove('action-btn');
      button.onclick = share(newBlob, newName);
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

export function timeRow(name, label, value) {
  return `<div class="field time-field"><span>${label}</span>
    <button type="button" class="step" data-shift="${name}" data-by="-15" aria-label="${label} 15 Minuten früher">−15</button>
    <input type="time" name="${name}" value="${esc(value)}">
    <button type="button" class="step" data-shift="${name}" data-by="15" aria-label="${label} 15 Minuten später">+15</button></div>`;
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

