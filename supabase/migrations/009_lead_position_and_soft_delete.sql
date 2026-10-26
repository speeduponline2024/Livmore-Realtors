-- Migration 009: Add position, is_archived, and assigned_to_executive_id to crm_leads

ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS position INTEGER DEFAULT 0;
ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS is_archived BOOLEAN DEFAULT false;
ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS assigned_to_executive_id UUID REFERENCES public.sales_executives(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_crm_leads_stage_pos ON public.crm_leads (stage_id, position);
CREATE INDEX IF NOT EXISTS idx_crm_leads_assigned ON public.crm_leads (assigned_to_executive_id);
