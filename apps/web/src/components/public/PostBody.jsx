import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { inlineParts, postBlocks } from '../../lib/blog.js';

function Inline({ text }) {
  return inlineParts(text).map((p, i) => {
    if (p.bold)
      return (
        <strong key={i} className="font-semibold text-white">
          {p.bold}
        </strong>
      );
    if (p.href) {
      const cls = 'font-medium text-primary underline underline-offset-4';
      return p.href.startsWith('/') ? (
        <Link key={i} to={p.href} className={cls}>
          {p.link}
        </Link>
      ) : (
        <a
          key={i}
          href={p.href}
          className={cls}
          {...(/^https?:/.test(p.href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          {p.link}
        </a>
      );
    }
    return <span key={i}>{p.text}</span>;
  });
}

/** A blog post's text, rendered safely (no HTML). */
export default function PostBody({ body }) {
  return (
    <div className="space-y-5 text-[17px] leading-relaxed text-white/90 [overflow-wrap:anywhere]">
      {postBlocks(body).map((b, i) => {
        switch (b.type) {
          case 'h2':
            return (
              <h2 key={i} className="pt-4 font-heading text-2xl font-semibold text-white">
                <Inline text={b.text} />
              </h2>
            );
          case 'h3':
            return (
              <h3 key={i} className="pt-2 font-heading text-xl font-semibold text-white">
                <Inline text={b.text} />
              </h3>
            );
          case 'ul':
          case 'ol': {
            const L = b.type;
            return (
              <L
                key={i}
                className={`space-y-2 pl-6 marker:text-primary ${L === 'ul' ? 'list-disc' : 'list-decimal'}`}
              >
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </L>
            );
          }
          case 'img':
            return (
              <img
                key={i}
                src={b.src}
                alt={b.alt}
                loading="lazy"
                className="w-full rounded-card border border-line"
              />
            );
          case 'note':
            return (
              <p
                key={i}
                role="note"
                className="flex gap-3 rounded-input border border-primary/40 bg-primary/10 p-4 text-[16px]"
              >
                <Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span>
                  <Inline text={b.text} />
                </span>
              </p>
            );
          default:
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            );
        }
      })}
    </div>
  );
}
