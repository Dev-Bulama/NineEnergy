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

export const useCareers = () =>
  useQuery({
    queryKey: ['careers'],
    queryFn: ({ signal }) => api('/careers', { signal }),
    ...CONTENT,
  });

export const useCareer = (slug) =>
  useQuery({
    queryKey: ['career', slug],
    queryFn: ({ signal }) => api(`/careers/${slug}`, { signal }),
    retry: (n, err) => err?.status !== 404 && n < 2,
    ...CONTENT,
  });

export const useServicePages = () =>
  useQuery({
    queryKey: ['service-pages'],
    queryFn: ({ signal }) => api('/services/pages', { signal }),
    ...CONTENT,
  });

/** /blog: a page of posts (no bodies). Keys match the server's embedded first page. */
export const useBlog = (page = 1, category = '') =>
  useQuery({
    queryKey: ['blog', String(page), category || 'all'],
    queryFn: ({ signal }) => {
      const q = new URLSearchParams({ page: String(page) });
      if (category) q.set('category', category);
      return api(`/blog?${q}`, { signal });
    },
    placeholderData: (prev) => prev,
    ...CONTENT,
  });

export const useBlogPost = (slug) =>
  useQuery({
    queryKey: ['blog-post', slug],
    queryFn: ({ signal }) => api(`/blog/${slug}`, { signal }),
    retry: (n, err) => err?.status !== 404 && n < 2,
    ...CONTENT,
  });
