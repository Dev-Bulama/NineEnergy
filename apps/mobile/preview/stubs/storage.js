const data = new Map();
export default {
  getItem: async (k) => (data.has(k) ? data.get(k) : (window.__PREVIEW__?.prefs?.[k] ?? null)),
  setItem: async (k, v) => void data.set(k, v),
  removeItem: async (k) => void data.delete(k),
};
