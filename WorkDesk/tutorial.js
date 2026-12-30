// Einführung in drei Teilen: 1) Einrichten (Name, Unterschrift, erster Arbeitgeber mit Einstellungen),
// 2) Oberfläche (die App blättert im Hintergrund mit und markiert den Knopf), 3) der gewählte Modus.
// Jedes Modul lässt sich über Einstellungen → Hilfe auch einzeln aufrufen.
import * as L from './logic.js';
import { esc } from './ui.js';
import { go } from './nav.js';

/** Adresse der App ohne Zusätze (für Link-Datei und Hinweise). */
export const appUrl = () => location.origin + location.pathname;

const KINDS = {
  limit: { label: 'Monatlich mit Grenze', hint: 'z. B. Minijob: höchstens bis zur Grenze ausgezahlt, der Rest aufs Überstundenkonto' },
  monthly: { label: 'Monatlich ohne Grenze', hint: 'jeden Monat alles abrechnen, Überstundenkonto nur bei Bedarf' },
  later: { label: 'Spätere Auszahlung', hint: 'alles geht aufs Konto, Geld trägst du ein, wenn es kommt' },
  yearly: { label: 'Nur Jahresabrechnung', hint: 'Stunden sammeln, einmal im Jahr abrechnen' },
  event: { label: 'Event-Modus', hint: 'ohne Stundenlohn, z. B. Feste: Zeiten und Geld pro Event' },
};
const kindOf = e => (e.docOnly ? 'event' : e.payLater ? 'later' : !e.monthlyReportRequired ? 'yearly' : e.monthlyLimitEnabled ? 'limit' : 'monthly');
const amount = (v, scale, d) => (v ? L.formatAmount(v, scale, d) : '');
const val = id => document.getElementById(id)?.value.trim() ?? '';

// ---------- Module (auch einzeln über Einstellungen → Hilfe) ----------

