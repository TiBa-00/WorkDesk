// Seiten, die nur lesen: Einstellungen, Arbeitgeber-Einstellungen, Monatsabschluss, Jahresübersicht.
// S = { state, undoInfo, persisted } aus app.js.
import { HELP_MODULES, KINDS, kindOf } from './tutorial.js';
import { salaryClosingFacts, salaryYearCard, extrasSection } from './gehaltui.js';
import * as G from './gehalt.js';
import * as L from './logic.js';
import {
  THEMES,
  STATES,
  MONTHS,
  esc,
  monthTitle,
  monthKey,
  otClass,
  fmtDateTime,
  fmtDate,
  section,
  header,
  row,
  textField,
  selectField,
  toggle,
  navLink,
  navButton,
  shiftMonth,
  hoursMeter,
} from './ui.js';
import { presetsEditor } from './advances.js';
import { closeNotesHtml, reminderSection, breakdownHtml, dangerZone, closingLinks, logoSection, moneyList, euroAccountSection, pickView, closingView } from './extras.js';

export function closingBase(S, e, m) {
  const key = L.closingKey(e.id, m.year, m.month);
  const list = L.entriesInMonth(S.state.entries, e.id, m.year, m.month);
  const wage = L.settingsFor(e, m.year, m.month)?.hourlyWageCents || 0;
  // eigener Stundenlohn einzelner Einträge: wertgleich in Stunden zum Monatslohn umgerechnet
  const eqOf = x => L.equivMinutes(e, x, wage);
  const worked = list.reduce((s, x) => s + eqOf(x), 0);
  const limit = L.monthLimitMinutes(e, m.year, m.month);
  const reports = L.reportsFor(S.state.reports, e.id, m.year, m.month);
  // Stand zum Monatsende ohne diese Abrechnung – spätere Monate zählen nicht mit (wichtig beim Neu-Abrechnen alter Monate)
  const monthEnd = `${monthKey(m)}-${String(L.daysInMonth(m.year, m.month)).padStart(2, '0')}`;
  const before = L.overtimeBalanceExcept(e, S.state.overtime.filter(t => !t.date || t.date <= monthEnd), key);
  return { key, list, worked, wage, limit, reports, last: reports.at(-1), before, unit: L.unit(e), eqOf, own: list.filter(L.hasOwnWage) };
}


export function viewClosing(S, e, m) {
  const b = closingBase(S, e, m);
  const cap = m2 => (b.limit !== null ? Math.min(L.floorUnit(m2, b.unit), b.limit) : L.floorUnit(m2, b.unit));
  // Konto im Minus: zuerst ausgleichen. Reichen die Stunden, Rest auszahlen (Vorauswahl), sonst nichts auszahlen.
  const deficit = b.before < 0 ? -b.before : 0;
  const settle = deficit && b.worked > deficit ? cap(b.worked - deficit) : 0;
  const paid = cap(b.last ? b.last.paidMinutes : deficit ? settle : b.worked);
  const checks = [];
  if (!b.list.length) checks.push(['Keine Einträge in diesem Monat.', true]);
  if (e.salaried ? !G.salaryCentsFor(e, m.year, m.month) : !b.wage) checks.push([`Für ${monthTitle(m)} ist ${e.salaried ? 'kein Gehalt' : 'kein Stundenlohn'} hinterlegt. <a href="#/a/${e.id}/einstellungen">Eintragen</a>`, true]);
  if (!S.state.settings.personName) checks.push(['Dein Name fehlt noch. <a href="#/einstellungen">Eintragen</a>', true]);
  if (L.runFor(S.state, e.id)?.rawStart.startsWith(monthKey(m))) checks.push(['Du bist noch eingestempelt.', true]);
  if (e.warnNoNote !== false && b.list.some(x => !x.note)) checks.push(['Mindestens ein Eintrag hat keine Bemerkung.', true]);
  const sig = S.state.settings.signature;
  const dh = L.decimalHours;
  const specials = S.state.specials.filter(x => x.employerId === e.id && x.offset && x.date.startsWith(monthKey(m)));
  // Vorschlag mit Stunden- und Euro-Beschriftung (umgeschaltet mit „in Stunden / in Euro“)
  const over = b.limit !== null && L.floorUnit(b.worked, b.unit) > b.limit;
  const chip = (min, label) => {
    const h = `${label}: ${dh(min)} h`, eu = `${label}: ${L.euro(L.payCents(min, b.wage))}`;
    return `<button class="chip plain" data-action="set-paid" data-min="${min}" data-label-h="${esc(h)}" data-label-e="${esc(eu)}">${esc(h)}</button>`;
  };

  let html = header({
    back: { href: `#/a/${e.id}`, label: e.name },
    title: `Abrechnung ${monthTitle(m)}`,
    right: `<a class="pill-btn" href="#/a/${e.id}/monat/${monthKey(m)}/abschluss">Tabelle</a>`,
  });
  html += `<div id="closing" data-employer-id="${e.id}" data-month="${monthKey(m)}" data-mode="hours">`;
  html += section('Prüfung', checks.length ? checks.map(([t, w]) => `<p class="row-text ${w ? 'warn' : ''}">${t}</p>`).join('') : '<p class="row-text"><span class="ok">✓</span> Alles vollständig.</p>');
  if (e.salaried) html += salaryClosingFacts(S, e, m); // Gehalt: nur ansehen, nichts auszuzahlen
  else html += section('Monat',
    hoursMeter(b.worked, b.limit, b.wage, `${b.list.length} ${b.list.length === 1 ? 'Eintrag' : 'Einträge'}`, b.list.reduce((s, x) => s + L.entryCents(e, x), 0))
    + `<div class="mini-facts">
        ${b.limit !== null ? `<span>Grenze ≙ ${L.euro(L.payCents(b.limit, b.wage))}</span>` : ''}
        <span>Stundenlohn ${L.euro(b.wage)}</span>
        <span>Überstundenkonto <b class="${b.before < 0 ? 'negative' : ''}">${L.hours(b.before)}</b></span></div>`);
  if (b.own.length && !e.salaried) html += section('Anderer Stundenlohn', b.own.map(x => `<div class="row"><span>${fmtDate(x.date)} · ${esc(x.note || 'Eintrag')}<small class="muted block">${L.hours(L.entryMinutes(x))} × ${L.euro(x.wageCents)} = ${L.euro(L.entryCents(e, x))}</small></span><b>zählt ${L.hours(b.eqOf(x))}</b></div>`).join(''),
    `Wertgleich in Stunden zu ${L.euro(b.wage)} umgerechnet (auf Viertelstunden aufgerundet, zu deinen Gunsten). So stimmen Grenze, Auszahlung und Überstundenkonto in Euro.`);

  if (e.salaried) { /* Gehalt: nichts auszuzahlen, kein Konto */ } else if (e.payLater) {
    html += section('Buchung',
      row('Gearbeitet', `${dh(b.worked)} h · ${L.euro(b.list.reduce((s, x) => s + L.entryCents(e, x), 0))}`)
      + `<div class="row"><span>Aufs Überstundenkonto</span><b id="close-diff">–</b></div>
         <div class="row"><b>Konto danach</b><b id="close-after">–</b></div>`,
      'Nicht angemeldeter Job: Die ganze Arbeitszeit geht aufs Konto, als wäre noch nichts bezahlt. Kommt Geld, trägst du es auf der Arbeitgeberseite unter „Geld erhalten“ ein.');
  } else html += section('Auszahlung',
    `<div class="segmented"><button class="selected" data-action="paid-mode" data-mode="hours">in Stunden</button><button data-action="paid-mode" data-mode="euro">in Euro</button></div>
     <div class="field" data-paid-input="hours"><span><b>Ausgezahlt (Std.)</b></span><div class="paid-row"><button class="step-btn" data-action="paid-step" data-step="-15" aria-label="0,25 h weniger">−0,25<small class="step-h"> h</small></button><input id="close-paid" inputmode="decimal" aria-label="Ausgezahlt (Std.)" value="${L.formatAmount(paid, 60, 2)}"><button class="step-btn" data-action="paid-step" data-step="15" aria-label="0,25 h mehr">+0,25<small class="step-h"> h</small></button></div></div>
     <div class="field" data-paid-input="euro" hidden><span><b>Ausgezahlt (€)</b></span><div class="paid-row"><button class="step-btn" data-action="paid-step" data-step="-15" aria-label="0,25 h weniger">−0,25<small class="step-h"> h</small></button><input id="close-euro" inputmode="decimal" aria-label="Ausgezahlt (€)" value="${L.formatAmount(L.payCents(paid, b.wage), 100, 2)}"><button class="step-btn" data-action="paid-step" data-step="15" aria-label="0,25 h mehr">+0,25<small class="step-h"> h</small></button></div></div>
     <div class="chips small">
       ${over ? '' : chip(cap(b.worked), 'Gearbeitet')}
       ${b.limit !== null ? chip(b.limit, 'Bis zur Grenze') : ''}
       <button class="chip plain" data-action="set-paid" data-min="0">Nichts auszahlen</button>
       ${settle ? chip(settle, 'Minus ausgleichen, Rest auszahlen') : ''}
       <button class="chip plain accent-chip" data-action="custom-paid">Eigener Wert …</button>
       <a class="chip plain pick-chip" href="#/a/${e.id}/monat/${monthKey(m)}/abschluss/waehlen">Tage in der Tabelle wählen</a></div>
     ${over ? `<button class="over-hint" data-action="pay-over-limit" data-min="${L.floorUnit(b.worked, b.unit)}">⚠ Über der Grenze (${dh(L.floorUnit(b.worked, b.unit))} h) · <u>alle auszahlen</u></button>` : ''}
     <p class="row-text warn small" id="close-capped" hidden></p>
     <div class="row"><span>Ausgezahlt</span><b id="close-amount">–</b></div>
     <p class="row-text small days-info" id="close-days" hidden></p>
     <div class="row"><span>Diesen Monat</span><b id="close-diff">–</b></div>
     <div class="row"><b>Überstundenkonto danach</b><b id="close-after">–</b></div>
     <p class="row-text hint-credit" id="close-credit" hidden>Nichts wird ausgezahlt. Die gearbeiteten Tage erscheinen im Stundenzettel <b>gelb markiert</b> und werden dem Überstundenkonto gutgeschrieben.</p>`,
    `Immer auf volle Viertelstunden abgerundet${b.limit !== null ? ' und nie über der Monatsgrenze (außer du bestätigst es ausdrücklich)' : ''}. Weniger ausgezahlt als gearbeitet → Rest aufs Überstundenkonto. Mehr ausgezahlt → Aufstockung vom Konto.`);

  if (!e.payLater && !e.salaried) html += `<section id="alloc-section" hidden><h2 class="card-title">Überstundenverrechnung (vom Konto ausgezahlt)</h2><div class="card">
      <p class="row-text warn small" id="alloc-msg" hidden></p>
      <div id="alloc-list"></div>
      <div class="row"><span>Summe</span><b id="alloc-sum">–</b></div>
      <div class="btn-row"><button class="btn slim" data-action="alloc-regen">Neu verteilen</button><button class="btn slim" data-action="alloc-add">+ Eigener Überstundentag</button></div></div>
      <p class="card-foot">Vorschlag nach Priorität Samstag, Freitag, Montag, Donnerstag, Dienstag, Mittwoch, Sonntag, nur an freien Tagen${e.allocationOnHolidays ? '' : ', ohne Feiertage'}, je Tag 2 bis ${dh(Math.min(780, e.allocationMaxMinutes || 480))} h in Viertelstunden, zufällig ungleich verteilt („Neu verteilen“ würfelt neu). Im Stundenzettel stehen sie als „Überstundenverrechnung“, ohne Uhrzeit.</p></section>`;

  if (!e.salaried) html += section('Sonderleistungen in diesem Monat',
    (specials.map(x => `<div class="row"><button class="del" data-action="del-special" data-id="${x.id}" aria-label="${esc(x.description)} löschen">−</button><span class="grow">${L.isAdvance(x) ? 'Auslage: ' : ''}${esc(x.description)} · ${L.euro(x.amountCents)}</span><span class="${L.isAdvance(x) ? 'ok' : 'negative'} nowrap">${L.signedHours(-x.minutes)}</span></div>`).join('')
      || '<p class="row-text muted">Keine.</p>')
    + `<button class="list-row plain accent" data-action="new-special" data-id="${e.id}" data-date="${monthKey(m)}-${String(Math.min(new Date().getDate(), L.daysInMonth(m.year, m.month))).padStart(2, '0')}">+ Sonderleistung erfassen</button>`,
    'Bereits mit dem Überstundenkonto verrechnet. Sie erscheinen auf dem Überstunden-Blatt für deinen Chef.');

  // Preis einer Sonderleistung in diesem Monat korrigiert: Erklärung als Bemerkung vorschlagen
  const mk = monthKey(m), fixNotes = S.state.overtime.filter(t => t.employerId === e.id && t.fixOf && t.date.startsWith(mk))
    .map(t => `${t.note}. Der Unterschied von ${L.hours(Math.abs(t.minutes))} wird ${t.minutes > 0 ? 'gutgeschrieben' : 'nachbelastet'}.`);
  html += section('Bemerkung', closeNotesHtml(b.last ? b.last.note || '' : fixNotes.join('\n')),
    `Jede Bemerkung steht als eigener Punkt im Kasten „Bemerkung:“ auf ${e.salaried ? 'der Übersicht' : 'dem Überstunden-Blatt'} und in der Jahresübersicht.`);
  html += section('Unterschrift', sig
    ? `<label class="row"><span>Unterschrift einsetzen</span><input type="checkbox" class="switch" id="close-sign" ${b.last ? (b.last.signed ? 'checked' : '') : 'checked'}></label>`
    : '<p class="row-text muted">Keine Unterschrift hinterlegt. <a href="#/einstellungen">In den Einstellungen hochladen</a>.</p>');
  html += `</div><div class="btn-row"><a class="btn" href="#/a/${e.id}/monat/${monthKey(m)}/abschluss">Tabelle</a><button class="btn primary" data-action="closing-preview">Vorschau</button></div>
    <p class="card-foot">In der Vorschau tippst du oben rechts auf <b>Buchen &amp; senden</b>: Dann wird das PDF archiviert, ${e.salaried ? 'der Monat ist abgerechnet' : 'die Überstunden und die Jahresübersicht werden gebucht'} und das Teilen-Fenster öffnet sich.</p>`;
  return html;
}

