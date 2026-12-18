# Database

SQLite, encrypted with SQLCipher. Schema in `src/db/schema.ts`. Every table that holds a person's records has `profile_id`, so profiles never see each other's data.

## Money

- All amounts are **integers in minor units** (paisa for BDT). `৳1,234.50` is stored as `123450`.
- Exchange rates are stored as decimal **text** (up to 8 places) and multiplied as exact fractions, never as binary floating point.
- Each transaction saves the rate used when it was posted, so later rate changes do not rewrite history.

## Double-entry ledger

Every transaction (`transactions`) writes two or more rows in `transaction_entries` that add up to zero. Balances and totals are sums of these rows.

| Account | Meaning |
| --- | --- |
| `wallet` | Money in a wallet (one row per wallet touched, in the wallet's currency and in the main currency) |
| `income`, `expense` | Profit and loss, by category |
| `receivable`, `payable` | Money lent and borrowed |
| `asset` | Investments at cost |
| `equity` | Opening balances and reconciliation adjustments |

Examples:

| Event | Entries |
| --- | --- |
| Expense ৳500 | wallet −500, expense +500 |
| Transfer ৳5,000 from bank to bKash, fee ৳10 | bank −5,010, bKash +5,000, expense (Bank Charges) +10 |
| Lend ৳2,000 | wallet −2,000, receivable +2,000 |
| Loan payment ৳1,020 (interest ৳120) | wallet −1,020, payable +900, expense (Loan Interest) +120 |
| Refund ৳150 | wallet +150, expense −150 (same category, on the refund date) |
| Move ৳5,000 into a savings wallet | wallet −5,000, savings wallet +5,000 |

So transfers, savings moves and loan principal never appear as income or expense. Deleted (recycle bin) and pending transactions keep their entries with `active = 0` and are excluded from every total.

## Tables

| Table | Purpose |
| --- | --- |
| `profiles` | Personal, family, business, travel or student profiles |
| `settings` | Preferences per profile (JSON values) |
| `wallets` | Cash, bank, bKash, Nagad, Rocket, Upay, cards, savings and custom wallets |
| `categories`, `subcategories` | Default and custom categories, archivable |
| `transactions` | One row per transaction, with type, wallet(s), category, merchant, notes, links to loan, goal, investment, recurring schedule, trip, refund |
| `transaction_entries` | Ledger rows (see above) |
| `tags`, `transaction_tags` | Free labels |
| `budgets` | Daily, weekly, monthly, yearly or custom; for all spending, categories, one wallet, an event tag or a trip; alert thresholds; rollover |
| `savings_goals`, `goal_contributions` | Goals and their history. A contribution without a transaction only earmarks money already held |
| `loans`, `loan_payments` | Money lent and borrowed, instalments, principal and interest of each payment |
| `recurring_transactions`, `recurring_occurrences` | Schedules, and one row per paid, skipped or snoozed date. The primary key (schedule, date) makes double posting impossible |
| `investments`, `asset_valuations` | Assets and their value history |
| `receipts` | Encrypted image file name, SHA-256, OCR text, linked transaction or loan |
| `notifications` | In-app notification list, with a unique key so each alert is added once |
| `templates` | Saved transaction templates |
| `trips`, `splits`, `split_members` | Travel mode and shared expenses |
| `exchange_rates` | Rates typed in by the user |
| `backups` | Backup history |

Indexes cover the list (newest first), profit and loss by date and category, wallet balances, and every foreign key used in lookups. Lists are paged (60 rows at a time).

## Migrations

`MIGRATIONS` in `schema.ts` is append-only. Each step runs in one SQL transaction and bumps `PRAGMA user_version`; a failed step leaves the database as it was. Before any upgrade the app saves an encrypted snapshot of the data in private storage.

## Integrity

`checkIntegrity()` runs SQLite's integrity check, foreign key check, confirms every transaction's entries add up to zero, and that entry status matches the transaction. It runs after every restore (before commit) and from Settings → Check my data.
