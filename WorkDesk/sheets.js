// Eingabefenster: Werte ab Monat, Überstundenkonto, Sonderleistungen.
// ctx = { state, commit(label), render() } aus app.js.
import * as L from './logic.js';
import {
  MONTHS,
  esc,
  monthTitle,
  openSheet,
  hoursFields,
  readHours,
  loadJsPDF,
  openViewer,
} from './ui.js';
import { presetChips, wirePresets } from './advances.js';

export function specialSheet(ctx, e, existing, presetDate, presetKind = 'goods') {
  const yearlyOnly = e.template === 'yearly'; // kein Überstundenkonto: Abzug in der Jahresabrechnung
  const v = existing || { date: presetDate || L.dateKey(new Date()), description: '', amountCents: 0, kind: presetKind, offset: true, note: '' };
  // Auslagen gibt es bei der Jahresabrechnung in Euro über „€ Auslage …“, nicht als Sonderleistung
  const kinds = Object.entries(L.SPECIAL_KINDS).filter(([k]) => !(yearlyOnly && k === 'advance'));
  const adv = L.isAdvance(v);
  // Monat schon abgerechnet: Abrechnung bleibt wie verschickt, ein neuer Preis wird heute als Korrektur gebucht (fixOf)
  const fixes = existing ? ctx.state.overtime.filter(t => t.fixOf === existing.id).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const nowCents = fixes.at(-1)?.amountCents ?? v.amountCents, nowMin = v.minutes - fixes.reduce((a, t) => a + t.minutes, 0);
  const closed = !!existing && !yearlyOnly && v.offset && ctx.state.reports.some(r => r.employerId === e.id && r.year === Number(v.date.slice(0, 4)) && r.month === Number(v.date.slice(5, 7)));
  const fixMin = cents => (cents ? nowMin - (adv ? -L.advanceMinutes(cents, v.wageCents, L.unit(e)) : L.specialMinutes(cents, v.wageCents, L.unit(e))) : 0);
  const form = openSheet({
    title: existing ? `${adv ? 'Auslage' : 'Sonderleistung'} bearbeiten` : adv ? 'Auslage erfassen' : 'Sonderleistung erfassen', submitLabel: 'Sichern',
    body: `${closed ? `<p class="row-text small">ⓘ ${MONTHS[Number(v.date.slice(5, 7)) - 1]} ${v.date.slice(0, 4)} ist schon abgerechnet. Änderst du den Betrag, bleibt diese Abrechnung so, wie sie verschickt wurde: Der Unterschied wird heute als Korrektur aufs Überstundenkonto gebucht und erscheint mit Erklärung auf der nächsten Abrechnung.</p>` : ''}<div class="card">
        <label class="field"><span>Datum</span><input type="date" name="date" value="${esc(v.date)}" ${closed ? 'readonly' : ''}></label>
        <label class="field"><span id="special-name">${adv ? 'Auslage' : 'Beschreibung'}</span><input name="description" value="${esc(v.description)}" placeholder="${adv ? 'z. B. Diesel getankt' : 'z. B. Tablet gekauft'}" autocomplete="off"></label>
        <div id="adv-presets" ${adv ? '' : 'hidden'}>${presetChips(e, 'advance', ctx.state)}</div>
        <div id="sp-presets" ${adv ? 'hidden' : ''}>${presetChips(e, 'special', ctx.state)}</div>
        <label class="field"><span>Betrag €</span><input name="amount" inputmode="decimal" value="${nowCents ? L.formatAmount(nowCents, 100, 2) : ''}" placeholder="z. B. 816,00"></label>
        ${fixes.map((t, i) => `<div class="row"><span class="muted">Korrigiert am ${t.date.slice(8, 10)}.${t.date.slice(5, 7)}.${t.date.slice(2, 4)}</span><span class="muted">${L.euro(t.oldCents ?? (i ? fixes[i - 1].amountCents : v.amountCents))} auf ${L.euro(t.amountCents)}</span></div>`).join('')}
        ${closed ? '<label class="field"><span>Grund der Korrektur</span><input name="reason" placeholder="z. B. Steuer nachträglich abgezogen" autocomplete="off"></label><p class="row-text small" id="special-fix" hidden></p>' : ''}
        <label class="field"><span>Art</span><select name="kind" ${closed ? 'disabled' : ''}>${kinds.map(([k, t]) => `<option value="${k}" ${k === v.kind ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        ${yearlyOnly ? '<div class="row"><span>Verrechnung</span><b>wird vom Jahresverdienst abgezogen</b></div>' : `<div class="row"><span>Mit Überstundenkonto verrechnet</span><b id="special-hours">–</b></div><p class="row-text small muted" id="special-round"></p>`}
        <label class="field"><span>Notiz</span><input name="note" value="${esc(v.note)}" placeholder="optional" autocomplete="off"></label></div>
      ${yearlyOnly ? '' : '<p class="card-foot">Stundenwert = Betrag ÷ Stundenlohn des Monats.'}${yearlyOnly ? '<p class="card-foot">' : ' '}Ob eine Sachleistung steuerlich anders zu behandeln ist, prüft WorkDesk nicht.</p>
      ${existing ? '<button type="button" class="btn danger-text" data-sheet-delete>Sonderleistung löschen</button>' : ''}`,
    onSubmit: f => {
      const el = f.elements;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
      const description = el.description.value.trim();
      if (!description) return 'Bitte eine Beschreibung eintragen.';
      const amountCents = L.parseAmount(el.amount.value, 100);
      if (!amountCents) return 'Bitte einen Betrag größer 0 eintragen.';
      if (closed) { // nur Beschreibung/Notiz ändern; neuer Preis → Korrektur heute
        const item = ctx.state.specials.find(x => x.id === existing.id), name = adv ? 'Auslage' : 'Sonderleistung', reason = el.reason.value.trim();
        Object.assign(item, { description, note: el.note.value.trim() });
        if (amountCents !== nowCents) ctx.state.overtime.push({ id: L.uuid(), employerId: e.id, date: L.dateKey(new Date()), minutes: fixMin(amountCents), kind: 'correction', fixOf: item.id,
          amountCents, oldCents: nowCents, reportKey: null, createdAt: new Date().toISOString(),
          note: `${name} ${description}: Preis korrigiert von ${L.euro(nowCents)} auf ${L.euro(amountCents)}${reason ? ` (${reason})` : ''}` });
        ctx.commit(amountCents !== nowCents ? `Preis von „${description}“ korrigiert` : `${name} „${description}“`);
        ctx.render();
        return;
      }
      const p = L.parseDate(el.date.value);
      const wage = L.settingsFor(e, p.year, p.month)?.hourlyWageCents || 0;
      const isAdv = el.kind.value === 'advance';
      const offset = !yearlyOnly; // Sonderleistungen und Auslagen immer mit dem Überstundenkonto verrechnet
      if (offset && !wage) return `Für ${MONTHS[p.month - 1]} ${p.year} ist kein Stundenlohn hinterlegt.`;
      const item = existing ? ctx.state.specials.find(x => x.id === existing.id) : { id: L.uuid(), employerId: e.id, createdAt: new Date().toISOString() };
      Object.assign(item, { date: el.date.value, description, amountCents, kind: el.kind.value, offset, wageCents: wage, minutes: offset ? (isAdv ? -L.advanceMinutes(amountCents, wage, L.unit(e)) : L.specialMinutes(amountCents, wage, L.unit(e))) : 0, note: el.note.value.trim() });
      if (!existing) ctx.state.specials.push(item);
      ctx.state.overtime = ctx.state.overtime.filter(t => t.specialId !== item.id);
      if (offset) ctx.state.overtime.push({ id: L.uuid(), employerId: e.id, date: item.date, minutes: -item.minutes, kind: 'special', specialId: item.id, reportKey: null, note: `Sonderleistung: ${description}`, createdAt: new Date().toISOString() });
      ctx.commit(`${isAdv ? 'Auslage' : 'Sonderleistung'} „${description}“`);
      ctx.render();
    },
  });
  const update = () => {
    const el = form.elements;
    const cents = L.parseAmount(el.amount.value, 100);
    const p = /^\d{4}-\d{2}-\d{2}$/.test(el.date.value) ? L.parseDate(el.date.value) : null;
    const wage = p ? L.settingsFor(e, p.year, p.month)?.hourlyWageCents || 0 : 0;
    const out = form.querySelector('#special-hours');
    if (!out) return; // Jahresabrechnung: kein Stundenwert
    const fx = form.querySelector('#special-fix');
    if (fx) { const d = cents && cents !== nowCents ? fixMin(cents) : null; fx.hidden = d === null;
      fx.innerHTML = d === null ? '' : `<b>Korrektur heute: ${L.signedHours(d)}</b> ${d > 0 ? 'werden gutgeschrieben' : d < 0 ? 'werden nachbelastet' : '(gleiche Stunden)'} – zuerst bei dieser Sonderleistung, ein Rest geht aufs Überstundenkonto.`; }
    const isAdv = el.kind.value === 'advance';
    form.querySelector('#adv-presets').hidden = !isAdv;
    form.querySelector('#sp-presets').hidden = isAdv;
    form.querySelector('#special-name').textContent = isAdv ? 'Auslage' : 'Beschreibung';
    document.querySelector('#sheet .sheet-head strong')?.replaceChildren(isAdv ? (existing ? 'Auslage bearbeiten' : 'Auslage erfassen') : (existing ? 'Sonderleistung bearbeiten' : 'Sonderleistung erfassen'));
    out.previousElementSibling.textContent = isAdv ? 'Dem Überstundenkonto gutgeschrieben' : 'Mit Überstundenkonto verrechnet';
    if (isAdv) { // vorgestreckt: Plusstunden, aufgerundet
      const plus = cents && wage ? L.advanceMinutes(cents, wage, L.unit(e)) : null, ex = cents && wage ? cents * 60 / wage : 0;
      out.textContent = plus !== null ? `+${L.hours(plus)} bei ${L.euro(wage)}/h` : '–';
      form.querySelector('#special-round').textContent = (plus !== null && Math.abs(ex - plus) > 0.01
        ? `Genau wären es ${L.formatAmount(Math.round(ex / 60 * 100), 100, 2)} h – zu deinen Gunsten auf ${L.unit(e) === 15 ? 'Viertelstunden' : 'Minuten'} aufgerundet. ` : '')
        + 'Sofort gutgeschrieben. Sind noch Sonderleistungen offen, werden diese zuerst damit abgebaut.';
      return;
    }
    const min = cents && wage ? L.specialMinutes(cents, wage, L.unit(e)) : null, exact = cents && wage ? cents * 60 / wage : 0;
    out.textContent = min !== null ? `-${L.hours(min)} bei ${L.euro(wage)}/h` : '–';
    form.querySelector('#special-round').textContent = min !== null && Math.abs(exact - min) > 0.01
      ? `Genau wären es ${L.formatAmount(Math.round(exact / 60 * 100), 100, 2)} h – zu deinen Gunsten auf ${L.unit(e) === 15 ? 'Viertelstunden' : 'Minuten'} abgerundet. `
        + `Abgezogen werden ${L.hours(min)} × ${L.euro(wage)} = ${L.euro(L.payCents(min, wage))} – ${L.euro(cents - L.payCents(min, wage))} weniger, als die Sachleistung wert ist.` : '';
  };
  update();
  wirePresets(form, 'description');
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.querySelector('[data-sheet-delete]')?.addEventListener('click', () => {
    if (!confirm(`„${existing.description}“ löschen? ${yearlyOnly ? '' : 'Die Verrechnung mit dem Überstundenkonto wird rückgängig gemacht.'}`)) return;
    ctx.state.specials = ctx.state.specials.filter(x => x.id !== existing.id);
    ctx.state.overtime = ctx.state.overtime.filter(t => t.specialId !== existing.id && t.fixOf !== existing.id);
    ctx.commit('Sonderleistung gelöscht');
    document.getElementById('sheet').close();
    ctx.render();
  });
}


export function monthSheet(ctx, employer, existing) {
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
      ${employer.salaried ? `<label class="field"><span>Gehalt € im Monat</span><input name="salary" inputmode="decimal" placeholder="z. B. 450,00" value="${src?.salaryCents ? L.formatAmount(src.salaryCents, 100, 2) : ''}"></label>`
    : `<label class="field"><span>Stundenlohn €</span><input name="wage" inputmode="decimal" placeholder="z. B. 13,90" value="${src ? L.formatAmount(src.hourlyWageCents, 100, 2) : ''}"></label>`}`;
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
      const wage = el.wage ? L.parseAmount(el.wage.value, 100) : 0, salary = el.salary ? L.parseAmount(el.salary.value, 100) : (src?.salaryCents || 0);
      if (employer.salaried && !(salary > 0)) return 'Bitte dein Gehalt im Monat eingeben (z. B. 450,00).';
      const limit = el.limit ? L.parseAmount(el.limit.value, limitKind === 'earnings' ? 100 : 60) : (src?.limitValue ?? 0);
      const rate = el.rate ? L.parseAmount(el.rate.value, 1000) : (src?.kilometerRateMillis ?? 0);
      if ((!employer.salaried && !(wage > 0)) || limit === null || rate === null) return 'Bitte einen Stundenlohn größer 0 eingeben und die Zahlen prüfen.';
      const year = existing ? existing.year : Number(el.year.value);
      const month = existing ? existing.month : Number(el.month.value);
      let target = existing || employer.monthSettings.find(m => m.year === year && m.month === month);
      if (!target) {
        target = { ...L.DEFAULT_MONTH, year, month };
        employer.monthSettings.push(target);
      }
      Object.assign(target, { hourlyWageCents: wage, ...(employer.salaried ? { salaryCents: salary } : {}), limitKind, limitValue: limit, kilometerRateMillis: rate, updatedAt: new Date().toISOString() });
      ctx.commit(`Werte ab ${monthTitle({ year, month })}`);
      ctx.render();
    },
  });
  form.querySelector('[data-sheet-delete]')?.addEventListener('click', () => {
    if (!confirm(`Werte ab ${monthTitle(existing)} löschen?`)) return;
    employer.monthSettings = employer.monthSettings.filter(m => m !== existing);
    ctx.commit(`Werte ab ${monthTitle(existing)} gelöscht`);
    document.getElementById('sheet').close();
    ctx.render();
  });
}


