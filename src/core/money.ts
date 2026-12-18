// Money is always an integer count of minor units (paisa, cents). No binary floating point in ledger maths.
export interface Currency { code: string; symbol: string; name: string; digits: number }
const C = (code: string, symbol: string, name: string, digits = 2): Currency => ({ code, symbol, name, digits });
export const CURRENCIES: Currency[] = [
  C('BDT', '৳', 'Bangladeshi Taka'), C('USD', '$', 'US Dollar'), C('EUR', '€', 'Euro'), C('GBP', '£', 'British Pound'),
  C('INR', '₹', 'Indian Rupee'), C('SAR', 'SR ', 'Saudi Riyal'), C('AED', 'AED ', 'UAE Dirham'), C('MYR', 'RM ', 'Malaysian Ringgit'),
  C('SGD', 'S$', 'Singapore Dollar'), C('QAR', 'QR ', 'Qatari Riyal'), C('KWD', 'KD ', 'Kuwaiti Dinar', 3), C('OMR', 'OMR ', 'Omani Rial', 3),
  C('BHD', 'BD ', 'Bahraini Dinar', 3), C('PKR', 'Rs ', 'Pakistani Rupee'), C('LKR', 'LKR ', 'Sri Lankan Rupee'), C('NPR', 'NPR ', 'Nepalese Rupee'),
  C('CNY', 'CN¥', 'Chinese Yuan'), C('JPY', '¥', 'Japanese Yen', 0), C('KRW', 'KRW ', 'South Korean Won', 0), C('THB', 'THB ', 'Thai Baht'),
  C('IDR', 'Rp ', 'Indonesian Rupiah'), C('AUD', 'A$', 'Australian Dollar'), C('CAD', 'C$', 'Canadian Dollar'), C('CHF', 'CHF ', 'Swiss Franc'),
  C('TRY', 'TL ', 'Turkish Lira'), C('ZAR', 'R ', 'South African Rand'),
];
const byCode = new Map(CURRENCIES.map(c => [c.code, c]));
export const currency = (code: string): Currency => byCode.get(code) ?? CURRENCIES[0];

const BN = '০১২৩৪৫৬৭৮৯';
export const bnDigits = (s: string) => s.replace(/\d/g, d => BN[+d]);
export const asciiDigits = (s: string) => s.replace(/[০-৯]/g, d => String(BN.indexOf(d)));

export type Grouping = 'indian' | 'western';
export function group(intPart: string, g: Grouping): string {
  if (intPart.length <= 3) return intPart;
  if (g === 'western') return intPart.replace(/\B(?=(\d{3})+$)/g, ',');
  return intPart.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',') + ',' + intPart.slice(-3);
}
export interface FormatOptions { grouping?: Grouping; bn?: boolean; symbol?: string | null; sign?: 'auto' | 'always' | 'never'; decimals?: 'auto' | 'always' | 'never' }
export function formatMoney(minor: number, code = 'BDT', o: FormatOptions = {}): string {
  const c = currency(code);
  const n = BigInt(Math.round(minor));
  const abs = n < 0n ? -n : n;
  const p = 10n ** BigInt(c.digits);
  let whole = abs / p;
  const frac = abs % p;
  let dec = '';
  const mode = o.decimals ?? 'auto';
  if (mode === 'never') { if (frac * 2n >= p && c.digits > 0) whole += 1n; }
  else if (c.digits > 0 && (mode === 'always' || frac !== 0n)) dec = '.' + frac.toString().padStart(c.digits, '0');
  const sign = o.sign === 'never' ? '' : n < 0n ? '−' : o.sign === 'always' && n > 0n ? '+' : '';
  const body = group(whole.toString(), o.grouping ?? 'indian') + dec;
  const sym = o.symbol === null ? '' : o.symbol || c.symbol;
  return sign + sym + (o.bn ? bnDigits(body) : body);
}
/** Plain decimal string such as 1234.50 for CSV, spreadsheets and edit fields. */
export function toDecimal(minor: number, code = 'BDT'): string {
  const d = currency(code).digits;
  const n = BigInt(Math.round(minor)); const a = n < 0n ? -n : n; const p = 10n ** BigInt(d);
  return (n < 0n ? '-' : '') + (a / p).toString() + (d ? '.' + (a % p).toString().padStart(d, '0') : '');
}
/** Strict decimal parser. Returns null for anything that is not a plain number. Rounds half up past the minor unit. */
export function parseMoney(input: string, code = 'BDT'): number | null {
  const s = asciiDigits(input).replace(/[,\s]/g, '').replace('−', '-');
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (!m[2] && !m[3])) return null;
  const v = ratToMinor({ n: BigInt((m[2] || '0') + (m[3] || '')), d: 10n ** BigInt((m[3] || '').length) }, code);
  return v === null ? null : m[1] ? -v || 0 : v;
}

