// Explainable, on-device rules. Every insight carries the numbers and the period it was worked out from.
import { one } from '../db/types';
import { categories, type Ctx, type TxFilter } from '../db/ledger';
import { byCategory, totals, firstDay } from '../db/analytics';
import { budgets, budgetStatus, dues, goals, goalInfo, loans, loanSchedule, mainBudget, recurrings } from '../db/planning';
import { addDays, addMonths, diffDays, equivalentPrevious, monthRange, type Day, type Range } from './dates';
import { floorDiv, mulDiv, percent } from './money';
export type Param = string | number | { m: number } | { d: Day } | { p: number } | { k: string };
export type Msg = [string, Record<string, Param>?];
export interface Insight { id: string; kind: string; icon: string; tone: 'info' | 'good' | 'warn' | 'bad'; title: Msg; body: Msg; basis: Msg; range?: Range; filter?: TxFilter; priority: number }
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Full financial months before the current one that contain spending. */
export function history(c: Ctx, n = 6): { range: Range; income: number; expense: number }[] {
  const t = c.today(), f = firstDay(c); const out = []; let r = monthRange(t, c.cfg.startDay);
  for (let i = 0; i < n; i++) { r = monthRange(addDays(r.from, -1), c.cfg.startDay); if (!f || r.to < f) break; const x = totals(c, r); if (f > r.from && diffDays(r.from, f) > 7) break; out.push({ range: r, income: x.income, expense: x.expense }); }
  return out;
}
export interface Forecast { ok: boolean; months: number; expense: number; income: number; low: number; high: number; endBalance: number; balance: number; dueBills: number }
/** Average of the last 3–6 complete months. Needs at least three; otherwise ok is false and nothing is predicted. */
export function forecast(c: Ctx): Forecast {
  const h = history(c).filter(x => x.expense > 0 || x.income > 0), t = c.today(), m = monthRange(t, c.cfg.startDay), cur = totals(c, m); const bal = one(c.db, "SELECT COALESCE(SUM(base_minor),0) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account='wallet'", [c.pid])!.s as number;
  const bills = dues(c, { from: addDays(m.from, -60), to: m.to }).filter(d => d.r.type === 'expense').reduce((a, d) => a + d.r.amount_minor, 0);
  if (h.length < 3) return { ok: false, months: h.length, expense: 0, income: 0, low: 0, high: 0, endBalance: 0, balance: bal, dueBills: bills };
  const avg = (k: 'income' | 'expense') => Math.round(h.reduce((a, x) => a + x[k], 0) / h.length); const e = avg('expense'), i = avg('income'); const x = h.map(z => z.expense);
  return { ok: true, months: h.length, expense: e, income: i, low: Math.min(...x), high: Math.max(...x), balance: bal, dueBills: bills, endBalance: bal + Math.max(0, i - cur.income) - Math.max(0, e - cur.expense) };
}
export function insights(c: Ctx, dismissed: string[] = []): Insight[] {
  const out: Insight[] = [], t = c.today(), m = monthRange(t, c.cfg.startDay), key = m.from.slice(0, 7); const eq = equivalentPrevious(m, t, c.cfg.startDay); const add = (i: Insight) => { if (!dismissed.includes(i.id)) out.push(i); };
  const now = byCategory(c, eq.current), prev = new Map(byCategory(c, eq.previous).map(x => [x.id, x]));
  for (const x of now) { const p = prev.get(x.id); if (!p || p.amount < 10000 || x.amount < 10000) continue; const ch = percent(x.amount - p.amount, p.amount)!; if (Math.abs(ch) < 15) continue; const up = ch > 0;
    add({ id: `trend:${x.id}:${key}`, kind: 'trend', icon: x.icon, tone: up ? 'warn' : 'good', priority: Math.min(60, 20 + Math.abs(ch) / 4), title: [up ? '{c} expenses increased by {p}' : '{c} expenses decreased by {p}', { c: { k: x.name }, p: { p: Math.abs(ch) } }], body: ['You spent {a} on {c} this month compared with {b} during the equivalent period last month.', { a: { m: x.amount }, b: { m: p.amount }, c: { k: x.name } }], basis: ['Compared {a}–{b} with {x}–{y}.', { a: { d: eq.current.from }, b: { d: eq.current.to }, x: { d: eq.previous.from }, y: { d: eq.previous.to } }], range: eq.current, filter: { from: eq.current.from, to: eq.current.to, category_ids: [x.id!] } }); }
  for (const b of budgets(c)) { const s = budgetStatus(c, b, t); if (s.state !== 'active') continue;
    if (s.over) add({ id: `over:${b.id}:${s.range.from}`, kind: 'budget', icon: 'triangle-alert', tone: 'bad', priority: 100, title: ['{n} is over budget', { n: b.name }], body: ['You have spent {a}, which is {o} over the {l} limit.', { a: { m: s.spent }, o: { m: s.over }, l: { m: s.limit } }], basis: ['Expenses minus refunds from {a} to {b}.', { a: { d: s.range.from }, b: { d: s.range.to } }] });
    else if (s.pct >= 75 && s.daysLeft > 1) add({ id: `warn:${b.id}:${s.range.from}`, kind: 'budget', icon: 'triangle-alert', tone: 'warn', priority: 90, title: ['Budget warning'], body: ['You have used {p} of {n} with {d} days remaining.', { p: { p: s.pct }, n: b.name, d: s.daysLeft }], basis: ['{a} spent of a {l} limit.', { a: { m: s.spent }, l: { m: s.limit } }] });
    if (b.scope === 'all' && s.remaining > 0 && s.daysLeft > 1) add({ id: `daily:${b.id}:${t}`, kind: 'allowance', icon: 'calendar-check', tone: 'info', priority: 50, title: ['Daily spending recommendation'], body: ['You have {r} remaining for the next {d} days. Your recommended daily spending allowance is {x}.', { r: { m: s.remaining }, d: s.daysLeft, x: { m: s.daily as number } }], basis: ['Remaining budget divided by days left, including today.'] }); }
  const from90 = addDays(t, -90);
  // Unusual: more than 3× the category's typical expense, with at least eight past records to compare.
  const rows = c.db.all("SELECT e.category_id k,e.base_minor a,t.id,t.merchant,t.occurred_on d,c.name,c.icon FROM transaction_entries e JOIN transactions t ON t.id=e.transaction_id JOIN categories c ON c.id=e.category_id WHERE e.profile_id=? AND e.active=1 AND e.account='expense' AND t.type='expense' AND e.occurred_on BETWEEN ? AND ?", [c.pid, from90, t]); const g = new Map<string, any[]>(); for (const r of rows) (g.get(r.k) ?? g.set(r.k, []).get(r.k)!).push(r);
  for (const list of g.values()) { if (list.length < 9) continue; const md = median(list.map(x => x.a)); for (const x of list) if (x.d >= addDays(t, -14) && x.a > 3 * md && x.a >= 50000) add({ id: `odd:${x.id}`, kind: 'unusual', icon: 'search-alert', tone: 'warn', priority: 65, title: ['Unusual {c} expense', { c: { k: x.name } }], body: ['{a} on {d} is much higher than your typical {m} for this category.', { a: { m: x.a }, d: { d: x.d }, m: { m: Math.round(md) } }], basis: ['Middle value of {n} expenses in the last 90 days. Flagged above 3 times that value.', { n: list.length }], filter: { ids: [x.id] } }); }
  for (const d of duplicates(c, addDays(t, -30))) add({ id: `dup:${d.ids.join('|')}`, kind: 'duplicate', icon: 'copy', tone: 'warn', priority: 70, title: ['Possible duplicate'], body: ['{n} records of {a} on {d} look the same.', { n: d.ids.length, a: { m: d.amount }, d: { d: d.day } }], basis: ['Same day, type, amount, wallet, category and merchant.'], filter: { ids: d.ids } });
  for (const r of detectRecurring(c)) add({ id: `rec:${r.merchant}`, kind: 'recurring', icon: 'repeat', tone: 'info', priority: 40, title: ['{n} looks like a regular payment', { n: r.merchant }], body: ['You paid about {a} every month, {k} times. You can add it to recurring payments.', { a: { m: r.amount }, k: r.n }], basis: ['Payments 26–35 days apart with amounts within 15%.'], filter: { merchant: r.merchant } });
  const wants = ['food', 'shopping', 'entertainment'].map(k => `${c.pid}:${k}`); const days = diffDays(m.from, t) + 1; const disc = now.filter(x => wants.includes(x.id!)); const d0 = disc[0];
  if (d0 && days >= 7 && d0.amount / days >= 10000) { const per = floorDiv(d0.amount, days); const cut = Math.max(1000, Math.floor(per / 5 / 1000) * 1000); add({ id: `save:${d0.id}:${key}`, kind: 'saving', icon: 'piggy-bank', tone: 'good', priority: 45, title: ['Potential monthly savings'], body: ['Reducing your {c} expenses by {x} per day could help you save approximately {y} in 30 days.', { c: { k: d0.name }, x: { m: cut }, y: { m: cut * 30 } }], basis: ['You average {a} per day on this so far this month. The suggestion is about one fifth of that.', { a: { m: per } }], filter: { from: m.from, to: t, category_ids: [d0.id!] } }); }
  // Small frequent spending
  const small = c.db.all("SELECT t.merchant,COUNT(*) n,SUM(t.base_minor) s FROM transactions t WHERE t.profile_id=? AND t.deleted_at IS NULL AND t.status='posted' AND t.type='expense' AND t.merchant IS NOT NULL AND t.category_id IN(?,?,?) AND t.occurred_on BETWEEN ? AND ? GROUP BY t.merchant HAVING n>=8 ORDER BY s DESC LIMIT 1", [c.pid, ...wants, addDays(t, -29), t])[0];
  if (small) add({ id: `habit:${small.merchant}:${key}`, kind: 'habit', icon: 'coffee', tone: 'info', priority: 35, title: ['Frequent spending at {n}', { n: small.merchant }], body: ['{k} visits added up to {a} in 30 days.', { k: small.n, a: { m: small.s } }], basis: ['Counted from {a} to {b}.', { a: { d: addDays(t, -29) }, b: { d: t } }], filter: { merchant: small.merchant, from: addDays(t, -29), to: t } });
  const wk = c.db.all("SELECT (CAST(strftime('%w',occurred_on) AS INTEGER)) w,SUM(base_minor) s,COUNT(DISTINCT occurred_on) n FROM transaction_entries WHERE profile_id=? AND active=1 AND account='expense' AND occurred_on BETWEEN ? AND ? GROUP BY w", [c.pid, addDays(t, -55), t]); const tot = wk.reduce((a, x) => a + x.s, 0); const top = [...wk].sort((a, b) => b.s - a.s)[0];
  if (top && rows.length >= 40 && tot && top.s / tot > 0.25) add({ id: `day:${key}`, kind: 'habit', icon: 'calendar-days', tone: 'info', priority: 25, title: ['You spend most on {w}', { w: { k: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][top.w] } }], body: ['{p} of your spending falls on this day.', { p: { p: percent(top.s, tot)! } }], basis: ['Based on the last 8 weeks.'] });
  const f = forecast(c);
  if (f.ok) { add({ id: `predict:${key}`, kind: 'forecast', icon: 'trending-up', tone: 'info', priority: 42, title: ['Estimated spending this month: {a}', { a: { m: f.expense } }], body: ['Recent months ranged from {l} to {h}. This is an estimate, not a promise.', { l: { m: f.low }, h: { m: f.high } }], basis: ['Average of your last {n} complete months.', { n: f.months }] });
    if (!mainBudget(c) && f.expense > 0) add({ id: `sugbudget:${key}`, kind: 'budget', icon: 'target', tone: 'info', priority: 48, title: ['Suggested monthly budget: {a}', { a: { m: mulDiv(f.expense, 95, 100) } }], body: ['That is 5% below your recent average of {a}.', { a: { m: f.expense } }], basis: ['Average of your last {n} complete months.', { n: f.months }] });
    if (f.endBalance < 0) add({ id: `cash:${key}`, kind: 'forecast', icon: 'trending-down', tone: 'bad', priority: 95, title: ['Your balance may run short this month'], body: ['At your usual pace you could end the month near {a}.', { a: { m: f.endBalance } }], basis: ['Current balance plus usual remaining income minus usual remaining expenses.'] }); }
  return out.sort((a, b) => b.priority - a.priority);
}
export function duplicates(c: Ctx, since: Day): { ids: string[]; amount: number; day: Day }[] {
  return c.db.all("SELECT group_concat(id,'|') ids,base_minor amount,occurred_on day FROM (SELECT * FROM transactions WHERE profile_id=? AND deleted_at IS NULL AND occurred_on>=? AND type IN('expense','income') AND recurring_id IS NULL ORDER BY id) GROUP BY occurred_on,type,base_minor,wallet_id,category_id,COALESCE(merchant,''),COALESCE(description,'') HAVING COUNT(*)>1", [c.pid, since]).map(x => ({ ids: x.ids.split('|'), amount: x.amount, day: x.day }));
}
export function detectRecurring(c: Ctx): { merchant: string; amount: number; n: number; last: Day; category_id: string; wallet_id: string }[] {
  const t = c.today(); const known = new Set(recurrings(c).map(r => r.name.toLowerCase())); const m = new Map<string, any[]>();
  for (const r of c.db.all("SELECT merchant,base_minor a,occurred_on d,category_id,wallet_id FROM transactions WHERE profile_id=? AND deleted_at IS NULL AND type='expense' AND recurring_id IS NULL AND merchant IS NOT NULL AND occurred_on>=? ORDER BY occurred_on", [c.pid, addMonths(t, -7)])) (m.get(r.merchant) ?? m.set(r.merchant, []).get(r.merchant)!).push(r);
  const out = []; for (const [merchant, l] of m) { if (l.length < 3 || known.has(merchant.toLowerCase())) continue; const md = median(l.map(x => x.a)); if (l.every((x, i) => (!i || (diffDays(l[i - 1].d, x.d) >= 26 && diffDays(l[i - 1].d, x.d) <= 35)) && Math.abs(x.a - md) <= md * 0.15) && diffDays(l[l.length - 1].d, t) <= 40) { const z = l[l.length - 1]; out.push({ merchant, amount: Math.round(md), n: l.length, last: z.d, category_id: z.category_id, wallet_id: z.wallet_id }); } }
  return out;
}
const WORDS: Record<string, string[]> = {
  groceries: ['shwapno', 'agora', 'meena bazar', 'grocery', 'bazar', 'supermarket', 'mart', 'vegetable', 'বাজার', 'মুদি', 'সবজি', 'মাছ'], food: ['restaurant', 'cafe', 'coffee', 'pizza', 'burger', 'kitchen', 'foodpanda', 'biryani', 'kfc', 'tea', 'bakery', 'lunch', 'dinner', 'রেস্টুরেন্ট', 'চা', 'খাবার', 'বিরিয়ানি'],
  transport: ['uber', 'pathao', 'bus', 'rickshaw', 'train', 'metro', 'cng', 'রিকশা', 'বাস', 'ট্রেন'], health: ['pharmacy', 'hospital', 'clinic', 'medicine', 'lazz pharma', 'diagnostic', 'doctor', 'ফার্মেসি', 'ঔষধ', 'ওষুধ'], vehicle: ['fuel', 'petrol', 'octane', 'filling station', 'cng station', 'garage'],
  internet: ['internet', 'wifi', 'broadband', 'data pack', 'ইন্টারনেট'], recharge: ['recharge', 'grameenphone', 'robi', 'banglalink', 'teletalk', 'রিচার্জ'], utilities: ['desco', 'dpdc', 'wasa', 'titas', 'electric', 'gas bill', 'water bill', 'বিদ্যুৎ'], housing: ['rent', 'ভাড়া'], shopping: ['aarong', 'bata', 'apex', 'daraz', 'fashion', 'clothing', 'shoes', 'শপিং'],
  education: ['school', 'college', 'university', 'tuition', 'books', 'library', 'স্কুল'], entertainment: ['netflix', 'cinema', 'cineplex', 'spotify', 'youtube', 'game'], electronics: ['electronics', 'ryans', 'star tech', 'computer', 'mobile shop', 'gadget'], personal: ['salon', 'parlour', 'cosmetic', 'spa'], charity: ['donation', 'zakat', 'mosque', 'যাকাত'], travel: ['hotel', 'resort', 'airline', 'biman', 'ticket'],
  salary: ['salary', 'payroll', 'বেতন'], freelance: ['upwork', 'fiverr', 'freelance'], bonus: ['bonus', 'বোনাস'], rental: ['rental'],
};
/** The user's own past choice for this merchant wins; otherwise a bundled word list. */
export function suggestCategory(c: Ctx, text: string, kind: 'expense' | 'income' = 'expense'): { id: string; reason: 'history' | 'keyword' } | null {
  const s = text.trim().toLowerCase(); if (s.length < 2) return null;
  const h = one(c.db, `SELECT t.category_id id FROM transactions t JOIN categories k ON k.id=t.category_id WHERE t.profile_id=? AND t.deleted_at IS NULL AND k.kind=? AND k.archived=0 AND t.merchant=? COLLATE NOCASE GROUP BY t.category_id ORDER BY COUNT(*) DESC,MAX(t.occurred_on) DESC LIMIT 1`, [c.pid, kind, text.trim()]); if (h) return { id: h.id, reason: 'history' };
  const ok = new Set(categories(c, kind).map(k => k.id)); const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [k, ws] of Object.entries(WORDS)) { const id = `${c.pid}:${k}`; if (ok.has(id) && ws.some(w => /^[\x00-\x7f]+$/.test(w) ? new RegExp(`\\b${esc(w)}\\b`).test(s) : s.includes(w))) return { id, reason: 'keyword' }; }
  return null;
}

