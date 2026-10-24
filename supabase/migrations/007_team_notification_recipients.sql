-- Migration 007: Add team_notification_recipients to automation_settings
ALTER TABLE public.automation_settings 
ADD COLUMN IF NOT EXISTS team_notification_recipients JSONB DEFAULT '[]'::jsonb;
