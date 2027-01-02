// Einführung in drei Teilen: 1) Einrichten (Name, Unterschrift, erster Arbeitgeber mit Einstellungen),
// 2) Oberfläche (die App blättert im Hintergrund mit und markiert den Knopf), 3) der gewählte Modus.
// Jedes Modul lässt sich über Einstellungen → Hilfe auch einzeln aufrufen.
import * as L from './logic.js';
import { esc, monthKey } from './ui.js';
import { go } from './nav.js';

/** Adresse der App ohne Zusätze (für Link-Datei und Hinweise). */
export const appUrl = () => location.origin + location.pathname;

export const KINDS = {
  limit: { label: 'Monatlich mit Grenze', hint: 'z. B. Minijob: höchstens bis zur Grenze ausgezahlt, der Rest aufs Überstundenkonto' },
  monthly: { label: 'Monatlich ohne Grenze', hint: 'selten: angemeldet ohne Stundengrenze, jeden Monat alles abrechnen und auszahlen' },
  later: { label: 'Nicht angemeldeter Job', hint: 'Geld kommt bar oder später: alle Stunden gehen aufs Konto, du trägst ein, was du bekommst – WorkDesk zieht es ab' },
  yearly: { label: 'Nur Jahresabrechnung', hint: 'für Jobs mit wenigen Einsätzen im Jahr: Stunden sammeln, Geldeingänge jederzeit buchen, einmal im Jahr abrechnen' },
  event: { label: 'Event-Modus', hint: 'ohne Stundenlohn, z. B. Feste: Zeiten und Geld pro Event' },
  salary: { label: 'Gehalt', hint: 'festes Gehalt im Monat: du schreibst die Stunden auf, WorkDesk rechnet daraus deinen Stundenlohn aus' },
};
/**
 * Abrechnungsart setzen: dieselben Schalter wie früher einzeln (Event-Modus, Spätere Auszahlung, Monatliche Abrechnung, Grenze).
 * Die Vorlage ändert nur die Einführung (withTemplate); in den Einstellungen wählst du sie selbst.
 */
export function applyKind(e, kind, withTemplate = false) {
  Object.assign(e, { docOnly: kind === 'event', payLater: kind === 'later', monthlyReportRequired: kind !== 'yearly', monthlyLimitEnabled: kind === 'limit', salaried: kind === 'salary' });
  if (withTemplate || kind === 'salary') e.template = kind === 'yearly' ? 'yearly' : kind === 'salary' || e.template === 'yearly' ? 'monthly' : e.template;
}
export const kindOf = e => (e.salaried ? 'salary' : e.docOnly ? 'event' : e.payLater ? 'later' : !e.monthlyReportRequired ? 'yearly' : e.monthlyLimitEnabled ? 'limit' : 'monthly');
const amount = (v, scale, d) => (v ? L.formatAmount(v, scale, d) : '');
const val = id => document.getElementById(id)?.value.trim() ?? '';

// ---------- Module (auch einzeln über Einstellungen → Hilfe) ----------

// Jeder Schritt springt auf die Seite, um die es geht (route), und markiert die Knöpfe, die er erklärt (focus, auch mehrere).
// Ohne passenden Arbeitgeber (c.emp) gibt es nur die Erklärung, ohne Seite.
const on = (e, sub, focus) => (e ? { route: `#/a/${e.id}${sub}`, focus } : {});
const thisMonth = () => monthKey(L.currentMonth(new Date()));

