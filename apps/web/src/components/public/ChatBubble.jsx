import { Link } from 'react-router-dom';
import { MessageSquareMore } from 'lucide-react';
import { useBootstrap } from '../../lib/queries.js';
import { chatbotOnPage } from '../../lib/scripts.jsx';

const CLASSES =
  'fixed bottom-5 right-5 z-40 grid h-16 w-16 place-items-center rounded-full bg-primary text-black shadow-glow transition-transform hover:scale-105 md:bottom-8 md:right-8';
const STYLE = { marginBottom: 'env(safe-area-inset-bottom)' };

/**
 * Floating chat button (03-mobile-landing). When a chatbot script runs on the page it shows
 * its own button, so this one steps aside. Otherwise it opens the chat page set in Admin ›
 * Settings › Chatbot & scripts, or the contact page. Sits above the safe area.
 */
export default function ChatBubble() {
  const { data } = useBootstrap();
  if (chatbotOnPage()) return null;
  const url = data?.chat?.url;
  const icon = <MessageSquareMore className="h-8 w-8" aria-hidden />;
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with support (opens in a new tab)"
      className={CLASSES}
      style={STYLE}
    >
      {icon}
    </a>
  ) : (
    <Link to="/contact" aria-label="Chat with support" className={CLASSES} style={STYLE}>
      {icon}
    </Link>
  );
}
