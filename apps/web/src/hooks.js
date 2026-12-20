import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_BASE || '/api/v1';

/** Polls GET /health once on mount. Returns 'checking' | 'ok' | 'degraded' | 'offline'. */
export function useApiHealth() {
  const [status, setStatus] = useState('checking');
  useEffect(() => {
    let alive = true;
    fetch(`${API}/health`)
      .then((r) => r.json())
      .then((b) => alive && setStatus(b.status === 'ok' ? 'ok' : 'degraded'))
      .catch(() => alive && setStatus('offline'));
    return () => {
      alive = false;
    };
  }, []);
  return status;
}
