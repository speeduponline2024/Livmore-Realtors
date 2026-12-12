CREATE TABLE public.livmore_broadcast_campaigns (
  code text PRIMARY KEY,
  template_name text NOT NULL,
  language_code text NOT NULL
);

CREATE TABLE public.livmore_whatsapp_opt_outs (
  contact_id uuid PRIMARY KEY REFERENCES public.contacts(id) ON DELETE CASCADE,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.livmore_whatsapp_inbound (
  contact_id uuid PRIMARY KEY REFERENCES public.contacts(id) ON DELETE CASCADE,
  latest_inbound_at timestamptz NOT NULL
);

CREATE TABLE public.livmore_broadcast_sends (
  campaign text NOT NULL REFERENCES public.livmore_broadcast_campaigns(code),
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  template_name text NOT NULL,
  language_code text NOT NULL,
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'accepted', 'failed')),
  meta_message_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (campaign, contact_id)
);

CREATE TABLE public.livmore_requirements (
  lead_id uuid PRIMARY KEY REFERENCES public.crm_leads(id) ON DELETE CASCADE,
  fields jsonb NOT NULL,
  captured_at timestamptz,
  attempted_at timestamptz,
  processed_at timestamptz
);

CREATE TABLE public.livmore_requirement_whatsapp_recipients (
  phone text PRIMARY KEY CHECK (phone ~ '^[1-9][0-9]{9,14}$')
);

-- Use the existing appointment-alert routing. Keep the approved destinations
-- private so dashboard settings cannot add a new destination to this flow.
WITH settings AS (
  SELECT to_jsonb(a) AS config FROM public.automation_settings AS a ORDER BY a.id LIMIT 1
), recipients AS (
  SELECT recipient ->> 'phone' AS phone
  FROM settings
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(config -> 'team_notification_recipients') = 'array'
      THEN config -> 'team_notification_recipients' ELSE '[]'::jsonb END
  ) AS recipient
  WHERE COALESCE(recipient ->> 'is_enabled', 'true') <> 'false'
    AND NULLIF(btrim(recipient ->> 'phone'), '') IS NOT NULL
  UNION ALL
  SELECT config ->> 'team_call_notification_phone'
  FROM settings
), normalized AS (
  SELECT regexp_replace(phone, '[^0-9]', '', 'g') AS digits FROM recipients
)
INSERT INTO public.livmore_requirement_whatsapp_recipients (phone)
SELECT CASE WHEN length(digits) = 10 THEN '91' || digits ELSE digits END
FROM normalized WHERE digits ~ '^[1-9][0-9]{9,14}$'
ON CONFLICT DO NOTHING;

CREATE TABLE public.livmore_requirement_deliveries (
  lead_id uuid NOT NULL REFERENCES public.livmore_requirements(lead_id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel = 'whatsapp'),
  recipient text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'accepted', 'failed', 'uncertain')),
  provider_id text,
  error text,
  PRIMARY KEY (lead_id, channel, recipient)
);

ALTER TABLE public.livmore_broadcast_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_broadcast_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_whatsapp_opt_outs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_whatsapp_inbound ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_requirement_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.livmore_requirement_whatsapp_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.livmore_broadcast_campaigns, public.livmore_whatsapp_opt_outs, public.livmore_broadcast_sends, public.livmore_requirements, public.livmore_requirement_deliveries FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.livmore_whatsapp_inbound FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.livmore_requirement_whatsapp_recipients FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.livmore_broadcast_campaigns, public.livmore_whatsapp_opt_outs, public.livmore_whatsapp_inbound, public.livmore_broadcast_sends, public.livmore_requirements, public.livmore_requirement_deliveries TO service_role;
GRANT SELECT ON public.livmore_requirement_whatsapp_recipients TO service_role;

CREATE FUNCTION public.livmore_record_inbound(p_contact_id uuid, p_received_at timestamptz, p_opted_out boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.livmore_whatsapp_inbound AS existing (contact_id, latest_inbound_at)
  VALUES (p_contact_id, least(p_received_at, now()))
  ON CONFLICT (contact_id) DO UPDATE SET latest_inbound_at =
    greatest(existing.latest_inbound_at, EXCLUDED.latest_inbound_at);

  IF p_opted_out THEN
    INSERT INTO public.livmore_whatsapp_opt_outs (contact_id) VALUES (p_contact_id) ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.livmore_record_inbound(uuid, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.livmore_record_inbound(uuid, timestamptz, boolean) TO service_role;

CREATE FUNCTION public.livmore_capture_requirement(p_lead_id uuid, p_fields jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.livmore_requirements AS existing (lead_id, fields)
  VALUES (p_lead_id, p_fields)
  ON CONFLICT (lead_id) DO UPDATE SET fields = existing.fields || EXCLUDED.fields
    WHERE existing.captured_at IS NULL;

  UPDATE public.livmore_requirements
  SET captured_at = now()
  WHERE lead_id = p_lead_id AND captured_at IS NULL
    AND (fields ? 'configuration' OR fields ? 'property_type')
    AND (fields ? 'location' OR fields ? 'budget');
END;
$$;

REVOKE ALL ON FUNCTION public.livmore_capture_requirement(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.livmore_capture_requirement(uuid, jsonb) TO service_role;
