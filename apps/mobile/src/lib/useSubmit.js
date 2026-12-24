import { useCallback, useRef, useState } from 'react';

/**
 * Run an async action with pending/error state. Errors from the API keep their per-field
 * messages in `fields`, so inputs can show them where they belong.
 */
export function useSubmit(fn) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState({});
  const ref = useRef(fn);
  ref.current = fn;
  const run = useCallback(async (...args) => {
    setPending(true);
    setError(null);
    setFields({});
    try {
      return await ref.current(...args);
    } catch (err) {
      setError(err);
      setFields(err.fields || {});
      return undefined;
    } finally {
      setPending(false);
    }
  }, []);
  const clearField = useCallback(
    (k) => setFields((f) => (f[k] ? { ...f, [k]: undefined } : f)),
    [],
  );
  return {
    run,
    pending,
    error,
    fields,
    setError,
    clearField,
    message: error && !Object.values(fields).some(Boolean) ? error.message : null,
  };
}

/** Turn a zod error into { field: message } (first message per field). */
export function zodFields(err) {
  const out = {};
  for (const i of err.issues || []) {
    const k = i.path[0];
    if (k && !out[k]) out[k] = i.message;
  }
  return out;
}

/** Validate with a shared schema; throws an Error carrying `fields` like an API error. */
export function check(schema, value) {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const e = new Error('Please check the highlighted fields.');
  e.fields = zodFields(r.error);
  throw e;
}
