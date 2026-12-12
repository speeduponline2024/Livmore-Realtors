ALTER TABLE public.contacts
  ADD COLUMN IF NOT EXISTS custom_variables jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.crm_leads
  ADD COLUMN IF NOT EXISTS source text;

NOTIFY pgrst, 'reload schema';
