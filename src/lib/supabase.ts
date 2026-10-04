import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRvdWNuc3ZhcnhkdHRhcnJ4YWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMwOTQyMzMsImV4cCI6MjA5ODY3MDIzM30.y2vLc9QOkwdmwgosCOEgVeeQpbuAoJcladtkH_wcTjw';

if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
  console.info('Using default Supabase project configuration.');
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export const getEdgeFunctionUrl = (fnName: string): string => {
  const baseUrl = (SUPABASE_URL || '').replace(/\/+$/, '');
  return `${baseUrl}/functions/v1/${fnName}`;
};

export const getAutomationApiUrl = (): string => getEdgeFunctionUrl('automation-api');
export const getMetaWebhookUrl = (): string => getEdgeFunctionUrl('meta-webhook');
export const getElevenLabsWebhookUrl = (): string => getEdgeFunctionUrl('elevenlabs-webhook');
