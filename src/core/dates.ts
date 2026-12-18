// Calendar dates are plain YYYY-MM-DD strings, so changing the phone's time zone never moves a record to another day.
import { bnDigits } from './money';
export type Day = string;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const mk = (y: number, m: number, d: number): Day => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
export const parts = (s: Day): [number, number, number] => [+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10)];
export const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toN = (s: Day) => { const [y, m, d] = parts(s); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
const fromN = (n: number): Day => new Date(n * 864e5).toISOString().slice(0, 10);
export const isDay = (s: string): boolean => { if (!/^\d{4}-\d\d-\d\d$/.test(s)) return false; const [y, m, d] = parts(s); return m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m); };
export const addDays = (s: Day, n: number): Day => fromN(toN(s) + n);
export const diffDays = (a: Day, b: Day) => toN(b) - toN(a);
export const weekday = (s: Day) => (toN(s) + 4) % 7; // 0 = Sunday
/** Adds months and clamps to the month's last day; `anchor` keeps the 31st sticky across short months. */
export function addMonths(s: Day, n: number, anchor?: number): Day {
  const [y, m, d] = parts(s); const t = y * 12 + m - 1 + n; const ny = Math.floor(t / 12), nm = t % 12 + 1;
  return mk(ny, nm, Math.min(anchor ?? d, daysIn(ny, nm)));
}
/** Today in the given IANA zone; falls back to the device zone when the zone is unknown. */
export function today(tz?: string, at: Date = new Date()): Day {
  if (tz === 'Asia/Dhaka') return new Date(at.getTime() + 6 * 36e5).toISOString().slice(0, 10); // fixed offset, no DST
  return mk(at.getFullYear(), at.getMonth() + 1, at.getDate());
}
export function nowTime(tz?: string, at: Date = new Date()): string {
  if (tz === 'Asia/Dhaka') return new Date(at.getTime() + 6 * 36e5).toISOString().slice(11, 16);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}
export interface Range { from: Day; to: Day }
/** Financial month that contains `s`, when months start on `startDay` (1–28). */
export function monthRange(s: Day, startDay = 1): Range {
  const [y, m, d] = parts(s);
  const from = d >= startDay ? mk(y, m, startDay) : addMonths(mk(y, m, startDay), -1);
  return { from, to: addDays(addMonths(from, 1), -1) };
}
export const weekRange = (s: Day, weekStart = 6): Range => { const from = addDays(s, -((weekday(s) - weekStart + 7) % 7)); return { from, to: addDays(from, 6) }; };
export const yearRange = (s: Day): Range => ({ from: s.slice(0, 4) + '-01-01', to: s.slice(0, 4) + '-12-31' });

