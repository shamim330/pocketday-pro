import { create } from 'zustand';
import { useMemo } from 'react';
import { AppState } from 'react-native';
import { Native } from '../native';
import { prefs } from '../native/prefs';
import { destroyDb, openDb } from '../native/openDb';
import { checkIntegrity, migrate, MIGRATIONS, schemaVersion } from '../db/schema';
import { type Db, one } from '../db/types';
import { AppError, getSettings, profiles, purgeExpired, setSetting, type Ctx, type Profile, type TxFilter } from '../db/ledger';
import { catchUp, mainBudget, goals, goalInfo } from '../db/planning';
import { balanceAt, totals } from '../db/analytics';
import { planReminders, refreshNotifications, type Msg, type Param } from '../core/insights';
import { backupName, dump, isBackupDue, logBackup } from '../db/backup';
import { formatDay, today, type DateFormat } from '../core/dates';
import { bnDigits, formatMoney, formatPercent, type Grouping } from '../core/money';
import { translate, type Lang } from '../i18n';
import { DEFAULT_HIDDEN, DEFAULT_ORDER } from '../ui/themes';

export interface Settings { theme: string; nightTheme: string | null; font: 'Inter' | 'Manrope' | 'Poppins'; order: string[]; hidden: string[]; hideBalances: boolean; startDay: number; weekStart: number; dateFormat: DateFormat; grouping: Grouping; symbol: string; tz: 'Asia/Dhaka' | 'device'; haptics: boolean; reduceMotion: boolean; notify: boolean; privateNotify: boolean; remindAt: string; widgetsShow: boolean; dismissed: string[]; healthOn: boolean; bnDigits: boolean; defaultWallet?: string }
export const DEFAULTS: Settings = { theme: 'hologram', nightTheme: null, font: 'Inter', order: DEFAULT_ORDER, hidden: DEFAULT_HIDDEN, hideBalances: false, startDay: 1, weekStart: 6, dateFormat: 'DD/MM/YYYY', grouping: 'indian', symbol: '', tz: 'Asia/Dhaka', haptics: true, reduceMotion: false, notify: true, privateNotify: true, remindAt: '09:00', widgetsShow: false, dismissed: [], healthOn: true, bnDigits: true };
export interface LockCfg { kind: 'pin4' | 'pin6' | 'password'; salt: string; hash: string; bio: boolean; after: number }
export interface Toast { text: string; action?: string; onAction?: () => void; bad?: boolean; key: number }
export interface AutoBackup { freq: 'off' | 'daily' | 'weekly' | 'monthly'; tree: string; last: number | null; error?: string }
interface State { phase: 'boot' | 'error' | 'onboarding' | 'locked' | 'ready'; error: string; db: Db | null; pid: string; profile: Profile | null; settings: Settings; lang: Lang; rev: number; toast: Toast | null; secure: boolean; systemDark: boolean; route: string; asking: boolean }
export const useApp = create<State>(() => ({ phase: 'boot', error: '', db: null, pid: '', profile: null, settings: DEFAULTS, lang: prefs.get<Lang>('lang', 'en'), rev: 0, toast: null, secure: prefs.get('secure', true), systemDark: false, route: '', asking: false }));
const set = useApp.setState, get = useApp.getState;

