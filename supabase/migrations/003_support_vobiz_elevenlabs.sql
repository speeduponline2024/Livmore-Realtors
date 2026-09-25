-- Migration 003: Update elevenlabs_settings telephony_provider constraint to support Vobiz
ALTER TABLE IF EXISTS elevenlabs_settings 
DROP CONSTRAINT IF EXISTS elevenlabs_settings_telephony_provider_check;

ALTER TABLE IF EXISTS elevenlabs_settings 
ADD CONSTRAINT elevenlabs_settings_telephony_provider_check 
CHECK (telephony_provider IN ('vobiz', 'sip-trunk', 'twilio', 'exotel'));

-- Set default to 'vobiz'
ALTER TABLE IF EXISTS elevenlabs_settings 
ALTER COLUMN telephony_provider SET DEFAULT 'vobiz';