export const PERIODS = ['today', 'yesterday', 'last7', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'last3Months', 'last6Months', 'thisYear', 'lastYear', 'all', 'custom'] as const;
export type PeriodKey = typeof PERIODS[number];
export const PERIOD_LABEL: Record<PeriodKey, string> = { today: 'Today', yesterday: 'Yesterday', last7: 'Last 7 Days', thisWeek: 'This Week', lastWeek: 'Last Week', thisMonth: 'This Month', lastMonth: 'Last Month', last3Months: 'Last 3 Months', last6Months: 'Last 6 Months', thisYear: 'This Year', lastYear: 'Last Year', all: 'All Time', custom: 'Custom Date Range' };
export interface PeriodCfg { startDay: number; weekStart: number }
export function periodRange(k: PeriodKey, t: Day, cfg: PeriodCfg, custom?: Range, first?: Day): Range {
  const m = monthRange(t, cfg.startDay);
  const back = (n: number) => ({ from: addMonths(m.from, -n), to: m.to });
  switch (k) {
    case 'today': return { from: t, to: t };
    case 'yesterday': return { from: addDays(t, -1), to: addDays(t, -1) };
    case 'last7': return { from: addDays(t, -6), to: t };
    case 'thisWeek': return weekRange(t, cfg.weekStart);
    case 'lastWeek': return weekRange(addDays(t, -7), cfg.weekStart);
    case 'thisMonth': return m;
    case 'lastMonth': return monthRange(addDays(m.from, -1), cfg.startDay);
    case 'last3Months': return back(2);
    case 'last6Months': return back(5);
    case 'thisYear': return yearRange(t);
    case 'lastYear': return yearRange(addMonths(t, -12));
    case 'all': return { from: first && first < t ? first : m.from, to: t };
    case 'custom': return custom ?? m;
  }
}
/** Moves a period back or forward by its own length. */
export function shiftRange(r: Range, dir: number, startDay = 1): Range {
  const m = monthRange(r.from, startDay);
  if (m.from === r.from && m.to === r.to) return monthRange(dir < 0 ? addDays(r.from, -1) : addDays(r.to, 1), startDay);
  let k = 0, e = r.from; while (k < 24 && e < r.to) { k++; e = addMonths(r.from, k); if (addDays(e, -1) === r.to) return { from: addMonths(r.from, dir * k), to: addDays(addMonths(r.from, dir * k + k), -1) }; }
  const len = diffDays(r.from, r.to) + 1;
  return { from: addDays(r.from, dir * len), to: addDays(r.to, dir * len) };
}
/** The equivalent earlier stretch: same number of elapsed days in the previous period. */
export function equivalentPrevious(r: Range, t: Day, startDay = 1): { current: Range; previous: Range } {
  const cur = { from: r.from, to: t < r.to && t >= r.from ? t : r.to };
  const p = shiftRange(r, -1, startDay); const end = addDays(p.from, diffDays(cur.from, cur.to));
  return { current: cur, previous: { from: p.from, to: cur.to === r.to || end > p.to ? p.to : end } };
}
export const eachDay = (r: Range): Day[] => { const n = diffDays(r.from, r.to); return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => addDays(r.from, i)); };

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
export const WDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WDAYS_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি'];
export type DateFormat = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';
export function formatDay(s: Day, f: DateFormat = 'DD/MM/YYYY', bn = false): string {
  const [y, m, d] = [s.slice(0, 4), s.slice(5, 7), s.slice(8, 10)];
  const o = f === 'DD/MM/YYYY' ? `${d}/${m}/${y}` : f === 'MM/DD/YYYY' ? `${m}/${d}/${y}` : s;
  return bn ? bnDigits(o) : o;
}
export function shortDay(s: Day, bn = false): string { const [, m, d] = parts(s); return bn ? `${bnDigits(String(d))} ${MONTHS_BN[m - 1]}` : `${d} ${MONTHS[m - 1].slice(0, 3)}`; }
export function monthLabel(s: Day, bn = false): string { const [y, m] = parts(s); return bn ? `${MONTHS_BN[m - 1]} ${bnDigits(String(y))}` : `${MONTHS[m - 1]} ${y}`; }

// ---- recurrence ----
export type Freq = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'halfyearly' | 'yearly' | 'custom';
export const FREQS: Freq[] = ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'halfyearly', 'yearly', 'custom'];
export const FREQ_LABEL: Record<Freq, string> = { daily: 'Daily', weekly: 'Weekly', biweekly: 'Every two weeks', monthly: 'Monthly', quarterly: 'Quarterly', halfyearly: 'Every six months', yearly: 'Yearly', custom: 'Custom interval' };
/** k-th occurrence (0-based) counted from the start date, so month-end dates never drift. */
export function occurrence(start: Day, f: Freq, k: number, everyDays = 30): Day {
  const a = parts(start)[2];
  switch (f) {
    case 'daily': return addDays(start, k);
    case 'weekly': return addDays(start, 7 * k);
    case 'biweekly': return addDays(start, 14 * k);
    case 'monthly': return addMonths(start, k, a);
    case 'quarterly': return addMonths(start, 3 * k, a);
    case 'halfyearly': return addMonths(start, 6 * k, a);
    case 'yearly': return addMonths(start, 12 * k, a);
    case 'custom': return addDays(start, Math.max(1, everyDays) * k);
  }
}
export function occurrencesIn(start: Day, f: Freq, r: Range, end?: Day | null, everyDays = 30, cap = 1000): Day[] {
  const out: Day[] = []; const step = { daily: 1, weekly: 7, biweekly: 14, monthly: 31, quarterly: 92, halfyearly: 184, yearly: 366, custom: Math.max(1, everyDays) }[f];
  let k = Math.max(0, Math.floor(diffDays(start, r.from) / step) - 1);
  for (; out.length < cap; k++) { const d = occurrence(start, f, k, everyDays); if (d > r.to || (end && d > end)) break; if (d >= r.from) out.push(d); }
  return out;
}
