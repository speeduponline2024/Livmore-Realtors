import { supabase } from '@/lib/supabase';

export interface WhatsAppTemplateVariable {
  id: string; // e.g. "1", "2"
  name: string; // e.g. "Customer Name", "Project Name"
  example: string; // e.g. "Customer Name", "Livmore Realtors"
}

export interface WhatsAppTemplateButton {
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER';
  text: string;
  url?: string;
  phone_number?: string;
}

export interface StoredTemplate {
  id?: string;
  name: string;
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
  language: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'PAUSED';
  rejection_reason?: string | null;
  header_type: 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  header_text?: string;
  header_media_url?: string | null;
  header_filename?: string | null;
  body_text: string;
  variables: WhatsAppTemplateVariable[];
  footer_text?: string;
  buttons: WhatsAppTemplateButton[];
  meta_template_id?: string | null;
  created_at: string;
  updated_at?: string;
}

// Initial templates start empty until synced from Meta WhatsApp or created by admin
export const INITIAL_PRESET_TEMPLATES: StoredTemplate[] = [];

const LOCAL_STORAGE_KEY = 'livmore_whatsapp_templates_v1';

// Helper to ensure URLs are valid public HTTP/HTTPS links and not Meta internal handles (e.g. 4::...)
export function isValidHttpUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

// Load stored templates from localStorage (sanitizing any legacy internal handles)
export function getLocalTemplates(): StoredTemplate[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify([]));
      return [];
    }
    const parsed: StoredTemplate[] = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    
    // Purge any raw Meta handles (like "4::...") that are not valid HTTPS links
    return parsed.map(t => ({
      ...t,
      header_media_url: isValidHttpUrl(t.header_media_url) ? t.header_media_url : null,
    }));
  } catch (e) {
    console.error('Failed to read local templates:', e);
    return [];
  }
}

// Save templates to localStorage
export function saveLocalTemplates(templates: StoredTemplate[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(templates));
  } catch (e) {
    console.error('Failed to save templates to localStorage:', e);
  }
}

