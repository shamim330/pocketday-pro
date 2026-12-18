import { type Db, type Val, insert, one, uid, update } from './types';
import { convert, mulDiv } from '../core/money';
import type { Day, PeriodCfg } from '../core/dates';
import { EXPENSE_CATS, INCOME_CATS, WALLET_TYPES } from './defaults';

export interface Ctx { db: Db; pid: string; cur: string; cfg: PeriodCfg; today: () => Day; now: () => number }
export type TxType = 'expense' | 'income' | 'transfer' | 'refund' | 'lending' | 'borrowing' | 'loan_repayment' | 'savings' | 'investment' | 'opening' | 'adjustment';
export const ENTRY_TYPES: TxType[] = ['expense', 'income', 'transfer', 'refund', 'lending', 'borrowing', 'loan_repayment', 'savings', 'investment'];
export const TYPE_LABEL: Record<TxType, string> = { expense: 'Expense', income: 'Income', transfer: 'Transfer', refund: 'Refund', lending: 'Lending', borrowing: 'Borrowing', loan_repayment: 'Loan repayment', savings: 'Savings contribution', investment: 'Investment', opening: 'Opening balance', adjustment: 'Balance adjustment' };

export interface Profile { id: string; name: string; kind: string; avatar: string | null; country: string; currency: string; monthly_income: number | null; salary_day: number | null }
export interface Wallet { id: string; name: string; logo?: string | null; type: string; currency: string; color: string; icon: string; is_default: number; hide_balance: number; archived: number; balance: number; base: number }
export interface Category { id: string; name: string; kind: 'expense' | 'income'; color: string; icon: string; is_system: number; archived: number; sort: number }
export interface Tx {
  id: string; type: TxType; status: 'posted' | 'pending'; amount_minor: number; currency: string; rate: string; base_minor: number; to_amount_minor: number | null; fee_minor: number; interest_minor: number; direction: number;
  wallet_id: string | null; to_wallet_id: string | null; category_id: string | null; subcategory_id: string | null; payment_method: string | null; occurred_on: Day; occurred_time: string; merchant: string | null; description: string | null;
  favorite: number; remind_at: string | null; refund_of: string | null; loan_id: string | null; goal_id: string | null; investment_id: string | null; recurring_id: string | null; trip_id: string | null; deleted_at: number | null; created_at: number; updated_at: number;
}
export interface TxView extends Tx { cat_name: string | null; cat_icon: string | null; cat_color: string | null; sub_name: string | null; wallet_name: string | null; to_wallet_name: string | null; receipts: number; tags: string | null; person: string | null; goal_name: string | null; asset_name: string | null }
export interface TxInput {
  id?: string; type: TxType; amount: number; wallet_id?: string | null; to_wallet_id?: string | null; to_amount?: number | null; fee?: number; interest?: number; direction?: number; category_id?: string | null; subcategory_id?: string | null;
  payment_method?: string | null; date: Day; time?: string; merchant?: string | null; description?: string | null; tags?: string[]; favorite?: boolean; remind_at?: string | null; status?: 'posted' | 'pending';
  refund_of?: string | null; loan_id?: string | null; goal_id?: string | null; investment_id?: string | null; recurring_id?: string | null; trip_id?: string | null; rate?: string; cost?: number;
}
/** Error text is an English key, translated by the screen that shows it. */
export class AppError extends Error {}
const fail = (m: string): never => { throw new AppError(m); };

