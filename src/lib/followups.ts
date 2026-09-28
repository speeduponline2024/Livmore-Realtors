import type { CrmLead, Message, CallLog, CrmNote } from '@/types/database';

export type FollowupAnchorType = 'last_activity_inactivity_24h' | 'preferred_call_time' | 'site_visit_time';

export interface FollowupCandidate {
  lead_id: string;
  contact_id: string;
  contact_name: string;
  phone_number: string;
  stage_name: string;
  budget?: string | null;
  configuration?: string | null;
  last_activity_time: string;
  last_activity_source: 'customer_message' | 'business_message' | 'template' | 'call' | 'created';
  last_activity_description: string;
  due_at: string;
  is_due: boolean;
  remaining_text: string;
  hours_inactive: number;
  is_followup_disabled?: boolean;
}

export interface FollowupActionRecord {
  id: string;
  lead_id: string;
  contact_name: string;
  phone_number: string;
  follow_up_type: 'template' | 'call' | 'none';
  template_name?: string | null;
  call_time?: string | null;
  call_agenda?: string | null;
  reason?: string | null;
  internal_note?: string | null;
  lead_stage?: string | null;
  timestamp: string;
}

export interface FollowupSettings {
  webhook_url: string;
  is_enabled: boolean;
  inactivity_hours: number; // default 24
  updated_at?: string;
}

const SETTINGS_STORAGE_KEY = 'livmore_followup_settings_v2';
const LOGS_STORAGE_KEY = 'livmore_followup_logs_v2';

export function isPlaceholderFollowupUrl(url?: string | null): boolean {
  if (!url || !url.trim() || !url.trim().startsWith('http')) return true;
  if (url.includes('webhook.n8n.cloud/webhook/livmore-followup-ai-agent')) return true;
  return false;
}

export const INITIAL_FOLLOWUP_SETTINGS: FollowupSettings = {
  webhook_url: '',
  is_enabled: true,
  inactivity_hours: 24,
  updated_at: new Date().toISOString(),
};

// Load Followup Settings
export function getFollowupSettings(): FollowupSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(INITIAL_FOLLOWUP_SETTINGS));
      return INITIAL_FOLLOWUP_SETTINGS;
    }
    const parsed = JSON.parse(raw);
    if (isPlaceholderFollowupUrl(parsed.webhook_url)) {
      parsed.webhook_url = '';
    }
    return parsed;
  } catch (e) {
    console.error('Failed to load followup settings:', e);
    return INITIAL_FOLLOWUP_SETTINGS;
  }
}

// Save Followup Settings
export function saveFollowupSettings(settings: FollowupSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    console.error('Failed to save followup settings:', e);
  }
}

