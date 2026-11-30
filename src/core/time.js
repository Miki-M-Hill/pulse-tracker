// Time helpers. All "day" keys are local-calendar dates: 'YYYY-MM-DD'.

export const MIN = 60_000;
export const HOUR = 60 * MIN;

const pad = (n) => String(n).padStart(2, '0');

export function dayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function dayStart(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function shiftDay(day, delta) {
  const t = dayStart(day);
  const d = new Date(t);
  d.setDate(d.getDate() + delta);
  return dayKey(d.getTime());
}

/** Absolute [start, end] ms of the tracking window for a day. Hours may be fractional. */
export function windowFor(day, startHour = 8, endHour = 18) {
  const base = dayStart(day);
  return [base + startHour * HOUR, base + endHour * HOUR];
}

export function inWindow(t, startHour, endHour) {
  const [s, e] = windowFor(dayKey(t), startHour, endHour);
  return t >= s && t < e;
}

/** ms until the next window opens (0 if currently inside). */
export function msUntilWindow(t, startHour, endHour) {
  const day = dayKey(t);
  const [s, e] = windowFor(day, startHour, endHour);
  if (t < s) return s - t;
  if (t < e) return 0;
  return windowFor(shiftDay(day, 1), startHour, endHour)[0] - t;
}

export const LOCALE = 'he-IL';

export function clock(t, { seconds = false } = {}) {
  return new Date(t).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hour12: false, ...(seconds ? { second: '2-digit' } : {}) });
}

/** A time range kept in left-to-right order inside Hebrew text (Unicode LTR isolate). */
export const span = (a, b) => `\u2066${a}–${b}\u2069`;

/** Compact hour label for chart axes ("8", "13"). */
export function hourLabel(h) {
  return String(h % 24);
}

/** Hebrew durations: "24 ד׳", "1 ש׳ 24 ד׳". */
export function duration(ms) {
  if (ms <= 0) return '0 ד׳';
  const m = Math.round(ms / MIN);
  if (m < 1) return 'פחות מדקה';
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} ד׳`;
  return r ? `${h} ש׳ ${r} ד׳` : `${h} ש׳`;
}

export function dateLabel(day, opts = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return new Date(dayStart(day) + 12 * HOUR).toLocaleDateString(LOCALE, opts);
}

export function prettyDay(day) {
  const today = dayKey();
  if (day === today) return 'היום';
  if (day === shiftDay(today, -1)) return 'אתמול';
  return dateLabel(day);
}
