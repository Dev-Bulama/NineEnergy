import { Quote } from 'lucide-react';

/** Hidden unless the admin publishes real testimonials. */
export default function Testimonials({ content }) {
  if (!content?.items?.length) return null;
  return (
    <section
      aria-labelledby="testimonials-title"
      className="mx-auto mt-16 max-w-[1440px] px-4 sm:px-6 lg:px-12 xl:px-20"
    >
      <h2 id="testimonials-title" className="font-heading text-3xl font-bold">
        {content.title}
      </h2>
      <ul className="mt-6 grid gap-4 md:grid-cols-3">
        {content.items.map((t) => (
          <li key={t.name} className="rounded-card border border-line bg-surface-1 p-6">
            <Quote className="h-8 w-8 text-primary" aria-hidden />
            <blockquote className="mt-3 text-white/90">{t.quote}</blockquote>
            <p className="mt-4 font-heading font-semibold">{t.name}</p>
            {t.location && <p className="text-sm text-muted">{t.location}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