// ---- exact rationals ----
export interface Rat { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a || 1n; };
export const rat = (n: bigint, d = 1n): Rat => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; };
export function parseRat(s: string): Rat | null {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(asciiDigits(s).replace(/[,\s]/g, ''));
  if (!m || (!m[2] && !m[3])) return null;
  const r = rat(BigInt((m[2] || '0') + (m[3] || '')), 10n ** BigInt((m[3] || '').length));
  return m[1] ? { n: -r.n, d: r.d } : r;
}
export const rAdd = (a: Rat, b: Rat) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const rSub = (a: Rat, b: Rat) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const rMul = (a: Rat, b: Rat) => rat(a.n * b.n, a.d * b.d);
export const rDiv = (a: Rat, b: Rat) => rat(a.n * b.d, a.d * b.n);
/** Round half away from zero. */
export function rRound(r: Rat): bigint {
  const neg = r.n < 0n; const n = neg ? -r.n : r.n;
  const q = (2n * n + r.d) / (2n * r.d);
  return neg ? -q : q;
}
export const rFloor = (r: Rat): bigint => { const q = r.n / r.d; return r.n < 0n && q * r.d !== r.n ? q - 1n : q; };
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
export function ratToMinor(r: Rat, code = 'BDT'): number | null {
  const v = rRound(rMul(r, rat(10n ** BigInt(currency(code).digits))));
  return v > MAX || v < -MAX ? null : Number(v);
}
/** amount × num ÷ den in integers, rounded half away from zero. */
export const mulDiv = (amount: number, num: number | bigint, den: number | bigint): number =>
  Number(rRound(rat(BigInt(amount) * BigInt(num), BigInt(den))));
export const floorDiv = (a: number, b: number): number => Number(rFloor(rat(BigInt(a), BigInt(b))));

/** Percentage with one decimal place, calculated in integers. null when the base is zero. */
export function percent(part: number, whole: number): number | null {
  if (!whole) return null;
  return Number(rRound(rat(BigInt(part) * 1000n, BigInt(whole)))) / 10;
}
export function formatPercent(p: number | null, bn = false, na = 'N/A'): string {
  if (p === null) return na;
  const s = (Number.isInteger(p) ? String(p) : p.toFixed(1)) + '%';
  return bn ? bnDigits(s) : s;
}

// ---- exchange rates: "1 unit of currency = rate units of base", kept as text with up to 8 decimals ----
export function convert(minor: number, from: string, to: string, rate: string): number | null {
  if (from === to) return minor;
  const r = parseRat(rate);
  if (!r || r.n <= 0n) return null;
  const major = rat(BigInt(minor), 10n ** BigInt(currency(from).digits));
  return ratToMinor(rMul(major, r), to);
}
/** Split so that the parts always add up to the total. */
export function splitEqual(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.trunc(total / n); let rem = total - base * n;
  return Array.from({ length: n }, () => { const x = rem > 0 ? 1 : rem < 0 ? -1 : 0; rem -= x; return base + x; });
}
/** weights are integers (percent × 100). Largest remainder gets the leftover units. */
export function splitWeighted(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map(w => ({ q: Number(BigInt(total) * BigInt(w) / BigInt(sum)), r: Number(BigInt(total) * BigInt(w) % BigInt(sum)) }));
  let left = total - raw.reduce((a, b) => a + b.q, 0);
  const order = raw.map((x, i) => ({ i, r: x.r })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const o of order) { if (left <= 0) break; raw[o.i].q += 1; left -= 1; }
  return raw.map(x => x.q);
}