export function yearSummaryTable(S, e, year) {
  const s = L.yearSummary(S.state, e, year);
  const dh = L.decimalHours;
  const signed = m => (m > 0 ? '+' : m < 0 ? '-' : '') + dh(Math.abs(m));
  const perMonth = s.wages.length > 1; // Lohn wechselt im Jahr: eigene Spalte
  const p = s.period, season = L.isSeason(e);
  // Neuer Stundenlohn: Umrechnung als eigene Zeile vor dem Monat (Konto und offene Sonderleistungen)
  const convRow = c => {
    const open = L.yearSpecialsReport(S.state, e, year).flatMap(r => (r.conv || []).filter(v => v.date === c.date).map(v => `${esc(r.special.description)} ${dh(v.from)} h auf ${dh(v.to)} h`));
    return `<tr class="conv-row"><td colspan="${perMonth ? 5 : 4}"><b>Neuer Stundenlohn ab ${fmtDate(c.date)}: ${L.euro(c.newWage)} statt ${L.euro(c.oldWage)}</b>
      <small class="muted block">Konto ${signed(c.before)} h = ${signed(c.after)} h (wertgleich)${open.length ? ` · offen: ${open.join(', ')}` : ''}</small></td><td class="num b">${signed(c.minutes)}<small class="stand">${signed(c.balance)}</small></td></tr>`;
  };
  const rows = s.months.map(m => s.conversions.filter(c => c.date.slice(0, 7) === `${m.year}-${String(m.month).padStart(2, '0')}`).map(convRow).join('') + `<tr${m.note ? ' class="has-note"' : ''}><td class="b"><a href="#/a/${e.id}/monat/${m.year}-${String(m.month).padStart(2, '0')}">${MONTHS[m.month - 1]}${season ? ` ${m.year}` : ''}</a></td>
    ${perMonth ? `<td class="num">${(m.worked || m.closed) && m.wage ? L.formatAmount(m.wage, 100, 2) : '–'}</td>` : ''}
    <td class="num">${m.worked || m.closed ? dh(m.worked) : '–'}</td>
    <td class="num ${m.paid !== null ? '' : 'muted'}">${m.paid !== null ? dh(m.paid) : m.open ? 'offen' : '–'}</td>
    <td class="num ${m.sonder ? '' : 'muted'}">${m.sonder ? signed(m.sonder) : '–'}</td>
    <td class="num b ${m.closed && m.overtime < 0 ? 'negative' : ''} ${m.closed ? '' : 'muted'}">${m.closed ? signed(m.overtime) + (m.open ? '*' : '') : m.open ? 'offen' : '–'}${m.balance !== null ? `<small class="stand">${signed(m.balance)}</small>` : ''}</td></tr>${m.note ? `<tr class="note-row"><td colspan="${perMonth ? 6 : 5}">${esc(m.note).replace(/\n/g, '<br>')}</td></tr>` : ''}`).join('');
  return `<h2 class="card-title">${p.word}übersicht${s.wages.length === 1 ? ` · ${L.euro(s.wages[0])}/h` : ''}</h2>
    <div class="table-wrap"><table class="grid summary"><thead><tr><th>Monat</th>${perMonth ? '<th class="num">€/h</th>' : ''}<th class="num">Gearb.</th><th class="num">Ausgez.</th><th class="num">Sond./ Ausl.</th><th class="num">Überst.<small class="stand">Stand</small></th></tr></thead>
    <tbody><tr class="carry-row"><td colspan="${perMonth ? 5 : 4}">Übertrag aus ${p.prevLabel}</td><td class="num"><small class="stand">${signed(s.carryIn)}</small></td></tr>${rows}</tbody><tfoot>
      <tr><td>Stunden</td>${perMonth ? '<td></td>' : ''}<td class="num">${dh(s.totals.worked)}</td><td class="num">${dh(s.totals.paid)}</td><td class="num">${s.totals.sonder ? signed(s.totals.sonder) : '–'}</td><td class="num">${signed(s.totals.overtime + s.conversion)}<small class="stand">${signed(s.endBalance)}</small></td></tr>
      <tr><td>in Euro</td>${perMonth ? '<td></td>' : ''}<td class="num">${L.euro(s.totals.workedCents)}</td><td class="num">${L.euro(s.totals.paidCents)}</td><td></td><td class="num">${L.euro(s.totals.overtimeCents)}</td></tr>
    </tfoot></table></div>
    <p class="card-foot">Überst. = Zu-/Abgang im Monat, darunter klein der Stand am Monatsende. Ausgezahlt = nur abgerechnete Stunden. Sonderleistungen (−) und Auslagen (+) stehen in eigener Spalte und sind in den Überstunden schon verrechnet.${s.months.some(m => m.open) ? ' „offen“: Monat noch nicht abgerechnet.' : ''}${s.months.some(m => m.open && m.closed) ? ' *: nur Sonderleistungen/Auslagen, Arbeit noch nicht abgerechnet.' : ''}</p>
    ${perMonth ? '<p class="card-foot">Der Stundenlohn hat sich im Jahr geändert; Euro-Werte mit dem Lohn des jeweiligen Monats.</p>' : ''}
    <div class="stats card boxed"><div><b class="${s.carryIn < 0 ? 'negative' : ''}">${L.hours(s.carryIn).replace(' h', '')}</b><small>aus ${p.prevLabel}</small></div>
      <div><b>${signed(s.totals.overtime + s.corrections + s.conversion)}</b><small>Überstunden ${p.label}</small></div>
      <div><b class="${s.endBalance < 0 ? 'negative' : ''}">${L.hours(s.endBalance).replace(' h', '')}</b><small>Stand ${fmtDate(p.last)}${s.endBalance && L.carryValue(s).wage ? ` · = ${L.euro(L.carryValue(s).cents)}` : ''}</small></div></div>
    ${s.conversions.map(t => `<div class="warn-box info">Neuer Stundenlohn ab ${fmtDate(t.date)}: Überstundenkonto ${L.hours(t.before)} zu ${L.euro(t.oldWage)} (${L.euro(L.payCents(t.before, t.oldWage))}) wertgleich umgerechnet auf <b>${L.hours(t.after)}</b> zu ${L.euro(t.newWage)}.${roundNote(t)}</div>`).join('')}`;
}


