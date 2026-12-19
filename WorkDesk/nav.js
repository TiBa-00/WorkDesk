// Navigation wie in einer iOS-App.
// Der Browser-Verlauf entspricht immer genau dem Weg Übersicht → … → aktuelle Seite.
// Dadurch führt Zurückwischen (= Verlauf zurück) immer dorthin, wohin auch „‹ …“ oben links führt.
// Blättern (Vormonat, Nächstes Jahr …) ersetzt die Seite statt eine neue anzuhängen.

const KEY = 'wd-nav';
let stack = [];        // aktueller Weg, z. B. ['#/', '#/a/x', '#/a/x/abschluss/2026-12']
let pending = null;    // Seiten, die nach einem Mehrfach-Zurück angehängt werden
let last = '';
let onRoute = () => {};
let seq = 0;           // zählt jede Bewegung, damit eine verspätete Ersatzlösung nichts überschreibt

const clean = h => (h && h.startsWith('#/') ? h : '#/' + String(h || '').replace(/^#?\/?/, ''));
/** Seite ohne Sprungmarke (#/a/x#abschnitt → #/a/x) */
const key = h => '#' + clean(h).split('#')[1];

/** Übergeordnete Seite, genau wie die Zurück-Links oben links. */
export function parentOf(h) {
  const s = key(h).slice(2).split('/').filter(Boolean);
  if (!s.length) return null;
  if (s[0] !== 'a' || s.length <= 2) return '#/';
  const base = `#/a/${s[1]}`;
  if (s[2] === 'monat' && s[4] === 'abschluss') return `${base}/abschluss/${s[3]}`;
  if (s[2] === 'events' && s[4]) return `${base}/events/${s[3]}`; // Event aus der Jahresübersicht
  if (s[2] === 'alle' && s[3]) return `${base}/alle`;               // Event aus „Alle Events“
  return base;
}

export function chainOf(h) {
  const c = [clean(h)];
  for (let p = parentOf(h); p; p = parentOf(p)) c.unshift(p);
  return c;
}

const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(stack)); } catch { /* privat/voll: egal */ } };
const write = (list, replaceFirst) => list.forEach((h, i) => (i === 0 && replaceFirst ? history.replaceState(null, '', h) : history.pushState(null, '', h)));

const scrolls = new Map(); // Scroll-Position je Seite, für den Weg zurück

// ---------- Fenster (PDF-Vorschau, Eingabe) ----------
// Jedes offene Fenster bekommt einen eigenen Eintrag im Verlauf (gleiche Adresse).
// Zurückwischen schließt so zuerst das Fenster – wie „Schließen“ – und erst danach die Seite.
const modals = [];     // offene Fenster mit Verlaufseintrag, das oberste zuletzt
let entries = 0;       // so viele Fenster-Einträge liegen im Verlauf über der Seite
let ignore = 0;        // eigene Zurück-Schritte, auf die nicht reagiert werden soll
let pendingBack = null;
let reopen = [];       // Fenster, die einen Seitenwechsel überdauern

export function trackModal(d) {
  if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; } // Eintrag des eben geschlossenen Fensters weiterverwenden
  else { history.pushState({ modal: true }, '', location.hash || '#/'); entries++; }
  modals.push(d);
  d.addEventListener('close', () => {
    const i = modals.indexOf(d);
    if (i < 0) return; // schon per Wischen geschlossen
    modals.splice(i, 1);
    // per Knopf geschlossen: Fenster-Eintrag aus dem Verlauf nehmen (kurz warten, falls gleich das nächste Fenster aufgeht)
    pendingBack = setTimeout(() => {
      pendingBack = null;
      entries = Math.max(0, entries - 1);
      if (history.state?.modal) { ignore++; history.back(); } // nur, wenn der Fenster-Eintrag noch obenauf liegt
    }, 40);
  }, { once: true });
}

function retrack() {
  const r = reopen; reopen = [];
  r.forEach(d => { if (d.open) trackModal(d); });
}

