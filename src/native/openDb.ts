import { open } from '@op-engineering/op-sqlite';
import { makeDb, type Db } from '../db/types';
import { Native } from './index';
let raw: ReturnType<typeof open> | null = null;
/** Opens the SQLCipher database with a random 256-bit key that is wrapped by Android Keystore. */
export function openDb(): Db {
  raw = open({ name: 'pocketday.db', encryptionKey: Native.secret('database') });
  const q = raw; const all = (s: string, p: any[]) => (q.executeSync(s, p).rows ?? []) as any[];
  all('PRAGMA foreign_keys=ON', []); all('PRAGMA journal_mode=WAL', []); all('PRAGMA synchronous=NORMAL', []); all('PRAGMA cache_size=-8000', []); all('PRAGMA temp_store=MEMORY', []);
  if (!String(Object.values(all('PRAGMA cipher_version', [])[0] ?? {})[0] ?? '')) throw new Error('Database encryption is not available in this build');
  return makeDb({ all, run: (s, p) => q.executeSync(s, p).rowsAffected ?? 0 });
}
export function destroyDb() { raw?.delete(); raw = null; }
