import { useBootstrap } from './queries.js';

/**
 * Services shown as "Coming soon": gas and oil until delivery ordering launches, and NECO
 * PINs until a provider sells them (VTpass doesn't).
 */
export const SOON_SERVICES = ['gas', 'oil', 'neco'];
const DELIVERY = ['gas', 'oil'];

/** Is this service slug in coming-soon mode? While loading, assume so (safer than "live"). */
export function useComingSoon() {
  const { data } = useBootstrap();
  const live = Boolean(data?.features?.gasOil);
  return (slug) => (DELIVERY.includes(slug) ? !live : SOON_SERVICES.includes(slug));
}

export const SOON_COPY = {
  gas: { name: 'Cooking gas delivery', short: 'gas delivery', area: true },
  oil: { name: 'Fuel, diesel & engine oil delivery', short: 'fuel delivery', area: true },
  neco: { name: 'NECO PINs', short: 'NECO PINs', area: false },
};