/** Hinweis zur Rundung bei der Lohn-Umrechnung (exakt vs. auf den Takt aufgerundet). */
export const roundNote = t => (Math.abs(t.exact - t.after) > 1e-6 ? ` Genau wären es ${L.formatAmount(Math.round(t.exact / 60 * 100) / 100, 1, 2)} h – auf die Viertelstunde zu deinen Gunsten aufgerundet.` : '');

export function viewEmployerSettings(S, e) {
  const colors = Object.entries(THEMES).map(([k, t]) => [k, t.name]);
  const settings = [...e.monthSettings].sort((a, b) => L.compareMonth(b, a));
  const bal = L.overtimeBalance(e, S.state.overtime);
  const corrections = S.state.overtime.filter(t => t.employerId === e.id && t.kind !== 'payment').sort( // „Geld erhalten“ nur als Summe
    (a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt));
  const payMin = S.state.overtime.filter(t => t.employerId === e.id && t.kind === 'payment').reduce((t, x) => t + x.minutes, 0);
  const templates = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => [k, t.name]);
  const k = kindOf(e), ev = k === 'event', sal = k === 'salary';
  // Schalter mit Erklärung direkt darunter (grau), statt eines langen Textes unter dem ganzen Block
  const tg = (field, label, checked, hint) => toggle(field, label, checked).replace('</span><input', `${hint ? `<small class="muted block">${hint}</small>` : ''}</span><input`);
  const hint = t => (t ? `<p class="set-hint">${t}</p>` : '');
  const noSig = !S.state.settings.signature ? ' <span class="warn">Lade zuerst deine Unterschrift in den allgemeinen Einstellungen hoch.</span>' : '';

  let html = header({ back: { href: `#/a/${e.id}`, label: e.name }, title: 'Einstellungen' }) + `<div data-employer="${e.id}">`;

  // 1. Abrechnungsart: bestimmt, welche Einstellungen darunter überhaupt vorkommen
  const KIND_TEXT = {
    limit: 'Jeden Monat abrechnen. Ausgezahlt wird höchstens bis zur Grenze, der Rest geht aufs Überstundenkonto. In schwachen Monaten wird vom Konto aufgefüllt.',
    monthly: 'Eher selten: eine angemeldete Stelle ohne Stundengrenze. Jeden Monat abrechnen, normalerweise wird alles ausgezahlt. Was du nicht auszahlen lässt, geht aufs Überstundenkonto. Kommt das Geld unregelmäßig, passt „Nicht angemeldeter Job“ besser.',
    later: 'Für Jobs ohne Anmeldung, bei denen das Geld bar oder später kommt, oft nicht genau nach Stunden. Jeden Monat ein Nachweis, die ganze Arbeitszeit geht aufs Überstundenkonto. Kommt Geld, trägst du es mit „€ Geld erhalten …“ ein: WorkDesk rechnet es in Stunden um und zieht es ab, du siehst jederzeit, was noch offen ist.',
    yearly: 'Für Jobs mit wenigen Einsätzen oder Arbeitstagen im Jahr. Keine Monatsabrechnung: Zeiten sammeln und einmal im Jahr abrechnen. ' + (e.template === 'yearly'
      ? 'Geldeingänge buchst du jederzeit mit „€ Geld erhalten …“ auf der Seite des Arbeitgebers, der Stand wird in Euro geführt.'
      : 'Damit du Geldeingänge jederzeit buchen kannst und der Stand in Euro geführt wird, wähle unten die Vorlage „Jahresübersicht“.'),
    salary: 'Du bekommst jeden Monat ein festes Gehalt und schreibst deine Stunden auf. WorkDesk rechnet daraus deinen Stundenlohn aus (Gehalt und Extras ÷ Stunden). Jeden Monat eine Abrechnung als PDF zum Ansehen, dazu Monats- und Jahresübersicht. Kein Überstundenkonto, keine Grenze.',
    event: 'Kein Stundenlohn, keine Abrechnung, kein Überstundenkonto. Du legst Events an (z. B. „Schützenfest Brilon“), buchst darauf und trägst das Geld ein, das du dafür bekommst.',
  };
  html += section('Abrechnungsart', `<div class="kind-list">${Object.entries(KINDS).map(([v, x]) =>
    `<label class="kind-opt"><input type="radio" name="emp-kind" value="${v}" ${v === k ? 'checked' : ''}><span><b>${x.label}</b><small class="muted block">${x.hint}</small></span></label>`).join('')}</div>`,
  `${KIND_TEXT[k]} Beim Wechsel bleiben alle Einträge erhalten. Darunter stehen nur die Einstellungen, die zu dieser Art passen.`);

  // 2. Geld: Werte ab einem Monat
  if (!ev) html += section([sal ? 'Gehalt' : 'Stundenlohn', k === 'limit' && 'Grenze', e.travelEnabled && 'Kilometersatz'].filter(Boolean).join(', '),
    settings.map(s =>
      `<button class="list-row plain" data-action="edit-month" data-key="${s.year}-${s.month}"><span class="grow">ab ${monthTitle(s)}</span><span class="muted">${sal ? `${L.euro(s.salaryCents || 0)} im Monat` : `${L.euro(s.hourlyWageCents)} / Std.`}</span><span class="chev">›</span></button>`).join('')
    + `<button class="list-row plain accent" data-action="new-month">+ ${sal ? 'Gehalt' : 'Werte'} ab einem Monat festlegen</button>`,
    'Ein Eintrag gilt ab seinem Monat, bis ein neuerer folgt. Lohnerhöhung: einfach einen neuen Monat anlegen, ältere Monate bleiben richtig.');

  // 3. Zeiterfassung
  const starts = [['', 'Aus']];
  for (let mins = 300; mins <= 720; mins += 15) starts.push([L.minutesToTime(mins), `${L.minutesToTime(mins)} Uhr`]);
  html += section('Zeiterfassung',
    tg('quarterHours', 'Viertelstunden-Takt', e.quarterHours !== false, e.quarterHours !== false
      ? `Stempelzeiten auf die Viertelstunde gerundet, Uhrzeiten in 15-Minuten-Schritten${ev || sal ? '' : ', Auszahlung auf Viertelstunden abgerundet'}.`
      : `Minutengenau: keine Rundung beim Stempeln, Uhrzeiten in Minuten${ev || sal ? '' : ', Auszahlung auf die Minute'}.`)
    + selectField('defaultStart', 'Standard-Beginn', e.defaultStart || '', starts, true)
    + hint(e.defaultStart
      ? `Neben „Kommen“ gibt es zusätzlich „Gehen“: Ein Tipp darauf trägt ${e.defaultStart} Uhr bis jetzt ein, vor dem Sichern änderbar. „Kommen“ stempelt wie immer. „Manuell eintragen“ ist mit ${e.defaultStart} Uhr vorausgefüllt.`
      : 'Mit festem Beginn gibt es neben „Kommen“ zusätzlich „Gehen“, das ab dem Standard-Beginn bis jetzt einträgt – praktisch, wenn du das Einstempeln vergessen hast.')
    + (ev ? '' : tg('travelEnabled', 'Fahrtkosten erfassen', e.travelEnabled,
      'Pro Eintrag Kilometer eintragen oder die Strecke ab deiner Heimatadresse ausrechnen lassen. Kilometergeld als eigene Spalte, kommt mit in die Abrechnung.')));

  // 4. Stundenzettel bzw. Einsatznachweis
  if (ev) html += section('Einsatznachweis', tg('autoSign', 'Unterschrift automatisch einsetzen', !!e.autoSign,
    'Setzt Datum und deine Unterschrift in die Einsatznachweise (einzelne Buchung oder ganzes Event).' + (e.autoSign ? noSig : '')));
  else html += section(k === 'later' ? 'Stundenzettel und Verrechnung' : 'Stundenzettel',
    (sal ? '' : selectField('template', 'Vorlage', e.template, templates, true)
    + navButton('Vorschau der Vorlage', 'preview-template', `data-template="${e.template}" data-name="${esc(e.name)}"`))
    + (e.template !== 'sauerwald'
      ? tg('signEmployee', 'Unterschriftszeile Mitarbeiter', e.signEmployee, 'Leere Zeile „Datum, Unterschrift Mitarbeiter“ unten auf dem Zettel.')
        + tg('signEmployer', 'Unterschriftszeile Arbeitgeber', e.signEmployer, 'Leere Zeile „Datum, Unterschrift Arbeitgeber“ zum Gegenzeichnen.')
      : hint('Der Sauerwald-Zettel hat seine eigene Unterschriftszeile.'))
    + (e.template === 'sauerwald' || e.signEmployee ? tg('autoSign', 'Unterschrift automatisch einsetzen', e.autoSign, 'Setzt das heutige Datum und deine hinterlegte Unterschrift in die Mitarbeiter-Zeile.' + (e.autoSign ? noSig : '')) : '')
    + (k === 'yearly' ? '' : tg('splitPdf', k === 'later' ? 'Verrechnungsblatt als eigene PDF' : sal ? 'Übersicht als eigene PDF' : 'Überstundenblatt als eigene PDF', !!e.splitPdf,
      'Beim Senden zwei Dateien (Stundenzettel und zweites Blatt), wenn das Gerät beide auf einmal teilen kann, sonst eine. Die Vorschau bleibt gleich.'))
    + selectField('seasonStart', 'Jahresbericht beginnt im', String(L.seasonStart(e)), MONTHS.map((n, i) => [String(i + 1), n]), true)
    + hint(L.isSeason(e) ? `Saison ${MONTHS[L.seasonStart(e) - 1]} bis ${MONTHS[(L.seasonStart(e) + 10) % 12]}: Aus „Jahresbericht“ wird „Saisonbericht“, Übertrag und Abschluss gelten für die Saison.`
      : 'Januar = normales Kalenderjahr. Ein anderer Monat macht daraus eine Saison, z. B. November bis Oktober.'));

  // 5. Bemerkungen
  html += section('Bemerkungen',
    e.activities.map(a =>
      `<div class="row"><span>★ ${esc(a.title)}</span><button class="del" data-action="del-activity" data-act="${a.id}" aria-label="${esc(a.title)} entfernen">−</button></div>`).join('')
    + `<div class="inline-add"><input id="new-activity" placeholder="Neue Standard-Tätigkeit" autocomplete="off"><button data-action="add-activity">Hinzufügen</button></div>`
    + tg('warnNoNote', 'Warnen, wenn keine Bemerkung eingetragen ist', e.warnNoNote !== false, ev ? 'Fragt beim Buchen nach, wenn die Bemerkung fehlt.' : 'Fragt beim Buchen nach und zeigt in der Abrechnung „Mindestens ein Eintrag hat keine Bemerkung“.')
    + tg('suggestRecent', 'Zuletzt verwendete zusätzlich vorschlagen', e.suggestRecent !== false, 'Unter den Standard-Tätigkeiten erscheinen deine letzten eigenen Bemerkungen zum Antippen.')
    + (e.suggestRecent !== false ? `<label class="field"><span>Wie viele</span><select data-field="suggestCount" data-label="Anzahl Vorschläge">${[3, 5, 10, 15, 20].map(v => `<option value="${v}" ${v === (Number(e.suggestCount) || 10) ? 'selected' : ''}>die letzten ${v}</option>`).join('')}</select></label>` : ''),
    'Standard-Tätigkeiten (★) stehen beim Buchen immer zuerst.');

  // 6. Sonderleistungen und Auslagen
  if (!ev && !sal) html += section('Sonderleistungen und Auslagen', presetsEditor(e, 'special') + presetsEditor(e, 'advance')
    + tg('recentSpecialsEnabled', 'Die 5 zuletzt benutzten vorschlagen', e.recentSpecialsEnabled !== false, 'Zusätzlich zu den Standards (★), für Sonderleistungen und Auslagen.')
    + tg('advancesEnabled', 'Knopf „€ Auslage …“ auf der Arbeitgeberseite', L.advancesOn(e), k === 'yearly'
      ? 'Schnellwahl unter „Zeiterfassung“. Die Auslage erhöht „Auszuzahlen“ und steht mit Name und Notiz in der Jahresübersicht.'
      : k === 'monthly' ? 'Schnellwahl unter „Zeiterfassung“. Ohne Grenze in Euro: kommt mit der nächsten Abrechnung zur Auszahlung dazu.'
        : 'Schnellwahl unter „Zeiterfassung“. Sofort in Stunden umgerechnet (aufgerundet, zu deinen Gunsten) und dem Überstundenkonto gutgeschrieben.'),
    'Auslagen gibt es immer auch auf der Seite „Sonderleistungen“, der Schalter blendet nur die Schnellwahl ein.');

  // 7. Überstunden bzw. Stand in Euro
  if (!ev && !sal && e.template === 'yearly') html += euroAccountSection(S, e);
  else if (!ev && !sal) {
    if (k !== 'later') html += section('Überstunden genommen',
      `<label class="field"><span>Höchstens pro Tag</span><select data-field="allocationMaxMinutes" data-label="Ausgleich pro Tag">${[240, 360, 480, 600, 780].map(v => `<option value="${v}" ${v === (e.allocationMaxMinutes || 480) ? 'selected' : ''}>${v / 60} Std.</option>`).join('')}</select></label>`
      + tg('allocationOnHolidays', 'Auch an Feiertagen', e.allocationOnHolidays, 'Feiertage nach dem Bundesland in den Stammdaten.'),
      'Wird mehr ausgezahlt als gearbeitet, verteilt WorkDesk die Stunden vom Konto auf freie Tage: mindestens 2 Stunden pro Tag, höchstens so viel wie oben eingestellt.');
    html += `<section id="ueberstunden"><h2 class="card-title">Überstundenkonto</h2><div class="card">
     ${row('Übernommene Überstunden', L.hours(e.openingOvertimeMinutes), otClass(e.openingOvertimeMinutes))}
     ${e.openingOvertimeNote ? row('Quelle', e.openingOvertimeNote) : ''}
     ${corrections.map(t => `<div class="row"><span>${t.date ? fmtDate(t.date) : ''} · ${esc(t.note || 'Korrektur')}</span>
        <span class="nowrap ${t.minutes < 0 ? 'negative' : 'muted'}">${L.signedHours(t.minutes)}</span>
        ${t.kind === 'wage' ? '<span class="muted">auto</span>' : `<button class="del" data-action="del-ot" data-id="${t.id}" aria-label="Korrektur entfernen">−</button>`}</div>`).join('')}
     ${payMin ? row('Abgezogen durch „Geld erhalten“', L.signedHours(payMin), 'negative') : ''}
     <div class="row"><b>Kontostand</b><b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b></div>
     ${navButton('Übernommene Überstunden ändern', 'ot-opening')}${navButton('Korrektur buchen', 'ot-correct')}${navButton('Kontostand festlegen', 'ot-set')}</div>
     <p class="card-foot">Die Werte lassen sich nur über diese drei Knöpfe ändern. Jede Korrektur bleibt als eigene Zeile sichtbar.</p></section>`;
  }

  // 8. Erinnerung
  html += ev ? section('Erinnerung', selectField('payReminderWeeks', 'Geld fehlt – erinnern', String(e.payReminderWeeks ?? 4),
    [['0', 'nie'], ['2', 'nach 2 Wochen'], ['4', 'nach 4 Wochen'], ['6', 'nach 6 Wochen'], ['8', 'nach 8 Wochen'], ['12', 'nach 12 Wochen']], true),
  'Ist ein Event abgeschlossen und die Auszahlung so lange noch nicht erledigt, erscheint ein Hinweis auf der Startseite und beim Event.')
    : reminderSection(e, tg, selectField, section, hint);

  // 9. Arbeitgeber: Stammdaten, Logo, Farbe
  html += section('Arbeitgeber',
    textField('name', 'Name', e.name)
    + textField('street', 'Straße', e.street, 'placeholder="Straße und Nr."')
    + textField('postalCode', 'PLZ', e.postalCode, 'inputmode="numeric"')
    + textField('city', 'Ort', e.city)
    + textField('contactPerson', 'Ansprechpartner', e.contactPerson, 'placeholder="optional"')
    + textField('contractReference', 'Personal-Nr.', e.contractReference, 'placeholder="optional"')
    + textField('costCenter', 'Kostenstelle', e.costCenter, 'placeholder="optional"')
    + selectField('stateCode', 'Bundesland', e.stateCode, STATES)
    + hint('Das Bundesland bestimmt die Feiertage.')
    + selectField('color', 'Farbe', e.color, colors, true));
  html += section('Firmenlogo', logoSection(e), 'Foto, Screenshot oder Bild aus „Dateien“. Ränder werden automatisch abgeschnitten. Erscheint auf der Startseite und oben auf der Arbeitgeberseite.');

  html += `<button class="btn" data-action="toggle-archive">${e.archived ? 'Wieder aktivieren' : 'Archivieren'}</button>
    <p class="card-foot">Archivieren blendet den Arbeitgeber aus, alle Daten bleiben erhalten.</p>${dangerZone(e)}</div>`;
  return html;
}

