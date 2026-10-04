# Project Replication & New Client Setup Guide

This guide describes how to clone and configure this exact project for a new client / new Supabase backend with zero errors.

---

## ⚠️ Iron Rule for AI Agents
> **DO NOT TOUCH OR MODIFY ANY UI, CSS, TAILWIND CONFIG, OR COMPONENT LAYOUTS.**  
> All user interfaces, branding colors, typography, tables, buttons, and navigation are 100% FINAL and APPROVED. Your only responsibility is environment configuration, database schema setup, and Edge Function deployment.

---

## Step 1: Configure Environment Variables

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in the required credentials:
   ```env
   # Supabase Credentials (from Supabase Dashboard -> Project Settings -> API)
   VITE_SUPABASE_URL=https://<your-new-project-id>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-new-anon-key>

   # CLI Token (from https://supabase.com/dashboard/account/tokens)
   SUPABASE_ACCESS_TOKEN=<your-cli-access-token>

   # Administrator Login Credentials
   VITE_ADMIN_EMAIL=admin@yourdomain.com
   VITE_ADMIN_PASSWORD=YourSecurePassword2026!
   ```

---

## Step 2: Database Schema & Migrations

Run the SQL migration files in `supabase/migrations/` in sequential order using the **Supabase Dashboard > SQL Editor** (or via Supabase CLI `db push`):

1. **`001_initial_schema.sql`**  
   Creates all 11 tables (`meta_settings`, `automation_settings`, `elevenlabs_settings`, `contacts`, `conversations`, `messages`, `crm_stages`, `crm_leads`, `crm_notes`, `crm_tasks`, `call_logs`), storage buckets (`media`, `call-recordings`), RLS policies, auto-update triggers, default CRM pipeline stages, and realtime publications.

2. **`002_add_fallback_values_to_template_mappings.sql`**  
   Adds variable fallback columns to WhatsApp template mappings.

3. **`003_support_vobiz_elevenlabs.sql`**  
   Adds Vobiz/telephony columns to `elevenlabs_settings`.

4. **`004_followup_webhook_settings.sql`**  
   Adds follow-up agent webhook columns to `automation_settings`.

5. **`005_schedule_background_dispatcher_cron.sql`**  
   Activates PostgreSQL `pg_cron` and `pg_net` extensions and sets up the 24/7 background scheduler (`dispatch-due-calls-and-followups`) running every 5 minutes.  
   *(This procedure automatically reads your project URL and anon key dynamically from `public.automation_settings`).*

### Verify Storage Buckets
In **Supabase Dashboard > Storage**:
- Verify **`media`** bucket exists and is marked **Public**.
- Verify **`call-recordings`** bucket exists and is marked **Public**.

---

## Step 3: Deploy Supabase Edge Functions

Open a terminal in the project root:

1. **Link to the new Supabase project**:
   ```bash
   npx supabase link --project-ref <your-new-project-id>
   ```

2. **Deploy the 3 Edge Functions**:
   ```bash
   npx supabase functions deploy automation-api --no-verify-jwt
   npx supabase functions deploy meta-webhook --no-verify-jwt
   npx supabase functions deploy elevenlabs-webhook --no-verify-jwt
   ```

> [!NOTE]
> `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase inside Edge Functions. If Meta (WhatsApp) or ElevenLabs are configured, their API keys are managed directly from the application's Settings UI and stored securely in the database.

---

## Step 4: Verify Frontend Build

1. Install dependencies:
   ```bash
   npm install
   ```
2. Verify production build:
   ```bash
   npm run build
   ```
   *(Ensure zero TypeScript errors and zero build warnings).*

3. Start development server:
   ```bash
   npm run dev
   ```

---

## Step 5: First-Time Login & Verification

1. Open the application in your browser.
2. Log in using the `VITE_ADMIN_EMAIL` and `VITE_ADMIN_PASSWORD` you configured in `.env`.
3. Upon first login, the frontend automatically synchronizes `supabase_project_url` and `supabase_anon_key` into `public.automation_settings` in the database, seamlessly enabling the `pg_cron` background dispatcher.
4. Go to **Settings** and configure your Meta WhatsApp credentials and ElevenLabs API keys as needed.
