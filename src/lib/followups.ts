import type { CrmLead, Message, CallLog } from '@/types/database';

export type FollowupAnchorType = 'preferred_call_time' | 'site_visit_time' | 'last_message_inactivity';

export interface FollowupStep {
  id: string;
  step_number: number;
  interval_value: number;
  interval_unit: 'hours' | 'days';
  label?: string;
}

export interface FollowupSequence {
  id: string;
  name: string;
  anchor_type: FollowupAnchorType;
  is_enabled: boolean;
  steps: FollowupStep[];
  description: string;
}

export interface FollowupSettings {
  webhook_url: string;
  is_enabled: boolean;
  sequences: FollowupSequence[];
  updated_at?: string;
}

export interface FollowupEventLog {
  id: string;
  lead_id?: string | null;
  contact_id?: string | null;
  contact_name: string;
  phone_number: string;
  anchor_type: FollowupAnchorType;
  step_number: number;
  elapsed_text: string;
  template_sent?: string | null;
  status: 'dispatched' | 'delivered' | 'read' | 'replied' | 'failed';
  dispatched_at: string;
  reply_at?: string | null;
  response_summary?: string | null;
}

export interface FollowupCandidate {
  lead_id: string;
  contact_id: string;
  contact_name: string;
  phone_number: string;
  anchor_type: FollowupAnchorType;
  step_number: number;
  interval_text: string;
  anchor_time: string;
  due_at: string;
  is_due: boolean;
  remaining_text: string;
}

const SETTINGS_STORAGE_KEY = 'livmore_followup_settings_v1';
const LOGS_STORAGE_KEY = 'livmore_followup_logs_v1';

export const DEFAULT_FOLLOWUP_SEQUENCES: FollowupSequence[] = [
  {
    id: 'seq_preferred_call_time',
    name: 'Preferred Call Time Sequence',
    anchor_type: 'preferred_call_time',
    is_enabled: true,
    description: 'Triggers multi-step follow-ups after a scheduled or requested call time has passed.',
    steps: [
      { id: 's1', step_number: 1, interval_value: 1, interval_unit: 'days', label: 'Day 1 Post-Call Check-in' },
      { id: 's2', step_number: 2, interval_value: 3, interval_unit: 'days', label: 'Day 3 Pricing & Brochure Review' },
      { id: 's3', step_number: 3, interval_value: 5, interval_unit: 'days', label: 'Day 5 Site Visit Invitation' },
      { id: 's4', step_number: 4, interval_value: 7, interval_unit: 'days', label: 'Day 7 Plot Reservation Hold' },
      { id: 's5', step_number: 5, interval_value: 10, interval_unit: 'days', label: 'Day 10 Executive Follow-up' },
    ],
  },
  {
    id: 'seq_site_visit_time',
    name: 'Scheduled Site Visit Sequence',
    anchor_type: 'site_visit_time',
    is_enabled: true,
    description: 'Triggers follow-ups following a scheduled or completed walkthrough.',
    steps: [
      { id: 'sv1', step_number: 1, interval_value: 24, interval_unit: 'hours', label: '24h Post-Visit Experience Feedback' },
      { id: 'sv2', step_number: 2, interval_value: 3, interval_unit: 'days', label: 'Day 3 Payment Schedule & Inventory' },
      { id: 'sv3', step_number: 3, interval_value: 7, interval_unit: 'days', label: 'Day 7 Final Plot Confirmation' },
    ],
  },
  {
    id: 'seq_last_message_inactivity',
    name: 'WhatsApp Inactivity Sequence (Last Message)',
    anchor_type: 'last_message_inactivity',
    is_enabled: true,
    description: 'Re-engages leads who stopped replying on WhatsApp after receiving automated or team messages.',
    steps: [
      { id: 'in1', step_number: 1, interval_value: 24, interval_unit: 'hours', label: '24h Silent Window Re-open' },
      { id: 'in2', step_number: 2, interval_value: 48, interval_unit: 'hours', label: '48h Video Walkthrough Teaser' },
      { id: 'in3', step_number: 3, interval_value: 5, interval_unit: 'days', label: 'Day 5 Special Price Benefit' },
    ],
  },
];

export const INITIAL_FOLLOWUP_SETTINGS: FollowupSettings = {
  webhook_url: 'https://webhook.n8n.cloud/webhook/livmore-followup-ai-agent',
  is_enabled: true,
  sequences: DEFAULT_FOLLOWUP_SEQUENCES,
  updated_at: new Date().toISOString(),
};

// Initial logs start empty until actual follow-up events are recorded
export const INITIAL_FOLLOWUP_LOGS: FollowupEventLog[] = [];

// Load Followup Settings
export function getFollowupSettings(): FollowupSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(INITIAL_FOLLOWUP_SETTINGS));
      return INITIAL_FOLLOWUP_SETTINGS;
    }
    const parsed = JSON.parse(raw);
    return parsed.sequences ? parsed : INITIAL_FOLLOWUP_SETTINGS;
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

// Load Followup Event Logs
export function getFollowupEventLogs(): FollowupEventLog[] {
  try {
    const raw = localStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify([]));
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.error('Failed to load followup logs:', e);
    return [];
  }
}

