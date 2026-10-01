import React, { useState, useEffect, useMemo } from 'react';
import { 
  CalendarClock, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  Circle, 
  Plus, 
  Search, 
  MessageSquare, 
  ExternalLink, 
  Kanban, 
  Trash2,
  X,
  CalendarCheck,
  RefreshCw,
  Edit3,
  Phone,
  Zap,
  Send,
  Sparkles,
  Activity,
  Bot,
  Copy,
  Check,
  Sliders,
  BellRing,
  PhoneCall,
  UserCheck,
  AlertCircle,
  FileText,
  ChevronLeft,
  ChevronRight,
  Power,
  Ban
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { DateTimePicker } from '@/components/ui/DateTimePicker';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { useToast } from '@/context/ToastContext';
import { getStageColorStyles } from '@/lib/stages';
import {
  getFollowupSettings,
  saveFollowupSettings,
  isPlaceholderFollowupUrl,
  computeFollowupCandidates,
  extractFollowupActionsFromLeads,
  saveFollowupAction,
  formatUnifiedConversation,
  formatUnifiedCalls,
  formatUnifiedPreviousFollowups,
  buildUnifiedFollowupPayload,
  toggleLeadFollowupStatus,
  type FollowupSettings,
  type FollowupCandidate,
  type FollowupActionRecord,
} from '@/lib/followups';
import type { CrmLead, CrmStage, CrmTask } from '@/types/database';

interface EnrichedTask extends CrmTask {
  lead?: CrmLead;
}

interface FollowupsViewProps {
  onOpenChat: (contactId: string) => void;
  onOpenLead: (leadId: string) => void;
}

export const FollowupsView: React.FC<FollowupsViewProps> = ({
  onOpenChat,
  onOpenLead,
}) => {
  // Top Level Navigation Tabs
  const [activeTab, setActiveTab] = useState<'dashboard' | 'setup'>('dashboard');
  const [dashboardSection, setDashboardSection] = useState<'automated' | 'manual_tasks'>('automated');

  // Automated Follow-up State
  const [followupSettings, setFollowupSettings] = useState<FollowupSettings>(getFollowupSettings);
  const [isTriggeringId, setIsTriggeringId] = useState<string | null>(null);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [copiedActionPayload, setCopiedActionPayload] = useState(false);

  // Filters & Pagination for Automated Re-engagement
  const [candidateFilter, setCandidateFilter] = useState<'all' | 'due' | 'upcoming' | 'disabled'>('all');
  const [candidateSearch, setCandidateSearch] = useState('');
  const [candidatesCurrentPage, setCandidatesCurrentPage] = useState(1);
  const CANDIDATES_PER_PAGE = 9;
  const [isTogglingFollowupId, setIsTogglingFollowupId] = useState<string | null>(null);

  const [historyFilter, setHistoryFilter] = useState<'all' | 'template' | 'call' | 'none'>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [historyCurrentPage, setHistoryCurrentPage] = useState(1);
  const HISTORY_PER_PAGE = 8;

  // CRM Tasks State
  const [tasks, setTasks] = useState<EnrichedTask[]>([]);
  const [stages, setStages] = useState<CrmStage[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [taskSearchQuery, setTaskSearchQuery] = useState('');
  const [taskFilterType, setTaskFilterType] = useState<'all' | 'pending' | 'today' | 'overdue' | 'completed'>('all');
  const [taskViewMode, setTaskViewMode] = useState<'timeline' | 'stages'>('timeline');

  // CRM Task Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDateTime, setNewTaskDateTime] = useState<string | null>(null);
  const [isCreatingTask, setIsCreatingTask] = useState(false);

  // Reschedule & Delete State
  const [reschedulingTaskId, setReschedulingTaskId] = useState<string | null>(null);
  const [rescheduleDateTime, setRescheduleDateTime] = useState<string | null>(null);
  const [taskToDeleteId, setTaskToDeleteId] = useState<string | null>(null);
  const [isDeletingTask, setIsDeletingTask] = useState(false);

  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();

  // Load backend CRM data
  const fetchData = async () => {
    try {
      setIsLoading(true);
      const [tasksRes, stagesRes, leadsRes, autoSettingsRes] = await Promise.all([
        supabase
          .from('crm_tasks')
          .select(`
            *,
            lead:crm_leads(
              *,
              contact:contacts(*),
              stage:crm_stages(*)
            )
          `)
          .order('due_date', { ascending: true }),
        supabase
          .from('crm_stages')
          .select('*')
          .order('position', { ascending: true }),
        supabase
          .from('crm_leads')
          .select(`
            *,
            contact:contacts(*),
            stage:crm_stages(*),
            tasks:crm_tasks(*),
            call_logs:call_logs(*),
            notes:crm_notes(*)
          `)
          .order('updated_at', { ascending: false }),
        supabase
          .from('automation_settings')
          .select('*')
          .limit(1)
          .maybeSingle(),
      ]);

      if (tasksRes.data) setTasks(tasksRes.data as unknown as EnrichedTask[]);
      if (stagesRes.data) setStages(stagesRes.data);
      if (leadsRes.data) setLeads(leadsRes.data as unknown as CrmLead[]);

      // Sync Follow-up Webhook Settings between Supabase automation_settings and localStorage
      if (autoSettingsRes.data) {
        const dbUrl = autoSettingsRes.data.followup_webhook_url;
        const localSettings = getFollowupSettings();
        if (!isPlaceholderFollowupUrl(dbUrl)) {
          const merged: FollowupSettings = {
            webhook_url: dbUrl.trim(),
            is_enabled: autoSettingsRes.data.is_followup_enabled ?? localSettings.is_enabled ?? true,
            inactivity_hours: autoSettingsRes.data.followup_inactivity_hours ?? localSettings.inactivity_hours ?? 24,
            updated_at: autoSettingsRes.data.updated_at,
          };
          saveFollowupSettings(merged);
          setFollowupSettings(merged);
        } else if (!isPlaceholderFollowupUrl(localSettings.webhook_url)) {
          // Push localStorage URL up to Supabase so backend edge functions can use it for post-call triggers
          await supabase
            .from('automation_settings')
            .update({
              followup_webhook_url: localSettings.webhook_url.trim(),
              is_followup_enabled: localSettings.is_enabled ?? true,
              followup_inactivity_hours: localSettings.inactivity_hours ?? 24,
              updated_at: new Date().toISOString(),
            })
            .eq('id', autoSettingsRes.data.id);
        } else {
          const cleaned: FollowupSettings = {
            ...localSettings,
            webhook_url: '',
          };
          saveFollowupSettings(cleaned);
          setFollowupSettings(cleaned);
        }
      }
    } catch (err) {
      console.error('Error fetching followups:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    // Realtime subscription for live follow-up synchronization
    const channel = supabase
      .channel('followups_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_notes' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, () => {
        fetchData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Compute Upcoming Follow-up Candidates (24-Hour Rolling Inactivity)
  const candidates = useMemo(() => {
    return computeFollowupCandidates(leads, followupSettings);
  }, [leads, followupSettings]);

  // Filtered Upcoming Candidates
  const filteredCandidates = useMemo(() => {
    return candidates.filter(c => {
      if (candidateFilter === 'due' && (!c.is_due || c.is_followup_disabled)) return false;
      if (candidateFilter === 'upcoming' && (c.is_due || c.is_followup_disabled)) return false;
      if (candidateFilter === 'disabled' && !c.is_followup_disabled) return false;
      if (candidateSearch.trim()) {
        const q = candidateSearch.toLowerCase();
        const matchName = c.contact_name.toLowerCase().includes(q);
        const matchPhone = c.phone_number.includes(q);
        const matchStage = c.stage_name.toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchStage) return false;
      }
      return true;
    });
  }, [candidates, candidateFilter, candidateSearch]);

  // Extract recorded Follow-up Actions (from lead.custom_variables.followup_history & local storage)
  const actionHistory = useMemo(() => {
    return extractFollowupActionsFromLeads(leads);
  }, [leads]);

  // Filtered Action History
  const filteredHistory = useMemo(() => {
    return actionHistory.filter(act => {
      if (historyFilter !== 'all' && act.follow_up_type !== historyFilter) return false;
      if (historySearch.trim()) {
        const q = historySearch.toLowerCase();
        const matchName = act.contact_name.toLowerCase().includes(q);
        const matchPhone = act.phone_number.includes(q);
        const matchTemplate = (act.template_name || '').toLowerCase().includes(q);
        const matchReason = (act.reason || '').toLowerCase().includes(q);
        const matchNote = (act.internal_note || '').toLowerCase().includes(q);
        if (!matchName && !matchPhone && !matchTemplate && !matchReason && !matchNote) return false;
      }
      return true;
    });
  }, [actionHistory, historyFilter, historySearch]);

  // Reset pagination to page 1 on filter/search change
  useEffect(() => {
    setCandidatesCurrentPage(1);
  }, [candidateFilter, candidateSearch]);

  useEffect(() => {
    setHistoryCurrentPage(1);
  }, [historyFilter, historySearch]);

  const totalCandidatePages = Math.max(1, Math.ceil(filteredCandidates.length / CANDIDATES_PER_PAGE));
  const paginatedCandidates = useMemo(() => {
    const start = (candidatesCurrentPage - 1) * CANDIDATES_PER_PAGE;
    return filteredCandidates.slice(start, start + CANDIDATES_PER_PAGE);
  }, [filteredCandidates, candidatesCurrentPage]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PER_PAGE));
  const paginatedHistory = useMemo(() => {
    const start = (historyCurrentPage - 1) * HISTORY_PER_PAGE;
    return filteredHistory.slice(start, start + HISTORY_PER_PAGE);
  }, [filteredHistory, historyCurrentPage]);

  // KPI Metrics Calculation
  const metrics = useMemo(() => {
    const totalActions = actionHistory.length;
    const dueCount = candidates.filter(c => c.is_due && !c.is_followup_disabled).length;
    const disabledCount = candidates.filter(c => c.is_followup_disabled).length;
    const queueTotal = candidates.length;
    const templateActions = actionHistory.filter(a => a.follow_up_type === 'template').length;
    const callActions = actionHistory.filter(a => a.follow_up_type === 'call').length;

    return {
      totalActions,
      dueCount,
      disabledCount,
      queueTotal,
      templateActions,
      callActions,
      inactivityHours: followupSettings.inactivity_hours || 24,
    };
  }, [actionHistory, candidates, followupSettings]);

  // Toggle 24-hour Automated Follow-up for a lead / phone number
  const handleToggleFollowup = async (leadId: string, disable: boolean) => {
    setIsTogglingFollowupId(leadId);
    try {
      // Optimistic update in local state
      setLeads(prevLeads =>
        prevLeads.map(l => {
          if (l.id === leadId) {
            return {
              ...l,
              custom_variables: {
                ...(l.custom_variables || {}),
                disable_followup: disable,
              },
            };
          }
          return l;
        })
      );

      const res = await toggleLeadFollowupStatus(supabase, leadId, disable);
      if (res.success) {
        toastSuccess(
          'Follow-up Updated',
          `24-hour automated follow-up ${disable ? 'disabled' : 'enabled'} for this number.`
        );
      } else {
        toastError('Update Failed', res.error || 'Could not update follow-up setting');
        fetchData();
      }
    } catch {
      toastError('Network Error', 'Could not update follow-up setting');
      fetchData();
    } finally {
      setIsTogglingFollowupId(null);
    }
  };

  // Trigger Follow-up Webhook Action for Candidate (Sends unified conversation, call, and follow-up history)
  const handleTriggerCandidateWebhook = async (candidate: FollowupCandidate) => {
    setIsTriggeringId(candidate.lead_id);

    try {
      const candidateLead = leads.find(l => l.id === candidate.lead_id);

      // Fetch messages for contact
      const { data: messages } = await supabase
        .from('messages')
        .select('*')
        .eq('contact_id', candidate.contact_id)
        .order('created_at', { ascending: true })
        .limit(100);

      // Fetch calls for lead/contact
      const last10 = candidate.phone_number.slice(-10);
      const { data: callLogs } = await supabase
        .from('call_logs')
        .select('*')
        .or(`lead_id.eq.${candidate.lead_id},contact_id.eq.${candidate.contact_id},to_number.ilike.%${last10}%`)
        .order('created_at', { ascending: true });

      // Fetch notes for lead
      const { data: notes } = await supabase
        .from('crm_notes')
        .select('*')
        .eq('lead_id', candidate.lead_id)
        .order('created_at', { ascending: true });

      // Format conversation, call, and previous follow-ups as single strings
      const conversationHistory = formatUnifiedConversation(messages || []);
      const callHistory = formatUnifiedCalls(callLogs || []);
      const previousFollowups = formatUnifiedPreviousFollowups(
        candidateLead?.custom_variables?.followup_history,
        notes || candidateLead?.notes
      );

      // Build clean outbound payload strictly matching user specifications (discrete top-level variables)
      const followupPayload = buildUnifiedFollowupPayload({
        phone_number: candidate.phone_number,
        contact_name: candidate.contact_name,
        lead_stage: candidate.stage_name,
        source: candidateLead?.source || candidateLead?.custom_variables?.source,
        budget: candidate.budget || candidateLead?.budget,
        configuration: candidate.configuration || candidateLead?.configuration,
        preferred_location: candidateLead?.preferred_location,
        preferred_call_time: candidateLead?.preferred_call_time,
        conversation_history: conversationHistory,
        call_history: callHistory,
        previous_followups: previousFollowups,
        custom_variables: candidateLead?.custom_variables || {},
        trigger_description: 'Follow-up triggered: 24 hours of inactivity across all communication',
      });

      // 1. Primary & Reliable Dispatch: Server-to-server via automation-api (guarantees pure application/json with no browser CORS downgrades)
      let backendDispatched = false;
      try {
        const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'x-api-key': 'liv_sec_53227e83b0416803263b1e1f645c302b',
          },
          body: JSON.stringify({
            action: 'trigger_followup_webhook',
            phone_number: candidate.phone_number,
            webhook_url: followupSettings.webhook_url,
          }),
        });
        if (res.ok) {
          backendDispatched = true;
        }
      } catch (backendErr) {
        console.warn('Backend automation-api webhook dispatch notice:', backendErr);
      }

      // 2. Direct browser dispatch fallback (ONLY if backend dispatch failed with network error)
      if (!backendDispatched && followupSettings.webhook_url && followupSettings.webhook_url.trim()) {
        try {
          await fetch(followupSettings.webhook_url.trim(), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(followupPayload),
          });
        } catch {
          // Direct browser fetch hit CORS or network boundary
        }
      }

      toastSuccess(`Lead data & conversation history sent to Follow-up Agent for ${candidate.contact_name}!`);

      // Save a local record so operator gets immediate feedback in dashboard
      saveFollowupAction({
        lead_id: candidate.lead_id,
        contact_name: candidate.contact_name,
        phone_number: candidate.phone_number,
        follow_up_type: 'template',
        template_name: 'Webhook Triggered',
        reason: 'Manual trigger from Follow-up Dashboard',
        internal_note: `Dispatched full context (inactivity: ${candidate.hours_inactive}h) to external webhook`,
        lead_stage: candidate.stage_name,
      });
      fetchData();
    } catch (err: unknown) {
      console.error('Trigger candidate error:', err);
      toastError('Network error while triggering follow-up webhook.');
    } finally {
      setIsTriggeringId(null);
    }
  };

  // Test Outbound Webhook Connectivity
  const handleTestWebhookPing = async () => {
    if (!followupSettings.webhook_url.trim()) {
      toastWarning('Please enter an Outbound Webhook URL first.');
      return;
    }
    setIsTestingWebhook(true);
    try {
      const samplePayload = {
        event: 'followup_trigger_due',
        timestamp: new Date().toISOString(),
        is_test_ping: true,
        phone_number: '919876543210',
        trigger: {
          condition: '24h_inactivity',
          hours_inactive: 24,
          description: 'Follow-up triggered: 24 hours of inactivity across all channels',
        },
        contact: {
          name: 'Lead Name (Sample)',
          phone_number: '919876543210',
        },
        lead: {
          stage: 'Call Completed',
          budget: '₹1.2 Cr',
          configuration: 'Villa Plot',
          preferred_call_time: new Date().toISOString(),
          custom_variables: {
            preferred_location: 'Prime Belt',
            lead_source: 'Meta Ad Campaign',
          },
        },
        conversation_history: `[Sep 24, 2026, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 24, 2026, 10:32 AM] Business (Template: livmore_brochure_invite): Thank you for your interest! Here is our latest brochure.\n[Sep 24, 2026, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 24, 2026, 11:20 AM] Business: We have flexible milestone plans.`,
        call_history: `Call 1 (Sep 24, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday.`,
        previous_followups: `No previous follow-up recorded yet.`,
      };

      await fetch(followupSettings.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(samplePayload),
        mode: 'no-cors',
      });

      toastSuccess('Test Follow-up Webhook dispatched! Check your webhook receiver / n8n workflow execution logs.');
    } catch (err) {
      console.error('Test webhook failed:', err);
      toastError('Network error while testing webhook URL. Please check connection and URL format.');
    } finally {
      setIsTestingWebhook(false);
    }
  };

  // Save Settings Handler
  const handleSaveSettings = async () => {
    setIsSavingSettings(true);
    try {
      const updated = {
        ...followupSettings,
        updated_at: new Date().toISOString(),
      };
      saveFollowupSettings(updated);
      setFollowupSettings(updated);

      // Persist to Supabase automation_settings so backend edge functions can trigger follow-ups after calls
      const { data: existingAuto } = await supabase
        .from('automation_settings')
        .select('id')
        .limit(1)
        .maybeSingle();

      if (existingAuto?.id) {
        await supabase
          .from('automation_settings')
          .update({
            followup_webhook_url: updated.webhook_url.trim(),
            is_followup_enabled: updated.is_enabled,
            followup_inactivity_hours: updated.inactivity_hours,
            updated_at: updated.updated_at,
          })
          .eq('id', existingAuto.id);
      }

      if (!isPlaceholderFollowupUrl(updated.webhook_url)) {
        try {
          await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            },
            body: JSON.stringify({
              action: 'dispatch_due_calls',
              followup_webhook_url: updated.webhook_url.trim(),
            }),
          });
        } catch {}
      }

      toastSuccess('Follow-up settings saved & synced to cloud successfully!');
    } catch (err) {
      console.error('Error saving settings:', err);
      toastError('Failed to save settings.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Copy sample payload
  const handleCopySamplePayload = (payloadStr: string) => {
    navigator.clipboard.writeText(payloadStr);
    setCopiedPayload(true);
    setTimeout(() => setCopiedPayload(false), 2000);
    toastSuccess('Webhook JSON payload copied to clipboard!');
  };

  const handleCopyActionPayload = (payloadStr: string) => {
    navigator.clipboard.writeText(payloadStr);
    setCopiedActionPayload(true);
    setTimeout(() => setCopiedActionPayload(false), 2000);
    toastSuccess('Inbound Action JSON schema copied to clipboard!');
  };

  // CRM Task handlers
  const handleToggleTaskCompletion = async (task: EnrichedTask) => {
    const updatedStatus = !task.is_completed;
    const completedAt = updatedStatus ? new Date().toISOString() : null;

    setTasks(prev =>
      prev.map(t => (t.id === task.id ? { ...t, is_completed: updatedStatus, completed_at: completedAt } : t))
    );

    try {
      const { error } = await supabase
        .from('crm_tasks')
        .update({ is_completed: updatedStatus, completed_at: completedAt })
        .eq('id', task.id);

      if (error) {
        console.error('Failed to update task status:', error);
        fetchData();
      }
    } catch (err) {
      console.error('Error toggling task completion:', err);
      fetchData();
    }
  };

  const handleConfirmDeleteTask = async () => {
    if (!taskToDeleteId) return;
    setIsDeletingTask(true);
    const id = taskToDeleteId;
    setTasks(prev => prev.filter(t => t.id !== id));
    try {
      await supabase.from('crm_tasks').delete().eq('id', id);
      toastSuccess('Task removed successfully.');
    } catch (err) {
      console.error('Error deleting task:', err);
      toastError('Failed to delete task.');
      fetchData();
    } finally {
      setIsDeletingTask(false);
      setTaskToDeleteId(null);
    }
  };

  const handleSaveReschedule = async (taskId: string) => {
    if (!rescheduleDateTime) return;
    try {
      setTasks(prev =>
        prev.map(t => (t.id === taskId ? { ...t, due_date: rescheduleDateTime } : t))
      );
      setReschedulingTaskId(null);
      await supabase
        .from('crm_tasks')
        .update({ due_date: rescheduleDateTime })
        .eq('id', taskId);
      toastSuccess('Due date & time updated successfully.');
    } catch (err) {
      console.error('Error rescheduling task:', err);
      toastError('Failed to reschedule task.');
      fetchData();
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadId || !newTaskTitle.trim()) {
      toastError('Please select a lead and enter a task title.');
      return;
    }

    setIsCreatingTask(true);
    try {
      const { error } = await supabase.from('crm_tasks').insert({
        lead_id: selectedLeadId,
        title: newTaskTitle.trim(),
        due_date: newTaskDateTime,
        is_completed: false,
      });

      if (error) {
        toastError(`Failed to schedule task: ${error.message}`);
      } else {
        toastSuccess('Follow-up task scheduled successfully.');
        setIsCreateModalOpen(false);
        setNewTaskTitle('');
        setNewTaskDateTime(null);
        setSelectedLeadId('');
        fetchData();
      }
    } catch (err) {
      console.error('Error creating task:', err);
      toastError('Network error while scheduling task.');
    } finally {
      setIsCreatingTask(false);
    }
  };

  // Date classification helpers for CRM tasks
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const todayEnd = todayStart + 24 * 60 * 60 * 1000 - 1;
  const tomorrowStart = todayEnd + 1;
  const tomorrowEnd = tomorrowStart + 24 * 60 * 60 * 1000 - 1;

  const getTaskTimelineBucket = (task: EnrichedTask): 'overdue' | 'today' | 'tomorrow' | 'upcoming' | 'completed' => {
    if (task.is_completed) return 'completed';
    if (!task.due_date) return 'upcoming';

    const dueTime = new Date(task.due_date).getTime();
    if (dueTime < todayStart) return 'overdue';
    if (dueTime >= todayStart && dueTime <= todayEnd) return 'today';
    if (dueTime >= tomorrowStart && dueTime <= tomorrowEnd) return 'tomorrow';
    return 'upcoming';
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter(task => {
      const titleMatch = task.title.toLowerCase().includes(taskSearchQuery.toLowerCase());
      const leadNameMatch = task.lead?.contact?.name?.toLowerCase().includes(taskSearchQuery.toLowerCase()) || false;
      const phoneMatch = task.lead?.contact?.phone_number?.includes(taskSearchQuery) || false;
      const matchesSearch = titleMatch || leadNameMatch || phoneMatch;

      if (!matchesSearch) return false;

      const bucket = getTaskTimelineBucket(task);
      if (taskFilterType === 'all') return true;
      if (taskFilterType === 'pending') return !task.is_completed;
      if (taskFilterType === 'today') return bucket === 'today';
      if (taskFilterType === 'overdue') return bucket === 'overdue';
      if (taskFilterType === 'completed') return bucket === 'completed';
      return true;
    });
  }, [tasks, taskSearchQuery, taskFilterType]);

  const timelineBuckets = useMemo(() => {
    return {
      overdue: filteredTasks.filter(t => getTaskTimelineBucket(t) === 'overdue'),
      today: filteredTasks.filter(t => getTaskTimelineBucket(t) === 'today'),
      tomorrow: filteredTasks.filter(t => getTaskTimelineBucket(t) === 'tomorrow'),
      upcoming: filteredTasks.filter(t => getTaskTimelineBucket(t) === 'upcoming'),
      completed: filteredTasks.filter(t => getTaskTimelineBucket(t) === 'completed'),
    };
  }, [filteredTasks]);

  const formatDueDisplay = (dateStr: string | null) => {
    if (!dateStr) return { text: 'No due date', colorClass: 'text-slate-400 bg-slate-100 border-slate-200' };
    const date = new Date(dateStr);
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dueTime = date.getTime();

    if (dueTime < todayStart) {
      return {
        text: `Overdue (${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr})`,
        colorClass: 'text-rose-700 bg-rose-50 border-rose-200 font-semibold',
        isOverdue: true,
      };
    }
    if (dueTime >= todayStart && dueTime <= todayEnd) {
      return {
        text: `Today at ${timeStr}`,
        colorClass: 'text-amber-800 bg-amber-50 border-amber-200 font-semibold',
        isToday: true,
      };
    }
    if (dueTime >= tomorrowStart && dueTime <= tomorrowEnd) {
      return {
        text: `Tomorrow at ${timeStr}`,
        colorClass: 'text-blue-800 bg-blue-50 border-blue-200 font-medium',
        isTomorrow: true,
      };
    }
    return {
      text: `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`,
      colorClass: 'text-slate-700 bg-slate-100 border-slate-200',
    };
  };

  const leadSelectOptions = useMemo(() => {
    return leads.map(l => ({
      value: l.id,
      label: `${l.contact?.name || 'Unnamed Lead'} (${formatPhoneNumber(l.contact?.phone_number || '')}) • ${l.title}`,
      description: l.property_type ? `${l.property_type} - ${l.budget || 'Budget flexible'}` : undefined,
    }));
  }, [leads]);

  // Source Badge Helper for Candidate
  const getSourceBadge = (source: FollowupCandidate['last_activity_source']) => {
    switch (source) {
      case 'customer_message':
        return {
          title: 'Customer Message',
          badgeClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
          icon: <MessageSquare className="w-3 h-3" />,
        };
      case 'business_message':
        return {
          title: 'Business Reply',
          badgeClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
          icon: <Send className="w-3 h-3" />,
        };
      case 'template':
        return {
          title: 'Template Sent',
          badgeClass: 'bg-violet/10 text-violet border-violet/20',
          icon: <Bot className="w-3 h-3" />,
        };
      case 'call':
        return {
          title: 'Voice Call',
          badgeClass: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
          icon: <PhoneCall className="w-3 h-3" />,
        };
      case 'created':
      default:
        return {
          title: 'Lead Created',
          badgeClass: 'bg-muted/70 text-muted-foreground border-border',
          icon: <UserCheck className="w-3 h-3" />,
        };
    }
  };

  // Follow-up Action Badge Helper
  const getActionBadge = (type: FollowupActionRecord['follow_up_type'], templateName?: string | null, callTime?: string | null) => {
    switch (type) {
      case 'template':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Template: {templateName || 'WhatsApp Template'}</span>
          </span>
        );
      case 'call':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-500/15 text-blue-500 border border-blue-500/30">
            <PhoneCall className="w-3.5 h-3.5" />
            <span>Scheduled Call {callTime ? `at ${new Date(callTime).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
          </span>
        );
      case 'none':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-muted text-muted-foreground border border-border">
            <Clock className="w-3.5 h-3.5" />
            <span>Moved to Dormant</span>
          </span>
        );
      default:
        return null;
    }
  };

  // Render CRM Task Card
  const renderTaskCard = (task: EnrichedTask) => {
    const stage = task.lead?.stage;
    const stageStyles = getStageColorStyles(stage?.slug, stage?.color);
    const dueInfo = formatDueDisplay(task.due_date);

    return (
      <div
        key={task.id}
        className={cn(
          "group glass-panel rounded-2xl p-4 transition-all hover:-translate-y-0.5 hover:border-primary/50 relative overflow-hidden flex flex-col justify-between gap-3 text-foreground",
          task.is_completed ? "border-border bg-card/40 opacity-70" : "border-border"
        )}
      >
        <div className="flex items-start justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => handleToggleTaskCompletion(task)}
            className="flex items-center gap-2.5 text-left group-hover:text-primary transition-colors flex-1 min-w-0 cursor-pointer"
          >
            {task.is_completed ? (
              <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            ) : (
              <Circle className="w-5 h-5 text-muted-foreground group-hover:text-primary shrink-0 mt-0.5" />
            )}
            <span
              className={cn(
                "text-sm font-semibold text-foreground line-clamp-1 flex-1",
                task.is_completed && "line-through text-muted-foreground"
              )}
            >
              {task.lead?.contact?.name || 'Unnamed Lead'}
            </span>
          </button>

          {stage && (
            <span
              style={{
                backgroundColor: stageStyles.bgLight,
                color: stageStyles.textDark,
                borderColor: stageStyles.borderLight,
              }}
              className="px-2 py-0.5 text-[10px] font-bold rounded-md border shrink-0 shadow-2xs"
            >
              {stage.name}
            </span>
          )}
        </div>

        <div className="pl-7.5 space-y-2">
          <p className={cn("text-xs font-medium text-foreground", task.is_completed && "text-muted-foreground")}>
            {task.title}
          </p>

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span className={cn("px-2 py-0.5 rounded-md text-[11px] border shadow-2xs", dueInfo.colorClass)}>
              {dueInfo.text}
            </span>
          </div>

          {reschedulingTaskId === task.id && (
            <div className="pt-2 space-y-2 border-t border-border animate-in fade-in">
              <span className="text-[11px] font-semibold text-foreground block">Select New Follow-up Time:</span>
              <DateTimePicker
                value={rescheduleDateTime}
                onChange={setRescheduleDateTime}
                placeholder="Pick new date & time..."
                placement="top"
              />
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setReschedulingTaskId(null)}
                  className="px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground rounded-lg border border-border cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveReschedule(task.id)}
                  className="px-3 py-1 text-xs bg-primary text-primary-foreground font-semibold rounded-lg shadow-2xs hover:bg-primary/90 cursor-pointer"
                >
                  Save Time
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
          <div className="flex items-center gap-1.5">
            {task.lead?.contact_id && (
              <button
                type="button"
                onClick={() => onOpenChat(task.lead!.contact_id)}
                className="flex items-center gap-1 px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                title="Open live chat on WhatsApp"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Chat</span>
              </button>
            )}

            {task.lead_id && (
              <button
                type="button"
                onClick={() => onOpenLead(task.lead_id)}
                className="flex items-center gap-1 px-2 py-1 bg-card/70 hover:bg-muted/60 text-muted-foreground hover:text-foreground border border-border rounded-lg text-xs font-medium transition-colors cursor-pointer"
                title="View lead profile in CRM Kanban"
              >
                <ExternalLink className="w-3 h-3 text-muted-foreground" />
                <span>Lead</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setRescheduleDateTime(task.due_date);
                setReschedulingTaskId(reschedulingTaskId === task.id ? null : task.id);
              }}
              className="p-1 rounded-lg text-muted-foreground hover:text-primary hover:bg-muted/60 transition-colors cursor-pointer"
              title="Reschedule task date & time"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setTaskToDeleteId(task.id)}
              className="p-1 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
              title="Delete task"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-screen w-full flex flex-col bg-background text-foreground overflow-hidden select-none">
      
      {/* Top Header Bar */}
      <div className="px-6 py-3 bg-card/40 backdrop-blur-md border-b border-border flex items-center justify-between gap-4 shadow-xs shrink-0">
        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center space-x-2 text-foreground">
            <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-display font-semibold tracking-tight">Smart Follow-up System</h1>
              <p className="text-[11px] text-muted-foreground font-sans">Rolling 24-hour inactivity engine & AI webhook re-engagement</p>
            </div>
          </div>

          {/* Primary View Mode Switcher: Dashboard vs Setup */}
          <div className="flex items-center bg-muted/40 p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={cn(
                "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer font-sans",
                activeTab === 'dashboard'
                  ? "bg-card text-foreground shadow-2xs font-bold border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Activity className="w-3.5 h-3.5 text-primary" />
              <span>Follow-up Dashboard</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={cn(
                "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer font-sans",
                activeTab === 'setup'
                  ? "bg-card text-foreground shadow-2xs font-bold border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Sliders className="w-3.5 h-3.5 text-violet" />
              <span>Settings & Webhook API</span>
            </button>
          </div>
        </div>

        {/* Right Side Header Controls */}
        <div className="flex items-center gap-2.5">
          {activeTab === 'dashboard' && dashboardSection === 'manual_tasks' && (
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-semibold shadow-xs hover:shadow-md transition-all cursor-pointer shrink-0 font-sans"
            >
              <Plus className="w-4 h-4" />
              <span>Schedule CRM Task</span>
            </button>
          )}

          <button
            type="button"
            onClick={fetchData}
            className="p-2 rounded-xl border border-border bg-card/70 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Refresh leads and tasks"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isLoading && "animate-spin text-primary")} />
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">

        {isPlaceholderFollowupUrl(followupSettings.webhook_url) && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-foreground">Follow-up Agent Webhook URL Required</h3>
                <p className="text-xs text-muted-foreground mt-0.5 font-sans">
                  Please enter and save your n8n Follow-up Agent Webhook URL in <strong>Settings &amp; Webhook API</strong> so post-call and 24-hour follow-up triggers can reach your agent.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-all cursor-pointer shrink-0 font-sans"
            >
              Configure Webhook URL
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 1: FOLLOW-UP DASHBOARD & ACTIVITY */}
        {/* ========================================================================= */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            
            {/* Top KPI Metrics Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Metric 1: Due Now */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block font-sans">Follow-up Due Now</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl font-display font-semibold tabular-nums text-foreground tracking-tight">{metrics.dueCount}</span>
                    <span className="text-[11px] text-amber-500 font-semibold font-sans">&gt;{metrics.inactivityHours}h inactive</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-500 shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 2: Monitored Pipeline */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block font-sans">Monitored Pipeline</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl font-display font-semibold tabular-nums text-foreground tracking-tight">{metrics.queueTotal}</span>
                    <span className="text-[11px] text-muted-foreground font-sans">leads tracked</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 3: Actions Executed */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block font-sans">Follow-up Actions Logged</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl font-display font-semibold tabular-nums text-foreground tracking-tight">{metrics.totalActions}</span>
                    <span className="text-[11px] text-emerald-500 font-semibold font-sans">{metrics.templateActions} templates, {metrics.callActions} calls</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-500 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 4: Inactivity Window */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block font-sans">Inactivity Window</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-4xl font-display font-semibold tabular-nums text-foreground tracking-tight">{metrics.inactivityHours} Hours</span>
                    <span className="text-[11px] text-muted-foreground font-sans">rolling reset</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-violet/10 border border-violet/25 flex items-center justify-center text-violet shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* Dashboard Sub-navigation: Automated Follow-up Engine vs Manual CRM Tasks */}
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2 bg-muted/40 p-1 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setDashboardSection('automated')}
                  className={cn(
                    "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                    dashboardSection === 'automated'
                      ? "bg-card text-foreground shadow-2xs font-bold border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Bot className="w-3.5 h-3.5 text-primary" />
                  <span>24-Hour Follow-up Engine ({metrics.queueTotal})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDashboardSection('manual_tasks')}
                  className={cn(
                    "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                    dashboardSection === 'manual_tasks'
                      ? "bg-card text-foreground shadow-2xs font-bold border border-border"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Calendar className="w-3.5 h-3.5 text-violet" />
                  <span>Manual CRM Tasks ({tasks.length})</span>
                </button>
              </div>

              {/* Status indicator */}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className={cn("inline-block w-2 h-2 rounded-full", followupSettings.is_enabled ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground")} />
                <span>{followupSettings.is_enabled ? 'Rolling 24h Inactivity Engine Active' : 'Follow-up Engine Paused'}</span>
              </div>
            </div>

            {/* SECTION A: AUTOMATED ENGINE (UPCOMING QUEUE + ACTION HISTORY) */}
            {dashboardSection === 'automated' && (
              <div className="space-y-6">

                {/* 1. UPCOMING RE-ENGAGEMENT QUEUE */}
                <div className="glass-panel border border-border rounded-2xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-primary" />
                        <h2 className="text-sm font-bold text-foreground">Follow-up Inactivity Queue</h2>
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-primary/10 text-primary border border-primary/20">
                          {filteredCandidates.length} Leads
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Monitors all communication. If no message or call occurs for 24 hours, lead is marked due and ready for dispatch.
                      </p>
                    </div>

                    {/* Filter & Search */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <div className="relative w-48">
                        <Search className="absolute left-2.5 top-2 w-3 h-3 text-muted-foreground" />
                        <input
                          type="text"
                          placeholder="Search lead or phone..."
                          value={candidateSearch}
                          onChange={(e) => setCandidateSearch(e.target.value)}
                          className="w-full pl-7.5 pr-2.5 py-1 bg-card/70 border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                        />
                      </div>

                      <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border text-xs">
                        {[
                          { id: 'all' as const, label: 'All' },
                          { id: 'due' as const, label: `Due Now (${metrics.dueCount})` },
                          { id: 'upcoming' as const, label: 'Upcoming' },
                          { id: 'disabled' as const, label: `Disabled (${metrics.disabledCount})` },
                        ].map(f => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setCandidateFilter(f.id)}
                            className={cn(
                              "px-2.5 py-1 rounded-md font-semibold text-[11px] transition-all cursor-pointer",
                              candidateFilter === f.id
                                ? "bg-card text-foreground shadow-2xs font-bold"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Candidates List / Grid */}
                  {filteredCandidates.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40 space-y-1.5">
                      <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1" />
                      <p className="font-semibold text-foreground">All leads are within the active communication window!</p>
                      <p>No leads currently exceed the {metrics.inactivityHours}-hour inactivity threshold.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {paginatedCandidates.map(candidate => {
                        const sourceMeta = getSourceBadge(candidate.last_activity_source);
                        const isTriggering = isTriggeringId === candidate.lead_id;

                        let lastDateStr = candidate.last_activity_time;
                        try {
                          lastDateStr = new Date(candidate.last_activity_time).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true,
                          });
                        } catch {}

                        return (
                          <div
                            key={candidate.lead_id}
                            className="glass-panel border border-border rounded-xl p-4 transition-all hover:border-primary/50 flex flex-col justify-between gap-3 shadow-2xs"
                          >
                            <div className="space-y-2.5">
                              {/* Top Bar: Inactivity Due status */}
                              <div className="flex items-center justify-between gap-2">
                                {candidate.is_followup_disabled ? (
                                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs inline-flex items-center gap-1 bg-rose-500/15 text-rose-500 border-rose-500/30">
                                    <Ban className="w-3 h-3" />
                                    <span>24h Auto Disabled</span>
                                  </span>
                                ) : (
                                  <span
                                    className={cn(
                                      "px-2.5 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs inline-flex items-center gap-1",
                                      candidate.is_due
                                        ? "bg-amber-500/15 text-amber-500 border-amber-500/30 animate-pulse"
                                        : "bg-muted/70 text-muted-foreground border-border"
                                    )}
                                  >
                                    <Clock className="w-3 h-3" />
                                    <span>{candidate.remaining_text}</span>
                                  </span>
                                )}

                                <span className="text-[10px] font-semibold text-muted-foreground px-2 py-0.5 rounded-md bg-muted/50 border border-border/60">
                                  {candidate.stage_name}
                                </span>
                              </div>

                              {/* Contact & Phone */}
                              <div>
                                <h3 className="text-xs font-bold text-foreground truncate">
                                  {candidate.contact_name}
                                </h3>
                                <p className="text-[11px] text-muted-foreground font-mono">
                                  {formatPhoneNumber(candidate.phone_number)}
                                </p>
                              </div>

                              {/* Last Activity Card */}
                              <div className="p-2.5 rounded-lg bg-card/60 border border-border/80 text-[11px] space-y-1">
                                <div className="flex items-center justify-between gap-1">
                                  <span className={cn("inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border", sourceMeta.badgeClass)}>
                                    {sourceMeta.icon}
                                    <span>{sourceMeta.title}</span>
                                  </span>
                                  <span className="text-[10px] text-muted-foreground">
                                    {lastDateStr}
                                  </span>
                                </div>
                                <p className="text-muted-foreground text-[10px] line-clamp-1 truncate" title={candidate.last_activity_description}>
                                  {candidate.last_activity_description}
                                </p>
                              </div>
                            </div>

                            {/* Actions Row */}
                            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-border">
                              <div className="flex items-center gap-1">
                                {candidate.contact_id && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenChat(candidate.contact_id)}
                                    className="p-1.5 rounded-lg bg-card/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border transition-colors cursor-pointer"
                                    title="Open Live WhatsApp Chat"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {candidate.lead_id && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenLead(candidate.lead_id)}
                                    className="p-1.5 rounded-lg bg-card/70 hover:bg-muted text-muted-foreground hover:text-foreground border border-border transition-colors cursor-pointer"
                                    title="View CRM Lead Profile"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                {/* Per-Number 24h Follow-up Toggle */}
                                <button
                                  type="button"
                                  disabled={isTogglingFollowupId === candidate.lead_id}
                                  onClick={() => handleToggleFollowup(candidate.lead_id, !candidate.is_followup_disabled)}
                                  className={cn(
                                    "p-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1",
                                    candidate.is_followup_disabled
                                      ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 border-emerald-500/30"
                                      : "bg-card/70 hover:bg-rose-500/15 text-muted-foreground hover:text-rose-500 border-border"
                                  )}
                                  title={candidate.is_followup_disabled ? "Turn ON 24-hour Automated Follow-up for this number" : "Turn OFF 24-hour Automated Follow-up for this number"}
                                >
                                  {isTogglingFollowupId === candidate.lead_id ? (
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                  ) : candidate.is_followup_disabled ? (
                                    <Power className="w-3.5 h-3.5" />
                                  ) : (
                                    <Ban className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>

                              {/* Manual Send Data Button */}
                              <button
                                type="button"
                                disabled={isTriggering}
                                onClick={() => handleTriggerCandidateWebhook(candidate)}
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-bold shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
                                title="Send unified conversation history & lead context to follow-up agent"
                              >
                                {isTriggering ? (
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Zap className="w-3 h-3" />
                                )}
                                <span>Send Data to Webhook</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Candidates Pagination Controls */}
                  {filteredCandidates.length > 0 && (
                    <div className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="text-xs text-muted-foreground font-medium">
                        Showing <span className="font-semibold text-foreground">{(candidatesCurrentPage - 1) * CANDIDATES_PER_PAGE + 1}</span> to{' '}
                        <span className="font-semibold text-foreground">{Math.min(candidatesCurrentPage * CANDIDATES_PER_PAGE, filteredCandidates.length)}</span> of{' '}
                        <span className="font-semibold text-foreground">{filteredCandidates.length}</span> leads
                      </div>

                      {totalCandidatePages > 1 && (
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => setCandidatesCurrentPage(p => Math.max(1, p - 1))}
                            disabled={candidatesCurrentPage === 1}
                            className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Previous Page"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>

                          {Array.from({ length: totalCandidatePages }).map((_, idx) => {
                            const pageNum = idx + 1;
                            if (
                              pageNum === 1 || 
                              pageNum === totalCandidatePages || 
                              (pageNum >= candidatesCurrentPage - 1 && pageNum <= candidatesCurrentPage + 1)
                            ) {
                              return (
                                <button
                                  key={pageNum}
                                  type="button"
                                  onClick={() => setCandidatesCurrentPage(pageNum)}
                                  className={cn(
                                    "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                                    candidatesCurrentPage === pageNum
                                      ? "bg-primary text-primary-foreground shadow-2xs"
                                      : "border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
                                  )}
                                >
                                  {pageNum}
                                </button>
                              );
                            } else if (
                              (pageNum === candidatesCurrentPage - 2 && pageNum > 1) ||
                              (pageNum === candidatesCurrentPage + 2 && pageNum < totalCandidatePages)
                            ) {
                              return <span key={pageNum} className="text-muted-foreground text-xs px-0.5">...</span>;
                            }
                            return null;
                          })}

                          <button
                            type="button"
                            onClick={() => setCandidatesCurrentPage(p => Math.min(totalCandidatePages, p + 1))}
                            disabled={candidatesCurrentPage === totalCandidatePages}
                            className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Next Page"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. DISPATCHED ACTION HISTORY */}
                <div className="glass-panel border border-border rounded-2xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-violet" />
                        <h2 className="text-sm font-bold text-foreground">Follow-up Action History</h2>
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-violet/10 text-violet border border-violet/20">
                          {filteredHistory.length} Actions
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Historical follow-up actions recorded with reasons and internal notes.
                      </p>
                    </div>

                    {/* Search & Action Filters */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <div className="relative w-48">
                        <Search className="absolute left-2.5 top-2 w-3 h-3 text-muted-foreground" />
                        <input
                          type="text"
                          placeholder="Search action logs..."
                          value={historySearch}
                          onChange={(e) => setHistorySearch(e.target.value)}
                          className="w-full pl-7.5 pr-2.5 py-1 bg-card/70 border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                        />
                      </div>

                      <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border text-xs">
                        {[
                          { id: 'all' as const, label: 'All' },
                          { id: 'template' as const, label: 'Templates' },
                          { id: 'call' as const, label: 'Scheduled Calls' },
                          { id: 'none' as const, label: 'Dormant' },
                        ].map(s => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setHistoryFilter(s.id)}
                            className={cn(
                              "px-2.5 py-0.5 rounded-md font-semibold text-[11px] transition-all cursor-pointer",
                              historyFilter === s.id
                                ? "bg-card text-foreground shadow-2xs font-bold"
                                : "text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Action Cards Grid */}
                  {filteredHistory.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                      No follow-up action logs match the selected filter.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {paginatedHistory.map(act => {
                        let dateStr = act.timestamp;
                        try {
                          dateStr = new Date(act.timestamp).toLocaleString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true,
                          });
                        } catch {}

                        return (
                          <div
                            key={act.id}
                            className="glass-panel border border-border rounded-xl p-4 shadow-2xs space-y-3 transition-all hover:border-primary/40 text-foreground"
                          >
                            {/* Card Header: Contact info & timestamp */}
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h4 className="text-xs font-bold text-foreground">{act.contact_name}</h4>
                                <p className="text-[11px] text-muted-foreground font-mono">{formatPhoneNumber(act.phone_number)}</p>
                              </div>
                              <span className="text-[10px] text-muted-foreground shrink-0">{dateStr}</span>
                            </div>

                            {/* Action Type Badge & Lead Stage */}
                            <div className="flex items-center gap-2 flex-wrap">
                              {getActionBadge(act.follow_up_type, act.template_name, act.call_time)}
                              {act.lead_stage && (
                                <span className="text-[10px] font-semibold text-primary px-2 py-0.5 rounded-md bg-primary/10 border border-primary/20">
                                  Stage: {act.lead_stage}
                                </span>
                              )}
                            </div>

                            {/* Call Agenda if Call */}
                            {act.follow_up_type === 'call' && act.call_agenda && (
                              <div className="p-2 rounded-lg bg-card/70 border border-border text-[11px]">
                                <span className="font-semibold text-foreground block text-[10px] uppercase tracking-wider text-muted-foreground">Call Agenda</span>
                                <p className="text-foreground mt-0.5">{act.call_agenda}</p>
                              </div>
                            )}

                            {/* Reason & Internal Note */}
                            <div className="space-y-2 text-[11px]">
                              {act.reason && (
                                <div className="p-2 rounded-lg bg-primary/5 border border-primary/15">
                                  <span className="font-bold text-primary block text-[10px] uppercase tracking-wider">Agent Reason:</span>
                                  <p className="text-foreground mt-0.5">{act.reason}</p>
                                </div>
                              )}
                              {act.internal_note && (
                                <div className="p-2 rounded-lg bg-card/60 border border-border">
                                  <span className="font-semibold text-muted-foreground block text-[10px] uppercase tracking-wider">Internal Note:</span>
                                  <p className="text-muted-foreground mt-0.5">{act.internal_note}</p>
                                </div>
                              )}
                            </div>

                            {/* Footer links */}
                            <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-border">
                              {act.lead_id && (
                                <button
                                  type="button"
                                  onClick={() => onOpenLead(act.lead_id)}
                                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border text-[11px] font-medium transition-colors cursor-pointer"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>View Lead</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Action History Pagination Controls */}
                  {filteredHistory.length > 0 && (
                    <div className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="text-xs text-muted-foreground font-medium">
                        Showing <span className="font-semibold text-foreground">{(historyCurrentPage - 1) * HISTORY_PER_PAGE + 1}</span> to{' '}
                        <span className="font-semibold text-foreground">{Math.min(historyCurrentPage * HISTORY_PER_PAGE, filteredHistory.length)}</span> of{' '}
                        <span className="font-semibold text-foreground">{filteredHistory.length}</span> actions
                      </div>

                      {totalHistoryPages > 1 && (
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => setHistoryCurrentPage(p => Math.max(1, p - 1))}
                            disabled={historyCurrentPage === 1}
                            className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Previous Page"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>

                          {Array.from({ length: totalHistoryPages }).map((_, idx) => {
                            const pageNum = idx + 1;
                            if (
                              pageNum === 1 || 
                              pageNum === totalHistoryPages || 
                              (pageNum >= historyCurrentPage - 1 && pageNum <= historyCurrentPage + 1)
                            ) {
                              return (
                                <button
                                  key={pageNum}
                                  type="button"
                                  onClick={() => setHistoryCurrentPage(pageNum)}
                                  className={cn(
                                    "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                                    historyCurrentPage === pageNum
                                      ? "bg-violet text-white shadow-2xs"
                                      : "border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
                                  )}
                                >
                                  {pageNum}
                                </button>
                              );
                            } else if (
                              (pageNum === historyCurrentPage - 2 && pageNum > 1) ||
                              (pageNum === historyCurrentPage + 2 && pageNum < totalHistoryPages)
                            ) {
                              return <span key={pageNum} className="text-muted-foreground text-xs px-0.5">...</span>;
                            }
                            return null;
                          })}

                          <button
                            type="button"
                            onClick={() => setHistoryCurrentPage(p => Math.min(totalHistoryPages, p + 1))}
                            disabled={historyCurrentPage === totalHistoryPages}
                            className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                            title="Next Page"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

              </div>
            )}

            {/* SECTION B: MANUAL CRM TASKS (KANBAN & STAGES VIEWS) */}
            {dashboardSection === 'manual_tasks' && (
              <div className="space-y-4">
                {/* Search & Filter bar for CRM Tasks */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card/50 p-3 rounded-2xl border border-border">
                  <div className="flex items-center gap-2">
                    {/* View mode switcher */}
                    <div className="flex items-center bg-muted/40 p-0.5 rounded-xl border border-border">
                      <button
                        type="button"
                        onClick={() => setTaskViewMode('timeline')}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                          taskViewMode === 'timeline'
                            ? "bg-card text-foreground shadow-2xs font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Calendar className="w-3.5 h-3.5 text-primary" />
                        <span>Timeline Kanban</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTaskViewMode('stages')}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                          taskViewMode === 'stages'
                            ? "bg-card text-foreground shadow-2xs font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Kanban className="w-3.5 h-3.5 text-violet" />
                        <span>Pipeline Stages</span>
                      </button>
                    </div>

                    <div className="relative w-56 lg:w-64">
                      <Search className="absolute left-3 top-2 w-3.5 h-3.5 text-muted-foreground" />
                      <input
                        type="text"
                        placeholder="Search CRM tasks..."
                        value={taskSearchQuery}
                        onChange={(e) => setTaskSearchQuery(e.target.value)}
                        className="w-full pl-8.5 pr-3 py-1 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  </div>

                  {/* Task Filter Pills */}
                  <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-xl border border-border">
                    {[
                      { id: 'all' as const, label: 'All', count: tasks.length },
                      { id: 'pending' as const, label: 'Pending', count: tasks.filter(t => !t.is_completed).length },
                      { id: 'today' as const, label: 'Today', count: tasks.filter(t => getTaskTimelineBucket(t) === 'today').length },
                      { id: 'overdue' as const, label: 'Overdue', count: tasks.filter(t => getTaskTimelineBucket(t) === 'overdue').length },
                    ].map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTaskFilterType(f.id)}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1",
                          taskFilterType === f.id
                            ? "bg-card text-foreground shadow-2xs font-bold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <span>{f.label}</span>
                        <span className="text-[10px] px-1 rounded-full bg-muted/80 text-muted-foreground">{f.count}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Kanban Render */}
                <div
                  onMouseDown={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest('button, input, textarea, select, a, [role="button"]')) return;
                    const container = e.currentTarget;
                    const startX = e.pageX - container.offsetLeft;
                    const startScrollLeft = container.scrollLeft;
                    container.style.cursor = 'grabbing';
                    const onMove = (ev: MouseEvent) => {
                      ev.preventDefault();
                      const x = ev.pageX - container.offsetLeft;
                      container.scrollLeft = startScrollLeft - (x - startX) * 1.35;
                    };
                    const onUp = () => {
                      container.style.cursor = 'grab';
                      window.removeEventListener('mousemove', onMove);
                      window.removeEventListener('mouseup', onUp);
                    };
                    window.addEventListener('mousemove', onMove);
                    window.addEventListener('mouseup', onUp);
                  }}
                  onWheel={(e) => {
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                      e.currentTarget.scrollLeft += e.deltaY;
                    }
                  }}
                  className="overflow-x-auto pb-4 cursor-grab select-none"
                >
                  {taskViewMode === 'timeline' ? (
                    <div className="flex space-x-4 min-w-max pb-2">
                      {/* Overdue */}
                      <div className="w-80 flex flex-col glass-panel rounded-2xl p-3 shadow-xs shrink-0">
                        <div className="flex items-center justify-between px-2 py-2 mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-2xs shrink-0" />
                            <h3 className="text-xs font-semibold text-foreground">Overdue Follow-ups</h3>
                          </div>
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-muted/60 border border-border text-foreground">
                            {timelineBuckets.overdue.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {timelineBuckets.overdue.length === 0 ? (
                            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                              No overdue tasks!
                            </div>
                          ) : (
                            timelineBuckets.overdue.map(renderTaskCard)
                          )}
                        </div>
                      </div>

                      {/* Today */}
                      <div className="w-80 flex flex-col glass-panel rounded-2xl p-3 shadow-xs shrink-0">
                        <div className="flex items-center justify-between px-2 py-2 mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-primary shadow-2xs shrink-0" />
                            <h3 className="text-xs font-semibold text-foreground">Due Today</h3>
                          </div>
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-muted/60 border border-border text-foreground">
                            {timelineBuckets.today.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {timelineBuckets.today.length === 0 ? (
                            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                              No tasks scheduled for today.
                            </div>
                          ) : (
                            timelineBuckets.today.map(renderTaskCard)
                          )}
                        </div>
                      </div>

                      {/* Tomorrow */}
                      <div className="w-80 flex flex-col glass-panel rounded-2xl p-3 shadow-xs shrink-0">
                        <div className="flex items-center justify-between px-2 py-2 mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-violet shadow-2xs shrink-0" />
                            <h3 className="text-xs font-semibold text-foreground">Due Tomorrow</h3>
                          </div>
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-muted/60 border border-border text-foreground">
                            {timelineBuckets.tomorrow.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {timelineBuckets.tomorrow.length === 0 ? (
                            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                              No tasks scheduled for tomorrow.
                            </div>
                          ) : (
                            timelineBuckets.tomorrow.map(renderTaskCard)
                          )}
                        </div>
                      </div>

                      {/* Upcoming */}
                      <div className="w-80 flex flex-col glass-panel rounded-2xl p-3 shadow-xs shrink-0">
                        <div className="flex items-center justify-between px-2 py-2 mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-muted-foreground shadow-2xs shrink-0" />
                            <h3 className="text-xs font-semibold text-foreground">Upcoming / Later</h3>
                          </div>
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-muted/60 border border-border text-foreground">
                            {timelineBuckets.upcoming.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {timelineBuckets.upcoming.length === 0 ? (
                            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                              No upcoming tasks scheduled yet.
                            </div>
                          ) : (
                            timelineBuckets.upcoming.map(renderTaskCard)
                          )}
                        </div>
                      </div>

                      {/* Completed */}
                      <div className="w-80 flex flex-col glass-panel rounded-2xl p-3 shadow-xs shrink-0 opacity-80">
                        <div className="flex items-center justify-between px-2 py-2 mb-2">
                          <div className="flex items-center space-x-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-primary shadow-2xs shrink-0" />
                            <h3 className="text-xs font-semibold text-foreground">Completed</h3>
                          </div>
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-muted/60 border border-border text-foreground">
                            {timelineBuckets.completed.length}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {timelineBuckets.completed.length === 0 ? (
                            <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40">
                              No completed tasks yet.
                            </div>
                          ) : (
                            timelineBuckets.completed.map(renderTaskCard)
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Pipeline Stages View */
                    <div className="flex space-x-4 min-w-max pb-2">
                      {stages.map(stage => {
                        const stageTasks = filteredTasks.filter(t => t.lead?.stage_id === stage.id);
                        const stageStyles = getStageColorStyles(stage.slug, stage.color);

                        return (
                          <div
                            key={stage.id}
                            style={{
                              backgroundColor: stageStyles.columnBg,
                              borderColor: stageStyles.columnBorder,
                            }}
                            className="w-80 flex flex-col border rounded-2xl p-3 shadow-xs shrink-0"
                          >
                            <div className="flex items-center justify-between px-2 py-2 mb-2">
                              <div className="flex items-center space-x-2">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shadow-2xs shrink-0"
                                  style={{ backgroundColor: stageStyles.dot }}
                                />
                                <h3 className="text-xs font-bold tracking-wide" style={{ color: stageStyles.textDark }}>
                                  {stage.name}
                                </h3>
                              </div>
                              <span
                                className="px-2 py-0.5 text-xs font-bold rounded-full border shadow-2xs"
                                style={{
                                  backgroundColor: '#ffffff',
                                  color: stageStyles.textDark,
                                  borderColor: stageStyles.borderLight,
                                }}
                              >
                                {stageTasks.length}
                              </span>
                            </div>

                            <div className="space-y-3">
                              {stageTasks.length === 0 ? (
                                <div
                                  style={{ borderColor: stageStyles.borderLight }}
                                  className="p-6 text-center text-xs text-slate-400 border border-dashed rounded-xl bg-white/50"
                                >
                                  No tasks in {stage.name}
                                </div>
                              ) : (
                                stageTasks.map(renderTaskCard)
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: SETTINGS & WEBHOOK API */}
        {/* ========================================================================= */}
        {activeTab === 'setup' && (
          <div className="space-y-6 max-w-5xl mx-auto">
            
            {/* 1. Webhook Destination Setup Card */}
            <div className="glass-panel border border-border rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Zap className="w-5 h-5 text-primary" />
                    <h2 className="text-base font-bold text-foreground">Follow-up Webhook Destination</h2>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Whenever a lead hits 24 hours of inactivity or when triggered manually, our system POSTs unified conversation history, call logs, and previous follow-ups to this endpoint.
                  </p>
                </div>

                {/* Master Switch */}
                <label className="flex items-center gap-3 cursor-pointer shrink-0">
                  <span className="text-xs font-semibold text-foreground">
                    {followupSettings.is_enabled ? 'Engine Enabled' : 'Engine Paused'}
                  </span>
                  <div className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followupSettings.is_enabled}
                      onChange={(e) => setFollowupSettings(prev => ({ ...prev, is_enabled: e.target.checked }))}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                  </div>
                </label>
              </div>

              {/* URL Input and Action Buttons */}
              <div className="flex flex-col sm:flex-row items-center gap-2.5">
                <input
                  type="url"
                  placeholder="https://webhook.n8n.cloud/webhook/livmore-followup-ai-agent"
                  value={followupSettings.webhook_url}
                  onChange={(e) => setFollowupSettings(prev => ({ ...prev, webhook_url: e.target.value }))}
                  className="flex-1 w-full px-4 py-2.5 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground font-mono focus:outline-hidden focus:ring-1 focus:ring-primary"
                />

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={isTestingWebhook}
                    onClick={handleTestWebhookPing}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isTestingWebhook ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <Send className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>Test Webhook</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSavingSettings}
                    onClick={handleSaveSettings}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-xs hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isSavingSettings ? 'Saving...' : 'Save Settings'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 2. Inactivity Window Settings Card */}
            <div className="glass-panel border border-border rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-violet" />
                <h3 className="text-sm font-bold text-foreground">Rolling Inactivity Window</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                Set how many hours of silence across WhatsApp (both customer &amp; business replies) and phone calls must elapse before a lead is considered inactive and queued for re-engagement.
              </p>

              <div className="flex items-center gap-3 max-w-xs">
                <div className="flex items-center gap-2 bg-card border border-border rounded-xl px-3 py-2 flex-1">
                  <input
                    type="number"
                    min="1"
                    max="168"
                    value={followupSettings.inactivity_hours || 24}
                    onChange={(e) => setFollowupSettings(prev => ({
                      ...prev,
                      inactivity_hours: Math.max(1, parseInt(e.target.value) || 24)
                    }))}
                    className="w-16 bg-transparent text-sm font-bold text-foreground text-center focus:outline-hidden"
                  />
                  <span className="text-xs text-muted-foreground font-semibold">Hours of Inactivity</span>
                </div>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  className="px-4 py-2 bg-primary text-primary-foreground text-xs font-bold rounded-xl shadow-2xs hover:bg-primary/90 transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>

              {/* Informational Callout */}
              <div className="p-3.5 rounded-xl bg-muted/40 border border-border text-xs space-y-1">
                <p className="font-semibold text-foreground">How the Rolling Reset works:</p>
                <p className="text-muted-foreground text-[11px] leading-relaxed">
                  Whenever a customer replies, an agent writes a manual message, an automated WhatsApp template is dispatched, or an ElevenLabs voice call is initiated, the 24-hour inactivity timer resets immediately from that timestamp.
                </p>
              </div>
            </div>

            {/* 3. Outbound Webhook Payload Schema */}
            <div className="glass-panel border border-border rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-primary" />
                    <h3 className="text-sm font-bold text-foreground">Outbound Payload Sent to Follow-up Agent</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Sent as a single JSON payload. Notice that <strong>conversation_history</strong>, <strong>call_history</strong>, and <strong>previous_followups</strong> are single plain-text string variables formatted with timestamps, ready to be injected into LLM prompt contexts.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopySamplePayload(JSON.stringify({
                    event: "followup_trigger_due",
                    timestamp: new Date().toISOString(),
                    phone_number: "919876543210",
                    lead_stage: "Site Visit Scheduled",
                    source: "Meta Ads",
                    contact_name: "Rahul Sharma",
                    budget: "₹1.2 Cr - 1.5 Cr",
                    configuration: "3 BHK Villa",
                    preferred_location: "Prime Belt",
                    preferred_call_time: "2026-09-26T14:30:00+05:30",
                    conversation_history: "[Sep 24, 2026, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 24, 2026, 10:32 AM] Business (Template: livmore_brochure_invite): Thank you for your interest! Here is the latest brochure.\n[Sep 24, 2026, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 24, 2026, 11:20 AM] Business: We have construction-linked and flexible milestone plans.",
                    call_history: "Call 1 (Sep 24, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.",
                    previous_followups: "Follow-up 1 (Sep 24, 2026, 05:00 PM):\n• Follow-up Type: template\n• Template Message: township_3d_walkthrough\n• Call Time: N/A\n• Call Agenda: N/A\n• Reason: Inactivity 24 hours\n• Internal Note: Dispatched 3D walkthrough video\n• Lead Stage: Contacted",
                    custom_variables: {
                      preferred_location: "Prime Belt"
                    }
                  }, null, 2))}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer shrink-0"
                >
                  {copiedPayload ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-primary" />
                      <span className="text-primary font-bold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Outbound JSON</span>
                    </>
                  )}
                </button>
              </div>

              {/* JSON Code Box */}
              <div className="p-4 rounded-xl bg-card/90 border border-border font-mono text-[11px] text-foreground/90 overflow-x-auto leading-relaxed shadow-inner max-h-80 overflow-y-auto">
                <pre>{JSON.stringify({
                  event: "followup_trigger_due",
                  timestamp: new Date().toISOString(),
                  phone_number: "919876543210",
                  lead_stage: "Site Visit Scheduled",
                  source: "Meta Ads",
                  contact_name: "Rahul Sharma",
                  budget: "₹1.2 Cr - 1.5 Cr",
                  configuration: "3 BHK Villa",
                  preferred_location: "Prime Belt",
                  preferred_call_time: "2026-09-26T14:30:00+05:30",
                  conversation_history: "[Sep 24, 2026, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 24, 2026, 10:32 AM] Business (Template: livmore_brochure_invite): Thank you for your interest! Here is the latest brochure.\n[Sep 24, 2026, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 24, 2026, 11:20 AM] Business: We have construction-linked and flexible milestone plans.",
                  call_history: "Call 1 (Sep 24, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.",
                  previous_followups: "Follow-up 1 (Sep 24, 2026, 05:00 PM):\n• Follow-up Type: template\n• Template Message: township_3d_walkthrough\n• Call Time: N/A\n• Call Agenda: N/A\n• Reason: Inactivity 24 hours\n• Internal Note: Dispatched 3D walkthrough video\n• Lead Stage: Contacted",
                  custom_variables: {
                    preferred_location: "Prime Belt"
                  }
                }, null, 2)}</pre>
              </div>
            </div>

            {/* 4. Inbound Follow-up Action Schema */}
            <div className="glass-panel border border-border rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet" />
                    <h3 className="text-sm font-bold text-foreground">Inbound Action Execution (POST /functions/v1/automation-api)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    When your external AI agent decides what to do, it POSTs back to our platform. It can send a <strong>template</strong>, schedule an AI <strong>call</strong>, move the lead to <strong>none</strong> (dormant), or update the <strong>lead_stage</strong>.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyActionPayload(JSON.stringify({
                    action: "process_followup_action",
                    phone_number: "919876543210",
                    follow_up_type: "call",
                    lead_stage: "Site Visit Scheduled",
                    template_name: "livmore_brochure_invite",
                    call_time: "2026-09-26T11:00:00+05:30",
                    call_agenda: "Discuss villa plot unit plans and schedule weekend site visit",
                    reason: "Customer showed high interest in brochure but went silent for 24h",
                    internal_note: "Scheduled automated ElevenLabs AI callback to confirm site visit"
                  }, null, 2))}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer shrink-0"
                >
                  {copiedActionPayload ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-primary" />
                      <span className="text-primary font-bold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Inbound Action Schema</span>
                    </>
                  )}
                </button>
              </div>

              {/* JSON Code Box */}
              <div className="p-4 rounded-xl bg-card/90 border border-border font-mono text-[11px] text-foreground/90 overflow-x-auto leading-relaxed shadow-inner max-h-80 overflow-y-auto">
                <pre>{JSON.stringify({
                  action: "process_followup_action",
                  phone_number: "919876543210",
                  follow_up_type: "call", // "template" | "call" | "none"
                  lead_stage: "Site Visit Scheduled", // Optional: automatically updates CRM lead stage!
                  template_name: "livmore_brochure_invite", // Required if follow_up_type is "template"
                  call_time: "2026-09-26T11:00:00+05:30",  // Mapped to preferred_call_time & call_status="pending"
                  call_agenda: "Discuss villa plot unit plans and schedule weekend site visit",
                  reason: "Customer showed high interest in brochure but went silent for 24h",
                  internal_note: "Scheduled automated ElevenLabs AI callback to confirm site visit"
                }, null, 2)}</pre>
              </div>

              {/* Return Loop Info Callout */}
              <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/25 text-xs text-foreground flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-primary">Automatic Actions Handled by Platform:</p>
                  <ul className="text-muted-foreground text-[11px] list-disc list-inside space-y-0.5 leading-relaxed">
                    <li><strong>lead_stage</strong>: Updates the CRM lead stage (e.g. <em>Site Visit Scheduled</em>, <em>Interested</em>, <em>Contacted</em>, <em>Meeting Scheduled</em>) automatically!</li>
                    <li><strong>template</strong>: Dispatches template message via Meta Cloud API, resets the 24h rolling clock, and logs reason &amp; note in CRM.</li>
                    <li><strong>call</strong>: Sets <code>preferred_call_time</code> to <code>call_time</code>, updates <code>call_status = 'pending'</code>, creates calendar task in <code>crm_tasks</code>, and injects <code>call_agenda</code> for ElevenLabs!</li>
                    <li><strong>none</strong>: Automatically moves the lead stage to <em>Dormant</em> with internal audit note.</li>
                    <li><strong>Continuous Memory</strong>: All previous rounds are automatically logged and provided in <code>previous_followups</code> on future runs!</li>
                  </ul>
                </div>
              </div>
            </div>

          </div>
        )}

      </div>

      {/* ================= CREATE FOLLOW-UP CRM TASK MODAL ================= */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in">
          <div className="glass-panel rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-border flex flex-col gap-4 text-foreground">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-primary" />
                <h2 className="text-base font-semibold text-foreground">Schedule Follow-up Task</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateTask} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-foreground mb-1 block">
                  Select Lead <span className="text-destructive">*</span>
                </label>
                <CustomSelect
                  value={selectedLeadId}
                  onChange={setSelectedLeadId}
                  options={leadSelectOptions}
                  placeholder="Search and select lead..."
                  searchable
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground mb-1 block">
                  Task Title / Action Item <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Follow up on price offer, Site visit confirmation..."
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary"
                />

                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    'Call to discuss requirement',
                    'Send floor plans on WhatsApp',
                    'Confirm site visit schedule',
                    'Negotiation & price discount follow-up',
                    'Loan eligibility assistance'
                  ].map(sug => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setNewTaskTitle(sug)}
                      className="px-2 py-0.5 text-[10px] font-medium bg-card/80 hover:bg-muted border border-border text-foreground rounded-md transition-colors cursor-pointer"
                    >
                      + {sug}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground mb-1 block">
                  Due Date &amp; Time
                </label>
                <DateTimePicker
                  value={newTaskDateTime}
                  onChange={setNewTaskDateTime}
                  placeholder="Pick date &amp; exact custom time (e.g. 10:14 AM)..."
                  placement="top"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border text-muted-foreground hover:text-foreground text-xs font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingTask || !selectedLeadId || !newTaskTitle.trim()}
                  className="px-5 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-semibold shadow-xs hover:shadow-md transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {isCreatingTask ? 'Scheduling...' : 'Create Follow-up'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Task Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(taskToDeleteId)}
        title="Remove Follow-up Task"
        message="Are you sure you want to permanently remove this follow-up task? This action cannot be undone."
        confirmText="Remove Task"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeletingTask}
        onConfirm={handleConfirmDeleteTask}
        onCancel={() => setTaskToDeleteId(null)}
      />

    </div>
  );
};
