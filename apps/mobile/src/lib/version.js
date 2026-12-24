/** Compare dotted versions: -1, 0 or 1. Missing parts count as 0; non-numbers as 0. */
export function compareVersions(a, b) {
  const pa = String(a || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export const isBelow = (current, min) => Boolean(min) && compareVersions(current, min) < 0;
