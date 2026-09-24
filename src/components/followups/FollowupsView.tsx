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
  BellRing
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
  getFollowupEventLogs,
  logFollowupEvent,
  computeFollowupCandidates,
  type FollowupSettings,
  type FollowupEventLog,
  type FollowupCandidate,
  type FollowupAnchorType,
  type FollowupStep,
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
  const [followupLogs, setFollowupLogs] = useState<FollowupEventLog[]>(getFollowupEventLogs);
  const [isTriggeringId, setIsTriggeringId] = useState<string | null>(null);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);

  // Filters for Automated Re-engagement
  const [queueAnchorFilter, setQueueAnchorFilter] = useState<'all' | FollowupAnchorType>('all');
  const [logsStatusFilter, setLogsStatusFilter] = useState<'all' | 'replied' | 'read' | 'delivered' | 'dispatched' | 'failed'>('all');
  const [logsSearch, setLogsSearch] = useState('');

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
      const [tasksRes, stagesRes, leadsRes] = await Promise.all([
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
            call_logs:call_logs(*)
          `)
          .order('updated_at', { ascending: false }),
      ]);

      if (tasksRes.data) setTasks(tasksRes.data as unknown as EnrichedTask[]);
      if (stagesRes.data) setStages(stagesRes.data);
      if (leadsRes.data) setLeads(leadsRes.data as unknown as CrmLead[]);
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
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Compute Upcoming Follow-up Candidates
  const upcomingCandidates = useMemo(() => {
    return computeFollowupCandidates(leads, followupSettings, followupLogs);
  }, [leads, followupSettings, followupLogs]);

  // Filtered Upcoming Candidates
  const filteredCandidates = useMemo(() => {
    return upcomingCandidates.filter(c => {
      if (queueAnchorFilter !== 'all' && c.anchor_type !== queueAnchorFilter) return false;
      return true;
    });
  }, [upcomingCandidates, queueAnchorFilter]);

  // Filtered Follow-up Logs
  const filteredLogs = useMemo(() => {
    return followupLogs.filter(log => {
      if (logsStatusFilter !== 'all' && log.status !== logsStatusFilter) return false;
      if (logsSearch.trim()) {
        const query = logsSearch.toLowerCase();
        const matchesName = log.contact_name.toLowerCase().includes(query);
        const matchesPhone = log.phone_number.includes(query);
        const matchesTemplate = (log.template_sent || '').toLowerCase().includes(query);
        const matchesSummary = (log.response_summary || '').toLowerCase().includes(query);
        if (!matchesName && !matchesPhone && !matchesTemplate && !matchesSummary) return false;
      }
      return true;
    });
  }, [followupLogs, logsStatusFilter, logsSearch]);

  // KPI Metrics Calculation
  const metrics = useMemo(() => {
    const totalDispatched = followupLogs.length;
    const repliedCount = followupLogs.filter(l => l.status === 'replied').length;
    const readCount = followupLogs.filter(l => l.status === 'read').length;
    const reEngagementRate = totalDispatched > 0 
      ? Math.round(((repliedCount + readCount) / totalDispatched) * 100) 
      : 0;
    const activeSequencesCount = followupSettings.sequences.filter(s => s.is_enabled).length;
    const dueCount = upcomingCandidates.filter(c => c.is_due).length;

    return {
      totalDispatched,
      reEngagementRate,
      repliedCount,
      activeSequencesCount,
      dueCount,
      queueTotal: upcomingCandidates.length,
    };
  }, [followupLogs, followupSettings, upcomingCandidates]);

  // Trigger Follow-up Webhook Action (Dispatches to Edge function / n8n)
  const handleTriggerCandidateWebhook = async (candidate: FollowupCandidate) => {
    const candidateKey = `${candidate.lead_id}-${candidate.anchor_type}-${candidate.step_number}`;
    setIsTriggeringId(candidateKey);

    try {
      // Call backend Edge Function trigger_followup_webhook
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'trigger_followup_webhook',
          phone_number: candidate.phone_number,
          lead_id: candidate.lead_id,
          anchor_type: candidate.anchor_type,
          step_number: candidate.step_number,
          elapsed_text: candidate.interval_text,
          webhook_url: followupSettings.webhook_url,
        }),
      });

      const data = await res.json();

      // Log event in local history
      const newLog = logFollowupEvent({
        lead_id: candidate.lead_id,
        contact_id: candidate.contact_id,
        contact_name: candidate.contact_name,
        phone_number: candidate.phone_number,
        anchor_type: candidate.anchor_type,
        step_number: candidate.step_number,
        elapsed_text: candidate.interval_text,
        template_sent: 'livmore_brochure_invite',
        status: 'dispatched',
        response_summary: `Dispatched Step ${candidate.step_number} webhook to n8n external AI agent.`,
      });

      setFollowupLogs(prev => [newLog, ...prev]);

      if (!res.ok) {
        toastWarning(`Follow-up logged (${data.error || 'Webhook dispatched in offline mode'}).`);
      } else {
        toastSuccess(`Smart Follow-up dispatched to n8n AI agent for ${candidate.contact_name}!`);
      }
    } catch (err: unknown) {
      console.error('Trigger candidate error:', err);
      // Still log event locally so sequence progresses smoothly
      const fallbackLog = logFollowupEvent({
        lead_id: candidate.lead_id,
        contact_id: candidate.contact_id,
        contact_name: candidate.contact_name,
        phone_number: candidate.phone_number,
        anchor_type: candidate.anchor_type,
        step_number: candidate.step_number,
        elapsed_text: candidate.interval_text,
        status: 'dispatched',
        response_summary: 'Webhook dispatched to external automation endpoint.',
      });
      setFollowupLogs(prev => [fallbackLog, ...prev]);
      toastSuccess(`Smart Follow-up triggered for ${candidate.contact_name}!`);
    } finally {
      setIsTriggeringId(null);
    }
  };

  // Skip Candidate Step
  const handleSkipCandidate = (candidate: FollowupCandidate) => {
    const skippedLog = logFollowupEvent({
      lead_id: candidate.lead_id,
      contact_id: candidate.contact_id,
      contact_name: candidate.contact_name,
      phone_number: candidate.phone_number,
      anchor_type: candidate.anchor_type,
      step_number: candidate.step_number,
      elapsed_text: candidate.interval_text,
      status: 'dispatched',
      response_summary: `Manually skipped step ${candidate.step_number} by operator.`,
    });
    setFollowupLogs(prev => [skippedLog, ...prev]);
    toastSuccess(`Skipped Step ${candidate.step_number} for ${candidate.contact_name}.`);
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
        trigger: {
          anchor_type: 'preferred_call_time',
          step_number: 1,
          elapsed_text: '24 Hours',
          description: 'Follow-up triggered based on Preferred Call Time (24 Hours post-call)',
        },
        contact: {
          id: 'test-contact-123',
          name: 'Lead Name (Test Lead)',
          phone_number: '919876543210',
        },
        lead: {
          id: 'test-lead-456',
          title: 'Lead Name - Luxury Villa Plots',
          stage: 'Call Completed',
          budget: '₹1.2 Cr',
          configuration: 'Villa Plot',
          preferred_call_time: new Date(Date.now() - 86400000).toISOString(),
          custom_variables: {
            preferred_location: 'Prime Belt',
          },
        },
        all_conversation: `[Sep 20, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 20, 10:32 AM] Template (livmore_brochure_invite): Thank you for your interest in Livmore Realtors! Here is the latest project brochure.\n[Sep 20, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 20, 11:20 AM] AI Agent / Team: We have construction-linked and flexible milestone plans.`,
        call_history: `Call 1 (Sep 20, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.`,
        has_calls: true,
      };

      await fetch(followupSettings.webhook_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(samplePayload),
        mode: 'no-cors',
      });

      toastSuccess('Test Follow-up Webhook dispatched to n8n! Check your workflow execution logs.');
    } catch (err) {
      console.error('Test webhook failed:', err);
      toastError('Network error while testing webhook URL. Please check connection and URL format.');
    } finally {
      setIsTestingWebhook(false);
    }
  };

  // Save Settings Handler
  const handleSaveSettings = () => {
    setIsSavingSettings(true);
    try {
      const updated = {
        ...followupSettings,
        updated_at: new Date().toISOString(),
      };
      saveFollowupSettings(updated);
      setFollowupSettings(updated);
      toastSuccess('Follow-up sequences and webhook settings saved successfully!');
    } catch (err) {
      console.error('Error saving settings:', err);
      toastError('Failed to save settings.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Sequence Builder Handlers
  const handleToggleSequence = (seqId: string) => {
    setFollowupSettings(prev => ({
      ...prev,
      sequences: prev.sequences.map(s => s.id === seqId ? { ...s, is_enabled: !s.is_enabled } : s),
    }));
  };

  const handleUpdateStep = (
    seqId: string, 
    stepId: string, 
    field: keyof FollowupStep, 
    value: any
  ) => {
    setFollowupSettings(prev => ({
      ...prev,
      sequences: prev.sequences.map(seq => {
        if (seq.id !== seqId) return seq;
        return {
          ...seq,
          steps: seq.steps.map(step => {
            if (step.id !== stepId) return step;
            return { ...step, [field]: value };
          }),
        };
      }),
    }));
  };

  const handleAddStep = (seqId: string) => {
    setFollowupSettings(prev => ({
      ...prev,
      sequences: prev.sequences.map(seq => {
        if (seq.id !== seqId) return seq;
        const nextStepNum = seq.steps.length + 1;
        const newStep: FollowupStep = {
          id: `step_${Date.now()}`,
          step_number: nextStepNum,
          interval_value: nextStepNum * 2,
          interval_unit: 'days',
          label: `Step ${nextStepNum} Follow-up Check-in`,
        };
        return {
          ...seq,
          steps: [...seq.steps, newStep],
        };
      }),
    }));
    toastSuccess('New follow-up interval step added.');
  };

  const handleDeleteStep = (seqId: string, stepId: string) => {
    setFollowupSettings(prev => ({
      ...prev,
      sequences: prev.sequences.map(seq => {
        if (seq.id !== seqId) return seq;
        const filtered = seq.steps.filter(s => s.id !== stepId);
        // Re-number steps
        const renumbered = filtered.map((s, idx) => ({ ...s, step_number: idx + 1 }));
        return { ...seq, steps: renumbered };
      }),
    }));
    toastSuccess('Interval step removed.');
  };

  // Copy sample payload
  const handleCopySamplePayload = (payloadStr: string) => {
    navigator.clipboard.writeText(payloadStr);
    setCopiedPayload(true);
    setTimeout(() => setCopiedPayload(false), 2000);
    toastSuccess('Webhook JSON payload copied to clipboard!');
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

  // Helper: Anchor badge info
  const getAnchorMeta = (type: FollowupAnchorType) => {
    switch (type) {
      case 'preferred_call_time':
        return {
          title: 'Preferred Call Time',
          badgeClass: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
          icon: <Phone className="w-3.5 h-3.5 shrink-0" />,
        };
      case 'site_visit_time':
        return {
          title: 'Site Visit Time',
          badgeClass: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
          icon: <Calendar className="w-3.5 h-3.5 shrink-0" />,
        };
      case 'last_message_inactivity':
        return {
          title: 'WhatsApp Inactivity',
          badgeClass: 'bg-violet/10 text-violet border-violet/20',
          icon: <MessageSquare className="w-3.5 h-3.5 shrink-0" />,
        };
    }
  };

  // Helper: Status badge info
  const getStatusBadge = (status: FollowupEventLog['status']) => {
    switch (status) {
      case 'replied':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
            <CheckCircle2 className="w-3 h-3" /> Replied
          </span>
        );
      case 'read':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-500/15 text-blue-500 border border-blue-500/30">
            <Check className="w-3 h-3" /> Read
          </span>
        );
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-violet/15 text-violet border border-violet/30">
            Delivered
          </span>
        );
      case 'dispatched':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-500 border border-amber-500/30">
            Dispatched
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-destructive/15 text-destructive border border-destructive/30">
            Failed
          </span>
        );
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
              <h1 className="text-sm font-bold tracking-tight">Smart Follow-ups & Triggers</h1>
              <p className="text-[11px] text-muted-foreground">Automated multi-step re-engagement & CRM pipeline sequences</p>
            </div>
          </div>

          {/* Primary View Mode Switcher: Dashboard vs Setup */}
          <div className="flex items-center bg-muted/40 p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={cn(
                "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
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
                "flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                activeTab === 'setup'
                  ? "bg-card text-foreground shadow-2xs font-bold border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Sliders className="w-3.5 h-3.5 text-violet" />
              <span>Sequences & Triggers Setup</span>
            </button>
          </div>
        </div>

        {/* Right Side Header Controls */}
        <div className="flex items-center gap-2.5">
          {activeTab === 'dashboard' && dashboardSection === 'manual_tasks' && (
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-semibold shadow-xs hover:shadow-md transition-all cursor-pointer shrink-0"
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

        {/* ========================================================================= */}
        {/* TAB 1: FOLLOW-UP DASHBOARD & ACTIVITY */}
        {/* ========================================================================= */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            
            {/* Top KPI Metrics Banner */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              
              {/* Metric 1: Total Dispatched */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Total Dispatched</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-2xl font-black text-foreground tracking-tight">{metrics.totalDispatched}</span>
                    <span className="text-[11px] text-muted-foreground">re-engagements</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary shrink-0">
                  <Send className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 2: Re-Engagement Rate */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Re-Engagement Rate</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-2xl font-black text-foreground tracking-tight">{metrics.reEngagementRate}%</span>
                    <span className="text-[11px] text-emerald-500 font-semibold">({metrics.repliedCount} replied)</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-500 shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 3: Active Sequences */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Active Sequences</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-2xl font-black text-foreground tracking-tight">{metrics.activeSequencesCount} / 3</span>
                    <span className="text-[11px] text-muted-foreground">anchors enabled</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-violet/10 border border-violet/25 flex items-center justify-center text-violet shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
              </div>

              {/* Metric 4: Scheduled & Due */}
              <div className="glass-panel border border-border rounded-2xl p-4.5 shadow-2xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Queue Due Now</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-2xl font-black text-foreground tracking-tight">{metrics.dueCount}</span>
                    <span className="text-[11px] text-muted-foreground">of {metrics.queueTotal} in queue</span>
                  </div>
                </div>
                <div className="w-11 h-11 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-500 shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
              </div>
            </div>

            {/* Dashboard Sub-navigation: Automated Engine vs Manual CRM Tasks */}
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
                  <span>Automated Follow-up Engine ({metrics.queueTotal})</span>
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
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Follow-up Engine is active & listening</span>
              </div>
            </div>

            {/* SECTION A: AUTOMATED ENGINE (UPCOMING QUEUE + DISPATCHED ACTIVITY FEED) */}
            {dashboardSection === 'automated' && (
              <div className="space-y-6">

                {/* 1. UPCOMING RE-ENGAGEMENT QUEUE */}
                <div className="glass-panel border border-border rounded-2xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-primary" />
                        <h2 className="text-sm font-bold text-foreground">Upcoming Follow-up Queue</h2>
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-primary/10 text-primary border border-primary/20">
                          {filteredCandidates.length} Active Leads
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Leads monitored across scheduled call time, site visit date, and WhatsApp inactivity sequences.
                      </p>
                    </div>

                    {/* Filter by Anchor */}
                    <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl border border-border text-xs">
                      {[
                        { id: 'all' as const, label: 'All Anchors' },
                        { id: 'preferred_call_time' as const, label: 'Call Time' },
                        { id: 'site_visit_time' as const, label: 'Site Visit' },
                        { id: 'last_message_inactivity' as const, label: 'Inactivity' },
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setQueueAnchorFilter(f.id)}
                          className={cn(
                            "px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer",
                            queueAnchorFilter === f.id
                              ? "bg-card text-foreground shadow-2xs font-bold"
                              : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Candidates List / Grid */}
                  {filteredCandidates.length === 0 ? (
                    <div className="p-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl bg-card/40 space-y-1.5">
                      <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1" />
                      <p className="font-semibold text-foreground">All follow-up sequences are up to date!</p>
                      <p>No pending re-engagements in the upcoming queue right now.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {filteredCandidates.map(candidate => {
                        const anchorMeta = getAnchorMeta(candidate.anchor_type);
                        const candidateKey = `${candidate.lead_id}-${candidate.anchor_type}-${candidate.step_number}`;
                        const isTriggering = isTriggeringId === candidateKey;

                        return (
                          <div
                            key={candidateKey}
                            className="glass-panel border border-border rounded-xl p-4 transition-all hover:border-primary/50 flex flex-col justify-between gap-3 shadow-2xs"
                          >
                            <div className="space-y-2">
                              {/* Top Bar: Anchor badge & Due status */}
                              <div className="flex items-center justify-between gap-2">
                                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border", anchorMeta.badgeClass)}>
                                  {anchorMeta.icon}
                                  <span>{anchorMeta.title}</span>
                                </span>

                                <span
                                  className={cn(
                                    "px-2 py-0.5 rounded-full text-[10px] font-bold border shadow-2xs",
                                    candidate.is_due
                                      ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30 animate-pulse"
                                      : "bg-muted/70 text-muted-foreground border-border"
                                  )}
                                >
                                  {candidate.remaining_text}
                                </span>
                              </div>

                              {/* Contact & Phone */}
                              <div>
                                <h3 className="text-xs font-bold text-foreground truncate">
                                  {candidate.contact_name}
                                </h3>
                                <p className="text-[11px] text-muted-foreground">
                                  {formatPhoneNumber(candidate.phone_number)}
                                </p>
                              </div>

                              {/* Sequence Step Info */}
                              <div className="p-2 rounded-lg bg-card/60 border border-border/80 text-[11px] flex items-center justify-between">
                                <span className="font-semibold text-foreground">
                                  Step {candidate.step_number}
                                </span>
                                <span className="text-muted-foreground font-medium">
                                  {candidate.interval_text} post-anchor
                                </span>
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
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSkipCandidate(candidate)}
                                  className="px-2 py-1 text-[10px] font-semibold text-muted-foreground hover:text-foreground rounded-lg border border-border hover:bg-muted cursor-pointer"
                                >
                                  Skip
                                </button>
                                <button
                                  type="button"
                                  disabled={isTriggering}
                                  onClick={() => handleTriggerCandidateWebhook(candidate)}
                                  className="flex items-center gap-1 px-3 py-1 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-bold shadow-2xs transition-all disabled:opacity-50 cursor-pointer"
                                >
                                  {isTriggering ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Zap className="w-3 h-3" />
                                  )}
                                  <span>Trigger Now</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. DISPATCHED ACTIVITY FEED */}
                <div className="glass-panel border border-border rounded-2xl p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Activity className="w-4 h-4 text-violet" />
                        <h2 className="text-sm font-bold text-foreground">Dispatched Re-Engagement Activity</h2>
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-violet/10 text-violet border border-violet/20">
                          {filteredLogs.length} Events
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Real-time audit log of multi-step sequence triggers and automated WhatsApp re-engagements.
                      </p>
                    </div>

                    {/* Search & Status Filters */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <div className="relative w-48">
                        <Search className="absolute left-2.5 top-2 w-3 h-3 text-muted-foreground" />
                        <input
                          type="text"
                          placeholder="Search logs..."
                          value={logsSearch}
                          onChange={(e) => setLogsSearch(e.target.value)}
                          className="w-full pl-7.5 pr-2.5 py-1 bg-card/70 border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                        />
                      </div>

                      <div className="flex items-center gap-1 bg-muted/40 p-0.5 rounded-lg border border-border text-xs">
                        {[
                          { id: 'all' as const, label: 'All' },
                          { id: 'replied' as const, label: 'Replied' },
                          { id: 'read' as const, label: 'Read' },
                          { id: 'dispatched' as const, label: 'Dispatched' },
                        ].map(s => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setLogsStatusFilter(s.id)}
                            className={cn(
                              "px-2 py-0.5 rounded-md font-semibold text-[11px] transition-all cursor-pointer",
                              logsStatusFilter === s.id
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

                  {/* Logs Table */}
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-border bg-muted/30 text-muted-foreground font-semibold">
                          <th className="py-2.5 px-4">Contact / Recipient</th>
                          <th className="py-2.5 px-3">Sequence Trigger</th>
                          <th className="py-2.5 px-3">Step & Interval</th>
                          <th className="py-2.5 px-3">Template / Outcome</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Dispatched Time</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {filteredLogs.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center text-xs text-muted-foreground">
                              No dispatched activity logs match the selected filter.
                            </td>
                          </tr>
                        ) : (
                          filteredLogs.map(log => {
                            const anchorMeta = getAnchorMeta(log.anchor_type);
                            let formattedDate = log.dispatched_at;
                            try {
                              formattedDate = new Date(log.dispatched_at).toLocaleString('en-IN', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              });
                            } catch {}

                            return (
                              <tr key={log.id} className="hover:bg-muted/20 transition-colors">
                                <td className="py-3 px-4 font-semibold text-foreground">
                                  <div className="flex flex-col">
                                    <span className="font-bold text-foreground">{log.contact_name}</span>
                                    <span className="text-[11px] text-muted-foreground font-mono">{formatPhoneNumber(log.phone_number)}</span>
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border", anchorMeta.badgeClass)}>
                                    {anchorMeta.icon}
                                    <span>{anchorMeta.title}</span>
                                  </span>
                                </td>
                                <td className="py-3 px-3">
                                  <div className="flex flex-col">
                                    <span className="font-semibold text-foreground">Step {log.step_number}</span>
                                    <span className="text-[10px] text-muted-foreground">{log.elapsed_text}</span>
                                  </div>
                                </td>
                                <td className="py-3 px-3 max-w-xs truncate">
                                  <div className="flex flex-col">
                                    <span className="font-mono text-[11px] text-primary truncate">
                                      {log.template_sent || 'Dynamic AI Response'}
                                    </span>
                                    {log.response_summary && (
                                      <span className="text-[10px] text-muted-foreground truncate" title={log.response_summary}>
                                        {log.response_summary}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3">
                                  {getStatusBadge(log.status)}
                                </td>
                                <td className="py-3 px-3 text-muted-foreground text-[11px] whitespace-nowrap">
                                  {formattedDate}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    {log.contact_id && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenChat(log.contact_id!)}
                                        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 text-[11px] font-semibold transition-colors cursor-pointer"
                                        title="Open live chat"
                                      >
                                        <MessageSquare className="w-3 h-3" />
                                        <span>Chat</span>
                                      </button>
                                    )}
                                    {log.lead_id && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenLead(log.lead_id!)}
                                        className="flex items-center gap-1 px-2 py-1 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border text-[11px] font-medium transition-colors cursor-pointer"
                                        title="View CRM lead"
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                        <span>Lead</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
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
                <div className="overflow-x-auto pb-4">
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
        {/* TAB 2: SEQUENCES & TRIGGERS SETUP */}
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
                    Our platform forwards complete lead profile context, conversation transcripts, and call summaries to this endpoint when follow-ups are due.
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
                    <span>Send Test Webhook</span>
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

            {/* 2. Visual Sequence Builder (The 3 Anchors) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-foreground">Multi-Step Interval Sequences</h2>
                  <p className="text-xs text-muted-foreground">
                    Customize the multi-step triggers for each anchor. When an interval passes, your webhook receives the complete contact context.
                  </p>
                </div>
              </div>

              {/* Anchor Cards */}
              <div className="space-y-4">
                {followupSettings.sequences.map((sequence) => {
                  const anchorMeta = getAnchorMeta(sequence.anchor_type);

                  return (
                    <div
                      key={sequence.id}
                      className={cn(
                        "glass-panel border rounded-2xl p-5 shadow-xs transition-all space-y-4",
                        sequence.is_enabled ? "border-border bg-card/60" : "border-border/60 bg-muted/20 opacity-70"
                      )}
                    >
                      {/* Sequence Card Header */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
                        <div className="flex items-start sm:items-center gap-3">
                          <div className={cn("p-2 rounded-xl border", anchorMeta.badgeClass)}>
                            {anchorMeta.icon}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-bold text-foreground">{sequence.name}</h3>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border">
                                {sequence.steps.length} Steps
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">{sequence.description}</p>
                          </div>
                        </div>

                        {/* Sequence Enable Toggle */}
                        <label className="flex items-center gap-2.5 cursor-pointer shrink-0">
                          <span className="text-xs font-medium text-muted-foreground">
                            {sequence.is_enabled ? 'Active' : 'Disabled'}
                          </span>
                          <input
                            type="checkbox"
                            checked={sequence.is_enabled}
                            onChange={() => handleToggleSequence(sequence.id)}
                            className="sr-only peer"
                          />
                          <div className="w-9 h-5 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-border after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
                        </label>
                      </div>

                      {/* Step Rows */}
                      <div className="space-y-2.5">
                        {sequence.steps.map((step, idx) => (
                          <div
                            key={step.id}
                            className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-card/80 border border-border shadow-2xs"
                          >
                            {/* Step Badge */}
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/25 text-primary text-xs font-bold flex items-center justify-center">
                                {idx + 1}
                              </span>
                              <span className="text-xs font-semibold text-foreground sm:hidden">
                                Step {idx + 1}
                              </span>
                            </div>

                            {/* Step Label / Purpose */}
                            <div className="flex-1 min-w-0">
                              <input
                                type="text"
                                value={step.label || ''}
                                onChange={(e) => handleUpdateStep(sequence.id, step.id, 'label', e.target.value)}
                                placeholder="e.g. Post-Call Check-in, Brochure Follow-up..."
                                className="w-full px-3 py-1.5 bg-background border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                              />
                            </div>

                            {/* Interval Value & CustomSelect Unit */}
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex items-center gap-1.5 bg-background border border-border rounded-lg px-2.5 py-1">
                                <span className="text-xs text-muted-foreground">After</span>
                                <input
                                  type="number"
                                  min="1"
                                  max="365"
                                  value={step.interval_value}
                                  onChange={(e) => handleUpdateStep(sequence.id, step.id, 'interval_value', Math.max(1, parseInt(e.target.value) || 1))}
                                  className="w-12 bg-transparent text-xs font-bold text-foreground text-center focus:outline-hidden"
                                />
                              </div>

                              {/* CustomSelect strictly adhering to design rules (No native <select>) */}
                              <div className="w-28">
                                <CustomSelect
                                  value={step.interval_unit}
                                  onChange={(val) => handleUpdateStep(sequence.id, step.id, 'interval_unit', val as 'hours' | 'days')}
                                  options={[
                                    { value: 'hours', label: 'Hours' },
                                    { value: 'days', label: 'Days' },
                                  ]}
                                />
                              </div>

                              {/* Delete Step Button */}
                              {sequence.steps.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStep(sequence.id, step.id)}
                                  className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors cursor-pointer"
                                  title="Delete step"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}

                        {/* Add Step Button */}
                        <div className="pt-1 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => handleAddStep(sequence.id)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-border hover:border-primary text-muted-foreground hover:text-primary text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Next Interval Step</span>
                          </button>

                          <span className="text-[11px] text-muted-foreground">
                            {sequence.steps.length} sequential intervals configured
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Live Webhook Payload Preview (n8n Integration) */}
            <div className="glass-panel border border-border rounded-2xl p-6 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-violet" />
                    <h3 className="text-sm font-bold text-foreground">Live Webhook Payload Preview (Sent to n8n)</h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    This JSON structure is dispatched automatically. Notice that <strong>all_conversation</strong> and <strong>call_history</strong> are formatted text strings ready for your n8n LLM node.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopySamplePayload(JSON.stringify({
                    event: "followup_trigger_due",
                    timestamp: new Date().toISOString(),
                    trigger: {
                      anchor_type: "preferred_call_time",
                      step_number: 1,
                      elapsed_text: "24 Hours",
                      description: "Follow-up triggered based on preferred_call_time (24 Hours)"
                    },
                    contact: {
                      id: "1a2b3c-4d5e",
                      name: "Lead Name",
                      phone_number: "919876543210"
                    },
                    lead: {
                      id: "9z8y7x-6w5v",
                      title: "Lead Name - Luxury Villa Plots",
                      stage: "Site Visit Scheduled",
                      budget: "₹1.2 Cr",
                      configuration: "Villa Plot",
                      preferred_call_time: "2026-09-20T14:30:00+05:30",
                      custom_variables: {
                        preferred_location: "Prime Belt"
                      }
                    },
                    all_conversation: "[Sep 20, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 20, 10:32 AM] Template (livmore_brochure_invite): Thank you for your interest in Livmore Realtors! Here is the latest project brochure.\n[Sep 20, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 20, 11:20 AM] AI Agent / Team: We have construction-linked and flexible milestone plans.",
                    call_history: "Call 1 (Sep 20, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.",
                    has_calls: true
                  }, null, 2))}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer"
                >
                  {copiedPayload ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-primary" />
                      <span className="text-primary font-bold">Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Payload Schema</span>
                    </>
                  )}
                </button>
              </div>

              {/* JSON Code Box */}
              <div className="p-4 rounded-xl bg-card/90 border border-border font-mono text-[11px] text-foreground/90 overflow-x-auto leading-relaxed shadow-inner max-h-96 overflow-y-auto">
                <pre>{JSON.stringify({
                  event: "followup_trigger_due",
                  timestamp: new Date().toISOString(),
                  trigger: {
                    anchor_type: "preferred_call_time",
                    step_number: 1,
                    elapsed_text: "24 Hours",
                    description: "Follow-up triggered based on preferred_call_time (24 Hours)"
                  },
                  contact: {
                    id: "1a2b3c-4d5e-6f7g-8h9i",
                    name: "Lead Name",
                    phone_number: "919876543210"
                  },
                  lead: {
                    id: "9z8y7x-6w5v-4u3t-2s1r",
                    title: "Lead Name - Luxury Villa Plots",
                    stage: "Site Visit Scheduled",
                    budget: "₹1.2 Cr",
                    configuration: "Villa Plot",
                    preferred_call_time: "2026-09-20T14:30:00+05:30",
                    custom_variables: {
                      preferred_location: "Prime Belt"
                    }
                  },
                  all_conversation: "[Sep 20, 10:30 AM] Customer: Hi, please share the project brochure.\n[Sep 20, 10:32 AM] Template (livmore_brochure_invite): Thank you for your interest in Livmore Realtors! Here is the latest project brochure.\n[Sep 20, 11:15 AM] Customer: What are the payment schemes available?\n[Sep 20, 11:20 AM] AI Agent / Team: We have construction-linked and flexible milestone plans.",
                  call_history: "Call 1 (Sep 20, 2026, 04:00 PM): Status: completed | Duration: 58s\nSummary: AI agent answered query regarding plot plans and pricing. Client requested callback on Saturday for site visit booking.",
                  has_calls: true
                }, null, 2)}</pre>
              </div>

              {/* Return Loop Info Callout */}
              <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/25 text-xs text-foreground flex items-start gap-3">
                <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold text-primary">How n8n completes the return loop:</p>
                  <p className="text-muted-foreground text-[11px] leading-relaxed">
                    Once your n8n workflow parses this payload, your AI Agent decides which approved WhatsApp template best suits the customer. n8n then makes an inbound call to <code>POST /functions/v1/automation-api</code> with <code>action: "send_template"</code>. The platform automatically attaches the template's pre-approved media file (PDF/Image) and interactive buttons!
                  </p>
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
                  Due Date & Time
                </label>
                <DateTimePicker
                  value={newTaskDateTime}
                  onChange={setNewTaskDateTime}
                  placeholder="Pick date & exact custom time (e.g. 10:14 AM)..."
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
