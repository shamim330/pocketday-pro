import { one } from './types';
import { type Ctx, wallets } from './ledger';
import { percent } from '../core/money';
import { addDays, addMonths, eachDay, monthRange, type Day, type Range } from '../core/dates';

export interface Totals { income: number; expense: number; net: number; rate: number | null }
export function totals(c: Ctx, r: Range): Totals {
  const x = c.db.all("SELECT account,SUM(base_minor) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account IN('income','expense') AND occurred_on BETWEEN ? AND ? GROUP BY account", [c.pid, r.from, r.to]);
  const income = -(x.find(a => a.account === 'income')?.s ?? 0) || 0, expense = x.find(a => a.account === 'expense')?.s ?? 0;
  return { income, expense, net: income - expense, rate: income > 0 ? percent(income - expense, income) : null };
}
export const balanceAt = (c: Ctx, day?: Day): number => one(c.db, `SELECT COALESCE(SUM(base_minor),0) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account='wallet' ${day ? 'AND occurred_on<=?' : ''}`, day ? [c.pid, day] : [c.pid])!.s;
export interface CatSum { id: string | null; name: string; icon: string; color: string; amount: number; pct: number | null }
export function byCategory(c: Ctx, r: Range, kind: 'income' | 'expense' = 'expense'): CatSum[] {
  const sg = kind === 'income' ? -1 : 1;
  const rows = c.db.all(`SELECT e.category_id id,k.name,k.icon,k.color,e.s FROM (SELECT category_id,SUM(base_minor) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account=? AND occurred_on BETWEEN ? AND ? GROUP BY category_id) e LEFT JOIN categories k ON k.id=e.category_id`, [c.pid, kind, r.from, r.to]).map(x => ({ id: x.id, name: x.name ?? 'Others', icon: x.icon ?? 'shapes', color: x.color ?? '#9CA3AF', amount: x.s * sg })).filter(x => x.amount !== 0);
  const tot = rows.reduce((a, x) => a + Math.max(0, x.amount), 0);
  return rows.map(x => ({ ...x, pct: percent(Math.max(0, x.amount), tot) })).sort((a, b) => b.amount - a.amount);
}
export interface DayFlow { day: Day; income: number; expense: number }
export function daily(c: Ctx, r: Range): DayFlow[] {
  const m = new Map<string, DayFlow>();
  for (const x of c.db.all("SELECT occurred_on d,account a,SUM(base_minor) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account IN('income','expense') AND occurred_on BETWEEN ? AND ? GROUP BY account,occurred_on", [c.pid, r.from, r.to])) {
    const f = m.get(x.d) ?? { day: x.d, income: 0, expense: 0 }; if (x.a === 'income') f.income = -x.s; else f.expense = x.s; m.set(x.d, f);
  }
  return eachDay(r).map(d => m.get(d) ?? { day: d, income: 0, expense: 0 });
}
export interface Bucket { from: Day; to: Day; income: number; expense: number }
/** Days for short ranges, weeks up to about four months, financial months beyond that. */
export function buckets(c: Ctx, r: Range, unit?: 'day' | 'week' | 'month'): Bucket[] {
  const d = daily(c, r); const u = unit ?? (d.length <= 31 ? 'day' : d.length <= 124 ? 'week' : 'month'); const out: Bucket[] = []; let end = '';
  for (const x of d) {
    if (x.day > end || !out.length) { end = u === 'day' ? x.day : u === 'week' ? addDays(x.day, 6) : monthRange(x.day, c.cfg.startDay).to; out.push({ from: x.day, to: end < r.to ? end : r.to, income: 0, expense: 0 }); }
    const b = out[out.length - 1]; b.income += x.income; b.expense += x.expense;
  }
  return out;
}
export const topMerchants = (c: Ctx, r: Range, n = 8) => c.db.all<{ merchant: string; amount: number; n: number }>("SELECT t.merchant,SUM(e.base_minor) amount,COUNT(DISTINCT t.id) n FROM transaction_entries e JOIN transactions t ON t.id=e.transaction_id WHERE e.profile_id=? AND e.active=1 AND e.account='expense' AND e.occurred_on BETWEEN ? AND ? AND t.merchant IS NOT NULL AND t.type IN('expense','refund') GROUP BY t.merchant HAVING SUM(e.base_minor)>0 ORDER BY amount DESC LIMIT ?", [c.pid, r.from, r.to, n]);
export const firstDay = (c: Ctx): Day | undefined => one(c.db, "SELECT MIN(occurred_on) d FROM transaction_entries WHERE profile_id=? AND active=1 AND account IN('income','expense')", [c.pid])?.d ?? undefined;
export interface NetWorth { wallets: number; receivable: number; payable: number; assets: number; net: number; valued_on: Day | null; totalAssets: number; liabilities: number }
/**
 * Wallet cash + money owed to me + latest asset valuations − money I owe.
 * Purchase cost is never added as well as the valuation. Overdrawn wallets (credit cards) count as liabilities.
 */
