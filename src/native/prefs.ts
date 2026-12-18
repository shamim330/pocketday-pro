import { createMMKV } from 'react-native-mmkv';
import { Native } from './index';
function store() {
  try { return createMMKV({ id: 'pocketday', encryptionKey: Native.secret('prefs').slice(0, 32), encryptionType: 'AES-256' }); }
  catch { // Without its key the app cannot read anything; boot() then shows the recovery screen instead of crashing here.
    const m = new Map<string, string>(); return { getString: (k: string) => m.get(k), set: (k: string, v: string) => { m.set(k, v); }, remove: (k: string) => m.delete(k), clearAll: () => m.clear() };
  }
}
const kv = store();
/** Small values needed before the database is open: active profile, lock settings, language of the lock screen. */
export const prefs = {
  get<T>(k: string, d: T): T { const s = kv.getString(k); if (s === undefined) return d; try { return JSON.parse(s); } catch { return d; } },
  set(k: string, v: unknown) { kv.set(k, JSON.stringify(v)); }, del(k: string) { kv.remove(k); }, clear() { kv.clearAll(); },
};