export function overtimeSheet(ctx, emp, mode) {
  const bal = L.overtimeBalance(emp, ctx.state.overtime);
  if (mode === 'opening') {
    openSheet({
      title: 'Übernommene Überstunden', submitLabel: 'Sichern',
      body: `<div class="card">${hoursFields(emp.openingOvertimeMinutes < 0 ? 'minus' : 'plus', emp.openingOvertimeMinutes, ['Guthaben', 'Minusstunden'])}
        <label class="field"><span>Quelle</span><input name="note" value="${esc(emp.openingOvertimeNote)}" placeholder="z. B. Liste 2026" autocomplete="off"></label></div>
        <p class="card-foot">Überstunden aus der Zeit, bevor du die App genutzt hast – z. B. aus deiner handschriftlichen Liste.</p>`,
      onSubmit: f => {
        const value = readHours(f.elements);
        if (value === null) return 'Bitte ganze Stunden und Minuten (0–59) eintragen.';
        emp.openingOvertimeMinutes = value;
        emp.openingOvertimeNote = f.elements.note.value.trim();
        ctx.commit('Übernommene Überstunden geändert');
        ctx.render();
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
      ctx.state.overtime.push({ id: L.uuid(), employerId: emp.id, date: el.date.value, minutes, note, createdAt: new Date().toISOString() });
      ctx.commit(setMode ? 'Kontostand festgelegt' : 'Überstunden korrigiert');
      ctx.render();
    },
  });
}


export function customPaidSheet(b, apply) {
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
        if (mode === 'euro' && !b.wage) return 'Für diesen Monat ist kein Stundenlohn hinterlegt.';
        apply(mode, L.formatAmount(value, mode === 'euro' ? 100 : 60, 2));
      },
    });
    const update = () => {
      const mode = form.elements.mode.value;
      const value = L.parseAmount(form.elements.value.value, mode === 'euro' ? 100 : 60);
      const out = form.querySelector('#custom-result');
      if (value === null || form.elements.value.value.trim() === '' || (mode === 'euro' && !b.wage)) { out.textContent = '–'; return; }
      let min = L.floorUnit(mode === 'euro' ? Math.floor(value * 60 / b.wage) : value, b.unit);
      if (b.limit !== null) min = Math.min(min, b.limit);
      out.textContent = `${L.decimalHours(min)} h · ${L.euro(L.payCents(min, b.wage))}`;
    };
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.elements.value.focus();
  }