export function viewSettings(S) {
  const swatches = Object.entries(THEMES).map(([k, t]) =>
    `<button class="swatch ${k === S.state.settings.accent ? 'selected' : ''}" data-action="theme" data-theme="${k}" style="--sw:${t.accent}"><span></span>${t.name}</button>`).join('');
  const modes = [['system', 'System'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, t]) =>
    `<button class="${S.state.settings.appearance === v ? 'selected' : ''}" data-action="appearance" data-value="${v}">${t}</button>`).join('');
  const templates = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => {
    const custom = S.state.settings.templateTexts?.[k];
    return `<div class="tpl"><div><b>${esc(t.name)}</b>${custom ? ' <small class="accent">angepasst</small>' : ''}<small class="muted">${esc(t.description)}</small></div>
      <div class="btn-row"><button class="btn slim" data-action="preview-template" data-template="${k}">Vorschau</button><button class="btn slim" data-action="edit-template" data-template="${k}">Anpassen</button></div></div>`;
  }).join('');
  const archived = S.state.employers.filter(e => e.archived);
  const hasExamples = S.state.entries.some(e => e.example);

  return header({ back: { href: '#/', label: 'Übersicht' }, title: 'Einstellungen' })
    + section('Mitarbeiter', `<label class="field"><span>Name</span><input data-setting="personName" data-label="Name" value="${esc(S.state.settings.personName)}" placeholder="Vor- und Nachname" autocomplete="name"></label><label class="field"><span>Heimatadresse</span><input data-setting="homeAddress" data-label="Heimatadresse" value="${esc(S.state.settings.homeAddress)}" autocomplete="street-address"></label>`,
      'Der Name steht auf allen Stundenzetteln. Die Heimatadresse ist der Startpunkt, wenn WorkDesk Fahrtstrecken ausrechnet.')
    + section('Unterschrift', (S.state.settings.signature
        ? `<div class="sig-preview"><img src="${S.state.settings.signature.dataUrl}" alt="Deine Unterschrift"></div>
           <div class="btn-row"><label class="btn">Ersetzen …<input type="file" id="signature-input" accept="image/png,image/*" class="visually-hidden"></label>
           <button class="btn danger-text" data-action="sig-remove">Entfernen</button></div>`
        : `<label class="btn">Unterschrift hochladen …<input type="file" id="signature-input" accept="image/png,image/*" class="visually-hidden"></label>`),
      'PNG oder Foto der Unterschrift auf weißem Papier. Ränder und heller Hintergrund werden automatisch entfernt. Pro Arbeitgeber einschalten mit „Unterschrift automatisch einsetzen“.')
    + section('Arbeitgeber', `<button class="list-row plain accent" data-action="new-employer">+ Neuer Arbeitgeber</button>`
      + archived.map(e => navLink(`${e.name} (archiviert)`, `#/a/${e.id}/einstellungen`)).join(''))
    + section('Vorlagen', templates + `<div class="tpl"><div><b>Event-Modus</b><small class="muted">Jahresübersicht der Events und Einsatznachweis (ganzes Event mit Stand und Verdienst)</small></div>
      <div class="btn-row"><button class="btn slim" data-action="event-tpl-preview" data-kind="year">Jahresübersicht</button><button class="btn slim" data-action="event-tpl-preview" data-kind="proof">Einsatznachweis</button></div></div>`,
      'Bei „Anpassen“ lassen sich Überschrift und Hinweistext ändern. Welche Vorlage ein Arbeitgeber benutzt, stellst du in seinen Einstellungen ein.')
    + section('Standardtexte', S.state.settings.presetTexts.map((t, i) =>
        `<div class="row"><button class="del" data-action="preset-del" data-index="${i}" aria-label="${esc(t)} löschen">−</button><span class="grow">${esc(t)}</span></div>`).join('')
      + `<button class="list-row plain accent" data-action="preset-add">+ Standardtext</button>`,
      'Texte, die du beim Bearbeiten eines PDFs in der Vorschau per Auswahl einsetzen kannst, z. B. häufige Touren oder Bemerkungen.')
    + section('Rundungsregel', `<p class="row-text">Bei Arbeitgebern mit Viertelstunden-Takt werden beim Stempeln Beginn und Ende getrennt auf die nächste Viertelstunde gerundet (bis Minute 7 ab, ab Minute 8 auf). Die echte Stempelzeit bleibt gespeichert. Bitte prüfe, ob das zu deinen vertraglichen und rechtlichen Vorgaben passt.</p>`)
    + section('Rechenprüfung', `<label class="row"><span>Vor jeder Vorschau nachrechnen</span><input type="checkbox" class="switch" data-action="toggle-check" ${S.state.settings.checkEnabled === false ? '' : 'checked'}></label>`,
      'Bevor eine Abrechnung, ein Zwischen-PDF oder ein Jahresbericht als Vorschau erscheint, rechnet WorkDesk alles noch einmal unabhängig nach (dauert nur Tausendstelsekunden): Stundenzettel, Überstundenblatt, Konto, Euro-Beträge, Grenze, Sonderleistungen, Auslagen, Übertrag. Stimmt alles, siehst du unten kurz „Prüfung erfolgreich“. Stimmt etwas nicht, erscheint ein Fenster mit der Stelle.')
    + section('Erscheinungsbild', `<div class="swatches">${swatches}</div><div class="segmented">${modes}</div>`,
      'Das Symbol auf dem Home-Bildschirm bekommt die Farbe, die beim Hinzufügen eingestellt war.')
    + section('Daten',
      `<button class="btn primary" data-action="backup">Alle Daten sichern</button>
       <label class="btn">Daten wiederherstellen …<input type="file" id="restore-input" accept=".json,application/json" class="visually-hidden"></label>
       ${S.undoInfo ? `<button class="btn" data-action="undo-restore">Stand vom ${fmtDateTime(S.undoInfo.savedAt)} zurückholen</button>` : ''}
       <button class="btn" data-action="link-file">Link-Datei speichern</button>`,
      'Neues iPhone: WorkDesk zum Home-Bildschirm hinzufügen, hier „Daten wiederherstellen“ tippen und die Sicherung aus iCloud Drive wählen. Achtung: Wenn du das WorkDesk-Symbol löschst, löscht iOS auch die Daten. Vorher sichern. Die Link-Datei („WorkDesk Link“) am besten im selben iCloud-Ordner ablegen: Damit findest du die App auf einem neuen Handy wieder.')
    + section('Hilfe', `<button class="btn primary" data-action="tutorial">Komplette Einführung</button>`
      + HELP_MODULES.map(([k, t]) => `<button class="list-row plain" data-action="tutorial" data-module="${k}"><span class="grow">${t}</span><span class="chev">›</span></button>`).join(''),
      'Die komplette Einführung richtet auch einen Arbeitgeber ein. Die einzelnen Teile erklären nur, ohne etwas zu ändern.')
    + (!location.search.includes('demo') ? '' : section('Beispieldaten', hasExamples
        ? `<button class="btn danger-text" data-action="examples-remove">Beispieldaten entfernen</button>`
        : `<button class="btn" data-action="examples-load">Beispieldaten für Sauerwald laden</button>`,
      'Erfundene Einträge von Oktober bis Dezember 2026 mit 17 € Stundenlohn, zum Ausprobieren von Tabelle, Stundenzettel und Jahresabrechnung. Sie sind markiert und lassen sich mit einem Tipp wieder entfernen.'))
    + section('Info', row('Version', S.version) + row('Speicher', S.persisted ? 'dauerhaft' : 'normal')
      + `<button class="btn" data-action="check-update">Nach Update suchen</button>`,
      'Lädt die neueste Version der App. Deine Daten bleiben dabei erhalten.')

    + dangerZone(null);
}


