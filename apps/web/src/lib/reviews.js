import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

export const usePublicReviews = ({ page = 1, featured = false } = {}) =>
  useQuery({
    queryKey: ['reviews', page, featured],
    queryFn: ({ signal }) =>
      api(`/reviews?page=${page}${featured ? '&featured=1' : ''}`, { signal }),
    staleTime: 60_000,
  });

export const useMyReview = () =>
  useQuery({ queryKey: ['me', 'review'], queryFn: ({ signal }) => api('/me/review', { signal }) });

export const formatReviewDate = (iso) =>
  new Date(iso).toLocaleDateString('en-NG', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