// ---------- financial health ----------
export interface HealthPart { key: string; label: string; score: number | null; max: number; detail: Msg }
export interface Health { score: number | null; parts: HealthPart[]; months: number }
/** Each part is worth 20 points. Parts without data are left out and the rest is scaled; fewer than three parts gives no score. */
export function health(c: Ctx): Health {
  const h = history(c, 3).filter(x => x.expense > 0 || x.income > 0), t = c.today(); const parts: HealthPart[] = []; const cl = (x: number) => Math.max(0, Math.min(20, Math.round(x)));
  const inc = h.reduce((a, x) => a + x.income, 0), exp = h.reduce((a, x) => a + x.expense, 0); const sr = inc > 0 ? percent(inc - exp, inc)! : null; const none: Msg = ['Not enough data yet'];
  parts.push({ key: 'savings', label: 'Savings rate', max: 20, score: sr === null ? null : cl(sr), detail: sr === null ? none : ['You kept {p} of your income over the last {n} complete months. 20% or more earns full points.', { p: { p: sr }, n: h.length }] });
  const bs = budgets(c).filter(b => b.period === 'monthly' && h.length && b.start_on <= h[0].range.to).map(b => budgetStatus(c, b, h[0].range.to)); const kept = bs.filter(b => !b.over).length;
  parts.push({ key: 'budget', label: 'Budget adherence', max: 20, score: bs.length ? cl(20 * kept / bs.length) : null, detail: bs.length ? ['{a} of {b} monthly budgets were kept last month.', { a: kept, b: bs.length }] : none });
  const ls = loans(c).filter(l => l.direction === 'borrowed'); const p = ls.reduce((a, l) => a + l.principal_minor, 0), o = ls.reduce((a, l) => a + l.outstanding, 0); const late = ls.reduce((a, l) => a + (l.outstanding > 0 ? loanSchedule(c, l).filter(x => x.overdue).length : 0), 0);
  parts.push({ key: 'debt', label: 'Debt repayment progress', max: 20, score: !h.length && !ls.length ? null : !p ? 20 : cl(10 + 10 * (p - o) / p - 5 * late), detail: !h.length && !ls.length ? none : p ? ['{a} of {b} repaid, with {n} overdue instalments.', { a: { m: p - o }, b: { m: p }, n: late }] : ['You have no recorded debt.'] });
  const liquid = one(c.db, "SELECT COALESCE(SUM(e.base_minor),0) s FROM transaction_entries e JOIN wallets w ON w.id=e.wallet_id WHERE e.profile_id=? AND e.active=1 AND e.account='wallet' AND w.type<>'credit'", [c.pid])!.s as number; const eg = goals(c).filter(g => g.is_emergency); const fund = eg.length ? Math.min(liquid, eg.reduce((a, g) => a + g.saved, 0)) : liquid; const me = h.length ? exp / h.length : 0; const cov = me > 0 ? fund / me : null;
  parts.push({ key: 'emergency', label: 'Emergency fund coverage', max: 20, score: cov === null ? null : cl(20 * cov / 3), detail: cov === null ? none : [eg.length ? 'Your emergency goal covers {n} months of usual expenses. Three months earns full points.' : 'Your wallets cover {n} months of usual expenses. Three months earns full points.', { n: Math.max(0, Math.round(cov * 10) / 10) }] });
  const pos = h.filter(x => x.income >= x.expense).length; parts.push({ key: 'flow', label: 'Cash flow consistency', max: 20, score: h.length >= 2 ? cl(20 * pos / h.length) : null, detail: h.length >= 2 ? ['{a} of the last {b} complete months ended with money left.', { a: pos, b: h.length }] : none });
  const have = parts.filter(x => x.score !== null); return { parts, months: h.length, score: have.length >= 3 ? Math.round(100 * have.reduce((a, x) => a + x.score!, 0) / (20 * have.length)) : null };
}

