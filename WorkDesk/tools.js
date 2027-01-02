// Rechenprüfung (Fenster und kurze Meldung) und kleinere Helfer – eigene Datei, damit app.js und extras.js
// unter der Upload-Grenze bleiben.
import * as L from './logic.js';
import { esc, openSheet, toast } from './ui.js';
import { fmtValue } from './check.js';
import * as R from './reports.js';

// ---------- aus app.js ausgelagert (Platz) ----------
/** Überstundentage der gerade offenen Abrechnung (bearbeitbar, bis die Abrechnung neu geöffnet wird). */
export const alloc = { key: '', need: -1, items: [], edited: false, error: null };
export function resetAlloc(key = '', edited = false) { Object.assign(alloc, { key, need: -1, items: [], edited, error: null }); }
/** Für die Tabelle: gültige Überstundentage dieser Abrechnung (gleich nach dem Erzeugen, nicht erst nach der Vorschau). */
export const allocFor = key => (alloc.key === key ? alloc.items.filter(a => a.date && a.minutes > 0) : []);

export function renderAllocList(emptyOk = false) {
  const list = document.getElementById('alloc-list');
  if (!list) return;
  if (emptyOk && !alloc.items.length) { list.innerHTML = ''; return; }
  list.innerHTML = alloc.items.map((a, i) => `<div class="field alloc-row">
      <input type="date" data-alloc="${i}" data-alloc-field="date" value="${esc(a.date)}">
      <input inputmode="decimal" class="alloc-hours" data-alloc="${i}" data-alloc-field="minutes" value="${L.formatAmount(a.minutes, 60, 2)}">
      <span class="muted">h</span><button class="del" data-action="alloc-remove" data-index="${i}" aria-label="Tag entfernen">−</button></div>`).join('')
    || '<p class="row-text muted">Keine freien Tage gefunden. Bitte mit „+ Eigener Überstundentag“ eintragen.</p>';
}

