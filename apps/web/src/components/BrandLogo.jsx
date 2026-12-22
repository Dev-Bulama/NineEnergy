/** Emblem + two-line wordmark ("THE NINE" white / "ENERGY" yellow) as in the mockups. */
export default function BrandLogo({ size = 'md' }) {
  const dims = size === 'lg' ? 'h-20 w-20' : 'h-14 w-14 md:h-16 md:w-16';
  const text = size === 'lg' ? 'text-3xl' : 'text-xl md:text-2xl';
  return (
    <span className="inline-flex items-center gap-3" aria-label="The Nine Energy">
      <img src="/brand/emblem.png" alt="" className={dims} width="80" height="80" />
      <span className={`font-heading font-extrabold uppercase leading-[0.95] ${text}`}>
        <span className="block text-white">The Nine</span>{' '}
        <span className="block text-primary">Energy</span>
      </span>
    </span>
  );
}