// ---------- notifications ----------
export interface Planned { id: string; at: string; title: Msg; body: Msg; target: string; kind: string }
/** Everything worth reminding about in the next `days` days. The same list feeds Android reminders and the in-app list. */
export function planReminders(c: Ctx, days = 45, hour = '09:00'): Planned[] {
  const t = c.today(), out: Planned[] = [], end = addDays(t, days); const push = (id: string, day: Day, title: Msg, body: Msg, target: string, kind: string, time = hour) => { if (day >= t && day <= end) out.push({ id, at: `${day}T${time}`, title, body, target, kind }); };
  for (const d of dues(c, { from: t, to: addDays(end, 10) })) { const P = { n: d.r.name, a: { m: d.r.amount_minor }, d: { d: d.due } }; if (d.status === 'snoozed') { push(`s:${d.r.id}:${d.due}`, d.snooze_until!, ['{n} is due', P], ['{a} was due on {d}', P], 'Recurring', 'bill'); continue; } if (d.r.remind_days > 0) push(`r:${d.r.id}:${d.due}`, addDays(d.due, -d.r.remind_days), ['{n} is due soon', P], ['{a} is due on {d}', P], 'Recurring', 'bill'); push(`d:${d.r.id}:${d.due}`, d.due, ['{n} is due today', P], ['Amount: {a}', P], 'Recurring', 'bill'); }
  for (const l of loans(c)) if (l.outstanding > 0 && (l.due_on || l.installments > 1)) for (const x of loanSchedule(c, l)) if (!x.paid) { const P = { n: l.person, a: { m: x.total }, d: { d: x.due } }; push(`l:${l.id}:${x.n}`, addDays(x.due, -l.remind_days), [l.direction === 'lent' ? 'Collect from {n}' : 'Pay {n}', P], ['{a} is due on {d}', P], 'Loans', 'loan'); }
  for (const i of c.db.all('SELECT * FROM investments WHERE profile_id=? AND closed=0 AND maturity_on IS NOT NULL', [c.pid])) push(`m:${i.id}`, addDays(i.maturity_on, -i.remind_days), ['{n} matures soon', { n: i.name }], ['Maturity date: {d}', { d: { d: i.maturity_on } }], 'Investments', 'asset');
  for (const g of goals(c)) if (g.target_on && !goalInfo(g, t).done) push(`g:${g.id}`, addDays(g.target_on, -7), ['{n}: one week to your target date', { n: g.name }], ['{a} still to save', { a: { m: g.target_minor - g.saved } }], 'Goals', 'goal');
  for (const x of c.db.all("SELECT id,remind_at,merchant,description,base_minor FROM transactions WHERE profile_id=? AND deleted_at IS NULL AND remind_at IS NOT NULL AND remind_at>=?", [c.pid, t])) push(`t:${x.id}`, x.remind_at.slice(0, 10), ['Reminder: {n}', { n: x.merchant || x.description || { k: 'Transaction' } as any }], ['Amount: {a}', { a: { m: x.base_minor } }], 'Transactions', 'custom', x.remind_at.slice(11, 16) || hour);
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
/** Adds budget threshold alerts and due or overdue items to the in-app list once each. Returns only the new ones. */
export function refreshNotifications(c: Ctx): { id: string; title: Msg; body: Msg; kind: string }[] {
  const t = c.today(), fresh: { id: string; title: Msg; body: Msg; kind: string }[] = []; const add = (dedupe: string, kind: string, title: Msg, body: Msg, target: string) => { const id = `${c.pid}:${dedupe}`; if (c.db.run('INSERT OR IGNORE INTO notifications(id,profile_id,dedupe,kind,title,body,params,target,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)', [id, c.pid, dedupe, kind, title[0], body[0], JSON.stringify([title[1] ?? {}, body[1] ?? {}]), target, c.now(), c.now()])) fresh.push({ id, title, body, kind }); };
  c.db.tx(() => {
    for (const b of budgets(c)) { const s = budgetStatus(c, b, t); if (s.state !== 'active') continue; const hit = b.thresholds.filter(x => s.pct >= x).pop(); if (s.over > 0) add(`b:${b.id}:${s.range.from}:over`, 'budget', [b.name], ['You are over this budget by {o}', { o: { m: s.over } }], 'Budgets'); else if (hit) add(`b:${b.id}:${s.range.from}:${hit}`, 'budget', [b.name], hit >= 100 ? ['Your budget has been exhausted'] : hit >= 90 ? ['You are approaching your budget limit'] : hit >= 75 ? ['Consider reducing unnecessary spending'] : hit === 50 ? ['Half of your budget has been used'] : ['{p} of your budget has been used', { p: { p: s.pct } }], 'Budgets'); }
    for (const d of dues(c, { from: addDays(t, -60), to: t })) if (d.status === 'due' || d.status === 'overdue') add(`${d.status}:${d.r.id}:${d.due}`, 'bill', [d.status === 'due' ? '{n} is due today' : '{n} is overdue', { n: d.r.name }], ['{a} is due on {d}', { a: { m: d.r.amount_minor }, d: { d: d.due } }], 'Recurring');
    for (const l of loans(c)) if (l.outstanding > 0) for (const x of loanSchedule(c, l)) if (x.overdue) add(`lo:${l.id}:${x.n}`, 'loan', ['{n}: payment overdue', { n: l.person }], ['{a} is due on {d}', { a: { m: x.total }, d: { d: x.due } }], 'Loans');
    for (const g of goals(c)) if (goalInfo(g, t).done) add(`gd:${g.id}`, 'goal', ['Goal reached: {n}', { n: g.name }], ['You saved {a}', { a: { m: g.saved } }], 'Goals');
  });
  return fresh;
}
export const notifications = (c: Ctx) => c.db.all('SELECT * FROM notifications WHERE profile_id=? ORDER BY created_at DESC,rowid DESC LIMIT 200', [c.pid]).map(n => { const [a, b] = JSON.parse(n.params); return { id: n.id as string, kind: n.kind as string, title: [n.title, a] as Msg, body: [n.body, b] as Msg, target: n.target as string, read: !!n.read, at: n.created_at as number }; });
export const unread = (c: Ctx) => one(c.db, 'SELECT COUNT(*) n FROM notifications WHERE profile_id=? AND read=0', [c.pid])!.n as number;
export const markRead = (c: Ctx) => c.db.run('UPDATE notifications SET read=1 WHERE profile_id=? AND read=0', [c.pid]);
