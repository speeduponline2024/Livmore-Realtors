export interface MetaSettings {
  id: string;
  waba_id: string | null;
  phone_number_id: string | null;
  access_token: string | null;
  verify_token: string | null;
  app_secret: string | null;
  business_name: string | null;
  phone_number: string | null;
  is_connected: boolean;
  created_at: string;
  updated_at: string;
}

export interface TeamNotificationRecipient {
  id: string;
  name: string;
  phone: string;
  is_enabled: boolean;
  notify_on_call?: boolean;
  notify_on_site_visit?: boolean;
}

export interface AutomationSettings {
  id: string;
  outbound_webhook_url: string | null;
  followup_webhook_url?: string | null;
  is_followup_enabled?: boolean;
  followup_inactivity_hours?: number;
  inbound_api_key: string | null;
  is_outbound_enabled: boolean;
  team_call_notification_phone?: string | null;
  is_team_call_notification_enabled?: boolean;
  team_notification_recipients?: TeamNotificationRecipient[] | null;
  supabase_project_url?: string | null;
  supabase_anon_key?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Contact {
  id: string;
  phone_number: string;
  wa_id: string | null;
  name: string | null;
  profile_picture_url: string | null;
  last_message_at: string;
  custom_variables?: Record<string, any>;
  created_at: string;
}

export interface Conversation {
  id: string;
  contact_id: string;
  last_message_text: string | null;
  last_message_at: string;
  last_incoming_at: string;
  session_expire_at: string;
  unread_count: number;
  status: 'open' | 'closed' | 'archived';
  agent_mode?: 'ai' | 'human';
  created_at: string;
  updated_at: string;
  // Joined relation
  contact?: Contact;
}

export interface Message {
  id: string;
  conversation_id: string;
  contact_id: string;
  meta_message_id: string | null;
  direction: 'inbound' | 'outbound';
  sender_type: 'contact' | 'agent' | 'system' | 'bot';
  message_type: 'text' | 'image' | 'document' | 'audio' | 'video' | 'template' | 'interactive' | 'location' | 'button' | 'contacts' | 'sticker' | 'reaction';
  body: string | null;
  media_url: string | null;
  media_type: string | null;
  template_name: string | null;
  template_data: Record<string, unknown> | null;
  raw_payload: Record<string, unknown> | null;
  status: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  error_message: string | null;
  created_at: string;
}

export interface CrmStage {
  id: string;
  name: string;
  slug: string;
  color: string;
  position: number;
  description?: string | null;
  created_at: string;
}

export interface CrmLead {
  id: string;
  contact_id: string;
  stage_id: string | null;
  title: string;
  property_type: string | null;
  configuration: string | null;
  budget: string | null;
  preferred_location: string | null;
  timeline: string | null;
  source?: string | null;
  position?: number;
  is_archived?: boolean;
  assigned_to_executive_id?: string | null;
  preferred_call_time?: string | null;
  call_status?: 'pending' | 'calling' | 'completed' | 'no-answer' | 'failed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  custom_variables: Record<string, any>;
  created_at: string;
  updated_at: string;
  // Joined relation
  contact?: Contact;
  stage?: CrmStage;
  notes?: CrmNote[];
  tasks?: CrmTask[];
  call_logs?: CallLog[];
}

export interface CrmNote {
  id: string;
  lead_id: string;
  author_name: string;
  content: string;
  created_at: string;
}

export interface CrmTask {
  id: string;
  lead_id: string;
  title: string;
  due_date: string | null;
  is_completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface WhatsAppTemplate {
  name: string;
  category: string;
  language: string;
  status: string;
  components: Array<{
    type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS';
    format?: string;
    text?: string;
    example?: {
      body_text?: string[][];
    };
    buttons?: Array<{
      type: string;
      text: string;
    }>;
  }>;
}

export interface ElevenLabsSettings {
  id: string;
  api_key: string | null;
  agent_id: string | null;
  agent_phone_number_id: string | null;
  telephony_provider: 'vobiz' | 'sip-trunk' | 'twilio' | 'exotel';
  webhook_secret: string | null;
  is_auto_calling_enabled: boolean;
  openai_api_key?: string | null;
  mapped_variables?: string[] | null;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  lead_id: string | null;
  contact_id: string | null;
  elevenlabs_conversation_id: string | null;
  to_number: string;
  status: 'initiated' | 'in-progress' | 'completed' | 'failed' | 'no-answer' | 'busy';
  duration_seconds: number;
  transcript: Array<{ role: 'agent' | 'user'; message: string; time?: number }> | null;
  summary: string | null;
  analysis: Record<string, unknown>;
  recording_url: string | null;
  call_started_at: string;
  call_ended_at: string | null;
  created_at: string;
  // Joined relation
  lead?: CrmLead;
  contact?: Contact;
}

export type UserRole = 'admin' | 'editor' | 'user';

export interface SalesExecutive {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: UserRole;
  password_hash?: string;
  must_change_password: boolean;
  is_active: boolean;
  notifications_enabled: boolean;
  invitation_status: 'pending' | 'accepted' | 'revoked';
  invitation_token?: string | null;
  invitation_sent_at?: string | null;
  last_login_at?: string | null;
  created_at: string;
  updated_at: string;
}
