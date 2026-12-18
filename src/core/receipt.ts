// Turns raw OCR text into suggestions. Nothing here is ever saved without the user's review.
import { asciiDigits, parseMoney } from './money';
import { daysIn, mk, type Day } from './dates';
export interface ReceiptGuess { merchant: string | null; date: Day | null; total: number | null; confidence: { merchant: number; date: number; total: number }; candidates: number[] }
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const AMT = /(?:৳|tk\.?|bdt|\$|€|£|₹)?\s*(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d{1,7})(?![\d/%:-])/gi;
const amounts = (l: string): number[] => [...l.matchAll(AMT)].map(m => parseMoney(m[1])).filter((x): x is number => x !== null && x > 0 && x < 1e11);
const STRONG = /(grand\s*total|net\s*(total|payable|amount)|total\s*(payable|due|amount|bill)|amount\s*(due|payable)|bill\s*total|সর্বমোট|মোট\s*(টাকা|পরিশোধ|মূল্য))/i, WEAK = /(^|\W)(total|t0tal|tota1|মোট)(\W|$)/i, NOT = /(sub\s*-?\s*total|total\s*(item|qty|quantity|discount|saving|vat|tax)|change|cash\s*(paid|received|tendered)|tendered|discount|vat|tax)/i;
export function parseReceipt(text: string, today: Day): ReceiptGuess {
  const lines = asciiDigits(text).split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean); let total: number | null = null, tc = 0; const cands = new Set<number>();
  const look = (re: RegExp, conf: number) => { for (let i = lines.length - 1; i >= 0 && total === null; i--) if (re.test(lines[i]) && !(NOT.test(lines[i]) && !STRONG.test(lines[i]))) { const a = amounts(lines[i].replace(re, ' ')); const b = a.length ? a : lines[i + 1] && !/[a-z]{3}/i.test(lines[i + 1]) ? amounts(lines[i + 1]) : []; if (b.length) { total = b[b.length - 1]; tc = conf; } } };
  look(STRONG, 0.9); look(WEAK, 0.75);
  for (const l of lines) if (!/(phone|tel|mobile|invoice|bin|order|#|\d{2}[:/]\d{2})/i.test(l)) amounts(l).forEach(a => cands.add(a));
  if (total === null) { const d = lines.flatMap(l => /\.\d{2}\b/.test(l) ? amounts(l) : []); if (d.length) { total = Math.max(...d); tc = 0.3; } }
  let date: Day | null = null, dc = 0; const ok = (y: number, m: number, d: number) => { if (y < 100) y += 2000; if (m < 1 || m > 12 || d < 1 || y < 2000 || d > daysIn(y, m)) return null; const s = mk(y, m, d); return s > today ? null : s; };
  for (const l of lines) { let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(l); if (m && (date = ok(+m[1], +m[2], +m[3]))) { dc = 0.9; break; } m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(l); if (m) { date = ok(+m[3], +m[2], +m[1]); dc = +m[1] > 12 ? 0.9 : 0.7; if (!date) { date = ok(+m[3], +m[1], +m[2]); dc = 0.5; } if (date) break; } m = /\b(\d{1,2})[\s-]*([A-Za-z]{3})[a-z]*[\s,.-]*(\d{4}|\d{2})\b/.exec(l); if (m && MON.includes(m[2].toLowerCase()) && (date = ok(+m[3], MON.indexOf(m[2].toLowerCase()) + 1, +m[1]))) { dc = 0.9; break; } m = /\b([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})\b/.exec(l); if (m && MON.includes(m[1].toLowerCase()) && (date = ok(+m[3], MON.indexOf(m[1].toLowerCase()) + 1, +m[2]))) { dc = 0.9; break; } }
  if (!date) dc = 0;
  let merchant: string | null = null, mc = 0; for (let i = 0; i < Math.min(6, lines.length); i++) { const l = lines[i].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, ''); const letters = (l.match(/\p{L}/gu) ?? []).length; if (letters < 3 || letters < l.length * 0.5 || /(receipt|invoice|cash memo|welcome|tel|phone|road|street|date|www|http|vat|bin\b|thank|রসিদ)/i.test(l)) continue; merchant = l.slice(0, 60); mc = i === 0 ? 0.7 : 0.5; break; }
  return { merchant, date, total, confidence: { merchant: mc, date: dc, total: tc }, candidates: [...cands].sort((a, b) => b - a).slice(0, 8) };
}
