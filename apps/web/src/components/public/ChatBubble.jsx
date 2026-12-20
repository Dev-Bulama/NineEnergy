import { Link } from 'react-router-dom';
import { MessageSquareMore } from 'lucide-react';

/**
 * Floating chat button (03-mobile-landing). Opens the configured chatbot in Stage 9;
 * until then it links to the contact page. Sits above the safe area and never over CTAs.
 */
export default function ChatBubble() {
  return (
    <Link
      to="/contact"
      aria-label="Chat with support"
      className="fixed bottom-5 right-5 z-40 grid h-16 w-16 place-items-center rounded-full bg-primary text-black shadow-glow transition-transform hover:scale-105 md:bottom-8 md:right-8"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <MessageSquareMore className="h-8 w-8" aria-hidden />
    </Link>
  );
}