// Helper to convert Meta template component structure to StoredTemplate
export function parseMetaTemplateToStored(mt: any): StoredTemplate {
  const bodyComp = (mt.components || []).find((c: any) => c.type === 'BODY');
  const headerComp = (mt.components || []).find((c: any) => c.type === 'HEADER');
  const footerComp = (mt.components || []).find((c: any) => c.type === 'FOOTER');
  const buttonsComp = (mt.components || []).find((c: any) => c.type === 'BUTTONS');

  // Extract variables from body text {{1}}, {{2}}
  const bodyText = bodyComp?.text || '';
  const varMatches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
  const variables: WhatsAppTemplateVariable[] = varMatches.map((m: string) => {
    const num = m.replace(/\D/g, '');
    return {
      id: num,
      name: `Variable ${num}`,
      example: 'Example Value',
    };
  });

  // Header type
  let headerType: StoredTemplate['header_type'] = 'NONE';
  if (headerComp) {
    if (headerComp.format === 'IMAGE') headerType = 'IMAGE';
    else if (headerComp.format === 'VIDEO') headerType = 'VIDEO';
    else if (headerComp.format === 'DOCUMENT') headerType = 'DOCUMENT';
    else headerType = 'TEXT';
  }

  let category: StoredTemplate['category'] = 'MARKETING';
  if (mt.category === 'UTILITY') category = 'UTILITY';
  else if (mt.category === 'AUTHENTICATION') category = 'AUTHENTICATION';

  let status: StoredTemplate['status'] = 'PENDING';
  if (mt.status === 'APPROVED') status = 'APPROVED';
  else if (mt.status === 'REJECTED') status = 'REJECTED';
  else if (mt.status === 'PAUSED') status = 'PAUSED';

  // Meta Graph API sample header handle is NOT a public URL; ignore internal handles like "4::..."
  const rawSampleHandle = headerComp?.example?.header_handle?.[0];
  const validHeaderUrl = isValidHttpUrl(rawSampleHandle) ? rawSampleHandle : null;

  return {
    name: mt.name,
    category,
    language: mt.language || 'en_US',
    status,
    rejection_reason: mt.rejected_reason || mt.rejection_reason || null,
    header_type: headerType,
    header_text: headerComp?.text,
    header_media_url: validHeaderUrl,
    body_text: bodyText,
    variables,
    footer_text: footerComp?.text,
    buttons: (buttonsComp?.buttons || []).map((b: any) => ({
      type: b.type === 'PHONE_NUMBER' ? 'PHONE_NUMBER' : b.type === 'URL' ? 'URL' : 'QUICK_REPLY',
      text: b.text || 'Action',
      url: b.url,
      phone_number: b.phone_number,
    })),
    meta_template_id: mt.id,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

// Sync templates with Meta Graph API (Supports multi-page pagination for 40+ templates)
export async function syncTemplatesWithMeta(): Promise<StoredTemplate[]> {
  const current = getLocalTemplates();
  let metaTemplates: Array<Record<string, any>> = [];
  let syncErrorMessage: string | null = null;

  // 1. First attempt: Invoke Supabase Edge Function automation-api (bypasses browser CORS & reads meta_settings via service role)
  try {
    const { data: edgeData, error: edgeError } = await supabase.functions.invoke('automation-api', {
      body: { action: 'get_templates' },
    });

    if (!edgeError && edgeData?.templates) {
      metaTemplates = edgeData.templates;
    } else if (edgeError) {
      let msg = edgeError.message;
      try {
        if ('context' in edgeError && typeof (edgeError as any).context?.json === 'function') {
          const errJson = await (edgeError as any).context.json();
          if (errJson?.error) msg = errJson.error;
        }
      } catch {
        // ignore JSON parse error
      }
      syncErrorMessage = msg;
    }
  } catch (e: any) {
    console.warn('Edge function get_templates attempt failed, trying direct Meta Graph API:', e);
  }

  // 2. Second attempt: Direct Meta Graph API fetch if edge function didn't retrieve templates
  if (metaTemplates.length === 0) {
    const { data: metaSettings } = await supabase
      .from('meta_settings')
      .select('waba_id, access_token')
      .limit(1)
      .maybeSingle();

    if (!metaSettings?.waba_id || !metaSettings?.access_token) {
      if (syncErrorMessage) {
        throw new Error(syncErrorMessage);
      }
      throw new Error('Meta WhatsApp Business credentials not configured. Please connect your WABA ID and Access Token in Settings.');
    }

    let nextUrl: string | null = `https://graph.facebook.com/v21.0/${metaSettings.waba_id}/message_templates?limit=100`;
    let pageCount = 0;
    const maxPages = 15; // Support up to 1,500 templates

    while (nextUrl && pageCount < maxPages) {
      pageCount++;
      const res: Response = await fetch(nextUrl, {
        headers: {
          Authorization: `Bearer ${metaSettings.access_token}`,
        },
      });

      const data: any = await res.json();
      if (!res.ok || !data.data) {
        const errorMsg = data.error?.message || syncErrorMessage || 'Failed to fetch templates from Meta Cloud API';
        throw new Error(errorMsg);
      }

      if (Array.isArray(data.data)) {
        metaTemplates.push(...data.data);
      }

      nextUrl = data.paging?.next || null;
    }
  }

  // 3. If live templates were fetched from Meta, transform and merge them
  if (metaTemplates.length > 0) {
    const metaMap = new Map<string, StoredTemplate>();
    for (const mt of metaTemplates) {
      metaMap.set(mt.name, parseMetaTemplateToStored(mt));
    }

    // Merge: retain any local media URLs or customizations if template previously existed
    const merged: StoredTemplate[] = [];
    for (const [name, parsed] of metaMap.entries()) {
      const existing = current.find(c => c.name === name);
      if (existing) {
        const existingUrl = isValidHttpUrl(existing.header_media_url) ? existing.header_media_url : null;
        const parsedUrl = isValidHttpUrl(parsed.header_media_url) ? parsed.header_media_url : null;

        merged.push({
          ...parsed,
          header_media_url: existingUrl || parsedUrl || null,
          header_filename: existing.header_filename || parsed.header_filename,
        });
      } else {
        merged.push(parsed);
      }
    }

    saveLocalTemplates(merged);
    return merged;
  }

  if (syncErrorMessage) {
    throw new Error(syncErrorMessage);
  }

  return current;
}

// Submit a new template to Meta Graph API
export async function createMetaTemplate(template: Omit<StoredTemplate, 'status' | 'created_at'>): Promise<{
  success: boolean;
  template?: StoredTemplate;
  error?: string;
}> {
  try {
    const { data: metaSettings } = await supabase
      .from('meta_settings')
      .select('waba_id, access_token')
      .limit(1)
      .maybeSingle();

    if (!metaSettings?.waba_id || !metaSettings?.access_token) {
      // If Meta credentials are not configured yet, save locally as PENDING so user can test and manage
      const newTemplate: StoredTemplate = {
        ...template,
        status: 'PENDING',
        created_at: new Date().toISOString(),
      };
      const current = getLocalTemplates();
      const updated = [newTemplate, ...current.filter(t => t.name !== template.name)];
      saveLocalTemplates(updated);

      return {
        success: true,
        template: newTemplate,
      };
    }

    // Build Meta Components Array conforming to Graph API v21.0
    const components: Array<Record<string, any>> = [];

    // 1. Header component
    if (template.header_type !== 'NONE') {
      const headerObj: Record<string, any> = {
        type: 'HEADER',
        format: template.header_type,
      };

      if (template.header_type === 'TEXT') {
        headerObj.text = template.header_text || '';
      } else if (template.header_media_url) {
        // Meta Graph API requires example handle/URL for media headers
        headerObj.example = {
          header_handle: [template.header_media_url],
        };
      }

      components.push(headerObj);
    }

    // 2. Body component
    const bodyObj: Record<string, any> = {
      type: 'BODY',
      text: template.body_text,
    };

    if (template.variables.length > 0) {
      // Meta requires body_text example: [[ "example1", "example2" ]]
      const sortedExamples = [...template.variables]
        .sort((a, b) => parseInt(a.id) - parseInt(b.id))
        .map(v => v.example || 'Example');

      bodyObj.example = {
        body_text: [sortedExamples],
      };
    }

    components.push(bodyObj);

    // 3. Footer component
    if (template.footer_text && template.footer_text.trim()) {
      components.push({
        type: 'FOOTER',
        text: template.footer_text.trim(),
      });
    }

    // 4. Buttons component
    if (template.buttons.length > 0) {
      components.push({
        type: 'BUTTONS',
        buttons: template.buttons.map(b => {
          if (b.type === 'PHONE_NUMBER') {
            return {
              type: 'PHONE_NUMBER',
              text: b.text,
              phone_number: b.phone_number || '+919876543210',
            };
          }
          if (b.type === 'URL') {
            return {
              type: 'URL',
              text: b.text,
              url: b.url || 'https://livmore.online',
            };
          }
          return {
            type: 'QUICK_REPLY',
            text: b.text,
          };
        }),
      });
    }

    // Call Meta Graph API
    const metaRes = await fetch(`https://graph.facebook.com/v21.0/${metaSettings.waba_id}/message_templates`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${metaSettings.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: template.name.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_'),
        category: template.category,
        language: template.language || 'en_US',
        components,
      }),
    });

    const metaData = await metaRes.json();

    if (!metaRes.ok) {
      return {
        success: false,
        error: metaData.error?.message || 'Meta rejected template request.',
      };
    }

    const savedTemplate: StoredTemplate = {
      ...template,
      name: template.name.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_'),
      status: (metaData.status || 'PENDING') as StoredTemplate['status'],
      meta_template_id: metaData.id,
      created_at: new Date().toISOString(),
    };

    const current = getLocalTemplates();
    const updated = [savedTemplate, ...current.filter(t => t.name !== savedTemplate.name)];
    saveLocalTemplates(updated);

    return {
      success: true,
      template: savedTemplate,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Network error creating template';
    return {
      success: false,
      error: msg,
    };
  }
}

// Delete a template from Meta & local store
export async function deleteMetaTemplate(templateName: string): Promise<boolean> {
  try {
    const { data: metaSettings } = await supabase
      .from('meta_settings')
      .select('waba_id, access_token')
      .limit(1)
      .maybeSingle();

    if (metaSettings?.waba_id && metaSettings?.access_token) {
      await fetch(
        `https://graph.facebook.com/v21.0/${metaSettings.waba_id}/message_templates?name=${templateName}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${metaSettings.access_token}`,
          },
        }
      );
    }
  } catch (err) {
    console.error('Error deleting from Meta:', err);
  }

  const current = getLocalTemplates();
  const updated = current.filter(t => t.name !== templateName);
  saveLocalTemplates(updated);
  return true;
}

