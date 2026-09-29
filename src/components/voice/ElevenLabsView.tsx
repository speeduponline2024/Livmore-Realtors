import React, { useState, useEffect, useMemo } from 'react';
import { 
  PhoneCall, 
  Settings, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  Check, 
  Save, 
  RefreshCw, 
  Sparkles, 
  Phone, 
  X, 
  Eye, 
  EyeOff, 
  Bot, 
  CheckSquare, 
  Square, 
  Plus, 
  User, 
  RotateCcw, 
  AlertTriangle, 
  Play,
  Volume2,
  ExternalLink,
  Calendar,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { getStoredUniversalKeys, DEFAULT_UNIVERSAL_VARIABLES } from '@/constants/leadVariables';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DateTimePicker } from '@/components/ui/DateTimePicker';
import { LeadProfileModal } from '@/components/crm/LeadProfileModal';
import { CallDispatchModal } from '@/components/voice/CallDispatchModal';
import { useToast } from '@/context/ToastContext';
import type { ElevenLabsSettings, CallLog, CrmLead } from '@/types/database';

interface RescheduleModalProps {
  leadName: string;
  initialTime: string | null;
  isSaving: boolean;
  onSave: (newIso: string | null) => void;
  onClose: () => void;
}

const RescheduleCallModal: React.FC<RescheduleModalProps> = ({
  leadName,
  initialTime,
  isSaving,
  onSave,
  onClose,
}) => {
  const [scheduledIso, setScheduledIso] = useState<string | null>(initialTime);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
      <div className="bg-card rounded-2xl shadow-2xl border border-border w-full max-w-md overflow-hidden flex flex-col animate-in zoom-in-95 duration-150">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Schedule Preferred AI Call</h3>
              <p className="text-[11px] text-muted-foreground font-medium truncate max-w-[260px]">For {leadName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-foreground block">
              Preferred Call Date & Time
            </label>
            <p className="text-[11px] text-muted-foreground">
              Select the exact date and time the ElevenLabs AI Voice Agent should call this lead.
            </p>
            <div className="pt-1">
              <DateTimePicker
                value={scheduledIso}
                onChange={(iso) => setScheduledIso(iso)}
                placeholder="Pick date and time..."
                placement="bottom"
              />
            </div>
          </div>

          <div className="p-3 bg-primary/5 border border-primary/20 rounded-xl space-y-1.5">
            <div className="flex items-center space-x-1.5 text-primary font-bold text-[11px]">
              <Clock className="w-3.5 h-3.5 text-primary" />
              <span>Auto-Call Behavior:</span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              When saved, the system sets this lead's call status to <code className="font-mono font-bold bg-primary/15 px-1 py-0.5 rounded text-primary">pending</code>. The auto-dispatcher will trigger this call <span className="font-semibold underline text-foreground">exactly once</span> when this time arrives.
            </p>
          </div>
        </div>

        <div className="px-6 py-3.5 bg-muted/20 border-t border-border flex items-center justify-between">
          {initialTime ? (
            <button
              type="button"
              onClick={() => onSave(null)}
              disabled={isSaving}
              className="text-xs font-semibold text-destructive hover:underline disabled:opacity-50 cursor-pointer"
            >
              Clear Schedule
            </button>
          ) : <div />}

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-muted-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSave(scheduledIso)}
              disabled={isSaving || !scheduledIso}
              className="px-4 py-1.5 rounded-lg text-xs font-bold bg-primary hover:brightness-110 text-primary-foreground transition-all disabled:opacity-50 flex items-center space-x-1.5 shadow-2xs cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Schedule'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ElevenLabsViewProps {
  onOpenLead?: (leadId: string) => void;
}

