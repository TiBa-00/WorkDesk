// Oberfläche für die Abrechnungsart „Gehalt“: Monatsübersicht, Extras (Bonus, Trinkgeld …), Jahrestabelle, Abrechnungsseite.
import * as L from './logic.js';
import * as G from './gehalt.js';
import { esc, section, fmtDate, openSheet, monthTitle } from './ui.js';

const row = (k, v, cls = '') => `<div class="row"><span>${k}</span><b class="${cls}">${v}</b></div>`;

/** Kennzahlen eines Monats (Arbeitgeberseite „Dieser Monat“ und Abrechnungsseite). */
export function salaryFacts(m) {
  return row('Gearbeitet', `${L.hours(m.minutes)} <small class="muted">an ${m.days} ${m.days === 1 ? 'Tag' : 'Tagen'}</small>`)
    + row('Gehalt', m.salaryCents ? L.euro(m.salaryCents) : '<span class="warn">nicht eingetragen</span>')
    + (m.extras.length ? m.extras.map(x => row(`<span class="muted">Extra ${fmtDate(x.date).slice(0, 6)} · ${esc(x.note || 'ohne Notiz')}</span>`, `+${L.euro(x.amountCents)}`)).join('') + row('Zusammen', L.euro(m.totalCents)) : '')
    + `<div class="row salary-rate"><span>Stundenlohn</span><b>${G.fmtPerHour(m.perHour)}</b></div>`;
}

/** Arbeitgeberseite: statt Stundenzähler und Überstundenkonto. */
export const salaryStats = (S, e, m) => salaryFacts(G.salaryMonth(S.state, e, m.year, m.month));

/** Liste der Extras im Jahr bzw. in der Saison, zum Ändern und Löschen. */
export function extrasSection(S, e, key) {
  const y = G.salaryYear(S.state, e, key), list = y.months.flatMap(m => m.extras);
  return section(`Extras ${y.per.label}`, (list.map(x => `<button class="list-row plain" data-action="salary-extra" data-id="${e.id}" data-xid="${x.id}"><span class="grow">${fmtDate(x.date)} · ${esc(x.note || 'Extra')}</span><b>+${L.euro(x.amountCents)}</b><span class="chev">›</span></button>`).join('')
    || '<p class="row-text muted">Noch keine Extras.</p>') + `<button class="list-row plain accent" data-action="salary-extra" data-id="${e.id}">€ Extra erhalten …</button>`,
  'Extras kommen zum Gehalt dazu und erhöhen den ausgerechneten Stundenlohn.');
}

/** Tabelle des Jahres: Monate mit Stunden, Gehalt, Extras, Summe und Stundenlohn. */
export function salaryYearCard(S, e, key) {
  const y = G.salaryYear(S.state, e, key);
  const tr = (m, name) => `<tr class="${m.future && !m.minutes ? 'muted' : ''}"><td>${name}${m.closed ? ' <span class="ok">✓</span>' : ''}</td><td class="num">${m.minutes ? L.decimalHours(m.minutes) : '–'}</td><td class="num">${m.totalCents ? L.euro(m.totalCents) : '–'}</td><td class="num"><b>${G.fmtPerHour(m.perHour)}</b></td></tr>`;
  return `<div class="table-wrap"><table class="grid summary salary-table"><thead><tr><th>Monat</th><th class="num">Stunden</th><th class="num">Bekommen</th><th class="num">€/h</th></tr></thead><tbody>
    ${y.months.map(m => tr(m, L.MONTH_NAMES[m.month - 1].slice(0, 3) + (y.per.months[0].month !== 1 ? ` ${String(m.year).slice(2)}` : ''))).join('')}</tbody>
    <tfoot><tr><td><b>${y.per.label}</b></td><td class="num"><b>${L.decimalHours(y.minutes)}</b></td><td class="num"><b>${L.euro(y.totalCents)}</b></td><td class="num"><b>${G.fmtPerHour(y.perHour)}</b></td></tr></tfoot></table></div>
    <p class="card-foot">Bekommen = Gehalt und Extras. Stundenlohn = Bekommen ÷ Stunden. ✓ = Monat abgerechnet.</p>`;
}

/** Abrechnungsseite: nur ansehen, nichts auszuzahlen oder aufs Konto. */
export const salaryClosingFacts = (S, e, m) => section(`Monat ${monthTitle(m)}`, salaryStats(S, e, m),
  'Kein Überstundenkonto: Du bekommst dein festes Gehalt, WorkDesk rechnet daraus den Stundenlohn aus. Die Abrechnung hält den Monat als PDF fest.');

/** „€ Extra erhalten …“: Bonus, Trinkgeld, Weihnachtsgeld – kommt zum Gehalt dazu. */
function extraSheet(ctx, e, old) {
  const today = L.dateKey(new Date());
  const form = openSheet({
    title: old ? 'Extra ändern' : 'Extra erhalten', submitLabel: 'Sichern',
    body: `<div class="card">
      <label class="field"><span>Erhalten am</span><input type="date" name="date" value="${old?.date || today}"></label>
      <label class="field"><span>Betrag €</span><input name="amount" inputmode="decimal" value="${old ? L.formatAmount(old.amountCents, 100, 2) : ''}" placeholder="z. B. 50,00" autocomplete="off"></label>
      <label class="field"><span>Wofür</span><input name="note" value="${esc(old?.note || '')}" placeholder="z. B. Bonus, Trinkgeld" autocomplete="off"></label></div>
      <p class="card-foot">Geld zusätzlich zum Gehalt. Es zählt im Monat, in dem du es bekommen hast, und erhöht dort den Stundenlohn.</p>
      ${old ? '<button type="button" class="btn danger-text" data-sheet-delete>Extra löschen</button>' : ''}`,
    onSubmit: f => {
      const el = f.elements, cents = L.parseAmount(el.amount.value, 100);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
      if (!cents || cents <= 0) return 'Bitte den Betrag eintragen (z. B. 50,00).';
      const item = old || { id: L.uuid(), employerId: e.id, kind: 'received', createdAt: new Date().toISOString() };
      Object.assign(item, { date: el.date.value, amountCents: cents, note: el.note.value.trim() });
      if (!old) (ctx.state.money ||= []).push(item);
      ctx.commit(`Extra: ${L.euro(cents)}`);
      ctx.render();
    },
  });
  form.querySelector('[data-sheet-delete]')?.addEventListener('click', () => {
    ctx.state.money = ctx.state.money.filter(x => x.id !== old.id);
    document.getElementById('sheet').close();
    ctx.commit('Extra gelöscht');
    ctx.render();
  });
}

export const salaryActions = ctx => ({
  'salary-extra': b => extraSheet(ctx, ctx.state.employers.find(x => x.id === b.dataset.id), b.dataset.xid ? (ctx.state.money || []).find(x => x.id === b.dataset.xid) : null),
});
