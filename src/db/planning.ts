import { insert, one, uid, update } from './types';
import { AppError, type Ctx, getTx, rateFor, saveTx, sysCat, type TxType } from './ledger';
import { floorDiv, mulDiv, percent, parseRat, rat, rMul, rRound, splitEqual } from '../core/money';
import { addDays, addMonths, diffDays, monthRange, occurrence, occurrencesIn, shiftRange, weekRange, yearRange, type Day, type Freq, type Range } from '../core/dates';
const fail = (m: string): never => { throw new AppError(m); };

// ---------- budgets ----------
export interface Budget { id: string; name: string; period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'; scope: 'all' | 'category' | 'wallet' | 'event' | 'travel'; category_ids: string[]; wallet_id: string | null; tag: string | null; trip_id: string | null; limit_minor: number; start_on: Day; end_on: Day | null; rollover: number; thresholds: number[]; archived: number; created_at: number }
export interface BudgetStatus { budget: Budget; range: Range; base: number; rolled: number; limit: number; spent: number; remaining: number; pct: number; daysLeft: number; daily: number | 'closed'; projected: number | null; over: number; state: 'upcoming' | 'active' | 'closed' }
const parseB = (r: any): Budget => ({ ...r, category_ids: JSON.parse(r.category_ids), thresholds: JSON.parse(r.thresholds) });
export const budgets = (c: Ctx, archived = false) => c.db.all(`SELECT * FROM budgets WHERE profile_id=? ${archived ? '' : 'AND archived=0'} ORDER BY scope<>'all',created_at`, [c.pid]).map(parseB);
export function saveBudget(c: Ctx, b: Partial<Budget> & { name: string; limit_minor: number; period: Budget['period']; scope: Budget['scope'] }): string {
  if (!b.name.trim()) fail('Enter a budget name'); if (!(b.limit_minor > 0)) fail('Enter an amount above zero');
  if (b.scope === 'category' && !b.category_ids?.length) fail('Choose a category'); if (b.scope === 'wallet' && !b.wallet_id) fail('Choose a wallet'); if (b.scope === 'event' && !b.tag?.trim()) fail('Enter the tag for this event'); if (b.scope === 'travel' && !b.trip_id) fail('Choose a trip');
  if (b.period === 'custom' && (!b.end_on || !b.start_on || b.end_on < b.start_on)) fail('The end date must be after the start date');
  const id = b.id ?? uid(), r = { name: b.name.trim(), period: b.period, scope: b.scope, category_ids: JSON.stringify(b.scope === 'category' ? b.category_ids : []), wallet_id: b.scope === 'wallet' ? b.wallet_id! : null, tag: b.scope === 'event' ? b.tag!.trim().replace(/^#/, '') : null, trip_id: b.scope === 'travel' ? b.trip_id! : null, limit_minor: b.limit_minor, start_on: b.start_on ?? c.today(), end_on: b.period === 'custom' ? b.end_on! : null, rollover: +(b.rollover ?? 0), thresholds: JSON.stringify([...new Set((b.thresholds ?? [50, 75, 90, 100]).filter(x => x > 0 && x <= 100))].sort((x, y) => x - y)), updated_at: c.now() };
  if (b.id) update(c.db, 'budgets', id, r); else insert(c.db, 'budgets', { id, profile_id: c.pid, ...r, created_at: c.now() }); return id;
}
export const removeBudget = (c: Ctx, id: string) => c.db.run('DELETE FROM budgets WHERE id=? AND profile_id=?', [id, c.pid]);
export function budgetRange(c: Ctx, b: Budget, t: Day): Range { return b.period === 'custom' ? { from: b.start_on, to: b.end_on! } : b.period === 'daily' ? { from: t, to: t } : b.period === 'weekly' ? weekRange(t, c.cfg.weekStart) : b.period === 'yearly' ? yearRange(t) : monthRange(t, c.cfg.startDay); }
/** Net expenses (refunds reduce them) that fall inside the budget's scope. */
export function budgetSpent(c: Ctx, b: Budget, r: Range): number {
  let j = '', w = ''; const p: any[] = [c.pid, r.from, r.to];
  if (b.scope === 'category') { w = ` AND e.category_id IN(${b.category_ids.map(() => '?').join(',')})`; p.push(...b.category_ids); }
  if (b.scope === 'wallet') { j = ' JOIN transactions t ON t.id=e.transaction_id'; w = ' AND t.wallet_id=?'; p.push(b.wallet_id); }
  if (b.scope === 'event') { w = ' AND e.transaction_id IN(SELECT x.transaction_id FROM transaction_tags x JOIN tags g ON g.id=x.tag_id WHERE g.profile_id=? AND g.name=?)'; p.push(c.pid, b.tag); }
  if (b.scope === 'travel') { j = ' JOIN transactions t ON t.id=e.transaction_id'; w = ' AND t.trip_id=?'; p.push(b.trip_id); }
  return one(c.db, `SELECT COALESCE(SUM(e.base_minor),0) s FROM transaction_entries e${j} WHERE e.profile_id=? AND e.active=1 AND e.account='expense' AND e.occurred_on BETWEEN ? AND ?${w}`, p)!.s;
}
export function budgetStatus(c: Ctx, b: Budget, t: Day = c.today()): BudgetStatus {
  const range = budgetRange(c, b, t); let rolled = 0;
  if (b.rollover && b.period !== 'custom') { const prev = b.period === 'yearly' ? yearRange(addDays(range.from, -1)) : shiftRange(range, -1, c.cfg.startDay); if (b.start_on <= prev.from) rolled = Math.max(0, b.limit_minor - budgetSpent(c, b, prev)); }
  const limit = b.limit_minor + rolled, spent = budgetSpent(c, b, range), remaining = limit - spent;
  const state = t > range.to ? 'closed' : t < range.from ? 'upcoming' : 'active'; const total = diffDays(range.from, range.to) + 1; const daysLeft = state === 'closed' ? 0 : state === 'upcoming' ? total : diffDays(t, range.to) + 1; const gone = total - daysLeft + 1;
  return { budget: b, range, base: b.limit_minor, rolled, limit, spent, remaining, pct: percent(spent, limit) ?? 0, daysLeft, daily: state === 'closed' ? 'closed' : remaining > 0 ? floorDiv(remaining, daysLeft) : 0, projected: state === 'active' && gone >= 3 && spent > 0 ? mulDiv(spent, total, gone) : null, over: Math.max(0, -remaining), state };
}
export const mainBudget = (c: Ctx): BudgetStatus | null => { const b = budgets(c).find(x => x.scope === 'all' && x.period === 'monthly') ?? budgets(c).find(x => x.scope === 'all'); return b ? budgetStatus(c, b) : null; };
export function setMonthlyBudget(c: Ctx, limit: number) { const b = budgets(c).find(x => x.scope === 'all' && x.period === 'monthly'); return saveBudget(c, { ...(b ?? { name: 'Monthly budget' }), name: b?.name ?? 'Monthly budget', period: 'monthly', scope: 'all', limit_minor: limit }); }

// ---------- savings goals ----------
export interface Goal { id: string; name: string; icon: string; cover: string | null; target_minor: number; target_on: Day | null; monthly_minor: number; wallet_id: string | null; is_emergency: number; archived: number; saved: number; created_at: number }
export const goals = (c: Ctx, archived = false) => c.db.all<Goal>(`SELECT g.*,COALESCE((SELECT SUM(x.amount_minor) FROM goal_contributions x LEFT JOIN transactions t ON t.id=x.transaction_id WHERE x.goal_id=g.id AND (x.transaction_id IS NULL OR (t.deleted_at IS NULL AND t.status='posted'))),0) saved FROM savings_goals g WHERE g.profile_id=? ${archived ? '' : 'AND g.archived=0'} ORDER BY g.archived,g.sort,g.created_at`, [c.pid]);
export function goalInfo(g: Goal, t: Day) {
  const remaining = Math.max(0, g.target_minor - g.saved), surplus = Math.max(0, g.saved - g.target_minor); const pct = percent(g.saved, g.target_minor) ?? 0;
  const days = g.target_on ? diffDays(t, g.target_on) + 1 : null; const months = remaining && g.monthly_minor > 0 ? Math.ceil(remaining / g.monthly_minor) : remaining ? null : 0;
  return { remaining, surplus, pct, bar: Math.min(100, Math.max(0, pct)), daily: remaining && days && days > 0 ? Math.ceil(remaining / days) : remaining ? null : 0, months, eta: months === null ? null : addMonths(t, months), done: remaining === 0, late: !!(g.target_on && remaining && t > g.target_on) };
}
export function saveGoal(c: Ctx, g: Partial<Goal> & { name: string; target_minor: number }): string {
  if (!g.name.trim()) fail('Enter a goal name'); if (!(g.target_minor > 0)) fail('Enter an amount above zero'); const id = g.id ?? uid();
  const r = { name: g.name.trim(), icon: g.icon ?? 'target', cover: g.cover ?? null, target_minor: g.target_minor, target_on: g.target_on ?? null, monthly_minor: g.monthly_minor ?? 0, wallet_id: g.wallet_id ?? null, is_emergency: +(g.is_emergency ?? 0), archived: +(g.archived ?? 0), updated_at: c.now() };
  if (g.id) update(c.db, 'savings_goals', id, r); else insert(c.db, 'savings_goals', { id, profile_id: c.pid, ...r, created_at: c.now() }); return id;
}
/** With a source wallet and a savings wallet this is a transfer. Otherwise it only earmarks money already held, and no balance changes. */
export function contribute(c: Ctx, goalId: string, amount: number, o: { from?: string | null; note?: string; date?: Day; key?: string } = {}) {
  const g = goals(c, true).find(x => x.id === goalId) ?? fail('This record no longer exists'); if (!amount) fail('Enter an amount above zero'); if (g.saved + amount < 0) fail('You cannot withdraw more than is saved');
  if (o.from && g.wallet_id && o.from !== g.wallet_id && amount > 0) return saveTx(c, { type: 'savings', amount, wallet_id: o.from, to_wallet_id: g.wallet_id, goal_id: goalId, date: o.date ?? c.today(), description: o.note }, o.key);
  const id = o.key ?? uid(); insert(c.db, 'goal_contributions', { id, profile_id: c.pid, goal_id: goalId, amount_minor: amount, contributed_on: o.date ?? c.today(), note: o.note ?? null, created_at: c.now(), updated_at: c.now() }, 'INSERT OR IGNORE'); return id;
}
export const contributions = (c: Ctx, id: string) => c.db.all("SELECT x.* FROM goal_contributions x LEFT JOIN transactions t ON t.id=x.transaction_id WHERE x.goal_id=? AND (x.transaction_id IS NULL OR t.deleted_at IS NULL) ORDER BY contributed_on DESC,x.created_at DESC", [id]);
export const removeGoal = (c: Ctx, id: string) => c.db.tx(() => { c.db.run('UPDATE transactions SET goal_id=NULL WHERE goal_id=?', [id]); c.db.run('DELETE FROM recurring_transactions WHERE goal_id=?', [id]); c.db.run('DELETE FROM savings_goals WHERE id=? AND profile_id=?', [id, c.pid]); });

// ---------- loans ----------
export interface Loan { id: string; direction: 'lent' | 'borrowed'; kind: string; person: string; phone: string | null; avatar: string | null; principal_minor: number; start_on: Day; due_on: Day | null; interest_rate: string; installments: number; freq: Freq; remind_days: number; notes: string | null; closed: number; outstanding: number; paid: number; interest_paid: number; created_at: number }
export const loans = (c: Ctx) => c.db.all<Loan>("SELECT l.*, l.principal_minor-COALESCE(p.pr,0) outstanding,COALESCE(p.pr,0)+COALESCE(p.it,0) paid,COALESCE(p.it,0) interest_paid FROM loans l LEFT JOIN (SELECT x.loan_id,SUM(x.principal_minor) pr,SUM(x.interest_minor) it FROM loan_payments x JOIN transactions t ON t.id=x.transaction_id WHERE t.deleted_at IS NULL AND t.status='posted' GROUP BY x.loan_id) p ON p.loan_id=l.id WHERE l.profile_id=? AND l.deleted_at IS NULL ORDER BY (l.principal_minor-COALESCE(p.pr,0))<=0,l.due_on IS NULL,l.due_on", [c.pid]);
export const loan = (c: Ctx, id: string) => loans(c).find(l => l.id === id);
/** wallet_id null records a debt that existed before the app: no wallet changes, the other side is opening equity. */
export function saveLoan(c: Ctx, l: Partial<Loan> & { direction: Loan['direction']; person: string; principal_minor: number; start_on: Day }, wallet_id: string | null, key?: string): string {
  if (!l.person.trim()) fail("Enter the person's name"); if (!(l.principal_minor > 0)) fail('Enter an amount above zero'); if (l.due_on && l.due_on < l.start_on) fail('The due date must be after the start date');
  if (!parseRat(l.interest_rate || '0')) fail('Enter a valid interest rate');
  return c.db.tx(() => {
    if (!l.id && key && one(c.db, 'SELECT 1 x FROM loans WHERE id=?', [key])) return key;
    const id = l.id ?? key ?? uid(); const old = l.id ? loan(c, l.id) : undefined;
    if (old && l.principal_minor < old.principal_minor - old.outstanding) fail('The amount cannot be lower than what is already repaid');
    const r = { direction: l.direction, kind: l.kind ?? (l.direction === 'lent' ? 'Friend' : 'Personal loan'), person: l.person.trim(), phone: l.phone ?? null, avatar: l.avatar ?? null, principal_minor: l.principal_minor, start_on: l.start_on, due_on: l.due_on ?? null, interest_rate: l.interest_rate || '0', installments: Math.max(1, l.installments ?? 1), freq: l.freq ?? 'monthly', remind_days: l.remind_days ?? 1, notes: l.notes ?? null, updated_at: c.now() };
    if (old) update(c.db, 'loans', id, r); else insert(c.db, 'loans', { id, profile_id: c.pid, ...r, created_at: c.now() });
    const type = l.direction === 'lent' ? 'lending' : 'borrowing'; const prev = one(c.db, "SELECT id,wallet_id FROM transactions WHERE loan_id=? AND type IN('lending','borrowing') AND deleted_at IS NULL LIMIT 1", [id]);
    if (wallet_id) { const cur = one(c.db, 'SELECT currency FROM wallets WHERE id=?', [wallet_id])?.currency; if (cur !== c.cur) fail('Use a wallet in your main currency'); saveTx(c, { id: prev?.id, type, amount: l.principal_minor, wallet_id, loan_id: id, date: l.start_on, merchant: l.person }); c.db.run('DELETE FROM transactions WHERE id=?', [id + ':open']); }
    else { if (prev) c.db.run('DELETE FROM transactions WHERE id=?', [prev.id]); openingEquity(c, id + ':open', l.direction === 'lent' ? 'receivable' : 'payable', l.direction === 'lent' ? l.principal_minor : -l.principal_minor, l.start_on, { loan_id: id, merchant: l.person }); }
    return id;
  });
}
/** A non-wallet opening position, for example an existing debt or an asset bought before using the app. */
function openingEquity(c: Ctx, id: string, account: string, base: number, on: Day, link: Record<string, any>) {
  c.db.run('DELETE FROM transactions WHERE id=?', [id]); const now = c.now();
  insert(c.db, 'transactions', { id, profile_id: c.pid, type: 'opening', status: 'posted', amount_minor: Math.abs(base), currency: c.cur, base_minor: Math.abs(base), direction: base < 0 ? -1 : 1, occurred_on: on, occurred_time: '00:00', ...link, created_at: now, updated_at: now });
  [[account, base], ['equity', -base]].forEach(([a, b], i) => insert(c.db, 'transaction_entries', { id: `${id}-${i}`, transaction_id: id, profile_id: c.pid, account: a, amount_minor: b, base_minor: b, occurred_on: on }));
}
export function repayLoan(c: Ctx, id: string, principal: number, interest: number, wallet_id: string, date: Day, key?: string, note?: string) {
  const l = loan(c, id) ?? fail('This record no longer exists'); if (principal < 0 || interest < 0 || principal + interest <= 0) fail('Enter an amount above zero'); if (principal > l.outstanding) fail('This is more than the outstanding balance');
  if (one(c.db, 'SELECT currency FROM wallets WHERE id=?', [wallet_id])?.currency !== c.cur) fail('Use a wallet in your main currency');
  return saveTx(c, { type: 'loan_repayment', amount: principal + interest, interest, direction: l.direction === 'borrowed' ? 1 : -1, wallet_id, loan_id: id, date, merchant: l.person, description: note }, key);
}
export const removeLoan = (c: Ctx, id: string) => c.db.tx(() => { const ids = c.db.all('SELECT id FROM transactions WHERE loan_id=? AND deleted_at IS NULL', [id]); for (const x of ids) { c.db.run('DELETE FROM transactions WHERE id=?', [x.id]); } c.db.run('DELETE FROM transactions WHERE loan_id=?', [id]); c.db.run('DELETE FROM recurring_transactions WHERE loan_id=?', [id]); c.db.run('DELETE FROM loans WHERE id=? AND profile_id=?', [id, c.pid]); });
export const FREQ_PER_YEAR: Record<Freq, number> = { daily: 365, weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, halfyearly: 2, yearly: 1, custom: 12 };
export interface Installment { n: number; due: Day; principal: number; interest: number; total: number; balance: number }
/** Reducing-balance schedule in integer minor units. The last instalment absorbs rounding. */
export function amortize(principal: number, annualRate: string, n: number, start: Day, freq: Freq, firstDue?: Day): Installment[] {
  const r = parseRat(annualRate || '0') ?? rat(0n); const per = rat(r.n, r.d * 100n * BigInt(FREQ_PER_YEAR[freq])); const out: Installment[] = []; let bal = principal;
  const flat = r.n === 0n ? splitEqual(principal, n) : null; const emi = flat ? 0 : emiMinor(principal, annualRate, n, FREQ_PER_YEAR[freq]);
  for (let i = 1; i <= n; i++) { const interest = flat ? 0 : Number(rRound(rMul(rat(BigInt(bal)), per))); let p = flat ? flat[i - 1] : Math.min(bal, emi - interest); if (i === n) p = bal; bal -= p; out.push({ n: i, due: firstDue && n === 1 ? firstDue : occurrence(start, freq, i), principal: p, interest, total: p + interest, balance: bal }); }
  return out;
}
/** Equal instalment: P·r·(1+r)^n ÷ ((1+r)^n − 1), evaluated with 30-digit fixed-point integers. */
export function emiMinor(principal: number, annualRate: string, n: number, perYear = 12): number {
  const r = parseRat(annualRate || '0') ?? rat(0n); if (r.n === 0n) return Math.ceil(principal / n); const S = 10n ** 30n; const i = (r.n * S) / (r.d * 100n * BigInt(perYear)); let f = S; for (let k = 0; k < n; k++) f = (f * (S + i)) / S;
  return Number(rRound(rat(BigInt(principal) * i * f, (f - S) * S)));
}
export function loanSchedule(c: Ctx, l: Loan): (Installment & { paid: boolean; overdue: boolean })[] {
  const t = c.today(); let cover = l.principal_minor - l.outstanding;
  return amortize(l.principal_minor, l.interest_rate, l.installments, l.start_on, l.freq, l.due_on ?? undefined).map(x => { const paid = cover >= x.principal && l.outstanding < l.principal_minor; cover = Math.max(0, cover - x.principal); return { ...x, paid: paid || l.outstanding <= 0, overdue: !paid && l.outstanding > 0 && x.due < t }; });
}
export function loanSummary(c: Ctx) {
  const t = c.today(); const s = { lent: 0, borrowed: 0, receivable: 0, payable: 0, overdue: 0, overdueCount: 0, upcoming: [] as { loan: Loan; due: Day; amount: number; overdue: boolean }[] };
  for (const l of loans(c)) { if (l.direction === 'lent') { s.lent += l.principal_minor; s.receivable += l.outstanding; } else { s.borrowed += l.principal_minor; s.payable += l.outstanding; }
    if (l.outstanding <= 0 || (!l.due_on && l.installments === 1)) continue;
    for (const x of loanSchedule(c, l)) if (!x.paid) { if (x.overdue) { s.overdue += x.total; s.overdueCount++; } if (x.overdue || x.due <= addDays(t, 45)) s.upcoming.push({ loan: l, due: x.due, amount: x.total, overdue: x.overdue }); } }
  s.upcoming.sort((a, b) => a.due.localeCompare(b.due)); return s;
}

// ---------- recurring ----------
export interface Recurring { id: string; name: string; type: TxType; amount_minor: number; wallet_id: string; to_wallet_id: string | null; category_id: string | null; goal_id: string | null; loan_id: string | null; start_on: Day; end_on: Day | null; freq: Freq; every_days: number; auto_post: number; remind_days: number; note: string | null; paused: number; cat_icon?: string; cat_color?: string; created_at: number }
export const recurrings = (c: Ctx) => c.db.all<Recurring>('SELECT r.*,k.icon cat_icon,k.color cat_color FROM recurring_transactions r LEFT JOIN categories k ON k.id=r.category_id WHERE r.profile_id=? ORDER BY r.paused,r.name', [c.pid]);
export function saveRecurring(c: Ctx, r: Partial<Recurring> & { name: string; type: TxType; amount_minor: number; wallet_id: string; start_on: Day; freq: Freq }): string {
  if (!r.name.trim()) fail('Enter a name'); if (!(r.amount_minor > 0)) fail('Enter an amount above zero'); if (!r.wallet_id) fail('Choose a wallet'); if (['expense', 'income'].includes(r.type) && !r.category_id) fail('Choose a category'); if (['transfer', 'savings'].includes(r.type) && !r.to_wallet_id) fail('Choose a destination wallet'); if (r.type === 'loan_repayment' && !r.loan_id) fail('Choose a loan'); if (r.end_on && r.end_on < r.start_on) fail('The end date must be after the start date');
  const id = r.id ?? uid(), x = { name: r.name.trim(), type: r.type, amount_minor: r.amount_minor, wallet_id: r.wallet_id, to_wallet_id: r.to_wallet_id ?? null, category_id: r.category_id ?? null, goal_id: r.goal_id ?? null, loan_id: r.loan_id ?? null, start_on: r.start_on, end_on: r.end_on ?? null, freq: r.freq, every_days: Math.max(1, r.every_days ?? 30), auto_post: +(r.auto_post ?? 0), remind_days: r.remind_days ?? 1, note: r.note ?? null, paused: +(r.paused ?? 0), updated_at: c.now() };
  if (r.id) update(c.db, 'recurring_transactions', id, x); else insert(c.db, 'recurring_transactions', { id, profile_id: c.pid, ...x, created_at: c.now() }); return id;
}
export const removeRecurring = (c: Ctx, id: string) => c.db.run('DELETE FROM recurring_transactions WHERE id=? AND profile_id=?', [id, c.pid]);
export interface Due { r: Recurring; due: Day; status: 'due' | 'overdue' | 'upcoming' | 'paid' | 'skipped' | 'snoozed'; snooze_until: Day | null; transaction_id: string | null }
export function dues(c: Ctx, range: Range, open = true): Due[] {
  const t = c.today(); const occ = new Map(c.db.all('SELECT o.* FROM recurring_occurrences o JOIN recurring_transactions r ON r.id=o.recurring_id WHERE r.profile_id=? AND o.due_on BETWEEN ? AND ?', [c.pid, range.from, range.to]).map(o => [o.recurring_id + o.due_on, o])); const out: Due[] = [];
  for (const r of recurrings(c)) { if (r.paused && open) continue; for (const d of occurrencesIn(r.start_on, r.freq, range, r.end_on, r.every_days)) { const o = occ.get(r.id + d); const st = !o || (o.status === 'snoozed' && o.snooze_until <= t) ? (d < t ? 'overdue' : d === t ? 'due' : 'upcoming') : o.status; if (open && (st === 'paid' || st === 'skipped')) continue; out.push({ r, due: d, status: st, snooze_until: o?.snooze_until ?? null, transaction_id: o?.transaction_id ?? null }); } }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.r.name.localeCompare(b.r.name));
}
/** Posts one occurrence. The (schedule, date) primary key means a second attempt can never create a second payment. */
export function payDue(c: Ctx, recurringId: string, due: Day, o: { date?: Day; amount?: number } = {}): string | null {
  return c.db.tx(() => {
    const r = recurrings(c).find(x => x.id === recurringId) ?? fail('This record no longer exists'); const prev = one(c.db, 'SELECT status,transaction_id FROM recurring_occurrences WHERE recurring_id=? AND due_on=?', [r.id, due]);
    if (prev?.status === 'paid') return null;
    const key = `rec:${r.id}:${due}`; if (getTx(c, key)) c.db.run('DELETE FROM transactions WHERE id=?', [key]);
    const amount = o.amount ?? r.amount_minor; const date = o.date ?? due; let id: string;
    if (r.type === 'loan_repayment' && r.loan_id) { const l = loan(c, r.loan_id) ?? fail('This record no longer exists'); const next = loanSchedule(c, l).find(x => !x.paid); const interest = Math.min(next?.interest ?? 0, amount); const p = Math.min(amount - interest, l.outstanding); if (p + interest <= 0) return skipDue(c, r.id, due), null; id = repayLoan(c, l.id, p, interest, r.wallet_id, date, key, r.note ?? undefined); }
    else id = saveTx(c, { type: r.type, amount, wallet_id: r.wallet_id, to_wallet_id: r.to_wallet_id, category_id: r.category_id, goal_id: r.goal_id, date, merchant: r.name, description: r.note, recurring_id: r.id }, key);
    c.db.run("INSERT INTO recurring_occurrences(recurring_id,due_on,status,transaction_id,updated_at) VALUES(?,?,'paid',?,?) ON CONFLICT(recurring_id,due_on) DO UPDATE SET status='paid',transaction_id=excluded.transaction_id,snooze_until=NULL,updated_at=excluded.updated_at", [r.id, due, id, c.now()]); return id;
  });
}
const mark = (c: Ctx, id: string, due: Day, status: string, until: Day | null) => c.db.run("INSERT INTO recurring_occurrences(recurring_id,due_on,status,snooze_until,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(recurring_id,due_on) DO UPDATE SET status=excluded.status,snooze_until=excluded.snooze_until,updated_at=excluded.updated_at WHERE status<>'paid'", [id, due, status, until, c.now()]);
export const skipDue = (c: Ctx, id: string, due: Day) => mark(c, id, due, 'skipped', null);
export const snoozeDue = (c: Ctx, id: string, due: Day, until: Day) => mark(c, id, due, 'snoozed', until);
/** Posts everything that fell due while the app was closed, for schedules the user set to record automatically. Safe to repeat. */
export function catchUp(c: Ctx): { posted: number; failed: { name: string; due: Day; error: string }[] } {
  const t = c.today(); let posted = 0; const failed: { name: string; due: Day; error: string }[] = [];
  for (const r of recurrings(c)) { if (!r.auto_post || r.paused) continue; for (const d of dues(c, { from: r.start_on, to: t }).filter(x => x.r.id === r.id && x.status !== 'snoozed')) { try { if (payDue(c, r.id, d.due)) posted++; } catch (e: any) { failed.push({ name: r.name, due: d.due, error: e.message }); } } }
  return { posted, failed };
}

// ---------- investments ----------
export interface Asset { id: string; name: string; type: string; quantity: string; unit: string | null; purchase_minor: number; purchase_on: Day; maturity_on: Day | null; remind_days: number; notes: string | null; closed: number; value: number; valued_on: Day; created_at: number }
export const assets = (c: Ctx, closed = false) => c.db.all<Asset>(`SELECT i.*,COALESCE(v.value_minor,i.purchase_minor) value,COALESCE(v.valued_on,i.purchase_on) valued_on FROM investments i LEFT JOIN asset_valuations v ON v.investment_id=i.id AND v.valued_on=(SELECT MAX(valued_on) FROM asset_valuations x WHERE x.investment_id=i.id) WHERE i.profile_id=? ${closed ? '' : 'AND i.closed=0'} ORDER BY i.closed,value DESC`, [c.pid]);
export const gainOf = (a: Pick<Asset, 'value' | 'purchase_minor'>) => ({ gain: a.value - a.purchase_minor, pct: percent(a.value - a.purchase_minor, a.purchase_minor) });
export function saveAsset(c: Ctx, a: Partial<Asset> & { name: string; type: string; purchase_minor: number; purchase_on: Day }, wallet_id: string | null, key?: string): string {
  if (!a.name.trim()) fail('Enter a name'); if (!(a.purchase_minor > 0)) fail('Enter an amount above zero'); const q = parseRat(a.quantity || '1'); if (!q || q.n <= 0n) fail('Enter a valid quantity');
  return c.db.tx(() => {
    if (!a.id && key && one(c.db, 'SELECT 1 x FROM investments WHERE id=?', [key])) return key; const id = a.id ?? key ?? uid(); const old = a.id ? one(c.db, 'SELECT * FROM investments WHERE id=?', [a.id]) : undefined;
    const r = { name: a.name.trim(), type: a.type, quantity: a.quantity || '1', unit: a.unit ?? null, purchase_minor: a.purchase_minor, purchase_on: a.purchase_on, maturity_on: a.maturity_on ?? null, remind_days: a.remind_days ?? 3, notes: a.notes ?? null, updated_at: c.now() };
    if (old) { update(c.db, 'investments', id, r); c.db.run('DELETE FROM asset_valuations WHERE investment_id=? AND valued_on=? AND value_minor=?', [id, old.purchase_on, old.purchase_minor]); } else insert(c.db, 'investments', { id, profile_id: c.pid, ...r, created_at: c.now() });
    if (!one(c.db, 'SELECT 1 x FROM asset_valuations WHERE investment_id=? AND valued_on<=?', [id, a.purchase_on])) valueAsset(c, id, a.purchase_minor, a.purchase_on);
    const prev = one(c.db, "SELECT id FROM transactions WHERE investment_id=? AND type='investment' AND direction=1 AND deleted_at IS NULL", [id]);
    if (wallet_id) { if (one(c.db, 'SELECT currency FROM wallets WHERE id=?', [wallet_id])?.currency !== c.cur) fail('Use a wallet in your main currency'); c.db.run('DELETE FROM transactions WHERE id=?', [id + ':open']); saveTx(c, { id: prev?.id, type: 'investment', amount: a.purchase_minor, wallet_id, investment_id: id, date: a.purchase_on, merchant: a.name }); }
    else { if (prev) c.db.run('DELETE FROM transactions WHERE id=?', [prev.id]); openingEquity(c, id + ':open', 'asset', a.purchase_minor, a.purchase_on, { investment_id: id, merchant: a.name }); }
    return id;
  });
}
export const valueAsset = (c: Ctx, id: string, value: number, on: Day) => c.db.run('INSERT INTO asset_valuations(id,profile_id,investment_id,value_minor,valued_on,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(investment_id,valued_on) DO UPDATE SET value_minor=excluded.value_minor,updated_at=excluded.updated_at', [uid(), c.pid, id, value, on, c.now(), c.now()]);
export const valuations = (c: Ctx, id: string) => c.db.all<{ value_minor: number; valued_on: Day }>('SELECT value_minor,valued_on FROM asset_valuations WHERE investment_id=? ORDER BY valued_on', [id]);
export function sellAsset(c: Ctx, id: string, proceeds: number, wallet_id: string, on: Day, key?: string) { const a = assets(c, true).find(x => x.id === id) ?? fail('This record no longer exists'); if (a.closed) fail('This asset is already sold'); return c.db.tx(() => { const t = saveTx(c, { type: 'investment', direction: -1, amount: proceeds, cost: a.purchase_minor, wallet_id, investment_id: id, date: on, merchant: a.name }, key); update(c.db, 'investments', id, { closed: 1, updated_at: c.now() }); return t; }); }
export const removeAsset = (c: Ctx, id: string) => c.db.tx(() => { c.db.run('DELETE FROM transactions WHERE investment_id=?', [id]); c.db.run('DELETE FROM investments WHERE id=? AND profile_id=?', [id, c.pid]); });

// ---------- trips and shared costs ----------
export interface Trip { id: string; name: string; destination: string | null; start_on: Day; end_on: Day; budget_minor: number; currency: string; rate: string; people: string[]; active: number; spent: number }
export const trips = (c: Ctx) => c.db.all("SELECT t.*,COALESCE((SELECT SUM(e.base_minor) FROM transaction_entries e JOIN transactions x ON x.id=e.transaction_id WHERE x.trip_id=t.id AND e.active=1 AND e.account='expense'),0) spent FROM trips t WHERE t.profile_id=? ORDER BY t.active DESC,t.start_on DESC", [c.pid]).map(r => ({ ...r, people: JSON.parse(r.people) }) as Trip);
export function saveTrip(c: Ctx, t: Partial<Trip> & { name: string; start_on: Day; end_on: Day }): string { if (!t.name.trim()) fail('Enter a name'); if (t.end_on < t.start_on) fail('The end date must be after the start date'); const id = t.id ?? uid(); const r = { name: t.name.trim(), destination: t.destination ?? null, start_on: t.start_on, end_on: t.end_on, budget_minor: t.budget_minor ?? 0, currency: t.currency ?? c.cur, rate: t.rate || '1', people: JSON.stringify(t.people ?? []), active: +(t.active ?? 1), updated_at: c.now() }; return c.db.tx(() => { if (t.id) update(c.db, 'trips', id, r); else insert(c.db, 'trips', { id, profile_id: c.pid, ...r, created_at: c.now() }); if (r.currency !== c.cur) setTripRate(c, r.currency, r.rate); return id; }); }
const setTripRate = (c: Ctx, cur: string, rate: string) => { if (!rateFor(c, cur, c.cur)) insert(c.db, 'exchange_rates', { id: uid(), profile_id: c.pid, from_code: cur, to_code: c.cur, rate, created_at: c.now(), updated_at: c.now() }); };
export const removeTrip = (c: Ctx, id: string) => c.db.run('DELETE FROM trips WHERE id=? AND profile_id=?', [id, c.pid]);
export interface Split { id: string; title: string; total_minor: number; mode: string; split_on: Day; transaction_id: string | null; trip_id: string | null; members: { id: string; name: string; share_minor: number; paid_minor: number }[] }
export const splits = (c: Ctx) => c.db.all<Split>('SELECT * FROM splits WHERE profile_id=? ORDER BY split_on DESC,created_at DESC', [c.pid]).map(s => ({ ...s, members: c.db.all('SELECT * FROM split_members WHERE split_id=? ORDER BY rowid', [s.id]) }));
export function saveSplit(c: Ctx, s: { id?: string; title: string; total: number; mode: string; date: Day; trip_id?: string | null; members: { name: string; share: number; paid: number }[] }): string { if (!s.title.trim()) fail('Enter a name'); if (!(s.total > 0)) fail('Enter an amount above zero'); if (s.members.length < 2 || s.members.some(m => !m.name.trim())) fail('Add at least two people'); if (s.members.reduce((a, m) => a + m.share, 0) !== s.total) fail('The shares must add up to the total'); return c.db.tx(() => { const id = s.id ?? uid(); const r = { title: s.title.trim(), total_minor: s.total, mode: s.mode, split_on: s.date, trip_id: s.trip_id ?? null, updated_at: c.now() }; if (s.id) { update(c.db, 'splits', id, r); c.db.run('DELETE FROM split_members WHERE split_id=?', [id]); } else insert(c.db, 'splits', { id, profile_id: c.pid, ...r, created_at: c.now() }); s.members.forEach(m => insert(c.db, 'split_members', { id: uid(), split_id: id, name: m.name.trim(), share_minor: m.share, paid_minor: m.paid })); return id; }); }
export const setMemberPaid = (c: Ctx, id: string, paid: number) => c.db.run('UPDATE split_members SET paid_minor=? WHERE id=?', [paid, id]);
export const removeSplit = (c: Ctx, id: string) => c.db.run('DELETE FROM splits WHERE id=? AND profile_id=?', [id, c.pid]);
export { sysCat };
