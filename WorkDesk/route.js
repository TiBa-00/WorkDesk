// Fahrt: Adressvorschläge und Kilometerberechnung über freie OpenStreetMap-Dienste.
// Photon (komoot) für die Adresssuche, OSRM für die Strecke. Kilometer bleiben jederzeit von Hand änderbar.
import * as L from './logic.js';
import { esc } from './ui.js';
import { showRouteMap } from './map.js';

const PHOTON = 'https://photon.komoot.io/api/';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const HOME = 'Zuhause';

/** Fahrt-Felder im Eintrag: Start, Ziele (je eine Zeile mit Vorschlägen), Hin- und Rückfahrt, Kilometer. */
export function routeFields(route, settings) {
  const stops = route.stops?.length ? route.stops : [''];
  const pts = route.points || {};
  return `<div class="card route-card">
      ${addrRow('from', 'Start', route.from || HOME, pts[route.from || HOME])}
      <div class="route-stops">${stops.map((s, i) => addrRow('stop', `Ziel ${i + 1}`, s, pts[s], true)).join('')}</div>
      <button type="button" class="list-row plain accent" data-route-add>+ Weiteres Ziel</button>
      <textarea name="stops" hidden>${esc(stops.filter(Boolean).join('\n'))}</textarea>
      <label class="row"><span>Hin- und Rückfahrt</span><input type="checkbox" class="switch" name="roundTrip" ${route.roundTrip !== false ? 'checked' : ''}></label>
      <button type="button" class="btn route-calc" data-route-calc>Kilometer berechnen</button>
      <p class="row-text small route-result" hidden></p>
      <label class="field"><span>Kilometer</span><input name="km" inputmode="decimal" placeholder="z. B. 42,6" value="${route.kmTenths ? L.formatAmount(route.kmTenths, 10, 1) : ''}"></label>
      <input type="hidden" name="routeLine" value="${esc(route.line || '')}">
      <div class="route-map-wrap" hidden><div class="route-map"></div><button type="button" class="mini-btn map-reset" data-map-reset>⤢ Ganze Route</button><p class="row-text small muted map-note" hidden></p></div></div>
    <p class="card-foot">Beim Tippen erscheinen Adressvorschläge. „Kilometer berechnen“ rechnet die Strecke in der Reihenfolge der Ziele und rundet auf volle Kilometer auf${settings.homeAddress ? '' : ' (für „Zuhause“ bitte die Heimatadresse in den Einstellungen eintragen)'}. Dafür werden die Adressen an OpenStreetMap-Dienste geschickt (Photon von komoot, OSRM). Die Kilometer kannst du jederzeit selbst ändern.</p>`;
}

function addrRow(kind, label, value, point, removable = false) {
  const geo = point ? `data-lat="${point.lat}" data-lon="${point.lon}"` : '';
  return `<div class="addr-row"><label class="field"><span>${label}</span><input ${kind === 'from' ? 'name="from"' : 'data-stop'} class="addr-input" value="${esc(value)}" ${geo} autocomplete="off" placeholder="Adresse oder Ort"></label>
    ${removable ? '<button type="button" class="addr-del" data-route-del aria-label="Ziel entfernen">×</button>' : ''}<div class="addr-suggest" hidden></div></div>`;
}

/** Strecke (OSRM-Polyline) der letzten Berechnung – für die Karte, wird mit der Fahrt gespeichert. */
export const routeLine = form => form.elements.routeLine?.value || '';

/** Karte zur Fahrt zeigen, wenn eine berechnete Strecke da ist (sonst ausblenden). */
async function drawMap(form, card) {
  const wrap = card.querySelector('.route-map-wrap');
  const line = routeLine(form);
  const inputs = [card.querySelector('[name=from]'), ...card.querySelectorAll('[data-stop]')].filter(i => i?.dataset.lat);
  if (!line || !inputs.length) { wrap.hidden = true; return; }
  wrap.hidden = false;
  const note = wrap.querySelector('.map-note');
  try {
    await showRouteMap(wrap.querySelector('.route-map'), { line, points: inputs.map(i => ({ lat: Number(i.dataset.lat), lon: Number(i.dataset.lon), label: i.value.trim() })) });
    note.hidden = true;
  } catch (err) { note.textContent = err.message; note.hidden = false; }
}

/** Bekannte Koordinaten der Eingaben (für route.points beim Sichern). */
export function routePoints(form) {
  const out = {};
  form.querySelectorAll('.addr-input').forEach(i => { if (i.dataset.lat) out[i.value.trim()] = { lat: Number(i.dataset.lat), lon: Number(i.dataset.lon) }; });
  return out;
}

