import { Outlet, useLocation } from 'react-router-dom';
import Header from '../components/public/Header.jsx';
import Footer from '../components/public/Footer.jsx';
import ChatBubble from '../components/public/ChatBubble.jsx';
import { AnnouncementBar } from '../components/content/Banners.jsx';
import { useBlocks } from '../lib/queries.js';

export default function PublicLayout() {
  const { data: landing } = useBlocks('landing');
  const { pathname } = useLocation();
  const heroStyle = landing?.hero?.style === 'B' ? 'B' : 'A';
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-black"
      >
        Skip to content
      </a>
      <AnnouncementBar />
      <Header heroStyle={heroStyle} />
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
      {pathname !== '/contact' && <ChatBubble />}
    </div>
  );
}
