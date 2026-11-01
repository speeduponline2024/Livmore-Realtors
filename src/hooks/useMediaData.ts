import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getAutomationApiUrl } from '@/lib/supabase';

export interface MediaItem {
  id: string;
  name: string;
  full_path: string;
  url: string;
  size: number;
  type: string;
  created_at: string;
}

export const MEDIA_QUERY_KEYS = {
  all: ['media'] as const,
  list: ['media', 'list'] as const,
};

/**
 * Fetch all media items from the automation API storage service
 */
export async function fetchMediaList(): Promise<MediaItem[]> {
  const res = await fetch(getAutomationApiUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({ action: 'list_media' }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || 'Failed to list media');
  }

  return (data.media || []) as MediaItem[];
}

/**
 * Hook to access cached media items with a 5-minute staleTime
 */
export function useMediaList() {
  return useQuery({
    queryKey: MEDIA_QUERY_KEYS.list,
    queryFn: fetchMediaList,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}
