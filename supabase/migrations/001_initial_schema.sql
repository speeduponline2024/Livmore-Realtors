-- =============================================================================
-- FRAXXO REAL ESTATE — Complete Database Setup Migration
-- =============================================================================
-- 
-- This migration sets up the ENTIRE Supabase backend for the Fraxxo Real Estate
-- AI Sales Platform from scratch. Run this in your Supabase SQL Editor.
--
-- PREREQUISITES:
--   1. Create a new Supabase project at https://supabase.com
--   2. Note your Project URL and Anon Key
--   3. Run this SQL in the Supabase SQL Editor (Dashboard → SQL Editor → New Query)
--
-- ENVIRONMENT VARIABLES NEEDED:
--   Frontend (.env):
--     VITE_SUPABASE_URL=https://<your-project-id>.supabase.co
--     VITE_SUPABASE_ANON_KEY=<your-anon-key>
--
--   Edge Functions (set in Supabase Dashboard → Settings → Edge Functions):
--     SUPABASE_URL        (auto-populated by Supabase)
--     SUPABASE_SERVICE_ROLE_KEY (auto-populated by Supabase)
--
-- TABLES CREATED (11 total):
--   1.  meta_settings         — WhatsApp Business API (WABA) connection config
--   2.  automation_settings    — External automation webhook & API key config
--   3.  elevenlabs_settings    — AI voice calling (ElevenLabs) config
--   4.  contacts               — WhatsApp contacts received via webhook
--   5.  conversations          — Chat conversation threads per contact
--   6.  messages               — Individual messages within conversations
--   7.  crm_stages             — CRM pipeline stage definitions
--   8.  crm_leads              — Lead records linked to contacts & stages
--   9.  crm_notes              — Notes attached to leads
--   10. crm_tasks              — Follow-up tasks attached to leads
--   11. call_logs              — AI voice call logs (ElevenLabs integration)
--
-- STORAGE BUCKETS:
--   - media           (public) — WhatsApp media uploads (images, docs, videos)
--   - call-recordings  (public) — AI call audio recordings
--
-- =============================================================================


-- ─────────────────────────────────────────────────────────────────────────────
-- 0. UTILITY FUNCTION: Auto-update updated_at timestamp
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- 1. META SETTINGS — WhatsApp Business API connection configuration
-- ─────────────────────────────────────────────────────────────────────────────
-- Stores the WABA credentials used by edge functions to send/receive messages.
-- Only ONE row is expected (singleton config).

CREATE TABLE public.meta_settings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  waba_id      text,                                        -- WhatsApp Business Account ID
  phone_number_id text,                                     -- Phone Number ID from Meta
  access_token text,                                        -- Permanent access token
  verify_token text,                                        -- Webhook verification token
  app_secret   text,                                        -- App secret for signature validation
  business_name text,                                       -- Display name (e.g., "Sawai Farms")
  phone_number text,                                        -- Formatted phone number
  is_connected boolean NOT NULL DEFAULT false,               -- Connection status
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.meta_settings TO authenticated;
GRANT ALL ON public.meta_settings TO service_role;

-- RLS
ALTER TABLE public.meta_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view meta settings"
  ON public.meta_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can update meta settings"
  ON public.meta_settings FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can insert meta settings"
  ON public.meta_settings FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Service role full access on meta_settings"
  ON public.meta_settings FOR ALL TO service_role USING (true);

-- Auto-update trigger
CREATE TRIGGER meta_settings_updated_at
  BEFORE UPDATE ON public.meta_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────────
-- 2. AUTOMATION SETTINGS — External automation tool configuration
-- ─────────────────────────────────────────────────────────────────────────────
-- Stores the outbound webhook URL (e.g., n8n endpoint) and inbound API key 
-- for the external automation tool integration.