// Local storage helpers for FollowupActionRecord
export function getStoredFollowupActions(): FollowupActionRecord[] {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveFollowupAction(action: Omit<FollowupActionRecord, 'id' | 'timestamp'> & { timestamp?: string }): FollowupActionRecord {
  const newRecord: FollowupActionRecord = {
    id: `fa_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    timestamp: action.timestamp || new Date().toISOString(),
    ...action,
  };
  try {
    const existing = getStoredFollowupActions();
    const updated = [newRecord, ...existing].slice(0, 100);
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Failed to save followup action:', e);
  }
  return newRecord;
}

// Extract follow-up actions from leads and custom_variables.followup_history
export function extractFollowupActionsFromLeads(leads: CrmLead[]): FollowupActionRecord[] {
  const actions: FollowupActionRecord[] = [];
  const seenIds = new Set<string>();

  // 1. From lead custom_variables.followup_history
  for (const lead of leads) {
    const history = (lead.custom_variables?.followup_history || []) as any[];
    if (Array.isArray(history) && history.length > 0) {
      for (const item of history) {
        const id = `lead_${lead.id}_round_${item.round || 1}_${item.timestamp || ''}`;
        if (!seenIds.has(id)) {
          seenIds.add(id);
          actions.push({
            id,
            lead_id: lead.id,
            contact_name: lead.contact?.name || lead.title || 'Lead Contact',
            phone_number: lead.contact?.phone_number || '',
            follow_up_type: item.follow_up_type || 'template',
            template_name: item.template_name || null,
            call_time: item.call_time || null,
            call_agenda: item.call_agenda || null,
            reason: item.reason || null,
            internal_note: item.internal_note || null,
            lead_stage: item.lead_stage || null,
            timestamp: item.timestamp || new Date().toISOString(),
          });
        }
      }
    }
  }

  // 2. Merge with locally saved actions
  const localActions = getStoredFollowupActions();
  for (const local of localActions) {
    if (!seenIds.has(local.id)) {
      seenIds.add(local.id);
      actions.push(local);
    }
  }

  // Sort by timestamp descending
  return actions.sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();
    return timeB - timeA;
  });
}


// Calculate the latest activity timestamp across customer messages, outbound messages, templates, and calls
export function getLeadLatestActivity(lead: CrmLead): {
  timestamp: string;
  source: 'customer_message' | 'business_message' | 'template' | 'call' | 'created';
  description: string;
} {
  let latestMs = 0;
  let latestSource: 'customer_message' | 'business_message' | 'template' | 'call' | 'created' = 'created';
  let description = 'Lead created';

  // 1. Lead creation timestamp
  if (lead.created_at) {
    const ms = new Date(lead.created_at).getTime();
    if (!isNaN(ms)) {
      latestMs = ms;
    }
  }

  // 2. Contact last message
  if (lead.contact?.last_message_at) {
    const ms = new Date(lead.contact.last_message_at).getTime();
    if (!isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestSource = 'customer_message';
      description = 'WhatsApp message exchanged';
    }
  }

  // 3. Voice calls
  if (Array.isArray(lead.call_logs) && lead.call_logs.length > 0) {
    for (const c of lead.call_logs) {
      if (c.created_at) {
        const ms = new Date(c.created_at).getTime();
        if (!isNaN(ms) && ms > latestMs) {
          latestMs = ms;
          latestSource = 'call';
          description = `Voice call (${c.status || 'completed'})`;
        }
      }
    }
  }

  // 4. Follow-up history stored in lead.custom_variables.followup_history
  const history = (lead.custom_variables?.followup_history || []) as any[];
  if (Array.isArray(history) && history.length > 0) {
    for (const f of history) {
      if (f.timestamp) {
        const ms = new Date(f.timestamp).getTime();
        if (!isNaN(ms) && ms > latestMs) {
          latestMs = ms;
          if (f.follow_up_type === 'template') {
            latestSource = 'template';
            description = `Template sent: ${f.template_name || 'WhatsApp Template'}`;
          } else if (f.follow_up_type === 'call') {
            latestSource = 'call';
            description = `AI Call scheduled for ${f.call_time ? new Date(f.call_time).toLocaleString() : 'time'}`;
          } else {
            latestSource = 'business_message';
            description = 'Moved to Dormant';
          }
        }
      }
    }
  }

  return {
    timestamp: latestMs > 0 ? new Date(latestMs).toISOString() : (lead.created_at || new Date().toISOString()),
    source: latestSource,
    description,
  };
}

// Compute active candidates based on rolling 24-hour inactivity
export function computeFollowupCandidates(
  leads: CrmLead[],
  settings: FollowupSettings
): FollowupCandidate[] {
  if (!settings.is_enabled || !leads || leads.length === 0) return [];

  const candidates: FollowupCandidate[] = [];
  const now = Date.now();
  const inactivityMs = (settings.inactivity_hours || 24) * 3600 * 1000;

  for (const lead of leads) {
    if (!lead.contact) continue;

    // Do not follow-up if lead is closed-won or already dormant
    const stageSlug = lead.stage?.slug || '';
    if (stageSlug === 'closed-won' || stageSlug === 'dormant' || stageSlug === 'lost') {
      continue;
    }

    const customVars = (lead.custom_variables || {}) as Record<string, any>;
    const isFollowupDisabled = Boolean(
      customVars.disable_followup === true ||
      customVars.disable_inactivity_followup === true ||
      lead.contact?.custom_variables?.disable_followup === true
    );

    const latest = getLeadLatestActivity(lead);
    const anchorMs = new Date(latest.timestamp).getTime();
    if (isNaN(anchorMs)) continue;

    const dueMs = anchorMs + inactivityMs;
    const isDue = now >= dueMs;
    const diffMs = dueMs - now;
    const totalInactiveHours = Math.floor((now - anchorMs) / (3600 * 1000));

    let remainingText = 'Due now';
    if (isFollowupDisabled) {
      remainingText = '24h Auto Disabled';
    } else if (!isDue) {
      const hoursRemaining = Math.max(1, Math.ceil(diffMs / (3600 * 1000)));
      if (hoursRemaining < 24) {
        remainingText = `In ${hoursRemaining} ${hoursRemaining === 1 ? 'hour' : 'hours'}`;
      } else {
        const daysRemaining = Math.ceil(diffMs / (24 * 3600 * 1000));
        remainingText = `In ${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'}`;
      }
    } else {
      remainingText = `Due now (${totalInactiveHours}h inactive)`;
    }

    candidates.push({
      lead_id: lead.id,
      contact_id: lead.contact_id,
      contact_name: lead.contact.name || lead.title || 'Lead Contact',
      phone_number: lead.contact.phone_number,
      stage_name: lead.stage?.name || 'Lead',
      budget: lead.budget,
      configuration: lead.configuration,
      last_activity_time: latest.timestamp,
      last_activity_source: latest.source,
      last_activity_description: latest.description,
      due_at: new Date(dueMs).toISOString(),
      is_due: isDue,
      remaining_text: remainingText,
      hours_inactive: Math.max(0, totalInactiveHours),
      is_followup_disabled: isFollowupDisabled,
    });
  }

  // Sort candidates: due ones first, then longest inactive first
  return candidates.sort((a, b) => {
    if (a.is_due && !b.is_due) return -1;
    if (!a.is_due && b.is_due) return 1;
    return b.hours_inactive - a.hours_inactive;
  });
}

