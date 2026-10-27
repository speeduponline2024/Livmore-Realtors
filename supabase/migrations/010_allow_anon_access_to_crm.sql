-- Migration 010: Allow public and anon role read/write access to CRM operational tables
-- This ensures custom domain deployments (e.g. livmore.online) can fetch leads, chats, and stats
-- without encountering empty results from RLS restricting to 'authenticated' only.

-- 1. Grant table permissions to anon
GRANT SELECT, INSERT, UPDATE ON public.contacts TO anon;
GRANT SELECT, INSERT, UPDATE ON public.conversations TO anon;
GRANT SELECT, INSERT, UPDATE ON public.messages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_leads TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_notes TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_tasks TO anon;
GRANT SELECT, INSERT, UPDATE ON public.call_logs TO anon;
GRANT SELECT, INSERT, UPDATE ON public.crm_stages TO anon;
GRANT SELECT, INSERT, UPDATE ON public.meta_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.automation_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.elevenlabs_settings TO anon;

-- 2. Add public read policies so anon client queries return live data
DROP POLICY IF EXISTS "Public read on crm_leads" ON public.crm_leads;
CREATE POLICY "Public read on crm_leads" ON public.crm_leads FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on crm_leads" ON public.crm_leads;
CREATE POLICY "Public modify on crm_leads" ON public.crm_leads FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on contacts" ON public.contacts;
CREATE POLICY "Public read on contacts" ON public.contacts FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on contacts" ON public.contacts;
CREATE POLICY "Public modify on contacts" ON public.contacts FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on conversations" ON public.conversations;
CREATE POLICY "Public read on conversations" ON public.conversations FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on conversations" ON public.conversations;
CREATE POLICY "Public modify on conversations" ON public.conversations FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on messages" ON public.messages;
CREATE POLICY "Public read on messages" ON public.messages FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on messages" ON public.messages;
CREATE POLICY "Public modify on messages" ON public.messages FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on crm_stages" ON public.crm_stages;
CREATE POLICY "Public read on crm_stages" ON public.crm_stages FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on crm_stages" ON public.crm_stages;
CREATE POLICY "Public modify on crm_stages" ON public.crm_stages FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on crm_notes" ON public.crm_notes;
CREATE POLICY "Public read on crm_notes" ON public.crm_notes FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on crm_notes" ON public.crm_notes;
CREATE POLICY "Public modify on crm_notes" ON public.crm_notes FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on crm_tasks" ON public.crm_tasks;
CREATE POLICY "Public read on crm_tasks" ON public.crm_tasks FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on crm_tasks" ON public.crm_tasks;
CREATE POLICY "Public modify on crm_tasks" ON public.crm_tasks FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on call_logs" ON public.call_logs;
CREATE POLICY "Public read on call_logs" ON public.call_logs FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on call_logs" ON public.call_logs;
CREATE POLICY "Public modify on call_logs" ON public.call_logs FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on meta_settings" ON public.meta_settings;
CREATE POLICY "Public read on meta_settings" ON public.meta_settings FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on meta_settings" ON public.meta_settings;
CREATE POLICY "Public modify on meta_settings" ON public.meta_settings FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on automation_settings" ON public.automation_settings;
CREATE POLICY "Public read on automation_settings" ON public.automation_settings FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on automation_settings" ON public.automation_settings;
CREATE POLICY "Public modify on automation_settings" ON public.automation_settings FOR ALL TO public USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Public read on elevenlabs_settings" ON public.elevenlabs_settings;
CREATE POLICY "Public read on elevenlabs_settings" ON public.elevenlabs_settings FOR SELECT TO public USING (true);

DROP POLICY IF EXISTS "Public modify on elevenlabs_settings" ON public.elevenlabs_settings;
CREATE POLICY "Public modify on elevenlabs_settings" ON public.elevenlabs_settings FOR ALL TO public USING (true) WITH CHECK (true);
