const listeners = new Set();
const state = () => ({
  isConnected: !window.__PREVIEW__?.offline,
  isInternetReachable: !window.__PREVIEW__?.offline,
});
export function addEventListener(fn) {
  listeners.add(fn);
  fn(state());
  return () => listeners.delete(fn);
}
export async function fetch() {
  return state();
}
export function useNetInfo() {
  return state();
}
export default { addEventListener, fetch, useNetInfo };
