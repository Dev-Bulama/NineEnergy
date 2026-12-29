import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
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
const Careers = lazy(() => import('./pages/public/Careers.jsx'));
const PublicGiftShop = lazy(() => import('./pages/public/GiftShop.jsx'));
const PublicMarketers = lazy(() => import('./pages/public/Marketers.jsx'));
const Reviews = lazy(() => import('./pages/public/Reviews.jsx'));
const Review = lazy(() => import('./pages/app/Review.jsx'));
const AdminReviews = lazy(() => import('./pages/admin/content/Reviews.jsx'));
const CareerDetail = lazy(() => import('./pages/public/CareerDetail.jsx'));
const Blog = lazy(() => import('./pages/public/Blog.jsx'));
const BlogPost = lazy(() => import('./pages/public/BlogPost.jsx'));
const AdminBlog = lazy(() => import('./pages/admin/content/Blog.jsx'));
const AdminBlogEditor = lazy(() => import('./pages/admin/content/BlogEditor.jsx'));
const Withdraw = lazy(() => import('./pages/app/Withdraw.jsx'));
const AdminCareersJobs = lazy(() => import('./pages/admin/content/CareersJobs.jsx'));
const AdminPartners = lazy(() => import('./pages/admin/content/Partners.jsx'));

const AuthLayout = lazy(() => import('./components/auth/AuthLayout.jsx'));
const Login = lazy(() => import('./pages/auth/Login.jsx'));
const Signup = lazy(() => import('./pages/auth/Signup.jsx'));
const Verify = lazy(() => import('./pages/auth/Verify.jsx'));
const ForgotPassword = lazy(() => import('./pages/auth/ForgotPassword.jsx'));
const WelcomeBack = lazy(() => import('./pages/auth/WelcomeBack.jsx'));
const ResetPassword = lazy(() => import('./pages/auth/ResetPassword.jsx'));

