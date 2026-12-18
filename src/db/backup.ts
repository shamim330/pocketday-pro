import { type Db, one, uid } from './types';
import { BACKUP_TABLES, checkIntegrity, SCHEMA_VERSION } from './schema';
export interface BackupData { app: 'PocketDayPro'; format: 1; schema: number; created_at: number; tables: Record<string, any[]>; files: { name: string; sha256: string; bytes: number }[]; prefs?: Record<string, unknown> }
export interface BackupPreview { created_at: number; profiles: string[]; counts: Record<string, number>; files: number; bytes: number }
export function dump(db: Db, prefs?: Record<string, unknown>): BackupData {
  return db.tx(() => { const tables: Record<string, any[]> = {}; for (const t of BACKUP_TABLES) tables[t] = db.all(`SELECT * FROM ${t}`); return { app: 'PocketDayPro', format: 1, schema: SCHEMA_VERSION, created_at: Date.now(), tables, files: [...new Map(tables.receipts.map(r => [r.file, { name: r.file, sha256: r.sha256, bytes: r.bytes }])).values()], prefs }; });
}
export function validate(d: any): BackupData {
  if (!d || d.app !== 'PocketDayPro' || d.format !== 1 || typeof d.tables !== 'object') throw new Error('This is not a PocketDay Pro backup');
  if (d.schema > SCHEMA_VERSION) throw new Error('This backup was made by a newer version of the app'); for (const t of BACKUP_TABLES) if (d.tables[t] !== undefined && !Array.isArray(d.tables[t])) throw new Error('The backup is damaged'); if (!d.tables.profiles?.length) throw new Error('The backup is damaged'); return d;
}
export const preview = (d: BackupData): BackupPreview => ({ created_at: d.created_at, profiles: d.tables.profiles.map(p => p.name), counts: Object.fromEntries(['transactions', 'wallets', 'categories', 'budgets', 'savings_goals', 'loans', 'recurring_transactions', 'receipts'].map(k => [k, (d.tables[k] ?? []).filter(x => k !== 'transactions' || !x.deleted_at).length])), files: d.files.length, bytes: d.files.reduce((a, f) => a + f.bytes, 0) });
const cols = (db: Db, t: string): string[] => db.all(`PRAGMA table_info(${t})`).map(c => c.name);
export interface RestoreResult { added: number; skipped: number; duplicates: number; balances: { profile: string; wallet: number }[] }
/**
 * Runs in one SQL transaction. Integrity is checked before commit, so any failure leaves the current data exactly as it was.
 * replace: everything is swapped. merge: existing ids win, and transactions that match an existing one on day, type, amount, wallet name and merchant are skipped.
 */
export function restore(db: Db, data: BackupData, mode: 'replace' | 'merge'): RestoreResult {
  const d = validate(data); let added = 0, skipped = 0, duplicates = 0;
  return db.tx(() => {
    db.all('PRAGMA defer_foreign_keys=ON');
    if (mode === 'replace') for (const t of [...BACKUP_TABLES].reverse()) db.run(`DELETE FROM ${t}`);
    const fp = new Set<string>(), dead = new Set<string>(); const wn = new Map<string, string>((d.tables.wallets ?? []).map(w => [w.id, w.name])); const sig = (pid: string, x: any, w: string | undefined) => [pid, x.occurred_on, x.occurred_time, x.type, x.amount_minor, w ?? '', x.merchant ?? '', x.description ?? ''].join('\u0001');
    if (mode === 'merge') for (const x of db.all('SELECT t.*,w.name wname FROM transactions t LEFT JOIN wallets w ON w.id=t.wallet_id')) fp.add(sig(x.profile_id, x, x.wname));
    // Children whose parent was skipped as a duplicate must be skipped too.
    const link: Record<string, string> = { transaction_entries: 'transaction_id', transaction_tags: 'transaction_id', goal_contributions: 'transaction_id', loan_payments: 'transaction_id' };
    const skippedParents = new Set<string>();
    for (const t of BACKUP_TABLES) {
      const rows = d.tables[t] ?? []; if (!rows.length) continue; const known = cols(db, t);
      for (const row of rows) {
        if (t === 'transactions' && mode === 'merge') { if (one(db, 'SELECT 1 x FROM transactions WHERE id=?', [row.id])) { skipped++; skippedParents.add(row.id); continue; } if (fp.has(sig(row.profile_id, row, wn.get(row.wallet_id)))) { duplicates++; dead.add(row.id); continue; } }
        const l = link[t]; if (l && (dead.has(row[l]) || skippedParents.has(row[l]))) { skipped++; continue; }
        const r: any = { ...row }; for (const k of ['transaction_id', 'refund_of']) if (r[k] && dead.has(r[k])) r[k] = null;
        const k = Object.keys(r).filter(x => known.includes(x)); const n = db.run(`INSERT OR ${mode === 'merge' ? 'IGNORE' : 'ABORT'} INTO ${t}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, k.map(x => r[x])); if (n) added++; else skipped++;
      }
    }
    if (mode === 'merge') db.run('DELETE FROM split_members WHERE split_id NOT IN(SELECT id FROM splits)');
    const chk = checkIntegrity(db); if (!chk.ok) throw new Error('Integrity check failed: ' + chk.problems.join('; '));
    if (mode === 'replace') for (const t of BACKUP_TABLES) { const n = one(db, `SELECT COUNT(*) n FROM ${t}`)!.n; if (n !== (d.tables[t] ?? []).length) throw new Error(`Record count mismatch in ${t}`); }
    return { added, skipped, duplicates, balances: db.all("SELECT p.name profile,COALESCE(SUM(e.base_minor),0) wallet FROM profiles p LEFT JOIN transaction_entries e ON e.profile_id=p.id AND e.active=1 AND e.account='wallet' GROUP BY p.id") };
  });
}
const p2 = (n: number) => String(n).padStart(2, '0');
export const backupName = (day: string, n = 0) => `PocketDay_Backup_${day.replace(/-/g, '_')}${n ? '_' + p2(n) : ''}.pdbak`;
export const logBackup = (db: Db, b: { kind: string; filename: string; bytes: number; records: number; receipts: number }) => db.run('INSERT INTO backups(id,kind,filename,bytes,records,receipts,created_at) VALUES(?,?,?,?,?,?,?)', [uid(), b.kind, b.filename, b.bytes, b.records, b.receipts, Date.now()]);
export const backupLog = (db: Db) => db.all('SELECT * FROM backups ORDER BY created_at DESC LIMIT 30');
export const isBackupDue = (freq: string, last: number | null, now: number) => freq !== 'off' && (!last || now - last >= ({ daily: 1, weekly: 7, monthly: 30 }[freq] ?? 1) * 864e5 - 36e5);