// ---------- profile setup ----------
export function createProfile(db: Db, p: { name: string; kind?: string; currency?: string; country?: string; avatar?: string | null; monthly_income?: number | null; salary_day?: number | null }, now = Date.now()): string {
  const id = uid(); const t = { created_at: now, updated_at: now };
  db.tx(() => {
    const sort = one(db, 'SELECT COUNT(*) n FROM profiles')!.n;
    insert(db, 'profiles', { id, name: p.name.trim() || 'Me', kind: p.kind ?? 'personal', avatar: p.avatar, country: p.country ?? 'Bangladesh', currency: p.currency ?? 'BDT', monthly_income: p.monthly_income, salary_day: p.salary_day, sort, ...t });
    EXPENSE_CATS.forEach(([k, name, icon, color, subs], i) => {
      insert(db, 'categories', { id: `${id}:${k}`, profile_id: id, name, kind: 'expense', color, icon, is_system: 1, sort: i, ...t });
      subs.forEach((s, j) => insert(db, 'subcategories', { id: `${id}:${k}:${j}`, profile_id: id, category_id: `${id}:${k}`, name: s, ...t }));
    });
    INCOME_CATS.forEach(([k, name, icon, color], i) => insert(db, 'categories', { id: `${id}:${k}`, profile_id: id, name, kind: 'income', color, icon, is_system: 1, sort: 100 + i, ...t }));
  });
  return id;
}
export const sysCat = (c: Ctx, k: string) => `${c.pid}:${k}`;
export const profiles = (db: Db) => db.all<Profile>('SELECT * FROM profiles ORDER BY sort,created_at');
export function getSettings(db: Db, pid: string): Record<string, any> { const o: Record<string, any> = {}; for (const r of db.all('SELECT key,value FROM settings WHERE profile_id=?', [pid])) { try { o[r.key] = JSON.parse(r.value); } catch { /* ignore a damaged preference, the default applies */ } } return o; }
export const setSetting = (db: Db, pid: string, key: string, v: unknown, now = Date.now()) => db.run('INSERT INTO settings(profile_id,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(profile_id,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at', [pid, key, JSON.stringify(v), now]);

