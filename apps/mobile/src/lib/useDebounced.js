import { useEffect, useState } from 'react';

/** The value, once it has stopped changing for `ms`. Objects are compared by content. */
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  const json = JSON.stringify(value);
  useEffect(() => {
    const t = setTimeout(() => setV(JSON.parse(json)), ms);
    return () => clearTimeout(t);
  }, [json, ms]);
  return v;
}
