import { useState, useEffect } from 'react';
import { 
  Zap, 
  Copy, 
  Check, 
  Key, 
  Send, 
  Code2, 
  RefreshCw, 
  ShieldCheck,
  Terminal,
  Sparkles,
  Eye,
  EyeOff,
  Wand2,
  PhoneCall,
  Bell,
  Users,
  Plus,
  Trash2,
  UserPlus,
  Phone,
  User,
} from 'lucide-react';
import { supabase, getAutomationApiUrl } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import type { AutomationSettings, TeamNotificationRecipient } from '@/types/database';

interface AutomationHubProps {
  automationSettings: AutomationSettings | null;
  onSettingsUpdated: () => void;
}

export const AutomationHub: React.FC<AutomationHubProps> = ({
  automationSettings,
  onSettingsUpdated,
}) => {
  const [outboundUrl, setOutboundUrl] = useState(automationSettings?.outbound_webhook_url || '');
  const [isEnabled, setIsEnabled] = useState(automationSettings?.is_outbound_enabled ?? true);
  const [inboundApiKey, setInboundApiKey] = useState(
    automationSettings?.inbound_api_key || 'liv_sec_53227e83b0416803263b1e1f645c302b'
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingApiKey, setIsSavingApiKey] = useState(false);
  const [isPinging, setIsPinging] = useState(false);
  const [isTestingInbound, setIsTestingInbound] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Multi-Recipient Team Member WhatsApp Alerts State
  const [recipients, setRecipients] = useState<TeamNotificationRecipient[]>(() => {
    if (automationSettings?.team_notification_recipients && Array.isArray(automationSettings.team_notification_recipients)) {
      return automationSettings.team_notification_recipients;
    }
    if (automationSettings?.team_call_notification_phone) {
      return [{
        id: '1',
        name: 'Primary Team Member',
        phone: automationSettings.team_call_notification_phone,
        is_enabled: automationSettings.is_team_call_notification_enabled ?? true,
      }];
    }
    return [];
  });

  const [isTeamNotificationEnabled, setIsTeamNotificationEnabled] = useState(
    automationSettings?.is_team_call_notification_enabled ?? true
  );
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [isSavingTeamAlert, setIsSavingTeamAlert] = useState(false);
  const [testingRecipientId, setTestingRecipientId] = useState<string | null>(null);

  const inboundEndpoint = getAutomationApiUrl();

  useEffect(() => {
    if (automationSettings?.inbound_api_key) {
      setInboundApiKey(automationSettings.inbound_api_key);
    }
    if (automationSettings?.outbound_webhook_url !== undefined) {
      setOutboundUrl(automationSettings.outbound_webhook_url || '');
    }
    if (automationSettings?.is_outbound_enabled !== undefined) {
      setIsEnabled(automationSettings.is_outbound_enabled);
    }
    if (automationSettings?.team_notification_recipients && Array.isArray(automationSettings.team_notification_recipients)) {
      setRecipients(automationSettings.team_notification_recipients);
    } else if (automationSettings?.team_call_notification_phone) {
      setRecipients([{
        id: '1',
        name: 'Primary Team Member',
        phone: automationSettings.team_call_notification_phone,
        is_enabled: automationSettings.is_team_call_notification_enabled ?? true,
      }]);
    }
    if (automationSettings?.is_team_call_notification_enabled !== undefined) {
      setIsTeamNotificationEnabled(automationSettings.is_team_call_notification_enabled);
    }
  }, [automationSettings]);

  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();

  const copyToClipboard = (text: string, keyName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyName);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const generateNewApiKey = () => {
    const chars = '0123456789abcdef';
    let randomHex = '';
    for (let i = 0; i < 32; i++) {
      randomHex += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const newKey = `liv_sec_${randomHex}`;
    setInboundApiKey(newKey);
    toastSuccess('New API key generated! Click "Save Secret Key" to activate it.');
  };

  const handleSaveInboundKey = async () => {
    if (!inboundApiKey.trim()) {
      toastWarning('API key cannot be empty.');
      return;
    }
    setIsSavingApiKey(true);
    try {
      const { error } = await supabase
        .from('automation_settings')
        .update({
          inbound_api_key: inboundApiKey.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', automationSettings?.id);

      if (error) throw error;
      onSettingsUpdated();
      toastSuccess('Inbound API Key saved and activated successfully!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error updating API key';
      toastError(`Failed to save: ${msg}`);
    } finally {
      setIsSavingApiKey(false);
    }
  };

  const handleTestInboundAuth = async () => {
    setIsTestingInbound(true);
    try {
      const response = await fetch(inboundEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': inboundApiKey.trim(),
        },
        body: JSON.stringify({ action: 'get_call_history', phone_number: '919876543210' }),
      });
      const data = await response.json();
      if (response.ok && data.success !== false) {
        toastSuccess('Inbound API authentication verified! Key is 100% active and connected.');
      } else if (response.status === 401) {
        toastError(data.error || 'Authentication failed (401 Unauthorized). Please save the key first.');
      } else {
        toastError(data.error || 'Authentication test failed.');
      }
    } catch (err) {
      console.error('Inbound test error:', err);
      toastError('Connection failed. Please ensure edge function is reachable.');
    } finally {
      setIsTestingInbound(false);
    }
  };

  const handleSaveOutbound = async () => {
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('automation_settings')
        .update({
          outbound_webhook_url: outboundUrl.trim() || null,
          is_outbound_enabled: isEnabled,
          updated_at: new Date().toISOString(),
        })
        .eq('id', automationSettings?.id);

      if (error) throw error;
      onSettingsUpdated();
      toastSuccess('Automation settings updated successfully!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error updating settings';
      toastError(`Failed to save: ${msg}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddRecipient = () => {
    const trimmedName = newMemberName.trim();
    let cleanPhone = newMemberPhone.replace(/\D/g, '');
    if (!trimmedName) {
      toastWarning('Please enter a team member name.');
      return;
    }
    if (cleanPhone.length < 10) {
      toastWarning('Please enter a valid WhatsApp phone number (minimum 10 digits).');
      return;
    }
    if (cleanPhone.length === 10) {
      cleanPhone = `91${cleanPhone}`;
    }

    const newRec: TeamNotificationRecipient = {
      id: `tm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: trimmedName,
      phone: cleanPhone,
      is_enabled: true,
      notify_on_call: true,
      notify_on_site_visit: true,
    };

    setRecipients(prev => [...prev, newRec]);
    setNewMemberName('');
    setNewMemberPhone('');
    toastSuccess(`Added ${trimmedName}. Click "Save All Team Members" to persist.`);
  };

  const handleToggleRecipient = (id: string) => {
    setRecipients(prev =>
      prev.map(r => (r.id === id ? { ...r, is_enabled: !r.is_enabled } : r))
    );
  };

  const handleDeleteRecipient = (id: string) => {
    setRecipients(prev => prev.filter(r => r.id !== id));
    toastSuccess('Member removed. Click "Save All Team Members" to save.');
  };

  const handleSaveTeamAlert = async () => {
    setIsSavingTeamAlert(true);
    try {
      const activePhones = recipients.filter(r => r.is_enabled).map(r => r.phone);
      const fallbackPhone = activePhones[0] || recipients[0]?.phone || null;

      const { error } = await supabase
        .from('automation_settings')
        .update({
          team_notification_recipients: recipients,
          team_call_notification_phone: fallbackPhone,
          is_team_call_notification_enabled: isTeamNotificationEnabled,
          updated_at: new Date().toISOString(),
        })
        .eq('id', automationSettings?.id);

      if (error) throw error;

      localStorage.setItem('livmore_team_recipients_cache', JSON.stringify(recipients));

      onSettingsUpdated();
      toastSuccess('Team notification members & settings saved successfully!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error updating team notification settings';
      toastError(`Failed to save: ${msg}`);
    } finally {
      setIsSavingTeamAlert(false);
    }
  };

  const handleTestRecipient = async (rec: TeamNotificationRecipient) => {
    setTestingRecipientId(rec.id);
    try {
      const response = await fetch(inboundEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': inboundApiKey.trim(),
        },
        body: JSON.stringify({
          action: 'test_team_call_alert',
          phone_number: rec.phone,
          name: rec.name,
          appointment_type: 'site_visit',
        }),
      });
      const data = await response.json();
      if (response.ok && data.success) {
        toastSuccess(`Test alert dispatched to ${rec.name} (${rec.phone})! Check WhatsApp.`);
      } else {
        toastError(data.error || 'Failed to dispatch test alert. Ensure 24-hr message window is open.');
      }
    } catch (err) {
      console.error('Test team alert error:', err);
      toastError('Connection error sending test alert.');
    } finally {
      setTestingRecipientId(null);
    }
  };

  const handleTestPing = async () => {
    if (!outboundUrl.trim()) {
      toastWarning('Please enter an Outbound Webhook URL first.');
      return;
    }
    setIsPinging(true);
    try {
      const testPayload = {
        event: 'ping_test',
        timestamp: new Date().toISOString(),
        message: 'Livmore Realtors webhook connectivity test to n8n / Zapier',
        source: 'dashboard_manual_ping',
      };

      await fetch(outboundUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(testPayload),
        mode: 'no-cors', // standard for outbound webhook ping
      });

      toastSuccess('Ping test dispatched! Check your n8n / external webhook execution history.');
    } catch (err) {
      console.error('Ping test failed:', err);
      toastError('Ping dispatch encountered a network error. Ensure your URL is valid.');
    } finally {
      setIsPinging(false);
    }
  };

  // Pre-configured JSON Payload Examples
  const payloadExamples = [
    {
      id: 'outbound',
      title: '1. Outbound Payload (What your n8n workflow receives)',
      desc: 'When an incoming message arrives from a customer on WhatsApp, our platform automatically forwards this JSON to your Outbound Webhook URL.',
      method: 'POST',
      url: undefined,
      rules: undefined,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'whatsapp_message_received',
        timestamp: '2026-09-19T10:30:00.000Z',
        contact: {
          id: '1a2b3c-4d5e-6f7g-8h9i',
          phone_number: '919876543210',
          name: 'Rahul Sharma',
        },
        lead_id: '9z8y7x-6w5v-4u3t-2s1r',
        message: {
          id: 'wamid.HBgMOTE5ODc2NTQzMjEwFQIAEhgUM0EBMEQ5MUQyMzg4MjQyMkZGAA==',
          type: 'text',
          body: 'Hi, I am interested in a 2BHK apartment in Whitefield with budget around 1.2 Cr.',
          timestamp: '1789812345',
        },
      }, null, 2),
    },
    {
      id: 'inbound_send_text',
      title: '2. Inbound Payload - Send Plain Text Reply',
      desc: 'Call our API from n8n (HTTP Request Node) to send a direct WhatsApp message to the customer.',
      method: 'POST',
      url: inboundEndpoint,
      rules: undefined,
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
      },
      body: JSON.stringify({
        action: 'send_message',
        phone_number: '919876543210',
        message: 'Hello Rahul! We have 3 ready-to-move 2BHK options in Whitefield within ₹1.2 Cr. Can I share the project brochure?',
      }, null, 2),
    },
    {
      id: 'inbound_header_vars',
      title: '3. Inbound Payload - Mobile Number & Action in Headers (Pure Variables in Body)',
      desc: 'Send your customer mobile number and action directly inside HTTP headers. Your JSON body remains 100% clean, containing only your lead parameters and variables!',
      method: 'POST',
      url: inboundEndpoint,
      rules: [
        '📱 Header Phone Matching: Pass X-Phone-Number (or X-Mobile-Number) in HTTP headers as your unique customer identifier.',
        '⚡ Header Action: Pass X-Action: update_lead in headers, or omit it (defaults automatically when phone header is present).',
        '📦 Pure Variables in Body: The JSON body contains only your lead parameters and values without needing system boilerplate.',
        '🛡️ Auto Lead Creation: If a lead does not exist yet for this mobile number, the system automatically creates the contact and CRM lead.',
      ],
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
        'X-Phone-Number': '919876543210',
        'X-Action': 'update_lead',
      },
      body: JSON.stringify({
        carpet_area: '1650 sqft',
        budget: '₹1.5 - ₹1.8 Cr',
        loan_required: 'Pre-approved HDFC',
        parking_slots: 2,
        preferred_call_time: '2026-09-25T14:30:00',
        balcony_view: 'Lake View',
        possession_date: 'March 2027',
      }, null, 2),
    },
    {
      id: 'inbound_update_lead',
      title: '4. Inbound Payload - All-in-Body Format (Variables + Phone Number in JSON)',
      desc: 'If your automation workflow prefers sending everything inside the JSON body, you can also include action and phone_number directly in the request body.',
      method: 'POST',
      url: inboundEndpoint,
      rules: [
        '✨ Zero Predefined Restrictions: Send any keys you need (carpet_area, loan_required, parking_slots, etc.).',
        '🔄 Smart Overwrite: If a key exists and receives a non-empty value, the parameter is updated.',
        '🛡️ Empty Preservation: If a key is sent as "" or null, existing CRM data is strictly PRESERVED and not erased.',
        '🚀 Duplicate Prevention: Dynamic parameters are merged cleanly without duplicating keys.',
      ],
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
      },
      body: JSON.stringify({
        action: 'update_lead',
        phone_number: '919876543210',
        stage_slug: 'site-visit-scheduled', // Optional: move stage
        // Standard Lead Variables (Empty strings will NOT overwrite existing values)
        configuration: '3BHK',
        budget: '₹1.5 - ₹1.8 Cr',
        preferred_location: 'Whitefield, Bangalore',
        timeline: 'Immediate (Next 30 days)',
        // Custom Dynamic Parameters (Send ANY key-value pairs at top-level or in custom_variables)
        carpet_area: '1650 sqft',
        loan_required: 'Yes, Pre-approved HDFC',
        parking_slots: 2,
        family_size: 4,
        possession_date: 'March 2027',
        custom_variables: {
          sea_view_facing: true,
          amenities_requested: 'Clubhouse, Swimming Pool',
          broker_internal_memo: 'Client confirmed Saturday site visit'
        }
      }, null, 2),
    },
    {
      id: 'inbound_call_schedule',
      title: '5. Inbound Payload - Schedule ElevenLabs AI Voice Call (Preferred Call Time)',
      desc: 'Send preferred_call_time to automatically schedule an outbound conversational AI phone call via ElevenLabs. The backend parses all standard datetime formats and sets call_status to pending.',
      method: 'POST',
      url: inboundEndpoint,
      rules: [
        '📅 Format 1 (Recommended ISO 8601): "2026-09-25T14:30:00" or with timezone "2026-09-25T14:30:00+05:30".',
        '⏱️ Format 2 (UTC ISO): "2026-09-25T09:00:00.000Z".',
        '🗓️ Format 3 (SQL Datetime): "2026-09-25 14:30:00".',
        '⚡ Format 4 (Unix Timestamp): 1790327400000 (ms) or 1790327400 (seconds).',
        '💡 Dual Variable Support: Send either "preferred_call_time" or "call_preferred_time". Both seamlessly map to the calling system.',
        '🤖 Automated Voice Calling: Backend sets call_status="pending" and triggers the ElevenLabs Voice Agent at the scheduled time.',
        '🔔 Instant Team WhatsApp Alert: When preferred_call_time is updated by an AI agent or API, the system automatically sends a WhatsApp alert with lead variables and an AI chat summary to your configured team member.'
      ],
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
        'X-Phone-Number': '919876543210',
      },
      body: JSON.stringify({
        action: 'update_lead',
        priority: 'urgent',
        preferred_call_time: '2026-09-25T14:30:00', // <-- Accepted Format: ISO 8601 string
        // Additional context sent to the AI Voice Agent
        discussion_topic: '3BHK Prestige Lakeside Habitat brochure review',
        client_availability: 'Afternoon 2:30 PM to 4:00 PM',
        custom_variables: {
          voice_agent_notes: 'Customer requested callback specifically on Friday 2:30 PM'
        }
      }, null, 2),
    },
    {
      id: 'inbound_send_template',
      title: '6. Inbound Payload - Send Pre-Approved Meta Template (Locked Media & Variables)',
      desc: 'Trigger approved WhatsApp templates programmatically from n8n or automations. You only need to pass the template_name and dynamic variables—the platform automatically attaches the locked media header (PDF, image, or video) and interactive buttons configured at approval time.',
      method: 'POST',
      url: inboundEndpoint,
      rules: [
        '🔒 Locked Media Asset Guarantee: If the template was created with an Image, PDF Brochure, or Video header, our backend automatically attaches that locked media file. n8n does NOT need to pass media URLs.',
        '🔘 Pre-configured Action Buttons: Quick Reply buttons, phone call buttons, and website links configured during template creation are automatically preserved and dispatched.',
        '🔀 Flexible Variables Format: Send dynamic variables as a dictionary {"1": "Rahul", "2": "Phase 1 Plots"} or as an array ["Rahul", "Phase 1 Plots"]. The backend maps them directly into the Meta body parameters.',
        '⚡ 24-Hour Window & Live Chat: Can be sent anytime—both within active customer conversations and to re-engage after the 24-hour Meta customer care window has closed.',
        '🛠️ Optional Override: If you want to dynamically override the media for a specific lead, you can optionally pass "header_media_url": "https://..." in the payload.',
        '🔄 Backward Compatible: Low-level Meta "components" array is also accepted if you prefer manual parameter assembly.'
      ],
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
      },
      body: JSON.stringify({
        action: 'send_template',
        phone_number: '919876543210',
        template_name: 'livmore_brochure_invite',
        language_code: 'en_US',
        // Dynamic body variables (auto-substituted into {{1}}, {{2}}, etc.)
        variables: {
          '1': 'Customer Name',
          '2': 'Luxury Villa Plots'
        },
        // Note: Header image/PDF & interactive buttons are automatically attached by the platform!
      }, null, 2),
    },
    {
      id: 'inbound_get_call_history',
      title: '7. GET Request - Get Call History & Summaries by Phone Number',
      desc: 'Send a GET request with a phone number to fetch all past AI call records and a unified chronological summary variable. If no calls have happened yet, the summary variable returns "No calls have happened yet".',
      method: 'GET',
      url: `${inboundEndpoint}?action=get_call_history&phone=919876543210`,
      rules: [
        '🔍 Phone Query: Pass ?phone=919876543210 or ?phone_number=... in the URL query parameters or as X-Phone-Number in headers.',
        '🔑 API Key: Pass X-API-Key header or ?api_key=... in the query parameters.',
        '📦 Unified Summary Variable: Returns "call_history_summary" (also accessible as "call_summary" and "call_history") containing all past calls chronologically: "Call 1 (Date): ... \\n\\n Call 2 (Date): ...".',
        '⚡ Zero Calls Fallback: If no calls have been made to this number yet, the summary variable returns "No calls have happened yet".',
        '📊 Structured Array: Also returns "calls" array with duration, status, recording URL, and full transcripts.'
      ],
      headers: {
        'X-API-Key': inboundApiKey,
      },
      body: JSON.stringify({
        success: true,
        phone_number: '919876543210',
        total_calls: 2,
        call_history_summary: "Call 1 (Sep 18, 2026, 02:30 PM):\nStatus: completed | Duration: 45s\nSummary: User confirmed interest in 2 BHK in Baner, budget 75-80 Lakhs.\n\nCall 2 (Sep 19, 2026, 11:15 AM):\nStatus: completed | Duration: 120s\nSummary: Agent followed up. User scheduled site visit for Saturday at 4 PM.",
        call_summary: "Call 1 (Sep 18, 2026, 02:30 PM)...",
        call_history: "Call 1 (Sep 18, 2026, 02:30 PM)...",
        calls: [
          {
            id: "d4b8...",
            call_number: 1,
            created_at: "2026-09-18T09:00:00.000Z",
            status: "completed",
            duration_seconds: 45,
            summary: "User confirmed interest in 2 BHK in Baner, budget 75-80 Lakhs.",
            recording_url: "https://.../audio"
          }
        ]
      }, null, 2),
    },
    {
      id: 'outbound_followup_trigger',
      title: '8. Outbound Payload - Smart Follow-up & Re-Engagement Trigger (Sent to your n8n AI Agent)',
      desc: 'When a multi-step sequence interval matures (e.g., 24h, 3 days, 5 days, 7 days, 10 days post-call, post-visit, or after WhatsApp inactivity), our platform automatically dispatches this payload with full conversation transcripts and call summaries to your n8n webhook URL.',
      method: 'POST',
      url: outboundUrl || 'https://webhook.n8n.cloud/webhook/livmore-followup-ai-agent',
      rules: [
        '⏰ Multi-Anchor Triggers: Fired automatically based on Preferred Call Time, Scheduled Site Visit Date, or WhatsApp Inactivity.',
        '💬 Unified Conversation History: "all_conversation" provides a single chronological text string with timestamps and clear role attribution ([Customer], [AI Agent / Team], [Template: name]).',
        '🎙️ Clean Call Summaries (Zero Audio Bloat): "call_history" aggregates all past AI call durations and outcomes as text—no bulky audio attachments, allowing lightweight, instant LLM processing.',
        '🔄 Complete Return Loop: Your n8n agent parses the context, selects an approved Meta template, and calls POST automation-api with action: "send_template" and dynamic variables.',
        '⚡ Locked Media Guarantee: When n8n triggers send_template, pre-approved media headers (PDF brochures, images) and buttons are automatically attached by the platform.'
      ],
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Livmore-Followup-Engine/1.0',
      },
      body: JSON.stringify({
        event: 'followup_trigger_due',
        timestamp: '2026-09-21T10:30:00.000Z',
        trigger: {
          anchor_type: 'preferred_call_time',
          step_number: 1,
          elapsed_text: '24 Hours',
          description: 'Follow-up triggered based on Preferred Call Time (24 Hours post-call)',
        },
        contact: {
          id: '1a2b3c-4d5e-6f7g-8h9i',
          name: 'Lead Name',
          phone_number: '919876543210',
        },
        lead: {
          id: '9z8y7x-6w5v-4u3t-2s1r',
          title: 'Lead Name - Luxury Villa Plots',
          stage: 'Call Completed',
          budget: '₹1.2 Cr',
          configuration: 'Villa Plot',
          preferred_call_time: '2026-09-20T10:30:00+05:30',
          custom_variables: {
            preferred_location: 'Prime Belt',
            timeline: 'Next 30 days',
          },
        },
        all_conversation: '[Sep 20, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 20, 10:32 AM] Template (livmore_brochure_invite): Thank you for your interest in Livmore Realtors! Here is the latest project brochure.\n[Sep 20, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 20, 11:20 AM] AI Agent / Team: We have construction-linked and flexible milestone plans.',
        call_history: 'Call 1 (Sep 20, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.',
        has_calls: true,
      }, null, 2),
    },
    {
      id: 'inbound_ingest_lead',
      title: '9. Inbound Payload - Ingest Lead & Smart Conditional Template Dispatch',
      desc: 'Send lead data from Facebook Lead Ads, Google Forms, Website inquiries, or your automation tools. All variables (standard + custom) are stored in CRM first. If a template_name is specified, the system checks whether prior chat history exists. If previous chat exists, template dispatch is skipped to prevent duplicate messaging. If no chat exists (or brand new lead), the pre-approved WhatsApp template is automatically dispatched with stored variables and locked media.',
      method: 'POST',
      url: inboundEndpoint,
      rules: [
        '📋 Ingest & Variable Storage First: Lead name, phone number, and all custom/CRM variables (budget, configuration, location, custom keys) are stored and updated in CRM first.',
        '🛡️ Anti-Spam Chat History Check: If the lead already exists and has past WhatsApp chat messages, template sending is automatically SKIPPED with a descriptive skip_reason.',
        '🚀 First-Touch Auto-Dispatch: If the lead is brand new or has 0 chat messages, the Meta WhatsApp template is immediately dispatched to engage the customer.',
        '🔒 Locked Media Guarantee: Image, PDF brochure, or Video headers pre-approved on the template are automatically attached by the platform.',
        '🔀 Smart Variable Resolution: Template placeholders ({{1}}, {{2}}) automatically resolve using the freshly stored lead variables or template variable mappings.',
        '💬 Chat Logging: Dispatched templates are instantly recorded in the Live Chat and conversations feed.'
      ],
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': inboundApiKey,
      },
      body: JSON.stringify({
        action: 'ingest_lead', // Aliases: "create_lead", "add_lead", "inbound_lead"
        phone_number: '919876543210',
        name: 'Rahul Sharma',
        stage_slug: 'new-leads', // Optional: assign CRM stage
        // Optional Template: Dispatched ONLY if NO prior chat history exists!
        template_name: 'livmore_welcome_brochure',
        language_code: 'en_US',
        // Lead Variables (Stored in CRM & used to resolve {{1}}, {{2}}, etc.)
        configuration: '3BHK',
        budget: '₹1.5 - ₹1.8 Cr',
        preferred_location: 'Whitefield, Bangalore',
        timeline: 'Next 30 days',
        // Any custom variables (unrestricted)
        carpet_area: '1650 sqft',
        lead_source: 'Facebook Ads',
        campaign_name: 'Bangalore Luxury Homes Q3',
        // Optional explicit template variable overrides:
        template_variables: {
          '1': 'Rahul',
          '2': '3BHK Luxury Apartments'
        }
      }, null, 2),
    },
  ];

  const getCurlCommand = (ex: typeof payloadExamples[0]) => {
    if (!ex.url) return '';
    const method = ex.method || 'POST';
    const headersList = Object.entries(ex.headers || {})
      .map(([k, v]) => `  -H "${k}: ${v}"`)
      .join(' \\\n');
    if (method === 'GET') {
      return `curl -X GET "${ex.url}"${headersList ? ` \\\n${headersList}` : ''}`;
    }
    return `curl -X POST "${ex.url}" \\\n${headersList} \\\n  -d '${ex.body.replace(/'/g, "'\\''")}'`;
  };

  return (
    <div className="w-full px-6 lg:px-10 py-8 space-y-8">
      
      {/* Header Banner */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm">
        <div className="flex items-center space-x-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shadow-sm">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-display font-semibold text-foreground tracking-tight">Automation Hub (n8n, Zapier & AI Agents)</h1>
            <p className="text-xs text-muted-foreground font-sans">
              Connect external AI agents and low-code workflows to automatically ingest messages, dispatch WhatsApp replies, and update the Real Estate CRM.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Card 1: Outbound Forwarding (WhatsApp -> n8n) */}
        <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-display font-semibold text-foreground">Outbound Webhook (To n8n)</h2>
                <p className="text-xs text-muted-foreground font-sans">Forward all incoming WhatsApp messages to your n8n workflow</p>
              </div>
            </div>

            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-10 h-5 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
            </label>
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1.5">
              n8n Webhook URL
            </label>
            <input
              type="url"
              placeholder="https://n8n.yourdomain.com/webhook/whatsapp-inbound"
              value={outboundUrl}
              onChange={(e) => setOutboundUrl(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={handleTestPing}
              disabled={isPinging}
              className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 cursor-pointer"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", isPinging && "animate-spin text-primary")} />
              <span>Test Ping Webhook</span>
            </button>

            <button
              type="button"
              onClick={handleSaveOutbound}
              disabled={isSaving}
              className="px-4 py-2 rounded-lg bg-primary hover:brightness-110 text-primary-foreground text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              {isSaving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </div>

        {/* Card 2: Inbound API Credentials (n8n -> Livmore Realtors Dashboard) */}
        <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center">
              <Key className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-display font-semibold text-foreground">Inbound Automation API Credentials</h2>
              <p className="text-xs text-muted-foreground font-sans">Provide these to your external AI Agent or n8n HTTP Request node</p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-foreground">API Endpoint URL</label>
              <button
                onClick={() => copyToClipboard(inboundEndpoint, 'url')}
                className="text-xs text-primary hover:underline flex items-center space-x-1 font-semibold cursor-pointer"
              >
                {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <input
              type="text"
              readOnly
              value={inboundEndpoint}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground select-all"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-foreground">Inbound Secret API Key (Header: X-API-Key)</label>
              <div className="flex items-center space-x-3">
                <button
                  type="button"
                  onClick={generateNewApiKey}
                  className="text-xs text-muted-foreground hover:text-foreground flex items-center space-x-1 font-medium cursor-pointer"
                  title="Generate a secure random API secret"
                >
                  <Wand2 className="w-3 h-3 text-primary" />
                  <span>Generate Key</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyToClipboard(inboundApiKey, 'api_key')}
                  className="text-xs text-primary hover:underline flex items-center space-x-1 font-semibold cursor-pointer"
                >
                  {copiedKey === 'api_key' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'api_key' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={inboundApiKey}
                onChange={(e) => setInboundApiKey(e.target.value)}
                placeholder="liv_sec_..."
                className="w-full pl-3.5 pr-10 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground select-all focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={handleTestInboundAuth}
              disabled={isTestingInbound}
              className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 cursor-pointer"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", isTestingInbound && "animate-spin text-primary")} />
              <span>{isTestingInbound ? 'Testing...' : 'Test Connection'}</span>
            </button>

            <button
              type="button"
              onClick={handleSaveInboundKey}
              disabled={isSavingApiKey}
              className="px-4 py-2 rounded-lg bg-primary hover:brightness-110 text-primary-foreground text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5"
            >
              <Key className="w-3.5 h-3.5" />
              <span>{isSavingApiKey ? 'Saving...' : 'Save Secret Key'}</span>
            </button>
          </div>

          <div className="pt-1 flex items-center space-x-2 text-[11px] text-muted-foreground">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Authenticated via HTTP Header: <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono font-bold">X-API-Key</code> or <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono font-bold">Authorization: Bearer &lt;key&gt;</code></span>
          </div>
        </div>

        {/* Card 3: Multi-Team Member WhatsApp Appointment Alerts */}
        <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-6 lg:col-span-2">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/50">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-500 flex items-center justify-center shadow-xs">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <h2 className="text-base font-display font-semibold text-foreground">
                    Team Member Appointment Alerts (WhatsApp Instant Notification)
                  </h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20">
                    Live Dispatch
                  </span>
                </div>
                <p className="text-xs text-muted-foreground font-sans">
                  Whenever an AI agent or automation schedules or updates a preferred call time or site visit, automatically dispatch lead details, CRM variables, and AI WhatsApp chat summaries to all active team numbers.
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-4 self-start sm:self-center">
              <div className="flex items-center space-x-2.5">
                <span className="text-xs font-semibold text-muted-foreground">
                  {isTeamNotificationEnabled ? 'Alerts Active' : 'Alerts Paused'}
                </span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isTeamNotificationEnabled}
                    onChange={(e) => setIsTeamNotificationEnabled(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-600"></div>
                </label>
              </div>

              <button
                type="button"
                onClick={handleSaveTeamAlert}
                disabled={isSavingTeamAlert}
                className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center space-x-1.5"
              >
                <Check className={cn("w-3.5 h-3.5", isSavingTeamAlert && "animate-spin")} />
                <span>{isSavingTeamAlert ? 'Saving...' : 'Save All Team Members'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-1">
            {/* Left 7 cols: Team Members List & Add Form */}
            <div className="lg:col-span-7 space-y-5">
              {/* Add New Team Member Form */}
              <div className="p-4 rounded-xl border border-purple-500/20 bg-purple-500/5 space-y-3">
                <div className="flex items-center space-x-2 text-xs font-semibold text-foreground">
                  <UserPlus className="w-4 h-4 text-purple-400" />
                  <span>Add New Team Member</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                      Member Name
                    </label>
                    <div className="relative">
                      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                        <User className="w-3.5 h-3.5 text-purple-400" />
                      </div>
                      <input
                        type="text"
                        placeholder="e.g. Rahul Sharma"
                        value={newMemberName}
                        onChange={(e) => setNewMemberName(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-background border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-purple-500/40"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                      WhatsApp Phone
                    </label>
                    <div className="relative">
                      <div className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                        <Phone className="w-3.5 h-3.5 text-purple-400" />
                      </div>
                      <input
                        type="tel"
                        placeholder="e.g. 919876543210"
                        value={newMemberPhone}
                        onChange={(e) => setNewMemberPhone(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddRecipient();
                          }
                        }}
                        className="w-full pl-9 pr-3 py-2 bg-background border border-border rounded-lg text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-purple-500/40"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleAddRecipient}
                    className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-xs transition-colors flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Member</span>
                  </button>
                </div>
              </div>

              {/* Recipients List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground flex items-center space-x-1.5">
                    <Users className="w-3.5 h-3.5 text-purple-400" />
                    <span>Configured Team Members ({recipients.length})</span>
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {recipients.filter(r => r.is_enabled).length} Active for alerts
                  </span>
                </div>

                {recipients.length === 0 ? (
                  <div className="p-8 text-center border border-dashed border-border rounded-xl bg-muted/20">
                    <Users className="w-8 h-8 text-muted-foreground/40 mx-auto mb-2" />
                    <p className="text-xs font-medium text-muted-foreground">No team members added yet.</p>
                    <p className="text-[11px] text-muted-foreground/70 mt-0.5">Use the form above to add sales agents or coordinators.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recipients.map((rec) => (
                      <div
                        key={rec.id}
                        className={cn(
                          "flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border transition-all",
                          rec.is_enabled
                            ? "bg-muted/30 border-border"
                            : "bg-muted/10 border-border/50 opacity-60"
                        )}
                      >
                        <div className="flex items-center space-x-3 min-w-0">
                          <div className={cn(
                            "w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0",
                            rec.is_enabled ? "bg-purple-500/10 text-purple-400 border border-purple-500/20" : "bg-muted text-muted-foreground"
                          )}>
                            {rec.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-semibold text-foreground truncate">{rec.name}</span>
                              <span className={cn(
                                "text-[10px] px-1.5 py-0.2 rounded font-medium shrink-0",
                                rec.is_enabled
                                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                  : "bg-muted text-muted-foreground border border-border"
                              )}>
                                {rec.is_enabled ? 'Active' : 'Paused'}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-muted-foreground block truncate">
                              +{rec.phone}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center space-x-2 self-end sm:self-center shrink-0">
                          {/* Toggle ON/OFF */}
                          <button
                            type="button"
                            onClick={() => handleToggleRecipient(rec.id)}
                            title={rec.is_enabled ? "Pause notifications for this number" : "Enable notifications for this number"}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer",
                              rec.is_enabled
                                ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20"
                                : "bg-muted border-border text-muted-foreground hover:bg-muted/80"
                            )}
                          >
                            {rec.is_enabled ? 'Turn Off' : 'Turn On'}
                          </button>

                          {/* Test alert button */}
                          <button
                            type="button"
                            onClick={() => handleTestRecipient(rec)}
                            disabled={testingRecipientId === rec.id}
                            title="Dispatch a test WhatsApp alert to this number"
                            className="p-1.5 rounded-md border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-xs transition-colors cursor-pointer"
                          >
                            <Send className={cn("w-3.5 h-3.5", testingRecipientId === rec.id && "animate-spin text-purple-400")} />
                          </button>

                          {/* Delete member button */}
                          <button
                            type="button"
                            onClick={() => handleDeleteRecipient(rec.id)}
                            title="Remove team member"
                            className="p-1.5 rounded-md border border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/20 text-rose-400 text-xs transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right 5 cols: What gets sent & 24h Window Notice */}
            <div className="lg:col-span-5 bg-muted/30 border border-border/80 rounded-xl p-4 space-y-3.5 text-xs">
              <div className="flex items-center space-x-2 text-foreground font-semibold">
                <Sparkles className="w-4 h-4 text-purple-400" />
                <span>What Is Delivered In Each WhatsApp Alert:</span>
              </div>
              <ul className="space-y-2 text-muted-foreground text-[11.5px] leading-relaxed">
                <li className="flex items-start space-x-2">
                  <span className="text-purple-400 font-bold shrink-0">•</span>
                  <span><strong>Instant Event Header:</strong> Clear badge distinguishing 🚨 <em>Call Scheduled</em> from 🏡 <em>Site Visit Scheduled</em>.</span>
                </li>
                <li className="flex items-start space-x-2">
                  <span className="text-purple-400 font-bold shrink-0">•</span>
                  <span><strong>Customer Profile:</strong> Lead Name, WhatsApp Phone Number, and Current CRM Pipeline Stage.</span>
                </li>
                <li className="flex items-start space-x-2">
                  <span className="text-purple-400 font-bold shrink-0">•</span>
                  <span><strong>Appointment Time:</strong> Exact scheduled date & time formatted in Indian Standard Time (IST).</span>
                </li>
                <li className="flex items-start space-x-2">
                  <span className="text-purple-400 font-bold shrink-0">•</span>
                  <span><strong>All CRM Variables:</strong> Budget, BHK Configuration, Location, Timeline, and Custom Lead Fields.</span>
                </li>
                <li className="flex items-start space-x-2">
                  <span className="text-purple-400 font-bold shrink-0">•</span>
                  <span><strong>AI WhatsApp Chat Summary:</strong> 2-3 sentence executive summary generated by OpenAI GPT-4o-mini (pure text, zero audio bloat).</span>
                </li>
              </ul>
              <div className="pt-3 border-t border-border/60 flex items-start space-x-2 text-[11px] text-amber-500/90 dark:text-amber-400/90">
                <ShieldCheck className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
                <span><strong>24-Hour Message Window:</strong> Each team member should send any message (e.g. &ldquo;hi&rdquo;) to your official business WhatsApp number once every 24 hours to keep the session open for alerts.</span>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Payload Examples Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Code2 className="w-5 h-5 text-foreground" />
            <h3 className="text-base font-bold text-foreground">Interactive Integration Payload Examples</h3>
          </div>
          <span className="text-xs text-muted-foreground font-mono">Copy & paste directly into your workflows</span>
        </div>

        <div className="grid grid-cols-1 gap-6">
          {payloadExamples.map((ex) => (
            <div key={ex.id} className="glass-panel border border-border bg-card/70 rounded-2xl overflow-hidden shadow-sm">
              
              <div className="px-6 py-4 bg-muted/20 border-b border-border flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h4 className="text-xs font-bold text-foreground">{ex.title}</h4>
                  <p className="text-[11px] text-muted-foreground">{ex.desc}</p>
                </div>
                <div className="flex items-center space-x-2 shrink-0">
                  {ex.url && (
                    <button
                      onClick={() => copyToClipboard(getCurlCommand(ex), `curl_${ex.id}`)}
                      className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 shadow-xs cursor-pointer"
                    >
                      {copiedKey === `curl_${ex.id}` ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-500">Copied cURL</span>
                        </>
                      ) : (
                        <>
                          <Terminal className="w-3.5 h-3.5 text-primary" />
                          <span>Copy cURL</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => copyToClipboard(ex.body, ex.id)}
                    className="px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 shadow-xs cursor-pointer"
                  >
                    {copiedKey === ex.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="text-emerald-500">Copied Payload</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>Copy JSON</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {ex.rules && (
                <div className="px-6 py-3.5 bg-primary/5 border-b border-primary/20">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-primary mb-2 flex items-center space-x-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    <span>Dynamic Parameter Syncing Rules & Guarantees</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-foreground/90">
                    {ex.rules.map((rule, idx) => (
                      <div key={idx} className="flex items-start space-x-1.5 font-medium leading-snug">
                        <span>{rule}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 bg-black/70 overflow-x-auto text-xs font-mono">
                <pre className="text-primary font-medium leading-relaxed">{ex.body}</pre>
              </div>

            </div>
          ))}
        </div>
      </div>

    </div>
  );
};