const MODULES = {
  ui: { title: 'Die Oberfläche', steps: c => [
    { title: 'Startseite', route: '#/', focus: '.list-row.emp, [data-action=new-employer]', body: `<p>Hier stehen alle Arbeitgeber mit den Stunden des Monats. Antippen öffnet die Seite des Arbeitgebers.</p>
        <p>Läuft eine Stempeluhr, steht sie ganz oben. Weiter unten: <b>Jahresauswertung</b> (alle Arbeitgeber zusammen) und die <b>Datensicherung</b>.</p>` },
    { title: 'Allgemeine Einstellungen', route: '#/', focus: '.topbar .icon-btn', body: `<p>Das <b>Zahnrad</b> oben rechts: dein Name, Unterschrift, Heimatadresse für Fahrten, Farbe und Design, Daten sichern und <b>Hilfe</b> mit allen Teilen dieser Einführung.</p>` },
    { title: 'Seite des Arbeitgebers', route: c.emp ? `#/a/${c.emp.id}` : '', focus: '[data-action=stamp-in], [data-action=new-entry]', body: `<p><b>Kommen</b> beim Anfangen, <b>Gehen</b> beim Aufhören. Beginn und Ende werden auf die Viertelstunde gerundet, die echte Zeit bleibt gespeichert.</p>
        <p>Vergessen zu stempeln? <b>Manuell eintragen</b> (im Event-Modus „+ Zeit eintragen“): Datum, Beginn, Ende, Pause, Bemerkung. Standard-Tätigkeiten und zuletzt benutzte Bemerkungen stehen als Vorschläge da.</p>` },
    { title: 'Tabellen', skip: () => !!c.emp?.docOnly, route: c.emp ? `#/a/${c.emp.id}` : '', focus: 'a.table-btn', body: `<p><b>Tabelle</b> (Monat) zeigt alle Tage mit Stunden und Verdienst. Einen Eintrag antippen zum Ändern, mit <b>Auswählen</b> mehrere auf einmal löschen.</p>
        <p>Die Jahrestabelle zeigt alle Monate: gearbeitet, ausgezahlt, Zu-/Abgang auf dem Konto und den Stand.</p>` },
    { title: 'Abrechnen', skip: () => !!c.emp?.docOnly, route: c.emp ? `#/a/${c.emp.id}` : '', focus: '[data-action=start-closing]', body: `<p>Am Monatsende <b>Abrechnung erstellen</b>. Wie das genau läuft, erklärt der Teil zu deinem Modus.</p>
        <p>Nach jeder Änderung erscheint unten kurz <b>Rückgängig</b>. Vertippt beim Stempeln? <b>Stempeln verwerfen</b>.</p>` },
    { title: 'Einstellungen des Arbeitgebers', route: c.emp ? `#/a/${c.emp.id}` : '', focus: '.topbar .icon-btn', body: `<p>Das <b>Zahnrad</b> auf der Seite des Arbeitgebers: Stundenlohn und Grenze (<b>+ Werte ab einem Monat festlegen</b>), Vorlage, Fahrtkosten, Standard-Tätigkeiten, Unterschrift, Farbe, Logo und <b>Kalender-Erinnerung hinzufügen …</b> fürs Monatsende.</p>` },
  ] },
  limit: { title: 'Monatlich mit Grenze', steps: () => [
    { title: 'Grenze und Überstundenkonto', body: `<p>Ausgezahlt wird höchstens bis zur <b>Grenze</b> (z. B. 603 € beim Minijob). Alles darüber geht aufs <b>Überstundenkonto</b>, auf Viertelstunden gerundet.</p>
        <p>Arbeitest du in einem Monat weniger, kommen Stunden vom Konto dazu: Auf dem Stundenzettel stehen dann <b>Überstunden genommen</b> an Tagen, an denen du nicht gearbeitet hast. WorkDesk verteilt sie selbst, du kannst sie ändern.</p>` },
    { title: 'Monat abrechnen', body: `<ol><li><b>Abrechnung erstellen</b>.</li>
        <li>Auszahlung: Vorschlag übernehmen, <b>Eigener Wert …</b> (Stunden oder Euro, mit ±0,25 h) oder <b>Nichts auszahlen</b>.</li>
        <li><b>Tage in der Tabelle wählen</b>: welche Tage aufs Konto gehen, auch halbe Tage.</li>
        <li><b>Vorschau</b> → <b>Buchen &amp; senden</b>.</li></ol>
        <p>Das PDF hat zwei Teile: den <b>Stundenzettel</b> und das <b>Überstundenblatt</b> mit dem Kontoauszug.</p>` },
    { title: 'Das Überstundenblatt', body: `<p>Der Reihe nach: <b>Überstunden genommen</b>, <b>Gearbeitet, nicht ausgezahlt</b>, Pausen (Sauerwald-Vorlage), der hervorgehobene <b>Kontoauszug</b>, der Kasten zu Sonderleistungen und der <b>Verlauf</b> des Jahres.</p>
        <p>Vor jeder Vorschau rechnet WorkDesk alles unabhängig nach. Fehler gefunden? <b>Neu abrechnen</b>.</p>` },
  ] },
  monthly: { title: 'Monatlich ohne Grenze', steps: () => [
    { title: 'Monat abrechnen', body: `<ol><li><b>Abrechnung erstellen</b>.</li>
        <li>Normalerweise wird alles ausgezahlt. Mit <b>Eigener Wert …</b> oder <b>Nichts auszahlen</b> geht der Rest aufs Überstundenkonto.</li>
        <li><b>Vorschau</b>: genau so, wie es verschickt wird. <b>Text bearbeiten</b> ändert einzelne Texte.</li>
        <li><b>Buchen &amp; senden</b>: über das Teilen-Fenster (Mail, WhatsApp …).</li></ol>` },
    { title: 'Später eine Grenze?', body: `<p>Kommt eine Grenze dazu (z. B. Minijob), schaltest du beim Arbeitgeber <b>Monatsobergrenze anwenden</b> ein und trägst sie über <b>+ Werte ab einem Monat festlegen</b> ein. Ab dann läuft alles wie im Teil „Monatlich mit Grenze“.</p>` },
  ] },
  later: { title: 'Spätere Auszahlung', steps: () => [
    { title: 'Alles aufs Konto', body: `<p>Bei <b>Spätere Auszahlung</b> geht die ganze Arbeitszeit aufs Überstundenkonto, als wäre noch nichts bezahlt.</p>
        <p>Kommt Geld, trägst du es auf der Seite des Arbeitgebers unter <b>€ Geld erhalten …</b> ein. WorkDesk rechnet es in Stunden um und zieht sie vom Konto ab.</p>` },
    { title: 'Monatlicher Nachweis', body: `<p>Am Monatsende <b>Abrechnung erstellen</b> → <b>Vorschau</b> → <b>Buchen &amp; senden</b>. Der Stundenzettel zeigt die Stunden, das zweite Blatt „Überstunden – Verrechnung“ den Kontoauszug mit neuem Stand und Geldwert.</p>
        <p>Mit <b>Jahresbericht beginnt im</b> stellst du eine Saison ein (z. B. November bis Oktober).</p>` },
  ] },
  yearly: { title: 'Nur Jahresabrechnung', steps: () => [
    { title: 'Stunden sammeln', body: `<p>Ohne <b>Monatliche Abrechnung</b> trägst du das ganze Jahr nur deine Zeiten (und Fahrten) ein. Auf der Seite des Arbeitgebers stehen oben die Summen des Jahres.</p>
        <p>Geld, das zwischendurch kommt, trägst du unter <b>€ Geld erhalten …</b> ein.</p>` },
    { title: 'Jahresabschluss', body: `<p>Am Ende des Jahres <b>Jahresabschluss erstellen</b>: ein PDF mit allen Einsätzen, Fahrten, der Monatsübersicht und dem Stand, dazu eine Excel-Datei.</p>
        <p>Notizen für den Bericht kannst du jederzeit vorher eintragen.</p>` },
  ] },
  event: { title: 'Event-Modus', steps: () => [
    { title: 'Events', body: `<p>Im Event-Modus gibt es keinen Stundenlohn und keine Abrechnung. Du legst Events an (<b>+ Neues Event</b>, z. B. „Schützenfest Brilon“) und buchst deine Zeiten darauf: <b>Kommen</b>/<b>Gehen</b> oder <b>+ Zeit eintragen</b>.</p>` },
    { title: 'Geld und Nachweise', body: `<ul><li><b>€ Geld bekommen …</b>: was du für das Event bekommen hast; WorkDesk zeigt daraus deinen Stundenschnitt.</li>
        <li><b>Heute als PDF senden …</b> oder <b>📄 Ganzes Event als PDF</b>: Einsatznachweis, auf Wunsch mit Unterschrift.</li>
        <li><b>Event abschließen</b> und <b>✓ Auszahlung abgeschlossen</b>, wenn alles bezahlt ist. Offene Events erinnern dich nach einigen Wochen.</li></ul>` },
    { title: 'Jahresübersicht', body: `<p>Die Jahresübersicht zeigt alle Events mit Stunden, Geld und €/h. Nicht bezahlte Events stehen im nächsten Jahr unter „Noch offen aus Vorjahren“.</p>` },
  ] },
  travel: { title: 'Fahrtkosten', steps: () => [
    { title: 'Kilometer', body: `<p>Mit <b>Fahrtkosten</b> trägst du pro Eintrag die Kilometer ein, oder WorkDesk rechnet die Strecke ab deiner <b>Heimatadresse</b> (allgemeine Einstellungen) aus.</p>
        <p>Den Satz pro Kilometer legst du über <b>+ Werte ab einem Monat festlegen</b> fest. Das Kilometergeld steht in der Tabelle als eigene Spalte und kommt in die Abrechnung.</p>` },
  ] },
  specials: { title: 'Sonderleistungen und Auslagen', steps: () => [
    { title: 'Sonderleistungen und Auslagen', body: `<ul><li><b>Sonderleistung</b> (<b>+ Sonderleistung erfassen</b>): etwas, das du vom Arbeitgeber bekommst, z. B. ein Tablet. Der Betrag wird in Stunden umgerechnet, vom Konto abgezogen und mit den nächsten Stunden abgearbeitet.</li>
        <li><b>Auslage</b> (<b>€ Auslage …</b>, in den Einstellungen des Arbeitgebers einschalten): etwas, das du für den Arbeitgeber bezahlt hast, z. B. Tanken. Sofort in Stunden gutgeschrieben, immer zu deinen Gunsten gerundet.</li></ul>
        <p>Auf dem Überstundenblatt stehen beide im Kasten „Zur Info“, mit Stand der Abarbeitung und deiner Notiz.</p>` },
  ] },
  backup: { title: 'Sichern und neues Handy', steps: () => [
    { title: 'Daten sichern', route: '#/', focus: '[data-action=backup]', body: `<p>Regelmäßig <b>Alle Daten sichern</b> → <b>In Dateien sichern</b> → iCloud Drive, Ordner „WorkDesk“, alte Datei ersetzen. Nach jeder Abrechnung fragt WorkDesk von selbst.</p>
        <p class="muted">Achtung: Wenn du das WorkDesk-Symbol löschst, löscht iOS auch die Daten.</p>` },
    { title: 'Neues Handy', body: `<p>Leg einmal die <b>Link-Datei</b> daneben (Einstellungen → Daten → <b>Link-Datei speichern</b>).</p>
        <ol><li>Auf dem neuen Handy die Link-Datei in der Dateien-App antippen.</li><li>WorkDesk zum Home-Bildschirm hinzufügen.</li>
        <li><b>Daten wiederherstellen …</b> (Startseite unten) und die Sicherung wählen.</li></ol>` },
  ] },
};
/** Für Einstellungen → Hilfe: einzeln aufrufbare Teile. */
export const HELP_MODULES = [['ui', 'Die Oberfläche'], ['limit', 'Monatlich mit Grenze'], ['monthly', 'Monatlich ohne Grenze'], ['later', 'Spätere Auszahlung'],
  ['yearly', 'Nur Jahresabrechnung'], ['event', 'Event-Modus'], ['travel', 'Fahrtkosten'], ['specials', 'Sonderleistungen und Auslagen'], ['backup', 'Sichern und neues Handy']];

