import { iconFor } from '../Icon.jsx';

/** "Why Choose The Nine Energy?" (02). */
export default function WhyChoose({ content }) {
  if (!content) return null;
  return (
    <section
      aria-labelledby="why-title"
      className="mx-auto mt-16 max-w-[1440px] px-4 sm:px-6 lg:px-12 xl:px-20"
    >
      <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
        <div className="lg:max-w-md">
          <h2
            id="why-title"
            className="font-heading text-4xl font-bold leading-tight sm:text-[42px]"
          >
            {content.title}{' '}
            <span className="block text-primary lg:inline">{content.highlight}</span>
          </h2>
          <span aria-hidden className="mt-4 block h-1.5 w-28 rounded-full bg-primary lg:bg-flame" />
          <p className="mt-4 text-lg text-white/85">{content.subtitle}</p>
        </div>
        <ul className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3 lg:max-w-[860px]">
          {content.items.map((it) => {
            const Icon = iconFor(it.icon);
            return (
              <li
                key={it.title}
                className="flex items-start gap-4 rounded-card border border-line bg-surface-1 bg-card-sheen p-5 shadow-card sm:flex-col lg:flex-row lg:items-center"
              >
                <Icon className="h-10 w-10 shrink-0 text-primary" aria-hidden />
                <div>
                  <h3 className="font-heading text-lg font-medium leading-snug">{it.title}</h3>
                  {it.body && <p className="mt-1 text-sm text-muted">{it.body}</p>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