/** Gesamtauswertung eines Jahres über alle Arbeitgeber. */
export function viewYearReport(S, year) {
  const dh = L.decimalHours;
  const rows = S.state.employers.filter(e => !e.archived || S.state.entries.some(x => x.employerId === e.id && x.date.startsWith(`${year}-`))).map(e => {
    if (e.docOnly) { // nur Dokumentation: Stunden und erhaltenes Geld der Events, kein Lohn, keine Überstunden
      const ey = L.eventsYear(S.state, e, year);
      const paidEv = ey.events.filter(i => i.paid > 0 && i.minutes > 0); // ausgezahlte Stunden = Stunden der Events mit Geld
      const rateMin = paidEv.reduce((t, i) => t + i.minutes, 0), rateCents = paidEv.reduce((t, i) => t + i.paid, 0);
      return { e, doc: ey, worked: ey.minutes, workedCents: 0, paidMin: rateMin, paidCents: ey.paid, rateMin, rateCents, otMin: 0, otCents: 0, km: 0, carryIn: 0, carry: { cents: 0, wage: 0 },
        paid: ey.paid, open: 0, owed: 0, travel: 0, goods: 0, otValue: 0, balance: null };
    }
    if (e.salaried) { // Gehalt: bekommen = Gehalt und Extras, kein Konto (Kalenderjahr)
      const y = G.salaryYear(S.state, { ...e, seasonStart: 1 }, year);
      return { e, worked: y.minutes, workedCents: y.totalCents, paidMin: y.minutes, paidCents: y.totalCents, rateMin: y.minutes, rateCents: y.totalCents, otMin: 0, otCents: 0, km: 0, carryIn: 0,
        carry: { cents: 0, wage: 0 }, paid: y.totalCents, open: 0, owed: 0, travel: 0, goods: 0, otValue: 0, balance: null };
    }
    const s = L.yearSummary(S.state, e, year, { cal: true }); // Gesamtübersicht: immer Kalenderjahr, auch bei Saison
    const entries = S.state.entries.filter(x => x.employerId === e.id && x.date.startsWith(`${year}-`));
    const travel = entries.reduce((sum, x) => {
      const p = L.parseDate(x.date);
      return sum + L.travelCents(x.route?.kmTenths || 0, L.settingsFor(e, p.year, p.month)?.kilometerRateMillis || 0);
    }, 0);
    const yearlyOnly = e.template === 'yearly';
    let paid = 0, open = 0;
    for (const m of s.months) {
      if (yearlyOnly || m.reportPaid === null) {
        const list = entries.filter(x => L.parseDate(x.date).month === m.month);
        const cents = list.reduce((sum, x) => sum + L.payCents(L.entryMinutes(x), x.wageCents > 0 ? x.wageCents : m.wage), 0);
        if (yearlyOnly) paid += cents; else open += cents;
      } else {
        paid += m.reportPaidCents ?? L.payCents(m.reportPaid, m.wage);
      }
    }
    paid += s.months.reduce((sum, m) => sum + (m.paymentCents || 0), 0);
    const goods = s.months.reduce((sum, m) => sum + m.specialCents, 0);
    const lastWage = s.months.filter(m => m.wage).at(-1)?.wage || 0;
    const owed = e.payLater && s.endBalance > 0 ? L.payCents(s.endBalance, lastWage) : 0;
    const carry = L.carryValue(s);
    // Für die Gesamtübersicht: gearbeitet, ausgezahlt, Überstunden (Konto + noch nicht abgerechnete Monate), je mit Geldwert
    const km = entries.reduce((sum, x) => sum + (x.route?.kmTenths || 0), 0);
    const monthCents = m => entries.filter(x => L.parseDate(x.date).month === m.month).reduce((sum, x) => sum + L.payCents(L.entryMinutes(x), x.wageCents > 0 ? x.wageCents : m.wage), 0);
    const workedCents = s.months.reduce((sum, m) => sum + monthCents(m), 0);
    const openMonths = yearlyOnly ? [] : s.months.filter(m => m.reportPaid === null && m.worked);
    const paidMin = yearlyOnly ? s.totals.worked : s.months.reduce((sum, m) => sum + (m.reportPaid || 0) + (m.paymentMinutes || 0), 0);
    const otMin = yearlyOnly ? 0 : s.endBalance + openMonths.reduce((sum, m) => sum + L.monthEquivMinutes(S.state, e, year, m.month), 0); // wertgleich wie beim Abrechnen
    const otCents = yearlyOnly ? 0 : carry.cents + openMonths.reduce((sum, m) => sum + monthCents(m), 0);
    return { e, worked: s.totals.worked, workedCents, paidMin, paidCents: paid, rateMin: paidMin, rateCents: paid, otMin, otCents, km, carryIn: s.carryIn, carry, paid, open: open + owed, owed, travel, goods,
      otValue: !e.payLater && s.endBalance ? carry.cents : 0, balance: yearlyOnly && !s.carryIn && !s.endBalance ? null : s.endBalance };
  });
  const total = k => rows.reduce((sum, r) => sum + (r[k] || 0), 0);
  let html = header({
    back: { href: '#/', label: 'Übersicht' },
    title: `<a class="arrow" href="#/auswertung/${year - 1}" aria-label="Vorjahr">‹</a>Jahr ${year}<a class="arrow" href="#/auswertung/${year + 1}" aria-label="Nächstes Jahr">›</a>`,
  });
  const box = (label, big, sub, cls = '') => `<div class="sum-box"><small>${label}</small><b class="${cls}">${big}</b><span>${sub.replace(/ (€|h)(?!\w)/g, '\u00a0$1')}</span></div>`; // Betrag und Einheit nicht trennen
  html += `<div class="sum-boxes">
    ${box('Gearbeitet', `${dh(total('worked'))} h`, L.euro(total('workedCents')))}
    ${box('Ausgezahlt', `${dh(total('paidMin'))} h`, L.euro(total('paidCents')))}
    ${box('Aktuelle Überstunden', `${dh(total('otMin'))} h`, `entspricht ${L.euro(total('otCents'))}`, total('otMin') < 0 ? 'negative' : '')}
    ${box('Ø Stundenlohn (alle)', total('rateMin') ? `${L.euro(Math.round(total('rateCents') * 60 / total('rateMin')))}` : '–', total('rateMin') ? `${L.euro(total('rateCents'))} ÷ ${dh(total('rateMin'))} h` : 'noch nichts ausgezahlt')}</div>`;
  for (const r of rows) {
    if (r.doc) {
      html += section(r.e.name, row('Gearbeitet', `${dh(r.worked)} h`) + `<div class="row"><b>Geld bekommen (Events)</b><b>${L.euro(r.paid)}</b></div>`
        + row('Events', String(r.doc.events.length)) + (r.doc.perHour !== null ? row('Ø pro Stunde', `${L.euro(r.doc.perHour)}/h`) : ''));
      continue;
    }
    if (r.e.salaried) { // Gehalt: bekommen (Gehalt und Extras) und ausgerechneter Stundenlohn
      html += section(r.e.name, row('Gearbeitet', `${dh(r.worked)} h`) + `<div class="row"><b>Bekommen (Gehalt und Extras)</b><b>${L.euro(r.paid)}</b></div>`
        + row('Ø Stundenlohn', G.fmtPerHour(G.perHourCents(r.paid, r.worked))));
      continue;
    }
    html += section(r.e.name,
      row('Gearbeitet', `${dh(r.worked)} h`)
      + `<div class="row"><b>Verdient (ausgezahlt)</b><b>${L.euro(r.paid)}</b></div>`
      + (r.open - r.owed ? row('Noch nicht abgerechnet', L.euro(r.open - r.owed)) : '')
      + (r.owed ? row('Abgerechnet, noch nicht bezahlt', L.euro(r.owed)) : '')
      + (r.travel ? row('Fahrtkosten', L.euro(r.travel)) : '')
      + (r.goods ? row('Sonderleistungen (verrechnet)', L.euro(r.goods)) : '')
      + (r.e.template !== 'yearly' ? `<div class="row"><span>Aktuelle Überstunden</span>
          <b class="${r.otMin < 0 ? 'negative' : ''}">${L.hours(r.otMin)}${r.otCents ? `<small class="muted block">entspricht ${L.euro(r.otCents)}</small>` : ''}</b></div>` : ''));
  }
  html += `<p class="card-foot">Ø Stundenlohn = ausgezahltes Geld ÷ ausgezahlte Stunden aller Arbeitgeber (bei Events: nur Events, für die schon Geld und Stunden eingetragen sind) – ohne Fahrtkosten, Sonderleistungen und noch nicht ausgezahlte Überstunden.</p>
    <p class="card-foot">Verdient = abgerechnete Monate (ausgezahlte Stunden × Stundenlohn), bei nicht angemeldeten Jobs das erhaltene Geld, plus Fahrtkosten. „Noch nicht abgerechnet“ schätzt offene Monate mit den gearbeiteten Stunden. Sonderleistungen sind Sachwerte und nicht im Verdienst enthalten. „Aktuelle Überstunden“ sind alle noch nicht ausgezahlten Stunden (Überstundenkonto und noch nicht abgerechnete Monate); der Geldwert ist mit dem jeweiligen Stundenlohn gerechnet.</p>`;
  return html;
}

