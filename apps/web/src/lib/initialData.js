/**
 * The server embeds first-render data in <script id="__NINE_DATA__" type="application/json">.
 * Seed TanStack Query with it so public pages paint without extra API round trips.
 * Keys: "blocks:landing" -> ['blocks','landing'], "page:about" -> ['page','about'], etc.
 */
export function seedInitialData(queryClient, doc = document) {
  const el = doc.getElementById('__NINE_DATA__');
  if (!el) return 0;
  let data;
  try {
    data = JSON.parse(el.textContent);
  } catch {
    return 0;
  }
  let n = 0;
  for (const [key, value] of Object.entries(data || {})) {
    queryClient.setQueryData(key.split(':'), value);
    n += 1;
  }
  el.remove();
  return n;
}
