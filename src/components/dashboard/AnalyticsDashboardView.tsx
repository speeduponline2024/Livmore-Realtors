import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users, 
  PhoneCall, 
  MessageSquare, 
  CalendarClock, 
  TrendingUp, 
  TrendingDown, 
  ArrowRight, 
  CheckCircle2, 
  RefreshCw, 
  Flame, 
  Zap, 
  ChevronRight,
  ShieldCheck,
  Check
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { getStageColorStyles } from '@/lib/stages';
import type { 
  CrmLead, 
  CrmStage, 
  CallLog, 
  Conversation, 
  CrmTask, 
  Message 
} from '@/types/database';

export type TimeRange = 'today' | 'yesterday' | '7d' | '30d' | 'all' | 'custom';

export type CrmTaskWithLead = CrmTask & {
  lead?: CrmLead;
};

interface AnalyticsDashboardViewProps {
  onOpenChat: (contactId: string) => void;
  onOpenLead: (leadId: string) => void;
  onOpenVoice: () => void;
  onOpenFollowups: () => void;
  onOpenKanban: () => void;
}

export const AnalyticsDashboardView: React.FC<AnalyticsDashboardViewProps> = ({
  onOpenChat,
  onOpenLead,
  onOpenVoice,
  onOpenFollowups,
  onOpenKanban,
}) => {
  const [timeRange, setTimeRange] = useState<TimeRange>('today');
  const [customStartDate, setCustomStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().split('T')[0];
  });
  const [customEndDate, setCustomEndDate] = useState(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Raw fetched data
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [stages, setStages] = useState<CrmStage[]>([]);
  const [callLogs, setCallLogs] = useState<CallLog[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [tasks, setTasks] = useState<CrmTaskWithLead[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);

  const { success: toastSuccess, error: toastError } = useToast();

  // Load all analytics data
  const fetchDashboardData = async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);

    try {
      const [
        leadsRes,
        stagesRes,
        callsRes,
        convsRes,
        tasksRes,
        msgsRes
      ] = await Promise.all([
        supabase
          .from('crm_leads')
          .select('*, contact:contacts(*), stage:crm_stages(*)')
          .order('created_at', { ascending: false }),
        supabase
          .from('crm_stages')
          .select('*')
          .order('position', { ascending: true }),
        supabase
          .from('call_logs')
          .select('*, contact:contacts(*), lead:crm_leads(*)')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('conversations')
          .select('*, contact:contacts(*)')
          .order('last_message_at', { ascending: false })
          .limit(50),
        supabase
          .from('crm_tasks')
          .select('*, lead:crm_leads(*, contact:contacts(*))')
          .order('due_date', { ascending: true }),
        supabase
          .from('messages')
          .select('id, direction, created_at, message_type')
          .order('created_at', { ascending: false })
          .limit(300),
      ]);

      if (leadsRes.data) setLeads(leadsRes.data as unknown as CrmLead[]);
      if (stagesRes.data) setStages(stagesRes.data);
      if (callsRes.data) setCallLogs(callsRes.data as unknown as CallLog[]);
      if (convsRes.data) setConversations(convsRes.data as unknown as Conversation[]);
      if (tasksRes.data) setTasks(tasksRes.data as unknown as CrmTask[]);
      if (msgsRes.data) setMessages(msgsRes.data as unknown as Message[]);
    } catch (err) {
      console.error('Error loading dashboard analytics data:', err);
      toastError('Failed to load dashboard data');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();

    // Debounced realtime listener batches rapid changes into 10s intervals to save egress bandwidth
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const debouncedFetch = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchDashboardData(true);
      }, 10000);
    };

    const channel = supabase
      .channel('dashboard_analytics_feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, debouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, debouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, debouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, debouncedFetch)
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, []);

  // Filter Helper: Checks if timestamp falls inside chosen TimeRange
  const isDateInRange = (dateStr: string | null | undefined, range: TimeRange): boolean => {
    if (!dateStr) return false;
    if (range === 'all') return true;

    const date = new Date(dateStr).getTime();
    const now = new Date();

    if (range === 'today') {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      return date >= startOfToday;
    }

    if (range === 'yesterday') {
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
      return date >= startOfYesterday && date < startOfToday;
    }

    if (range === '7d') {
      const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
      return date >= sevenDaysAgo;
    }

    if (range === '30d') {
      const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;
      return date >= thirtyDaysAgo;
    }

    if (range === 'custom') {
      if (!customStartDate && !customEndDate) return true;
      const start = customStartDate ? new Date(customStartDate + 'T00:00:00').getTime() : 0;
      const end = customEndDate ? new Date(customEndDate + 'T23:59:59.999').getTime() : Infinity;
      return date >= start && date <= end;
    }

    return true;
  };

  // Previous period check for trend calculation
  const isDateInPreviousPeriod = (dateStr: string | null | undefined, range: TimeRange): boolean => {
    if (!dateStr) return false;
    if (range === 'all') return false;

    const date = new Date(dateStr).getTime();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    if (range === 'today') {
      // Previous period is yesterday
      const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
      return date >= startOfYesterday && date < startOfToday;
    }

    if (range === 'yesterday') {
      // Previous period is day before yesterday
      const dayBeforeYesterday = startOfToday - 2 * 24 * 60 * 60 * 1000;
      const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
      return date >= dayBeforeYesterday && date < startOfYesterday;
    }

    if (range === '7d') {
      const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
      const fourteenDaysAgo = now.getTime() - 14 * 24 * 60 * 60 * 1000;
      return date >= fourteenDaysAgo && date < sevenDaysAgo;
    }

    if (range === '30d') {
      const thirtyDaysAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;
      const sixtyDaysAgo = now.getTime() - 60 * 24 * 60 * 60 * 1000;
      return date >= sixtyDaysAgo && date < thirtyDaysAgo;
    }

    if (range === 'custom') {
      if (!customStartDate || !customEndDate) return false;
      const start = new Date(customStartDate + 'T00:00:00').getTime();
      const end = new Date(customEndDate + 'T23:59:59.999').getTime();
      const span = Math.max(24 * 60 * 60 * 1000, end - start);
      const prevStart = start - span;
      const prevEnd = start - 1;
      return date >= prevStart && date <= prevEnd;
    }

    return false;
  };

  // Filtered dataset according to selected range
  const filteredLeads = useMemo(() => leads.filter(l => isDateInRange(l.created_at, timeRange)), [leads, timeRange, customStartDate, customEndDate]);
  const prevLeads = useMemo(() => leads.filter(l => isDateInPreviousPeriod(l.created_at, timeRange)), [leads, timeRange, customStartDate, customEndDate]);

  const filteredCalls = useMemo(() => callLogs.filter(c => isDateInRange(c.created_at || c.call_started_at, timeRange)), [callLogs, timeRange, customStartDate, customEndDate]);
  const prevCalls = useMemo(() => callLogs.filter(c => isDateInPreviousPeriod(c.created_at || c.call_started_at, timeRange)), [callLogs, timeRange, customStartDate, customEndDate]);

  const filteredMessages = useMemo(() => messages.filter(m => isDateInRange(m.created_at, timeRange)), [messages, timeRange, customStartDate, customEndDate]);
  const prevMessages = useMemo(() => messages.filter(m => isDateInPreviousPeriod(m.created_at, timeRange)), [messages, timeRange, customStartDate, customEndDate]);

  // Lead metrics
  const totalLeadsCount = filteredLeads.length;
  const prevLeadsCount = prevLeads.length;
  const leadTrendPct = prevLeadsCount > 0 
    ? Math.round(((totalLeadsCount - prevLeadsCount) / prevLeadsCount) * 100)
    : totalLeadsCount > 0 ? 100 : 0;

  // Calls metrics
  const totalCallsCount = filteredCalls.length;
  const prevCallsCount = prevCalls.length;
  const callsTrendPct = prevCallsCount > 0
    ? Math.round(((totalCallsCount - prevCallsCount) / prevCallsCount) * 100)
    : totalCallsCount > 0 ? 100 : 0;
  const completedCalls = filteredCalls.filter(c => c.status === 'completed');
  const callConnectedRate = totalCallsCount > 0 
    ? Math.round((completedCalls.length / totalCallsCount) * 100)
    : 0;
  const avgCallDurationSec = completedCalls.length > 0
    ? Math.round(completedCalls.reduce((sum, c) => sum + (c.duration_seconds || 0), 0) / completedCalls.length)
    : 0;

  // Messages metrics
  const totalMessagesCount = filteredMessages.length;
  const prevMessagesCount = prevMessages.length;
  const messagesTrendPct = prevMessagesCount > 0
    ? Math.round(((totalMessagesCount - prevMessagesCount) / prevMessagesCount) * 100)
    : totalMessagesCount > 0 ? 100 : 0;
  const inboundMessagesCount = filteredMessages.filter(m => m.direction === 'inbound').length;
  const outboundMessagesCount = filteredMessages.filter(m => m.direction === 'outbound').length;

  // Tasks metrics
  const allTasksCount = tasks.length;
  const completedTasksCount = tasks.filter(t => t.is_completed).length;
  const pendingTasksCount = tasks.filter(t => !t.is_completed).length;
  
  // Today's due tasks
  const todayDueTasks = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfToday = startOfToday + 24 * 60 * 60 * 1000;

    return tasks.filter(t => {
      if (!t.due_date) return false;
      const due = new Date(t.due_date).getTime();
      return !t.is_completed && due <= endOfToday;
    }).slice(0, 6);
  }, [tasks]);

  // Handle instant task completion
  const handleToggleTask = async (taskId: string, currentCompleted: boolean) => {
    try {
      setTasks(prev => prev.map(t => t.id === taskId ? { ...t, is_completed: !currentCompleted } : t));

      const { error } = await supabase
        .from('crm_tasks')
        .update({ 
          is_completed: !currentCompleted,
          completed_at: !currentCompleted ? new Date().toISOString() : null
        })
        .eq('id', taskId);

      if (error) throw error;
      toastSuccess(!currentCompleted ? 'Task marked as completed!' : 'Task reopened');
    } catch (err) {
      console.error('Error updating task:', err);
      toastError('Failed to update task state');
      fetchDashboardData(true);
    }
  };

  // Pipeline Stage Distribution
  const stageStats = useMemo(() => {
    const totalActive = leads.length;
    return stages.map(st => {
      const count = leads.filter(l => l.stage_id === st.id).length;
      const pct = totalActive > 0 ? Math.round((count / totalActive) * 100) : 0;
      return {
        ...st,
        count,
        pct,
      };
    });
  }, [leads, stages]);

  // Temperature Breakdown
  const tempStats = useMemo(() => {
    const hotCount = filteredLeads.filter(l => l.priority === 'urgent' || l.priority === 'high').length;
    const warmCount = filteredLeads.filter(l => l.priority === 'medium').length;
    const coldCount = filteredLeads.filter(l => l.priority === 'low').length;
    const total = Math.max(1, filteredLeads.length);

    return {
      hot: { count: hotCount, pct: Math.round((hotCount / total) * 100) },
      warm: { count: warmCount, pct: Math.round((warmCount / total) * 100) },
      cold: { count: coldCount, pct: Math.round((coldCount / total) * 100) },
    };
  }, [filteredLeads]);

  // Recent Activity Data
  const recentChats = useMemo(() => conversations.slice(0, 5), [conversations]);
  const recentCalls = useMemo(() => callLogs.slice(0, 5), [callLogs]);

  // Daily Trend Bars (Last 7 Days)
  const dailyTrends = useMemo(() => {
    const days: { label: string; dateStr: string; leads: number; calls: number; msgs: number }[] = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const startOfDay = d.getTime();
      const endOfDay = startOfDay + 24 * 60 * 60 * 1000;

      const dayLabel = i === 0 ? 'Today' : i === 1 ? 'Yest' : d.toLocaleDateString('en-US', { weekday: 'short' });

      const dayLeads = leads.filter(l => {
        const t = new Date(l.created_at).getTime();
        return t >= startOfDay && t < endOfDay;
      }).length;

      const dayCalls = callLogs.filter(c => {
        const t = new Date(c.created_at || c.call_started_at).getTime();
        return t >= startOfDay && t < endOfDay;
      }).length;

      const dayMsgs = messages.filter(m => {
        const t = new Date(m.created_at).getTime();
        return t >= startOfDay && t < endOfDay;
      }).length;

      days.push({
        label: dayLabel,
        dateStr: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        leads: dayLeads,
        calls: dayCalls,
        msgs: dayMsgs,
      });
    }
    return days;
  }, [leads, callLogs, messages]);

  const maxTrendVal = Math.max(
    1,
    ...dailyTrends.map(d => Math.max(d.leads, d.calls, Math.ceil(d.msgs / 3)))
  );

  if (isLoading) {
    return (
      <div className="w-full h-full min-h-[60vh] flex flex-col items-center justify-center space-y-3 select-none">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Loading Executive Intelligence...</p>
      </div>
    );
  }

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6 select-none">
      {/* Top Screen Header & Time Range Filter */}
      <div className="ambient-glow enter-fade flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-xs uppercase tracking-[0.2em] text-primary font-bold">Command Center</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] text-muted-foreground font-mono">Live Intelligence</span>
          </div>
          <h1 className="mt-1 text-2xl md:text-3xl font-display font-semibold text-foreground tracking-tight flex items-center gap-3">
            <span>Executive Dashboard</span>
            {isRefreshing && <RefreshCw className="w-5 h-5 animate-spin text-primary shrink-0" />}
          </h1>
          <p className="mt-1 text-xs text-muted-foreground font-sans">
            Complete real-time operations, pipeline velocity, and customer engagement for LIVMORE REALTORS.
          </p>
        </div>

        {/* Time Filter Pills */}
        <div className="flex flex-col md:items-end gap-2 shrink-0 self-start md:self-auto max-w-full">
          <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-xl border border-border overflow-x-auto max-w-full">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'all', label: 'All Time' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTimeRange(tab.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap font-sans",
                  timeRange === tab.id
                    ? "bg-primary text-primary-foreground font-bold shadow-[0_0_16px_var(--primary-glow)]"
                    : "text-muted-foreground hover:text-foreground hover:bg-card/50"
                )}
              >
                {tab.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => fetchDashboardData(true)}
              title="Refresh analytics data"
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-card/50 transition-colors ml-1 cursor-pointer"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin text-primary")} />
            </button>
          </div>

          {/* Custom Date Range Picker bar */}
          {timeRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 p-2 bg-card/80 border border-primary/30 rounded-xl shadow-xs text-xs animate-in fade-in duration-150">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">From:</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomStartDate(val);
                    if (customEndDate && val > customEndDate) {
                      setCustomEndDate(val);
                    }
                  }}
                  className="px-2 py-1 bg-background border border-border rounded-lg text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer font-sans"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">To:</span>
                <input
                  type="date"
                  value={customEndDate}
                  min={customStartDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val >= customStartDate) {
                      setCustomEndDate(val);
                    } else {
                      toastError('End date cannot be earlier than start date');
                    }
                  }}
                  className="px-2 py-1 bg-background border border-border rounded-lg text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer font-sans"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  const end = d.toISOString().split('T')[0];
                  d.setDate(d.getDate() - 14);
                  setCustomStartDate(d.toISOString().split('T')[0]);
                  setCustomEndDate(end);
                }}
                className="px-2 py-1 bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground rounded-lg text-[11px] font-medium transition-colors cursor-pointer"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ROW 1: KEY PERFORMANCE STAT CARDS */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Leads Received */}
        <article 
          onClick={onOpenKanban}
          className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 hover:border-primary/50 transition-all cursor-pointer group shadow-sm hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">New Leads</span>
            <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center group-hover:scale-110 transition-transform">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-4xl font-display font-semibold tabular-nums text-foreground">{totalLeadsCount}</span>
            <div className={cn(
              "flex items-center gap-1 text-[11px] font-mono font-medium px-2 py-0.5 rounded-md",
              leadTrendPct >= 0 
                ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20" 
                : "bg-destructive/10 text-destructive border border-destructive/20"
            )}>
              {leadTrendPct >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              <span>{leadTrendPct >= 0 ? `+${leadTrendPct}%` : `${leadTrendPct}%`}</span>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between font-sans">
            <span>{timeRange === 'all' ? 'Total leads stored' : 'vs. previous period'}</span>
            <span className="text-primary font-medium flex items-center gap-0.5 group-hover:underline">
              View Pipeline <ChevronRight className="w-3 h-3" />
            </span>
          </p>
        </article>

        {/* Card 2: AI Voice Calls */}
        <article 
          onClick={onOpenVoice}
          className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 hover:border-primary/50 transition-all cursor-pointer group shadow-sm hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">AI Voice Calls</span>
            <div className="w-8 h-8 rounded-xl bg-violet/20 border border-violet/30 text-violet flex items-center justify-center group-hover:scale-110 transition-transform">
              <PhoneCall className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-4xl font-display font-semibold tabular-nums text-foreground">{totalCallsCount}</span>
            <div className="flex items-center space-x-1.5">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-violet/15 text-violet border border-violet/30 font-medium">
                {callConnectedRate}% conn
              </span>
              <div className={cn(
                "flex items-center gap-0.5 text-[10px] font-mono font-medium px-1.5 py-0.5 rounded",
                callsTrendPct >= 0 
                  ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20" 
                  : "bg-destructive/10 text-destructive border border-destructive/20"
              )}>
                {callsTrendPct >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                <span>{callsTrendPct >= 0 ? `+${callsTrendPct}%` : `${callsTrendPct}%`}</span>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between">
            <span>Avg {avgCallDurationSec}s per call</span>
            <span className="text-violet font-medium flex items-center gap-0.5 group-hover:underline">
              Call Center <ChevronRight className="w-3 h-3" />
            </span>
          </p>
        </article>

        {/* Card 3: WhatsApp Volume */}
        <article 
          onClick={() => onOpenChat('')}
          className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 hover:border-primary/50 transition-all cursor-pointer group shadow-sm hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">WhatsApp Messages</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center group-hover:scale-110 transition-transform">
              <MessageSquare className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-4xl font-display font-semibold tabular-nums text-foreground">{totalMessagesCount}</span>
            <div className="flex items-center space-x-1.5">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border font-medium">
                {inboundMessagesCount} in · {outboundMessagesCount} out
              </span>
              <div className={cn(
                "flex items-center gap-0.5 text-[10px] font-mono font-medium px-1.5 py-0.5 rounded",
                messagesTrendPct >= 0 
                  ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20" 
                  : "bg-destructive/10 text-destructive border border-destructive/20"
              )}>
                {messagesTrendPct >= 0 ? <TrendingUp className="w-2.5 h-2.5" /> : <TrendingDown className="w-2.5 h-2.5" />}
                <span>{messagesTrendPct >= 0 ? `+${messagesTrendPct}%` : `${messagesTrendPct}%`}</span>
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between font-sans">
            <span>Meta WhatsApp API</span>
            <span className="text-emerald-400 font-medium flex items-center gap-0.5 group-hover:underline">
              Live Chats <ChevronRight className="w-3 h-3" />
            </span>
          </p>
        </article>

        {/* Card 4: Tasks & Follow-ups */}
        <article 
          onClick={onOpenFollowups}
          className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 hover:border-primary/50 transition-all cursor-pointer group shadow-sm hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Pending Follow-ups</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center group-hover:scale-110 transition-transform">
              <CalendarClock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-4xl font-display font-semibold tabular-nums text-foreground">{pendingTasksCount}</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/20 font-medium">
              {todayDueTasks.length} due today
            </span>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground flex items-center justify-between font-sans">
            <span>{completedTasksCount} of {allTasksCount} completed</span>
            <span className="text-amber-400 font-medium flex items-center gap-0.5 group-hover:underline">
              Manage Tasks <ChevronRight className="w-3 h-3" />
            </span>
          </p>
        </article>
      </section>

      {/* ROW 2: VISUAL ANALYTICS & STAGE FUNNEL */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Pipeline Stage-Wise Distribution (7 cols) */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-foreground">Pipeline Stage Distribution</h2>
              <p className="text-xs text-muted-foreground font-sans">Volume and progression across all configured sales stages</p>
            </div>
            <button
              type="button"
              onClick={onOpenKanban}
              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 cursor-pointer font-sans"
            >
              <span>Open Pipeline</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-3.5 my-2">
            {stageStats.map((st) => {
              const stageStyle = getStageColorStyles(st.slug, st.color);
              const maxCount = Math.max(1, ...stageStats.map(s => s.count));
              const widthPct = Math.max(6, (st.count / maxCount) * 100);

              return (
                <div key={st.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center space-x-2">
                      <span 
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-xs" 
                        style={{ backgroundColor: stageStyle.dot }}
                      />
                      <span className="font-semibold text-foreground">{st.name}</span>
                    </div>
                    <div className="flex items-center space-x-2 font-mono text-[11px]">
                      <span className="text-foreground font-bold">{st.count} leads</span>
                      <span className="text-muted-foreground">({st.pct}%)</span>
                    </div>
                  </div>

                  <div className="h-4 w-full bg-muted/50 rounded-lg overflow-hidden flex items-center p-0.5">
                    <div
                      className="h-full rounded-md transition-all duration-500"
                      style={{
                        width: `${widthPct}%`,
                        background: `linear-gradient(90deg, ${stageStyle.dot}99, ${stageStyle.dot})`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground font-sans">
            <span>Total active leads in CRM: <strong className="text-foreground font-mono">{leads.length}</strong></span>
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-primary" />
              Automated stage synchronizer active
            </span>
          </div>
        </div>

        {/* Right: Lead Temperature & Activity Trends (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Temperature Intent Split */}
          <div className="glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex-1">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-base font-display font-semibold text-foreground">Lead Temperature Split</h3>
                <p className="text-xs text-muted-foreground font-sans">Buying intent based on AI engagement</p>
              </div>
              <Flame className="w-4 h-4 text-primary" />
            </div>

            <div className="grid grid-cols-3 gap-3 mt-4">
              <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-center">
                <span className="text-xs font-bold text-primary flex items-center justify-center gap-1 font-sans">
                  <Flame className="w-3.5 h-3.5" /> Hot
                </span>
                <p className="text-2xl font-display font-semibold tabular-nums text-foreground mt-1">{tempStats.hot.count}</p>
                <span className="text-[10px] text-primary font-mono font-medium">{tempStats.hot.pct}% of total</span>
              </div>

              <div className="p-3 rounded-xl bg-violet/10 border border-violet/20 text-center">
                <span className="text-xs font-bold text-violet flex items-center justify-center gap-1 font-sans">
                  <Zap className="w-3.5 h-3.5" /> Warm
                </span>
                <p className="text-2xl font-display font-semibold tabular-nums text-foreground mt-1">{tempStats.warm.count}</p>
                <span className="text-[10px] text-violet font-mono font-medium">{tempStats.warm.pct}% of total</span>
              </div>

              <div className="p-3 rounded-xl bg-muted/40 border border-border text-center">
                <span className="text-xs font-bold text-muted-foreground flex items-center justify-center gap-1 font-sans">
                  ❄️ Cold
                </span>
                <p className="text-2xl font-display font-semibold tabular-nums text-foreground mt-1">{tempStats.cold.count}</p>
                <span className="text-[10px] text-muted-foreground font-mono font-medium">{tempStats.cold.pct}% of total</span>
              </div>
            </div>
          </div>

          {/* 7-Day Activity Velocity Sparkline */}
          <div className="glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex-1">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-base font-display font-semibold text-foreground">7-Day Interaction Velocity</h3>
                <p className="text-xs text-muted-foreground font-sans">Daily volume of incoming leads vs voice calls</p>
              </div>
              <div className="flex items-center space-x-3 text-[10px]">
                <span className="flex items-center gap-1 text-foreground"><span className="w-2 h-2 rounded-full bg-primary" /> Leads</span>
                <span className="flex items-center gap-1 text-foreground"><span className="w-2 h-2 rounded-full bg-violet" /> Calls</span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2 pt-4 items-end h-28">
              {dailyTrends.map((d, i) => {
                const leadH = Math.max(10, Math.round((d.leads / maxTrendVal) * 80));
                const callH = Math.max(6, Math.round((d.calls / maxTrendVal) * 80));

                return (
                  <div key={i} className="flex flex-col items-center gap-1.5 h-full justify-end group">
                    <div className="flex items-end gap-1 w-full justify-center">
                      <div 
                        style={{ height: `${leadH}px` }} 
                        className="w-2.5 bg-primary rounded-t-sm group-hover:brightness-125 transition-all shadow-xs"
                        title={`${d.leads} leads on ${d.dateStr}`}
                      />
                      <div 
                        style={{ height: `${callH}px` }} 
                        className="w-2.5 bg-violet rounded-t-sm group-hover:brightness-125 transition-all shadow-xs"
                        title={`${d.calls} calls on ${d.dateStr}`}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-muted-foreground">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ROW 3: REAL-TIME OPERATIONAL FEEDS (3-COLUMN GRID) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Column 1: Recent WhatsApp Chats */}
        <div className="glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center space-x-2">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                <MessageSquare className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-base font-display font-semibold text-foreground">Recent Customer Chats</h3>
            </div>
            <button
              type="button"
              onClick={() => onOpenChat('')}
              className="text-xs font-semibold text-primary hover:underline flex items-center gap-0.5 cursor-pointer font-sans"
            >
              <span>View All</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
            {recentChats.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground font-sans">
                No active conversations yet.
              </div>
            ) : (
              recentChats.map((conv) => (
                <div
                  key={conv.id}
                  onClick={() => onOpenChat(conv.contact_id)}
                  className="p-2.5 rounded-xl border border-transparent hover:border-primary/40 hover:bg-muted/30 transition-all cursor-pointer group flex items-start space-x-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-violet/20 text-violet font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    {conv.contact?.name ? conv.contact.name.slice(0, 2).toUpperCase() : 'WA'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-foreground truncate group-hover:text-primary transition-colors">
                        {conv.contact?.name || formatPhoneNumber(conv.contact?.phone_number || '')}
                      </h4>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {conv.last_message_at ? new Date(conv.last_message_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5 font-sans">
                      {conv.last_message_text || 'Active WhatsApp conversation'}
                    </p>
                  </div>
                  {conv.unread_count > 0 && (
                    <span className="w-2 h-2 rounded-full bg-primary mt-2 shrink-0 animate-pulse" />
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Column 2: Recent AI Voice Calls */}
        <div className="glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center space-x-2">
              <div className="w-7 h-7 rounded-lg bg-violet/20 text-violet flex items-center justify-center">
                <PhoneCall className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-base font-display font-semibold text-foreground">Recent Voice Calls</h3>
            </div>
            <button
              type="button"
              onClick={onOpenVoice}
              className="text-xs font-semibold text-violet hover:underline flex items-center gap-0.5 cursor-pointer font-sans"
            >
              <span>Call Center</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
            {recentCalls.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground font-sans">
                No voice calls dispatched yet.
              </div>
            ) : (
              recentCalls.map((call) => {
                const durationFmt = `${Math.floor((call.duration_seconds || 0) / 60)}m ${(call.duration_seconds || 0) % 60}s`;
                return (
                  <div
                    key={call.id}
                    className="p-2.5 rounded-xl border border-border/80 bg-muted/20 hover:border-primary/40 transition-all flex flex-col space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">
                        {call.contact?.name || formatPhoneNumber(call.to_number)}
                      </span>
                      <div className="flex items-center space-x-1.5">
                        <span className={cn(
                          "text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded",
                          call.status === 'completed' ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20" :
                          call.status === 'no-answer' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                          "bg-destructive/10 text-destructive border border-destructive/20"
                        )}>
                          {call.status}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">{durationFmt}</span>
                      </div>
                    </div>

                    {call.summary ? (
                      <p className="text-[11px] text-muted-foreground italic line-clamp-2 font-sans">
                        "{call.summary}"
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground font-sans">Automated qualification call completed</p>
                    )}

                    {call.recording_url && (
                      <div className="pt-1 flex items-center justify-between text-[10px]">
                        <audio 
                          src={call.recording_url} 
                          controls 
                          className="h-6 max-w-full rounded-md opacity-85"
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Column 3: Today's Due Tasks & Follow-ups */}
        <div className="glass-panel rounded-2xl p-5 border border-border bg-card/70 shadow-sm flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center space-x-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center">
                <CalendarClock className="w-3.5 h-3.5" />
              </div>
              <h3 className="text-base font-display font-semibold text-foreground">Today's Due Tasks</h3>
            </div>
            <button
              type="button"
              onClick={onOpenFollowups}
              className="text-xs font-semibold text-amber-400 hover:underline flex items-center gap-0.5 cursor-pointer"
            >
              <span>Follow-ups</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto">
            {todayDueTasks.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground flex flex-col items-center justify-center space-y-1">
                <CheckCircle2 className="w-6 h-6 text-emerald-500/60" />
                <p className="font-semibold text-foreground">All caught up!</p>
                <p className="text-[11px]">No pending follow-ups due today.</p>
              </div>
            ) : (
              todayDueTasks.map((task) => (
                <div
                  key={task.id}
                  className="p-2.5 rounded-xl border border-border/70 bg-card/60 hover:border-amber-500/40 transition-all flex items-start space-x-3 group"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(task.id, task.is_completed)}
                    className="w-4 h-4 rounded border border-border mt-0.5 flex items-center justify-center text-primary-foreground hover:border-primary cursor-pointer transition-colors"
                  >
                    {task.is_completed ? (
                      <div className="w-full h-full bg-primary flex items-center justify-center rounded-sm">
                        <Check className="w-3 h-3 text-primary-foreground" />
                      </div>
                    ) : null}
                  </button>

                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                      {task.title}
                    </h4>
                    {task.lead && (
                      <p 
                        onClick={() => onOpenLead(task.lead!.id)}
                        className="text-[11px] text-muted-foreground hover:underline cursor-pointer flex items-center gap-1 mt-0.5"
                      >
                        <span>Lead: {task.lead.contact?.name || task.lead.title}</span>
                      </p>
                    )}
                  </div>

                  {task.due_date && (
                    <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 shrink-0">
                      {new Date(task.due_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
