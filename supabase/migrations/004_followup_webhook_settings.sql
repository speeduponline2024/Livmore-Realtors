-- Add follow-up agent webhook configuration columns to automation_settings
ALTER TABLE automation_settings 
ADD COLUMN IF NOT EXISTS followup_webhook_url TEXT,
ADD COLUMN IF NOT EXISTS is_followup_enabled BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS followup_inactivity_hours INTEGER DEFAULT 24;
