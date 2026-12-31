import { useCallback, useEffect, useState } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './src/theme';
import { AuthProvider } from './src/auth/AuthProvider';
import AppGate from './src/AppGate';
import Navigation from './src/navigation';
import { getPref, setPref } from './src/lib/prefs';
import { loadServer } from './src/lib/server';
import OfflineBanner from './src/components/OfflineBanner';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      // Don't retry what the server refused; do retry once after a dropped connection.
      retry: (count, err) => count < 1 && (err?.status === 0 || err?.status >= 500),
    },
  },
});

export default function App({ client = queryClient }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState(null);
  useEffect(() => {
    getPref('theme').then((m) => setModeState(m || 'dark'));
  }, []);
  const setMode = useCallback((m) => {
    setModeState(m);
    setPref('theme', m);
  }, []);
  // The server chosen last time (admin › Mobile app server) is set before the first request.
  const [serverReady, setServerReady] = useState(false);
  useEffect(() => {
    loadServer().finally(() => setServerReady(true));
  }, []);
  // A new server means new accounts and data: forget everything and start again.
  const [serverKey, setServerKey] = useState(0);
  const onServerChange = useCallback(() => {
    client.clear();
    setServerKey((k) => k + 1);
  }, [client]);
  const active = mode || (system === 'light' ? 'light' : 'dark');
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={client}>
          <ThemeProvider mode={active} setMode={setMode}>
            <StatusBar barStyle={active === 'dark' ? 'light-content' : 'dark-content'} />
            <OfflineBanner />
            {/* Screens measure their safe area from here, below the offline strip. */}
            <SafeAreaProvider style={{ flex: 1 }}>
              {serverReady && (
                <AppGate key={serverKey} onServerChange={onServerChange}>
                  <AuthProvider>
                    <Navigation />
                  </AuthProvider>
                </AppGate>
              )}
            </SafeAreaProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
