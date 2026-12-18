import { type Db, one } from './types';
// Every table row that belongs to a person carries profile_id. Order matters: parents first (also used by backup and restore).
const T = 'created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL';
const P = 'profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE';
const V1 = `
CREATE TABLE profiles(id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'personal', avatar TEXT, country TEXT NOT NULL DEFAULT 'Bangladesh', currency TEXT NOT NULL DEFAULT 'BDT', monthly_income INTEGER, salary_day INTEGER, sort INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE settings(${P}, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(profile_id,key));
CREATE TABLE wallets(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, type TEXT NOT NULL, currency TEXT NOT NULL, color TEXT NOT NULL, icon TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, hide_balance INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE categories(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN('expense','income')), color TEXT NOT NULL, icon TEXT NOT NULL, is_system INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE subcategories(id TEXT PRIMARY KEY, ${P}, category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE, name TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE trips(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, destination TEXT, start_on TEXT NOT NULL, end_on TEXT NOT NULL, budget_minor INTEGER NOT NULL DEFAULT 0, currency TEXT NOT NULL, rate TEXT NOT NULL DEFAULT '1', people TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, ${T});
CREATE TABLE savings_goals(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'target', cover TEXT, target_minor INTEGER NOT NULL CHECK(target_minor>0), target_on TEXT, monthly_minor INTEGER NOT NULL DEFAULT 0, wallet_id TEXT REFERENCES wallets(id), is_emergency INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE loans(id TEXT PRIMARY KEY, ${P}, direction TEXT NOT NULL CHECK(direction IN('lent','borrowed')), kind TEXT NOT NULL, person TEXT NOT NULL, phone TEXT, avatar TEXT, principal_minor INTEGER NOT NULL CHECK(principal_minor>0), start_on TEXT NOT NULL, due_on TEXT, interest_rate TEXT NOT NULL DEFAULT '0', installments INTEGER NOT NULL DEFAULT 1, freq TEXT NOT NULL DEFAULT 'monthly', remind_days INTEGER NOT NULL DEFAULT 1, notes TEXT, closed INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER, ${T});
CREATE TABLE investments(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, type TEXT NOT NULL, quantity TEXT NOT NULL DEFAULT '1', unit TEXT, purchase_minor INTEGER NOT NULL, purchase_on TEXT NOT NULL, maturity_on TEXT, remind_days INTEGER NOT NULL DEFAULT 3, notes TEXT, closed INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE asset_valuations(id TEXT PRIMARY KEY, ${P}, investment_id TEXT NOT NULL REFERENCES investments(id) ON DELETE CASCADE, value_minor INTEGER NOT NULL, valued_on TEXT NOT NULL, ${T}, UNIQUE(investment_id,valued_on));
CREATE TABLE recurring_transactions(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, type TEXT NOT NULL, amount_minor INTEGER NOT NULL CHECK(amount_minor>0), wallet_id TEXT NOT NULL REFERENCES wallets(id), to_wallet_id TEXT REFERENCES wallets(id), category_id TEXT REFERENCES categories(id), goal_id TEXT REFERENCES savings_goals(id), loan_id TEXT REFERENCES loans(id), start_on TEXT NOT NULL, end_on TEXT, freq TEXT NOT NULL, every_days INTEGER NOT NULL DEFAULT 30, auto_post INTEGER NOT NULL DEFAULT 0, remind_days INTEGER NOT NULL DEFAULT 1, note TEXT, paused INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE transactions(id TEXT PRIMARY KEY, ${P}, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN('posted','pending')), amount_minor INTEGER NOT NULL CHECK(amount_minor>=0), currency TEXT NOT NULL, rate TEXT NOT NULL DEFAULT '1', base_minor INTEGER NOT NULL, to_amount_minor INTEGER, fee_minor INTEGER NOT NULL DEFAULT 0, interest_minor INTEGER NOT NULL DEFAULT 0, direction INTEGER NOT NULL DEFAULT 1, wallet_id TEXT REFERENCES wallets(id), to_wallet_id TEXT REFERENCES wallets(id), category_id TEXT REFERENCES categories(id), subcategory_id TEXT REFERENCES subcategories(id) ON DELETE SET NULL, payment_method TEXT, occurred_on TEXT NOT NULL, occurred_time TEXT NOT NULL DEFAULT '12:00', merchant TEXT, description TEXT, favorite INTEGER NOT NULL DEFAULT 0, remind_at TEXT, refund_of TEXT REFERENCES transactions(id) ON DELETE SET NULL, loan_id TEXT REFERENCES loans(id), goal_id TEXT REFERENCES savings_goals(id), investment_id TEXT REFERENCES investments(id), recurring_id TEXT REFERENCES recurring_transactions(id) ON DELETE SET NULL, trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL, deleted_at INTEGER, ${T});
CREATE TABLE transaction_entries(id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, profile_id TEXT NOT NULL, account TEXT NOT NULL CHECK(account IN('wallet','income','expense','receivable','payable','asset','equity')), wallet_id TEXT REFERENCES wallets(id), category_id TEXT REFERENCES categories(id), amount_minor INTEGER NOT NULL, base_minor INTEGER NOT NULL, occurred_on TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE tags(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL COLLATE NOCASE, ${T}, UNIQUE(profile_id,name));
CREATE TABLE transaction_tags(transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY(transaction_id,tag_id));
CREATE TABLE budgets(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, period TEXT NOT NULL CHECK(period IN('daily','weekly','monthly','yearly','custom')), scope TEXT NOT NULL CHECK(scope IN('all','category','wallet','event','travel')), category_ids TEXT NOT NULL DEFAULT '[]', wallet_id TEXT REFERENCES wallets(id), tag TEXT, trip_id TEXT REFERENCES trips(id) ON DELETE CASCADE, limit_minor INTEGER NOT NULL CHECK(limit_minor>0), start_on TEXT NOT NULL, end_on TEXT, rollover INTEGER NOT NULL DEFAULT 0, thresholds TEXT NOT NULL DEFAULT '[50,75,90,100]', archived INTEGER NOT NULL DEFAULT 0, ${T});
CREATE TABLE goal_contributions(id TEXT PRIMARY KEY, ${P}, goal_id TEXT NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE, transaction_id TEXT REFERENCES transactions(id) ON DELETE CASCADE, amount_minor INTEGER NOT NULL, contributed_on TEXT NOT NULL, note TEXT, ${T});
CREATE TABLE loan_payments(id TEXT PRIMARY KEY, ${P}, loan_id TEXT NOT NULL REFERENCES loans(id) ON DELETE CASCADE, transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE, principal_minor INTEGER NOT NULL, interest_minor INTEGER NOT NULL DEFAULT 0, paid_on TEXT NOT NULL, ${T});
CREATE TABLE recurring_occurrences(recurring_id TEXT NOT NULL REFERENCES recurring_transactions(id) ON DELETE CASCADE, due_on TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('paid','skipped','snoozed')), snooze_until TEXT, transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(recurring_id,due_on));
CREATE TABLE receipts(id TEXT PRIMARY KEY, ${P}, transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL, loan_id TEXT REFERENCES loans(id) ON DELETE SET NULL, file TEXT NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, ocr_text TEXT, merchant TEXT, total_minor INTEGER, taken_on TEXT NOT NULL, ${T});
CREATE TABLE notifications(id TEXT PRIMARY KEY, ${P}, dedupe TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, params TEXT NOT NULL DEFAULT '{}', target TEXT, read INTEGER NOT NULL DEFAULT 0, ${T}, UNIQUE(profile_id,dedupe));
CREATE TABLE templates(id TEXT PRIMARY KEY, ${P}, name TEXT NOT NULL, payload TEXT NOT NULL, ${T});
CREATE TABLE splits(id TEXT PRIMARY KEY, ${P}, title TEXT NOT NULL, total_minor INTEGER NOT NULL, mode TEXT NOT NULL, split_on TEXT NOT NULL, transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL, trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL, ${T});
CREATE TABLE split_members(id TEXT PRIMARY KEY, split_id TEXT NOT NULL REFERENCES splits(id) ON DELETE CASCADE, name TEXT NOT NULL, share_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0);
CREATE TABLE exchange_rates(id TEXT PRIMARY KEY, ${P}, from_code TEXT NOT NULL, to_code TEXT NOT NULL, rate TEXT NOT NULL, ${T}, UNIQUE(profile_id,from_code,to_code));
CREATE TABLE backups(id TEXT PRIMARY KEY, kind TEXT NOT NULL, filename TEXT NOT NULL, bytes INTEGER NOT NULL, records INTEGER NOT NULL, receipts INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX ix_tx_list ON transactions(profile_id,deleted_at,occurred_on DESC,occurred_time DESC,id);
CREATE INDEX ix_tx_merchant ON transactions(profile_id,merchant,occurred_on);
CREATE INDEX ix_tx_loan ON transactions(loan_id) WHERE loan_id IS NOT NULL;
CREATE INDEX ix_tx_goal ON transactions(goal_id) WHERE goal_id IS NOT NULL;
CREATE INDEX ix_tx_inv ON transactions(investment_id) WHERE investment_id IS NOT NULL;
CREATE INDEX ix_tx_trip ON transactions(trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX ix_tx_refund ON transactions(refund_of) WHERE refund_of IS NOT NULL;
CREATE INDEX ix_tx_recurring ON transactions(recurring_id) WHERE recurring_id IS NOT NULL;
CREATE INDEX ix_en_tx ON transaction_entries(transaction_id);
CREATE INDEX ix_en_pl ON transaction_entries(profile_id,active,account,occurred_on,category_id,base_minor,wallet_id,transaction_id);
CREATE INDEX ix_en_wallet ON transaction_entries(wallet_id,active,occurred_on,amount_minor,base_minor);
CREATE INDEX ix_gc_goal ON goal_contributions(goal_id);
CREATE INDEX ix_gc_tx ON goal_contributions(transaction_id);
CREATE INDEX ix_lp_tx ON loan_payments(transaction_id);
CREATE INDEX ix_lp_loan ON loan_payments(loan_id);
CREATE INDEX ix_rc_tx ON receipts(transaction_id);
CREATE INDEX ix_tt_tag ON transaction_tags(tag_id);
`;
/** Append only. Each entry upgrades from version i to i + 1 and runs inside one transaction. */
const V2 = `ALTER TABLE wallets ADD COLUMN logo TEXT;`;
export const MIGRATIONS: string[] = [V1, V2];
export const SCHEMA_VERSION = MIGRATIONS.length;
export const BACKUP_TABLES = ['profiles', 'settings', 'wallets', 'categories', 'subcategories', 'trips', 'savings_goals', 'loans', 'investments', 'asset_valuations', 'recurring_transactions', 'transactions', 'transaction_entries', 'tags', 'transaction_tags', 'budgets', 'goal_contributions', 'loan_payments', 'recurring_occurrences', 'receipts', 'notifications', 'templates', 'splits', 'split_members', 'exchange_rates'] as const;

