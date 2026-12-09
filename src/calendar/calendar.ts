// The Church calendar for India: the Latin (Roman) calendar with the Indian proper, and the Syro-Malabar calendar.
// Everything is worked out on the device from the date of Easter, so it works offline for any year.
// Custom days and alert settings can come from the creator dashboard (see cloud.ts).
import { FIXED, type Rank, type Rite } from './feasts';

export type Pref = 'both' | 'sm' | 'latin';
export interface Item {
  t: string;
  r: Rank;
  rite: Rite | 'C';
  note?: string;
  c?: 'white' | 'red';
}
export interface DayInfo {
  key: string; // YYYY-MM-DD
  date: Date;
  latin: { season: string; title?: string; color: string; cycle: string };
  sm: { season: string; title?: string };
  items: Item[];
}
export interface CustomDay { id?: number; title: string; note?: string; month: number; day: number; year?: number | null }
export interface CalSettings { alerts: boolean; level: 'major' | 'all'; rite: Pref }

// ---------------- Dates (UTC noon, so time zones never shift a day) ----------------
const D = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12));
const add = (x: Date, n: number) => new Date(x.getTime() + n * 86400000);
const key = (x: Date) => x.toISOString().slice(0, 10);
const diff = (a: Date, b: Date) => Math.round((a.getTime() - b.getTime()) / 86400000);
const dow = (x: Date) => x.getUTCDay();
export const todayDate = () => {
  const n = new Date();
  return D(n.getFullYear(), n.getMonth() + 1, n.getDate());
};
export const fromKey = (k: string) => D(+k.slice(0, 4), +k.slice(5, 7), +k.slice(8, 10));

