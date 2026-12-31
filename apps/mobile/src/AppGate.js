import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api, onApiEvent } from './api/client';
import { APP_VERSION } from './config';
import { isBelow } from './lib/version';
import { followServerChoice } from './lib/server';
import UpdateRequired from './screens/system/UpdateRequired';
import Maintenance from './screens/system/Maintenance';

/**
 * Before anything else: is this version still allowed, and is the site in maintenance?
 * Reads /bootstrap at launch and when the app returns to the foreground, and also reacts
 * to 426 / 503 MAINTENANCE replies from any request.
 */
export default function AppGate({ children, onServerChange }) {
  const boot = useQuery({
    queryKey: ['bootstrap'],
    queryFn: () => api('/bootstrap', { auth: false }),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const [blocked, setBlocked] = useState(null);

  useEffect(
    () =>
      onApiEvent((e) => {
        if (e.type === 'upgrade') setBlocked({ kind: 'upgrade', minVersion: e.minVersion });
        if (e.type === 'maintenance') setBlocked({ kind: 'maintenance', message: e.message });
      }),
    [],
  );

  // Each fresh /bootstrap: is the admin sending the apps to another server?
  useEffect(() => {
    // A finished switch always restarts the app, even if this screen has moved on meanwhile.
    if (boot.data && onServerChange)
      followServerChoice(boot.data).then((changed) => changed && onServerChange());
  }, [boot.data, onServerChange]);

  const { refetch } = boot;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refetch());
    return () => sub.remove();
  }, [refetch]);

  const retry = useCallback(async () => {
    const r = await refetch();
    if (r.data && !r.data.maintenance) setBlocked(null);
  }, [refetch]);

  const min = boot.data?.minAppVersion?.[Platform.OS];
  if (isBelow(APP_VERSION, min) || blocked?.kind === 'upgrade') {
    return <UpdateRequired minVersion={blocked?.minVersion || min} />;
  }
  if (boot.data?.maintenance || blocked?.kind === 'maintenance') {
    return (
      <Maintenance
        message={boot.data?.maintenanceMessage || blocked?.message}
        onRetry={retry}
        retrying={boot.isFetching}
      />
    );
  }
  return children;
}
