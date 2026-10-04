import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.warn('Supabase credentials missing in environment variables. Please check your .env configuration.');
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