// =============================================================================
// TEMPLATE VARIABLE MAPPINGS & LOCKED MEDIA CONFIG
// =============================================================================

export interface TemplateMappingRecord {
  id?: string;
  template_name: string;
  header_type: 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT';
  header_media_url?: string | null;
  header_filename?: string | null;
  variable_mappings: Record<string, string>; // e.g. { "1": "first_name", "2": "budget" }
  fallback_values?: Record<string, string>;  // e.g. { "1": "Customer", "2": "Market Best" }
  created_at?: string;
  updated_at?: string;
}

const MAPPINGS_STORAGE_KEY = 'livmore_template_variable_mappings_v1';

export function getLocalTemplateMappings(): Record<string, TemplateMappingRecord> {
  try {
    const raw = localStorage.getItem(MAPPINGS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveLocalTemplateMappings(mappings: Record<string, TemplateMappingRecord>): void {
  try {
    localStorage.setItem(MAPPINGS_STORAGE_KEY, JSON.stringify(mappings));
  } catch {}
}

export async function fetchTemplateMappings(): Promise<Record<string, TemplateMappingRecord>> {
  const local = getLocalTemplateMappings();
  try {
    const { data, error } = await supabase
      .from('template_mappings')
      .select('*');

    if (!error && Array.isArray(data)) {
      const map: Record<string, TemplateMappingRecord> = { ...local };
      data.forEach((row: any) => {
        map[row.template_name] = {
          id: row.id,
          template_name: row.template_name,
          header_type: row.header_type || 'NONE',
          header_media_url: row.header_media_url || null,
          header_filename: row.header_filename || null,
          variable_mappings: row.variable_mappings || {},
          fallback_values: row.fallback_values || {},
          created_at: row.created_at,
          updated_at: row.updated_at,
        };
      });
      saveLocalTemplateMappings(map);
      return map;
    }
  } catch (err) {
    console.warn('Could not fetch template_mappings from Supabase, using local fallback:', err);
  }
  return local;
}

export async function saveTemplateMapping(mapping: TemplateMappingRecord): Promise<TemplateMappingRecord> {
  const local = getLocalTemplateMappings();
  const updatedLocal = {
    ...local,
    [mapping.template_name]: {
      ...mapping,
      updated_at: new Date().toISOString(),
    },
  };
  saveLocalTemplateMappings(updatedLocal);

  try {
    const payload = {
      template_name: mapping.template_name,
      header_type: mapping.header_type || 'NONE',
      header_media_url: mapping.header_media_url || null,
      header_filename: mapping.header_filename || null,
      variable_mappings: mapping.variable_mappings || {},
      fallback_values: mapping.fallback_values || {},
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('template_mappings')
      .upsert(payload, { onConflict: 'template_name' })
      .select()
      .single();

    if (!error && data) {
      const resRecord: TemplateMappingRecord = {
        ...mapping,
        id: data.id,
        updated_at: data.updated_at,
      };
      updatedLocal[mapping.template_name] = resRecord;
      saveLocalTemplateMappings(updatedLocal);
      return resRecord;
    }
  } catch (err) {
    console.error('Failed to upsert template_mappings to Supabase:', err);
  }

  return updatedLocal[mapping.template_name];
}

export interface VariableResolutionResult {
  value: string;
  source: 'lead' | 'fallback' | 'static' | 'default';
  isFallback: boolean;
}

// Robust parser for site visit date & 12-hour Indian time
export function parseSiteVisitDateTime(val: unknown): { date: string; time: string } | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // 1. If string has UTC 'Z' or timezone offset (+05:30, -04:00, etc.), convert using Asia/Kolkata timezone
  const hasTimezone = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(str);
  if (hasTimezone) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        const parts = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).formatToParts(d);

        let dd = '';
        let mmm = '';
        let yyyy = '';
        let hh = '';
        let mm = '';
        let dayPeriod = 'PM';

        for (const p of parts) {
          if (p.type === 'day') dd = p.value.padStart(2, '0');
          else if (p.type === 'month') mmm = p.value;
          else if (p.type === 'year') yyyy = p.value;
          else if (p.type === 'hour') hh = p.value.padStart(2, '0');
          else if (p.type === 'minute') mm = p.value.padStart(2, '0');
          else if (p.type === 'dayPeriod') dayPeriod = p.value.toUpperCase();
        }

        if (dd && mmm && yyyy) {
          return {
            date: `${dd} ${mmm} ${yyyy}`,
            time: `${hh || '12'}:${mm || '00'} ${dayPeriod}`,
          };
        }
      } catch {}
    }
  }

  // 2. Matches local string "YYYY-MM-DD HH:mm:ss" or "YYYY-MM-DDTHH:mm:ss" without timezone offset
  const isoLocalRegex = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*(am|pm|AM|PM))?/;
  const m = str.match(isoLocalRegex);
  if (m) {
    const year = parseInt(m[1], 10);
    const monthIdx = parseInt(m[2], 10) - 1;
    const day = parseInt(m[3], 10);
    let hour = m[4] !== undefined ? parseInt(m[4], 10) : 12;
    const minute = m[5] !== undefined ? parseInt(m[5], 10) : 0;
    const ampm = m[7] ? m[7].toUpperCase() : null;

    if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
      const dd = String(day).padStart(2, '0');
      const mmm = months[monthIdx];
      const yyyy = String(year);
      const dateFormatted = `${dd} ${mmm} ${yyyy}`;

      let period = 'PM';
      if (ampm) {
        period = ampm;
        if (ampm === 'AM' && hour === 12) hour = 0;
        if (ampm === 'PM' && hour < 12) hour += 12;
      } else {
        period = hour >= 12 ? 'PM' : 'AM';
      }

      const h12 = hour % 12 === 0 ? 12 : hour % 12;
      const hh = String(h12).padStart(2, '0');
      const mm = String(minute).padStart(2, '0');
      const timeFormatted = `${hh}:${mm} ${period}`;

      return { date: dateFormatted, time: timeFormatted };
    }
  }

  // 3. Fallback to JavaScript Date (using Asia/Kolkata timezone)
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    try {
      const parts = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).formatToParts(d);

      let dd = '';
      let mmm = '';
      let yyyy = '';
      let hh = '';
      let mm = '';
      let dayPeriod = 'PM';

      for (const p of parts) {
        if (p.type === 'day') dd = p.value.padStart(2, '0');
        else if (p.type === 'month') mmm = p.value;
        else if (p.type === 'year') yyyy = p.value;
        else if (p.type === 'hour') hh = p.value.padStart(2, '0');
        else if (p.type === 'minute') mm = p.value.padStart(2, '0');
        else if (p.type === 'dayPeriod') dayPeriod = p.value.toUpperCase();
      }

      if (dd && mmm && yyyy) {
        return {
          date: `${dd} ${mmm} ${yyyy}`,
          time: `${hh || '12'}:${mm || '00'} ${dayPeriod}`,
        };
      }
    } catch {}
  }

  return null;
}