const MODULES = {
  ui: { title: 'Die Oberfläche', steps: c => [
    { title: 'Startseite', route: '#/', focus: '.list-row.emp, [data-action=new-employer]', body: `<p>Hier stehen alle Arbeitgeber mit den Stunden des Monats. Antippen öffnet die Seite des Arbeitgebers. Läuft eine Stempeluhr, steht sie ganz oben.</p>` },
    { title: 'Unten auf der Startseite', route: '#/', focus: 'a[href^="#/auswertung"], [data-action=backup]', body: `<p><b>Jahresauswertung</b>: alle Arbeitgeber eines Jahres zusammen.</p>
        <p><b>Alle Daten sichern</b> und <b>Daten wiederherstellen …</b>: deine Sicherung in iCloud Drive.</p>` },
    { title: 'Zahnrad', route: '#/', focus: '.topbar .icon-btn', body: `<p>Das <b>Zahnrad</b> oben rechts öffnet die allgemeinen Einstellungen.</p>` },
    { title: 'Allgemeine Einstellungen', route: '#/einstellungen', focus: '[data-setting=personName], .btn:has(#signature-input)', body: `<p>Dein <b>Name</b> und deine <b>Unterschrift</b> für alle Stundenzettel.</p>
        <p>Weiter unten: Farbe und Design, <b>Daten</b> (Sichern, Wiederherstellen, Link-Datei), <b>Hilfe</b> mit allen Teilen dieser Einführung und die <b>Heimatadresse</b> für Fahrten.</p>` },
    { title: 'Hilfe', route: '#/einstellungen', focus: '[data-action=tutorial]:not([data-module])', body: `<p>Hier rufst du die <b>komplette Einführung</b> oder jeden Teil einzeln wieder auf.</p>` },
    { title: 'Seite des Arbeitgebers', ...on(c.emp, '', '[data-action=stamp-in], [data-action=quick-out]'), body: `<p><b>Kommen</b> beim Anfangen, <b>Gehen</b> beim Aufhören. Beginn und Ende werden auf die Viertelstunde gerundet, die echte Zeit bleibt gespeichert.</p>
        <p>Vertippt? Während die Uhr läuft, gibt es <b>Stempeln verwerfen</b>.</p>` },
    { title: 'Manuell eintragen', ...on(c.emp, '', '[data-action=new-entry]'), body: `<p>Vergessen zu stempeln? <b>Manuell eintragen</b> (im Event-Modus „+ Zeit eintragen“): Datum, Beginn, Ende, Pause, Bemerkung. Standard-Tätigkeiten und zuletzt benutzte Bemerkungen stehen als Vorschläge da.</p>
        <p>Nach jeder Änderung erscheint unten kurz <b>Rückgängig</b>.</p>` },
    { title: 'Tabellen', skip: () => !!c.emp?.docOnly, ...on(c.emp, '', 'a.table-btn'), body: `<p><b>Tabelle</b> öffnet den Monat bzw. das Jahr. Mit <b>‹ ›</b> daneben blätterst du zu anderen Monaten und Jahren.</p>` },
    { title: 'Monatstabelle', skip: () => !!c.emp?.docOnly, ...on(c.emp, `/monat/${thisMonth()}`, '[data-action=toggle-select-mode]'), body: `<p>Alle Tage mit Stunden und Verdienst. Einen Eintrag antippen zum Ändern, mit <b>Auswählen</b> mehrere auf einmal löschen.</p>
        <p>Die Jahrestabelle zeigt alle Monate: gearbeitet, ausgezahlt, Zu-/Abgang auf dem Konto und den Stand.</p>` },
    { title: 'Abrechnen', skip: () => !!c.emp?.docOnly, ...on(c.emp, '', '[data-action=start-closing], [data-action=report][data-kind=pdf]'), body: `<p>Am Monatsende <b>Abrechnung erstellen</b>. Wie das genau läuft, erklärt der Teil zu deinem Modus.</p>
        <p><b>PDF</b> und <b>Excel / Numbers</b> machen jederzeit einen Zwischenstand, ohne etwas zu buchen.</p>` },
    { title: 'Zahnrad des Arbeitgebers', ...on(c.emp, '', '.topbar .icon-btn'), body: `<p>Jeder Arbeitgeber hat sein eigenes <b>Zahnrad</b> oben rechts.</p>` },
    { title: 'Einstellungen des Arbeitgebers', ...on(c.emp, '/einstellungen', 'input[name=emp-kind]:checked'), body: `<p>Ganz oben die <b>Abrechnungsart</b>: Monatlich mit Grenze, Monatlich ohne Grenze, Nicht angemeldeter Job, Nur Jahresabrechnung oder Event-Modus. Darunter stehen nur die Einstellungen, die dazu passen.</p>
        <p>Unter jedem Schalter steht kurz, was er macht.</p>` },
    { title: 'Lohn und Vorlage', skip: () => !!c.emp?.docOnly || !!c.emp?.salaried, ...on(c.emp, '/einstellungen', '[data-action=new-month], [data-field=template]'), body: `<p>Stundenlohn, Grenze und Kilometersatz über <b>+ Werte ab einem Monat festlegen</b>, dazu die <b>Vorlage</b> für den Stundenzettel.</p>
        <p>Weiter unten: Zeiterfassung, Bemerkungen, Sonderleistungen, Überstundenkonto, <b>Kalender-Erinnerung hinzufügen …</b>, Name und Adresse, Logo.</p>` },
  ] },
  limit: { title: 'Monatlich mit Grenze', steps: c => [
    { title: 'Grenze und Überstundenkonto', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=limit], [data-action=new-month]'), body: `<p>Mit der Abrechnungsart <b>Monatlich mit Grenze</b> wird höchstens bis zur <b>Grenze</b> ausgezahlt (z. B. 603 € beim Minijob). Die Grenze trägst du über <b>+ Werte ab einem Monat festlegen</b> ein.</p>
        <p>Alles darüber geht aufs <b>Überstundenkonto</b>, auf Viertelstunden gerundet.</p>` },
    { title: 'Überstundenkonto', ...on(c.emp, '/einstellungen', '#ueberstunden'), body: `<p>Hier steht der <b>Kontostand</b> mit allen Korrekturen. Übernommene Überstunden aus der Zeit vor WorkDesk trägst du hier ein.</p>` },
    { title: 'Überstunden genommen', ...on(c.emp, '/einstellungen', '[data-field=allocationMaxMinutes], [data-field=allocationOnHolidays]'), body: `<p>Arbeitest du in einem Monat weniger, kommen Stunden vom Konto dazu. Auf dem Stundenzettel stehen sie an Tagen, an denen du nicht gearbeitet hast.</p>
        <p>Hier legst du fest, wie viel <b>höchstens pro Tag</b> und ob <b>auch an Feiertagen</b>. WorkDesk verteilt sie selbst, du kannst sie ändern.</p>` },
    { title: 'Monat abrechnen', ...on(c.emp, '', '[data-action=start-closing]'), body: `<p>Am Monatsende tippst du auf <b>Abrechnung erstellen</b>. Ich zeige dir die Seite, gebucht wird dabei nichts.</p>` },
    { title: 'Auszahlung wählen', ...on(c.emp, `/abschluss/${thisMonth()}`, '[data-action=custom-paid], [data-action=set-paid][data-min="0"]:not([data-label-h]), .segmented:has([data-action=paid-mode])'), body: `<p>WorkDesk schlägt die Auszahlung vor (bis zur Grenze). Oder <b>Eigener Wert …</b> (in Stunden oder Euro, mit ±0,25 h) oder <b>Nichts auszahlen</b>.</p>` },
    { title: 'Tage wählen', ...on(c.emp, `/abschluss/${thisMonth()}`, '.pick-chip'), body: `<p>Mit <b>Tage in der Tabelle wählen</b> bestimmst du, welche Tage aufs Konto gehen, auch halbe Tage.</p>` },
    { title: 'Vorschau und senden', ...on(c.emp, `/abschluss/${thisMonth()}`, '[data-action=closing-preview], #close-note'), body: `<p>Eine <b>Bemerkung</b> erscheint auf dem Überstundenblatt. <b>Vorschau</b> zeigt das PDF genau so, wie es verschickt wird, dann <b>Buchen &amp; senden</b>.</p>
        <p>Das PDF hat zwei Teile: den <b>Stundenzettel</b> und das <b>Überstundenblatt</b> mit Kontoauszug, Kasten zu Sonderleistungen und dem <b>Verlauf</b> des Jahres. Vor jeder Vorschau rechnet WorkDesk alles unabhängig nach.</p>` },
  ] },
  monthly: { title: 'Monatlich ohne Grenze', steps: c => [
    { title: 'Abrechnungsart', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=monthly]'), body: `<p><b>Monatlich ohne Grenze</b> ist eher selten: eine angemeldete Stelle ohne Stundengrenze, jeden Monat wird alles ausgezahlt.</p>
        <p>Kommt das Geld bar oder unregelmäßig, passt <b>Nicht angemeldeter Job</b> besser.</p>` },
    { title: 'Monat abrechnen', ...on(c.emp, '', '[data-action=start-closing]'), body: `<p>Am Monatsende tippst du auf <b>Abrechnung erstellen</b>. Ich zeige dir die Seite, gebucht wird dabei nichts.</p>` },
    { title: 'Auszahlung', ...on(c.emp, `/abschluss/${thisMonth()}`, '[data-action=custom-paid], [data-action=set-paid][data-min="0"]:not([data-label-h])'), body: `<p>Normalerweise wird alles ausgezahlt. Mit <b>Eigener Wert …</b> oder <b>Nichts auszahlen</b> geht der Rest aufs Überstundenkonto.</p>` },
    { title: 'Vorschau und senden', ...on(c.emp, `/abschluss/${thisMonth()}`, '[data-action=closing-preview]'), body: `<p><b>Vorschau</b>: genau so, wie es verschickt wird. <b>Text bearbeiten</b> ändert einzelne Texte.</p>
        <p><b>Buchen &amp; senden</b>: über das Teilen-Fenster (Mail, WhatsApp …).</p>` },
    { title: 'Später eine Grenze?', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=limit], [data-action=new-month]'), body: `<p>Kommt eine Grenze dazu (z. B. Minijob), wählst du oben die Abrechnungsart <b>Monatlich mit Grenze</b> und trägst sie über <b>+ Werte ab einem Monat festlegen</b> ein. Ab dann läuft alles wie im Teil „Monatlich mit Grenze“.</p>` },
  ] },
  later: { title: 'Nicht angemeldeter Job', steps: c => [
    { title: 'Alles aufs Konto', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=later]'), body: `<p>Bei einem <b>nicht angemeldeten Job</b> kommt das Geld bar oder später. Deshalb geht die ganze Arbeitszeit aufs Überstundenkonto, als wäre noch nichts bezahlt.</p>` },
    { title: 'Geld erhalten', ...on(c.emp, '', '[data-action=payment-new]'), body: `<p>Kommt Geld, tippst du auf <b>€ Geld erhalten …</b>. WorkDesk rechnet es in Stunden um und zieht sie vom Konto ab.</p>` },
    { title: 'Monatlicher Nachweis', ...on(c.emp, '', '[data-action=start-closing]'), body: `<p>Am Monatsende <b>Abrechnung erstellen</b>, auch wenn noch nichts ausgezahlt wird.</p>` },
    { title: 'Buchen und senden', ...on(c.emp, `/abschluss/${thisMonth()}`, '[data-action=closing-preview], #close-after'), body: `<p>Hier siehst du, was aufs Konto geht und den Stand danach. <b>Vorschau</b> → <b>Buchen &amp; senden</b>.</p>
        <p>Der Stundenzettel zeigt die Stunden, das zweite Blatt „Überstunden – Verrechnung“ den Kontoauszug mit neuem Stand und Geldwert.</p>` },
    { title: 'Saison', ...on(c.emp, '/einstellungen', '[data-field=seasonStart]'), body: `<p>Mit <b>Jahresbericht beginnt im</b> stellst du eine Saison ein (z. B. November bis Oktober).</p>` },
  ] },
  yearly: { title: 'Nur Jahresabrechnung', steps: c => [
    { title: 'Abrechnungsart', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=yearly]'), body: `<p><b>Nur Jahresabrechnung</b> passt für Jobs mit wenigen Einsätzen oder Arbeitstagen im Jahr. Es gibt keine Monatsabrechnung: Du sammelst die Stunden und rechnest einmal im Jahr ab.</p>
        <p>Geldeingänge buchst du trotzdem jederzeit. Mit der Vorlage <b>Jahresübersicht</b> wird der Stand in Euro geführt.</p>` },
    { title: 'Stunden sammeln', ...on(c.emp, '', '[data-action=stamp-in], [data-action=new-entry]'), body: `<p>Du trägst das ganze Jahr nur deine Zeiten (und Fahrten) ein. Oben auf der Seite stehen die Summen des Jahres.</p>` },
    { title: 'Geld erhalten', ...on(c.emp, '', '[data-action=money][data-kind=received], [data-action=payment-new]'), body: `<p>Jede Zahlung trägst du gleich unter <b>€ Geld erhalten …</b> ein, auch einzeln nach einem Einsatz. Der Stand zeigt dann jederzeit, was noch offen ist.</p>` },
    { title: 'Jahrestabelle', ...on(c.emp, '', 'a.table-btn[href*="/jahr/"]'), body: `<p>Die <b>Tabelle</b> des Jahres zeigt alle Monate mit Stunden und Geld.</p>` },
    { title: 'Jahresabschluss', ...on(c.emp, '', '[data-action=year-close], [data-action=year-notes]'), body: `<p>Am Ende des Jahres <b>Jahresabschluss erstellen</b>: ein PDF mit allen Einsätzen, Fahrten, der Monatsübersicht und dem Stand, dazu eine Excel-Datei.</p>
        <p><b>✎ Notizen</b> für den Bericht kannst du jederzeit vorher eintragen.</p>` },
  ] },
  event: { title: 'Event-Modus', steps: c => {
    const ev = c.emp && (c.state.events || []).filter(x => x.employerId === c.emp.id && !x.settled).at(-1);
    return [
      { title: 'Abrechnungsart', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=event]'), body: `<p>Im <b>Event-Modus</b> gibt es keinen Stundenlohn, keine Abrechnung und kein Überstundenkonto. Die Einstellungen sind deshalb kürzer: Zeiterfassung, Einsatznachweis, Bemerkungen und die Erinnerung, wenn Geld fehlt.</p>` },
      { title: 'Events', ...on(c.emp, '', '[data-action=event-new]'), body: `<p>Du legst Events an mit <b>+ Neues Event</b>, z. B. „Schützenfest Brilon“.</p>` },
      { title: 'Zeiten buchen', ...on(c.emp, '', '.event-pick, [data-action=stamp-in], [data-action=new-entry]'), body: `<p>Event wählen und <b>Kommen</b>/<b>Gehen</b> oder <b>+ Zeit eintragen</b>. Ohne laufendes Event legst du zuerst eins an.</p>` },
      { title: 'Geld bekommen', ...on(c.emp, '', '[data-action=event-pay]'), body: `<p><b>€ Geld bekommen …</b>: was du für ein Event bekommen hast. WorkDesk zeigt daraus deinen Stundenschnitt.</p>` },
      { title: 'Nachweise und Abschluss', ...(ev ? on(c.emp, `/event/${ev.id}`, '.big-pdf, [data-action=event-close], [data-action=event-settle]') : on(c.emp, '', '.list-row[href*="/alle"]')), body: `<p>Im Event: <b>📄 Ganzes Event als PDF</b> oder einzelne Buchungen als Einsatznachweis, auf Wunsch mit Unterschrift.</p>
          <p><b>Event abschließen</b> und <b>✓ Auszahlung abgeschlossen</b>, wenn alles bezahlt ist. Offene Events erinnern dich nach einigen Wochen.</p>` },
      { title: 'Jahresübersicht', ...on(c.emp, `/events/${new Date().getFullYear()}`, '[data-action=event-report]'), body: `<p>Alle Events des Jahres mit Stunden, Geld und €/h, als <b>PDF</b> oder <b>Excel</b>. Nicht bezahlte Events stehen im nächsten Jahr unter „Noch offen aus Vorjahren“.</p>` },
    ];
  } },
  salary: { title: 'Gehalt', steps: c => [
    { title: 'Abrechnungsart', ...on(c.emp, '/einstellungen', 'input[name=emp-kind][value=salary]'), body: `<p>Bei <b>Gehalt</b> bekommst du jeden Monat einen festen Betrag. Du schreibst nur deine Stunden auf, WorkDesk rechnet daraus aus, was du pro Stunde verdienst.</p>
        <p>Es gibt kein Überstundenkonto und keine Grenze.</p>` },
    { title: 'Gehalt eintragen', ...on(c.emp, '/einstellungen', '[data-action=new-month]'), body: `<p>Dein Gehalt trägst du über <b>+ Gehalt ab einem Monat festlegen</b> ein. Bekommst du später mehr, legst du einfach einen neuen Monat an.</p>` },
    { title: 'Stunden aufschreiben', ...on(c.emp, '', '[data-action=stamp-in], [data-action=new-entry]'), body: `<p>Wie immer: <b>Kommen</b>/<b>Gehen</b> oder <b>Manuell eintragen</b>.</p>` },
    { title: 'Extras', ...on(c.emp, '', '.stamp-box [data-action=salary-extra]'), body: `<p>Bekommst du etwas zusätzlich (Bonus, Trinkgeld, Weihnachtsgeld), tippst du auf <b>€ Extra erhalten …</b>. Es kommt zum Gehalt des Monats dazu.</p>` },
    { title: 'Dein Stundenlohn', ...on(c.emp, '', '.salary-rate'), body: `<p>Oben auf der Seite siehst du jederzeit: gearbeitete Stunden, Gehalt, Extras und den <b>Stundenlohn</b> des Monats (alles Bekommene ÷ Stunden).</p>` },
    { title: 'Abrechnung', ...on(c.emp, '', '[data-action=start-closing]'), body: `<p>Am Monatsende <b>Abrechnung erstellen</b>: Das PDF hat den Stundenzettel und eine Übersicht mit Gehalt, Extras, Stundenlohn und dem Verlauf im Jahr.</p>
        <p>Danach kannst du es jederzeit mit <b>Abrechnung ansehen</b> öffnen.</p>` },
    { title: 'Jahresübersicht', ...on(c.emp, '', 'a.table-btn[href*="/jahr/"]'), body: `<p>Die <b>Tabelle</b> des Jahres zeigt alle Monate mit Stunden, Geld und Stundenlohn, dazu den Durchschnitt. Als PDF oder Excel über die Knöpfe darunter.</p>` },
  ] },
  travel: { title: 'Fahrtkosten', steps: c => [
    { title: 'Heimatadresse', route: '#/einstellungen', focus: '[data-setting=homeAddress]', body: `<p>Deine <b>Heimatadresse</b> ist der Startpunkt für Fahrten. Daraus rechnet WorkDesk die Strecke aus.</p>` },
    { title: 'Kilometer', ...on(c.emp, '/einstellungen', '[data-field=travelEnabled], [data-action=new-month]'), body: `<p><b>Fahrtkosten erfassen</b> schaltest du pro Arbeitgeber ein. Den Satz pro Kilometer legst du über <b>+ Werte ab einem Monat festlegen</b> fest.</p>` },
    { title: 'Beim Eintragen', ...on(c.emp, '', '[data-action=new-entry]'), body: `<p>In jedem Eintrag trägst du die Kilometer ein oder lässt die Strecke ausrechnen. Das Kilometergeld steht in der Tabelle als eigene Spalte und kommt in die Abrechnung.</p>` },
  ] },
  specials: { title: 'Sonderleistungen und Auslagen', steps: c => [
    { title: 'Sonderleistungen und Auslagen', ...on(c.emp, '', 'a[href$="/sonderleistungen"], .advance-btn'), body: `<p>Auf der Seite des Arbeitgebers öffnest du <b>Sonderleistungen, Auslagen &amp; Geld erhalten</b>. Ist es eingeschaltet, gibt es dort auch die Schnellwahl <b>€ Auslage …</b>.</p>` },
    { title: 'Sonderleistung', ...on(c.emp, '/sonderleistungen', '[data-action=new-special]'), body: `<p><b>+ Sonderleistung</b>: etwas, das du vom Arbeitgeber bekommst, z. B. ein Tablet. Der Betrag wird in Stunden umgerechnet, vom Konto abgezogen und mit den nächsten Stunden abgearbeitet.</p>` },
    { title: 'Auslage', ...on(c.emp, '/sonderleistungen', '[data-action=money][data-kind=advance]'), body: `<p><b>+ Auslage</b>: etwas, das du für den Arbeitgeber bezahlt hast, z. B. Tanken. Sofort in Stunden gutgeschrieben, immer zu deinen Gunsten gerundet.</p>
        <p>Auf dem Überstundenblatt stehen beide im Kasten „Zur Info“, mit Stand der Abarbeitung und deiner Notiz.</p>` },
  ] },
  backup: { title: 'Sichern und neues Handy', steps: () => [
    { title: 'Daten sichern', route: '#/', focus: '[data-action=backup]', body: `<p>Regelmäßig <b>Alle Daten sichern</b> → <b>In Dateien sichern</b> → iCloud Drive, Ordner „WorkDesk“, alte Datei ersetzen. Nach jeder Abrechnung fragt WorkDesk von selbst.</p>
        <p class="muted">Achtung: Wenn du das WorkDesk-Symbol löschst, löscht iOS auch die Daten.</p>` },
    { title: 'Link-Datei', route: '#/einstellungen', focus: '[data-action=link-file]', body: `<p>Leg einmal die <b>Link-Datei</b> neben die Sicherung. Damit findest du die App auf einem neuen Handy wieder.</p>` },
    { title: 'Neues Handy', route: '#/', focus: '.btn:has(#restore-input)', body: `<ol><li>Auf dem neuen Handy die Link-Datei in der Dateien-App antippen.</li><li>WorkDesk zum Home-Bildschirm hinzufügen.</li>
        <li><b>Daten wiederherstellen …</b> tippen und die Sicherung wählen.</li></ol>` },
  ] },
};
/** Für Einstellungen → Hilfe: einzeln aufrufbare Teile. */
export const HELP_MODULES = [['ui', 'Die Oberfläche'], ['limit', 'Monatlich mit Grenze'], ['monthly', 'Monatlich ohne Grenze'], ['later', 'Nicht angemeldeter Job'],
  ['yearly', 'Nur Jahresabrechnung'], ['event', 'Event-Modus'], ['salary', 'Gehalt'], ['travel', 'Fahrtkosten'], ['specials', 'Sonderleistungen und Auslagen'], ['backup', 'Sichern und neues Handy']];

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
        e.name = name; applyKind(e, kind, true);
        c.commit(`Arbeitgeber „${name}“ eingerichtet`); c.render();
        return '';
      } },
    { title: 'Einstellungen', skip: () => !c.emp || c.emp.docOnly, body: () => {
      const e = c.emp, m = L.displayMonth(new Date()), s = L.settingsFor(e, m.year, m.month) || {};
      const tpl = Object.entries(L.TEMPLATE_INFO).map(([k, t]) => `<option value="${k}" ${e.template === k ? 'selected' : ''}>${t.name}</option>`).join('');
      return `<p>Gilt ab <b>${L.MONTH_NAMES[m.month - 1]} ${m.year}</b>. Ändert sich später etwas (z. B. ein neuer Stundenlohn), legst du neue Werte ab einem Monat an; alte Monate bleiben richtig.</p>
        ${e.salaried ? `<label class="field"><span>Gehalt € im Monat</span><input id="tut-wage" inputmode="decimal" placeholder="z. B. 450,00" value="${amount(s.salaryCents, 100, 2)}"></label>
          <p class="muted">Dein festes Gehalt. Daraus und aus deinen Stunden rechnet WorkDesk jeden Monat den Stundenlohn aus.</p>`
    : `<label class="field"><span>Stundenlohn €</span><input id="tut-wage" inputmode="decimal" placeholder="z. B. 13,90" value="${amount(s.hourlyWageCents, 100, 2)}"></label>`}
        ${e.monthlyLimitEnabled ? `<label class="field"><span>Grenze € im Monat</span><input id="tut-limit" inputmode="decimal" placeholder="z. B. 603" value="${amount(s.limitKind === 'earnings' ? s.limitValue : 0, 100, 2)}"></label>
          <p class="muted">Höchstens so viel wird im Monat ausgezahlt, der Rest geht aufs Überstundenkonto.</p>` : ''}
        <label class="tut-check"><input type="checkbox" id="tut-travel" ${e.travelEnabled ? 'checked' : ''}><span><b>Fahrtkosten</b> (Kilometergeld)</span></label>
        <label class="field"><span>€ pro km</span><input id="tut-rate" inputmode="decimal" placeholder="z. B. 0,30" value="${amount(s.kilometerRateMillis, 1000, 3)}"></label>
        ${e.salaried ? '' : `<label class="field"><span>Vorlage</span><select id="tut-tpl">${tpl}</select></label>
        <p class="muted">Die Vorlage bestimmt, wie der Stundenzettel aussieht. Eine Vorschau gibt es in den Einstellungen des Arbeitgebers.</p>`}`;
    }, leave: dir => {
      const e = c.emp, wage = L.parseAmount(val('tut-wage'), 100);
      if (!(wage > 0)) return dir > 0 ? (e.salaried ? 'Bitte dein Gehalt im Monat eingeben.' : 'Bitte einen Stundenlohn größer 0 eingeben.') : '';
      const limit = document.getElementById('tut-limit') ? L.parseAmount(val('tut-limit') || '0', 100) : 0;
      const rate = L.parseAmount(val('tut-rate') || '0', 1000);
      if (limit === null || rate === null) return 'Bitte die Zahlen prüfen.';
      const m = L.displayMonth(new Date());
      let t = e.monthSettings.find(x => x.year === m.year && x.month === m.month);
      if (!t) { t = { ...L.DEFAULT_MONTH, year: m.year, month: m.month }; e.monthSettings.push(t); }
      Object.assign(t, { ...(e.salaried ? { salaryCents: wage, hourlyWageCents: 0 } : { hourlyWageCents: wage }), limitKind: 'earnings', limitValue: e.monthlyLimitEnabled ? limit : 0, kilometerRateMillis: rate, updatedAt: new Date().toISOString() });
      e.travelEnabled = !!document.getElementById('tut-travel')?.checked;
      e.template = document.getElementById('tut-tpl')?.value || e.template;
      c.commit(`Werte für „${e.name}“ gespeichert`); c.render();
      return '';
    } },
    { title: 'Eingerichtet', skip: () => !c.emp, body: () => {
      const e = c.emp, m = L.displayMonth(new Date()), s = L.settingsFor(e, m.year, m.month);
      const rows = [['Art', KINDS[kindOf(e)].label], ...(e.docOnly ? [] : e.salaried ? [['Gehalt im Monat', s ? L.euro(s.salaryCents || 0) : '–']] : [['Stundenlohn', s ? L.euro(s.hourlyWageCents) : '–']]),
        ...(e.monthlyLimitEnabled && s ? [['Grenze', L.euro(s.limitValue)]] : []), ...(e.travelEnabled && s ? [['Kilometergeld', `${L.formatAmount(s.kilometerRateMillis, 1000, 3)} € / km`]] : []),
        ...(e.docOnly || e.salaried ? [] : [['Vorlage', L.TEMPLATE_INFO[e.template]?.name || e.template]])];
      return `<p><b>${esc(e.name)}</b> ist eingerichtet:</p>
        <div class="tut-sum">${rows.map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>
        <p>Alles änderst du jederzeit über das <b>Zahnrad</b> auf der Seite des Arbeitgebers, auch die Abrechnungsart. Jetzt zeige ich dir die Oberfläche.</p>`;
    } },
  ];
}

// ---------- Anzeige ----------

/** Für einen einzelnen Teil: ein Arbeitgeber, auf den er passt (Modus, Fahrtkosten), sonst null. */
function empFor(state, module) {
  const act = state.employers.filter(e => !e.archived);
  if (KINDS[module]) return act.find(e => kindOf(e) === module) || null;
  if (module === 'travel') return act.find(e => !e.docOnly && e.travelEnabled) || act.find(e => !e.docOnly) || null;
  if (module === 'specials') return act.find(e => !e.docOnly) || null;
  return act[0] || null;
}

/**
 * Einführung zeigen. ctx: { state, commit, render, standalone }.
 * module: '' = komplett (Einrichten → Oberfläche → Modus); sonst ein Teil aus HELP_MODULES.
 */
export function showTutorial(ctx, module = '') {
  document.getElementById('tutorial')?.remove();
  const c = { ...ctx, emp: null, kind: '' };
  const firstEmp = () => c.emp || ctx.state.employers.find(e => !e.archived) || null;
  const build = () => { // nach jedem Schritt neu: Modus und Fahrtkosten hängen von der Wahl beim Einrichten ab
    if (module) {
      const e = empFor(ctx.state, module), steps = MODULES[module].steps({ emp: e, state: ctx.state });
      if (!e && !['backup', 'ui'].includes(module)) steps[0] = { ...steps[0], body: steps[0].body + `<p class="muted">Du hast noch keinen Arbeitgeber in diesem Modus, darum zeige ich hier nur die Erklärung.</p>` };
      return steps.map(s => ({ ...s, part: MODULES[module].title }));
    }
    const e = firstEmp(), k = e ? kindOf(e) : 'limit';
    const mods = ['ui', k, ...(e?.travelEnabled && k !== 'event' ? ['travel'] : []), ...(k !== 'event' && k !== 'salary' ? ['specials'] : []), 'backup'];
    return [...setupSteps(c).map(s => ({ ...s, part: '1 · Einrichten' })),
      ...mods.flatMap((m, n) => MODULES[m].steps({ emp: e, state: ctx.state }).map(s => ({ ...s, part: n === 0 ? '2 · Oberfläche' : `3 · ${MODULES[m].title}` }))),
      { title: 'Fertig', part: 'Fertig', last: true, route: '#/', body: `<p>Das war's. Alle Teile dieser Einführung findest du einzeln unter <b>Einstellungen → Hilfe</b>, auch die anderen Modi.</p>${e ? '' : '<p>Jetzt deinen ersten Arbeitgeber anlegen?</p>'}` }];
  };
  let list = build(), i = 0;
  const box = document.createElement('div');
  box.id = 'tutorial'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  document.body.append(box); document.body.classList.add('tut-open');
  const unfocus = () => document.querySelectorAll('.tut-focus').forEach(x => x.classList.remove('tut-focus', 'tut-also'));
  const startAt = location.hash || '#/';
  const finish = () => { unfocus(); if (!module && !ctx.state.settings.tutorialDone) { ctx.state.settings.tutorialDone = true; ctx.save(); } box.remove(); document.body.classList.remove('tut-open'); if (module && location.hash !== startAt) go(startAt); };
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
    if (s.route && s.focus) setTimeout(() => { // Knöpfe in der App markieren, den ersten oberhalb der Karte zeigen
      const els = [...new Set([...document.querySelectorAll(`main ${s.focus.split(',').join(', main ')}`)]
        .filter(el => el.offsetParent || el.closest('label')?.offsetParent)
        .map(el => (el.matches('input, select') ? el.closest('label, .field') || el : el)))];
      els.forEach((el, n) => el.classList.add('tut-focus', ...(n ? ['tut-also'] : [])));
      if (els[0]) { els[0].scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); }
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
