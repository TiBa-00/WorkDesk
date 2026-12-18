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

function arrived() {
  const prev = last;
  scrolls.set(key(prev), window.scrollY);
  last = location.hash || '#/';
  stack = chainOf(last);
  save();
  onRoute(prev);
  // hinauf (zurück): an derselben Stelle weiterlesen wie vorher
  const y = scrolls.get(key(last));
  if (y && chainOf(prev).some(h => key(h) === key(last)) && !last.split('#')[2]) window.scrollTo(0, y);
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
  window.addEventListener('popstate', () => {
    seq++;
    if (pending) { const p = pending; pending = null; write(p, true); }
    if ((location.hash || '#/') !== last) arrived();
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
  const back = cur.length - k, add = c.slice(k);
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