// Universal helper to resolve template variable values from CRM lead or fallback
export function resolveVariableForLead(
  mappedField: string | undefined,
  fallbackValue: string | undefined,
  slotId: string,
  lead: any,
  contact: any
): VariableResolutionResult {
  const fallback = (fallbackValue || '').trim();

  if (mappedField?.startsWith('static:')) {
    return { value: mappedField.slice(7), source: 'static', isFallback: false };
  }

  const isBlank = (val: unknown): boolean => {
    if (val === null || val === undefined) return true;
    const str = String(val).trim();
    if (!str) return true;
    const lower = str.toLowerCase();
    return ['n/a', 'none', 'null', 'undefined', 'not specified', '-', 'nil'].includes(lower);
  };

  const fullName = (contact?.name || lead?.title || '').trim();
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
  const phone = contact?.phone_number || lead?.phone_number || '';

  let rawValue: string | null = null;

  if (mappedField === 'first_name') {
    rawValue = firstName;
  } else if (mappedField === 'full_name') {
    rawValue = fullName;
  } else if (mappedField === 'last_name') {
    rawValue = lastName;
  } else if (mappedField === 'phone_number') {
    rawValue = phone;
  } else if (mappedField === 'budget' || mappedField === 'budget_range') {
    rawValue = lead?.budget || (lead?.custom_variables?.budget_range as string) || (lead?.custom_variables?.budget as string) || null;
  } else if (mappedField === 'configuration' || mappedField === 'preferred_config' || mappedField === 'config') {
    rawValue = lead?.configuration || (lead?.custom_variables?.preferred_config as string) || (lead?.custom_variables?.configuration as string) || (lead?.custom_variables?.config as string) || null;
  } else if (mappedField === 'preferred_location' || mappedField === 'location') {
    rawValue = lead?.preferred_location || (lead?.custom_variables?.preferred_location as string) || (lead?.custom_variables?.location as string) || null;
  } else if (mappedField === 'current_location') {
    rawValue = (lead?.custom_variables?.current_location as string) || null;
  } else if (mappedField === 'purchase_timeline' || mappedField === 'timeline') {
    rawValue = (lead?.custom_variables?.purchase_timeline as string) || (lead?.custom_variables?.timeline as string) || null;
  } else if (mappedField === 'preferred_call_time' || mappedField === 'call_time' || mappedField === 'call_preferred_time') {
    rawValue = lead?.preferred_call_time || (lead?.custom_variables?.preferred_call_time as string) || (lead?.custom_variables?.call_preferred_time as string) || (lead?.custom_variables?.call_time as string) || null;
  } else if (mappedField === 'site_visit_time') {
    rawValue = (lead?.custom_variables?.site_visit_time as string) || (lead?.custom_variables?.site_visit_datetime as string) || null;
  } else if (mappedField === 'site_visit_date' || mappedField === 'visit_date') {
    const directDate = (lead?.custom_variables?.site_visit_date as string) || (lead?.custom_variables?.visit_date as string);
    if (directDate && !isBlank(directDate)) {
      rawValue = directDate;
    } else {
      const rawSv = (lead?.custom_variables?.site_visit_time as string) || (lead?.custom_variables?.site_visit_datetime as string) || null;
      const parsed = parseSiteVisitDateTime(rawSv);
      if (parsed) rawValue = parsed.date;
    }
  } else if (mappedField === 'site_visit_time_12h' || mappedField === 'site_visit_slot' || mappedField === 'site_visit_time_formatted' || mappedField === 'visit_time') {
    const directTime = (lead?.custom_variables?.site_visit_time_12h as string) || (lead?.custom_variables?.site_visit_slot as string) || (lead?.custom_variables?.visit_time as string);
    if (directTime && !isBlank(directTime)) {
      rawValue = directTime;
    } else {
      const rawSv = (lead?.custom_variables?.site_visit_time as string) || (lead?.custom_variables?.site_visit_datetime as string) || null;
      const parsed = parseSiteVisitDateTime(rawSv);
      if (parsed) rawValue = parsed.time;
    }
  } else if (mappedField === 'brochure') {
    rawValue = (lead?.custom_variables?.brochure as string) || null;
  } else if (mappedField === 'stage') {
    rawValue = lead?.stage?.name || (lead?.custom_variables?.stage as string) || null;
  } else if (mappedField && lead?.custom_variables?.[mappedField]) {
    rawValue = String(lead.custom_variables[mappedField]);
  } else if (mappedField && lead?.[mappedField]) {
    rawValue = String(lead[mappedField]);
  }

  // If lead had a valid non-empty value, return it
  if (!isBlank(rawValue)) {
    return { value: String(rawValue).trim(), source: 'lead', isFallback: false };
  }

  // If lead value is blank or empty, use fallback
  if (fallback) {
    return { value: fallback, source: 'fallback', isFallback: true };
  }

  // Slot 1 smart default if both lead name and fallback are missing
  if (slotId === '1') {
    return { value: firstName || fullName || 'Customer', source: 'default', isFallback: true };
  }

  // Smart heuristic defaults for unmapped slot 2 & 3
  if (slotId === '2') {
    const callTime = lead?.preferred_call_time || lead?.custom_variables?.preferred_call_time || lead?.custom_variables?.call_preferred_time;
    if (callTime) {
      try {
        const d = new Date(callTime);
        if (!isNaN(d.getTime())) {
          const dateStr = d.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' });
          const timeStr = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
          return { value: `${dateStr} at ${timeStr}`, source: 'lead', isFallback: false };
        }
      } catch {
        // ignore date parse error
      }
    }
    const config = lead?.configuration || lead?.custom_variables?.preferred_config || lead?.custom_variables?.configuration;
    if (config) {
      return { value: String(config).trim(), source: 'lead', isFallback: false };
    }
  }

  return { value: '', source: 'default', isFallback: false };
}

