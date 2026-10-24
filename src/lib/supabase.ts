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

export const callAutomationApi = async (body: Record<string, any>): Promise<{ success: boolean; data?: any; error?: string }> => {
  try {
    const { data, error } = await supabase.functions.invoke('automation-api', {
      body,
      headers: {
        'X-API-Key': 'liv_sec_53227e83b0416803263b1e1f645c302b',
      },
    });

    if (error) {
      let errMsg = error.message;
      try {
        if ('context' in error && typeof (error as any).context?.json === 'function') {
          const errJson = await (error as any).context.json();
          if (errJson?.error) errMsg = errJson.error;
        }
      } catch {
        // ignore
      }
      return { success: false, error: errMsg };
    }

    if (data && data.success === false) {
      return { success: false, error: data.error || 'Request failed' };
    }

    return { success: true, data };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error calling automation API';
    return { success: false, error: msg };
  }
};