const AppLayout = lazy(() => import('./components/app/AppLayout.jsx'));
const AppHome = lazy(() => import('./pages/app/Home.jsx'));
const Security = lazy(() => import('./pages/app/Security.jsx'));
const Wallet = lazy(() => import('./pages/app/Wallet.jsx'));
const WalletCallback = lazy(() => import('./pages/app/WalletCallback.jsx'));
const AppServices = lazy(() => import('./pages/app/Services.jsx'));
const Buy = lazy(() => import('./pages/app/Buy.jsx'));
const Transactions = lazy(() => import('./pages/app/Transactions.jsx'));
const TransactionDetail = lazy(() => import('./pages/app/TransactionDetail.jsx'));
const Notifications = lazy(() => import('./pages/app/Notifications.jsx'));
const Scheduled = lazy(() => import('./pages/app/Scheduled.jsx'));
const Referrals = lazy(() => import('./pages/app/Referrals.jsx'));
const Marketer = lazy(() => import('./pages/app/Marketer.jsx'));
const GiftShop = lazy(() => import('./pages/app/GiftShop.jsx'));
const Stars = lazy(() => import('./pages/app/Stars.jsx'));
const AdminGiftShop = lazy(() => import('./pages/admin/giftshop/GiftShop.jsx'));
const AdminMarketers = lazy(() => import('./pages/admin/marketers/Marketers.jsx'));
const AdminMarketerDetail = lazy(() => import('./pages/admin/marketers/MarketerDetail.jsx'));
const Support = lazy(() => import('./pages/app/Support.jsx'));
const NewTicket = lazy(() =>
  import('./pages/app/Support.jsx').then((m) => ({ default: m.NewTicket })),
);
const TicketThread = lazy(() =>
  import('./pages/app/Support.jsx').then((m) => ({ default: m.TicketThread })),
);
const SettingsLayout = lazy(() => import('./pages/app/settings/SettingsLayout.jsx'));
const Profile = lazy(() => import('./pages/app/settings/Profile.jsx'));
const NotificationPrefs = lazy(() => import('./pages/app/settings/NotificationPrefs.jsx'));
const Beneficiaries = lazy(() => import('./pages/app/settings/Beneficiaries.jsx'));
const Developers = lazy(() => import('./pages/app/settings/Developers.jsx'));
const ApiDocs = lazy(() => import('./pages/public/ApiDocs.jsx'));
const AdminGate = lazy(() => import('./components/admin/AdminGate.jsx'));
const AdminHome = lazy(() => import('./pages/admin/AdminHome.jsx'));
const AdminMessages = lazy(() => import('./pages/admin/messages/Messages.jsx'));
const AdminChatOrders = lazy(() => import('./pages/admin/chat/ChatOrders.jsx'));
const UsersList = lazy(() => import('./pages/admin/users/UsersList.jsx'));
const UserDetail = lazy(() => import('./pages/admin/users/UserDetail.jsx'));
const DeletionRequests = lazy(() => import('./pages/admin/users/DeletionRequests.jsx'));
const TierRequests = lazy(() => import('./pages/admin/users/TierRequests.jsx'));
const UserImport = lazy(() => import('./pages/admin/users/UserImport.jsx'));
const ViewAsUser = lazy(() => import('./pages/admin/users/ViewAsUser.jsx'));
const TransactionsList = lazy(() => import('./pages/admin/transactions/TransactionsList.jsx'));
const AdminTransactionDetail = lazy(
  () => import('./pages/admin/transactions/TransactionDetail.jsx'),
);
const RefundQueue = lazy(() => import('./pages/admin/transactions/RefundQueue.jsx'));
const Wallets = lazy(() => import('./pages/admin/wallet/Wallets.jsx'));
const Promotions = lazy(() => import('./pages/admin/promotions/Promotions.jsx'));
const SupportInbox = lazy(() => import('./pages/admin/support/Inbox.jsx'));
const SupportTicket = lazy(() => import('./pages/admin/support/Ticket.jsx'));
const SupportActivity = lazy(() => import('./pages/admin/support/Activity.jsx'));
const AdminNotifications = lazy(() => import('./pages/admin/notifications/Notifications.jsx'));
const Reports = lazy(() => import('./pages/admin/reports/Reports.jsx'));
const AdminSettingsLayout = lazy(() => import('./pages/admin/settings/SettingsLayout.jsx'));
const GeneralSettings = lazy(() => import('./pages/admin/settings/General.jsx'));
const IntegrationsSettings = lazy(() => import('./pages/admin/settings/Integrations.jsx'));
const AdminManagement = lazy(() => import('./pages/admin/admins/AdminManagement.jsx'));
const ScriptsSettings = lazy(() => import('./pages/admin/settings/Scripts.jsx'));
const ComingSoon = lazy(() => import('./pages/app/ComingSoon.jsx'));
const Bulk = lazy(() => import('./pages/app/Bulk.jsx'));
const BulkBatch = lazy(() => import('./pages/app/BulkBatch.jsx'));
const AdminGasOil = lazy(() => import('./pages/admin/GasOil.jsx'));
const AdminSystem = lazy(() => import('./pages/admin/system/System.jsx'));
const AdminContent = lazy(() => import('./pages/admin/content/Content.jsx'));
const ContentLayout = lazy(() => import('./pages/admin/content/ContentLayout.jsx'));
const SiteText = lazy(() => import('./pages/admin/content/SiteText.jsx'));
const CmsPages = lazy(() => import('./pages/admin/content/CmsPages.jsx'));
const AdminFaqs = lazy(() => import('./pages/admin/content/Faqs.jsx'));
const BannerEditor = lazy(() => import('./pages/admin/content/BannerEditor.jsx'));
const BannerPreview = lazy(() => import('./pages/admin/content/BannerPreview.jsx'));
const VtpassLayout = lazy(() => import('./pages/admin/vtpass/VtpassLayout.jsx'));
const VtpassOverview = lazy(() => import('./pages/admin/vtpass/Overview.jsx'));
const VtpassCatalogue = lazy(() => import('./pages/admin/vtpass/Catalogue.jsx'));
const VtpassImports = lazy(() => import('./pages/admin/vtpass/Imports.jsx'));
const VtpassReconciliation = lazy(() => import('./pages/admin/vtpass/Reconciliation.jsx'));
const VtpassConnection = lazy(() => import('./pages/admin/vtpass/Connection.jsx'));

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
          <Route path="delete-account" element={<CmsPage slug="delete-account" />} />
          <Route path="gold-stars-terms" element={<CmsPage slug="gold-stars-terms" />} />
          <Route path="faqs" element={<Faqs />} />
          <Route path="contact" element={<Contact />} />
          <Route path="careers" element={<Careers />} />
          <Route path="gift-shop" element={<PublicGiftShop />} />
          <Route path="marketers" element={<PublicMarketers />} />
          <Route path="reviews" element={<Reviews />} />
          <Route path="careers/:slug" element={<CareerDetail />} />
          <Route path="blog" element={<Blog />} />
          <Route path="blog/:slug" element={<BlogPost />} />
          <Route path="developers" element={<ApiDocs />} />
          <Route path="*" element={<NotFound />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route element={<GuestOnly />}>
            <Route path="login" element={<Login />} />
            <Route path="signup" element={<Signup />} />
            <Route path="admin/login" element={<Login variant="admin" />} />
          </Route>
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="welcome-back" element={<WelcomeBack />} />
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
              <Route path="withdraw" element={<Withdraw />} />
              <Route path="services" element={<AppServices />} />
              <Route path="buy/:category" element={<Buy />} />
              <Route path="soon/:product" element={<ComingSoon />} />
              <Route path="bulk" element={<Bulk />} />
              <Route path="rewards" element={<Navigate to="/app/gift-shop" replace />} />
              <Route path="bulk/:id" element={<BulkBatch />} />
              <Route path="transactions" element={<Transactions />} />
              <Route path="transactions/:reference" element={<TransactionDetail />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="scheduled" element={<Scheduled />} />
              <Route path="referrals" element={<Referrals />} />
              <Route path="marketer" element={<Marketer />} />
              <Route path="gift-shop" element={<GiftShop />} />
              <Route path="stars" element={<Stars />} />
              <Route path="review" element={<Review />} />
              <Route path="support" element={<Support />} />
              <Route path="support/new" element={<NewTicket />} />
              <Route path="support/:reference" element={<TicketThread />} />
              <Route path="settings" element={<SettingsLayout />}>
                <Route index element={<Navigate to="profile" replace />} />
                <Route path="profile" element={<Profile />} />
                <Route path="security" element={<Security />} />
                <Route
                  path="verification"
                  element={<Navigate to="/app/settings/profile" replace />}
                />
                <Route path="notifications" element={<NotificationPrefs />} />
                <Route path="beneficiaries" element={<Beneficiaries />} />
                <Route path="developers" element={<Developers />} />
              </Route>
            </Route>
          </Route>
        </Route>
        <Route element={<RequireAuth loginPath="/admin/login" />}>
          <Route path="admin" element={<AppLayout variant="admin" />}>
            <Route element={<AdminGate />}>
              <Route index element={<AdminHome />} />
              <Route path="transactions" element={<TransactionsList />} />
              <Route path="transactions/refunds" element={<RefundQueue />} />
              <Route path="transactions/:reference" element={<AdminTransactionDetail />} />
              <Route path="wallet" element={<Wallets />} />
              <Route path="promotions" element={<Promotions />} />
              <Route path="gas-oil" element={<AdminGasOil />} />
              <Route path="support" element={<SupportInbox />} />
              <Route path="support/activity" element={<SupportActivity />} />
              <Route path="support/:reference" element={<SupportTicket />} />
              <Route path="notifications" element={<AdminNotifications />} />
              <Route path="reports" element={<Reports />} />
              <Route path="settings" element={<AdminSettingsLayout />}>
                <Route index element={<GeneralSettings />} />
                <Route path="integrations" element={<IntegrationsSettings />} />
                <Route path="scripts" element={<ScriptsSettings />} />
                <Route path="roles" element={<Navigate to="/admin/admins?tab=roles" replace />} />
              </Route>
              <Route path="system" element={<AdminSystem />} />
              <Route path="messages" element={<AdminMessages />} />
              <Route path="chat-orders" element={<AdminChatOrders />} />
              <Route path="messages/:id" element={<AdminMessages />} />
              <Route path="content" element={<ContentLayout />}>
                <Route index element={<AdminContent />} />
                <Route path="site" element={<SiteText />} />
                <Route path="pages" element={<CmsPages />} />
                <Route path="faqs" element={<AdminFaqs />} />
                <Route path="careers" element={<Navigate to="/admin/careers" replace />} />
                <Route path="reviews" element={<AdminReviews />} />
                <Route path="partners" element={<AdminPartners />} />
              </Route>
              <Route path="careers" element={<AdminCareersJobs />} />
              <Route path="blog" element={<AdminBlog />} />
              <Route path="blog/:id" element={<AdminBlogEditor />} />
              <Route path="admins" element={<AdminManagement />} />
              <Route path="applications" element={<ToApplications />} />
              <Route path="content/new" element={<BannerEditor />} />
              <Route path="content/:id" element={<BannerEditor />} />
              <Route path="marketers" element={<AdminMarketers />} />
              <Route path="gift-shop" element={<AdminGiftShop />} />
              <Route path="marketers/:id" element={<AdminMarketerDetail />} />
              <Route path="users" element={<UsersList />} />
              <Route path="users/kyc" element={<Navigate to="/admin/users" replace />} />
              <Route path="users/deletions" element={<DeletionRequests />} />
              <Route path="users/upgrades" element={<TierRequests />} />
              <Route path="users/import" element={<UserImport />} />
              <Route path="users/:id" element={<UserDetail />} />
              <Route path="users/:id/view-as" element={<ViewAsUser />} />
              <Route path="vtpass" element={<VtpassLayout />}>
                <Route index element={<VtpassOverview />} />
                <Route path="catalogue" element={<VtpassCatalogue />} />
                <Route path="imports" element={<VtpassImports />} />
                <Route path="reconciliation" element={<VtpassReconciliation />} />
                <Route path="settings" element={<VtpassConnection />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Route>

        <Route path="/preview/banner" element={<BannerPreview />} />
        {DevComponents && <Route path="/dev/components" element={<DevComponents />} />}
      </Routes>
    </Suspense>
  );
}

/** Old links (and staff alerts) to /admin/applications open the Applications tab. */
function ToApplications() {
  const params = new URLSearchParams(useLocation().search);
  params.set('tab', 'applications');
  return <Navigate to={`/admin/careers?${params}`} replace />;
}
