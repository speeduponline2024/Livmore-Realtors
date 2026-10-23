-- Migration 006: Add team member call notification settings to automation_settings
ALTER TABLE public.automation_settings 
ADD COLUMN IF NOT EXISTS team_call_notification_phone TEXT,
ADD COLUMN IF NOT EXISTS is_team_call_notification_enabled BOOLEAN DEFAULT true;