/** Tabelle aus der Abrechnung: Überstundentag ändern/löschen (data-date) oder neu anlegen; data-need = Aufstockung vom Konto. */
function allocFromTable(ctx, sheet, b) {
  const [, eid, , ym] = location.hash.replace(/^#\/?/, '').split('#')[0].split('/');
  const e = ctx.state.employers.find(x => x.id === eid);
  if (!e || alloc.key !== `${eid}:${ym}`) return;
  const [year, month] = ym.split('-').map(Number), need = Number(b.dataset.need) || 0;
  const list = ctx.state.entries.filter(x => x.employerId === eid && x.date.startsWith(ym));
  const i = b.dataset.date ? alloc.items.findIndex(a => a.date === b.dataset.date) : -1;
  const others = alloc.items.filter((_, k) => k !== i);
  const done = () => { alloc.edited = true; ctx.render(); };
  sheet(e, { year, month }, list, others, need - others.reduce((s, a) => s + (a.minutes || 0), 0),
    it => { if (i >= 0) alloc.items[i] = it; else alloc.items.push(it); done(); },
    i >= 0 ? alloc.items[i] : null, () => { alloc.items.splice(i, 1); done(); });
}
/** Vorschläge für die Bemerkung: Standard-Tätigkeiten (★) zuerst, dann auf Wunsch die letzten N anderen. */
export function noteSuggestions(state, emp) {
  const std = emp.activities.map(a => a.title).filter(Boolean);
  const recent = emp.suggestRecent === false ? [] : [...new Set(state.entries.filter(e => e.employerId === emp.id && e.note?.trim())
    .sort((a, b) => (b.date + b.start).localeCompare(a.date + a.start)).map(e => e.note.trim()))].filter(n => !std.includes(n)).slice(0, Number(emp.suggestCount) || 10);
  return [...std.map(t => ({ t, std: true })), ...recent.map(t => ({ t }))];
}

/** Weitere Aktionen (werden in app.js zu den übrigen gelegt). */
export function moreActions(ctx, allocSheet) {
  return {
    'alloc-edit': b => allocFromTable(ctx, allocSheet, b),
    'add-adv-preset': b => { // Standard-Sonderleistung / -Auslage (Einstellungen des Arbeitgebers)
      const kind = b.dataset.kind || 'advance', f = kind === 'special' ? 'specialPresets' : 'advancePresets';
      const e = ctx.state.employers.find(x => x.id === b.dataset.id), input = document.getElementById(`new-${kind}-preset`), title = input?.value.trim();
      if (!e || !title) return toast('Bitte einen Namen eintragen.');
      if ((e[f] ||= []).some(a => a.title.toLowerCase() === title.toLowerCase())) return toast('Gibt es schon.');
      e[f].push({ id: L.uuid(), title });
      ctx.commit(`${kind === 'special' ? 'Standard-Sonderleistung' : 'Standard-Auslage'} „${title}“`); ctx.render();
      document.getElementById(`new-${kind}-preset`)?.focus();
    },
    'del-adv-preset': b => {
      const f = b.dataset.kind === 'special' ? 'specialPresets' : 'advancePresets', e = ctx.state.employers.find(x => x.id === b.dataset.id);
      e[f] = (e[f] || []).filter(a => a.id !== b.dataset.preset);
      ctx.commit('Standard entfernt'); ctx.render();
    },
    'preset-add': () => openSheet({
      title: 'Standardtext', submitLabel: 'Hinzufügen',
      body: `<div class="card"><label class="field"><span>Text</span><input name="t" placeholder="z. B. TL Brilon" autocomplete="off"></label></div>
        <p class="card-foot">Erscheint beim Bearbeiten eines PDFs in der Auswahl.</p>`,
      onSubmit: f => {
        const t = f.elements.t.value.trim();
        if (!t) return 'Bitte einen Text eingeben.';
        if (!ctx.state.settings.presetTexts.includes(t)) ctx.state.settings.presetTexts.push(t);
        ctx.commit(`Standardtext „${t}“ hinzugefügt`);
        ctx.render();
      },
    }),
    'toggle-check': () => { // Klick wird in app.js abgefangen (preventDefault): Wert selbst umschalten und neu zeichnen
      const on = ctx.state.settings.checkEnabled === false;
      ctx.state.settings.checkEnabled = on;
      ctx.commit(on ? 'Rechenprüfung an' : 'Rechenprüfung aus');
      ctx.render();
    },
  };
}

// ---------- Rechenprüfung vor der Vorschau ----------
/** Kurze Meldung unten in der Vorschau (wie „Rückgängig“), nach 2,6 Sekunden weg. */
function showPill(text) {
  let tries = 0;
  const put = () => {
    const viewer = document.querySelector('#viewer[open]');
    if (!viewer) { if (tries++ < 60) setTimeout(put, 50); return; }
    viewer.querySelector('.check-pill')?.remove();
    const el = document.createElement('div');
    el.className = 'check-pill';
    el.setAttribute('role', 'status');
    el.innerHTML = `<b>✓</b> ${esc(text)}`;
    viewer.appendChild(el);
    setTimeout(() => el.classList.add('gone'), 2600);
    setTimeout(() => el.remove(), 3100);
  };
  put();
}

/**
 * Ergebnis der Rechenprüfung auswerten. Stimmt alles: true (Vorschau öffnet, kurze Meldung unten).
 * Sonst Fenster: Stelle mit beiden Zahlen, „Neu berechnen“ (again), „Details kopieren“, „Trotzdem zur Vorschau“.
 */
export function gate(ctx, results, again) {
  if (ctx.state.settings.checkEnabled === false) return Promise.resolve(true);
  const bad = results.filter(r => !r.ok), good = results.filter(r => r.ok);
  if (!bad.length) { showPill(`Prüfung erfolgreich – ${results.length} von ${results.length} Rechnungen stimmen`); return Promise.resolve(true); }
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    const text = [`WorkDesk Rechenprüfung ${new Date().toLocaleString('de-DE')}`, ...bad.map(r => `✗ ${r.label}: gefunden ${fmtValue(r.found, r.unit)}, erwartet ${fmtValue(r.expected, r.unit)}`), ...good.map(r => `✓ ${r.label}`)].join('\n');
    const card = r => {
      const diff = Math.abs(r.found - r.expected);
      return `<h2 class="card-title">${esc(r.label)}</h2><div class="card">
        <div class="row"><span>Gefunden</span><b>${fmtValue(r.found, r.unit)}</b></div>
        <div class="row"><span>Richtig wäre</span><b>${fmtValue(r.expected, r.unit)}</b></div>
        ${diff ? `<div class="row"><b>Differenz</b><b class="negative">${fmtValue(diff, r.unit)}</b></div>` : ''}
        ${r.hint ? `<p class="row-text small muted">Wahrscheinliche Ursache: ${esc(r.hint)}</p>` : ''}
        ${r.date ? `<button type="button" class="list-row plain accent" data-check-goto="${esc(r.date)}"><span class="grow">Zum Tag ${esc(r.date.split('-').reverse().join('.'))}</span><span class="chev">›</span></button>` : ''}</div>`;
    };
    const form = openSheet({
      title: 'Rechenprüfung', submitLabel: 'Neu berechnen',
      body: `<div class="warn-box check-box"><b>⚠ ${bad.length} von ${results.length} Rechnungen ${bad.length === 1 ? 'geht' : 'gehen'} nicht auf.</b> Bitte so noch nicht verschicken.</div>
        ${bad.map(card).join('')}
        <h2 class="card-title">Was tun?</h2><div class="card check-actions">
          <button type="button" class="btn primary" data-check="again">Neu berechnen (empfohlen)</button>
          <p class="row-text small muted">Rechnet mit dem aktuellen Stand neu und prüft noch einmal. Danach erst geht es zur Vorschau.</p>
          <button type="button" class="btn" data-check="copy">Details kopieren</button>
          <p class="row-text small muted">Kopiert die Zahlen als Text – zum Weitergeben, damit der Fehler gefunden wird.</p>
          <button type="button" class="btn danger-text" data-check="anyway">Trotzdem zur Vorschau</button></div>
        <details class="card check-ok"><summary class="row"><span>${good.length} ${good.length === 1 ? 'Rechnung stimmt' : 'Rechnungen stimmen'}</span><span class="chev">›</span></summary>
          ${good.map(r => `<p class="row-text"><span class="ok">✓</span> ${esc(r.label)}</p>`).join('')}</details>`,
      onSubmit: () => { finish(false); setTimeout(again, 0); },
    });
    const dlg = document.getElementById('sheet');
    const close = () => dlg.close();
    dlg.addEventListener('close', () => finish(false), { once: true });
    form.querySelector('[data-check=again]').addEventListener('click', () => { finish(false); close(); setTimeout(again, 0); });
    form.querySelector('[data-check=copy]').addEventListener('click', () => {
      (navigator.clipboard?.writeText(text) || Promise.reject(new Error('x'))).then(() => toast('Details kopiert')).catch(() => { window.prompt('Details zum Kopieren:', text); });
    });
    form.querySelector('[data-check=anyway]').addEventListener('click', () => {
      if (!confirm('Trotzdem zur Vorschau?\n\nMindestens eine Rechnung geht nicht auf. Bitte nur verschicken, wenn du sicher bist, dass die Zahlen stimmen.')) return;
      finish(true); close();
    });
    form.querySelectorAll('[data-check-goto]').forEach(btn => btn.addEventListener('click', () => {
      const d = btn.dataset.checkGoto, host = document.getElementById('closing');
      finish(false); close();
      const eid = host?.dataset.employerId || location.hash.split('/')[2];
      location.hash = `#/a/${eid}/monat/${d.slice(0, 7)}${host ? '/abschluss' : ''}`;
    }));
  });
}

