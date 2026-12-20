import { Link } from 'react-router-dom';
import { useDocumentMeta } from '../lib/useDocumentTitle.js';

export default function NotFound() {
  useDocumentMeta('Page not found | The Nine Energy');
  return (
    <section className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <p className="font-heading text-6xl font-extrabold text-primary">404</p>
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-muted">The page you’re looking for doesn’t exist or has moved.</p>
      <Link to="/" className="rounded-full bg-primary px-6 py-3 font-semibold text-black">
        Back home
      </Link>
    </section>
  );
}
