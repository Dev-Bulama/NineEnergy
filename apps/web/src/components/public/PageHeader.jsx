/** Title band for inner public pages. */
export default function PageHeader({ eyebrow, title, subtitle, children }) {
  return (
    <section className="relative overflow-hidden border-b border-white/5">
      <div
        aria-hidden
        className="absolute -right-32 -top-32 h-96 w-[40rem] rounded-full bg-flame/15 blur-3xl"
      />
      <div className="relative mx-auto max-w-[1440px] px-4 py-12 sm:px-6 md:py-16 lg:px-12 xl:px-20">
        {eyebrow && (
          <p className="font-heading text-sm font-semibold uppercase tracking-widest text-primary">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-2 font-heading text-4xl font-extrabold leading-tight md:text-5xl">
          {title}
        </h1>
        {subtitle && <p className="mt-4 max-w-2xl text-lg text-white/85">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}