// Single-string conversation history formatter
// Customer -> "Customer", Business/Team -> "Business", Template -> "Business (Template: <name>)"
export function formatUnifiedConversation(messages: Message[]): string {
  if (!messages || messages.length === 0) {
    return 'No conversation messages recorded yet.';
  }

  return messages
    .map((msg) => {
      let timeStr = '';
      try {
        const d = new Date(msg.created_at);
        timeStr = d.toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
      } catch {
        timeStr = msg.created_at;
      }

      let role = 'Customer';
      if (msg.direction === 'outbound' || msg.sender_type === 'agent' || msg.sender_type === 'system') {
        if (msg.message_type === 'template') {
          role = `Business (Template: ${msg.template_name || 'WhatsApp Template'})`;
        } else {
          role = 'Business';
        }
      }

      const content = msg.body || (msg.media_url ? `[Attachment: ${msg.media_type || 'Media'}]` : '');
      return `[${timeStr}] ${role}: ${content}`;
    })
    .join('\n');
}

// Single-string call history formatter
export function formatUnifiedCalls(calls: CallLog[]): string {
  if (!calls || calls.length === 0) {
    return 'No call history recorded yet.';
  }

  return calls
    .map((c, idx) => {
      let dateStr = '';
      try {
        const d = new Date(c.created_at);
        dateStr = d.toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
      } catch {
        dateStr = c.created_at;
      }

      const duration = c.duration_seconds != null ? `${c.duration_seconds}s` : '0s';
      const status = c.status || 'completed';
      const failureReason = (c as any).analysis?.error || (c as any).analysis?.failure_reason || (c as any).analysis?.error_details || (c as any).analysis?.call_error;
      let summary = c.summary?.trim();
      if (!summary) {
        if (status === 'failed') {
          summary = failureReason ? `Call failed: ${failureReason}` : 'Call failed or was not answered by customer.';
        } else {
          summary = 'Call completed with no summary available.';
        }
      } else if (status === 'failed' && failureReason && !summary.includes(String(failureReason))) {
        summary = `${summary} (Diagnostic: ${failureReason})`;
      }
      return `Call ${idx + 1} (${dateStr}): Status: ${status} | Duration: ${duration}\nSummary: ${summary}`;
    })
    .join('\n\n');
}