// Log a new Followup Event
export function logFollowupEvent(event: Omit<FollowupEventLog, 'id' | 'dispatched_at'>): FollowupEventLog {
  const current = getFollowupEventLogs();
  const newLog: FollowupEventLog = {
    ...event,
    id: `log-${Date.now()}`,
    dispatched_at: new Date().toISOString(),
  };
  const updated = [newLog, ...current];
  try {
    localStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(updated.slice(0, 100)));
  } catch (e) {
    console.error('Failed to save followup log:', e);
  }
  return newLog;
}

// Format unified conversation string with timestamps and roles
export function formatConversationTranscript(messages: Message[]): string {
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
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
      } catch {
        timeStr = msg.created_at;
      }

      const role =
        msg.direction === 'inbound'
          ? 'Customer'
          : msg.message_type === 'template'
          ? `Template (${msg.template_name || 'Approved Template'})`
          : 'AI Agent / Team';

      const content = msg.body || (msg.media_url ? `[Attachment: ${msg.media_type || 'Media'}]` : '');
      return `[${timeStr}] ${role}: ${content}`;
    })
    .join('\n');
}

// Format call history string
export function formatCallSummaries(calls: CallLog[]): { call_history: string; has_calls: boolean } {
  if (!calls || calls.length === 0) {
    return {
      call_history: 'No calls recorded yet.',
      has_calls: false,
    };
  }

  const formatted = calls.map((c, idx) => {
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
    const status = c.status || 'unknown';
    const summary = c.summary?.trim() || 'Call completed with no summary available.';
    return `Call ${idx + 1} (${dateStr}): Status: ${status} | Duration: ${duration}\nSummary: ${summary}`;
  });

  return {
    call_history: formatted.join('\n\n'),
    has_calls: true,
  };
}

// Derive active candidates based on leads, sequence settings, and past event logs
export function computeFollowupCandidates(
  leads: CrmLead[],
  settings: FollowupSettings,
  logs: FollowupEventLog[]
): FollowupCandidate[] {
  if (!settings.is_enabled || !leads || leads.length === 0) return [];

  const candidates: FollowupCandidate[] = [];
  const now = Date.now();

  for (const lead of leads) {
    if (!lead.contact) continue;

    for (const sequence of settings.sequences) {
      if (!sequence.is_enabled || sequence.steps.length === 0) continue;

      let anchorTimeStr: string | null = null;

      if (sequence.anchor_type === 'preferred_call_time') {
        anchorTimeStr = lead.preferred_call_time || null;
      } else if (sequence.anchor_type === 'site_visit_time') {
        anchorTimeStr =
          lead.custom_variables?.site_visit_time ||
          lead.custom_variables?.site_visit_date ||
          null;
      } else if (sequence.anchor_type === 'last_message_inactivity') {
        anchorTimeStr = lead.contact.last_message_at || null;
      }

      if (!anchorTimeStr) continue;

      const anchorMs = new Date(anchorTimeStr).getTime();
      if (isNaN(anchorMs)) continue;

      // Check which steps have already been dispatched for this lead and anchor
      const dispatchedSteps = logs
        .filter(
          (l) =>
            (l.lead_id === lead.id || l.phone_number === lead.contact?.phone_number) &&
            l.anchor_type === sequence.anchor_type
        )
        .map((l) => l.step_number);

      // Find first step not yet dispatched
      const nextStep = sequence.steps.find((s) => !dispatchedSteps.includes(s.step_number));
      if (!nextStep) continue; // All steps completed

      const stepIntervalMs =
        nextStep.interval_unit === 'hours'
          ? nextStep.interval_value * 3600 * 1000
          : nextStep.interval_value * 24 * 3600 * 1000;

      const dueMs = anchorMs + stepIntervalMs;
      const isDue = now >= dueMs;
      const diffMs = dueMs - now;

      let remainingText = 'Due now';
      if (!isDue) {
        const hoursRemaining = Math.ceil(diffMs / (3600 * 1000));
        if (hoursRemaining < 24) {
          remainingText = `In ${hoursRemaining} ${hoursRemaining === 1 ? 'hour' : 'hours'}`;
        } else {
          const daysRemaining = Math.ceil(diffMs / (24 * 3600 * 1000));
          remainingText = `In ${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'}`;
        }
      }

      candidates.push({
        lead_id: lead.id,
        contact_id: lead.contact_id,
        contact_name: lead.contact.name || lead.title || 'Lead Contact',
        phone_number: lead.contact.phone_number,
        anchor_type: sequence.anchor_type,
        step_number: nextStep.step_number,
        interval_text: `${nextStep.interval_value} ${nextStep.interval_unit === 'hours' ? 'Hours' : 'Days'}`,
        anchor_time: anchorTimeStr,
        due_at: new Date(dueMs).toISOString(),
        is_due: isDue,
        remaining_text: remainingText,
      });
    }
  }

  // Sort candidates: due ones first, then closest due date
  return candidates.sort((a, b) => {
    if (a.is_due && !b.is_due) return -1;
    if (!a.is_due && b.is_due) return 1;
    return new Date(a.due_at).getTime() - new Date(b.due_at).getTime();
  });
}