/** Easter Sunday (Gregorian), by the anonymous Gregorian algorithm. */
export function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return D(y, month, day);
}
/** First Sunday of Advent (also the first Sunday of Subara). */
export function advent(y: number): Date {
  const xmas = D(y, 12, 25);
  const a4 = add(xmas, -(dow(xmas) || 7));
  return add(a4, -21);
}
const ord = (n: number) => {
  const w = ['', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth'];
  if (n <= 20) return w[n];
  const tens = n >= 30 ? 'Thirty' : 'Twenty';
  const unit = n % 10;
  return unit ? `${tens}-${w[unit].toLowerCase()}` : n >= 30 ? 'Thirtieth' : 'Twentieth';
};

interface Year {
  easter: Date; ash: Date; palm: Date; pentecost: Date; adventPrev: Date; advent: Date; christKing: Date;
  epiphany: Date; baptism: Date; holyFamily: Date;
}
const years = new Map<number, Year>();
function yearData(y: number): Year {
  let v = years.get(y);
  if (v) return v;
  const e = easter(y);
  // India: Epiphany on the Sunday between 2 and 8 January; the Baptism of the Lord on the next Sunday,
  // or on the Monday after when Epiphany falls on 7 or 8 January.
  const jan2 = D(y, 1, 2);
  const epiphany = add(jan2, (7 - dow(jan2)) % 7);
  const baptism = epiphany.getUTCDate() >= 7 ? add(epiphany, 1) : add(epiphany, 7);
  const xmasPrev = D(y - 1, 12, 25);
  const sunAfterXmas = add(xmasPrev, 7 - dow(xmasPrev));
  const holyFamily = dow(xmasPrev) === 0 ? D(y - 1, 12, 30) : sunAfterXmas; // for the Christmas that ends in year y
  const adv = advent(y);
  v = {
    easter: e, ash: add(e, -46), palm: add(e, -7), pentecost: add(e, 49), adventPrev: advent(y - 1), advent: adv,
    christKing: add(adv, -7), epiphany, baptism, holyFamily,
  };
  years.set(y, v);
  return v;
}

// ---------------- Latin season, Sunday name, colour and reading cycle ----------------
function latinDay(x: Date): DayInfo['latin'] {
  const y = x.getUTCFullYear();
  const Y = yearData(y);
  const litYear = x >= Y.advent ? y + 1 : y; // the liturgical year is named after the year it ends in
  const cycle = `Sunday readings: Year ${({ 1: 'A', 2: 'B', 0: 'C' } as Record<number, string>)[litYear % 3]} · Weekdays: Year ${litYear % 2 ? 'I' : 'II'}`;
  const sunday = dow(x) === 0;
  const out = (season: string, color: string, title?: string) => ({ season, color, title, cycle });

  if (x >= Y.advent) {
    if (x.getUTCMonth() === 11 && x.getUTCDate() >= 25) {
      const hf = add(D(y, 12, 25), 7 - dow(D(y, 12, 25)));
      const holyFamily = dow(D(y, 12, 25)) === 0 ? D(y, 12, 30) : hf;
      return out('Christmas Time', 'white', diff(x, holyFamily) === 0 ? 'The Holy Family of Jesus, Mary and Joseph' : undefined);
    }
    const w = Math.floor(diff(x, Y.advent) / 7) + 1;
    return out(`Advent, week ${w}`, sunday && w === 3 ? 'rose' : 'violet', sunday ? `${ord(w)} Sunday of Advent` : undefined);
  }
  if (x <= Y.baptism) {
    if (diff(x, Y.holyFamily) === 0) return out('Christmas Time', 'white', 'The Holy Family of Jesus, Mary and Joseph');
    if (diff(x, Y.epiphany) === 0) return out('Christmas Time', 'white', 'The Epiphany of the Lord');
    if (diff(x, Y.baptism) === 0) return out('Christmas Time', 'white', 'The Baptism of the Lord');
    return out('Christmas Time', 'white', sunday && x.getUTCDate() < 7 ? 'Second Sunday after the Nativity' : undefined);
  }
  if (x < Y.ash) {
    const weekStart = add(Y.baptism, -dow(Y.baptism));
    const w = Math.floor(diff(x, weekStart) / 7) + 1;
    return out(`Ordinary Time, week ${w}`, 'green', sunday ? `${ord(w)} Sunday in Ordinary Time` : undefined);
  }
  if (x < Y.palm) {
    if (diff(x, Y.ash) === 0) return out('Lent', 'violet', 'Ash Wednesday');
    const w = Math.floor(diff(x, add(Y.ash, 4)) / 7) + 1;
    return out(w < 1 ? 'Lent, after Ash Wednesday' : `Lent, week ${w}`, sunday && w === 4 ? 'rose' : 'violet', sunday ? `${ord(w)} Sunday of Lent` : undefined);
  }
  if (x < Y.easter) {
    const n = diff(x, Y.palm);
    const t = ['Palm Sunday of the Passion of the Lord', 'Monday of Holy Week', 'Tuesday of Holy Week', 'Wednesday of Holy Week',
      'Holy Thursday (Evening Mass of the Lord’s Supper)', 'Good Friday of the Passion of the Lord', 'Holy Saturday (Easter Vigil at night)'][n];
    return out(n >= 4 ? 'Sacred Paschal Triduum' : 'Holy Week', n === 0 || n === 5 ? 'red' : n === 4 ? 'white' : 'violet', t);
  }
  if (x <= Y.pentecost) {
    const n = diff(x, Y.easter);
    if (n === 0) return out('Easter Time', 'white', 'Easter Sunday of the Resurrection of the Lord');
    if (n < 7) return out('Octave of Easter', 'white', `Easter ${['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][n]} in the Octave`);
    if (n === 7) return out('Easter Time', 'white', 'Second Sunday of Easter (Divine Mercy Sunday)');
    if (n === 42) return out('Easter Time', 'white', 'The Ascension of the Lord (celebrated on Sunday in India)');
    if (n === 49) return out('Easter Time', 'red', 'Pentecost Sunday');
    return out(`Easter Time, week ${Math.floor(n / 7) + 1}`, 'white', sunday ? `${ord(n / 7 + 1)} Sunday of Easter` : undefined);
  }
  const n = diff(x, Y.pentecost);
  if (n === 7) return out('Ordinary Time', 'white', 'The Most Holy Trinity');
  if (n === 14) return out('Ordinary Time', 'white', 'The Most Holy Body and Blood of Christ (Corpus Christi, on Sunday in India)');
  if (n === 19) return out('Ordinary Time', 'white', 'The Most Sacred Heart of Jesus');
  if (diff(x, Y.christKing) === 0) return out('Ordinary Time, week 34', 'white', 'Our Lord Jesus Christ, King of the Universe');
  const w = 34 - Math.floor(diff(add(Y.christKing, 6), x) / 7);
  return out(`Ordinary Time, week ${w}`, 'green', sunday ? `${ord(w)} Sunday in Ordinary Time` : undefined);
}

// ---------------- Syro-Malabar season ----------------
/** Syro-Malabar season, with Sundays named by their week in the season (e.g. "Second Sunday of Qaita"). */
function smDay(x: Date): DayInfo['sm'] {
  const v = smSeason(x);
  if (dow(x) !== 0 || v.title) return { season: v.season, title: v.title };
  const w = Math.floor(diff(x, v.start) / 7) + 1;
  if (w < 1) return { season: v.season };
  const short = v.season.split(' (')[0].split(':')[0];
  return { season: v.season, title: `${ord(w)} Sunday of ${short}` };
}

function smSeason(x: Date): { season: string; title?: string; start: Date } {
  const y = x.getUTCFullYear();
  const firstSun = (z: Date) => add(z, (7 - dow(z)) % 7);
  const Y = yearData(y);
  const pethrutha = add(Y.easter, -49);
  const qudas = add(Y.advent, -28);
  if (x >= Y.advent) return { season: 'Subara (Annunciation–Nativity)', start: Y.advent };
  if (x < D(y, 1, 6)) return { season: 'Subara (Annunciation–Nativity)', start: Y.adventPrev };
  if (x < add(pethrutha, 1))
    return { season: 'Denha (Epiphany)', title: diff(x, pethrutha) === 0 ? 'Pethrutha Sunday (the Great Fast begins tomorrow)' : undefined, start: firstSun(add(D(y, 1, 6), 1)) };
  if (x < Y.easter) {
    const n = diff(x, Y.palm);
    const hw = ['Oshana (Palm Sunday)', '', '', '', 'Pesaha (Holy Thursday)', 'Dukha Velli (Good Friday)', 'Holy Saturday'][n] || undefined;
    return { season: n >= 0 ? 'Great Fast: Passion Week' : 'Sauma Rabba (the Great Fast)', title: n >= 0 ? hw : undefined, start: add(pethrutha, 7) };
  }
  if (x < Y.pentecost) return { season: 'Qyamta (Resurrection)', title: diff(x, Y.easter) === 0 ? 'Qyamta: Easter Sunday' : undefined, start: Y.easter };
  if (x < add(Y.pentecost, 49))
    return { season: 'Slihe (Apostles)', title: diff(x, Y.pentecost) === 0 ? 'Pentecost (Descent of the Holy Spirit)' : undefined, start: Y.pentecost };
  if (x >= qudas) return { season: 'Qudas Edta (Dedication of the Church)', start: qudas };
  // Summer, then Elijah–Cross–Moses around the feast of the Cross (14 September).
  if (x < D(y, 9, 1)) return { season: 'Qaita (Summer)', start: add(Y.pentecost, 49) };
  return { season: 'Eliya–Sliba–Mose (Elijah, Cross, Moses)', start: firstSun(D(y, 9, 1)) };
}

// ---------------- Movable days ----------------
function movable(x: Date): Item[] {
  const y = x.getUTCFullYear();
  const Y = yearData(y);
  const out: Item[] = [];
  const at = (d: Date, t: string, r: Rank, rite: Rite) => diff(x, d) === 0 && out.push({ t, r, rite });
  const greatFast = add(Y.easter, -48);
  at(add(greatFast, -21), 'Nineveh fast begins (Moonnu Nombu, three days: Monday to Wednesday)', 'X', 'SM');
  at(greatFast, 'The Great Fast begins (fifty-day Lent of the St Thomas Christians)', 'X', 'SM');
  at(add(Y.easter, -51), 'Commemoration of all the faithful departed (Friday before the Great Fast)', 'D', 'SM');
  at(add(Y.easter, 39), 'Ascension of the Lord (Sulaqa)', 'S', 'SM');
  at(add(Y.pentecost, 1), 'The Blessed Virgin Mary, Mother of the Church', 'M', 'L');
  at(add(Y.pentecost, 20), 'The Immaculate Heart of the Blessed Virgin Mary', 'M', 'L');
  // Fridays of Denha (East Syriac tradition): saints remembered on the Fridays after Epiphany.
  const firstFri = add(D(y, 1, 6), ((5 - dow(D(y, 1, 6)) + 7) % 7) || 7);
  const names = ['St John the Baptist', 'Sts Peter and Paul', 'The Four Evangelists', 'St Stephen, the first martyr', 'The Greek Doctors of the Church', 'The Syrian Doctors of the Church'];
  const fri = diff(x, firstFri);
  if (fri >= 0 && fri % 7 === 0 && fri / 7 < names.length && x < add(Y.easter, -51)) out.push({ t: `Friday of Denha: ${names[fri / 7]}`, r: 'D', rite: 'SM' });
  return out;
}

// ---------------- Fixed days, with the main transfer rules ----------------
function fixedFor(x: Date): Item[] {
  const y = x.getUTCFullYear();
  const Y = yearData(y);
  const sunday = dow(x) === 0;
  const holyWeek = x >= Y.palm && x <= add(Y.easter, 7);
  const privileged = (z: Date) => (z >= Y.advent || (z >= Y.ash && z <= Y.pentecost)) && dow(z) === 0;
  const out: Item[] = [];
  for (const fx of FIXED) {
    let when = D(y, fx.m, fx.d);
    if (fx.rite !== 'SM' && fx.r === 'S') {
      // St Joseph and the Annunciation move out of Holy Week / the Easter Octave; solemnities on privileged Sundays move to Monday.
      const hw = when >= Y.palm && when <= add(Y.easter, 7);
      if (hw && fx.m === 3 && fx.d === 19) when = add(Y.palm, -1);
      else if (hw && fx.m === 3 && fx.d === 25) when = add(Y.easter, 8);
      else if (privileged(when) && !(fx.m === 12 && fx.d === 25) && !(fx.m === 1 && fx.d === 1)) when = add(when, 1);
    }
    if (diff(x, when) !== 0) continue;
    if (fx.rite !== 'SM') {
      if ((fx.r === 'M' || fx.r === 'O') && (sunday || holyWeek || diff(x, Y.ash) === 0)) continue; // not kept on Sundays
      if (fx.r === 'F' && sunday && !fx.lord) continue;
      if (fx.r === 'F' && fx.lord && privileged(x)) continue;
    }
    out.push({ t: fx.t, r: fx.r, rite: fx.rite, c: fx.c });
  }
  return out;
}

// ---------------- Settings, custom days ----------------
const PREF = 'ta-cal-rite';
const CLOUD_SET = 'ta-cal-settings';
const CLOUD_DAYS = 'ta-cal-days';
const LOCAL_ALERTS = 'ta-cal-alerts';
const read = <T>(k: string, d: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d;
  } catch {
    return d;
  }
};
/** Settings from the dashboard (if any), else this device's own choices. */
export function settings(): CalSettings {
  const cloud = read<Partial<CalSettings> | null>(CLOUD_SET, null);
  const local = read<Partial<CalSettings>>(LOCAL_ALERTS, {});
  const rite = (localStorage.getItem(PREF) as Pref | null) ?? cloud?.rite ?? 'both';
  return { alerts: cloud?.alerts ?? local.alerts ?? true, level: cloud?.level ?? local.level ?? 'major', rite };
}
export const setRite = (p: Pref) => localStorage.setItem(PREF, p);
export const setLocalAlerts = (s: Partial<CalSettings>) => localStorage.setItem(LOCAL_ALERTS, JSON.stringify({ ...read(LOCAL_ALERTS, {}), ...s }));
export const customDays = () => read<CustomDay[]>(CLOUD_DAYS, []);
export const dashboardControls = () => !!read(CLOUD_SET, null);

