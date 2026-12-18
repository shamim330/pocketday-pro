export function createMMKV() { const m = (window.__kv ??= new Map()); return { getString: k => m.get(k), set: (k, v) => m.set(k, v), remove: k => m.delete(k), clearAll: () => m.clear() }; }
