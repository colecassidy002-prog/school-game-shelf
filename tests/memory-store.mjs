// In-memory stand-in for Netlify Blobs, used only by the tests.
export function memoryStores() {
  const all = new Map();
  return (name) => {
    if (!all.has(name)) all.set(name, new Map());
    const m = all.get(name);
    return {
      async get(k, o = {}) { const v = m.get(k); if (!v) return null; return o.type === "json" ? JSON.parse(new TextDecoder().decode(v.data)) : v.data; },
      async setJSON(k, d, o = {}) { m.set(k, { data: new TextEncoder().encode(JSON.stringify(d)).buffer, metadata: o.metadata || {} }); },
      async set(k, d, o = {}) { m.set(k, { data: d, metadata: o.metadata || {} }); },
      async getWithMetadata(k) { const v = m.get(k); return v ? { data: v.data, metadata: v.metadata } : null; },
      async getMetadata(k) { const v = m.get(k); return v ? { metadata: v.metadata } : null; },
      async delete(k) { m.delete(k); },
      async list() { return { blobs: [...m.keys()].map((key) => ({ key })) }; },
    };
  };
}
