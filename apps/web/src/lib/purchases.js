import { useQuery } from '@tanstack/react-query';
import { Smartphone, Wifi, Zap, Tv, GraduationCap, Shield, LayoutGrid } from 'lucide-react';
import { api } from './api.js';

export const CATEGORY_ICONS = {
  smartphone: Smartphone,
  wifi: Wifi,
  zap: Zap,
  tv: Tv,
  'graduation-cap': GraduationCap,
  shield: Shield,
  grid: LayoutGrid,
};

/** Brand colours for provider wordmarks when VTpass has no logo. */
export const BRAND_COLORS = {
  mtn: ['#FFCC00', '#000'],
  'mtn-data': ['#FFCC00', '#000'],
  airtel: ['#E40000', '#fff'],
  'airtel-data': ['#E40000', '#fff'],
  glo: ['#14722A', '#fff'],
  'glo-data': ['#14722A', '#fff'],
  etisalat: ['#006E53', '#fff'],
  'etisalat-data': ['#006E53', '#fff'],
  dstv: ['#0A72BA', '#fff'],
  gotv: ['#5BB02E', '#000'],
  startimes: ['#F39200', '#000'],
};

export const useCatalogue = () =>
  useQuery({
    queryKey: ['catalogue'],
    queryFn: ({ signal }) => api('/catalogue', { signal }),
    staleTime: 30_000,
  });

export const useTransactions = (params) =>
  useQuery({
    queryKey: ['transactions', params],
    queryFn: ({ signal }) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v !== '' && v != null),
      ).toString();
      return api(`/transactions?${qs}`, { signal });
    },
    placeholderData: (prev) => prev,
  });

/** Polls while the order is still with the provider. */
export const useTransaction = (reference) =>
  useQuery({
    queryKey: ['transaction', reference],
    queryFn: ({ signal }) => api(`/transactions/${reference}`, { signal }),
    refetchInterval: (q) =>
      ['pending', 'processing', 'initiated'].includes(q.state.data?.transaction?.status)
        ? 10_000
        : false,
  });

export const useBeneficiaries = (service) =>
  useQuery({
    queryKey: ['beneficiaries', service],
    queryFn: ({ signal }) => api(`/beneficiaries?service=${service}`, { signal }),
    enabled: Boolean(service),
  });

/** A fresh idempotency key per purchase attempt: retries of the same attempt reuse it. */
export const newIdempotencyKey = () =>
  globalThis.crypto?.randomUUID?.() ||
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export const PENDING = ['pending', 'processing', 'initiated'];

/** Group a 20-digit token into blocks of four for reading aloud. */
export const formatToken = (t) =>
  String(t || '')
    .replace(/\D/g, '')
    .replace(/(\d{4})(?=\d)/g, '$1-');