export const ElevenLabsView: React.FC<ElevenLabsViewProps> = ({ onOpenLead }) => {
  const [activeTab, setActiveTab] = useState<'analytics' | 'settings'>('analytics');
  const [settings, setSettings] = useState<ElevenLabsSettings | null>(null);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [selectedCallLog, setSelectedCallLog] = useState<CallLog | null>(null);
  const [selectedLeadForModal, setSelectedLeadForModal] = useState<CrmLead | null>(null);

  // Pagination for Call Logs (20 per fetch batch, 10 per table page)
  const CALL_LOGS_PAGE_SIZE = 20;
  const LOGS_PER_PAGE = 10;
  const [logsCurrentPage, setLogsCurrentPage] = useState(1);
  const [callPage, setCallPage] = useState(0);
  const [hasMoreCalls, setHasMoreCalls] = useState(true);
  const [isLoadingMoreCalls, setIsLoadingMoreCalls] = useState(false);

  // Pagination for Scheduled Queue (10 per page)
  const QUEUE_PER_PAGE = 10;
  const [queueCurrentPage, setQueueCurrentPage] = useState(1);

  // In-app Call Dispatch Modal State
  const [dispatchedCallInfo, setDispatchedCallInfo] = useState<{
    isOpen: boolean;
    phoneNumber: string;
    leadName?: string;
  }>({ isOpen: false, phoneNumber: '', leadName: '' });

  const { success: toastSuccess, error: toastError } = useToast();

  // Settings form
  const [apiKey, setApiKey] = useState('');
  const [agentId, setAgentId] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [telephonyProvider, setTelephonyProvider] = useState<'vobiz' | 'sip-trunk' | 'twilio' | 'exotel'>('vobiz');
  const [isAutoCall, setIsAutoCall] = useState(false);

  // OpenAI Configuration & Variable Mapping
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [showOpenAiKey, setShowOpenAiKey] = useState(false);
  const [isVerifyingOpenAi, setIsVerifyingOpenAi] = useState(false);
  const [mappedVariables, setMappedVariables] = useState<string[]>([]);
  const [availableUniversalKeys, setAvailableUniversalKeys] = useState<string[]>([]);
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [isSavingMappedVars, setIsSavingMappedVars] = useState(false);

  // Auto-Dispatcher & Retry states
  const [isDispatchingDue, setIsDispatchingDue] = useState(false);
  const [dueCheckSummary, setDueCheckSummary] = useState<string | null>(null);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [syncingConvId, setSyncingConvId] = useState<string | null>(null);
  const [callStatusFilter, setCallStatusFilter] = useState<'all' | 'completed' | 'in-progress' | 'failed'>('all');

  // Sub-views & Filters
  const [subView, setSubView] = useState<'logs' | 'queue'>('logs');
  const [queueFilter, setQueueFilter] = useState<'all' | 'due' | 'upcoming' | 'attempted'>('all');

  // Loading & feedback states
  const [isSaving, setIsSaving] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Manual call dialog
  const [isCallModalOpen, setIsCallModalOpen] = useState(false);
  const [callLeadId, setCallLeadId] = useState('');
  const [customPhone, setCustomPhone] = useState('');
  const [isTriggeringCall, setIsTriggeringCall] = useState(false);

  // Preferred call time scheduler modal
  const [editingLeadCallTime, setEditingLeadCallTime] = useState<{
    leadId: string;
    leadName: string;
    currentTime: string | null;
  } | null>(null);
  const [isSavingCallTime, setIsSavingCallTime] = useState(false);

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/elevenlabs-webhook`;

  const copyToClipboard = (text: string, keyName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyName);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const loadData = async () => {
    try {
      const [settingsRes, logsRes, leadsRes] = await Promise.all([
        supabase.from('elevenlabs_settings').select('*').limit(1).maybeSingle(),
        supabase.from('call_logs').select(`
          *,
          lead:crm_leads(id, title, preferred_call_time, contact:contacts(*)),
          contact:contacts(*)
        `).order('created_at', { ascending: false }).range(0, CALL_LOGS_PAGE_SIZE - 1),
        supabase.from('crm_leads').select('*, contact:contacts(*)').order('created_at', { ascending: false }),
      ]);

      if (settingsRes.data) {
        setSettings(settingsRes.data);
        setApiKey(settingsRes.data.api_key || '');
        setAgentId(settingsRes.data.agent_id || '');
        setPhoneNumberId(settingsRes.data.agent_phone_number_id || '');
        if (settingsRes.data.telephony_provider) {
          setTelephonyProvider(settingsRes.data.telephony_provider as 'vobiz' | 'sip-trunk' | 'twilio' | 'exotel');
        }
        setIsAutoCall(settingsRes.data.is_auto_calling_enabled ?? false);
        setOpenaiApiKey(settingsRes.data.openai_api_key || '');
        if (Array.isArray(settingsRes.data.mapped_variables)) {
          setMappedVariables(settingsRes.data.mapped_variables);
        } else {
          setMappedVariables(['full_name', 'first_name', 'budget_range', 'configuration', 'preferred_location', 'purchase_timeline', 'preferred_call_time', 'site_visit_time']);
        }
      }

      if (logsRes.data) {
        const initialLogs = logsRes.data as unknown as CallLog[];
        setCallLogs(initialLogs);
        setCallPage(0);
        setHasMoreCalls(initialLogs.length === CALL_LOGS_PAGE_SIZE);
      }

      if (leadsRes.data) {
        const fetchedLeads = leadsRes.data as unknown as CrmLead[];
        setLeads(fetchedLeads);

        // Aggregate unique variable keys across all leads, standard fields, and name components
        const discovered = new Set<string>();
        DEFAULT_UNIVERSAL_VARIABLES.forEach(k => discovered.add(k));
        getStoredUniversalKeys().forEach(k => discovered.add(k));

        fetchedLeads.forEach(lead => {
          if (lead.custom_variables && typeof lead.custom_variables === 'object') {
            Object.keys(lead.custom_variables).forEach(k => {
              if (k && k !== 'first_inquiry') discovered.add(k);
            });
          }
        });

        setAvailableUniversalKeys(Array.from(discovered));
      }
    } catch (err) {
      console.error('Error loading ElevenLabs data:', err);
    }
  };

  // Load next 20 call logs
  const loadMoreCalls = async () => {
    if (isLoadingMoreCalls || !hasMoreCalls) return;
    setIsLoadingMoreCalls(true);
    try {
      const nextPage = callPage + 1;
      const start = nextPage * CALL_LOGS_PAGE_SIZE;
      const end = start + CALL_LOGS_PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from('call_logs')
        .select(`
          *,
          lead:crm_leads(id, title, preferred_call_time, contact:contacts(*)),
          contact:contacts(*)
        `)
        .order('created_at', { ascending: false })
        .range(start, end);

      if (error) throw error;
      const newLogs = (data || []) as unknown as CallLog[];
      if (newLogs.length > 0) {
        setCallLogs(prev => {
          const existingIds = new Set(prev.map(l => l.id));
          return [...prev, ...newLogs.filter(l => !existingIds.has(l.id))];
        });
        setCallPage(nextPage);
        if (newLogs.length < CALL_LOGS_PAGE_SIZE) {
          setHasMoreCalls(false);
        }
      } else {
        setHasMoreCalls(false);
      }
    } catch (err) {
      console.error('Error loading more call logs:', err);
    } finally {
      setIsLoadingMoreCalls(false);
    }
  };

  useEffect(() => {
    loadData();

    // Subscribe to call logs in realtime with in-memory updates
    const sub = supabase
      .channel('public:call_logs_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, (payload) => {
        if (payload.eventType === 'INSERT') {
          supabase
            .from('call_logs')
            .select(`
              *,
              lead:crm_leads(id, title, preferred_call_time, contact:contacts(*)),
              contact:contacts(*)
            `)
            .eq('id', payload.new.id)
            .single()
            .then(({ data }) => {
              if (data) {
                setCallLogs(prev => [data as unknown as CallLog, ...prev.filter(l => l.id !== data.id)]);
              }
            });
        } else if (payload.eventType === 'UPDATE') {
          setCallLogs(prev =>
            prev.map(l => (l.id === payload.new.id ? { ...l, ...payload.new } : l))
          );
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
    };
  }, []);

  // Automatic Background Call Dispatcher (runs every 30s when auto-calling is enabled)
  useEffect(() => {
    if (!isAutoCall) return;
    const interval = setInterval(() => {
      handleDispatchDueCalls(false);
    }, 30000);
    return () => clearInterval(interval);
  }, [isAutoCall]);

  const toggleMappedVariable = (key: string) => {
    setMappedVariables(prev => {
      if (prev.includes(key)) {
        return prev.filter(k => k !== key);
      } else {
        return [...prev, key];
      }
    });
  };

  const handleAddCustomMappedKey = () => {
    const clean = customKeyInput.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!clean || clean === 'first_inquiry') return;
    if (!availableUniversalKeys.includes(clean)) {
      setAvailableUniversalKeys(prev => [...prev, clean]);
    }
    if (!mappedVariables.includes(clean)) {
      setMappedVariables(prev => [...prev, clean]);
    }
    setCustomKeyInput('');
  };

  // Dedicated instant save for variable selections
  const handleSaveMappedVariables = async (overrideVars?: string[]) => {
    const varsToSave = overrideVars ?? mappedVariables;
    setIsSavingMappedVars(true);
    try {
      const { error } = await supabase
        .from('elevenlabs_settings')
        .update({
          mapped_variables: varsToSave,
          updated_at: new Date().toISOString(),
        })
        .eq('id', settings?.id);

      if (error) throw error;
      toastSuccess('Variables Saved', `Successfully saved ${varsToSave.length} CRM variables.`);
      setStatusMessage({ 
        type: 'success', 
        text: `Successfully saved ${varsToSave.length} CRM variables for ElevenLabs calls.` 
      });
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving variable selections';
      setStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsSavingMappedVars(false);
    }
  };

  const handleSaveSettings = async () => {
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const { error } = await supabase
        .from('elevenlabs_settings')
        .upsert({
          id: settings?.id || 'default',
          api_key: apiKey.trim() || null,
          agent_id: agentId.trim() || null,
          agent_phone_number_id: phoneNumberId.trim() || null,
          telephony_provider: telephonyProvider,
          is_auto_calling_enabled: isAutoCall,
          openai_api_key: openaiApiKey.trim() || null,
          mapped_variables: mappedVariables,
          updated_at: new Date().toISOString(),
        });

      if (error) throw error;
      toastSuccess('Settings Saved', 'All settings and variable mappings saved successfully.');
      setStatusMessage({ type: 'success', text: 'All settings and variable mappings saved successfully.' });
      loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving settings';
      setStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsSaving(false);
    }
  };

  // Dispatch scheduled calls whose preferred_call_time has arrived
  const handleDispatchDueCalls = async (force: boolean = true) => {
    if (isDispatchingDue) return;
    setIsDispatchingDue(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'dispatch_due_calls',
          force: force,
        }),
      });

      const data = await res.json();
      if (data.dispatched_count > 0 || data.failed_count > 0) {
        setStatusMessage({
          type: data.failed_count > 0 ? 'error' : 'success',
          text: `Auto-Dispatcher: Dispatched ${data.dispatched_count} calls, ${data.failed_count} failed.`,
        });
        loadData();
      } else {
        setDueCheckSummary(`Checked at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: No calls due.`);
      }
    } catch (err) {
      console.error('Error dispatching due calls:', err);
    } finally {
      setIsDispatchingDue(false);
    }
  };

  // Retry a failed call with 1 click
  const handleRetryCall = async (log: CallLog) => {
    setRetryingLogId(log.id);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'trigger_elevenlabs_call',
          lead_id: log.lead_id || undefined,
          phone_number: log.to_number,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toastError('Retry Failed', data.error || 'Check ElevenLabs telephony or recipient number');
      } else {
        const targetLead = log.lead || leads.find(l => l.id === log.lead_id);
        setDispatchedCallInfo({
          isOpen: true,
          phoneNumber: log.to_number,
          leadName: targetLead?.contact?.name || targetLead?.title,
        });
      }
    } catch (err) {
      console.error('Retry call error:', err);
      toastError('Network Error', 'Network error while retrying call.');
    } finally {
      setRetryingLogId(null);
    }
  };

  // Update preferred call time and arm status for auto-dispatcher
  const handleUpdateLeadPreferredCallTime = async (leadId: string, newIso: string | null) => {
    if (!leadId) return;
    setIsSavingCallTime(true);
    try {
      const updates: { preferred_call_time: string | null; call_status: string | null } = {
        preferred_call_time: newIso || null,
        call_status: newIso ? 'pending' : null,
      };
      const { error } = await supabase
        .from('crm_leads')
        .update(updates)
        .eq('id', leadId);

      if (error) throw error;
      setStatusMessage({
        type: 'success',
        text: newIso 
          ? `Call scheduled for ${new Date(newIso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}. Lead call status re-armed to pending.`
          : 'Call schedule cleared for this lead.',
      });
      setEditingLeadCallTime(null);
      await loadData();
    } catch (err) {
      console.error('Failed to update preferred call time:', err);
      toastError('Failed to update call schedule. Please try again.');
    } finally {
      setIsSavingCallTime(false);
    }
  };

  const openLeadCard = async (leadId: string) => {
    try {
      const { data, error } = await supabase
        .from('crm_leads')
        .select(`
          *,
          contact:contacts(*),
          stage:crm_stages(*),
          notes:crm_notes(*),
          tasks:crm_tasks(*),
          call_logs:call_logs(*)
        `)
        .eq('id', leadId)
        .maybeSingle();

      if (data && !error) {
        setSelectedLeadForModal(data as unknown as CrmLead);
        return;
      }
    } catch (err) {
      console.error('Error opening lead card:', err);
    }

    const matched = leads.find(l => l.id === leadId);
    if (matched) {
      setSelectedLeadForModal(matched);
    } else if (onOpenLead) {
      onOpenLead(leadId);
    }
  };

  const handleSyncConversation = async (conversationId: string) => {
    setSyncingConvId(conversationId);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'sync_conversation',
          conversation_id: conversationId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMessage({
          type: 'error',
          text: data.error || 'Failed to sync conversation details from ElevenLabs.',
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `Synced conversation from ElevenLabs! Extracted ${Object.keys(data.extracted || {}).length} data points and audio recording.`,
        });
        await loadData();
        if (selectedCallLog?.elevenlabs_conversation_id === conversationId) {
          const { data: updatedLog } = await supabase
            .from('call_logs')
            .select(`
              *,
              lead:crm_leads(id, title, preferred_call_time, contact:contacts(*)),
              contact:contacts(*)
            `)
            .eq('elevenlabs_conversation_id', conversationId)
            .maybeSingle();
          if (updatedLog) {
            setSelectedCallLog(updatedLog as unknown as CallLog);
          }
        }
      }
    } catch (err) {
      console.error('Error syncing conversation:', err);
      setStatusMessage({ type: 'error', text: 'Network error while syncing conversation.' });
    } finally {
      setSyncingConvId(null);
    }
  };

  const handleTestOpenAi = async () => {
    if (!openaiApiKey.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter an OpenAI API Key first.' });
      return;
    }

    setIsVerifyingOpenAi(true);
    setStatusMessage(null);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'test_openai',
          openai_api_key: openaiApiKey.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMessage({ type: 'error', text: data.error || 'Failed to verify OpenAI API Key' });
      } else {
        setStatusMessage({
          type: 'success',
          text: data.message || 'Verified! OpenAI GPT-4o-mini is connected and ready.',
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'OpenAI verification network error';
      setStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsVerifyingOpenAi(false);
    }
  };

  const handleTestAgent = async () => {
    if (!apiKey.trim() || !agentId.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter ElevenLabs API Key and Agent ID first.' });
      return;
    }

    setIsVerifying(true);
    setStatusMessage(null);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'test_elevenlabs',
          api_key: apiKey.trim(),
          agent_id: agentId.trim(),
          agent_phone_number_id: phoneNumberId.trim() || undefined,
          telephony_provider: telephonyProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setStatusMessage({ type: 'error', text: data.error || 'Failed to connect to ElevenLabs Agent' });
      } else {
        let msg = `Verified! Connected to ElevenLabs Agent: "${data.agent_name || agentId}"`;
        if (data.phone_info) {
          if (data.phone_info.found) {
            msg += ` • Telephony: ${data.phone_info.phone_number} (${data.phone_info.provider || 'Active'})`;
          } else if (data.phone_info.note) {
            msg += ` • (${data.phone_info.note})`;
          }
        }
        setStatusMessage({
          type: 'success',
          text: msg,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Verification network error';
      setStatusMessage({ type: 'error', text: msg });
    } finally {
      setIsVerifying(false);
    }
  };

  const handleTriggerCall = async () => {
    if (!callLeadId && !customPhone.trim()) {
      toastError('Missing Information', 'Please select a lead or enter a phone number.');
      return;
    }

    setIsTriggeringCall(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`
        },
        body: JSON.stringify({
          action: 'trigger_elevenlabs_call',
          lead_id: callLeadId || undefined,
          phone_number: customPhone.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toastError('Call Dispatch Failed', data.error || 'Unable to place call via ElevenLabs');
      } else {
        const targetLead = leads.find(l => l.id === callLeadId);
        setDispatchedCallInfo({
          isOpen: true,
          phoneNumber: customPhone.trim() || targetLead?.contact?.phone_number || '',
          leadName: targetLead?.contact?.name || targetLead?.title,
        });
        setIsCallModalOpen(false);
        setCustomPhone('');
        setCallLeadId('');
      }
    } catch (err) {
      console.error('Call dispatch error:', err);
      toastError('Network Error', 'Error triggering outbound call.');
    } finally {
      setIsTriggeringCall(false);
    }
  };

  // Metrics calculations
  const todayStr = new Date().toISOString().split('T')[0];
  const callsToday = callLogs.filter(c => c.created_at.startsWith(todayStr));
  const completedCalls = callLogs.filter(c => c.status === 'completed');
  const inProgressCalls = callLogs.filter(c => c.status === 'in-progress');
  const failedCalls = callLogs.filter(c => c.status === 'failed' || c.status === 'no-answer' || c.status === 'busy');
  const totalDurationSecs = completedCalls.reduce((acc, c) => acc + (c.duration_seconds || 0), 0);
  const avgDurationSecs = completedCalls.length > 0 ? Math.round(totalDurationSecs / completedCalls.length) : 0;
  const avgDurationFormatted = `${Math.floor(avgDurationSecs / 60)}m ${avgDurationSecs % 60}s`;

  // Due & Scheduled leads
  const now = new Date();
  const allScheduledLeads = leads.filter(l => Boolean(l.preferred_call_time));
  const scheduledLeads = leads.filter(l => l.preferred_call_time && new Date(l.preferred_call_time) > now && l.call_status === 'pending');
  const dueLeads = leads.filter(l => l.preferred_call_time && new Date(l.preferred_call_time) <= now && l.call_status === 'pending');

  const filteredScheduledLeads = allScheduledLeads.filter(lead => {
    if (!lead.preferred_call_time) return false;
    const leadTime = new Date(lead.preferred_call_time);
    const isDue = leadTime <= now && lead.call_status === 'pending';
    const isUpcoming = leadTime > now && lead.call_status === 'pending';
    const isAttempted = lead.call_status !== 'pending';

    if (queueFilter === 'due') return isDue;
    if (queueFilter === 'upcoming') return isUpcoming;
    if (queueFilter === 'attempted') return isAttempted;
    return true;
  });

  const filteredLogs = callLogs.filter(log => {
    if (callStatusFilter === 'all') return true;
    if (callStatusFilter === 'completed') return log.status === 'completed';
    if (callStatusFilter === 'in-progress') return log.status === 'in-progress';
    if (callStatusFilter === 'failed') return log.status === 'failed' || log.status === 'no-answer' || log.status === 'busy';
    return true;
  });

  // Reset to page 1 on filter or data changes
  useEffect(() => {
    setLogsCurrentPage(1);
  }, [callStatusFilter]);

  useEffect(() => {
    setQueueCurrentPage(1);
  }, [queueFilter]);

  const totalLogPages = Math.max(1, Math.ceil(filteredLogs.length / LOGS_PER_PAGE));
  const paginatedLogs = useMemo(() => {
    const start = (logsCurrentPage - 1) * LOGS_PER_PAGE;
    return filteredLogs.slice(start, start + LOGS_PER_PAGE);
  }, [filteredLogs, logsCurrentPage]);

  const totalQueuePages = Math.max(1, Math.ceil(filteredScheduledLeads.length / QUEUE_PER_PAGE));
  const paginatedQueueLeads = useMemo(() => {
    const start = (queueCurrentPage - 1) * QUEUE_PER_PAGE;
    return filteredScheduledLeads.slice(start, start + QUEUE_PER_PAGE);
  }, [filteredScheduledLeads, queueCurrentPage]);

  return (
    <div className="w-full px-6 lg:px-10 py-8 space-y-8 bg-background text-foreground">
      
      {/* Top Banner & Header */}
      <div className="ambient-glow enter-fade glass-panel border border-border rounded-2xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-12 h-12 rounded-xl bg-primary/20 text-primary border border-primary/30 flex items-center justify-center">
            <PhoneCall className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h1 className="text-2xl md:text-3xl font-display font-semibold text-foreground tracking-tight">ElevenLabs AI Voice Calling</h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/20 text-primary border border-primary/30 font-sans">
                Conversational AI
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 font-sans">
              Place automated outbound AI voice calls to real estate leads, collect client requirements, and review transcripts.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <div className="bg-card/70 backdrop-blur-md p-1 rounded-xl border border-border flex items-center space-x-1">
            <button
              onClick={() => setActiveTab('analytics')}
              className={cn(
                "px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                activeTab === 'analytics'
                  ? "bg-primary text-primary-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              Call Analytics & Logs
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={cn(
                "px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                activeTab === 'settings'
                  ? "bg-card text-foreground shadow-2xs font-bold border border-border"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              ElevenLabs Setup
            </button>
          </div>

          <button
            onClick={() => setIsCallModalOpen(true)}
            className="px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold rounded-xl shadow-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Call Lead Now</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={cn(
            "p-4 rounded-xl border text-xs font-medium flex items-center space-x-2.5",
            statusMessage.type === 'success'
              ? 'bg-primary/10 text-primary border-primary/30'
              : 'bg-destructive/10 text-destructive border-destructive/30'
          )}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Auto-Dispatcher & Scheduled Calls Banner */}
      <div className="glass-panel border border-border rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center space-x-3.5">
          <div className={cn(
            "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs",
            isAutoCall ? "bg-primary/20 text-primary border border-primary/30" : "bg-card text-muted-foreground border border-border"
          )}>
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <h4 className="text-xs font-semibold text-foreground">Preferred Call Time Auto-Dispatcher</h4>
              <span className={cn(
                "px-2 py-0.5 rounded-full text-[10px] font-semibold border",
                isAutoCall ? "bg-primary/20 text-primary border-primary/30" : "bg-muted/60 text-muted-foreground border-border"
              )}>
                {isAutoCall ? "Auto-Calling Active (Polling 30s)" : "Auto-Calling Disabled"}
              </span>
              {dueLeads.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30 animate-pulse">
                  {dueLeads.length} Due Now
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Automatically triggers ElevenLabs voice calls when a lead's scheduled <code className="font-mono text-foreground font-semibold">preferred_call_time</code> is reached.
            </p>
            {dueCheckSummary && (
              <span className="text-[10px] text-muted-foreground font-mono mt-0.5 block">{dueCheckSummary}</span>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-3 shrink-0">
          <div className="text-right hidden sm:block">
            <div className="text-xs font-semibold text-foreground">
              {dueLeads.length} {dueLeads.length === 1 ? 'lead' : 'leads'} due now
            </div>
            <div className="text-[10px] text-muted-foreground">
              {scheduledLeads.length} upcoming scheduled
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleDispatchDueCalls(true)}
            disabled={isDispatchingDue}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-semibold transition-all shadow-xs flex items-center space-x-2 cursor-pointer disabled:opacity-50",
              dueLeads.length > 0 
                ? "bg-amber-500 hover:bg-amber-600 text-black font-bold"
                : "bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
            )}
          >
            <Play className={cn("w-3.5 h-3.5", isDispatchingDue && "animate-spin")} />
            <span>{isDispatchingDue ? 'Dispatching...' : 'Dispatch Due Calls Now'}</span>
          </button>
        </div>
      </div>

      {/* Analytics KPI Counters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="glass-panel p-5 rounded-2xl border border-border shadow-sm transition-all hover:border-primary/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Calls Today</span>
            <div className="w-8 h-8 rounded-lg bg-primary/20 text-primary flex items-center justify-center">
              <PhoneCall className="w-4 h-4" />
            </div>
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-foreground mt-2">{callsToday.length}</p>
          <span className="text-[11px] text-muted-foreground mt-1 block font-sans">Live 24h voice inquiries</span>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-border shadow-sm transition-all hover:border-primary/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Completed Conversations</span>
            <div className="w-8 h-8 rounded-lg bg-primary/20 text-primary flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-foreground mt-2">{completedCalls.length}</p>
          <span className="text-[11px] text-primary font-semibold mt-1 block font-sans">
            {callLogs.length > 0 ? `${Math.round((completedCalls.length / callLogs.length) * 100)}% connection rate` : '100%'}
          </span>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-border shadow-sm transition-all hover:border-primary/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Failed / Missed</span>
            <div className="w-8 h-8 rounded-lg bg-destructive/20 text-destructive flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-foreground mt-2">{failedCalls.length}</p>
          <span className="text-[11px] text-destructive font-semibold mt-1 block font-sans">
            {failedCalls.length > 0 ? 'Retry available below' : 'Zero call failures'}
          </span>
        </div>

        <div className="glass-panel p-5 rounded-2xl border border-border shadow-sm transition-all hover:border-primary/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Avg Call Duration</span>
            <div className="w-8 h-8 rounded-lg bg-violet/20 text-violet flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-foreground mt-2">{avgDurationFormatted}</p>
          <span className="text-[11px] text-muted-foreground mt-1 block font-sans">Voice AI engagement time</span>
        </div>
      </div>

      {/* TAB 1: CALL LOGS & TRANSCRIPTS / SCHEDULED QUEUE */}
      {activeTab === 'analytics' && (
        <div className="glass-panel border border-border rounded-2xl shadow-sm overflow-hidden text-foreground">
          <div className="px-6 py-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card/60">
            <div>
              <h2 className="text-base font-display font-semibold text-foreground">
                {subView === 'logs' ? 'ElevenLabs AI Call Logs & Summaries' : 'Scheduled & Due Outbound Calls Queue'}
              </h2>
              <p className="text-xs text-muted-foreground font-sans">
                {subView === 'logs' 
                  ? 'Detailed record of completed, in-progress, and failed voice calls' 
                  : 'Manage upcoming and due automated voice calls with custom calendar rescheduling'}
              </p>
            </div>

            <div className="flex items-center space-x-2 flex-wrap gap-2">
              {/* Sub-view switcher: Call Logs vs Scheduled Queue */}
              <div className="bg-card/70 border border-border p-1 rounded-xl flex items-center space-x-1">
                <button
                  type="button"
                  onClick={() => setSubView('logs')}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer",
                    subView === 'logs'
                      ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>Call Logs</span>
                  <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-muted/80 text-muted-foreground font-bold">
                    {callLogs.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('queue')}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer",
                    subView === 'queue'
                      ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Scheduled Queue</span>
                  <span className={cn(
                    "ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                    dueLeads.length > 0 ? "bg-amber-500/20 text-amber-300 animate-pulse border border-amber-500/30" : "bg-muted/80 text-muted-foreground"
                  )}>
                    {allScheduledLeads.length}
                  </span>
                </button>
              </div>

              {subView === 'logs' ? (
                /* Filter Tabs for Logs */
                <div className="bg-card/70 border border-border p-1 rounded-xl flex items-center space-x-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setCallStatusFilter('all')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      callStatusFilter === 'all'
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    All ({callLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallStatusFilter('completed')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      callStatusFilter === 'completed'
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Completed ({completedCalls.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallStatusFilter('in-progress')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      callStatusFilter === 'in-progress'
                        ? "bg-blue-600 text-white shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    In Progress ({inProgressCalls.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallStatusFilter('failed')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      callStatusFilter === 'failed'
                        ? "bg-destructive text-destructive-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Failed ({failedCalls.length})
                  </button>
                </div>
              ) : (
                /* Filter Tabs for Queue */
                <div className="bg-card/70 border border-border p-1 rounded-xl flex items-center space-x-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setQueueFilter('all')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      queueFilter === 'all'
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    All ({allScheduledLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('due')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      queueFilter === 'due'
                        ? "bg-amber-500 text-black font-bold shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Due Now ({dueLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('upcoming')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      queueFilter === 'upcoming'
                        ? "bg-primary text-primary-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Upcoming ({scheduledLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('attempted')}
                    className={cn(
                      "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                      queueFilter === 'attempted'
                        ? "bg-muted text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Attempted / Done ({allScheduledLeads.length - dueLeads.length - scheduledLeads.length})
                  </button>
                </div>
              )}

              <button
                onClick={loadData}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/60 transition-colors cursor-pointer"
                title="Refresh Logs"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {subView === 'logs' ? (
            /* VIEW 1: CALL LOGS & TRANSCRIPTS */
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-card/40 border-b border-border text-muted-foreground font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-6 py-3">Date & Time</th>
                    <th className="px-6 py-3">Lead / Recipient</th>
                    <th className="px-6 py-3">Preferred Call Time</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Duration</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-muted-foreground text-xs italic">
                        {callLogs.length === 0 
                          ? 'No calls logged yet. Click "Call Lead Now" or schedule preferred call times.' 
                          : 'No calls found matching the selected filter.'}
                      </td>
                    </tr>
                  ) : (
                    paginatedLogs.map((log) => {
                      const lead = log.lead || leads.find(l => l.id === log.lead_id);
                      const contact = log.contact || lead?.contact;
                      const isFailed = log.status === 'failed' || log.status === 'no-answer' || log.status === 'busy';
                      const prefTime = lead?.preferred_call_time;

                      return (
                        <tr key={log.id} className="hover:bg-card/60 transition-colors">
                          <td className="px-6 py-3.5 whitespace-nowrap text-slate-600 font-medium">
                            {new Date(log.created_at).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900">
                              {contact?.name || lead?.title || 'Unknown Contact'}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {formatPhoneNumber(log.to_number)}
                            </div>
                          </td>

                          {/* PREFERRED CALL TIME COLUMN */}
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            {prefTime ? (
                              <div className="space-y-1">
                                <div className="flex items-center space-x-1.5 font-semibold text-slate-800">
                                  <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                  <span>
                                    {new Date(prefTime).toLocaleDateString([], {
                                      timeZone: 'Asia/Kolkata',
                                      month: 'short',
                                      day: 'numeric',
                                    })}, {new Date(prefTime).toLocaleTimeString([], {
                                      timeZone: 'Asia/Kolkata',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <div className="flex items-center space-x-2">
                                  {lead?.call_status === 'pending' && new Date(prefTime) <= now ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
                                      🔔 Due Now
                                    </span>
                                  ) : lead?.call_status === 'pending' ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                      ⏳ Scheduled
                                    </span>
                                  ) : lead?.call_status === 'calling' ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 animate-pulse">
                                      📞 Calling
                                    </span>
                                  ) : lead?.call_status === 'completed' ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                      ✅ Completed
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-50 text-slate-500 border border-slate-200">
                                      Attempted
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (lead) {
                                        setEditingLeadCallTime({
                                          leadId: lead.id,
                                          leadName: contact?.name || lead.title || 'Lead',
                                          currentTime: prefTime,
                                        });
                                      }
                                    }}
                                    className="text-blue-600 hover:text-blue-800 hover:underline text-[10px] font-semibold flex items-center space-x-0.5 cursor-pointer"
                                    title="Reschedule / Change Preferred Call Time"
                                  >
                                    <span>Change</span>
                                  </button>
                                </div>
                              </div>
                            ) : lead ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLeadCallTime({
                                    leadId: lead.id,
                                    leadName: contact?.name || lead.title || 'Lead',
                                    currentTime: null,
                                  });
                                }}
                                className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg text-[10px] font-medium text-slate-500 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-200 transition-colors cursor-pointer"
                                title="Set Preferred Call Time for this Lead"
                              >
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span>+ Schedule</span>
                              </button>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">—</span>
                            )}
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <span
                              className={cn(
                                "inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border",
                                log.status === 'completed' ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                                log.status === 'in-progress' ? "bg-blue-50 text-blue-700 border-blue-200 animate-pulse" :
                                "bg-red-50 text-red-700 border-red-200"
                              )}
                            >
                              {isFailed && <AlertTriangle className="w-3 h-3 text-red-600" />}
                              <span>{log.status}</span>
                            </span>
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap font-medium text-slate-700">
                            <div className="flex items-center space-x-1.5">
                              <span>
                                {log.duration_seconds > 0
                                  ? `${Math.floor(log.duration_seconds / 60)}m ${log.duration_seconds % 60}s`
                                  : '—'}
                              </span>
                              {(log.recording_url || log.elevenlabs_conversation_id) && (
                                <span title="Audio Recording Available" className="text-emerald-600 inline-flex">
                                  <Volume2 className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                            {isFailed && (
                              <button
                                onClick={() => handleRetryCall(log)}
                                disabled={retryingLogId === log.id}
                                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold text-[11px] shadow-2xs inline-flex items-center space-x-1 transition-colors cursor-pointer"
                                title="Retry Outbound AI Call"
                              >
                                <RotateCcw className={cn("w-3 h-3", retryingLogId === log.id && "animate-spin")} />
                                <span>{retryingLogId === log.id ? 'Retrying...' : 'Retry'}</span>
                              </button>
                            )}

                            {log.elevenlabs_conversation_id && (
                              <button
                                onClick={() => handleSyncConversation(log.elevenlabs_conversation_id!)}
                                disabled={syncingConvId === log.elevenlabs_conversation_id}
                                className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
                                title="Sync latest summary, data points & recording from ElevenLabs"
                              >
                                <RefreshCw className={cn("w-3.5 h-3.5", syncingConvId === log.elevenlabs_conversation_id && "animate-spin")} />
                              </button>
                            )}

                            <button
                              onClick={() => setSelectedCallLog(log)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px] shadow-2xs cursor-pointer"
                            >
                              {isFailed ? 'Diagnostics' : 'Transcript & Audio'}
                            </button>

                            {log.lead_id && (
                              <button
                                onClick={() => openLeadCard(log.lead_id!)}
                                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] border border-blue-200 cursor-pointer transition-colors shadow-2xs"
                                title="Open Lead Profile Card in AI Calls"
                              >
                                Lead Card
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Call Logs Pagination Controls */}
              <div className="p-4 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex items-center space-x-2 text-xs text-slate-500 font-medium">
                  {filteredLogs.length > 0 ? (
                    <span>
                      Showing <span className="font-semibold text-slate-800">{(logsCurrentPage - 1) * LOGS_PER_PAGE + 1}</span> to{' '}
                      <span className="font-semibold text-slate-800">{Math.min(logsCurrentPage * LOGS_PER_PAGE, filteredLogs.length)}</span> of{' '}
                      <span className="font-semibold text-slate-800">{filteredLogs.length}</span> calls
                    </span>
                  ) : (
                    <span>0 calls</span>
                  )}
                  {hasMoreCalls && (
                    <span className="text-[11px] text-slate-400">({callLogs.length} loaded in memory)</span>
                  )}
                </div>

                <div className="flex items-center space-x-2">
                  {hasMoreCalls && (
                    <button
                      type="button"
                      onClick={loadMoreCalls}
                      disabled={isLoadingMoreCalls}
                      className="px-3 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-all disabled:opacity-50 cursor-pointer shadow-2xs hover:shadow-xs flex items-center gap-1.5 mr-2"
                      title="Fetch older calls from database"
                    >
                      <RefreshCw className={cn("w-3.5 h-3.5 text-blue-600", isLoadingMoreCalls && "animate-spin")} />
                      <span>{isLoadingMoreCalls ? 'Loading...' : 'Load Older Calls'}</span>
                    </button>
                  )}

                  {totalLogPages > 1 && (
                    <div className="flex items-center space-x-1">
                      <button
                        type="button"
                        onClick={() => setLogsCurrentPage(p => Math.max(1, p - 1))}
                        disabled={logsCurrentPage === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none text-slate-600 cursor-pointer"
                        title="Previous Page"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      {Array.from({ length: totalLogPages }).map((_, idx) => {
                        const pageNum = idx + 1;
                        if (
                          pageNum === 1 || 
                          pageNum === totalLogPages || 
                          (pageNum >= logsCurrentPage - 1 && pageNum <= logsCurrentPage + 1)
                        ) {
                          return (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setLogsCurrentPage(pageNum)}
                              className={cn(
                                "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                                logsCurrentPage === pageNum
                                  ? "bg-blue-600 text-white shadow-2xs"
                                  : "border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                              )}
                            >
                              {pageNum}
                            </button>
                          );
                        } else if (
                          (pageNum === logsCurrentPage - 2 && pageNum > 1) ||
                          (pageNum === logsCurrentPage + 2 && pageNum < totalLogPages)
                        ) {
                          return <span key={pageNum} className="text-slate-400 text-xs px-0.5">...</span>;
                        }
                        return null;
                      })}

                      <button
                        type="button"
                        onClick={() => setLogsCurrentPage(p => Math.min(totalLogPages, p + 1))}
                        disabled={logsCurrentPage === totalLogPages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none text-slate-600 cursor-pointer"
                        title="Next Page"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* VIEW 2: SCHEDULED CALLS QUEUE */
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="px-6 py-3">Lead / Recipient</th>
                    <th className="px-6 py-3">Scheduled Call Time</th>
                    <th className="px-6 py-3">Auto-Call Status</th>
                    <th className="px-6 py-3">Lead Priority</th>
                    <th className="px-6 py-3 text-right">Schedule Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredScheduledLeads.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-slate-400 text-xs italic">
                        No scheduled calls found matching the selected filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedQueueLeads.map((lead) => {
                      const contact = lead.contact;
                      const prefTime = lead.preferred_call_time!;
                      const leadDate = new Date(prefTime);
                      const isDue = leadDate <= now && lead.call_status === 'pending';
                      const isUpcoming = leadDate > now && lead.call_status === 'pending';

                      return (
                        <tr key={lead.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="font-bold text-slate-900">
                              {contact?.name || lead.title || 'Unknown Lead'}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {formatPhoneNumber(contact?.phone_number || '')}
                            </div>
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <div className="space-y-1">
                              <div className="flex items-center space-x-1.5 font-semibold text-slate-800">
                                <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                <span>
                                  {leadDate.toLocaleDateString([], {
                                    timeZone: 'Asia/Kolkata',
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric',
                                  })}, {leadDate.toLocaleTimeString([], {
                                    timeZone: 'Asia/Kolkata',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500 font-medium">
                                {isDue 
                                  ? 'Time arrived — ready to dispatch' 
                                  : isUpcoming 
                                    ? `Scheduled for ${leadDate.toLocaleDateString([], { weekday: 'short' })}`
                                    : 'Scheduled time passed'}
                              </p>
                            </div>
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap">
                            {isDue ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 animate-pulse">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                <span>Due Now (Ready)</span>
                              </span>
                            ) : isUpcoming ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <Clock className="w-3 h-3 text-blue-600" />
                                <span>Scheduled</span>
                              </span>
                            ) : lead.call_status === 'calling' ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 animate-pulse">
                                <PhoneCall className="w-3 h-3 text-emerald-600" />
                                <span>Calling...</span>
                              </span>
                            ) : lead.call_status === 'completed' ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Call Completed</span>
                              </span>
                            ) : lead.call_status === 'failed' ? (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                                <AlertCircle className="w-3 h-3 text-red-600" />
                                <span>Attempted (Failed)</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-50 text-slate-600 border border-slate-200">
                                <span>Attempted</span>
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-3.5 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                              {lead.priority || 'Normal'}
                            </span>
                          </td>

                          <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                            {/* Reschedule Button with Calendar Icon */}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLeadCallTime({
                                  leadId: lead.id,
                                  leadName: contact?.name || lead.title || 'Lead',
                                  currentTime: prefTime,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] border border-blue-200 cursor-pointer transition-colors shadow-2xs inline-flex items-center space-x-1"
                              title="Reschedule / Change Scheduled Call Time"
                            >
                              <Calendar className="w-3 h-3 text-blue-600" />
                              <span>Reschedule</span>
                            </button>

                            {/* Direct Call Button */}
                            <button
                              type="button"
                              onClick={() => {
                                setCallLeadId(lead.id);
                                if (contact?.phone_number) setCustomPhone(contact.phone_number);
                                setIsCallModalOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold text-[11px] border border-emerald-200 cursor-pointer transition-colors shadow-2xs inline-flex items-center space-x-1"
                              title="Trigger Call Immediately"
                            >
                              <Phone className="w-3 h-3 text-emerald-600" />
                              <span>Call Now</span>
                            </button>

                            {/* Lead Profile Card Button */}
                            <button
                              type="button"
                              onClick={() => openLeadCard(lead.id)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-[11px] shadow-2xs cursor-pointer"
                              title="Open Full Lead Profile"
                            >
                              Lead Card
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Scheduled Queue Pagination Controls */}
              {filteredScheduledLeads.length > 0 && (
                <div className="p-4 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-xs text-slate-500 font-medium">
                    Showing <span className="font-semibold text-slate-800">{(queueCurrentPage - 1) * QUEUE_PER_PAGE + 1}</span> to{' '}
                    <span className="font-semibold text-slate-800">{Math.min(queueCurrentPage * QUEUE_PER_PAGE, filteredScheduledLeads.length)}</span> of{' '}
                    <span className="font-semibold text-slate-800">{filteredScheduledLeads.length}</span> scheduled calls
                  </div>

                  {totalQueuePages > 1 && (
                    <div className="flex items-center space-x-1">
                      <button
                        type="button"
                        onClick={() => setQueueCurrentPage(p => Math.max(1, p - 1))}
                        disabled={queueCurrentPage === 1}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none text-slate-600 cursor-pointer"
                        title="Previous Page"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      {Array.from({ length: totalQueuePages }).map((_, idx) => {
                        const pageNum = idx + 1;
                        if (
                          pageNum === 1 || 
                          pageNum === totalQueuePages || 
                          (pageNum >= queueCurrentPage - 1 && pageNum <= queueCurrentPage + 1)
                        ) {
                          return (
                            <button
                              key={pageNum}
                              type="button"
                              onClick={() => setQueueCurrentPage(pageNum)}
                              className={cn(
                                "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                                queueCurrentPage === pageNum
                                  ? "bg-blue-600 text-white shadow-2xs"
                                  : "border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                              )}
                            >
                              {pageNum}
                            </button>
                          );
                        } else if (
                          (pageNum === queueCurrentPage - 2 && pageNum > 1) ||
                          (pageNum === queueCurrentPage + 2 && pageNum < totalQueuePages)
                        ) {
                          return <span key={pageNum} className="text-slate-400 text-xs px-0.5">...</span>;
                        }
                        return null;
                      })}

                      <button
                        type="button"
                        onClick={() => setQueueCurrentPage(p => Math.min(totalQueuePages, p + 1))}
                        disabled={queueCurrentPage === totalQueuePages}
                        className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none text-slate-600 cursor-pointer"
                        title="Next Page"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ELEVENLABS CREDENTIALS, OPENAI & DYNAMIC VARIABLES MAPPING */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          {/* Left Column: API Credentials & Automation Controls */}
          <div className="lg:col-span-6 space-y-6">

            {/* ElevenLabs API Configuration Card */}
            <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center space-x-2.5 pb-2 border-b border-border">
                <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shadow-2xs">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">ElevenLabs AI Voice Agent</h3>
                  <p className="text-xs text-muted-foreground">Conversational voice telephony credentials</p>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    ElevenLabs API Key (xi-api-key)
                  </label>
                  <input
                    type="password"
                    placeholder="xi-..."
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-1">
                      Agent ID
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. agent_..."
                      value={agentId}
                      onChange={(e) => setAgentId(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-foreground">
                        Agent Phone Number ID / Vobiz Number
                      </label>
                      <span className="text-[10px] text-primary font-bold">phnum_... or +91...</span>
                    </div>
                    <input
                      type="text"
                      placeholder="e.g. phnum_... or +91..."
                      value={phoneNumberId}
                      onChange={(e) => setPhoneNumberId(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                    />
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Found in ElevenLabs &gt; Telephony / Phone Numbers, or your direct Vobiz SIP number.
                    </p>
                  </div>
                </div>

                {/* Telephony Provider Selection */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      Telephony Provider
                    </label>
                    <span className="text-[11px] text-muted-foreground">Select how ElevenLabs dials out</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'vobiz', label: 'Vobiz', desc: 'India SIP (Recommended)', isRecommended: true },
                      { id: 'sip-trunk', label: 'SIP Trunk', desc: 'Custom SIP Trunk' },
                      { id: 'twilio', label: 'Twilio', desc: 'Twilio Number' },
                      { id: 'exotel', label: 'Exotel', desc: 'India Telephony' },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setTelephonyProvider(p.id as 'vobiz' | 'sip-trunk' | 'twilio' | 'exotel')}
                        className={cn(
                          "relative flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                          telephonyProvider === p.id
                            ? "bg-primary/10 border-primary text-foreground font-semibold shadow-2xs ring-1 ring-primary/40"
                            : "bg-muted/40 border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold">{p.label}</span>
                          {p.isRecommended && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                              Best
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground mt-0.5">{p.desc}</span>
                      </button>
                    ))}
                  </div>

                  {/* Vobiz Guided Setup Callout */}
                  {telephonyProvider === 'vobiz' && (
                    <div className="mt-3 p-3.5 bg-primary/5 border border-primary/20 rounded-xl space-y-2 text-xs">
                      <div className="flex items-center space-x-1.5 text-primary font-bold text-xs">
                        <Phone className="w-3.5 h-3.5" />
                        <span>Vobiz Number Connection Guide</span>
                      </div>
                      <ol className="list-decimal list-inside space-y-1.5 text-muted-foreground text-[11px] leading-relaxed">
                        <li>
                          In <strong className="text-foreground">ElevenLabs Dashboard</strong>, go to <strong className="text-foreground">Conversational AI &gt; Telephony / Phone Numbers</strong> (or <strong className="text-foreground">SIP Trunks</strong>).
                        </li>
                        <li>
                          Click <strong className="text-foreground">Add SIP Trunk</strong> and enter your <strong className="text-foreground">Vobiz SIP credentials</strong> (SIP Host, Username, Password, and your Vobiz virtual number).
                        </li>
                        <li>
                          Assign this SIP trunk / phone number to your Agent in ElevenLabs. Copy the assigned <code className="text-primary font-mono font-bold bg-primary/10 px-1 py-0.5 rounded">phnum_...</code> (or your Vobiz phone number).
                        </li>
                        <li>
                          Paste your <strong className="text-foreground">API Key</strong>, <strong className="text-foreground">Agent ID</strong>, and <strong className="text-foreground">Phone Number ID</strong> here, then click <strong className="text-foreground">Verify ElevenLabs Agent</strong>.
                        </li>
                      </ol>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleTestAgent}
                    disabled={isVerifying}
                    className="px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5", isVerifying && "animate-spin text-primary")} />
                    <span>{isVerifying ? 'Verifying...' : 'Verify ElevenLabs Agent & Telephony'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* OpenAI Model Configuration Card */}
            <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center shadow-2xs">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">OpenAI WhatsApp Summarizer</h3>
                    <p className="text-xs text-muted-foreground">Synthesizes WhatsApp chats into structured briefings</p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400 font-bold text-[10px] border border-purple-500/20">
                  gpt-4o-mini
                </span>
              </div>

              <div className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-foreground">
                      OpenAI API Key
                    </label>
                    <span className="text-[11px] text-muted-foreground">sk-...</span>
                  </div>
                  <div className="relative">
                    <input
                      type={showOpenAiKey ? "text" : "password"}
                      placeholder="sk-proj-..."
                      value={openaiApiKey}
                      onChange={(e) => setOpenaiApiKey(e.target.value)}
                      className="w-full pr-10 pl-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOpenAiKey(!showOpenAiKey)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showOpenAiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
                    Prior to each voice call, Livmore Realtors compiles the lead's WhatsApp messages and prompts <strong className="text-foreground">gpt-4o-mini</strong> to generate an immediate sales briefing for the agent.
                  </p>
                </div>

                <div className="pt-2 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleTestOpenAi}
                    disabled={isVerifyingOpenAi}
                    className="px-3 py-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 text-xs font-semibold transition-colors flex items-center space-x-1.5 cursor-pointer shadow-xs"
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5", isVerifyingOpenAi && "animate-spin")} />
                    <span>{isVerifyingOpenAi ? 'Verifying...' : 'Verify OpenAI Connection'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Automation Preferences & Main Save Action */}
            <div className="glass-panel border border-border bg-card/70 rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="auto-calling"
                  checked={isAutoCall}
                  onChange={(e) => setIsAutoCall(e.target.checked)}
                  className="rounded text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                />
                <label htmlFor="auto-calling" className="text-xs font-semibold text-foreground cursor-pointer">
                  Enable Auto-Calling when preferred call time arrives
                </label>
              </div>

              <div className="pt-3 border-t border-border flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">
                  {mappedVariables.length} CRM variables configured for outbound calls
                </span>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={isSaving}
                  className="px-5 py-2.5 bg-primary hover:brightness-110 text-primary-foreground rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'Saving Configurations...' : 'Save All Settings & Variables'}</span>
                </button>
              </div>
            </div>

          </div>

          {/* Right Column: Dynamic Context Variables & Webhook */}
          <div className="lg:col-span-6 space-y-6">
            
            {/* Dynamic Variables Mapping Card */}
            <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-border flex-wrap gap-2">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center shadow-2xs">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Contextual Dynamic Variables</h3>
                    <p className="text-xs text-muted-foreground">Variables passed to ElevenLabs agent on every call</p>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleSaveMappedVariables()}
                    disabled={isSavingMappedVars}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center space-x-1.5 cursor-pointer"
                  >
                    <Save className={cn("w-3.5 h-3.5", isSavingMappedVars && "animate-spin")} />
                    <span>{isSavingMappedVars ? 'Saving...' : 'Save Variables'}</span>
                  </button>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 text-[11px] font-bold border border-emerald-500/20">
                    {mappedVariables.length + 2} Variables Ready
                  </span>
                </div>
              </div>

              {/* Core System Variables (Locked & Always Active) */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
                  Core AI Briefing Variables (Always Injected)
                </span>

                <div className="p-3 bg-emerald-500/5 border border-emerald-500/20 rounded-xl space-y-1">
                  <div className="flex items-center justify-between">
                    <code className="text-xs font-bold text-emerald-400 font-mono">whatsapp_chat_summary</code>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded-md border border-emerald-500/20">
                      OpenAI GPT-4o-mini
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Synthesizes full WhatsApp customer chat into a 3-sentence briefing. If no chat exists, automatically passes <span className="font-mono text-foreground font-medium">"No previous WhatsApp chat history available."</span>
                  </p>
                </div>

                <div className="p-3 bg-primary/5 border border-primary/20 rounded-xl space-y-1">
                  <div className="flex items-center justify-between">
                    <code className="text-xs font-bold text-primary font-mono">previous_call_summary</code>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/15 px-2 py-0.5 rounded-md border border-primary/20">
                      Call Logs
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    Extracts analysis from previous completed voice calls. If no previous calls exist, automatically passes <span className="font-mono text-foreground font-medium">"No previous call history available."</span>
                  </p>
                </div>

                <div className="p-2.5 bg-muted/30 border border-border rounded-xl flex items-center justify-between">
                  <div>
                    <code className="text-xs font-bold text-foreground font-mono">client_name</code>
                    <span className="text-[11px] text-muted-foreground ml-2">Lead Contact Name or Title</span>
                  </div>
                  <span className="text-[10px] font-bold text-muted-foreground bg-muted px-2 py-0.5 rounded-md">
                    Standard
                  </span>
                </div>
              </div>

              {/* Meta Contact Name Breakdown Variables */}
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-foreground uppercase tracking-wider flex items-center space-x-1.5">
                      <User className="w-3.5 h-3.5 text-primary" />
                      <span>Contact Name Variables (from Meta / WhatsApp)</span>
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      Select specific name format to pass to ElevenLabs agent (e.g. conversational greeting by first name)
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { key: 'full_name', label: 'Full Name', desc: 'e.g. John Doe' },
                    { key: 'first_name', label: 'First Name', desc: 'e.g. John' },
                    { key: 'last_name', label: 'Last Name', desc: 'e.g. Doe' },
                  ].map((item) => {
                    const isSelected = mappedVariables.includes(item.key);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => toggleMappedVariable(item.key)}
                        className={cn(
                          "flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer",
                          isSelected
                            ? "bg-primary/10 border-primary text-foreground font-semibold shadow-2xs"
                            : "bg-muted/30 border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        <div className="flex items-center justify-between w-full mb-1">
                          <span className="font-mono text-xs font-bold">{item.key}</span>
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground font-sans">{item.label} ({item.desc})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic CRM Lead Variables Checklist */}
              <div className="space-y-3 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
                      Custom CRM Variables to Forward
                    </span>
                    <p className="text-[11px] text-muted-foreground">
                      Empty lead values are safely sent as <code className="text-foreground font-bold font-mono">"Not available"</code>
                    </p>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nameKeys = ['full_name', 'first_name', 'last_name'].filter(k => mappedVariables.includes(k));
                        const otherKeys = availableUniversalKeys.filter(k => k !== 'full_name' && k !== 'first_name' && k !== 'last_name');
                        setMappedVariables([...nameKeys, ...otherKeys]);
                      }}
                      className="text-[11px] font-bold text-primary hover:underline px-2 py-1 rounded transition-colors cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-border">|</span>
                    <button
                      type="button"
                      onClick={() => {
                        const nameKeys = ['full_name', 'first_name', 'last_name'].filter(k => mappedVariables.includes(k));
                        setMappedVariables(nameKeys);
                      }}
                      className="text-[11px] font-bold text-muted-foreground hover:text-foreground px-2 py-1 rounded transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Available Keys Checklist (Excluding name keys which have their dedicated section) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1">
                  {availableUniversalKeys
                    .filter(key => key !== 'full_name' && key !== 'first_name' && key !== 'last_name')
                    .map((key) => {
                      const isSelected = mappedVariables.includes(key);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleMappedVariable(key)}
                          className={cn(
                            "flex items-center space-x-2 p-2.5 rounded-xl border text-left transition-all text-xs font-mono cursor-pointer",
                            isSelected
                              ? "bg-primary/10 border-primary text-foreground font-bold shadow-2xs"
                              : "bg-muted/30 border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-primary shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-muted-foreground shrink-0" />
                          )}
                          <span className="truncate">{key}</span>
                        </button>
                      );
                    })}
                </div>

                {/* Add Custom Variable Input */}
                <div className="pt-2 flex items-center space-x-2">
                  <input
                    type="text"
                    placeholder="Add custom parameter key (e.g. balcony_view)"
                    value={customKeyInput}
                    onChange={(e) => setCustomKeyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomMappedKey();
                      }
                    }}
                    className="flex-1 px-3 py-2 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomMappedKey}
                    disabled={!customKeyInput.trim()}
                    className="px-3.5 py-2 bg-primary hover:brightness-110 disabled:opacity-50 text-primary-foreground rounded-xl text-xs font-bold transition-colors flex items-center space-x-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

            </div>

            {/* Post-Call Webhook Configuration Card */}
            <div className="glass-panel border border-primary/30 bg-primary/5 rounded-2xl p-6 shadow-sm space-y-4">
              <div className="flex items-center space-x-2">
                <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center">
                  !
                </span>
                <h3 className="text-sm font-bold text-foreground">Post-Call Webhook Configuration</h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                In your <strong className="text-foreground">ElevenLabs Agent Settings → Webhooks</strong>, enable <strong className="text-foreground">Post-Call Transcription</strong> and paste this URL to sync call recordings and summaries back into Livmore Realtors.
              </p>

              <div className="bg-card/90 p-3.5 rounded-xl border border-border shadow-2xs">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    Post-Call Webhook URL
                  </span>
                  <button
                    onClick={() => copyToClipboard(webhookUrl, 'webhook_url')}
                    className="text-xs text-primary hover:underline font-bold flex items-center space-x-1 cursor-pointer"
                  >
                    {copiedKey === 'webhook_url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'webhook_url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <code className="text-xs font-mono text-foreground break-all select-all">{webhookUrl}</code>
              </div>
            </div>

          </div>

        </div>
      )}

      {/* MODAL 1: Transcript, Audio & Lead Intelligence Viewer */}
      {selectedCallLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card rounded-2xl shadow-2xl border border-border w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col min-w-0">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center space-x-3">
                <div className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs",
                  selectedCallLog.status === 'completed' ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                  selectedCallLog.status === 'in-progress' ? "bg-primary/10 text-primary border border-primary/20 animate-pulse" :
                  "bg-destructive/10 text-destructive border border-destructive/20"
                )}>
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="text-sm font-bold text-foreground">
                      {selectedCallLog.contact?.name || selectedCallLog.lead?.title || 'Voice Call Record'}
                    </h3>
                    <span
                      className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border",
                        selectedCallLog.status === 'completed' ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                        selectedCallLog.status === 'in-progress' ? "bg-primary/10 text-primary border-primary/20" :
                        "bg-destructive/10 text-destructive border border-destructive/20"
                      )}
                    >
                      {selectedCallLog.status}
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-xs text-muted-foreground mt-0.5 flex-wrap">
                    <span className="font-mono">{formatPhoneNumber(selectedCallLog.to_number)}</span>
                    <span>•</span>
                    <span>
                      Duration: {selectedCallLog.duration_seconds > 0 
                        ? `${Math.floor(selectedCallLog.duration_seconds / 60)}m ${selectedCallLog.duration_seconds % 60}s` 
                        : '0s'}
                    </span>
                    {selectedCallLog.elevenlabs_conversation_id && (
                      <>
                        <span>•</span>
                        <button
                          onClick={() => copyToClipboard(selectedCallLog.elevenlabs_conversation_id!, 'conv_id')}
                          className="text-[11px] font-mono text-muted-foreground hover:text-foreground flex items-center space-x-1 cursor-pointer"
                          title="Click to copy Conversation ID"
                        >
                          <span>{selectedCallLog.elevenlabs_conversation_id.slice(0, 16)}...</span>
                          {copiedKey === 'conv_id' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedCallLog(null)}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted cursor-pointer transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 min-w-0">
              
              {/* Failure Diagnostic Alert if Failed */}
              {(selectedCallLog.status === 'failed' || selectedCallLog.status === 'no-answer' || selectedCallLog.status === 'busy') && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-xl text-xs space-y-2 min-w-0 overflow-hidden">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5 text-red-900 font-bold text-[11px] uppercase tracking-wider">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>Call Dispatch Failure Diagnostic</span>
                    </div>
                    <button
                      onClick={() => handleRetryCall(selectedCallLog)}
                      disabled={retryingLogId === selectedCallLog.id}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold text-[11px] shadow-2xs inline-flex items-center space-x-1 transition-colors cursor-pointer"
                    >
                      <RotateCcw className={cn("w-3 h-3", retryingLogId === selectedCallLog.id && "animate-spin")} />
                      <span>{retryingLogId === selectedCallLog.id ? 'Retrying...' : 'Retry Call Now'}</span>
                    </button>
                  </div>
                  <p className="text-red-800 font-mono text-xs leading-relaxed break-words">
                    {String((selectedCallLog.analysis as Record<string, any>)?.error || selectedCallLog.summary || 'Call dispatch failed')}
                  </p>
                  {Boolean((selectedCallLog.analysis as Record<string, any>)?.raw_error) && (
                    <div className="pt-1">
                      <span className="text-[10px] text-red-700 font-bold uppercase block mb-0.5">Telephony / API Response Details:</span>
                      <pre className="text-[10px] bg-red-100/60 p-2 rounded text-red-950 font-mono overflow-x-auto max-h-32 whitespace-pre-wrap break-all">
                        {JSON.stringify((selectedCallLog.analysis as Record<string, any>)?.raw_error, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* Call Audio Recording Player */}
              {(() => {
                const audioSrc = selectedCallLog.recording_url || (selectedCallLog.elevenlabs_conversation_id 
                  ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/automation-api?action=get_call_audio&conversation_id=${selectedCallLog.elevenlabs_conversation_id}` 
                  : null);

                if (!audioSrc && selectedCallLog.status !== 'completed') return null;

                return (
                  <div className="p-4 bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 rounded-2xl text-white shadow-xs border border-slate-750 space-y-3 min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                          <Volume2 className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center space-x-2">
                            <h4 className="text-xs font-bold text-white">Call Audio Recording</h4>
                            {selectedCallLog.recording_url ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                Cloud Storage
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                Live Stream Proxy
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400">Captured by ElevenLabs Voice Agent</p>
                        </div>
                      </div>

                      {selectedCallLog.elevenlabs_conversation_id && (
                        <button
                          onClick={() => handleSyncConversation(selectedCallLog.elevenlabs_conversation_id!)}
                          disabled={syncingConvId === selectedCallLog.elevenlabs_conversation_id}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 rounded-lg flex items-center space-x-1.5 transition-colors cursor-pointer"
                          title="Sync latest recording and data points from ElevenLabs"
                        >
                          <RefreshCw className={cn("w-3 h-3", syncingConvId === selectedCallLog.elevenlabs_conversation_id && "animate-spin")} />
                          <span>{syncingConvId === selectedCallLog.elevenlabs_conversation_id ? 'Syncing...' : 'Sync Recording'}</span>
                        </button>
                      )}
                    </div>

                    {audioSrc ? (
                      <div className="pt-1">
                        <audio controls className="w-full h-10 rounded-lg accent-emerald-500 bg-slate-800" preload="metadata">
                          <source src={audioSrc} type="audio/mpeg" />
                          Your browser does not support the audio element.
                        </audio>
                      </div>
                    ) : (
                      <div className="p-3 bg-slate-800/60 rounded-xl text-center text-slate-400 text-xs italic border border-slate-700">
                        Audio recording processing or not yet retrieved. Click "Sync Recording" above.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Extracted Lead Parameters (Data Collection Results) */}
              {(() => {
                const analysisObj = (selectedCallLog.analysis || {}) as Record<string, any>;
                const dataCollection = (analysisObj.data_collection_results || {}) as Record<string, any>;
                const extractedVars = (analysisObj.extracted_variables || {}) as Record<string, any>;
                
                const allKeys = Array.from(new Set([...Object.keys(dataCollection), ...Object.keys(extractedVars)]));

                if (allKeys.length === 0) return null;

                return (
                  <div className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 space-y-3 min-w-0 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <div className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-200">
                          <Sparkles className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900">Extracted Lead Parameters (Data Collection)</h4>
                          <p className="text-[10px] text-slate-500">Structured data points extracted by ElevenLabs and synced to CRM</p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                        {allKeys.length} Variables
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {allKeys.map((key) => {
                        const dcItem = dataCollection[key];
                        const rawVal = dcItem?.value !== undefined ? dcItem.value : extractedVars[key];
                        const rationale = dcItem?.rationale;
                        const displayVal = typeof rawVal === 'object' && rawVal !== null 
                          ? JSON.stringify(rawVal) 
                          : String(rawVal ?? '—');

                        return (
                          <div key={key} className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1.5 min-w-0 overflow-hidden">
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <span className="text-[11px] font-semibold text-slate-600 font-mono break-words max-w-[45%]">
                                {key.replace(/_/g, ' ')}
                              </span>
                              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-md text-xs font-bold font-mono break-all text-right max-w-[55%]">
                                {displayVal}
                              </span>
                            </div>
                            {rationale && (
                              <p className="text-[10px] text-slate-500 leading-relaxed italic bg-slate-50 p-2 rounded-lg border border-slate-100 break-words">
                                <span className="font-semibold text-slate-700 not-italic">AI Rationale: </span>
                                "{rationale}"
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* AI Summary & Outcome Title */}
              {(selectedCallLog.summary || (selectedCallLog.analysis as Record<string, any>)?.summary_title) && (
                <div className="p-4 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-xs space-y-2 min-w-0 overflow-hidden">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span className="font-bold text-emerald-900 text-[11px] uppercase tracking-wider flex items-center space-x-1.5 shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      <span>AI Call Outcome & Summary</span>
                    </span>
                    {Boolean((selectedCallLog.analysis as Record<string, any>)?.summary_title) && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs break-words truncate max-w-[50%] text-right" title={String((selectedCallLog.analysis as Record<string, any>).summary_title)}>
                        🎯 {String((selectedCallLog.analysis as Record<string, any>).summary_title)}
                      </span>
                    )}
                  </div>
                  {selectedCallLog.summary && (
                    <p className="text-emerald-900/90 leading-relaxed whitespace-pre-wrap break-words">
                      {selectedCallLog.summary}
                    </p>
                  )}
                </div>
              )}

              {/* Transcript */}
              <div className="min-w-0">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-bold text-slate-900">Conversation Transcript</h4>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {selectedCallLog.transcript?.length || 0} message turns
                  </span>
                </div>
                <div className="space-y-2.5 bg-slate-50 p-4 rounded-2xl border border-slate-200 max-h-72 overflow-y-auto">
                  {!selectedCallLog.transcript || selectedCallLog.transcript.length === 0 ? (
                    <p className="text-slate-400 text-xs italic text-center py-4">No transcript available for this call.</p>
                  ) : (
                    selectedCallLog.transcript.map((turn, i) => (
                      <div key={i} className="text-xs flex items-start space-x-2.5 min-w-0">
                        <span className={cn(
                          "font-bold uppercase text-[9px] px-2 py-0.5 rounded-md shrink-0 tracking-wider",
                          turn.role === 'agent' 
                            ? "bg-purple-100 text-purple-800 border border-purple-200" 
                            : "bg-blue-100 text-blue-800 border border-blue-200"
                        )}>
                          {turn.role === 'agent' ? 'AI Voice Agent' : 'Customer'}
                        </span>
                        <p className="text-slate-800 flex-1 leading-relaxed break-words min-w-0">{turn.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-border bg-muted/20 flex items-center justify-between">
              <div className="text-[11px] text-muted-foreground">
                {selectedCallLog.lead_id && (
                  <span className="font-medium text-foreground">Associated CRM Lead #{selectedCallLog.lead_id.slice(0, 8)}</span>
                )}
              </div>
              <div className="flex items-center space-x-2">
                {selectedCallLog.lead_id && (
                  <button
                    onClick={() => {
                      const id = selectedCallLog.lead_id;
                      setSelectedCallLog(null);
                      if (id) openLeadCard(id);
                    }}
                    className="px-3 py-1.5 bg-primary hover:brightness-110 text-primary-foreground rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all cursor-pointer shadow-2xs"
                  >
                    <span>View Lead Profile</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={() => setSelectedCallLog(null)}
                  className="px-3.5 py-1.5 border border-border hover:bg-muted text-foreground rounded-lg text-xs font-semibold cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Trigger Outbound Call Dialog */}
      {isCallModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-card rounded-2xl shadow-2xl border border-border w-full max-w-md overflow-hidden flex flex-col p-6 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">Initiate AI Voice Call</h3>
              <button
                onClick={() => setIsCallModalOpen(false)}
                className="p-1 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-foreground block mb-1">Select Existing CRM Lead</label>
                <CustomSelect
                  value={callLeadId}
                  onChange={(val) => {
                    setCallLeadId(val);
                    const sel = leads.find(l => l.id === val);
                    if (sel?.contact?.phone_number) setCustomPhone(sel.contact.phone_number);
                  }}
                  options={[
                    { value: '', label: '-- None (Direct Phone Number) --' },
                    ...leads.map(l => ({
                      value: l.id,
                      label: `${l.contact?.name || l.title} (${l.contact?.phone_number || 'No phone'})`,
                    }))
                  ]}
                />
              </div>

              <div>
                <label className="font-semibold text-foreground block mb-1">Or Enter Recipient Phone Number</label>
                <input
                  type="text"
                  placeholder="e.g. +919876543210"
                  value={customPhone}
                  onChange={(e) => setCustomPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
                />
              </div>

              {/* Contextual dynamic variables preview */}
              <div className="p-3 bg-primary/5 border border-primary/20 rounded-xl space-y-1.5">
                <div className="flex items-center space-x-1.5 text-primary font-bold text-[11px]">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span>Dynamic AI Context Prepared for this Call:</span>
                </div>
                <ul className="text-[11px] text-muted-foreground space-y-0.5 font-mono">
                  <li>• <span className="font-bold text-foreground">whatsapp_chat_summary</span>: Summarized via GPT-4o-mini</li>
                  <li>• <span className="font-bold text-foreground">previous_call_summary</span>: From call logs</li>
                  <li>• <span className="font-bold text-foreground">CRM Parameters</span>: {mappedVariables.length} mapped variables</li>
                </ul>
                <p className="text-[10px] text-muted-foreground italic">
                  Empty CRM fields will safely pass as "Not available".
                </p>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end space-x-2 border-t border-border">
              <button
                type="button"
                onClick={() => setIsCallModalOpen(false)}
                className="px-3.5 py-2 text-xs font-semibold text-muted-foreground hover:bg-muted rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleTriggerCall}
                disabled={isTriggeringCall}
                className="px-4 py-2 bg-primary hover:brightness-110 text-primary-foreground rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-sm transition-all cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{isTriggeringCall ? 'Placing Call...' : 'Start Voice Call'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEAD PROFILE MODAL IN-PLACE */}
      {selectedLeadForModal && (
        <LeadProfileModal
          lead={selectedLeadForModal}
          onClose={() => setSelectedLeadForModal(null)}
          onUpdate={loadData}
          universalVarKeys={availableUniversalKeys}
        />
      )}

      {/* PREFERRED CALL TIME RESCHEDULE MODAL */}
      {editingLeadCallTime && (
        <RescheduleCallModal
          leadName={editingLeadCallTime.leadName}
          initialTime={editingLeadCallTime.currentTime}
          isSaving={isSavingCallTime}
          onSave={(newIso) => handleUpdateLeadPreferredCallTime(editingLeadCallTime.leadId, newIso)}
          onClose={() => setEditingLeadCallTime(null)}
        />
      )}

      {/* IN-APP CALL DISPATCH FEEDBACK MODAL */}
      <CallDispatchModal
        isOpen={dispatchedCallInfo.isOpen}
        phoneNumber={dispatchedCallInfo.phoneNumber}
        leadName={dispatchedCallInfo.leadName}
        onClose={() => setDispatchedCallInfo({ isOpen: false, phoneNumber: '', leadName: '' })}
        onViewLogs={() => {
          setSubView('logs');
        }}
      />

    </div>
  );
};