export function ctx(): Ctx { const { db, pid, profile, settings } = get(); if (!db || !profile) throw new Error('No profile'); return { db, pid, cur: profile.currency, cfg: { startDay: settings.startDay, weekStart: settings.weekStart }, today: () => today(settings.tz), now: () => Date.now() }; }
/** Re-reads from the database whenever any record changes. */
export function useData<T>(f: (c: Ctx) => T, deps: unknown[] = []): T { const rev = useApp(s => s.rev), pid = useApp(s => s.pid); return useMemo(() => f(ctx()), [rev, pid, ...deps]); }
export const bump = () => { set(s => ({ rev: s.rev + 1 })); scheduleSync(); };
export function toast(text: string, o: Partial<Toast> = {}) { set({ toast: { text, key: Date.now(), ...o } }); }
export function t(key: string, p?: Record<string, Param>): string { return translate(get().lang, key, p, param); }
export const msg = (m: Msg) => t(m[0], m[1]);
const digitsBn = () => get().lang === 'bn' && get().settings.bnDigits;
export const num = (n: number | string) => (digitsBn() ? bnDigits(String(n)) : String(n));
/** Formats without privacy masking: entry fields, notifications the user chose to show, exports. */
export function moneyRaw(m: number, code?: string, o: { sign?: 'always' | 'never' | 'auto'; decimals?: 'auto' | 'always' | 'never' } = {}) { const s = get().settings; const cur = code ?? get().profile?.currency ?? 'BDT'; return formatMoney(m, cur, { grouping: s.grouping, bn: digitsBn(), symbol: cur === get().profile?.currency && s.symbol ? s.symbol : undefined, ...o }); }
export const HIDDEN = '••••';
export const money = (m: number, code?: string, o?: Parameters<typeof moneyRaw>[2]) => (get().settings.hideBalances ? HIDDEN : moneyRaw(m, code, o));
export const pct = (p: number | null) => formatPercent(p, digitsBn(), t('N/A'));
export const day = (d: string) => formatDay(d, get().settings.dateFormat, digitsBn());
function param(x: Param): string { if (typeof x === 'string') return x; if (typeof x === 'number') return num(x); if ('m' in x) return money(x.m); if ('d' in x) return day(x.d); if ('p' in x) return pct(x.p); return t(x.k); }
/** Runs a change, refreshes every screen and shows plain errors. Returns undefined when it failed. */
export function act<T>(f: (c: Ctx) => T, done?: string, o?: Partial<Toast>): T | undefined { try { const r = f(ctx()); bump(); if (done) toast(t(done), o); return r; } catch (e: any) { toast(e instanceof AppError ? t(e.message) : t('Something went wrong. Nothing was changed.'), { bad: true }); return undefined; } }
export const haptic = (kind: 'tick' | 'ok' | 'warn' = 'tick') => { if (get().settings.haptics) Native.haptic(kind); };