export function netWorth(c: Ctx, day?: Day): NetWorth {
  const p = day ? [c.pid, day] : [c.pid]; const w = day ? 'AND occurred_on<=?' : '';
  const s = (a: string): number => one(c.db, `SELECT COALESCE(SUM(base_minor),0) s FROM transaction_entries WHERE profile_id=? ${w} AND active=1 AND account='${a}'`, p)!.s;
  const ws = c.db.all<{ s: number }>(`SELECT SUM(base_minor) s FROM transaction_entries WHERE profile_id=? ${w} AND active=1 AND account='wallet' GROUP BY wallet_id`, p);
  const v = assetValue(c, day);
  const pos = ws.reduce((a, x) => a + Math.max(0, x.s), 0), neg = ws.reduce((a, x) => a + Math.min(0, x.s), 0); const receivable = s('receivable'), payable = -s('payable') || 0;
  const totalAssets = pos + receivable + v.s, liabilities = payable - neg;
  return { wallets: pos + neg, receivable, payable, assets: v.s, net: totalAssets - liabilities, valued_on: v.d, totalAssets, liabilities };
}
export function netWorthTrend(c: Ctx, t: Day, months = 12): { day: Day; net: number; cash: number }[] {
  const m = monthRange(t, c.cfg.startDay), f = firstDay(c); const out: { day: Day; net: number; cash: number }[] = []; let i = 0, cash = 0, other = 0;
  const rows = c.db.all("SELECT occurred_on d,account='wallet' w,SUM(base_minor) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account IN('wallet','receivable','payable') GROUP BY account,occurred_on", [c.pid]).sort((a, b) => a.d < b.d ? -1 : 1);
  for (let k = months - 1; k >= 0; k--) { const d = k ? addDays(addMonths(m.from, -k + 1), -1) : t; for (; i < rows.length && rows[i].d <= d; i++) rows[i].w ? cash += rows[i].s : other += rows[i].s; if (f && d < f && k) continue; out.push({ day: d, net: cash + other + assetValue(c, d).s, cash }); }
  return out;
}
/** Latest valuation on or before the day, for assets held on that day. */
function assetValue(c: Ctx, day?: Day): { s: number; d: Day | null } {
  const held = day ? "(i.closed=0 OR EXISTS(SELECT 1 FROM transactions t WHERE t.investment_id=i.id AND t.direction=-1 AND t.type='investment' AND t.occurred_on>?))" : 'i.closed=0';
  return one(c.db, `SELECT COALESCE(SUM(v.value_minor),0) s,MIN(v.valued_on) d FROM investments i JOIN asset_valuations v ON v.investment_id=i.id WHERE i.profile_id=? AND ${held} AND v.valued_on=(SELECT MAX(valued_on) FROM asset_valuations x WHERE x.investment_id=i.id ${day ? 'AND x.valued_on<=?' : ''})`, day ? [c.pid, day, day] : [c.pid])!;
}
/** Closing wallet balance for each day in the range. */
export function balanceSeries(c: Ctx, r: Range, walletId?: string): { day: Day; value: number }[] {
  const col = walletId ? 'amount_minor' : 'base_minor', f = walletId ? 'AND wallet_id=?' : '', p = walletId ? [walletId] : [];
  let v: number = one(c.db, `SELECT COALESCE(SUM(${col}),0) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account='wallet' ${f} AND occurred_on<?`, [c.pid, ...p, r.from])!.s;
  const m = new Map(c.db.all(`SELECT occurred_on d,SUM(${col}) s FROM transaction_entries WHERE profile_id=? AND active=1 AND account='wallet' ${f} AND occurred_on BETWEEN ? AND ? GROUP BY occurred_on`, [c.pid, ...p, r.from, r.to]).map(x => [x.d as string, x.s as number]));
  return eachDay(r).map(day => ({ day, value: v += m.get(day) ?? 0 }));
}
export function walletFlow(c: Ctx, id: string, r: Range) { const x = one(c.db, "SELECT COALESCE(SUM(CASE WHEN amount_minor>0 THEN amount_minor END),0) i,COALESCE(-SUM(CASE WHEN amount_minor<0 THEN amount_minor END),0) o,COUNT(*) n FROM transaction_entries WHERE wallet_id=? AND active=1 AND occurred_on BETWEEN ? AND ?", [id, r.from, r.to])!; return { in: x.i as number, out: x.o as number, n: x.n as number }; }
export const walletShares = (c: Ctx) => { const w = wallets(c).filter(x => x.base > 0); const t = w.reduce((a, x) => a + x.base, 0); return w.map(x => ({ ...x, pct: percent(x.base, t) })); };