function arrived() {
  const prev = last;
  entries = 0; // neue Seite: es liegen keine Fenster-Einträge darüber (offene Fenster werden unten neu eingetragen)
  scrolls.set(key(prev), window.scrollY);
  last = location.hash || '#/';
  stack = chainOf(last);
  save();
  onRoute(prev);
  // hinauf (zurück): an derselben Stelle weiterlesen wie vorher
  const y = scrolls.get(key(last));
  if (y && chainOf(prev).some(h => key(h) === key(last)) && !last.split('#')[2]) window.scrollTo(0, y);
  retrack();
}

export function initNav(handler) {
  onRoute = handler;
  last = location.hash || '#/';
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* neu aufbauen */ }
  if (Array.isArray(saved) && saved.length && key(saved.at(-1)) === key(last)) stack = saved;
  else {
    // App frisch geöffnet: Weg von der Übersicht bis hierher als Verlauf anlegen
    stack = chainOf(last);
    write(stack, true);
    save();
  }
  // Zurück-/Vorwischen, history.back/go und direkt geänderte Adressen
  if (history.state?.modal) history.replaceState(null, '', location.hash || '#/');
  window.addEventListener('popstate', () => {
    seq++;
    if (ignore) {
      ignore--;
      if ((location.hash || '#/') === last) return; // eigener Schritt: nur der Fenster-Eintrag ist weg
      ignore = 0; // inzwischen woanders hin navigiert: ganz normal behandeln
    }
    while (modals.length && !modals.at(-1).open) modals.pop(); // gerade per Knopf geschlossen
    const same = (location.hash || '#/') === last;
    if (!same && modals.length) reopen = modals.splice(0).filter(d => d.open); // anderswohin navigiert: Fenster bleiben offen
    if (modals.length && !pending && same) { // Zurückwischen bei offenem Fenster: Fenster schließen, Seite bleibt
      const d = modals.pop();
      entries = Math.max(0, entries - 1);
      d.close();
      return;
    }
    if (pending) { const p = pending; pending = null; write(p, true); }
    if ((location.hash || '#/') !== last) arrived(); else retrack();
  });
}

/** Zu einer Seite gehen: hinauf = im Verlauf zurück, hinunter = anhängen, daneben = ersetzen. */
export function go(target) {
  seq++;
  target = clean(target);
  const c = chainOf(target);
  const cur = stack.length ? stack : chainOf(location.hash);
  let k = 0;
  while (k < c.length && k < cur.length && key(c[k]) === key(cur[k])) k++;
  // offene Fenster: ihre Verlaufseinträge zählen mit; die Fenster selbst bleiben offen und bekommen danach neue Einträge
  if (pendingBack) { clearTimeout(pendingBack); pendingBack = null; }
  const extra = entries;
  entries = 0;
  reopen = modals.splice(0).filter(d => d.open);
  const back = cur.length - k + extra, add = c.slice(k);
  if (!back && !add.length) { // dieselbe Seite (evtl. andere Sprungmarke)
    if (target !== location.hash) history.replaceState(null, '', target);
    arrived();
  } else if (!add.length) { // nur hinauf: echter Schritt zurück im Verlauf
    stepBack(back, target);
  } else if (back <= 1) { // hinunter oder daneben
    write(add, back === 1);
    arrived();
  } else { // erst mehrere Schritte zurück, dann den Rest anhängen
    pending = add;
    stepBack(back - 1, target);
  }
}

// Falls der Verlauf nicht so weit zurückreicht (z. B. nach Neuladen): Ziel direkt setzen.
function stepBack(n, target) {
  const mine = ++seq;
  history.go(-n);
  setTimeout(() => {
    if (seq !== mine) return; // der Verlauf hat reagiert oder es wurde schon weiter getippt
    pending = null;
    stack = chainOf(target);
    write(stack, true);
    arrived();
  }, 350);
}
