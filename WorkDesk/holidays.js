// Gesetzliche Feiertage (aus logic.js ausgelagert, Platz). Ohne Abhängigkeiten.
const pad2 = n => String(n).padStart(2, '0');
const dateKey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function easter(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Gesetzliche Feiertage eines Jahres im Bundesland (landesweite Feiertage; örtliche wie Mariä Himmelfahrt in Bayern fehlen). */
export function holidays(year, state = 'NW') {
  const out = new Map();
  const add = (date, name) => out.set(dateKey(date), name);
  const fixed = (m, d, name) => add(new Date(year, m - 1, d), name);
  const e = easter(year);
  const rel = (days, name) => add(new Date(e.getFullYear(), e.getMonth(), e.getDate() + days), name);
  fixed(1, 1, 'Neujahr'); rel(-2, 'Karfreitag'); rel(1, 'Ostermontag'); fixed(5, 1, 'Tag der Arbeit');
  rel(39, 'Christi Himmelfahrt'); rel(50, 'Pfingstmontag'); fixed(10, 3, 'Tag der Deutschen Einheit');
  fixed(12, 25, '1. Weihnachtstag'); fixed(12, 26, '2. Weihnachtstag');
  const has = list => list.includes(state);
  if (has(['BW', 'BY', 'ST'])) fixed(1, 6, 'Heilige Drei Könige');
  if (has(['BE', 'MV'])) fixed(3, 8, 'Internationaler Frauentag');
  if (has(['BW', 'BY', 'HE', 'NW', 'RP', 'SL'])) rel(60, 'Fronleichnam');
  if (has(['SL'])) fixed(8, 15, 'Mariä Himmelfahrt');
  if (has(['TH'])) fixed(9, 20, 'Weltkindertag');
  if (has(['BB', 'MV', 'SN', 'ST', 'TH', 'HB', 'HH', 'NI', 'SH'])) fixed(10, 31, 'Reformationstag');
  if (has(['BW', 'BY', 'NW', 'RP', 'SL'])) fixed(11, 1, 'Allerheiligen');
  if (has(['SN'])) { const d = new Date(year, 10, 22); while (d.getDay() !== 3) d.setDate(d.getDate() - 1); add(d, 'Buß- und Bettag'); }
  return out;
}
