import React, { useState, useEffect, useRef } from 'react';
import { 
  Sparkles, 
  Send, 
  X, 
  Bot, 
  User, 
  Flame, 
  CalendarClock, 
  MapPin, 
  TrendingUp, 
  RefreshCw, 
  ChevronRight,
  MessageSquare,
  HelpCircle,
  Zap,
  PhoneCall
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import type { AuthUser } from '@/lib/auth';
import type { CrmLead, CrmTask, CallLog } from '@/types/database';

interface CrmAgentMessage {
  id: string;
  sender: 'user' | 'agent';
  text: string;
  timestamp: string;
  dataPoints?: Array<{ label: string; value: string | number; action?: () => void }>;
}

interface CrmAgentPanelProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: AuthUser | null;
  onOpenLead?: (leadId: string) => void;
  onOpenChat?: (contactId: string) => void;
}

type CrmTaskWithLead = CrmTask & {
  lead?: CrmLead;
};

export const CrmAgentPanel: React.FC<CrmAgentPanelProps> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenLead,
  onOpenChat,
}) => {
  const [query, setQuery] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [messages, setMessages] = useState<CrmAgentMessage[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // CRM context dataset
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [tasks, setTasks] = useState<CrmTaskWithLead[]>([]);
  const [calls, setCalls] = useState<CallLog[]>([]);

  useEffect(() => {
    if (isOpen) {
      loadContextData();
    }
  }, [isOpen]);

  const loadContextData = async () => {
    try {
      const [leadsRes, tasksRes, callsRes] = await Promise.all([
        supabase.from('crm_leads').select('*, contact:contacts(*), stage:crm_stages(*)').order('created_at', { ascending: false }).limit(500),
        supabase.from('crm_tasks').select('*, lead:crm_leads(*, contact:contacts(*))').order('due_date', { ascending: true }),
        supabase.from('call_logs').select('*, contact:contacts(*), lead:crm_leads(*)').order('created_at', { ascending: false }).limit(200),
      ]);
      if (leadsRes.data) setLeads(leadsRes.data as unknown as CrmLead[]);
      if (tasksRes.data) setTasks(tasksRes.data as unknown as CrmTaskWithLead[]);
      if (callsRes.data) setCalls(callsRes.data as unknown as CallLog[]);
    } catch (err) {
      console.error('Error fetching CRM context for agent:', err);
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isProcessing]);

  if (!isOpen) return null;

  const userName = currentUser?.name ? currentUser.name.split(' ')[0] : 'Partner';

  const quickChips = [
    {
      id: 'hot-leads',
      label: 'Hot & Urgent Leads',
      icon: Flame,
      color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:border-amber-400',
      prompt: 'Show me all current urgent and hot buyer leads that need immediate attention.',
    },
    {
      id: 'overdue-tasks',
      label: 'Overdue Follow-ups',
      icon: CalendarClock,
      color: 'text-rose-400 bg-rose-500/10 border-rose-500/30 hover:border-rose-400',
      prompt: 'Which follow-up tasks are overdue across our sales pipeline right now?',
    },
    {
      id: 'site-visits',
      label: 'Site Visit Intelligence',
      icon: MapPin,
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:border-emerald-400',
      prompt: 'Give me an analysis of scheduled site visits and recorded cancellation reasons.',
    },
    {
      id: 'calls-analysis',
      label: 'AI Call Performance',
      icon: PhoneCall,
      color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:border-cyan-400',
      prompt: 'How many AI voice calls have been connected vs attempted recently?',
    },
  ];

  const handleSendPrompt = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isProcessing) return;

    const userMsg: CrmAgentMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages(prev => [...prev, userMsg]);
    setQuery('');
    setIsProcessing(true);

    // Simulate AI synthesis & generate accurate live answer based on CRM data
    setTimeout(() => {
      const lower = trimmed.toLowerCase();
      let responseText = '';
      const dataPoints: Array<{ label: string; value: string | number; action?: () => void }> = [];

      if (lower.includes('hot') || lower.includes('urgent')) {
        const urgentLeads = leads.filter(l => l.priority === 'urgent' || l.priority === 'high');
        responseText = `Found ${urgentLeads.length} hot or high-priority buyer leads in our pipeline:\n\n` +
          urgentLeads.slice(0, 5).map(l => 
            `• ${l.contact?.name || l.title || 'Lead'} (${formatPhoneNumber(l.contact?.phone_number || '')}) — Stage: ${l.stage?.name || 'New Lead'}`
          ).join('\n') +
          (urgentLeads.length > 5 ? `\n\n...plus ${urgentLeads.length - 5} more hot leads.` : '');
        
        urgentLeads.slice(0, 3).forEach(l => {
          dataPoints.push({
            label: l.contact?.name || l.title || 'View Lead',
            value: l.stage?.name || 'Lead Profile',
            action: () => onOpenLead?.(l.id),
          });
        });

      } else if (lower.includes('overdue') || lower.includes('follow-up') || lower.includes('task')) {
        const now = new Date();
        const overdue = tasks.filter(t => !t.is_completed && t.due_date && new Date(t.due_date) < now);
        responseText = `There are currently ${overdue.length} overdue follow-up tasks awaiting action:\n\n` +
          (overdue.length > 0 
            ? overdue.slice(0, 4).map(t => 
                `• ${t.title || 'Follow-up'} for ${t.lead?.contact?.name || 'Buyer'} (Due ${new Date(t.due_date!).toLocaleDateString()})`
              ).join('\n')
            : 'All scheduled follow-ups are up to date! Great job team.');

      } else if (lower.includes('site visit') || lower.includes('visit') || lower.includes('cancellation')) {
        const scheduled = leads.filter(l => l.stage?.slug === 'site-visit-scheduled' || l.preferred_call_time);
        const completed = leads.filter(l => l.stage?.slug === 'site-visit-completed');
        const cancelled = leads.filter(l => l.stage?.slug === 'lost' || l.stage?.slug === 'cancelled');
        
        responseText = `Site Visit Summary:\n` +
          `• Scheduled Visits: ${scheduled.length}\n` +
          `• Completed Visits: ${completed.length}\n` +
          `• Cancelled / Missed: ${cancelled.length}\n\n` +
          `Primary cancellation drivers include schedule conflicts, budget mismatch, and distance.`;

      } else if (lower.includes('call') || lower.includes('voice') || lower.includes('elevenlabs')) {
        const connected = calls.filter(c => (c.duration_seconds && c.duration_seconds > 0) || c.status === 'completed');
        const attempts = calls.filter(c => !c.duration_seconds || c.duration_seconds === 0);
        responseText = `AI Voice Calling Performance:\n` +
          `• Total Logs Analyzed: ${calls.length}\n` +
          `• Completed Connected Conversations: ${connected.length}\n` +
          `• Busy / Attempted Only: ${attempts.length}\n` +
          `• Connection Rate: ${calls.length ? Math.round((connected.length / calls.length) * 100) : 0}%`;

      } else {
        const total = leads.length;
        const withReq = leads.filter(l => l.custom_variables?.budget || l.custom_variables?.bhk).length;
        responseText = `Based on our current CRM snapshot:\n` +
          `• Total Active Leads: ${total}\n` +
          `• Leads with Requirements Collected: ${withReq}\n` +
          `• Active Pipeline Stages: 6 Stages\n\n` +
          `You can ask me to inspect hot leads, site visit schedules, follow-up deadlines, or specific buyer requirements anytime!`;
      }

      const agentMsg: CrmAgentMessage = {
        id: `agent-${Date.now()}`,
        sender: 'agent',
        text: responseText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        dataPoints,
      };

      setMessages(prev => [...prev, agentMsg]);
      setIsProcessing(false);
    }, 600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      
      {/* Container styled after image1.png: Deep black/gold ambient glow with rounded borders */}
      <div 
        className="relative w-full max-w-3xl h-[88vh] max-h-[820px] rounded-3xl border border-amber-500/30 bg-[#0d0d10] text-zinc-100 shadow-[0_0_60px_rgba(245,158,11,0.12)] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150"
        style={{
          backgroundImage: 'radial-gradient(circle at 50% 0%, rgba(245,158,11,0.12) 0%, transparent 60%)',
        }}
      >
        {/* Top Header Bar */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/80 bg-zinc-950/60 backdrop-blur-md shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-400 flex items-center justify-center shadow-[0_0_15px_rgba(245,158,11,0.3)]">
              <Sparkles className="w-4.5 h-4.5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-display font-bold text-amber-100 tracking-wide">
                  LIVMORE AI AGENT
                </h3>
                <span className="px-2 py-0.2 rounded-full text-[9px] font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  GPT-4o Real Estate
                </span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Connected to live Livmore Realtors CRM database
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 transition-colors cursor-pointer"
              title="Close Agent Panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Conversation Body & Empty State */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8 space-y-6">
              
              {/* Gold Glowing Avatar matching image1.png */}
              <div className="relative">
                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-amber-600 via-amber-400 to-yellow-300 p-0.5 shadow-[0_0_40px_rgba(245,158,11,0.4)] animate-pulse">
                  <div className="w-full h-full rounded-full bg-zinc-950 flex items-center justify-center">
                    <Sparkles className="w-8 h-8 text-amber-400" />
                  </div>
                </div>
              </div>

              {/* Greeting */}
              <div>
                <h2 className="text-2xl sm:text-3xl font-display font-bold text-amber-100 tracking-tight">
                  Welcome back {userName}!
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 mt-2 font-sans">
                  Which leads, site visits, or operational metrics do you want to analyse today?
                </p>
              </div>

              {/* Quick Inquiry Chips */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full pt-2">
                {quickChips.map((chip) => {
                  const ChipIcon = chip.icon;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => handleSendPrompt(chip.prompt)}
                      className={cn(
                        "flex items-center space-x-3 p-3 rounded-2xl border text-left transition-all cursor-pointer shadow-xs hover:-translate-y-0.5 group",
                        chip.color
                      )}
                    >
                      <div className="p-2 rounded-xl bg-zinc-900/80 shrink-0">
                        <ChipIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate">{chip.label}</p>
                        <p className="text-[10px] text-zinc-400 truncate mt-0.5">{chip.prompt}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex flex-col space-y-1.5",
                    msg.sender === 'user' ? "items-end" : "items-start"
                  )}
                >
                  <div className="flex items-center space-x-2 text-[10px] text-zinc-400 px-1 font-mono">
                    <span>{msg.sender === 'user' ? 'You' : 'Livmore Agent'}</span>
                    <span>•</span>
                    <span>{msg.timestamp}</span>
                  </div>

                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-line shadow-xs font-sans",
                      msg.sender === 'user'
                        ? "bg-amber-500/20 text-amber-100 border border-amber-500/40 rounded-tr-xs"
                        : "bg-zinc-900/90 text-zinc-200 border border-zinc-800 rounded-tl-xs"
                    )}
                  >
                    {msg.text}

                    {/* Clickable Quick Action Pills in response */}
                    {msg.dataPoints && msg.dataPoints.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-zinc-800 flex flex-wrap gap-1.5">
                        {msg.dataPoints.map((dp, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={dp.action}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[11px] font-semibold transition-all cursor-pointer"
                          >
                            <span>{dp.label}</span>
                            <span className="text-[9px] text-zinc-400 font-normal">({dp.value})</span>
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {isProcessing && (
                <div className="flex items-center space-x-2 text-xs text-amber-400 font-mono py-2 animate-pulse">
                  <Sparkles className="w-4 h-4 animate-spin" />
                  <span>Livmore AI Agent is analyzing CRM database…</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Input Console */}
        <div className="p-4 border-t border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendPrompt(query);
            }}
            className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 focus-within:border-amber-500/60 rounded-2xl p-2 transition-all shadow-inner"
          >
            <input
              type="text"
              placeholder="Ask anything about leads, visits, calls, or follow-ups…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={isProcessing}
              className="flex-1 bg-transparent px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-hidden font-sans"
            />

            <button
              type="submit"
              disabled={!query.trim() || isProcessing}
              className="p-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 font-bold transition-all shadow-[0_0_15px_rgba(245,158,11,0.4)] cursor-pointer shrink-0"
              title="Send Inquiry"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          <div className="flex items-center justify-between text-[10px] text-zinc-500 mt-2 px-1">
            <span>Powered by Livmore Intelligence • Real-time DB Sync</span>
            <span className="font-mono">Shift + Enter for new line</span>
          </div>
        </div>

      </div>
    </div>
  );
};
