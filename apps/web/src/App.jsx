import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import Placeholder from './pages/Placeholder.jsx';
import NotFound from './pages/NotFound.jsx';

// Dev-only pages. `import.meta.env` is replaced at build time, so production builds
// drop this branch (and the chunk) entirely unless VITE_SHOW_DEV_PAGES=true.
const SHOW_DEV_PAGES = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV_PAGES === 'true';
const DevComponents = SHOW_DEV_PAGES ? lazy(() => import('./pages/dev/Components.jsx')) : null;

export default function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="/" element={<Placeholder />} />
        {DevComponents && <Route path="/dev/components" element={<DevComponents />} />}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
