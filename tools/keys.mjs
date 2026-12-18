// Lists every English text that can reach t(), so the Bengali dictionary can be checked for gaps.
import { readFileSync, readdirSync } from 'node:fs';
const files = ['App.tsx', ...['src/core', 'src/db', 'src/state', 'src/screens', 'src/ui'].flatMap(d => readdirSync(d).map(f => d + '/' + f))].filter(f => !/iconData|schema/.test(f)); const keys = new Set(); const str = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
const un = s => s.replace(/\\'/g, "'").replace(/\\"/g, '"'); const all = s => { for (const m of s.matchAll(str)) { const k = un(m[1] ?? m[2]); keys.add(k); } };
export function collect() { for (const f of files) { const s = readFileSync(f, 'utf8'); for (const m of s.matchAll(str)) { const k = un(m[1] ?? m[2]); if (/^(?:[A-Z][a-z’']|\{\w\}|\d-digit|I |A |To |No |On |Off|In |EMI)/.test(k) && !/^(SELECT|[A-Z][a-zA-Z]+)$/.test(k) || /^[A-Z][a-z]+$/.test(k)) keys.add(k); } } for (const k of ['optional', 'receipts', 'bills', 'events', 'set aside', 'days', 'gram, share…', 'N/A', 'OK']) keys.add(k); return [...keys]; } void all;
if (process.argv[1]?.endsWith('keys.mjs')) console.log(collect().sort().join('\n'));
