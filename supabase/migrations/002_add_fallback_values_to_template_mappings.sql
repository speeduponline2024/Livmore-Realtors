-- Add fallback_values JSONB column to template_mappings
ALTER TABLE IF EXISTS template_mappings 
ADD COLUMN IF NOT EXISTS fallback_values JSONB DEFAULT '{}'::jsonb;