// ---------- Tabellen (Monat und Jahr) ----------

function selectBar(S, count) {
  return S.selectMode
    ? `<div class="select-bar"><span>${count} ausgewählt</span><button class="btn danger-text slim" data-action="delete-selected" ${count ? '' : 'disabled'}>Löschen</button></div>`
    : '';
}

/** Werte einer Zeile; bei Fahrtkosten zusätzlich Fahrt € und Gesamt € (Lohn + Fahrt) für den Tag. */
function entryValues(emp, x) {
  const p = L.parseDate(x.date);
  const s = L.settingsFor(emp, p.year, p.month);
  const minutes = L.entryMinutes(x);
  const km = x.route?.kmTenths || 0;
  const pay = L.payCents(minutes, x.wageCents > 0 ? x.wageCents : s?.hourlyWageCents || 0);
  const travel = L.travelCents(km, s?.kilometerRateMillis || 0);
  return { minutes, km, pay, travel, total: pay + travel };
}

const money = cents => L.formatAmount(cents, 100, 2);

function entryCells(emp, x, travel) {
  const v = entryValues(emp, x);
  if (travel) {
    // Kompakt, damit auch Fahrt € und Gesamt € auf den iPhone-Bildschirm passen.
    return `<td class="note">${esc(x.note)}${x.wageCents > 0 ? ` <small class="muted">(${L.euro(x.wageCents)}/h)</small>` : ''}${x.breakMinutes ? `<small class="muted block">${x.breakMinutes} min Pause</small>` : ''}</td>
      <td class="time">${L.shortTime(x.start)}<br>${L.shortTime(x.end)}</td><td class="num">${L.decimalHours(v.minutes)}</td>
      <td class="num">${v.km ? L.formatAmount(v.km, 10, 1) : ''}</td><td class="num">${v.travel ? money(v.travel) : ''}</td><td class="num b">${money(v.total)}</td>`;
  }
  return `<td class="note">${esc(x.note)}${x.wageCents > 0 ? ` <small class="muted">(${L.euro(x.wageCents)}/h)</small>` : ''}</td><td>${L.shortTime(x.start)}</td><td>${L.shortTime(x.end)}</td>
    <td>${x.breakMinutes || ''}</td><td class="num">${L.decimalHours(v.minutes)}</td>`;
}