// ---------- exchange rates ----------
/** Rate text for 1 unit of `from` in `to`. Looks for the saved pair, then its inverse. */
export function rateFor(c: Ctx, from: string, to: string): string | null {
  if (from === to) return '1';
  const d = one(c.db, 'SELECT rate FROM exchange_rates WHERE profile_id=? AND from_code=? AND to_code=?', [c.pid, from, to]);
  if (d) return d.rate;
  const i = one(c.db, 'SELECT rate FROM exchange_rates WHERE profile_id=? AND from_code=? AND to_code=?', [c.pid, to, from]);
  if (!i) return null;
  const s = mulDiv(100000000, 100000000, BigInt(Math.round(Number(i.rate) * 1e8)));
  return (s / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
}
export function setRate(c: Ctx, from: string, to: string, rate: string) {
  if (!/^\d+(\.\d{1,8})?$/.test(rate) || Number(rate) <= 0) fail('Enter a rate above zero');
  c.db.run('INSERT INTO exchange_rates(id,profile_id,from_code,to_code,rate,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(profile_id,from_code,to_code) DO UPDATE SET rate=excluded.rate,updated_at=excluded.updated_at', [uid(), c.pid, from, to, rate, c.now(), c.now()]);
}

// ---------- wallets ----------
export function wallets(c: Ctx, archived = false): Wallet[] {
  return c.db.all<Wallet>(`SELECT w.*, COALESCE((SELECT SUM(amount_minor) FROM transaction_entries e WHERE e.wallet_id=w.id AND e.active=1),0) balance, COALESCE((SELECT SUM(base_minor) FROM transaction_entries e WHERE e.wallet_id=w.id AND e.active=1),0) base FROM wallets w WHERE w.profile_id=? ${archived ? '' : 'AND w.archived=0'} ORDER BY w.archived,w.sort,w.created_at`, [c.pid]);
}
export const wallet = (c: Ctx, id: string) => wallets(c, true).find(w => w.id === id);
export function saveWallet(c: Ctx, w: { id?: string; name: string; type: string; currency?: string; color?: string; icon?: string; opening?: number; opening_on?: Day; logo?: string | null; hide_balance?: boolean; is_default?: boolean; archived?: boolean }): string {
  if (!w.name.trim()) fail('Enter a wallet name');
  const def = WALLET_TYPES.find(x => x[0] === w.type) ?? WALLET_TYPES[10];
  return c.db.tx(() => {
    const now = c.now(); const old = w.id ? one(c.db, 'SELECT * FROM wallets WHERE id=? AND profile_id=?', [w.id, c.pid]) : undefined;
    const id = w.id ?? uid(); const cur = w.currency ?? old?.currency ?? c.cur;
    const n = one(c.db, 'SELECT COUNT(*) n FROM wallets WHERE profile_id=? AND archived=0', [c.pid])!.n;
    if (old && cur !== old.currency && one(c.db, 'SELECT 1 x FROM transaction_entries WHERE wallet_id=? LIMIT 1', [id])) fail('Currency cannot change after records exist');
    const row = { name: w.name.trim(), logo: w.logo === undefined ? old?.logo ?? null : w.logo, type: w.type, currency: cur, color: w.color ?? def[3], icon: w.icon ?? def[2], hide_balance: w.hide_balance === undefined ? old?.hide_balance ?? 0 : +w.hide_balance, archived: w.archived === undefined ? old?.archived ?? 0 : +w.archived, updated_at: now };
    if (old) update(c.db, 'wallets', id, row); else insert(c.db, 'wallets', { id, profile_id: c.pid, ...row, sort: n, created_at: now });
    if (w.is_default || (!old && n === 0)) { c.db.run('UPDATE wallets SET is_default=0 WHERE profile_id=?', [c.pid]); c.db.run('UPDATE wallets SET is_default=1 WHERE id=?', [id]); }
    if (w.opening !== undefined) {
      const o = one(c.db, "SELECT id,occurred_on FROM transactions WHERE wallet_id=? AND type='opening' AND deleted_at IS NULL", [id]);
      if (o || w.opening !== 0) saveTx(c, { id: o?.id, type: 'opening', amount: Math.abs(w.opening), direction: w.opening < 0 ? -1 : 1, wallet_id: id, date: w.opening_on ?? o?.occurred_on ?? c.today(), time: '00:00' });
    }
    return id;
  });
}
export function archiveWallet(c: Ctx, id: string, archived: boolean) {
  c.db.tx(() => {
    if (archived && one(c.db, 'SELECT COUNT(*) n FROM wallets WHERE profile_id=? AND archived=0', [c.pid])!.n <= 1) fail('Keep at least one active wallet');
    update(c.db, 'wallets', id, { archived: +archived, is_default: archived ? 0 : undefined, updated_at: c.now() });
    if (!one(c.db, 'SELECT 1 x FROM wallets WHERE profile_id=? AND is_default=1', [c.pid])) c.db.run('UPDATE wallets SET is_default=1 WHERE id=(SELECT id FROM wallets WHERE profile_id=? AND archived=0 ORDER BY sort LIMIT 1)', [c.pid]);
  });
}
/** Records the difference between the app and the real balance. It is not income or expense. */
export function reconcile(c: Ctx, walletId: string, actual: number, note?: string): number {
  const w = wallet(c, walletId) ?? fail('Wallet not found'); const diff = actual - w.balance;
  if (diff) saveTx(c, { type: 'adjustment', amount: Math.abs(diff), direction: diff < 0 ? -1 : 1, wallet_id: walletId, date: c.today(), description: note });
  return diff;
}
export const defaultWallet = (c: Ctx) => one<{ id: string }>(c.db, 'SELECT id FROM wallets WHERE profile_id=? AND archived=0 ORDER BY is_default DESC,sort LIMIT 1', [c.pid])?.id ?? null;

// ---------- transactions ----------
interface Leg { account: string; wallet_id?: string | null; category_id?: string | null; amount: number; base: number }
function legs(c: Ctx, t: TxInput, w: any, w2: any, rate: string): { legs: Leg[]; base: number; toAmount: number | null } {
  const toBase = (m: number) => { const v = convert(m, w.currency, c.cur, rate); return v === null ? fail('Add an exchange rate for this currency first') : v; };
  const a = t.amount, b = toBase(a), fee = t.fee ?? 0, fb = fee ? toBase(a + fee) - b : 0, out: Leg[] = []; let toAmount: number | null = null;
  const W = (amount: number, base: number) => out.push({ account: 'wallet', wallet_id: w.id, amount, base });
  const other = (account: string, base: number, category_id?: string | null) => out.push({ account, category_id, amount: base, base });
  const dir = t.direction === -1 ? -1 : 1;
  switch (t.type) {
    case 'expense': W(-a, -b); other('expense', b, t.category_id); break;
    case 'income': W(a, b); other('income', -b, t.category_id); break;
    case 'refund': W(a, b); other('expense', -b, t.category_id); break;
    case 'transfer': case 'savings': {
      if (!w2) fail('Choose a destination wallet');
      if (w2.id === w.id) fail('Choose two different wallets');
      if (w2.currency === w.currency) toAmount = a;
      else toAmount = t.to_amount && t.to_amount > 0 ? t.to_amount : fail('Enter the amount received');
      W(-(a + fee), -(b + fb)); out.push({ account: 'wallet', wallet_id: w2.id, amount: toAmount!, base: b });
      if (fee) other('expense', fb, sysCat(c, 'charges'));
      break;
    }
    case 'lending': W(-a, -b); other('receivable', b); break;
    case 'borrowing': W(a, b); other('payable', -b); break;
    case 'loan_repayment': {
      const i = t.interest ?? 0; if (i > a) fail('Interest cannot exceed the payment');
      const ib = i ? toBase(i) : 0;
      if (dir === 1) { W(-a, -b); other('payable', b - ib); if (ib) other('expense', ib, sysCat(c, 'interest')); } // paying back what I borrowed
      else { W(a, b); other('receivable', -(b - ib)); if (ib) other('income', -ib, sysCat(c, 'profit')); } // receiving what I lent
      break;
    }
    case 'investment': {
      if (dir === 1) { W(-a, -b); other('asset', b); }
      else { const cost = t.cost ?? b; W(a, b); other('asset', -cost); if (b !== cost) b > cost ? other('income', -(b - cost), sysCat(c, 'profit')) : other('expense', cost - b, sysCat(c, 'others')); }
      break;
    }
    case 'opening': case 'adjustment': W(dir * a, dir * b); other('equity', -dir * b); break;
  }
  return { legs: out, base: b, toAmount };
}
export const getTx = (c: Ctx, id: string) => one<Tx>(c.db, 'SELECT * FROM transactions WHERE id=? AND profile_id=?', [id, c.pid]);
/**
 * Creates or replaces a transaction with its balanced ledger entries, atomically.
 * `createId` makes creation idempotent: a double tap, or a retry after an interruption, returns the first record.
 */
export function saveTx(c: Ctx, t: TxInput, createId?: string): string {
  if (!Number.isSafeInteger(t.amount) || t.amount < 0 || (t.amount === 0 && !['opening', 'adjustment'].includes(t.type))) fail('Enter an amount above zero');
  if ((t.fee ?? 0) < 0 || (t.interest ?? 0) < 0) fail('Enter an amount above zero');
  return c.db.tx(() => {
    if (!t.id && createId && one(c.db, 'SELECT 1 x FROM transactions WHERE id=?', [createId])) return createId;
    const old = t.id ? getTx(c, t.id) : undefined; if (t.id && !old) fail('This record no longer exists');
    const W = (id?: string | null) => id ? one(c.db, 'SELECT * FROM wallets WHERE id=? AND profile_id=?', [id, c.pid]) : undefined;
    const w = W(t.wallet_id) ?? fail('Choose a wallet'); const w2 = W(t.to_wallet_id);
    if (['expense', 'income', 'refund'].includes(t.type)) {
      const k = t.type === 'income' ? 'income' : 'expense';
      const cat = t.category_id ? one(c.db, 'SELECT kind FROM categories WHERE id=? AND profile_id=?', [t.category_id, c.pid]) : undefined;
      if (!cat) fail('Choose a category'); if (cat.kind !== k) fail('This category does not match the transaction type');
    }
    if (t.refund_of) {
      const o = getTx(c, t.refund_of) ?? fail('This record no longer exists');
      const done = one(c.db, "SELECT COALESCE(SUM(base_minor),0) s FROM transactions WHERE refund_of=? AND deleted_at IS NULL AND id<>?", [t.refund_of, t.id ?? ''])!.s;
      const rb = convert(t.amount, w.currency, c.cur, t.rate ?? rateFor(c, w.currency, c.cur) ?? '0');
      if (rb !== null && done + rb > o.base_minor) fail('Refunds cannot exceed the original expense');
    }
    const rate = t.rate ?? (old && old.currency === w.currency ? old.rate : rateFor(c, w.currency, c.cur)) ?? fail('Add an exchange rate for this currency first');
    const L = legs(c, t, w, w2, rate); const now = c.now(); const id = t.id ?? createId ?? uid();
    const isCat = ['expense', 'income', 'refund'].includes(t.type); const status = t.status ?? old?.status ?? 'posted';
    const row: Record<string, Val | undefined> = {
      type: t.type, status, amount_minor: t.amount, currency: w.currency, rate, base_minor: L.base, to_amount_minor: L.toAmount, fee_minor: t.fee ?? 0, interest_minor: t.interest ?? 0, direction: t.direction === -1 ? -1 : 1,
      wallet_id: w.id, to_wallet_id: w2 && ['transfer', 'savings'].includes(t.type) ? w2.id : null, category_id: isCat ? t.category_id! : null, subcategory_id: isCat ? t.subcategory_id ?? null : null, payment_method: t.payment_method ?? null,
      occurred_on: t.date, occurred_time: t.time ?? '12:00', merchant: t.merchant?.trim() || null, description: t.description?.trim() || null, favorite: +(t.favorite ?? false), remind_at: t.remind_at ?? null,
      refund_of: t.type === 'refund' ? t.refund_of ?? null : null, loan_id: t.loan_id ?? null, goal_id: t.goal_id ?? null, investment_id: t.investment_id ?? null, recurring_id: t.recurring_id ?? old?.recurring_id ?? null, trip_id: t.trip_id ?? null, updated_at: now,
    };
    if (old) { update(c.db, 'transactions', id, row); c.db.run('DELETE FROM transaction_entries WHERE transaction_id=?', [id]); }
    else insert(c.db, 'transactions', { id, profile_id: c.pid, ...row, created_at: now });
    const active = status === 'posted' && !old?.deleted_at ? 1 : 0; let sum = 0;
    L.legs.forEach((l, i) => { sum += l.base; insert(c.db, 'transaction_entries', { id: `${id}-${i}`, transaction_id: id, profile_id: c.pid, account: l.account, wallet_id: l.wallet_id ?? null, category_id: l.category_id ?? null, amount_minor: l.amount, base_minor: l.base, occurred_on: t.date, active }); });
    if (sum !== 0) throw new Error('Ledger entries do not balance');
    if (t.tags) setTags(c, id, t.tags);
    if (t.type === 'savings' && t.goal_id) { c.db.run('DELETE FROM goal_contributions WHERE transaction_id=?', [id]); insert(c.db, 'goal_contributions', { id: uid(), profile_id: c.pid, goal_id: t.goal_id, transaction_id: id, amount_minor: L.base, contributed_on: t.date, note: t.description, created_at: now, updated_at: now }); }
    if (t.type === 'loan_repayment' && t.loan_id) { c.db.run('DELETE FROM loan_payments WHERE transaction_id=?', [id]); const ib = L.legs.find(l => ['expense', 'income'].includes(l.account)); const i = ib ? Math.abs(ib.base) : 0; insert(c.db, 'loan_payments', { id: uid(), profile_id: c.pid, loan_id: t.loan_id, transaction_id: id, principal_minor: L.base - i, interest_minor: i, paid_on: t.date, created_at: now, updated_at: now }); }
    return id;
  });
}
export function setTags(c: Ctx, txId: string, names: string[]) {
  c.db.run('DELETE FROM transaction_tags WHERE transaction_id=?', [txId]);
  for (const raw of names) { const name = raw.trim().replace(/^#/, ''); if (!name) continue;
    insert(c.db, 'tags', { id: uid(), profile_id: c.pid, name, created_at: c.now(), updated_at: c.now() }, 'INSERT OR IGNORE');
    c.db.run('INSERT OR IGNORE INTO transaction_tags(transaction_id,tag_id) SELECT ?,id FROM tags WHERE profile_id=? AND name=?', [txId, c.pid, name]); }
}
export const tagsOf = (c: Ctx, id: string) => c.db.all<{ name: string }>('SELECT g.name FROM transaction_tags x JOIN tags g ON g.id=x.tag_id WHERE x.transaction_id=? ORDER BY g.name', [id]).map(r => r.name);
export function inputOf(c: Ctx, t: Tx): TxInput { return { type: t.type, amount: t.amount_minor, wallet_id: t.wallet_id, to_wallet_id: t.to_wallet_id, to_amount: t.to_amount_minor, fee: t.fee_minor, interest: t.interest_minor, direction: t.direction, category_id: t.category_id, subcategory_id: t.subcategory_id, payment_method: t.payment_method, date: t.occurred_on, time: t.occurred_time, merchant: t.merchant, description: t.description, tags: tagsOf(c, t.id), favorite: !!t.favorite, loan_id: t.loan_id, goal_id: t.goal_id, trip_id: t.trip_id }; }
export const duplicateTx = (c: Ctx, id: string) => saveTx(c, { ...inputOf(c, getTx(c, id) ?? fail('This record no longer exists')), date: c.today(), favorite: false });

const ph = (n: number) => Array(n).fill('?').join(',');
export function deleteTxs(c: Ctx, ids: string[]) { if (ids.length) c.db.tx(() => { for (let i = 0; i < ids.length; i += 400) { const s = ids.slice(i, i + 400); c.db.run(`UPDATE transactions SET deleted_at=?,updated_at=? WHERE profile_id=? AND deleted_at IS NULL AND id IN(${ph(s.length)})`, [c.now(), c.now(), c.pid, ...s]); c.db.run(`UPDATE transaction_entries SET active=0 WHERE profile_id=? AND transaction_id IN(${ph(s.length)})`, [c.pid, ...s]); } }); }
export function restoreTxs(c: Ctx, ids: string[]) { if (ids.length) c.db.tx(() => { for (let i = 0; i < ids.length; i += 400) { const s = ids.slice(i, i + 400); c.db.run(`UPDATE transactions SET deleted_at=NULL,updated_at=? WHERE profile_id=? AND id IN(${ph(s.length)})`, [c.now(), c.pid, ...s]); c.db.run(`UPDATE transaction_entries SET active=1 WHERE profile_id=? AND transaction_id IN(SELECT id FROM transactions WHERE status='posted' AND id IN(${ph(s.length)}))`, [c.pid, ...s]); } }); }
export const purgeTxs = (c: Ctx, ids: string[]) => c.db.tx(() => ids.forEach(id => c.db.run('DELETE FROM transactions WHERE id=? AND profile_id=? AND deleted_at IS NOT NULL', [id, c.pid])));
export const purgeExpired = (c: Ctx, days = 30) => c.db.run('DELETE FROM transactions WHERE profile_id=? AND deleted_at IS NOT NULL AND deleted_at<?', [c.pid, c.now() - days * 864e5]);
export const setFavorite = (c: Ctx, ids: string[], on: boolean) => c.db.run(`UPDATE transactions SET favorite=?,updated_at=? WHERE profile_id=? AND id IN(${ph(ids.length)})`, [+on, c.now(), c.pid, ...ids]);
/** Changes the category of matching expense, refund or income rows; other types are left alone. Returns the number changed. */
export function bulkCategory(c: Ctx, ids: string[], cat: string): number {
  const kind = one(c.db, 'SELECT kind FROM categories WHERE id=?', [cat])?.kind; const types = kind === 'income' ? "'income'" : "'expense','refund'";
  return c.db.tx(() => { let n = 0; for (const id of ids) { const k = c.db.run(`UPDATE transactions SET category_id=?,subcategory_id=NULL,updated_at=? WHERE id=? AND profile_id=? AND type IN(${types})`, [cat, c.now(), id, c.pid]); if (k) { n++; c.db.run("UPDATE transaction_entries SET category_id=? WHERE transaction_id=? AND account IN('income','expense')", [cat, id]); } } return n; });
}

export interface TxFilter { text?: string; from?: Day; to?: Day; types?: TxType[]; category_ids?: string[]; wallet_id?: string; payment_method?: string; tag?: string; merchant?: string; min?: number; max?: number; favorite?: boolean; loan_id?: string; goal_id?: string; investment_id?: string; trip_id?: string; recurring_id?: string; refund_of?: string; deleted?: boolean; ids?: string[]; pnl?: 'income' | 'expense'; hasReceipt?: boolean }
export type TxSort = 'newest' | 'oldest' | 'highest' | 'lowest';
function where(c: Ctx, f: TxFilter): [string, Val[]] {
  const w = ['t.profile_id=?', f.deleted ? 't.deleted_at IS NOT NULL' : 't.deleted_at IS NULL'], p: Val[] = [c.pid];
  const add = (s: string, ...v: Val[]) => { w.push(s); p.push(...v); };
  if (f.from) add('t.occurred_on>=?', f.from); if (f.to) add('t.occurred_on<=?', f.to);
  if (f.types?.length) add(`t.type IN(${ph(f.types.length)})`, ...f.types);
  if (f.category_ids?.length) add(`EXISTS(SELECT 1 FROM transaction_entries e WHERE e.transaction_id=t.id AND e.category_id IN(${ph(f.category_ids.length)}))`, ...f.category_ids);
  if (f.pnl) add('EXISTS(SELECT 1 FROM transaction_entries e WHERE e.transaction_id=t.id AND e.account=?)', f.pnl);
  if (f.wallet_id) add('(t.wallet_id=? OR t.to_wallet_id=?)', f.wallet_id, f.wallet_id);
  if (f.payment_method) add('t.payment_method=?', f.payment_method); if (f.merchant) add('t.merchant=?', f.merchant);
  if (f.tag) add('EXISTS(SELECT 1 FROM transaction_tags x JOIN tags g ON g.id=x.tag_id WHERE x.transaction_id=t.id AND g.name=?)', f.tag);
  if (f.min != null) add('t.base_minor>=?', f.min); if (f.max != null) add('t.base_minor<=?', f.max);
  if (f.favorite) w.push('t.favorite=1'); if (f.hasReceipt) w.push('EXISTS(SELECT 1 FROM receipts r WHERE r.transaction_id=t.id)');
  for (const k of ['loan_id', 'goal_id', 'investment_id', 'trip_id', 'recurring_id', 'refund_of'] as const) if (f[k]) add(`t.${k}=?`, f[k]!);
  if (f.ids) f.ids.length ? add(`t.id IN(${ph(f.ids.length)})`, ...f.ids) : w.push('0');
  if (f.text?.trim()) {
    const raw = f.text.trim(); const q = '%' + raw.replace(/[\\%_]/g, '\\$&') + '%'; const n = raw.replace(/[৳,\s]/g, ''); const d = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(raw);
    let s = "(t.merchant LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.payment_method LIKE ? ESCAPE '\\' OR t.type LIKE ? ESCAPE '\\' OR t.category_id IN(SELECT id FROM categories WHERE profile_id=? AND name LIKE ? ESCAPE '\\') OR t.wallet_id IN(SELECT id FROM wallets WHERE profile_id=? AND name LIKE ? ESCAPE '\\') OR t.id IN(SELECT x.transaction_id FROM transaction_tags x JOIN tags g ON g.id=x.tag_id WHERE g.profile_id=? AND g.name LIKE ? ESCAPE '\\')";
    const v: Val[] = [q, q, q, q, c.pid, q, c.pid, q, c.pid, q];
    if (/^\d+(\.\d{1,2})?$/.test(n)) { s += ' OR t.amount_minor=?'; v.push(mulDiv(Math.round(Number(n) * 100), 1, 1)); }
    if (d) { s += ' OR t.occurred_on=?'; v.push(`${d[3]}-${d[2]}-${d[1]}`); } else if (/^\d{4}-\d\d(-\d\d)?$/.test(raw)) { s += ' OR t.occurred_on LIKE ?'; v.push(raw + '%'); }
    add(s + ')', ...v);
  }
  return [w.join(' AND '), p];
}
const ORDER: Record<TxSort, string> = { newest: 't.occurred_on DESC,t.occurred_time DESC,t.id DESC', oldest: 't.occurred_on,t.occurred_time,t.id', highest: 't.base_minor DESC,t.id', lowest: 't.base_minor,t.id' };
export function listTx(c: Ctx, f: TxFilter = {}, sort: TxSort = 'newest', limit = 50, offset = 0): TxView[] {
  const [w, p] = where(c, f);
  return c.db.all<TxView>(`SELECT t.*,k.name cat_name,k.icon cat_icon,k.color cat_color,s.name sub_name,a.name wallet_name,b.name to_wallet_name,(SELECT COUNT(*) FROM receipts r WHERE r.transaction_id=t.id) receipts,(SELECT group_concat(g.name,', ') FROM transaction_tags x JOIN tags g ON g.id=x.tag_id WHERE x.transaction_id=t.id) tags,l.person,o.name goal_name,i.name asset_name
   FROM (SELECT t.* FROM transactions t WHERE ${w} ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?) t LEFT JOIN categories k ON k.id=t.category_id LEFT JOIN subcategories s ON s.id=t.subcategory_id LEFT JOIN wallets a ON a.id=t.wallet_id LEFT JOIN wallets b ON b.id=t.to_wallet_id LEFT JOIN loans l ON l.id=t.loan_id LEFT JOIN savings_goals o ON o.id=t.goal_id LEFT JOIN investments i ON i.id=t.investment_id ORDER BY ${ORDER[sort]}`, [...p, limit, offset]);
}
export function countTx(c: Ctx, f: TxFilter = {}): { n: number; income: number; expense: number } {
  const [w, p] = where(c, f);
  const n = one(c.db, `SELECT COUNT(*) n FROM transactions t WHERE ${w}`, p)!.n;
  const s = c.db.all(`SELECT e.account,SUM(e.base_minor) s FROM transactions t JOIN transaction_entries e ON e.transaction_id=t.id AND e.account IN('income','expense') AND e.active=1 WHERE ${w} GROUP BY e.account`, p);
  return { n, income: -(s.find(x => x.account === 'income')?.s ?? 0), expense: s.find(x => x.account === 'expense')?.s ?? 0 };
}
/** Sign for display from the point of view of the user's money: +1 in, −1 out, 0 neutral. */
export const signOf = (t: Pick<Tx, 'type' | 'direction'>): number => t.type === 'expense' || t.type === 'lending' ? -1 : ['income', 'refund', 'borrowing'].includes(t.type) ? 1 : ['transfer', 'savings'].includes(t.type) ? 0 : ['loan_repayment', 'investment'].includes(t.type) ? (t.direction === 1 ? -1 : 1) : t.direction;

// ---------- categories ----------
export const categories = (c: Ctx, kind?: string, archived = false) => c.db.all<Category>(`SELECT * FROM categories WHERE profile_id=? ${kind ? 'AND kind=?' : ''} ${archived ? '' : 'AND archived=0'} ORDER BY archived,sort,name`, kind ? [c.pid, kind] : [c.pid]);
export const subcategories = (c: Ctx, cat: string) => c.db.all<{ id: string; name: string }>('SELECT id,name FROM subcategories WHERE category_id=? AND archived=0 ORDER BY created_at,rowid', [cat]);
export function saveCategory(c: Ctx, k: { id?: string; name: string; kind: string; icon: string; color: string }): string {
  if (!k.name.trim()) fail('Enter a category name'); const id = k.id ?? uid(); const r = { name: k.name.trim(), icon: k.icon, color: k.color, updated_at: c.now() };
  if (one(c.db, 'SELECT 1 x FROM categories WHERE profile_id=? AND kind=? AND name=? COLLATE NOCASE AND id<>?', [c.pid, k.kind, r.name, id])) fail('A category with this name already exists');
  if (k.id) update(c.db, 'categories', id, r); else insert(c.db, 'categories', { id, profile_id: c.pid, kind: k.kind, ...r, sort: 500, created_at: c.now() }); return id;
}
export const archiveCategory = (c: Ctx, id: string, on: boolean) => update(c.db, 'categories', id, { archived: +on, updated_at: c.now() });
export const addSubcategory = (c: Ctx, cat: string, name: string) => { if (!name.trim()) fail('Enter a name'); insert(c.db, 'subcategories', { id: uid(), profile_id: c.pid, category_id: cat, name: name.trim(), created_at: c.now(), updated_at: c.now() }); };
export const removeSubcategory = (c: Ctx, id: string) => update(c.db, 'subcategories', id, { archived: 1, updated_at: c.now() });

// ---------- templates ----------
export const templates = (c: Ctx) => c.db.all<{ id: string; name: string; payload: string }>('SELECT * FROM templates WHERE profile_id=? ORDER BY name', [c.pid]).map(r => ({ id: r.id, name: r.name, input: JSON.parse(r.payload) as TxInput }));
export const saveTemplate = (c: Ctx, name: string, t: TxInput) => insert(c.db, 'templates', { id: uid(), profile_id: c.pid, name: name.trim() || 'Template', payload: JSON.stringify({ ...t, id: undefined }), created_at: c.now(), updated_at: c.now() });
export const removeTemplate = (c: Ctx, id: string) => c.db.run('DELETE FROM templates WHERE id=? AND profile_id=?', [id, c.pid]);