/** Daten für Stundenzettel und Überstundenblatt der Abrechnung (aus app.js ausgelagert). */
export function buildClosingData(state, e, m, c) {
  const monthKey = x => `${x.year}-${String(x.month).padStart(2, '0')}`;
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
  if (d.salary) d.salary.remark = c.note; // Gehalt: Bemerkungen auf der Übersicht
  d.overtime = {
    before: c.before + specialSum, after: c.after, worked: c.worked, paid: c.paid, wageCents: c.wage,
    allocations: c.allocations, credited: c.credited, specials, carryIn, history, period, remark: c.note, banked, settle: L.settleInfo(state, e, monthKey(m), c, false),
    paidCents: L.closingCents(e, c.list, c, c.wage), conv: state.overtime.filter(t => t.employerId === e.id && t.kind === 'wage' && t.date.startsWith(monthKey(m))),
    moves: L.monthMoves(state, e, monthKey(m), c.key),
    date: `${monthKey(m)}-${String(L.daysInMonth(m.year, m.month)).padStart(2, '0')}`,
  };
  return d;
}

/** Jahres- bzw. Saisonabschluss vor dem Ende des Zeitraums: Warnung, die man bestätigen kann. true = weitermachen. */
export function earlyCloseOk(state, e, key, today = L.dateKey(new Date())) {
  const p = L.period(e, key), word = L.yearWord(e);
  const open = L.yearSummary(state, e, key).months.filter(m => m.open).map(m => L.MONTH_NAMES[m.month - 1]);
  if (today >= p.last && !open.length) return true;
  const why = [today < p.last ? `${p.label} läuft noch bis ${p.last.split('-').reverse().join('.')} – spätere Monate fehlen.` : '',
    open.length ? `Noch nicht abgerechnet: ${open.join(', ')} – diese Monate stehen als „offen“ drin.` : ''].filter(Boolean).join('\n');
  return confirm(`${word}abschluss ${p.label} jetzt schon erstellen?\n\n${why}\n\nTrotzdem erstellen? Du kannst ihn später neu erstellen (neue Version).`);
}