// ---------------- Public ----------------
const RANK_ORDER: Rank[] = ['S', 'F', 'M', 'X', 'D', 'O'];
export function day(x: Date, pref: Pref = settings().rite): DayInfo {
  const latin = latinDay(x);
  const sm = smDay(x);
  let items = [...movable(x), ...fixedFor(x)];
  const m = x.getUTCMonth() + 1, d = x.getUTCDate(), y = x.getUTCFullYear();
  for (const c of customDays()) if (c.month === m && c.day === d && (!c.year || c.year === y)) items.push({ t: c.title, r: 'F', rite: 'C', note: c.note });
  items = items.filter((i) => pref === 'both' || i.rite === 'B' || i.rite === 'C' || (pref === 'sm' ? i.rite === 'SM' : i.rite === 'L'));
  // When both rites are shown and the same saint appears twice, keep the higher-ranked line.
  items.sort((a, b) => RANK_ORDER.indexOf(a.r) - RANK_ORDER.indexOf(b.r));
  const seen = new Set<string>();
  items = items.filter((i) => {
    const n = i.t.toLowerCase().split(/[,(]/)[0].trim();
    if (seen.has(n)) return false;
    seen.add(n);
    return true;
  });
  // A solemnity or feast with its own colour (white or red) sets the colour of the day.
  const top = items.find((i) => (i.r === 'S' || i.r === 'F') && i.c && i.rite !== 'SM');
  if (top?.c && pref !== 'sm') latin.color = top.c;
  return { key: key(x), date: x, latin, sm, items };
}

export function month(y: number, m: number, pref?: Pref): DayInfo[] {
  const out: DayInfo[] = [];
  for (let x = D(y, m, 1); x.getUTCMonth() === m - 1; x = add(x, 1)) out.push(day(x, pref));
  return out;
}

/** The headline of a day: the most important celebration, else the Sunday name, else the season. */
export function headline(i: DayInfo, pref: Pref = settings().rite): string {
  const top = i.items.find((t) => t.r === 'S' || t.r === 'F' || t.rite === 'C');
  if (top) return top.t;
  if (pref === 'sm' && i.sm.title) return i.sm.title;
  if (i.latin.title && pref !== 'sm') return i.latin.title;
  if (i.sm.title) return i.sm.title;
  return i.items[0]?.t ?? (pref === 'sm' ? i.sm.season : i.latin.season);
}

/** Lines worth an alert today (major days, fasts and the creator's own days; memorials too if chosen). */
export function alertLines(i: DayInfo, s: CalSettings = settings()): string[] {
  const lines = i.items.filter((t) => t.r === 'S' || t.r === 'F' || t.r === 'X' || t.rite === 'C' || (s.level === 'all' && (t.r === 'M' || t.r === 'D'))).map((t) => t.t);
  const titles = [s.rite !== 'sm' ? i.latin.title : '', s.rite !== 'latin' ? i.sm.title : ''].filter((t): t is string => !!t && !/Ordinary Time|week/.test(t));
  const isMajorTitle = (t: string) => !/^(First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|Twelfth|Thirteenth|Fourteenth|Fifteenth|Sixteenth|Seventeenth|Eighteenth|Nineteenth|Twent|Thirt)[\w-]* Sunday|Octave|Holy Week$/.test(t);
  for (const t of titles) if ((s.level === 'all' || isMajorTitle(t)) && !lines.includes(t)) lines.unshift(t);
  return lines;
}

/** For the phone's background checker: the next weeks' alert lines. */
export function feastWatch(days = 40): { on: boolean; feasts: { date: string; text: string }[] } {
  const s = settings();
  if (!s.alerts) return { on: false, feasts: [] };
  const feasts: { date: string; text: string }[] = [];
  let x = todayDate();
  for (let n = 0; n < days; n++, x = add(x, 1)) {
    const l = alertLines(day(x, s.rite), s);
    if (l.length) feasts.push({ date: key(x), text: l.join('\n') });
  }
  return { on: true, feasts };
}

export const COLORS: Record<string, string> = { white: '#f5f5f5', red: '#e5484d', green: '#30a46c', violet: '#8e4ec6', rose: '#e93d82' };
