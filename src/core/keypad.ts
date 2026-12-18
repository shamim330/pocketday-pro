// Exact calculator used by the amount keypad. Precedence: × ÷ before + −. "a + b%" adds b percent of a, as phone calculators do.
import { rat, rAdd, rSub, rMul, rDiv, parseRat, ratToMinor, type Rat } from './money';
type Tok = { v: Rat; pct: boolean } | string;
function lex(s: string): Tok[] | null {
  const out: Tok[] = [];
  for (let i = 0; i < s.length;) {
    const c = s[i];
    if (c === ' ') { i++; continue; }
    if ('+−-×*÷/'.includes(c)) { out.push(c === '−' ? '-' : c === '×' ? '*' : c === '÷' ? '/' : c); i++; continue; }
    const m = /^\d*\.?\d*/.exec(s.slice(i))!;
    const v = m[0] && m[0] !== '.' ? parseRat(m[0]) : null;
    if (!v) return null;
    i += m[0].length;
    let pct = false;
    while (s[i] === '%') { if (pct) return null; pct = true; i++; }
    out.push({ v, pct });
  }
  return out;
}
const HUNDRED = rat(100n);
/** Returns null when the expression is incomplete, malformed, or divides by zero. */
export function evaluate(expr: string): Rat | null {
  const t = lex(expr);
  if (!t || !t.length) return null;
  const terms: { op: string; v: Rat; barePct: boolean }[] = [];
  let i = 0, op = '+';
  if (t[0] === '-') { op = '-'; i = 1; }
  while (i < t.length) {
    const a = t[i++];
    if (typeof a === 'string' || a === undefined) return null;
    let v = a.pct ? rDiv(a.v, HUNDRED) : a.v; let bare = a.pct;
    while (t[i] === '*' || t[i] === '/') {
      const o = t[i++]; const b = t[i++];
      if (b === undefined || typeof b === 'string') return null;
      const bv = b.pct ? rDiv(b.v, HUNDRED) : b.v;
      if (o === '/' && bv.n === 0n) return null;
      v = o === '*' ? rMul(v, bv) : rDiv(v, bv); bare = false;
    }
    terms.push({ op, v, barePct: bare });
    if (i < t.length) { const o = t[i++]; if (o !== '+' && o !== '-') return null; op = o; if (i >= t.length) return null; }
  }
  let acc = rat(0n);
  terms.forEach((x, k) => {
    const v = x.barePct && k > 0 ? rMul(acc, x.v) : x.v;
    acc = x.op === '+' ? rAdd(acc, v) : rSub(acc, v);
  });
  return acc;
}
export function evaluateMinor(expr: string, code = 'BDT'): number | null {
  const r = evaluate(expr) ?? evaluate(expr.replace(/[+\-−×÷*/.\s]+$/, ''));
  return r ? ratToMinor(r, code) : null;
}
const OPS = '+−×÷';
export function press(expr: string, key: string, digits = 2): string {
  if (key === 'C') return '';
  if (key === '⌫') return expr.slice(0, -1);
  if (expr.length >= 60) return expr;
  const last = expr.slice(-1);
  if (OPS.includes(key)) {
    if (!expr) return '';
    return OPS.includes(last) ? expr.slice(0, -1) + key : last === '.' ? expr.slice(0, -1) + key : expr + key;
  }
  if (key === '%') return /[\d]$/.test(expr) ? expr + '%' : expr;
  if (last === '%') return expr;
  const num = /[\d.]*$/.exec(expr)![0];
  if (key === '.') return digits === 0 || num.includes('.') ? expr : expr + (num ? '.' : '0.');
  // digits, including "00"
  if (num.includes('.') && num.split('.')[1].length + key.length > digits) return expr;
  if (num.replace('.', '').length >= 13) return expr;
  if (num === '0') return key === '00' || key === '0' ? expr : expr.slice(0, -1) + key;
  if (!num && key === '00') return expr + '0';
  return expr + key;
}