// ---------- Einrichten (nur in der kompletten Einführung) ----------

function setupSteps(c) {
  return [
    { title: 'Willkommen bei WorkDesk', body: `<p>WorkDesk erfasst deine Arbeitszeiten und macht daraus fertige <b>Stundenzettel</b>, <b>Abrechnungen</b>, ein <b>Überstundenkonto</b> und <b>Jahresübersichten</b> als PDF und Excel.</p>
        <p>Deine Daten bleiben <b>nur auf diesem Gerät</b>, ohne Konto und ohne Server.</p>
        <p>Drei Teile: <b>1. Einrichten</b> (du und dein erster Arbeitgeber), <b>2. Oberfläche</b>, <b>3. dein Modus</b>. Alles lässt sich später ändern.</p>` },
    { title: 'Zum Home-Bildschirm', body: c.standalone
      ? '<p class="ok-line">✓ Erledigt: Du nutzt WorkDesk schon vom Home-Bildschirm.</p><p>Öffne WorkDesk immer von dort, nicht aus Safari. Beide haben getrennte Daten.</p>'
      : `<ol><li>In Safari unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil).</li><li><b>Zum Home-Bildschirm</b> → <b>Hinzufügen</b>.</li><li>WorkDesk ab jetzt nur über das neue Symbol öffnen.</li></ol>
         <p>Safari und das Symbol haben <b>getrennte Daten</b>. Nur als Home-Bildschirm-App bleiben sie dauerhaft gespeichert.</p>` },
    { title: 'Über dich', body: () => `<p>Dein Name steht auf allen Stundenzetteln und Berichten.</p>
        <label class="field"><span>Vor- und Nachname</span><input id="tut-name" value="${esc(c.state.settings.personName || '')}" placeholder="Vor- und Nachname" autocomplete="name"></label>
        <p>Deine <b>Unterschrift</b> (optional): Foto auf weißem Papier. WorkDesk setzt sie auf Wunsch automatisch unter deine Zettel.</p>
        ${c.state.settings.signature ? '<p class="ok-line">✓ Unterschrift hinterlegt</p>' : ''}
        <label class="btn">${c.state.settings.signature ? 'Andere Unterschrift …' : 'Unterschrift hochladen …'}<input type="file" id="signature-input" accept="image/*" class="visually-hidden"></label>`,
      leave: () => { const v = val('tut-name'); if (v !== (c.state.settings.personName || '')) { c.state.settings.personName = v; c.commit('Name gespeichert'); } return ''; } },
    { title: 'Erster Arbeitgeber', body: () => `<p>${c.emp ? `<b>${esc(c.emp.name)}</b> ist angelegt. Name und Art kannst du hier noch ändern.` : 'Für wen arbeitest du? Weitere Arbeitgeber legst du später auf der Startseite an.'}</p>
        <label class="field"><span>Name</span><input id="tut-emp" value="${esc(c.emp?.name || '')}" placeholder="z. B. Muster GmbH" autocomplete="off"></label>
        <p><b>Wie wird abgerechnet?</b></p>
        <div class="tut-kinds">${Object.entries(KINDS).map(([k, x]) => `<label class="tut-kind"><input type="radio" name="tut-kind" value="${k}" ${(c.emp ? kindOf(c.emp) : c.kind || 'limit') === k ? 'checked' : ''}><span><b>${x.label}</b><small>${x.hint}</small></span></label>`).join('')}</div>
        <p class="muted">Lieber später? Ohne Namen auf „Weiter“.</p>`,
      leave: dir => {
        const name = val('tut-emp'), kind = document.querySelector('input[name=tut-kind]:checked')?.value || 'limit';
        c.kind = kind;
        if (!name) return dir > 0 && c.emp ? 'Bitte einen Namen eingeben.' : '';
        let e = c.emp;
        if (!e) { e = L.newEmployer(name); c.state.employers.push(e); c.emp = e; }
        Object.assign(e, { name, docOnly: kind === 'event', payLater: kind === 'later', monthlyReportRequired: kind !== 'yearly', monthlyLimitEnabled: kind === 'limit',
          template: kind === 'yearly' ? 'yearly' : e.template === 'yearly' ? 'monthly' : e.template });
        c.commit(`Arbeitgeber „${name}“ eingerichtet`); c.render();
        return '';
      } },
    { title: 'Einstellungen', skip: () => !c.emp || c.emp.docOnly, body: () => {
      const e = c.emp, m = L.displayMonth(new Date()), s = L.settingsFor(e, m.year, m.month) || {};
      const tpl = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => `<option value="${k}" ${e.template === k ? 'selected' : ''}>${t.name}</option>`).join('');
      return `<p>Gilt ab <b>${L.MONTH_NAMES[m.month - 1]} ${m.year}</b>. Ändert sich später etwas (z. B. ein neuer Stundenlohn), legst du neue Werte ab einem Monat an; alte Monate bleiben richtig.</p>
        <label class="field"><span>Stundenlohn €</span><input id="tut-wage" inputmode="decimal" placeholder="z. B. 13,90" value="${amount(s.hourlyWageCents, 100, 2)}"></label>
        ${e.monthlyLimitEnabled ? `<label class="field"><span>Grenze € im Monat</span><input id="tut-limit" inputmode="decimal" placeholder="z. B. 603" value="${amount(s.limitKind === 'earnings' ? s.limitValue : 0, 100, 2)}"></label>
          <p class="muted">Höchstens so viel wird im Monat ausgezahlt, der Rest geht aufs Überstundenkonto.</p>` : ''}
        <label class="tut-check"><input type="checkbox" id="tut-travel" ${e.travelEnabled ? 'checked' : ''}><span><b>Fahrtkosten</b> (Kilometergeld)</span></label>
        <label class="field"><span>€ pro km</span><input id="tut-rate" inputmode="decimal" placeholder="z. B. 0,30" value="${amount(s.kilometerRateMillis, 1000, 3)}"></label>
        <label class="field"><span>Vorlage</span><select id="tut-tpl">${tpl}</select></label>
        <p class="muted">Die Vorlage bestimmt, wie der Stundenzettel aussieht. Eine Vorschau gibt es in den Einstellungen des Arbeitgebers.</p>`;
    }, leave: dir => {
      const e = c.emp, wage = L.parseAmount(val('tut-wage'), 100);
      if (!(wage > 0)) return dir > 0 ? 'Bitte einen Stundenlohn größer 0 eingeben.' : '';
      const limit = document.getElementById('tut-limit') ? L.parseAmount(val('tut-limit') || '0', 100) : 0;
      const rate = L.parseAmount(val('tut-rate') || '0', 1000);
      if (limit === null || rate === null) return 'Bitte die Zahlen prüfen.';
      const m = L.displayMonth(new Date());
      let t = e.monthSettings.find(x => x.year === m.year && x.month === m.month);
      if (!t) { t = { ...L.DEFAULT_MONTH, year: m.year, month: m.month }; e.monthSettings.push(t); }
      Object.assign(t, { hourlyWageCents: wage, limitKind: 'earnings', limitValue: e.monthlyLimitEnabled ? limit : 0, kilometerRateMillis: rate, updatedAt: new Date().toISOString() });
      e.travelEnabled = !!document.getElementById('tut-travel')?.checked;
      e.template = document.getElementById('tut-tpl')?.value || e.template;
      c.commit(`Werte für „${e.name}“ gespeichert`); c.render();
      return '';
    } },
    { title: 'Eingerichtet', skip: () => !c.emp, body: () => {
      const e = c.emp, m = L.displayMonth(new Date()), s = L.settingsFor(e, m.year, m.month);
      const rows = [['Art', KINDS[kindOf(e)].label], ...(e.docOnly ? [] : [['Stundenlohn', s ? L.euro(s.hourlyWageCents) : '–']]),
        ...(e.monthlyLimitEnabled && s ? [['Grenze', L.euro(s.limitValue)]] : []), ...(e.travelEnabled && s ? [['Kilometergeld', `${L.formatAmount(s.kilometerRateMillis, 1000, 3)} € / km`]] : []),
        ...(e.docOnly ? [] : [['Vorlage', L.TEMPLATE_INFO[e.template]?.name || e.template]])];
      return `<p><b>${esc(e.name)}</b> ist eingerichtet:</p>
        <div class="tut-sum">${rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
        <p>Alles änderst du jederzeit über das <b>Zahnrad</b> auf der Seite des Arbeitgebers. Jetzt zeige ich dir die Oberfläche.</p>`;
    } },
  ];
}

