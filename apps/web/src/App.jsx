import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import PublicLayout from './layouts/PublicLayout.jsx';
import Landing from './pages/public/Landing.jsx';
import NotFound from './pages/NotFound.jsx';

const Services = lazy(() => import('./pages/public/Services.jsx'));
const ServiceDetail = lazy(() => import('./pages/public/ServiceDetail.jsx'));
const CmsPage = lazy(() => import('./pages/public/CmsPage.jsx'));
const Faqs = lazy(() => import('./pages/public/Faqs.jsx'));
const Contact = lazy(() => import('./pages/public/Contact.jsx'));
const AuthSoon = lazy(() => import('./pages/public/AuthSoon.jsx'));

// Dev-only pages. `import.meta.env` is replaced at build time, so production builds
// drop this branch (and the chunk) entirely unless VITE_SHOW_DEV_PAGES=true.
const SHOW_DEV_PAGES = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV_PAGES === 'true';
const DevComponents = SHOW_DEV_PAGES ? lazy(() => import('./pages/dev/Components.jsx')) : null;

export default function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Landing />} />
          <Route path="services" element={<Services />} />
          <Route path="services/:slug" element={<ServiceDetail />} />
          <Route path="about" element={<CmsPage slug="about" />} />
          <Route path="terms" element={<CmsPage slug="terms" />} />
          <Route path="privacy" element={<CmsPage slug="privacy" />} />
          <Route path="refund-policy" element={<CmsPage slug="refund-policy" />} />
          <Route path="faqs" element={<Faqs />} />
          <Route path="contact" element={<Contact />} />
          <Route path="login" element={<AuthSoon mode="login" />} />
          <Route path="signup" element={<AuthSoon mode="signup" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        {DevComponents && <Route path="/dev/components" element={<DevComponents />} />}
      </Routes>
    </Suspense>
  );
}