export const schemaVersion = (db: Db): number => Number(Object.values(one(db, 'PRAGMA user_version') ?? { v: 0 })[0]);
export function migrate(db: Db, list: string[] = MIGRATIONS): { from: number; to: number } {
  db.all('PRAGMA foreign_keys=ON');
  const from = schemaVersion(db);
  if (from > list.length) throw new Error('This data was created by a newer version of PocketDay Pro.');
  for (let v = from; v < list.length; v++) db.tx(() => {
    for (const s of list[v].split(';\n')) if (s.trim()) db.run(s.trim().replace(/;$/, ''));
    db.run(`PRAGMA user_version=${v + 1}`);
  });
  return { from, to: list.length };
}
export interface Integrity { ok: boolean; problems: string[] }
export function checkIntegrity(db: Db): Integrity {
  const problems: string[] = [];
  const q = Object.values(one(db, 'PRAGMA integrity_check') ?? { r: 'no result' })[0];
  if (q !== 'ok') problems.push('SQLite: ' + q);
  const fk = db.all('PRAGMA foreign_key_check').length; if (fk) problems.push(`${fk} broken links between records`);
  const un = db.all('SELECT transaction_id FROM transaction_entries GROUP BY transaction_id HAVING SUM(base_minor)<>0').length; if (un) problems.push(`${un} unbalanced transactions`);
  const ac = one(db, "SELECT COUNT(*) n FROM transaction_entries e JOIN transactions t ON t.id=e.transaction_id WHERE e.active<>(CASE WHEN t.deleted_at IS NULL AND t.status='posted' THEN 1 ELSE 0 END)")!.n; if (ac) problems.push(`${ac} entries with the wrong status`);
  return { ok: !problems.length, problems };
}
