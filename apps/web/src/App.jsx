import { lazy, Suspense } from 'react';
import { Routes, Route } from 'react-router-dom';
import PublicLayout from './layouts/PublicLayout.jsx';
import Landing from './pages/public/Landing.jsx';
import NotFound from './pages/NotFound.jsx';
import {
  RequireAuth,
  RequireVerified,
  GuestOnly,
  FullPageSpinner,
} from './components/auth/guards.jsx';

const Services = lazy(() => import('./pages/public/Services.jsx'));
const ServiceDetail = lazy(() => import('./pages/public/ServiceDetail.jsx'));
const CmsPage = lazy(() => import('./pages/public/CmsPage.jsx'));
const Faqs = lazy(() => import('./pages/public/Faqs.jsx'));
const Contact = lazy(() => import('./pages/public/Contact.jsx'));

const AuthLayout = lazy(() => import('./components/auth/AuthLayout.jsx'));
const Login = lazy(() => import('./pages/auth/Login.jsx'));
const Signup = lazy(() => import('./pages/auth/Signup.jsx'));
const Verify = lazy(() => import('./pages/auth/Verify.jsx'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword.jsx'));

const AppLayout = lazy(() => import('./components/app/AppLayout.jsx'));
const AppHome = lazy(() => import('./pages/app/Home.jsx'));
const Security = lazy(() => import('./pages/app/Security.jsx'));
const Wallet = lazy(() => import('./pages/app/Wallet.jsx'));
const WalletCallback = lazy(() => import('./pages/app/WalletCallback.jsx'));
const AdminHome = lazy(() => import('./pages/admin/AdminHome.jsx'));

// Dev-only pages. `import.meta.env` is replaced at build time, so production builds
// drop this branch (and the chunk) entirely unless VITE_SHOW_DEV_PAGES=true.
const SHOW_DEV_PAGES = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV_PAGES === 'true';
const DevComponents = SHOW_DEV_PAGES ? lazy(() => import('./pages/dev/Components.jsx')) : null;

export default function App() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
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
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route element={<GuestOnly />}>
            <Route path="login" element={<Login />} />
            <Route path="signup" element={<Signup />} />
            <Route path="admin/login" element={<Login variant="admin" />} />
          </Route>
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route element={<RequireAuth />}>
            <Route path="verify" element={<Verify />} />
          </Route>
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<RequireVerified />}>
            <Route path="app" element={<AppLayout />}>
              <Route index element={<AppHome />} />
              <Route path="wallet" element={<Wallet />} />
              <Route path="wallet/callback" element={<WalletCallback />} />
              <Route path="settings/security" element={<Security />} />
            </Route>
          </Route>
        </Route>
        <Route element={<RequireAuth loginPath="/admin/login" />}>
          <Route path="admin" element={<AppLayout />}>
            <Route index element={<AdminHome />} />
          </Route>
        </Route>

        {DevComponents && <Route path="/dev/components" element={<DevComponents />} />}
      </Routes>
    </Suspense>
  );
}
