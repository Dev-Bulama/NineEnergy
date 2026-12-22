import { useBootstrap } from './queries.js';

/** Services shown as "Coming soon" (gas and oil until delivery ordering launches). */
export const SOON_SERVICES = ['gas', 'oil'];

/** Is this service slug in coming-soon mode? While loading, assume so (safer than "live"). */
export function useComingSoon() {
  const { data } = useBootstrap();
  const live = Boolean(data?.features?.gasOil);
  return (slug) => !live && SOON_SERVICES.includes(slug);
}

export const SOON_COPY = {
  gas: { name: 'Cooking gas delivery', short: 'gas delivery' },
  oil: { name: 'Fuel, diesel & engine oil delivery', short: 'fuel delivery' },
};