// ---------- start-up, profiles and lock ----------
export function boot() {
  try {
    const db = openDb(); const v = schemaVersion(db);
    if (v > 0 && v < MIGRATIONS.length) { const d = dump(db); Native.saveLocalSnapshot(JSON.stringify(d), '[]').catch(() => undefined); }
    migrate(db); Native.clearTemp(); Native.setSecure(get().secure); set({ db });
    const all = profiles(db); if (!all.length) return set({ phase: 'onboarding' });
    const pid = all.find(p => p.id === prefs.get('pid', ''))?.id ?? all[0].id; select(pid); lockOrOpen(pid);
  } catch (e: any) { set({ phase: 'error', error: String(e?.message ?? e) }); }
}
function select(pid: string) { const db = get().db!; prefs.set('pid', pid); const p = profiles(db).find(x => x.id === pid)!; const s = { ...DEFAULTS, ...getSettings(db, pid) }; s.order = [...s.order.filter(x => DEFAULT_ORDER.includes(x)), ...DEFAULT_ORDER.filter(x => !s.order.includes(x))]; set({ pid, profile: p, settings: s, rev: get().rev + 1 }); }
export const lockOf = (pid: string) => prefs.get<LockCfg | null>('lock:' + pid, null);
export const setLock = (pid: string, l: LockCfg | null) => { l ? prefs.set('lock:' + pid, l) : prefs.del('lock:' + pid); prefs.del('tries:' + pid); set(s => ({ rev: s.rev + 1 })); };
function lockOrOpen(pid: string) { if (lockOf(pid)) set({ phase: 'locked' }); else opened(); }
export function opened() {
  set({ phase: 'ready' }); const c = ctx(); purgeExpired(c); const r = catchUp(c);
  if (r.posted) toast(t('{n} scheduled payments were recorded', { n: r.posted })); if (r.failed.length) toast(t('{n} scheduled payments need your attention', { n: r.failed.length }), { bad: true });
  bump(); const route = Native.takeRoute(); if (route) set({ route }); runAutoBackup().catch(() => undefined);
}
export function switchProfile(pid: string) { select(pid); lockOrOpen(pid); }
export function finishOnboarding(pid: string) { select(pid); opened(); }
export const reloadProfile = () => select(get().pid);
export const lockNow = () => { if (lockOf(get().pid)) set({ phase: 'locked', toast: null }); };
export async function makeLock(kind: LockCfg['kind'], code: string, bio: boolean, after: number): Promise<LockCfg> { const salt = Native.randomHex(16); return { kind, salt, hash: await Native.derive(code, salt), bio, after }; }
/** 0 s for the first four misses, then 30 s doubling up to 15 minutes. Survives a restart. */
export const waitFor = (n: number) => (n < 5 ? 0 : Math.min(900, 30 * 2 ** (n - 5)));
export function retryIn(pid: string): number { const x = prefs.get('tries:' + pid, { n: 0, at: 0 }); const now = Date.now(); if (x.at > now + 1000) return waitFor(x.n); return Math.max(0, Math.ceil(waitFor(x.n) - (now - x.at) / 1000)); }
export async function tryUnlock(pid: string, code: string): Promise<boolean> {
  const l = lockOf(pid); if (!l) return true; if (retryIn(pid) > 0) return false; const x = prefs.get('tries:' + pid, { n: 0, at: 0 }); prefs.set('tries:' + pid, { n: x.n + 1, at: Date.now() });
  const h = await Native.derive(code, l.salt); let d = h.length ^ l.hash.length; for (let i = 0; i < Math.min(h.length, l.hash.length); i++) d |= h.charCodeAt(i) ^ l.hash.charCodeAt(i); if (d === 0) prefs.del('tries:' + pid); return d === 0;
}
let leftAt = 0;
export function watchAppState() { return AppState.addEventListener('change', s => { const st = get(); if (s === 'background') { leftAt = Date.now(); const l = lockOf(st.pid); if (st.phase === 'ready' && l && l.after <= 0 && !busy) lockNow(); if (st.phase === 'ready') sync(); } else if (s === 'active') { const l = lockOf(st.pid); const gone = (Date.now() - leftAt) / 1000; if (st.phase === 'ready' && l && leftAt && !busy && (gone >= l.after || gone < 0)) lockNow(); else if (get().phase === 'ready') { bump(); const r = Native.takeRoute(); if (r) set({ route: r }); } leftAt = 0; } }); }
/** The camera and file picker put the app in the background for a moment. That must not lose a half-finished form. */
let busy = false; let busyAt = 0;
export async function external<T>(f: () => Promise<T>): Promise<T> { busy = true; busyAt = Date.now(); try { return await f(); } finally { const long = Date.now() - busyAt > 5 * 60e3; setTimeout(() => { busy = false; if (long) lockNow(); }, 600); } }
export function saveSettings(p: Partial<Settings>) { const { db, pid, settings } = get(); if (!db) return; db.tx(() => { for (const [k, v] of Object.entries(p)) setSetting(db, pid, k, v); }); set({ settings: { ...settings, ...p } }); bump(); }
export const setLang = (lang: Lang) => { prefs.set('lang', lang); set({ lang, rev: get().rev + 1 }); scheduleSync(); };
export const setSecureScreen = (on: boolean) => { prefs.set('secure', on); Native.setSecure(on); set({ secure: on }); };

