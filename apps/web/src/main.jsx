import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/poppins/latin-800.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/caveat/latin-700.css';
import './index.css';
import { applyInitialTheme } from './lib/theme.js';

applyInitialTheme();
import App from './App.jsx';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from './components/ui/index.js';
import { seedInitialData } from './lib/initialData.js';
import { AuthProvider } from './lib/auth.jsx';
import { ScriptBoundary } from './lib/scripts.jsx';
import { I18nProvider } from './lib/i18n.jsx';
import CookieConsent from './components/CookieConsent.jsx';
import './lib/install.js'; // captures the browser's install prompt as early as possible

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});
seedInitialData(queryClient);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <I18nProvider>
          <AuthProvider>
            <ToastProvider>
              <ScriptBoundary>
                <App />
                <CookieConsent />
              </ScriptBoundary>
            </ToastProvider>
          </AuthProvider>
        </I18nProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

// After a release, a tab opened on the old version may ask for script chunks that no longer
// exist. Reload once to pick up the new version instead of showing a broken page.
window.addEventListener('vite:preloadError', (event) => {
  const key = 'nine.reloadedForUpdate';
  if (sessionStorage.getItem(key)) return;
  sessionStorage.setItem(key, '1');
  event.preventDefault();
  window.location.reload();
});
window.addEventListener('load', () =>
  setTimeout(() => sessionStorage.removeItem('nine.reloadedForUpdate'), 10_000),
);

// Installable app: cache build files and show an offline page (see public/sw.js).
if (import.meta.env.MODE !== 'development' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