/** „Geld erhalten“ (Spätere Auszahlung): Betrag in € (oder selten Stunden) → Minuten vom Konto abziehen. */
export function paymentSheet(ctx, e) {
  const today = L.dateKey(new Date());
  const wageFor = date => { const p = L.parseDate(date); return L.settingsFor(e, p.year, p.month)?.hourlyWageCents || 0; };
  const bal = L.overtimeBalance(e, ctx.state.overtime);
  const unbooked = L.unbookedMinutes(ctx.state, e);
  // Schnellwahl: alle offenen Stunden auszahlen (Betrag wird eingetragen und bleibt änderbar)
  const quick = [[bal, 'Alle abgerechneten Stunden'], [bal + unbooked, 'Alle Stunden inkl. laufender Monat']]
    .filter(([m], i) => m > 0 && (i === 0 || unbooked > 0))
    .map(([m, label]) => `<button type="button" class="chip plain" data-pay-all="${m}">${label}: ${L.hours(m)} = ${L.euro(L.payCents(m, wageFor(today)))}</button>`).join('');
  const form = openSheet({
    title: 'Geld erhalten', submitLabel: 'Buchen',
    body: `<p class="card-foot">Überstundenkonto: <b class="${bal < 0 ? 'negative' : ''}">${L.hours(bal)}</b>${unbooked ? ` · dazu ${L.hours(unbooked)} noch nicht abgerechnet (kommen mit der Abrechnung aufs Konto)` : ''}</p>
      <div class="card">
      <label class="field"><span>Erhalten am</span><input type="date" name="date" value="${today}"></label>
      <div class="segmented"><button type="button" class="selected" data-pay-mode="euro">Betrag €</button><button type="button" data-pay-mode="hours">Stunden</button></div>
      <label class="field" data-pay-input="euro"><span>Betrag €</span><input name="amount" inputmode="decimal" placeholder="z. B. 450,00" autocomplete="off"></label>
      ${quick ? `<div class="chips small pay-all">${quick}</div>` : ''}
      <label class="field" data-pay-input="hours" hidden><span>Stunden</span><input name="hours" inputmode="decimal" placeholder="z. B. 12,5" autocomplete="off"></label>
      <label class="field"><span>Stundenlohn €</span><input name="wage" inputmode="decimal" value="${L.formatAmount(wageFor(today), 100, 2)}"></label>
      <div class="row"><span>Vom Konto abziehen</span><b id="pay-result">–</b></div><p class="row-text small muted" id="pay-round"></p>
      <label class="field"><span>Notiz</span><input name="note" placeholder="optional, z. B. Überweisung Januar" autocomplete="off"></label></div>`,
    onSubmit: f => {
      const r = read();
      if (typeof r === 'string') return r;
      ctx.state.overtime.push({ id: L.uuid(), employerId: e.id, date: f.elements.date.value, minutes: -r.minutes, kind: 'payment', amountCents: r.cents, wageCents: r.wage,
        reportKey: null, note: f.elements.note.value.trim() || 'Lohn erhalten', createdAt: new Date().toISOString() });
      ctx.commit(`Geld erhalten: ${L.euro(r.cents)}`);
      ctx.render();
    },
  });
  const el = form.elements;
  let mode = 'euro';
  function read() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) return 'Bitte ein Datum wählen.';
    const wage = L.parseAmount(el.wage.value, 100);
    if (!wage) return 'Bitte den Stundenlohn eintragen.';
    if (mode === 'euro') {
      const cents = L.parseAmount(el.amount.value, 100);
      if (!cents || cents < 0) return 'Bitte den erhaltenen Betrag eintragen.';
      return { cents, wage, minutes: L.specialMinutes(cents, wage, L.unit(e)), exact: cents * 60 / wage }; // abgerundet (zu deinen Gunsten)
    }
    const minutes = L.parseAmount(el.hours.value, 60);
    if (!minutes || minutes < 0) return 'Bitte die Stunden eintragen (z. B. 12,5).';
    return { cents: L.payCents(minutes, wage), wage, minutes };
  }
  const update = () => {
    const r = read();
    form.querySelector('#pay-result').textContent = typeof r === 'string' ? '–' : `${L.hours(r.minutes)}${mode === 'hours' ? ` · ${L.euro(r.cents)}` : ''}`;
    form.querySelector('#pay-round').textContent = typeof r !== 'string' && r.exact && Math.abs(r.exact - r.minutes) > 0.01
      ? `Genau wären es ${L.formatAmount(Math.round(r.exact / 60 * 100), 100, 2)} h – zu deinen Gunsten auf ${L.unit(e) === 15 ? 'Viertelstunden' : 'Minuten'} abgerundet. `
        + `${L.hours(r.minutes)} × ${L.euro(r.wage)} wären eigentlich nur ${L.euro(L.payCents(r.minutes, r.wage))} – du hast ${L.euro(r.cents - L.payCents(r.minutes, r.wage))} mehr bekommen.` : '';
  };
  form.querySelectorAll('[data-pay-all]').forEach(b => b.addEventListener('click', () => {
    form.querySelector('[data-pay-mode=euro]').click();
    const wage = L.parseAmount(el.wage.value, 100) || wageFor(el.date.value);
    el.amount.value = L.formatAmount(L.payCents(Number(b.dataset.payAll), wage), 100, 2);
    update();
  }));
  form.querySelectorAll('[data-pay-mode]').forEach(b => b.addEventListener('click', () => {
    mode = b.dataset.payMode;
    form.querySelectorAll('[data-pay-mode]').forEach(x => x.classList.toggle('selected', x === b));
    form.querySelectorAll('[data-pay-input]').forEach(x => { x.hidden = x.dataset.payInput !== mode; });
    update();
  }));
  el.date.addEventListener('change', () => { el.wage.value = L.formatAmount(wageFor(el.date.value), 100, 2); update(); });
  form.addEventListener('input', update);
  el.amount.focus();
}