// Built-in approved template body fallbacks for instant offline/cold-cache rendering
const BUILTIN_TEMPLATE_BODIES: Record<string, string> = {
  welcome_new: "Hello {{1}}\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project.\n\nLooking forward to connecting with you!",
  welcome_new_2: "Hello\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project. May I know your good name?\n\nLooking forward to connecting with you!",
  welcome_final_u: "Hello\nThank you for your interest in Krisala × Hiranandani Township, North Hinjewadi, Pune.\n\nI am Santosh, your Property Consultant. We received your enquiry and I am here to personally assist you with all the details about the project.\n\nLooking forward to connecting with you!",
  township_3d_walkthrough: "Hi {{1}} Ji,\nI wanted to share something that brochures and photos simply can't capture.\nThis is a 3D walkthrough of Krisala × Hiranandani Township — it'll give you a real sense of the open spaces, the community design, and how everyday life would feel inside the township.\nTake a minute to watch it, preferably with your family. 😊\nMost buyers tell me this is the moment they thought — \"I need to see this in person.\"\nWhenever you feel ready, I'd be happy to arrange a visit.",
  township_3d_walkthrough_2nd: "Hi {{1}} Ji,\nI wanted to share something that brochures and photos simply can't capture.\nThis is a 3D walkthrough of Krisala × Hiranandani Township — it'll give you a real sense of the open spaces, the community design, and how everyday life would feel inside the township.\nTake a minute to watch it, preferably with your family. 😊\nMost buyers tell me this is the moment they thought — \"I need to see this in person.\"\nWhenever you feel ready, I'd be happy to arrange a visit.",
  missed_call_followup2: "Hi {{1}},\nWe reached out today regarding your enquiry for Krisala × Hiranandani Township — and I completely understand that schedules don't always align.\nYour enquiry is still with us, and your preferred requirements haven't changed on our end.\nWhenever you have a free 10 minutes even in the evening , simply let us know and our Senior Property Consultant will call you at that exact time.\nNo follow-up pressure. Just a conversation when you're ready. 😊",
  call_booking_confirmation2: "Hello {{1}} 👋\nThank you for sharing your requirements with me today.\nI've made a note of everything. Our Senior Property Consultant will personally connect with you at your preferred time to discuss the most suitable options based on your requirements.\n\n📞 Scheduled Call: {{2}}\nIf the timing changes, simply reply here and we'll adjust.\nWe look forward to speaking with you!\n\nWarm regards,\nSantosh S.",
  site_visit_confirmation2: "Hello {{1}} 👋\nYour site visit to Krisala × Hiranandani Township, North Hinjewadi has been confirmed!\n\n📅 Date: {{2}}\n⏰ Time: {{3}}\n📍 Location: Krisala × Hiranandani Township, Hinjewadi Phase 3, Pune\n\nOur Senior Property Consultant will be there to welcome you and give you a comprehensive tour of the 105-acre masterplan, actual sample flats, and upcoming amenities.\n\nSee you soon!",
  soft_site_visit_invite2: "Hi {{1}} Ji,\nChoosing a home is a big family decision, and no brochure or call can replace the feeling of actually walking the township.\nI'd love to invite you and your family for an exclusive preview visit to Krisala × Hiranandani Township in North Hinjewadi.\nWe can arrange a private tour of the 105-acre masterplan, sample units, and landscaped zones whenever it suits your schedule.\nWould this weekend or a weekday work better for you?",
  township_lifestyle_story2: "Hello {{1}} Ji,\nBeyond square footage and floor plans, what truly defines Krisala × Hiranandani Township is the lifestyle it creates.\nWith 32+ lifestyle amenities, acres of dedicated green zones, international school within the campus, and seamless connectivity to Hinjewadi IT parks — it's designed so you spend less time commuting and more time living.\nTake a moment to explore the township experience.",
  payment_plan_overview: "Hello {{1}} Ji,\nHere is the payment plan overview for Krisala × Hiranandani Township:\nFlexible builder subvention schemes and special festive payment milestones are currently available for {{2}} configurations.\nAll major banks (SBI, HDFC, ICICI, Axis) have approved project loans with simplified processing.\nWould you like me to share a customized cost sheet tailored to your preferred unit?",
  nri_welcome_process: "Hello {{1}} Ji,\nThank you for your interest in Krisala × Hiranandani Township.\nSince you're currently based overseas, I want to make sure you have complete clarity on the buying process for NRI buyers:\n✅ RERA registered — fully transparent & legally protected\n✅ All major banks approved for NRI home loans\n✅ NRO/NRE account payments accepted\n✅ Power of Attorney can be arranged if needed\n✅ End-to-end documentation support provided\n✅ FEMA compliance fully handled\nWould you like to schedule a call at a time that's convenient for your timezone?",
  busy_buyer_respect_time: "Hi {{1}} Ji,\nI know your schedule must be extremely busy, so I'll keep this brief.\nWe had noted your interest in Krisala × Hiranandani Township, North Hinjewadi.\nWhenever you find 5 minutes to spare, feel free to drop a reply or let us know a preferred time to connect. No pressure at all.",
  zoyaa_density_privacy: "Hello {{1}} Ji,\nDiscover ultra-exclusive low-density living at Krisala × Hiranandani Township.\nThoughtfully designed layouts ensuring maximum privacy, panoramic forest views, and premium architectural finishes.\nLet me know if you would like unit floor plans and detailed pricing sent across."
};

