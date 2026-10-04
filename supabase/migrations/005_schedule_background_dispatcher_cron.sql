-- Migration 005: Native pg_cron and pg_net Background Dispatcher
-- Schedules dispatch_due_calls to run every 5 minutes (24/7) natively inside PostgreSQL
-- Completely eliminates dependence on open browser tabs and client-side setIntervals

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'dispatch-due-calls-and-followups') THEN
    PERFORM cron.unschedule('dispatch-due-calls-and-followups');
  END IF;
END $$;

SELECT cron.schedule(
  'dispatch-due-calls-and-followups',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://doucnsvarxdttarrxafg.supabase.co/functions/v1/automation-api',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRvdWNuc3ZhcnhkdHRhcnJ4YWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMwOTQyMzMsImV4cCI6MjA5ODY3MDIzM30.y2vLc9QOkwdmwgosCOEgVeeQpbuAoJcladtkH_wcTjw'
    ),
    body := jsonb_build_object('action', 'dispatch_due_calls')
  );
  $$
);