/** Vorlagentexte (Überschrift, Hinweis) mit Vorschau. */
export function templateSheet(ctx, key) {
  const state = ctx.state;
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
      ctx.commit(`Vorlage „${info.name}“ angepasst`);
      ctx.render();
    },
  });
  form.querySelector('[data-reset]').onclick = () => {
    form.elements.title.value = info.title;
    form.elements.notes.value = info.notes;
  };
  form.querySelector('[data-preview]').onclick = async () => {
    const jsPDF = await loadJsPDF();
    const R = await import('./reports.js');
    const settings = { ...state.settings, templateTexts: { ...state.settings.templateTexts, [key]: { title: form.elements.title.value, notes: form.elements.notes.value } } };
    const data = R.sampleData(key, 'Muster GmbH', state.settings.personName || 'Max Mustermann', settings);
    document.getElementById('sheet').close();
    openViewer({ title: `Vorschau ${info.name}`, blob: R.buildPDF(jsPDF, data).output('blob'), fileName: `${L.safeFileName(`Vorschau ${info.name}`)}.pdf` });
    document.getElementById('viewer').addEventListener('close', () => templateSheetWith(ctx, key, settings.templateTexts[key]), { once: true });
  };
}

/** Nach der Vorschau mit den eingegebenen (noch nicht gesicherten) Texten zurück ins Formular. */
function templateSheetWith(ctx, key, texts) {
  templateSheet(ctx, key);
  const form = document.querySelector('#sheet form');
  form.elements.title.value = texts.title;
  form.elements.notes.value = texts.notes;
}