// Single-string previous follow-ups formatter
// Strictly lists every attribute received from the payload:
// Follow-up Type, Template Message, Call Time, Call Agenda, Reason, Internal Note, Lead Stage
export function formatUnifiedPreviousFollowups(
  followupHistory?: any[],
  notes?: CrmNote[]
): string {
  const entries: Array<{
    round: number;
    timestamp: string;
    follow_up_type: string;
    template_name?: string | null;
    call_time?: string | null;
    call_agenda?: string | null;
    reason?: string | null;
    internal_note?: string | null;
    lead_stage?: string | null;
  }> = [];

  if (Array.isArray(followupHistory) && followupHistory.length > 0) {
    followupHistory.forEach((f, idx) => {
      entries.push({
        round: idx + 1,
        timestamp: f.timestamp || new Date().toISOString(),
        follow_up_type: f.follow_up_type || f.action || 'template',
        template_name: f.template_name || null,
        call_time: f.call_time || null,
        call_agenda: f.call_agenda || null,
        reason: f.reason || null,
        internal_note: f.internal_note || null,
        lead_stage: f.lead_stage || null,
      });
    });
  } else if (notes && notes.length > 0) {
    const actionNotes = notes.filter(n => n.content?.includes('[Follow-up Action'));
    actionNotes.forEach((n, idx) => {
      const content = n.content || '';
      const actionMatch = content.match(/\[Follow-up Action:\s*([^\]]+)\]/i);
      const templateMatch = content.match(/Template:\s*([^\n\r|]+)/i);
      const callTimeMatch = content.match(/(?:Call at|Scheduled Call at)\s*([^\n\r|]+)/i);
      const agendaMatch = content.match(/Agenda:\s*([^\n\r]+)/i);
      const reasonMatch = content.match(/Reason:\s*([^\n\r]+)/i);
      const noteMatch = content.match(/Internal Note:\s*([^\n\r]+)/i);
      const stageMatch = content.match(/(?:Lead Stage|Stage):\s*([^\n\r]+)/i);

      entries.push({
        round: idx + 1,
        timestamp: n.created_at,
        follow_up_type: actionMatch ? actionMatch[1].trim().toLowerCase() : 'template',
        template_name: templateMatch ? templateMatch[1].trim() : null,
        call_time: callTimeMatch ? callTimeMatch[1].trim() : null,
        call_agenda: agendaMatch ? agendaMatch[1].trim() : null,
        reason: reasonMatch ? reasonMatch[1].trim() : null,
        internal_note: noteMatch ? noteMatch[1].trim() : null,
        lead_stage: stageMatch ? stageMatch[1].trim() : null,
      });
    });
  }

  if (entries.length === 0) {
    return 'No previous follow-up recorded yet.';
  }

  return entries
    .map((e) => {
      let dateStr = '';
      try {
        dateStr = new Date(e.timestamp).toLocaleString('en-IN', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
      } catch {
        dateStr = e.timestamp;
      }

      const fType = e.follow_up_type || 'template';
      const tName = e.template_name ? e.template_name : 'N/A';
      const cTime = e.call_time ? e.call_time : 'N/A';
      const cAgenda = e.call_agenda ? e.call_agenda : 'N/A';
      const rReason = e.reason ? e.reason : 'N/A';
      const iNote = e.internal_note ? e.internal_note : 'N/A';
      const lStage = e.lead_stage ? `\n• Lead Stage: ${e.lead_stage}` : '';

      return `Follow-up ${e.round} (${dateStr}):\n• Follow-up Type: ${fType}\n• Template Message: ${tName}\n• Call Time: ${cTime}\n• Call Agenda: ${cAgenda}\n• Reason: ${rReason}\n• Internal Note: ${iNote}${lStage}`;
    })
    .join('\n\n');
}

