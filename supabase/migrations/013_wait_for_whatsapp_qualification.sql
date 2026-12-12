CREATE OR REPLACE FUNCTION public.livmore_capture_requirement(p_lead_id uuid, p_fields jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.livmore_requirements AS existing (lead_id, fields)
  VALUES (p_lead_id, p_fields)
  ON CONFLICT (lead_id) DO UPDATE SET fields = existing.fields || EXCLUDED.fields
    WHERE existing.processed_at IS NULL;

  UPDATE public.livmore_requirements
  SET captured_at = COALESCE(captured_at, now())
  WHERE lead_id = p_lead_id AND processed_at IS NULL
    AND (fields ? 'configuration' OR fields ? 'property_type')
    AND fields ?& ARRAY['location', 'budget', 'timeline', 'purpose'];
END;
$$;

CREATE OR REPLACE FUNCTION public.livmore_due_requirements(p_lead_id uuid DEFAULT NULL)
RETURNS TABLE (lead_id uuid, fields jsonb)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT r.lead_id, r.fields
  FROM public.livmore_requirements AS r
  JOIN public.crm_leads AS l ON l.id = r.lead_id
  JOIN public.contacts AS c ON c.id = l.contact_id
  WHERE r.processed_at IS NULL AND r.captured_at <= now() - interval '10 minutes'
    AND (p_lead_id IS NULL OR r.lead_id = p_lead_id)
    AND (r.fields ? 'configuration' OR r.fields ? 'property_type')
    AND r.fields ?& ARRAY['location', 'budget', 'timeline', 'purpose']
    AND l.is_archived IS NOT TRUE
    AND COALESCE(c.custom_variables ->> 'whatsapp_permission', '') <> 'opted_out'
    AND NOT EXISTS (
      SELECT 1 FROM public.livmore_whatsapp_opt_outs AS opt WHERE opt.contact_id = l.contact_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.messages AS m
      WHERE m.contact_id = l.contact_id AND m.created_at > now() - interval '10 minutes'
    )
  ORDER BY r.attempted_at NULLS FIRST, r.captured_at
  LIMIT 10;
$$;

REVOKE ALL ON FUNCTION public.livmore_due_requirements(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.livmore_due_requirements(uuid) TO service_role;
