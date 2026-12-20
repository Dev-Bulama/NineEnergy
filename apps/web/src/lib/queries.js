import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

const CONTENT = { staleTime: 60_000 };

export const useBootstrap = () =>
  useQuery({
    queryKey: ['bootstrap'],
    queryFn: ({ signal }) => api('/bootstrap', { signal }),
    staleTime: 30_000,
  });

export const useBlocks = (group) =>
  useQuery({
    queryKey: ['blocks', group],
    queryFn: ({ signal }) => api(`/cms/blocks/${group}`, { signal }),
    ...CONTENT,
  });

export const usePage = (slug) =>
  useQuery({
    queryKey: ['page', slug],
    queryFn: ({ signal }) => api(`/cms/pages/${slug}`, { signal }),
    ...CONTENT,
  });

export const useFaqs = () =>
  useQuery({ queryKey: ['faqs'], queryFn: ({ signal }) => api('/faqs', { signal }), ...CONTENT });

export const useServicePages = () =>
  useQuery({
    queryKey: ['service-pages'],
    queryFn: ({ signal }) => api('/services/pages', { signal }),
    ...CONTENT,
  });
