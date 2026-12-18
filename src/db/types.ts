export type Val = string | number | null;
export interface Db {
  all<T = any>(sql: string, params?: Val[]): T[];
  run(sql: string, params?: Val[]): number;
  /** Atomic. Nested calls join the outer transaction. Throws after rolling back. */
  tx<T>(fn: () => T): T;
}
export const one = <T = any>(db: Db, sql: string, p?: Val[]): T | undefined => db.all<T>(sql, p)[0];
let seq = 0;
export function uid(): string {
  const r = () => Math.floor(Math.random() * 0x100000000).toString(36).padStart(7, '0');
  seq = (seq + 1) % 1296;
  return Date.now().toString(36) + seq.toString(36).padStart(2, '0') + r() + r();
}
/** Wraps a raw synchronous driver with nesting-safe transactions. */
export function makeDb(raw: { all(sql: string, p: Val[]): any[]; run(sql: string, p: Val[]): number }): Db {
  let depth = 0;
  return {
    all: (s, p = []) => raw.all(s, p),
    run: (s, p = []) => raw.run(s, p),
    tx(fn) {
      if (depth > 0) return fn();
      raw.run('BEGIN IMMEDIATE', []); depth = 1;
      try { const r = fn(); raw.run('COMMIT', []); return r; }
      catch (e) { try { raw.run('ROLLBACK', []); } catch { /* already rolled back by SQLite */ } throw e; }
      finally { depth = 0; }
    },
  };
}
export function insert(db: Db, table: string, row: Record<string, Val | undefined>, verb = 'INSERT') {
  const k = Object.keys(row).filter(x => row[x] !== undefined);
  return db.run(`${verb} INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`, k.map(x => row[x] as Val));
}
export function update(db: Db, table: string, id: string, row: Record<string, Val | undefined>) {
  const k = Object.keys(row).filter(x => row[x] !== undefined);
  return db.run(`UPDATE ${table} SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, [...k.map(x => row[x] as Val), id]);
}