export function wireRoute(form, settings) {
  const card = form.querySelector('.route-card');
  if (!card) return;
  const sync = () => {
    form.elements.stops.value = [...card.querySelectorAll('[data-stop]')].map(i => i.value.trim()).filter(Boolean).join('\n');
    card.querySelectorAll('[data-stop]').forEach((i, n) => { i.closest('.field').querySelector('span').textContent = `Ziel ${n + 1}`; });
  };
  let timer = null, seq = 0;
  card.addEventListener('input', ev => {
    const input = ev.target.closest('.addr-input');
    if (!input) return;
    delete input.dataset.lat; delete input.dataset.lon;
    form.elements.routeLine.value = ''; card.querySelector('.route-map-wrap').hidden = true; // Strecke neu berechnen
    sync();
    clearTimeout(timer);
    const q = input.value.trim();
    const box = input.closest('.addr-row').querySelector('.addr-suggest');
    if (q.length < 3 || q === HOME) { box.hidden = true; return; }
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const list = await search(q);
        if (my !== seq || document.activeElement !== input) return;
        box.innerHTML = list.map((p, i) => `<button type="button" data-pick="${i}">${esc(p.label)}</button>`).join('');
        box.hidden = !list.length;
        box.onclick = e2 => {
          const b = e2.target.closest('[data-pick]');
          if (!b) return;
          const p = list[Number(b.dataset.pick)];
          input.value = p.label;
          input.dataset.lat = p.lat; input.dataset.lon = p.lon;
          box.hidden = true;
          sync();
        };
      } catch { box.hidden = true; }
    }, 350);
  });
  form.elements.roundTrip.addEventListener('change', () => { form.elements.routeLine.value = ''; card.querySelector('.route-map-wrap').hidden = true; });
  if (routeLine(form)) drawMap(form, card); // gespeicherte Fahrt: Karte gleich zeigen
  card.addEventListener('focusout', ev => {
    const row = ev.target.closest('.addr-row');
    setTimeout(() => { if (row && !row.contains(document.activeElement)) row.querySelector('.addr-suggest').hidden = true; }, 200);
  });
  card.addEventListener('click', async ev => {
    if (ev.target.closest('[data-map-reset]')) {
      card.querySelector('.route-map')._fit?.();
    } else if (ev.target.closest('[data-route-add]')) {
      const wrap = card.querySelector('.route-stops');
      wrap.insertAdjacentHTML('beforeend', addrRow('stop', 'Ziel', '', null, true));
      sync();
      wrap.lastElementChild.querySelector('input').focus();
    } else if (ev.target.closest('[data-route-del]')) {
      const rows = card.querySelectorAll('.route-stops .addr-row');
      if (rows.length > 1) ev.target.closest('.addr-row').remove(); else rows[0].querySelector('input').value = '';
      sync();
    } else if (ev.target.closest('[data-route-calc]')) {
      const btn = ev.target.closest('[data-route-calc]');
      const out = card.querySelector('.route-result');
      btn.disabled = true; btn.textContent = 'Wird berechnet …';
      try {
        const r = await calculate(card, form.elements.roundTrip.checked, settings);
        form.elements.km.value = String(r.kmTenths / 10);
        form.elements.routeLine.value = r.line || '';
        drawMap(form, card);
        out.textContent = `${r.kmTenths / 10} km · ${r.names.join(' → ')}`;
        out.className = 'row-text small route-result ok-text';
        form.elements.km.dispatchEvent(new Event('input', { bubbles: true }));
      } catch (err) {
        out.textContent = err.message;
        out.className = 'row-text small route-result warn';
      }
      out.hidden = false;
      btn.disabled = false; btn.textContent = 'Kilometer berechnen';
    }
  });
}

async function getJSON(url) {
  let res;
  try { res = await fetch(url); } catch { throw new Error('Keine Verbindung zum Kartendienst. Bist du online? Kilometer kannst du auch selbst eintragen.'); }
  if (!res.ok) throw new Error(`Der Kartendienst antwortet nicht (${res.status}). Bitte später nochmal versuchen oder Kilometer selbst eintragen.`);
  return res.json();
}

/** Adresssuche (Photon). Liefert [{label, lat, lon}]. */
export async function search(q) {
  const url = `${PHOTON}?q=${encodeURIComponent(q)}&lang=de&limit=5&lat=51.3&lon=8.3`;
  const data = await getJSON(url);
  return (data.features || []).map(f => {
    const p = f.properties || {};
    const street = [p.street, p.housenumber].filter(Boolean).join(' ');
    const place = [p.postcode, p.city || p.town || p.village || p.district].filter(Boolean).join(' ');
    const first = p.name && p.name !== p.street ? p.name : '';
    const label = [first, street, place].filter(Boolean).join(', ') || p.name || q;
    return { label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] };
  });
}

async function locate(input, settings) {
  if (input.dataset.lat) return { lat: Number(input.dataset.lat), lon: Number(input.dataset.lon) };
  let q = input.value.trim();
  if (!q) return null;
  if (q === HOME) {
    if (!settings.homeAddress) throw new Error('Für „Zuhause“ fehlt die Heimatadresse. Bitte in den Einstellungen unter „Fahrtkosten“ eintragen.');
    q = settings.homeAddress;
  }
  const hit = (await search(q))[0];
  if (!hit) throw new Error(`„${input.value.trim()}“ wurde nicht gefunden. Bitte genauer eingeben (z. B. mit Ort).`);
  input.dataset.lat = hit.lat; input.dataset.lon = hit.lon;
  return hit;
}

async function calculate(card, roundTrip, settings) {
  const from = card.querySelector('[name=from]');
  const stops = [...card.querySelectorAll('[data-stop]')].filter(i => i.value.trim());
  if (!stops.length) throw new Error('Bitte mindestens ein Ziel eintragen.');
  const pts = [await locate(from, settings)];
  for (const s of stops) pts.push(await locate(s, settings));
  if (!pts[0]) throw new Error('Bitte einen Start eintragen.');
  if (roundTrip) pts.push(pts[0]);
  const data = await getJSON(`${OSRM}${pts.map(p => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';')}?overview=simplified&geometries=polyline`);
  const meters = data.routes?.[0]?.distance;
  if (data.code !== 'Ok' || typeof meters !== 'number') throw new Error('Für diese Ziele wurde keine Strecke gefunden.');
  const short = i => i.value.trim().split(',')[0];
  const names = [short(from), ...stops.map(short), ...(roundTrip ? [short(from)] : [])];
  return { kmTenths: Math.ceil(meters / 1000 - 1e-9) * 10, names, line: data.routes[0].geometry || '' }; // immer auf volle Kilometer aufrunden
}
