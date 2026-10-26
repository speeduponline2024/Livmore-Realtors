-- Migration 008: Sales Executives Table & Role-Based Access Control (RBAC)

CREATE TABLE IF NOT EXISTS public.sales_executives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'editor', 'user')),
  password_hash TEXT NOT NULL,
  must_change_password BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  notifications_enabled BOOLEAN NOT NULL DEFAULT true,
  invitation_status TEXT NOT NULL DEFAULT 'pending' CHECK (invitation_status IN ('pending', 'accepted', 'revoked')),
  invitation_token TEXT UNIQUE,
  invitation_sent_at TIMESTAMPTZ DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index for fast lookup by email and invitation token
CREATE INDEX IF NOT EXISTS idx_sales_executives_email ON public.sales_executives (lower(email));
CREATE INDEX IF NOT EXISTS idx_sales_executives_invitation_token ON public.sales_executives (invitation_token);

-- Enable Row Level Security
ALTER TABLE public.sales_executives ENABLE ROW LEVEL SECURITY;

-- Allow read for team listings & auth check
DROP POLICY IF EXISTS "Allow select for public and authenticated" ON public.sales_executives;
CREATE POLICY "Allow select for public and authenticated"
  ON public.sales_executives
  FOR SELECT
  TO public
  USING (true);

-- Allow insert/update/delete
DROP POLICY IF EXISTS "Allow modify for sales_executives" ON public.sales_executives;
CREATE POLICY "Allow modify for sales_executives"
  ON public.sales_executives
  FOR ALL
  TO public
  USING (true)
  WITH CHECK (true);

-- Seed initial master admin if not already present
INSERT INTO public.sales_executives (
  name, email, phone, role, password_hash, must_change_password, is_active, notifications_enabled, invitation_status
) VALUES (
  'Livmore Admin',
  'admin@livmore.online',
  '919876543210',
  'admin',
  'aa9634d797c44352731058e227a9c197841447760e0ec98484f31fdc66272da5',
  false,
  true,
  true,
  'accepted'
) ON CONFLICT (email) DO UPDATE SET
  role = 'admin',
  is_active = true;
