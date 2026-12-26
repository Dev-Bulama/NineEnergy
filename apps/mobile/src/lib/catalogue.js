import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import {
  Droplet,
  Flame,
  GraduationCap,
  LayoutGrid,
  Shield,
  Smartphone,
  Tv,
  Wifi,
  Zap,
} from '../components/icons';

/** Category icons, keyed by the catalogue's `icon` value (same as the website). */
export const CATEGORY_ICONS = {
  smartphone: Smartphone,
  wifi: Wifi,
  zap: Zap,
  tv: Tv,
  'graduation-cap': GraduationCap,
  shield: Shield,
  grid: LayoutGrid,
  flame: Flame,
  droplet: Droplet,
};

/** Brand colours for provider marks when there is no logo. */
export const BRAND_COLORS = {
  mtn: ['#FFCC00', '#000000'],
  'mtn-data': ['#FFCC00', '#000000'],
  airtel: ['#E40000', '#FFFFFF'],
  'airtel-data': ['#E40000', '#FFFFFF'],
  glo: ['#14722A', '#FFFFFF'],
  'glo-data': ['#14722A', '#FFFFFF'],
  etisalat: ['#006E53', '#FFFFFF'],
  'etisalat-data': ['#006E53', '#FFFFFF'],
  dstv: ['#0A72BA', '#FFFFFF'],
  gotv: ['#5BB02E', '#000000'],
  startimes: ['#F39200', '#000000'],
};

// Amount presets in kobo, per category (same as the website).
export const PRESETS = {
  airtime: [10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000],
  'electricity-bill': [100_000, 200_000, 500_000, 1_000_000, 2_000_000],
};

export const HEADER = {
  airtime: 'Top up any phone instantly and stay connected.',
  data: 'Buy a data plan for any network in seconds.',
  'electricity-bill': 'Get your electricity token instantly.',
  'tv-subscription': 'Renew or change your TV bouquet without the queue.',
};

export const VERIFY_LABEL = {
  meter: 'Verify meter',
  smartcard: 'Verify card',
  profile: 'Verify ID',
};

export const PENDING = ['pending', 'processing', 'initiated'];

/**
 * Gas and oil show "Coming soon" until the admin switches gas & oil on; NECO PINs until a
 * provider sells them (VTpass doesn't).
 */
export const SOON_SERVICES = ['gas', 'oil', 'neco'];
const DELIVERY = ['gas', 'oil'];
export const SOON_COPY = {
  gas: {
    name: 'Cooking gas delivery',
    short: 'gas delivery',
    icon: Flame,
    points: [
      'Refills and new cylinders, 3 kg to 50 kg',
      'Pick a delivery slot that suits you',
      'Track your order until it arrives',
      'Pay from your wallet',
    ],
  },
  oil: {
    name: 'Fuel, diesel & engine oil delivery',
    short: 'fuel delivery',
    icon: Droplet,
    points: [
      'Petrol, diesel and engine oil',
      'Order by litres or by amount',
      'For homes, businesses, estates and generators',
      'Pay from your wallet',
    ],
  },
  neco: {
    name: 'NECO PINs',
    short: 'NECO PINs',
    icon: GraduationCap,
    points: [
      'NECO result checker PINs',
      'NECO registration PINs',
      'PIN shown on your receipt and sent by email',
      'Pay from your wallet',
    ],
  },
};

export const useCatalogue = () =>
  useQuery({
    queryKey: ['catalogue'],
    queryFn: ({ signal }) => api('/catalogue', { signal }),
    staleTime: 30_000,
  });

export const useBootstrap = () =>
  useQuery({
    queryKey: ['bootstrap'],
    queryFn: () => api('/bootstrap', { auth: false }),
    staleTime: 5 * 60_000,
  });

export function useComingSoon() {
  const { data } = useBootstrap();
  const live = Boolean(data?.features?.gasOil);
  return (slug) => (DELIVERY.includes(slug) ? !live : SOON_SERVICES.includes(slug));
}

/** "1500" / "1,500.50" / "₦2000" → kobo, or null. */
export function toKobo(s) {
  const n = Number(String(s).replace(/[,\s₦]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** A fresh key per purchase attempt; retries of the same attempt reuse it. */
export function newIdempotencyKey() {
  const rnd = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join(
    '',
  );
  return `m-${Date.now().toString(36)}-${rnd}`;
}

/** Group a 20-digit token into blocks of four. */
export const formatToken = (t) =>
  String(t || '')
    .replace(/\D/g, '')
    .replace(/(\d{4})(?=\d)/g, '$1-');

export const localPhone = (e164) => (e164?.startsWith('+234') ? `0${e164.slice(4)}` : e164);
