import test from 'node:test'; import assert from 'node:assert/strict'; import { bn } from '../src/i18n/bn';
// @ts-ignore plain JavaScript helper
import { collect } from '../tools/keys.mjs';
const SKIP = /( Dollar| Dinar| Taka| Pound| Yuan| Rupee| Rupiah| Yen| Ringgit| Rial| Riyal| Rand| Won| Franc| Baht| Lira)$|^(Euro|Rp |Rs |PocketDay Pro|PocketSerif-SemiBold|Integrity check failed: |Ledger entries do not balance|No profile|Asia\/Dhaka|English|Bangladesh|Excel|Inter|Manrope|Poppins|Bold|Regular|Calibri|Sheet)$/;
const NOT_TEXT = new Set(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Bin', 'Calendar', 'Backup', 'Customize', 'Entry', 'Insights', 'Rates', 'Recurring', 'Scan', 'Splits', 'Trips', 'Main']);
test('every text in the app has Bengali', () => { const miss = (collect() as string[]).filter(k => !bn[k] && !SKIP.test(k) && !NOT_TEXT.has(k)); assert.deepEqual(miss, []); });
test('translations keep every placeholder', () => { for (const [k, v] of Object.entries(bn)) assert.deepEqual([...k.matchAll(/\{\w\}/g)].map(String).sort(), [...v.matchAll(/\{\w\}/g)].map(String).sort(), k); });
