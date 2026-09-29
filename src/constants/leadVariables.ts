/**
 * Standard Universal Lead Variables for Livmore Realtors CRM
 * Always preserved across resets, sessions, and leads.
 */
export const DEFAULT_UNIVERSAL_VARIABLES: string[] = [
  'full_name',
  'first_name',
  'last_name',
  'budget_range',
  'preferred_config',
  'property_type',
  'preferred_location',
  'preferred_area',
  'current_location',
  'purchase_timeline',
  'purpose',
  'lead_temperature',
  'source',
  'lead_stage',
  'conversation_stage',
  'lifestyle_priority',
  'preferred_call_time',
  'site_visit_time',
  'site_visit_datetime',
  'site_visit_date',
  'site_visit_time_12h',
  'site_visit_slot',
  'site_visit_scheduled',
  'brochure',
  'brochure_sent',
  'followup_branch',
  'escalation_required',
];

export const getStoredUniversalKeys = (): string[] => {
  try {
    const saved = localStorage.getItem('livmore_universal_lead_variables');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Merge with defaults to ensure none of the core variables (including site_visit_time and preferred_call_time) are ever missing
        const set = new Set([...DEFAULT_UNIVERSAL_VARIABLES, ...parsed.filter((k: unknown) => typeof k === 'string' && k && k !== 'first_inquiry')]);
        return Array.from(set);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_UNIVERSAL_VARIABLES;
};
