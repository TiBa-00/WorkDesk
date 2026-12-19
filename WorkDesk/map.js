// Karte zur Fahrt: Route von Start über die Ziele auf OpenStreetMap (Leaflet).
// Leaflet wird erst geladen, wenn eine Karte gezeigt wird (Karten brauchen ohnehin Internet).
const CDN = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
let loading = null;

function loadLeaflet() {
  if (window.L?.map && window.L?.polyline) return Promise.resolve(window.L);
  loading ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = `${CDN}leaflet.css`;
    document.head.append(css);
    const s = document.createElement('script');
    s.src = `${CDN}leaflet.js`;
    s.onload = () => resolve(window.L);
    s.onerror = () => { loading = null; reject(new Error('Die Karte konnte nicht geladen werden. Bist du online?')); };
    document.head.append(s);
  });
  return loading;
}

/** Google-/OSRM-Polyline (Genauigkeit 5) → [[lat, lon], …] */
export function decodePolyline(str, precision = 5) {
  const out = [], f = 10 ** precision;
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && i <= str.length);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d; else lon += d;
    }
    out.push([lat / f, lon / f]);
  }
  return out;
}

/**
 * Karte in box zeichnen: Strecke (line) und Punkte (Start grün, Ziele blau). Immer auf die ganze Route gezoomt;
 * verschieben/zoomen per Finger, fit() setzt zurück auf die ganze Route.
 */
export async function showRouteMap(box, { line, points }) {
  const LF = await loadLeaflet();
  if (box._map) { box._map.remove(); box._map = null; }
  const map = LF.map(box, { zoomControl: true, attributionControl: true, tap: true });
  LF.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const coords = line ? decodePolyline(line) : points.map(p => [p.lat, p.lon]);
  const route = LF.polyline(coords, { color: '#2f6fe0', weight: 4, opacity: 0.9, dashArray: line ? null : '6 8' }).addTo(map);
  points.forEach((p, i) => LF.circleMarker([p.lat, p.lon], { radius: 7, color: '#fff', weight: 2, fillColor: i === 0 ? '#1f9d5c' : '#2f6fe0', fillOpacity: 1 })
    .addTo(map).bindTooltip(p.label || (i === 0 ? 'Start' : `Ziel ${i}`)));
  const fit = () => map.fitBounds(route.getBounds(), { padding: [18, 18] });
  fit();
  setTimeout(() => { map.invalidateSize(); fit(); }, 120); // im Eingabefenster steht die Größe erst nach dem Öffnen fest
  box._map = map; box._fit = fit;
  return map;
}