/**
 * Resolves the full human-readable template text for a message.
 * Handles:
 * 1. Messages that already have full text (returns as-is, stripping any "[Template: name]\n" prefix).
 * 2. Messages whose body is "[Template: template_name]" by looking up the template body from availableTemplates, localStorage,
 *    or BUILTIN_TEMPLATE_BODIES, and substituting the parameters from templateData (components or variables).
 */
export function renderTemplateMessageBody(
  body?: string | null,
  templateName?: string | null,
  templateData?: any,
  availableTemplates?: StoredTemplate[]
): string {
  const cleanBody = (body || '').trim();

  // 1. If body already has full content following a "[Template: ...]\n" prefix
  if (cleanBody.startsWith('[Template:')) {
    const newlineIdx = cleanBody.indexOf('\n');
    if (newlineIdx !== -1) {
      const remaining = cleanBody.slice(newlineIdx + 1).trim();
      if (remaining && !remaining.startsWith('[Template:')) {
        return remaining;
      }
    }
  } else if (cleanBody && !cleanBody.startsWith('[Template:')) {
    // Already contains full message text
    return cleanBody;
  }

  // 2. Extract template name
  let tName = (templateName || '').trim();
  if (!tName && cleanBody.startsWith('[Template:')) {
    const match = cleanBody.match(/^\[Template:\s*([^\]]+)\]/i);
    if (match?.[1]) {
      tName = match[1].trim();
    }
  }

  if (!tName) {
    return cleanBody;
  }

  // 3. Find template body from availableTemplates, getLocalTemplates(), or BUILTIN_TEMPLATE_BODIES
  let rawBodyText: string | null = null;

  const tpls = (availableTemplates && availableTemplates.length > 0)
    ? availableTemplates
    : getLocalTemplates();

  const matchedTpl = tpls.find(t => t.name.toLowerCase() === tName.toLowerCase());
  if (matchedTpl?.body_text) {
    rawBodyText = matchedTpl.body_text;
  } else if (BUILTIN_TEMPLATE_BODIES[tName.toLowerCase()] || BUILTIN_TEMPLATE_BODIES[tName]) {
    rawBodyText = BUILTIN_TEMPLATE_BODIES[tName.toLowerCase()] || BUILTIN_TEMPLATE_BODIES[tName];
  }

  if (rawBodyText) {
    let resolved = rawBodyText;

    // Substitute variables from templateData
    const tData = templateData || {};
    const vars = tData.variables || {};
    const comps = Array.isArray(tData.components) ? tData.components : [];
    const bodyComp = comps.find((c: any) => c.type?.toLowerCase() === 'body');
    const params = Array.isArray(bodyComp?.parameters) ? bodyComp.parameters : [];

    // Parameter substitution from components (Meta format)
    if (params.length > 0) {
      params.forEach((p: any, idx: number) => {
        const val = p?.text ?? p?.parameter_name ?? '';
        resolved = resolved.replace(new RegExp(`\\{\\{${idx + 1}\\}\\}`, 'g'), String(val));
      });
    }

    // Parameter substitution from variables object
    if (typeof vars === 'object' && vars !== null) {
      Object.keys(vars).forEach(k => {
        const val = vars[k];
        if (val !== undefined && val !== null) {
          resolved = resolved.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(val));
        }
      });
    }

    // Clean up any remaining unpopulated {{n}} placeholders
    resolved = resolved.replace(/\{\{\d+\}\}/g, '').trim();
    return resolved;
  }

  // Fallback: clean up ugly brackets if no template body found
  return cleanBody || `[Template: ${tName}]`;
}

