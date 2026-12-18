import { mulDiv, parseRat, rat, rMul, rRound } from './money';
import { emiMinor } from '../db/planning';
const R = (s: string) => parseRat(s || '0') ?? rat(0n);
export const emi = (principal: number, rate: string, months: number) => { const e = emiMinor(principal, rate, months); return { emi: e, total: e * months, interest: e * months - principal }; };
export const simpleInterest = (p: number, rate: string, months: number) => { const r = R(rate); const i = Number(rRound(rMul(rat(BigInt(p) * BigInt(months)), rat(r.n, r.d * 1200n)))); return { interest: i, total: p + i }; };
const S = 10n ** 24n;
/** Compound growth with deposits at the end of each month. `perYear` is how often interest is added. */
export function compound(p: number, rate: string, months: number, perYear = 12, deposit = 0) {
  const r = R(rate); const i = (r.n * S) / (r.d * 100n * BigInt(perYear)); const gap = 12 / perYear; let bal = BigInt(p) * S, acc = 0n;
  for (let m = 1; m <= months; m++) { bal += 0n; if (m % gap === 0) { bal += (bal * i) / S + acc; acc = 0n; } acc += BigInt(deposit) * S; if (gap === 1) { bal += acc; acc = 0n; } }
  const total = Number(rRound(rat(bal + acc, S))); const put = p + deposit * months; return { total, deposited: put, interest: total - put };
}
/** Monthly amount needed to reach a target, with no interest. */
export const savingPlan = (target: number, have: number, months: number) => Math.max(0, Math.ceil((target - have) / Math.max(1, months)));
export const percentOf = (amount: number, pct: string) => { const r = R(pct); return mulDiv(amount, r.n, r.d * 100n); };
export const discount = (price: number, pct: string) => { const off = percentOf(price, pct); return { off, pay: price - off }; };
export const perDay = (total: number, days: number) => Math.floor(total / Math.max(1, days));