// ---------- Anzeige ----------

/**
 * Einführung zeigen. ctx: { state, commit, render, standalone }.
 * module: '' = komplett (Einrichten → Oberfläche → Modus); sonst ein Teil aus HELP_MODULES.
 */
export function showTutorial(ctx, module = '') {
  document.getElementById('tutorial')?.remove();
  const c = { ...ctx, emp: null, kind: '' };
  const firstEmp = () => c.emp || ctx.state.employers.find(e => !e.archived) || null;
  const build = () => { // nach jedem Schritt neu: Modus und Fahrtkosten hängen von der Wahl beim Einrichten ab
    if (module) return MODULES[module].steps({ emp: firstEmp() }).map(s => ({ ...s, part: MODULES[module].title }));
    const e = firstEmp(), k = e ? kindOf(e) : 'limit';
    const mods = ['ui', k, ...(e?.travelEnabled && k !== 'event' ? ['travel'] : []), ...(k !== 'event' ? ['specials'] : []), 'backup'];
    return [...setupSteps(c).map(s => ({ ...s, part: '1 · Einrichten' })),
      ...mods.flatMap((m, n) => MODULES[m].steps({ emp: e }).map(s => ({ ...s, part: n === 0 ? '2 · Oberfläche' : `3 · ${MODULES[m].title}` }))),
      { title: 'Fertig', part: 'Fertig', last: true, body: `<p>Das war's. Alle Teile dieser Einführung findest du einzeln unter <b>Einstellungen → Hilfe</b>, auch die anderen Modi.</p>${e ? '' : '<p>Jetzt deinen ersten Arbeitgeber anlegen?</p>'}` }];
  };
  let list = build(), i = 0;
  const box = document.createElement('div');
  box.id = 'tutorial'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  document.body.append(box);
  const unfocus = () => document.querySelectorAll('.tut-focus').forEach(x => x.classList.remove('tut-focus'));
  const finish = () => { unfocus(); if (!module && !ctx.state.settings.tutorialDone) { ctx.state.settings.tutorialDone = true; ctx.save(); } box.remove(); };
  const visible = k => !list[k].skip?.();
  const draw = (msg = '') => {
    const s = list[i];
    unfocus();
    box.classList.toggle('tour', !!s.route);
    if (s.route && location.hash !== s.route) go(s.route);
    const shown = list.filter((_, k) => visible(k)), pos = shown.indexOf(s), last = pos === shown.length - 1;
    box.innerHTML = `<div class="tut-card">
      <div class="tut-head"><span class="tut-part">${esc(s.part || '')}</span><span class="tut-count">${pos + 1} / ${shown.length}</span></div>
      <div class="tut-bar"><span style="width:${Math.round((pos + 1) / shown.length * 100)}%"></span></div>
      <h2>${esc(s.title)}</h2><div class="tut-body">${typeof s.body === 'function' ? s.body() : s.body}</div>${msg ? `<p class="warn">${esc(msg)}</p>` : ''}
      <div class="tut-nav">
        ${pos ? '<button class="btn" data-tut="back">Zurück</button>' : '<button class="btn" data-tut="skip">Überspringen</button>'}
        ${last ? (module || firstEmp() ? '<button class="btn primary" data-tut="end">Fertig</button>'
      : '<button class="btn primary" data-tut="end" data-action="new-employer">Arbeitgeber anlegen</button>')
    : '<button class="btn primary" data-tut="next">Weiter</button>'}
      </div></div>`;
    if (s.focus) setTimeout(() => { // Knopf in der App markieren und oberhalb der Karte sichtbar machen
      const el = document.querySelector(s.focus);
      if (!el) return;
      el.classList.add('tut-focus');
      el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -90);
    }, 300);
  };
  const move = dir => {
    const err = list[i].leave?.(dir);
    if (err) { draw(err); return; }
    if (!module) list = build();
    let j = i + dir;
    while (j > 0 && j < list.length - 1 && !visible(j)) j += dir;
    i = Math.max(0, Math.min(list.length - 1, j));
    draw();
  };
  box.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tut]');
    if (!b) return;
    const k = b.dataset.tut;
    if (k === 'next') move(1);
    else if (k === 'back') move(-1);
    else { list[i].leave?.(0); finish(); } // skip / end: „Arbeitgeber anlegen“ läuft danach über den normalen Knopf (data-action)
  });
  box.addEventListener('change', ev => { if (ev.target.id === 'signature-input') setTimeout(() => draw(), 1500); }); // Hinweis „Unterschrift hinterlegt“
  draw();
}

/** Kleine HTML-Datei mit dem App-Link, zum Ablegen in iCloud Drive neben der Sicherung. */
export function linkFile() {
  const url = esc(appUrl());
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>WorkDesk öffnen</title>
<style>body{font:17px -apple-system,system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#111}
a.b{display:block;background:#2f6fe4;color:#fff;text-align:center;padding:16px;border-radius:12px;font-weight:600;text-decoration:none;font-size:19px}
code{word-break:break-all;background:#f1f1f1;padding:2px 6px;border-radius:6px}li{margin:6px 0}</style></head>
<body><h1>WorkDesk</h1>
<p><a class="b" href="${url}">WorkDesk öffnen</a></p>
<p>Adresse: <code>${url}</code></p>
<h3>Neues Handy oder Daten verloren?</h3>
<ol><li>Den Knopf oben tippen (die Seite öffnet sich in Safari).</li>
<li>In Safari <b>Teilen → Zum Home-Bildschirm</b>.</li>
<li>WorkDesk über das neue Symbol öffnen und <b>Daten wiederherstellen</b> tippen.</li>
<li>Die Datei „WorkDesk Sicherung“ aus diesem Ordner wählen.</li></ol>
</body></html>
`;
}