/**
 * Resolves a preview text for sidebar conversations when the last message is a template
 */
export function resolveConversationPreviewText(
  lastMessageText?: string | null,
  availableTemplates?: StoredTemplate[]
): string {
  if (!lastMessageText) return '';
  const trimmed = lastMessageText.trim();
  if (!trimmed.startsWith('[Template:')) {
    return trimmed;
  }
  return renderTemplateMessageBody(trimmed, null, null, availableTemplates);
}

export interface DispatchTemplateOptions {
  contact: {
    id: string;
    phone_number: string;
    name?: string | null;
  };
  template: StoredTemplate;
  variables?: Record<string, string>;
  renderedBody?: string;
  headerMediaUrl?: string | null;
  headerFilename?: string | null;
}

export interface DispatchTemplateResult {
  success: boolean;
  messageId?: string;
  metaMessageId?: string;
  error?: string;
}

/**
 * Dispatches an approved WhatsApp Template directly to Meta Cloud API and records the message in Supabase.
 * Enforces zero-variable template handling (omits body component) to prevent Meta Error 132000.
 */
export async function dispatchWhatsAppTemplateMessage(
  options: DispatchTemplateOptions
): Promise<DispatchTemplateResult> {
  const cleanPhone = options.contact.phone_number.replace(/\D/g, '');
  if (!cleanPhone) {
    return { success: false, error: 'Recipient phone number is invalid.' };
  }

  // 1. Fetch Meta credentials from database
  const { data: metaSettings } = await supabase
    .from('meta_settings')
    .select('*')
    .limit(1)
    .maybeSingle();

  if (!metaSettings?.phone_number_id || !metaSettings?.access_token) {
    return { success: false, error: 'Meta WhatsApp credentials are not configured in Settings.' };
  }

  // 2. Count expected variables in body
  const varMatches = (options.template.body_text || '').match(/\{\{(\d+)\}\}/g) || [];
  const varIds = Array.from(new Set([
    ...(options.template.variables || []).map(v => v.id),
    ...varMatches.map((m: string) => m.replace(/\D/g, ''))
  ])).filter(Boolean);
  const expectedVarCount = varIds.length;

  // 3. Construct Meta Components
  const componentsPayload: Array<Record<string, unknown>> = [];

  // Header Component (Image, Video, Document)
  if (options.headerMediaUrl && (options.template.header_type === 'IMAGE' || options.template.header_type === 'DOCUMENT' || options.template.header_type === 'VIDEO')) {
    if (options.template.header_type === 'IMAGE') {
      componentsPayload.push({
        type: 'header',
        parameters: [{ type: 'image', image: { link: options.headerMediaUrl } }]
      });
    } else if (options.template.header_type === 'DOCUMENT') {
      componentsPayload.push({
        type: 'header',
        parameters: [{ type: 'document', document: { link: options.headerMediaUrl, filename: options.headerFilename || 'Document.pdf' } }]
      });
    } else if (options.template.header_type === 'VIDEO') {
      componentsPayload.push({
        type: 'header',
        parameters: [{ type: 'video', video: { link: options.headerMediaUrl } }]
      });
    }
  }

  // Body Component: Only attach if template expects 1 or more variables
  if (expectedVarCount > 0) {
    const vars = options.variables || {};
    const sortedVarIds = [...varIds].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    const paramList: Array<{ type: string; text: string }> = sortedVarIds.map((id) => {
      const val = vars[id] !== undefined && vars[id] !== null ? String(vars[id]).trim() : '';
      return { type: 'text', text: val || '-' };
    });
    while (paramList.length < expectedVarCount) {
      paramList.push({ type: 'text', text: '-' });
    }
    if (paramList.length > expectedVarCount) {
      paramList.length = expectedVarCount;
    }
    componentsPayload.push({
      type: 'body',
      parameters: paramList
    });
  }

  // 4. Candidate languages to try in priority order
  const preferredLang = options.template.language || (options.template.name === 'welcome_final_u' ? 'en_IN' : 'en');
  const candidateLangs = Array.from(new Set([preferredLang, 'en_IN', 'en', 'en_US']));

  let metaSuccess = false;
  let metaResData: any = null;
  let lastMetaError: string | null = null;

  for (const lang of candidateLangs) {
    const payload: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'template',
      template: {
        name: options.template.name,
        language: { code: lang },
        ...(componentsPayload.length > 0 ? { components: componentsPayload } : {})
      }
    };

    try {
      const metaRes = await fetch(`https://graph.facebook.com/v21.0/${metaSettings.phone_number_id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${metaSettings.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      metaResData = await metaRes.json();
      if (metaRes.ok && metaResData?.messages?.[0]?.id) {
        metaSuccess = true;
        break;
      } else {
        const errObj = metaResData?.error;
        lastMetaError = errObj?.message
          ? `[Meta Error ${errObj.code}] ${errObj.message}${errObj.error_data?.details ? `: ${errObj.error_data.details}` : ''}`
          : 'Meta delivery failed';
      }
    } catch (err: unknown) {
      lastMetaError = err instanceof Error ? err.message : 'Network error communicating with Meta';
    }
  }

  // 5. Find or create conversation in Supabase
  let convId: string | null = null;
  const { data: conv } = await supabase
    .from('conversations')
    .select('id')
    .eq('contact_id', options.contact.id)
    .maybeSingle();

  if (conv?.id) {
    convId = conv.id;
  } else {
    const { data: newConv } = await supabase
      .from('conversations')
      .insert([{ contact_id: options.contact.id }])
      .select('id')
      .single();
    convId = newConv?.id || null;
  }

  const now = new Date().toISOString();
  const fullBodyText = options.renderedBody || options.template.body_text || `[Template: ${options.template.name}]`;

  // 6. Record message in Supabase
  if (metaSuccess) {
    const wamid = metaResData?.messages?.[0]?.id || null;
    const { data: insertedMsg } = await supabase
      .from('messages')
      .insert([{
        conversation_id: convId,
        contact_id: options.contact.id,
        meta_message_id: wamid,
        direction: 'outbound',
        sender_type: 'agent',
        message_type: 'template',
        body: fullBodyText,
        template_name: options.template.name,
        template_data: {
          template_name: options.template.name,
          language_code: preferredLang,
          components: componentsPayload,
          variables: options.variables || {}
        },
        status: 'sent',
        created_at: now
      }])
      .select('id')
      .single();

    if (convId) {
      await supabase
        .from('conversations')
        .update({
          last_message_text: fullBodyText,
          last_message_at: now
        })
        .eq('id', convId);
    }

    await supabase
      .from('contacts')
      .update({ last_message_at: now })
      .eq('id', options.contact.id);

    return {
      success: true,
      messageId: insertedMsg?.id,
      metaMessageId: wamid
    };
  } else {
    await supabase
      .from('messages')
      .insert([{
        conversation_id: convId,
        contact_id: options.contact.id,
        direction: 'outbound',
        sender_type: 'agent',
        message_type: 'template',
        body: fullBodyText,
        template_name: options.template.name,
        template_data: {
          template_name: options.template.name,
          language_code: preferredLang,
          components: componentsPayload,
          variables: options.variables || {}
        },
        status: 'failed',
        error_message: lastMetaError,
        created_at: now
      }]);

    if (convId) {
      await supabase
        .from('conversations')
        .update({
          last_message_text: `⚠️ [Failed: ${options.template.name}]`,
          last_message_at: now
        })
        .eq('id', convId);
    }

    return {
      success: false,
      error: lastMetaError || 'Failed to dispatch template via Meta API.'
    };
  }
}