/** Notizen für den Jahresabschluss: allgemein (unten im PDF) und je Monat (Bemerkungsspalte). Jederzeit im Jahr. */
export function yearNotesSheet(ctx, emp, year) {
  const n = L.yearNotes(emp, year), p = L.period(emp, year), w = `${p.word}abschluss`;
  openSheet({
    title: `Notizen ${w} ${p.label}`, submitLabel: 'Sichern',
    body: `<p class="card-foot">Wird beim ${w} ${p.label} berücksichtigt. Du kannst die Notizen jederzeit eintragen und ändern.</p>
      <h2 class="card-title">Allgemein (unten auf dem ${w})</h2>
      <div class="card"><textarea name="general" rows="4" class="note-area" placeholder="z. B. Urlaubsanspruch besprochen …">${esc(n.general)}</textarea></div>
      <h2 class="card-title">Zu einzelnen Monaten (Spalte „Bemerkung“)</h2>
      <div class="card">${p.months.map(({ year: y, month: i }) => `<label class="field stack"><span>${MONTHS[i - 1]}${L.isSeason(emp) ? ` ${y}` : ''}</span><textarea name="m${i}" rows="1" class="note-area" placeholder="–">${esc(n.months[i] || '')}</textarea></label>`).join('')}</div>`,
    onSubmit: f => {
      const months = {};
      for (let m = 1; m <= 12; m++) { const t = f.elements[`m${m}`].value.trim(); if (t) months[m] = t; }
      emp.yearNotes = { ...(emp.yearNotes || {}), [year]: { general: f.elements.general.value.trim(), months } };
      ctx.commit(`Notizen ${w} gesichert`);
      ctx.render();
    },
  });
}