CREATE TABLE public.automation_settings (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outbound_webhook_url text,                                 -- n8n/Make webhook URL
  inbound_api_key      text,                                 -- API key for incoming requests
  is_outbound_enabled  boolean NOT NULL DEFAULT false,        -- Toggle outbound webhooks
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.automation_settings TO authenticated;
GRANT ALL ON public.automation_settings TO service_role;

-- RLS
ALTER TABLE public.automation_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view automation settings"
  ON public.automation_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can update automation settings"
  ON public.automation_settings FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can insert automation settings"
  ON public.automation_settings FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Service role full access on automation_settings"
  ON public.automation_settings FOR ALL TO service_role USING (true);

-- Auto-update trigger
CREATE TRIGGER automation_settings_updated_at
  BEFORE UPDATE ON public.automation_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────────
-- 3. ELEVENLABS SETTINGS — AI Voice Calling configuration
-- ─────────────────────────────────────────────────────────────────────────────
-- Configuration for the ElevenLabs conversational AI agent used for 
-- automated outbound calls.

CREATE TABLE public.elevenlabs_settings (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_key                 text,                              -- ElevenLabs API key
  agent_id                text,                              -- Conversational AI agent ID
  agent_phone_number_id   text,                              -- Phone number ID for outbound calls
  telephony_provider      text NOT NULL DEFAULT 'twilio'     -- 'twilio' | 'sip-trunk' | 'exotel'
    CHECK (telephony_provider IN ('twilio', 'sip-trunk', 'exotel')),
  webhook_secret          text,                              -- Webhook signature secret
  is_auto_calling_enabled boolean NOT NULL DEFAULT false,     -- Auto-call new leads toggle
  openai_api_key          text,                              -- Optional OpenAI key for summaries
  mapped_variables        text[],                            -- CRM variable names to pass to agent
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.elevenlabs_settings TO authenticated;
GRANT ALL ON public.elevenlabs_settings TO service_role;

-- RLS
ALTER TABLE public.elevenlabs_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view elevenlabs settings"
  ON public.elevenlabs_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can update elevenlabs settings"
  ON public.elevenlabs_settings FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can insert elevenlabs settings"
  ON public.elevenlabs_settings FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Service role full access on elevenlabs_settings"
  ON public.elevenlabs_settings FOR ALL TO service_role USING (true);

-- Auto-update trigger
CREATE TRIGGER elevenlabs_settings_updated_at
  BEFORE UPDATE ON public.elevenlabs_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────────
-- 4. CONTACTS — WhatsApp contacts
-- ─────────────────────────────────────────────────────────────────────────────
-- Every unique WhatsApp number that sends a message gets a contact record.
-- phone_number is the conflict key for upserts from the webhook.

CREATE TABLE public.contacts (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number        text NOT NULL UNIQUE,                  -- E.164 format, e.g., "+919820012345"
  wa_id               text,                                  -- WhatsApp internal ID
  name                text,                                  -- Profile name from WhatsApp
  profile_picture_url text,                                  -- Profile photo URL
  last_message_at     timestamptz NOT NULL DEFAULT now(),     -- Timestamp of most recent message
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.contacts TO authenticated;
GRANT ALL ON public.contacts TO service_role;

-- RLS
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view contacts"
  ON public.contacts FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert contacts"
  ON public.contacts FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update contacts"
  ON public.contacts FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on contacts"
  ON public.contacts FOR ALL TO service_role USING (true);

-- Indexes
CREATE INDEX idx_contacts_phone ON public.contacts (phone_number);
CREATE INDEX idx_contacts_last_message ON public.contacts (last_message_at DESC);


-- ─────────────────────────────────────────────────────────────────────────────
-- 5. CONVERSATIONS — Chat conversation threads
-- ─────────────────────────────────────────────────────────────────────────────
-- One conversation per contact. Tracks session window (24h), unread counts,
-- and agent mode (AI vs human takeover).

CREATE TABLE public.conversations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id        uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  last_message_text text,                                    -- Preview text for chat list
  last_message_at   timestamptz NOT NULL DEFAULT now(),
  last_incoming_at  timestamptz NOT NULL DEFAULT now(),       -- Last message FROM the contact
  session_expire_at timestamptz NOT NULL DEFAULT now(),       -- 24h window expiry
  unread_count      integer NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'open'             -- 'open' | 'closed' | 'archived'
    CHECK (status IN ('open', 'closed', 'archived')),
  agent_mode        text NOT NULL DEFAULT 'ai'               -- 'ai' | 'human'
    CHECK (agent_mode IN ('ai', 'human')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;

-- RLS
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view conversations"
  ON public.conversations FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert conversations"
  ON public.conversations FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update conversations"
  ON public.conversations FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on conversations"
  ON public.conversations FOR ALL TO service_role USING (true);

-- Indexes
CREATE INDEX idx_conversations_contact ON public.conversations (contact_id);
CREATE INDEX idx_conversations_last_message ON public.conversations (last_message_at DESC);
CREATE INDEX idx_conversations_status ON public.conversations (status);

-- Auto-update trigger
CREATE TRIGGER conversations_updated_at
  BEFORE UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────────
-- 6. MESSAGES — Individual chat messages
-- ─────────────────────────────────────────────────────────────────────────────
-- Every inbound and outbound WhatsApp message, including templates, media, etc.

CREATE TABLE public.messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  contact_id       uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  meta_message_id  text,                                     -- WhatsApp message ID (wamid)
  direction        text NOT NULL                             -- 'inbound' | 'outbound'
    CHECK (direction IN ('inbound', 'outbound')),
  sender_type      text NOT NULL DEFAULT 'contact'           -- 'contact' | 'agent' | 'system' | 'bot'
    CHECK (sender_type IN ('contact', 'agent', 'system', 'bot')),
  message_type     text NOT NULL DEFAULT 'text'              -- Message content type
    CHECK (message_type IN (
      'text', 'image', 'document', 'audio', 'video',
      'template', 'interactive', 'location', 'button',
      'contacts', 'sticker', 'reaction'
    )),
  body             text,                                     -- Text content of the message
  media_url        text,                                     -- URL to attached media
  media_type       text,                                     -- MIME type of media
  template_name    text,                                     -- Template name (if template message)
  template_data    jsonb,                                    -- Template variables & components
  raw_payload      jsonb,                                    -- Raw webhook payload (for debugging)
  status           text NOT NULL DEFAULT 'sending'           -- Delivery status
    CHECK (status IN ('sending', 'sent', 'delivered', 'read', 'failed')),
  error_message    text,                                     -- Error details (if status = 'failed')
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;

-- RLS
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view messages"
  ON public.messages FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert messages"
  ON public.messages FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update messages"
  ON public.messages FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on messages"
  ON public.messages FOR ALL TO service_role USING (true);

-- Indexes
CREATE INDEX idx_messages_conversation ON public.messages (conversation_id, created_at DESC);
CREATE INDEX idx_messages_contact ON public.messages (contact_id);
CREATE INDEX idx_messages_meta_id ON public.messages (meta_message_id) WHERE meta_message_id IS NOT NULL;
CREATE INDEX idx_messages_status ON public.messages (status) WHERE status = 'failed';


-- ─────────────────────────────────────────────────────────────────────────────
-- 7. CRM STAGES — Pipeline stage definitions
-- ─────────────────────────────────────────────────────────────────────────────
-- Defines the columns in the CRM Kanban board. Slug is used for color mapping
-- in the frontend (src/lib/stages.ts).

CREATE TABLE public.crm_stages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,                                  -- Display name
  slug       text NOT NULL UNIQUE,                           -- URL-safe identifier
  color      text NOT NULL DEFAULT '#64748b',                -- Hex color for UI
  position   integer NOT NULL DEFAULT 0,                     -- Sort order (left → right)
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_stages TO authenticated;
GRANT ALL ON public.crm_stages TO service_role;

-- RLS
ALTER TABLE public.crm_stages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view stages"
  ON public.crm_stages FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can manage stages"
  ON public.crm_stages FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on crm_stages"
  ON public.crm_stages FOR ALL TO service_role USING (true);


-- ─────────────────────────────────────────────────────────────────────────────
-- 8. CRM LEADS — Lead records
-- ─────────────────────────────────────────────────────────────────────────────
-- The primary CRM record. Each lead is linked to a contact (WhatsApp number)
-- and placed in a pipeline stage. custom_variables stores any dynamic fields
-- collected by the AI agent or automation tool.

CREATE TABLE public.crm_leads (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id         uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  stage_id           uuid REFERENCES public.crm_stages(id) ON DELETE SET NULL,
  title              text NOT NULL,                          -- Lead display title
  property_type      text,                                   -- e.g., "Plot", "Apartment"
  configuration      text,                                   -- e.g., "2BHK", "5 Guntha"
  budget             text,                                   -- Free-form budget string
  preferred_location text,                                   -- e.g., "Karjat - Neral belt"
  timeline           text,                                   -- Purchase timeline
  preferred_call_time text,                                  -- When the lead wants to be called
  call_status        text NOT NULL DEFAULT 'pending'         -- AI call status
    CHECK (call_status IN ('pending', 'calling', 'completed', 'no-answer', 'failed')),
  priority           text NOT NULL DEFAULT 'medium'          -- Lead priority
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  custom_variables   jsonb NOT NULL DEFAULT '{}'::jsonb,      -- Dynamic variables from automation
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_leads TO authenticated;
GRANT ALL ON public.crm_leads TO service_role;

-- RLS
ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view leads"
  ON public.crm_leads FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert leads"
  ON public.crm_leads FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update leads"
  ON public.crm_leads FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete leads"
  ON public.crm_leads FOR DELETE TO authenticated USING (true);
CREATE POLICY "Service role full access on crm_leads"
  ON public.crm_leads FOR ALL TO service_role USING (true);

-- Indexes
CREATE INDEX idx_crm_leads_contact ON public.crm_leads (contact_id);
CREATE INDEX idx_crm_leads_stage ON public.crm_leads (stage_id);
CREATE INDEX idx_crm_leads_priority ON public.crm_leads (priority);
CREATE INDEX idx_crm_leads_call_status ON public.crm_leads (call_status);

-- Auto-update trigger
CREATE TRIGGER crm_leads_updated_at
  BEFORE UPDATE ON public.crm_leads
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ─────────────────────────────────────────────────────────────────────────────
-- 9. CRM NOTES — Notes attached to leads
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.crm_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id     uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  author_name text NOT NULL,                                 -- Who wrote the note
  content     text NOT NULL,                                 -- Note text content
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_notes TO authenticated;
GRANT ALL ON public.crm_notes TO service_role;

-- RLS
ALTER TABLE public.crm_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view notes"
  ON public.crm_notes FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert notes"
  ON public.crm_notes FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update notes"
  ON public.crm_notes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete notes"
  ON public.crm_notes FOR DELETE TO authenticated USING (true);
CREATE POLICY "Service role full access on crm_notes"
  ON public.crm_notes FOR ALL TO service_role USING (true);

-- Index
CREATE INDEX idx_crm_notes_lead ON public.crm_notes (lead_id);


-- ─────────────────────────────────────────────────────────────────────────────
-- 10. CRM TASKS — Follow-up tasks attached to leads
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE public.crm_tasks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id      uuid NOT NULL REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  title        text NOT NULL,                                -- Task description
  due_date     timestamptz,                                  -- When the task is due
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,                                  -- When it was marked done
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_tasks TO authenticated;
GRANT ALL ON public.crm_tasks TO service_role;

-- RLS
ALTER TABLE public.crm_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view tasks"
  ON public.crm_tasks FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert tasks"
  ON public.crm_tasks FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update tasks"
  ON public.crm_tasks FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can delete tasks"
  ON public.crm_tasks FOR DELETE TO authenticated USING (true);
CREATE POLICY "Service role full access on crm_tasks"
  ON public.crm_tasks FOR ALL TO service_role USING (true);

-- Index
CREATE INDEX idx_crm_tasks_lead ON public.crm_tasks (lead_id);
CREATE INDEX idx_crm_tasks_due ON public.crm_tasks (due_date) WHERE is_completed = false;


-- ─────────────────────────────────────────────────────────────────────────────
-- 11. CALL LOGS — AI voice call records (ElevenLabs)
-- ─────────────────────────────────────────────────────────────────────────────
-- Each outbound AI call creates a log with its transcript, summary,
-- recording URL, and analysis data.

CREATE TABLE public.call_logs (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id                     uuid REFERENCES public.crm_leads(id) ON DELETE SET NULL,
  contact_id                  uuid REFERENCES public.contacts(id) ON DELETE SET NULL,
  elevenlabs_conversation_id  text,                          -- ElevenLabs conversation ID
  to_number                   text NOT NULL,                 -- Called phone number
  status                      text NOT NULL DEFAULT 'initiated'
    CHECK (status IN ('initiated', 'in-progress', 'completed', 'failed', 'no-answer', 'busy')),
  duration_seconds            integer NOT NULL DEFAULT 0,
  transcript                  jsonb,                         -- Array of {role, message, time}
  summary                     text,                          -- AI-generated call summary
  analysis                    jsonb NOT NULL DEFAULT '{}'::jsonb,  -- Structured analysis data
  recording_url               text,                          -- URL to audio recording
  call_started_at             timestamptz NOT NULL DEFAULT now(),
  call_ended_at               timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now()
);

-- Grants
GRANT SELECT, INSERT, UPDATE ON public.call_logs TO authenticated;
GRANT ALL ON public.call_logs TO service_role;

-- RLS
ALTER TABLE public.call_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can view call logs"
  ON public.call_logs FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can insert call logs"
  ON public.call_logs FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can update call logs"
  ON public.call_logs FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Service role full access on call_logs"
  ON public.call_logs FOR ALL TO service_role USING (true);

-- Indexes
CREATE INDEX idx_call_logs_lead ON public.call_logs (lead_id);
CREATE INDEX idx_call_logs_contact ON public.call_logs (contact_id);
CREATE INDEX idx_call_logs_status ON public.call_logs (status);
CREATE INDEX idx_call_logs_created ON public.call_logs (created_at DESC);


-- ─────────────────────────────────────────────────────────────────────────────
-- STORAGE BUCKETS
-- ─────────────────────────────────────────────────────────────────────────────
-- Create the storage buckets used by edge functions.
-- NOTE: Run these via the Supabase Dashboard (Storage → New Bucket) if the
-- SQL below doesn't work in your SQL Editor. Edge functions also create
-- these buckets dynamically on first use.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES 
  ('media', 'media', true, 52428800, NULL),                  -- 50MB, all types
  ('call-recordings', 'call-recordings', true, 104857600, ARRAY['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4'])  -- 100MB, audio only
ON CONFLICT (id) DO NOTHING;

-- Storage RLS policies for media bucket
CREATE POLICY "Public read access for media"
  ON storage.objects FOR SELECT USING (bucket_id = 'media');
CREATE POLICY "Authenticated upload to media"
  ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'media');
CREATE POLICY "Authenticated update media"
  ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'media') WITH CHECK (bucket_id = 'media');
CREATE POLICY "Authenticated delete media"
  ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'media');
CREATE POLICY "Service role full access media"
  ON storage.objects FOR ALL TO service_role USING (bucket_id = 'media');

-- Storage RLS policies for call-recordings bucket
CREATE POLICY "Public read access for call recordings"
  ON storage.objects FOR SELECT USING (bucket_id = 'call-recordings');
CREATE POLICY "Service role manage call recordings"
  ON storage.objects FOR ALL TO service_role USING (bucket_id = 'call-recordings');


-- ─────────────────────────────────────────────────────────────────────────────
-- REALTIME PUBLICATIONS
-- ─────────────────────────────────────────────────────────────────────────────
-- Enable real-time subscriptions for tables used by the frontend.

ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_leads;
ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_notes;
ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_logs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.meta_settings;


-- ─────────────────────────────────────────────────────────────────────────────
-- SEED DATA — Default CRM Pipeline Stages
-- ─────────────────────────────────────────────────────────────────────────────
-- These stages match the slug-to-color mapping in src/lib/stages.ts.
-- The frontend Kanban board uses these to render columns.

INSERT INTO public.crm_stages (name, slug, color, position) VALUES
  ('New Lead',                'new-lead',                '#3b82f6', 0),
  ('Contacted',               'contacted',               '#06b6d4', 1),
  ('Requirement Identified',  'requirement-identified',  '#8b5cf6', 2),
  ('Site Visit Scheduled',    'site-visit-scheduled',    '#eab308', 3),
  ('Site Visit Completed',    'site-visit-completed',    '#14b8a6', 4),
  ('Negotiation',             'negotiation',             '#f97316', 5),
  ('Closed Won',              'closed-won',              '#22c55e', 6),
  ('Lost',                    'lost',                    '#ef4444', 7);


-- ─────────────────────────────────────────────────────────────────────────────
-- SEED DATA — Default singleton rows for settings tables
-- ─────────────────────────────────────────────────────────────────────────────
-- Insert empty rows so the dashboard settings modals can UPDATE instead 
-- of needing INSERT logic. These will be filled in via the UI.

INSERT INTO public.meta_settings (is_connected) VALUES (false);
INSERT INTO public.automation_settings (is_outbound_enabled) VALUES (false);
INSERT INTO public.elevenlabs_settings (is_auto_calling_enabled) VALUES (false);


-- =============================================================================
-- SETUP COMPLETE!
-- =============================================================================
-- 
-- Next Steps:
--   1. Set environment variables in your .env file:
--        VITE_SUPABASE_URL=https://<your-project-id>.supabase.co
--        VITE_SUPABASE_ANON_KEY=<your-anon-key>
--
--   2. Deploy the 3 Edge Functions from the supabase/functions/ directory:
--        - automation-api    → Handles all API actions (send message, template, etc.)
--        - meta-webhook      → Receives incoming WhatsApp messages from Meta
--        - elevenlabs-webhook → Receives call status updates from ElevenLabs
--
--      Deploy command (from project root):
--        npx supabase functions deploy automation-api --no-verify-jwt
--        npx supabase functions deploy meta-webhook --no-verify-jwt
--        npx supabase functions deploy elevenlabs-webhook --no-verify-jwt
--
--   3. Configure Meta Webhook:
--        Point your Meta App's WhatsApp webhook to:
--        https://<your-project-id>.supabase.co/functions/v1/meta-webhook
--        Use the verify_token you set in meta_settings
--
--   4. Configure Automation Tool (n8n/Make):
--        API endpoint: https://<your-project-id>.supabase.co/functions/v1/automation-api
--        See AutomationHub.tsx for all payload examples
--
--   5. Run the frontend:
--        npm install && npm run dev
--
-- =============================================================================