// ---------- reminders, widgets ----------
let timer: ReturnType<typeof setTimeout> | undefined; const scheduleSync = () => { if (timer) clearTimeout(timer); timer = setTimeout(sync, 700); };
export function sync() {
  const st = get(); if (!st.db || !st.profile || st.phase !== 'ready') return; try {
    const c = ctx(), s = st.settings; const f = (m: Msg) => translate(st.lang, m[0], m[1], x => (typeof x === 'object' && 'm' in x ? moneyRaw(x.m) : param(x)));
    const fresh = refreshNotifications(c); if (fresh.length) set(z => ({ rev: z.rev + 1 }));
    if (s.notify) fresh.filter(n => n.kind !== 'bill').slice(0, 3).forEach(n => Native.notifyNow(n.id, f(n.title), f(n.body), 'Notifications', s.privateNotify));
    Native.scheduleReminders(JSON.stringify(s.notify ? planReminders(c, 45, s.remindAt).slice(0, 120).map(p => ({ id: `${c.pid}:${p.id}`, at: p.at, title: f(p.title), body: f(p.body), route: p.target })) : []), s.privateNotify);
    const d = c.today(), b = mainBudget(c), g = goals(c)[0]; const show = s.widgetsShow && !s.hideBalances; const L = (k: string) => translate(st.lang, k);
    Native.updateWidgets(JSON.stringify({ show, day: d, balance: show ? moneyRaw(balanceAt(c)) : HIDDEN, today: show ? moneyRaw(totals(c, { from: d, to: d }).expense) : HIDDEN, budget: show ? (b ? moneyRaw(b.remaining) : '—') : HIDDEN, goal: show ? (g ? pct(goalInfo(g, d).pct) : '—') : HIDDEN, goalName: show && g ? g.name : L('Savings'), lBalance: L('Total Balance'), lToday: L("Today's expenses"), lBudget: L('Remaining Budget'), lExpense: L('Add Expense'), lIncome: L('Add Income') }));
  } catch { /* a failed widget refresh must never block the app */ }
}

// ---------- backup ----------
const filesOf = (db: Db) => JSON.stringify(db.all('SELECT DISTINCT file FROM receipts').map(r => r.file));
export async function backupTo(uri: string, name: string, password: string, kind: string) { const db = get().db!; const d = dump(db, { lang: get().lang, secure: get().secure }); const n = d.tables.transactions.length; const bytes = await Native.writeBackup(uri, JSON.stringify(d), filesOf(db), password); logBackup(db, { kind, filename: name, bytes, records: n, receipts: d.files.length }); prefs.set('lastBackup', Date.now()); set(s => ({ rev: s.rev + 1 })); return bytes; }
export const autoBackup = (): AutoBackup => prefs.get<AutoBackup>('auto', { freq: 'off', tree: '', last: null });
/** Runs when the app opens, because the encrypted database is only available then. */
export async function runAutoBackup() { const a = autoBackup(); if (a.freq === 'off' || !a.tree || !isBackupDue(a.freq, a.last, Date.now())) return; const pw = Native.readSecret('backup'); if (!pw) return; try { const n = one(get().db!, "SELECT COUNT(*) n FROM backups WHERE kind='scheduled' AND created_at>?", [Date.now() - 864e5])!.n; const name = backupName(ctx().today(), n); const uri = await Native.createInFolder(a.tree, name, 'application/octet-stream'); await backupTo(uri, name, pw, 'scheduled'); prefs.set('auto', { ...a, last: Date.now(), error: undefined }); } catch (e: any) { prefs.set('auto', { ...a, error: 'failed' }); toast(t('The scheduled backup failed. Check the backup folder.'), { bad: true }); } }
export async function resetEverything() { try { destroyDb(); } catch { /* file may already be gone */ } await Native.wipeFiles(); prefs.clear(); Native.scheduleReminders('[]', true); Native.updateWidgets('{}'); set({ phase: 'boot', db: null, pid: '', profile: null, settings: DEFAULTS, lang: 'en' }); boot(); }
export { checkIntegrity }; export type { TxFilter };