/**
 * Jahresabrechnung in Euro (z. B. ViBa): „Geld erhalten“ (senkt Auszuzahlen), „Auslage“ (erhöht es), „Korrektur“ (±),
 * „opening“ = übernommener Stand (Einstellungen), „set“ = Stand festlegen (bucht die Differenz als Korrektur). Immer mit Notiz.
 */
export function moneySheet(ctx, e, kind, id) {
  if (e.template !== 'yearly' && kind === 'advance' && !id) return specialSheet(ctx, e, null, null, 'advance');
  const old = id ? (ctx.state.money || []).find(x => x.id === id) : null;
  const k = old?.kind || kind;
  const today = L.dateKey(new Date());
  const signed = k === 'correction' || k === 'opening' || k === 'set';
  const stand = date => { const p = L.parseDate(date); return L.yearAccount(ctx.state, e, L.periodKeyOf(e, p.year, p.month)).due; };
  const v = k === 'opening' ? { date: today, amountCents: e.openingCents || 0, note: e.openingCentsNote || '' }
    : old || { date: today, amountCents: 0, note: '' };
  const name = { opening: 'Übernommener Stand', set: 'Stand festlegen' }[k] || L.MONEY_KINDS[k];
  const neg = v.amountCents < 0;
  const form = openSheet({
    title: old ? `${name} bearbeiten` : name, submitLabel: 'Sichern',
    body: `<div class="card">
        ${k === 'opening' ? '' : `<label class="field"><span>${{ received: 'Erhalten am', advance: 'Bezahlt am', set: 'Stand am' }[k] || 'Datum'}</span><input type="date" name="date" value="${esc(v.date)}"></label>`}
        ${k === 'set' ? `<div class="row"><span>Stand bisher</span><b id="money-now">–</b></div>` : ''}
        ${signed ? `<div class="segmented"><button type="button" data-sign="1" class="${neg ? '' : 'selected'}">Plus · ${esc(e.name)} schuldet dir</button><button type="button" data-sign="-1" class="${neg ? 'selected' : ''}">Minus · zu viel erhalten</button></div>` : ''}
        <label class="field"><span>Betrag €</span><input name="amount" inputmode="decimal" value="${v.amountCents ? L.formatAmount(Math.abs(v.amountCents), 100, 2) : ''}" placeholder="z. B. 84,90" autocomplete="off"></label>
        ${signed ? `<div class="row"><span>${k === 'opening' ? 'Stand zu Beginn' : k === 'set' ? 'Wird gebucht' : 'Auszuzahlen'}</span><b id="money-effect">–</b></div>`
    : `<div class="row"><span>Auszuzahlen</span><b>${k === 'received' ? 'wird weniger' : 'wird mehr'}</b></div>`}
        ${k === 'advance' ? `<label class="field"><span>Auslage</span><input name="title" value="${esc(v.title || (old ? v.note : '') || '')}" placeholder="z. B. Druckerei" autocomplete="off"></label>${presetChips(e, 'advance', ctx.state)}` : ''}
        <label class="field"><span>Notiz</span><input name="note" value="${esc(k === 'advance' && old && !old.title ? '' : v.note)}" placeholder="${{ received: 'z. B. Überweisung Rechnung 1', advance: 'optional, z. B. Papier für Flyer', opening: 'z. B. offen aus 2026 laut Rechnung' }[k] || 'z. B. Abgleich mit Kontoauszug'}" autocomplete="off"></label></div>
      <p class="card-foot">${{ received: `Geld, das du von ${esc(e.name)} bekommen hast.`, advance: `Geld, das du für ${esc(e.name)} vorgestreckt oder bezahlt hast.`,
    opening: 'Was zu Beginn noch offen war (Plus) oder was du schon zu viel bekommen hast (Minus). Zählt ab dem ersten Jahr.',
    set: 'Der neue Stand wird als Korrektur mit der Differenz gebucht und bleibt als eigene Zeile sichtbar.' }[k] || 'Korrigiert den Stand um diesen Betrag.'} Alles in Euro, nichts wird in Stunden umgerechnet.${k === 'opening' ? '' : ' Steht in der Jahresübersicht mit Datum und Notiz.'}</p>
      ${old ? '<button type="button" class="btn danger-text" data-sheet-delete>Löschen</button>' : ''}`,
    onSubmit: f => {
      const r = read();
      if (typeof r === 'string') return r;
      const note = f.elements.note.value.trim();
      if (k === 'opening') {
        Object.assign(e, { openingCents: r.cents, openingCentsNote: note });
        ctx.commit(`Übernommener Stand: ${L.signedEuro(r.cents)}`);
        return ctx.render();
      }
      if (!ctx.state.money) ctx.state.money = [];
      const item = old || { id: L.uuid(), employerId: e.id, kind: k === 'set' ? 'correction' : k, createdAt: new Date().toISOString() };
      Object.assign(item, { date: r.date, amountCents: r.cents, note: note || (k === 'set' ? `Stand festgelegt auf ${L.signedEuro(r.target)}` : '') });
      if (k === 'advance') item.title = f.elements.title.value.trim();
      if (!old) ctx.state.money.push(item);
      ctx.commit(`${name}: ${L.signedEuro(L.moneyEffect(item))}`);
      ctx.render();
    },
  });
  const el = form.elements;
  if (k === 'advance') wirePresets(form, 'title');
  let sign = neg ? -1 : 1;
  function read() {
    const date = k === 'opening' ? today : el.date.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Bitte ein Datum wählen.';
    const amount = L.parseAmount(el.amount.value, 100);
    if (amount === null || (!signed && !amount)) return 'Bitte einen Betrag größer 0 eintragen.';
    if (k === 'correction' && !amount) return 'Bitte einen Betrag größer 0 eintragen.';
    if (!signed) return { date, cents: amount };
    if (k !== 'set') return { date, cents: sign * amount };
    const target = sign * amount, cents = target - stand(date);
    if (!cents) return 'Der Stand ist schon genau so – nichts zu buchen.';
    return { date, cents, target };
  }
  const update = () => {
    if (k === 'set' && /^\d{4}-\d{2}-\d{2}$/.test(el.date.value)) form.querySelector('#money-now').textContent = L.signedEuro(stand(el.date.value));
    const out = form.querySelector('#money-effect');
    if (!out) return;
    const r = read();
    out.textContent = typeof r === 'string' ? '–' : k === 'set' ? `Korrektur ${L.signedEuro(r.cents)}` : L.signedEuro(r.cents);
  };
  form.querySelectorAll('[data-sign]').forEach(b => b.addEventListener('click', () => {
    sign = Number(b.dataset.sign);
    form.querySelectorAll('[data-sign]').forEach(x => x.classList.toggle('selected', x === b));
    update();
  }));
  form.addEventListener('input', update);
  update();
  form.querySelector('[data-sheet-delete]')?.addEventListener('click', () => {
    if (!confirm(`${name} über ${L.signedEuro(L.moneyEffect(old))} vom ${old.date.split('-').reverse().join('.')} löschen?`)) return;
    ctx.state.money = ctx.state.money.filter(x => x.id !== old.id);
    ctx.commit(`${name} gelöscht`);
    document.getElementById('sheet').close();
    ctx.render();
  });
  el.amount.focus();
}
