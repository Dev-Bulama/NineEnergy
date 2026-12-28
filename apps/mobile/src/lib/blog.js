import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { API_URL } from '../config';

/** The latest blog posts (website /blog), newest first. */
export const useLatestPosts = (limit = 10) =>
  useQuery({
    queryKey: ['blog', 'latest', limit],
    queryFn: () => api(`/blog?limit=${limit}`),
    staleTime: 5 * 60_000,
  });

/** A post's cover picture as a full address (JPEG: every Android and iOS version shows it). */
export const coverUri = (post) =>
  post?.cover?.mobileFallback ? `${API_URL}${post.cover.mobileFallback}` : null;

/** Published in the last 7 days. */
export const isRecent = (post) =>
  Boolean(post?.publishedAt) && Date.now() - new Date(post.publishedAt).getTime() < 7 * 86_400_000;
