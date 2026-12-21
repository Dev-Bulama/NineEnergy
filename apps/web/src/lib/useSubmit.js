import { useCallback, useState } from 'react';

/**
 * Wrap an async submit: tracks pending state, the top-level error message and per-field
 * errors returned by the API (ApiError.fields).
 */
export function useSubmit(fn) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState({});
  const run = useCallback(
    async (...args) => {
      setPending(true);
      setError(null);
      setFields({});
      try {
        return await fn(...args);
      } catch (e) {
        setError(e);
        setFields(e.fields || {});
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );
  const clearField = (k) => setFields((f) => (f[k] ? { ...f, [k]: undefined } : f));
  return { run, pending, error, fields, setFields, clearField, setError };
}