function rowAttrs(S, x, pick = null) {
  if (pick) return `data-action="pick-day" data-date="${x.date}" class="pick-row ${pick}${x.marked ? ' marked' : ''}"`; // Abrechnung: Tage wählen
  return S.selectMode
    ? `data-action="toggle-select" data-id="${x.id}" class="${S.selected.has(x.id) ? 'picked' : ''}${x.marked ? ' marked' : ''}"`
    : `data-action="edit-entry" data-id="${x.id}"${x.marked ? ' class="marked"' : ''}`;
}

const checkCell = (S, x) => (S.selectMode ? `<td class="check"><span class="box ${S.selected.has(x.id) ? 'on' : ''}"></span></td>` : '');

function tableHead(S, first, travel) {
  return travel
    ? `<thead><tr>${S.selectMode ? '<th></th>' : ''}<th>${first}</th><th>Bemerkung</th><th>Zeit</th><th class="num">Std.</th><th class="num">km</th><th class="num">Fahrt €</th><th class="num">Gesamt €</th></tr></thead>`
    : `<thead><tr>${S.selectMode ? '<th></th>' : ''}<th>${first}</th><th>Bemerkung</th><th>Von</th><th>Bis</th><th>Pause</th><th class="num">Std.</th></tr></thead>`;
}

/** Unter der Tabelle: Verdienst nach aktuellem Stand (Stunden = €, km = €, zusammen) – ändert sich sofort beim Bearbeiten. */
function earnBox(emp, list, travel) {
  if (emp.docOnly || !list.length) return '';
  const v = list.map(x => entryValues(emp, x)), sum = k => v.reduce((s, x) => s + x[k], 0);
  const km = travel && sum('km') > 0;
  return `<div class="card earn-box"><div class="row"><span>${L.decimalHours(sum('minutes'))} h gearbeitet</span><b>${emp.salaried ? '' : L.euro(sum('pay'))}</b></div>
    ${km ? `<div class="row"><span>${L.formatAmount(sum('km'), 10, 1)} km gefahren</span><b>${L.euro(sum('travel'))}</b></div>
    <div class="row total-row"><b>Zusammen</b><b>${L.euro(sum('total'))}</b></div>` : ''}</div>`;
}

function tableFoot(S, emp, list, label, travel) {
  const v = list.map(x => entryValues(emp, x));
  const sum = k => v.reduce((s, x) => s + x[k], 0);
  return `<tfoot><tr>${S.selectMode ? '<td></td>' : ''}<td colspan="${travel ? 3 : 5}">${label}</td><td class="num">${L.decimalHours(sum('minutes'))}</td>
    ${travel ? `<td class="num">${L.formatAmount(sum('km'), 10, 1)}</td><td class="num">${money(sum('travel'))}</td><td class="num">${money(sum('total'))}</td>` : ''}</tr></tfoot>`;
}

export function viewMonthTable(S, e, m, fromClosing = false) {
  const travel = e.travelEnabled || S.state.entries.some(x => x.employerId === e.id && x.route?.kmTenths);
  const list = L.entriesInMonth(S.state.entries, e.id, m.year, m.month);
  const prev = shiftMonth(m, -1), next = shiftMonth(m, 1);
  let html = header({
    back: fromClosing ? { href: `#/a/${e.id}/abschluss/${monthKey(m)}`, label: 'Abrechnung' } : { href: `#/a/${e.id}`, label: e.name },
    title: `<a class="arrow" href="#/a/${e.id}/monat/${monthKey(prev)}" aria-label="Vormonat">‹</a>${monthTitle(m)}<a class="arrow" href="#/a/${e.id}/monat/${monthKey(next)}" aria-label="Nächster Monat">›</a>`,
    right: `<button class="pill-btn" data-action="toggle-select-mode">${S.selectMode ? 'Fertig' : 'Auswählen'}</button>`,
  });
  const cols = travel ? 7 : 6;
  // Aus der Abrechnung geöffnet und weniger ausgezahlt als gearbeitet: Tage selbst wählen
  const choose = fromClosing && /\/abschluss\/waehlen$/.test(location.hash.split('?')[0]);
  const pv = choose && !e.payLater ? pickView(S.state, e, m, closingBase(S, e, m)) : null;
  if (pv) S.selectMode = false; // Auswahl-Tabelle: nur Tage antippen, nichts bearbeiten
  const cv = fromClosing && !choose ? closingView(L.closingKey(e.id, m.year, m.month)) : null; // Stand der Abrechnung zum Ansehen/Bearbeiten
  if (choose && !pv) html += `<div class="pick-hint">${e.payLater ? 'Bei einem nicht angemeldeten Job geht die ganze Arbeitszeit aufs Konto – hier gibt es nichts zu wählen.'
    : 'In diesem Monat gibt es noch keine Arbeitstage zum Wählen.'}</div>`;
  if (cv) html += `<div class="pick-hint">So wird gerade abgerechnet. Zeile antippen zum Bearbeiten. <a class="link-strong" href="#/a/${e.id}/monat/${monthKey(m)}/abschluss/waehlen">Tage wählen ›</a></div>
      <div class="pick-legend"><span><i class="lg-off"></i>aufs Konto</span><span><i class="lg-split"></i>aufgeteilt</span><span><i class="lg-alloc"></i>Überstundentag</span><span><i class="lg-mark"></i>markiert</span></div>`;
  if (pv) html = html.replace(/<button class="pill-btn" data-action="toggle-select-mode">[^<]*<\/button>/, '<button class="pill-btn" data-action="pick-auto">Zurücksetzen</button>')
      .replace(/<a class="arrow"[^>]*>[‹›]<\/a>/g, '') // kein Monatswechsel in der Auswahl
    + `<div class="pick-hint"><b>Tage für die Abrechnung wählen</b><br>Tag <b>antippen</b> = nicht auszahlen (gelb, aufs Überstundenkonto).<br>Tag <b>doppelt antippen</b> = Tag aufteilen (orange).<br>Was auf dem Stundenzettel bleibt, wird ausgezahlt. Zeiten änderst du über „Tabelle“ in der Abrechnung.</div>
      <div class="pick-legend"><span><i class="lg-off"></i>aufs Konto</span><span><i class="lg-split"></i>aufgeteilt</span><span><i class="lg-mark"></i>markiert</span></div>`;
  const banked = pv ? [] : L.reportsFor(S.state.reports, e.id, m.year, m.month).at(-1)?.banked || [];
  let body = '';
  for (let day = 1; day <= L.daysInMonth(m.year, m.month); day++) {
    const iso = `${monthKey(m)}-${String(day).padStart(2, '0')}`;
    const wd = new Date(m.year, m.month - 1, day).getDay();
    const label = `${L.WEEKDAYS_SHORT[wd]} ${day}.${banked.includes(iso) ? '<small class="tag-ot" title="Aufs Überstundenkonto, nicht auf dem Stundenzettel">Konto</small>' : ''}`;
    const items = list.filter(x => x.date === iso);
    const weekend = wd === 0 || wd === 6 ? ' weekend' : '';
    if (!items.length) {
      const al = cv?.allocations.find(a => a.date === iso);
      body += `<tr class="empty${weekend}${al ? ' cl-alloc' : ''}" ${S.selectMode || pv ? '' : al ? `data-action="alloc-edit" data-date="${iso}" data-need="${cv.need}"` : `data-action="new-entry" data-id="${e.id}" data-date="${iso}"`}>${S.selectMode ? '<td></td>' : ''}<td class="day">${label}</td><td colspan="${cols - 1}">${al ? `<span class="pick-sub alloc">Überstundentag ${L.decimalHours(al.minutes)} h (vom Konto)</span>` : ''}</td></tr>`;
    } else {
      const st = pv ? pv.state(iso) || 'pick-on' : null;
      const tag = st === 'off' ? '<span class="pick-tag off">Konto</span>' : st === 'split' ? '<span class="pick-tag split">geteilt</span>' : '';
      const sub = st === 'split' ? `<span class="pick-sub">${L.decimalHours(pv.draft.split.keep)} h abrechnen · ${L.decimalHours(pv.days.find(d => d.date === iso).minutes - pv.draft.split.keep)} h aufs Konto</span>` : '';
      // normale Tabelle aus der Abrechnung: gelb = aufs Konto (bzw. „Nichts auszahlen“), orange = geteilt
      const cst = cv ? (cv.split?.date === iso ? 'split' : cv.banked.includes(iso) || cv.credited ? 'off' : '') : '';
      const ctag = cst === 'off' ? '<span class="pick-tag off">Konto</span>' : cst === 'split' ? '<span class="pick-tag split">geteilt</span>' : '';
      const csub = cst === 'split' ? `<span class="pick-sub">${L.decimalHours(cv.split.keep)} h abrechnen · Rest aufs Konto</span>` : '';
      items.forEach((x, i) => { body += `<tr ${rowAttrs(S, x, st)}${cst ? ` data-cl="${cst}"` : ''}>${checkCell(S, x)}<td class="day">${i ? '' : label + tag + ctag}</td>${entryCells(e, x, travel).replace('</td>', i ? '</td>' : `${sub || csub}</td>`)}</tr>`; });
    }
  }
  html += `<div class="table-wrap"><table class="grid${travel ? ' wide' : ''}">${tableHead(S, 'Tag', travel)}<tbody>${body}</tbody>${tableFoot(S, e, list, 'Summe', travel)}</table></div>`;
  if (!pv) html += earnBox(e, list, travel);
  html += selectBar(S, list.filter(x => S.selected.has(x.id)).length);
  if (cv?.need) { // Überstundentage passen nicht mehr zur Aufstockung vom Konto
    const sum = cv.allocations.reduce((s, a) => s + a.minutes, 0), dh = L.decimalHours, want = cv.worked + cv.need, have = cv.worked + sum;
    if (sum !== cv.need) html += `<div class="warn-box alloc-diff">⚠ Auf dem Stundenzettel stehen <b>${dh(have)} h statt ${dh(want)} h</b> – ${dh(Math.abs(want - have))} h ${sum < cv.need ? 'fehlen noch. Bitte noch einen Überstundentag anlegen oder einen ändern.' : 'zu viel. Bitte einen Überstundentag kürzen oder löschen.'}
      ${sum < cv.need ? `<button class="btn" data-action="alloc-edit" data-need="${cv.need}">+ Überstundentag</button>` : ''}</div>`;
  }
  if (pv) { // Leiste unten: Summe auf dem Stundenzettel gegen das Ziel, Übernehmen / Abbrechen
    const dh = L.decimalHours, r = pv.res.minutes, over = r > pv.cap;
    return html + `<div class="pick-bar"><div class="row"><span>Wird ausgezahlt (Stundenzettel)</span><b class="${over ? 'negative' : ''}">${dh(r)} h · ${L.euro(L.payCents(r, closingBase(S, e, m).wage))}</b></div>
      <div class="row"><span class="muted">Aufs Überstundenkonto</span><span class="muted">${dh(pv.worked - r)} h</span></div>
      ${pv.cap < pv.worked ? `<div class="row"><span class="muted">Monatsgrenze</span><span class="muted">${dh(pv.cap)} h</span></div>` : ''}
      ${over ? `<p class="row-text small warn">${dh(r - pv.cap)} h über der Monatsgrenze – noch einen Tag antippen oder aufteilen.</p>` : ''}
      <div class="btns"><button class="btn" data-action="pick-cancel">Abbrechen</button><button class="btn primary" data-action="pick-apply">Übernehmen</button></div></div>`;
  }
  const closed = L.reportsFor(S.state.reports, e.id, m.year, m.month).at(-1);
  if (closed) html += `<p class="card-foot warn">Dieser Monat ist abgeschlossen (Version ${closed.version}). Nach Änderungen bitte erneut abschließen, dann entsteht Version ${closed.version + 1}.</p>`;
  html += `<p class="card-foot">${S.selectMode ? 'Zeilen antippen, um sie auszuwählen.' : `Zeile antippen zum Bearbeiten, leeren Tag antippen zum Eintragen. Pause in Minuten.${travel ? ' Gesamt € = Lohn + Fahrtkosten des Tages.' : ''}`}</p>`;
  html += `<div class="btn-row"><button class="btn" data-action="report" data-scope="month" data-kind="pdf" data-month="${monthKey(m)}">PDF ansehen</button>
    <button class="btn" data-action="report" data-scope="month" data-kind="xlsx" data-month="${monthKey(m)}">Excel ansehen</button></div>
    ${closingLinks(e, m, closed, 'btn primary', L.monthEquivMinutes(S.state, e, m.year, m.month), L.monthSpecialMinutes(S.state, e.id, monthKey(m)))}`;
  return html;
}

