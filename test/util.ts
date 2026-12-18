import { DatabaseSync } from 'node:sqlite';
import { makeDb, type Db } from '../src/db/types';
import { migrate } from '../src/db/schema';
import { createProfile, saveWallet, type Ctx } from '../src/db/ledger';
export function memDb(path = ':memory:'): Db { const d = new DatabaseSync(path); const cache = new Map<string, any>(); const st = (s: string) => { let x = cache.get(s); if (!x) { x = d.prepare(s); if (cache.size < 300) cache.set(s, x); } return x; }; return makeDb({ all: (s, p) => st(s).all(...p), run: (s, p) => Number(st(s).run(...p).changes) }); }
export const TK = (n: number) => Math.round(n * 100);
export function setup(today = '2026-12-17') { const db = memDb(); migrate(db); const pid = createProfile(db, { name: 'Test' }); let day = today, clock = Date.UTC(2026, 11, 17); const c: Ctx & { setDay(d: string): void; tick(ms: number): void } = { db, pid, cur: 'BDT', cfg: { startDay: 1, weekStart: 6 }, today: () => day, now: () => clock++, setDay: d => { day = d; }, tick: ms => { clock += ms; } }; const W = (name: string, type: string, opening = 0, o = {}) => saveWallet(c, { name, type, opening: TK(opening), opening_on: '2026-01-01', ...o }); return { db, c, pid, W, cat: (k: string) => `${pid}:${k}` }; }
