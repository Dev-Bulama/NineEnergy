import { AlertTriangle } from 'lucide-react';

/**
 * Render structured CMS body blocks safely (no HTML injection).
 * Supported: { type: 'h2'|'h3'|'p'|'notice', text } and { type: 'ul'|'ol', items: [] }.
 */
export default function RichBlocks({ blocks = [] }) {
  return (
    <div className="space-y-5 text-[17px] leading-relaxed text-white/90">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'h2':
            return (
              <h2 key={i} className="pt-4 font-heading text-2xl font-semibold text-white">
                {b.text}
              </h2>
            );
          case 'h3':
            return (
              <h3 key={i} className="pt-2 font-heading text-xl font-semibold text-white">
                {b.text}
              </h3>
            );
          case 'ul':
          case 'ol': {
            const L = b.type;
            return (
              <L
                key={i}
                className={`space-y-2 pl-6 ${L === 'ul' ? 'list-disc marker:text-primary' : 'list-decimal marker:text-primary'}`}
              >
                {(b.items || []).map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </L>
            );
          }
          case 'notice':
            return (
              <p
                key={i}
                role="note"
                className="flex gap-3 rounded-input border border-warning/50 bg-warning/10 p-4 text-sm text-white"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                {b.text}
              </p>
            );
          default:
            return <p key={i}>{b.text}</p>;
        }
      })}
    </div>
  );
}