export interface UnifiedFollowupPayload {
  event: string;
  timestamp: string;
  phone_number: string;
  lead_stage: string;
  source: string;
  contact_name: string;
  budget: string | null;
  configuration: string | null;
  preferred_location: string | null;
  preferred_call_time: string | null;
  conversation_history: string;
  call_history: string;
  previous_followups: string;
  previous_followup_history?: any[];
  trigger: {
    condition: string;
    description: string;
  };
  contact: {
    name: string;
    phone_number: string;
  };
  lead: {
    stage: string;
    source: string;
    budget: string | null;
    configuration: string | null;
    preferred_call_time: string | null;
    custom_variables: Record<string, any>;
  };
  custom_variables: Record<string, any>;
}

export function buildUnifiedFollowupPayload(params: {
  phone_number: string;
  contact_name: string;
  lead_stage: string;
  source?: string | null;
  budget?: string | null;
  configuration?: string | null;
  preferred_location?: string | null;
  preferred_call_time?: string | null;
  conversation_history: string;
  call_history: string;
  previous_followups: string;
  custom_variables?: Record<string, any>;
  trigger_description?: string;
}): UnifiedFollowupPayload {
  const cleanPhone = String(params.phone_number).replace(/\D/g, '');
  const customVars = params.custom_variables || {};
  const leadSource = params.source || customVars.source || customVars.lead_source || 'WhatsApp Inbound';
  const rawFollowupHistory = Array.isArray(customVars.followup_history) ? customVars.followup_history : [];

  return {
    event: 'followup_trigger_due',
    timestamp: new Date().toISOString(),
    phone_number: cleanPhone,
    lead_stage: params.lead_stage || 'Lead',
    source: leadSource,
    contact_name: params.contact_name || 'Customer',
    budget: params.budget || customVars.budget || null,
    configuration: params.configuration || customVars.configuration || null,
    preferred_location: params.preferred_location || customVars.preferred_location || null,
    preferred_call_time: params.preferred_call_time || customVars.call_preferred_time || customVars.preferred_call_time || null,
    conversation_history: params.conversation_history,
    call_history: params.call_history,
    previous_followups: params.previous_followups,
    previous_followup_history: rawFollowupHistory,
    trigger: {
      condition: '24h_inactivity',
      description: params.trigger_description || 'Follow-up triggered: 24 hours of inactivity across all communication',
    },
    contact: {
      name: params.contact_name || 'Customer',
      phone_number: cleanPhone,
    },
    lead: {
      stage: params.lead_stage || 'Lead',
      source: leadSource,
      budget: params.budget || customVars.budget || null,
      configuration: params.configuration || customVars.configuration || null,
      preferred_call_time: params.preferred_call_time || customVars.call_preferred_time || customVars.preferred_call_time || null,
      custom_variables: customVars,
    },
    custom_variables: customVars,
  };
}

// Toggle 24-Hour Automated Follow-up for a specific lead / number
export async function toggleLeadFollowupStatus(
  supabase: any,
  leadId: string,
  disable: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const { data: lead } = await supabase
      .from('crm_leads')
      .select('custom_variables')
      .eq('id', leadId)
      .maybeSingle();

    const updatedVars = {
      ...(lead?.custom_variables || {}),
      disable_followup: disable,
    };

    const { error } = await supabase
      .from('crm_leads')
      .update({
        custom_variables: updatedVars,
        updated_at: new Date().toISOString(),
      })
      .eq('id', leadId);

    if (error) throw error;
    return { success: true };
  } catch (err: any) {
    console.error('Error toggling lead followup status:', err);
    return { success: false, error: err.message };
  }
}
