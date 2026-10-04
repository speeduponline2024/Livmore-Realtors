-- Migration 005: Native pg_cron and pg_net Background Dispatcher
-- Schedules dispatch_due_calls to run every 5 minutes (24/7) natively inside PostgreSQL
-- Completely eliminates dependence on open browser tabs and client-side setIntervals
-- Dynamically calls automation-api using project settings configured in public.automation_settings

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 1. Ensure project configuration columns exist in automation_settings
ALTER TABLE public.automation_settings 
ADD COLUMN IF NOT EXISTS supabase_project_url TEXT,
ADD COLUMN IF NOT EXISTS supabase_anon_key TEXT;

-- 2. Stored procedure that dynamically invokes automation-api
CREATE OR REPLACE FUNCTION public.dispatch_due_calls_cron()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url text;
  v_key text;
BEGIN
  SELECT supabase_project_url, supabase_anon_key 
  INTO v_url, v_key 
  FROM public.automation_settings 
  LIMIT 1;

  IF v_url IS NOT NULL AND v_url <> '' AND v_key IS NOT NULL AND v_key <> '' THEN
    PERFORM net.http_post(
      url := rtrim(v_url, '/') || '/functions/v1/automation-api',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_key
      ),
      body := jsonb_build_object('action', 'dispatch_due_calls')
    );
  END IF;
END;
$$;

-- 3. Reschedule the background job cleanly
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-due-calls-and-followups') THEN
    PERFORM cron.unschedule('dispatch-due-calls-and-followups');
  END IF;
END $$;

SELECT cron.schedule(
  'dispatch-due-calls-and-followups',
  '*/5 * * * *',
  $$ SELECT public.dispatch_due_calls_cron(); $$
);