export function viewYearTable(S, e, year) {
  const travel = e.travelEnabled || S.state.entries.some(x => x.employerId === e.id && x.route?.kmTenths);
  const p = L.period(e, year); // Jahr oder Saison
  const all = S.state.entries.filter(x => x.employerId === e.id && L.inPeriod(p, x.date));
  let html = header({
    back: { href: `#/a/${e.id}`, label: e.name },
    title: `<a class="arrow" href="#/a/${e.id}/jahr/${year - 1}" aria-label="Vorjahr">‹</a>${p.name}<a class="arrow" href="#/a/${e.id}/jahr/${year + 1}" aria-label="Nächstes Jahr">›</a>`,
    right: `<button class="pill-btn" data-action="toggle-select-mode">${S.selectMode ? 'Fertig' : 'Auswählen'}</button>`,
  });
  if (e.salaried) html += salaryYearCard(S, e, year);
  else if (e.template !== 'yearly') html += yearSummaryTable(S, e, year);
  const ys = L.yearSpecialsReport(S.state, e, year);
  if (ys.length) html += `<h2 class="card-title">Sonderleistungen ${p.label}</h2><div class="card">${ys.map(r => `<div class="row"><span>${fmtDate(r.special.date)} · ${esc(r.special.description)}${r.carried ? ' <small class="muted">(Vorjahr)</small>' : ''}<small class="muted block">${L.euro(r.special.amountCents)}${r.special.offset ? ` = ${L.hours(r.special.minutes)}` : ''}</small></span><b class="${r.remaining ? 'negative' : ''} small">${L.specialStatus(r)}</b></div>`).join('')}</div>`;
  const ya = L.yearAdvancesReport(S.state, e, year);
  if (ya.length) html += `<h2 class="card-title">Auslagen ${p.label}</h2><div class="card">${ya.map(x => `<button class="list-row plain" data-action="edit-special" data-id="${x.id}"><span class="grow">${fmtDate(x.date)} · ${esc(x.description)}<small class="muted block">${L.euro(x.amountCents)}${x.note ? ` · ${esc(x.note)}` : ''}</small></span><b class="ok nowrap">${L.signedHours(-x.minutes)}</b><span class="chev">›</span></button>`).join('')}
    <div class="row ledger-total"><b>Summe Auslagen</b><b class="nowrap">${L.euro(ya.reduce((s, x) => s + x.amountCents, 0))} · ${L.signedHours(-ya.reduce((s, x) => s + x.minutes, 0))}</b></div></div>
    <p class="card-foot">Vom Mitarbeiter vorgestreckt, sofort dem Überstundenkonto gutgeschrieben (auf Viertelstunden aufgerundet).</p>`;
  html += `<h2 class="card-title">Einsätze</h2>`;
  const cols = (travel ? 7 : 6) + (S.selectMode ? 1 : 0);
  let body = '';
  for (const { year: y, month } of p.months) {
    const list = L.entriesInMonth(all, e.id, y, month);
    const minutes = list.reduce((s, x) => s + L.entryMinutes(x), 0);
    const total = travel ? list.reduce((s, x) => s + entryValues(e, x).total, 0) : 0;
    body += `<tr class="month-head"><td colspan="${cols}"><a href="#/a/${e.id}/monat/${y}-${String(month).padStart(2, '0')}">${MONTHS[month - 1]}${L.isSeason(e) ? ` ${y}` : ''}</a>
      <span class="muted">${list.length ? `${list.length} Einsätze · ${L.decimalHours(minutes)} h${travel ? ` · ${L.euro(total)}` : ''}` : '–'}</span></td></tr>`;
    for (const x of list) {
      const p = L.parseDate(x.date);
      body += `<tr ${rowAttrs(S, x)}>${checkCell(S, x)}<td class="day">${String(p.day).padStart(2, '0')}.${String(p.month).padStart(2, '0')}.</td>${entryCells(e, x, travel)}</tr>`;
    }
  }
  html += `<div class="table-wrap"><table class="grid${travel ? ' wide' : ''}">${tableHead(S, 'Datum', travel)}<tbody>${body}</tbody>${tableFoot(S, e, all, `${p.name} · ${all.length} Einsätze`, travel)}</table></div>`;
  html += earnBox(e, all, travel);
  html += selectBar(S, all.filter(x => S.selected.has(x.id)).length);
  if (!e.monthlyReportRequired || travel) html += breakdownHtml(e, all, e.template === 'yearly' ? L.yearAccount(S.state, e, year) : null);
  html += `<p class="card-foot">${S.selectMode ? 'Zeilen antippen, um sie auszuwählen.' : `Zeile antippen zum Bearbeiten. Monatsnamen antippen für die Monatstabelle.${travel ? ' Gesamt € = Lohn + Fahrtkosten des Tages.' : ''}`}</p>`;
  html += `<div class="btn-row"><button class="btn primary" data-action="report" data-scope="year" data-kind="pdf" data-year="${year}">PDF ansehen</button>
    <button class="btn" data-action="report" data-scope="year" data-kind="xlsx" data-year="${year}">Excel ansehen</button></div>`;
  return html;
}

/** Offene Positionen auf der Arbeitgeberseite (Geld erhalten, Auslagen) – siehe advances.js. */
export const paymentsSection = (S, e, year) => (e.salaried ? extrasSection(S, e, year) : moneyList(S, e, year));
