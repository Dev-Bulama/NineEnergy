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
// `goOffline` shots load the data first, then lose the connection.
if (window.__PREVIEW__?.goOffline)
  setTimeout(() => {
    window.__PREVIEW__.offline = true;
    listeners.forEach((fn) => fn(state()));
  }, 1200);
export async function fetch() {
  return state();
}
export function useNetInfo() {
  return state();
}
export default { addEventListener, fetch, useNetInfo };
