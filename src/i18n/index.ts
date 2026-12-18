import { bn } from './bn';
import type { Msg, Param } from '../core/insights';
import { bnDigits } from '../core/money';
export type Lang = 'en' | 'bn';
/** Keys are the English sentences. A test fails when a key used in the app has no Bengali text. */
export function translate(lang: Lang, key: string, p?: Record<string, Param>, f?: (x: Param) => string): string {
  let s = lang === 'bn' ? bn[key] ?? key : key;
  if (p) s = s.replace(/\{(\w+)\}/g, (m, k) => { const v = p[k]; if (v === undefined) return m; return f ? f(v) : String(v); });
  return s;
}
export const number = (lang: Lang, n: number | string) => (lang === 'bn' ? bnDigits(String(n)) : String(n));
export type { Msg, Param };
