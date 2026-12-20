import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-heading text-6xl font-extrabold text-primary">404</p>
      <h1 className="text-2xl font-bold">Page not found</h1>
      <Link to="/" className="rounded-full bg-primary px-6 py-3 font-semibold text-black">
        Back home
      </Link>
    </main>
  );
}
