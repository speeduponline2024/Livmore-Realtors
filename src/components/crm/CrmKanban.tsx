import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  MessageSquare, 
  ChevronRight, 
  ChevronLeft, 
  Search, 
  Trash2,
  SlidersHorizontal,
  X,
  Calendar,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { getStageColorStyles } from '@/lib/stages';
import { LeadProfileModal } from '@/components/crm/LeadProfileModal';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { useToast } from '@/context/ToastContext';
import type { CrmLead, CrmStage, Contact } from '@/types/database';
import { getStoredUniversalKeys, DEFAULT_UNIVERSAL_VARIABLES } from '@/constants/leadVariables';

interface CrmKanbanProps {
  onOpenChat: (contactId: string) => void;
  highlightContactId?: string | null;
  highlightLeadId?: string | null;
  onOpenTemplateModal?: (contact: Contact) => void;
}

export const CrmKanban: React.FC<CrmKanbanProps> = ({
  onOpenChat,
  highlightContactId,
  highlightLeadId,
  onOpenTemplateModal,
}) => {
  const [stages, setStages] = useState<CrmStage[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [selectedLead, setSelectedLead] = useState<CrmLead | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [activeStageFilter, setActiveStageFilter] = useState<string | null>(null);

  // Horizontal Drag-to-Scroll Refs & State (click & drag anywhere on pipeline to scroll horizontally)
  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingBoard, setIsDraggingBoard] = useState(false);
  const dragStateRef = useRef({
    isDown: false,
    startX: 0,
    scrollLeft: 0,
    hasMoved: false,
    targetEl: null as HTMLDivElement | null,
  });

  const handleMouseDownScroll = (e: React.MouseEvent<HTMLDivElement>, container: HTMLDivElement | null) => {
    if (!container || e.button !== 0) return;
    // Do not hijack clicks on interactive inputs or buttons with explicit actions
    const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    dragStateRef.current = {
      isDown: true,
      startX: e.pageX - container.offsetLeft,
      scrollLeft: container.scrollLeft,
      hasMoved: false,
      targetEl: container,
    };
  };

  const handleMouseMoveScroll = (e: React.MouseEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st.isDown || !st.targetEl) return;
    const x = e.pageX - st.targetEl.offsetLeft;
    const walk = (x - st.startX) * 1.4;
    if (Math.abs(x - st.startX) > 5) {
      if (!st.hasMoved) {
        st.hasMoved = true;
        setIsDraggingBoard(true);
      }
      e.preventDefault();
      st.targetEl.scrollLeft = st.scrollLeft - walk;
    }
  };

  const handleMouseUpOrLeaveScroll = () => {
    if (dragStateRef.current.isDown) {
      dragStateRef.current.isDown = false;
      setIsDraggingBoard(false);
      setTimeout(() => {
        dragStateRef.current.hasMoved = false;
      }, 50);
    }
  };

  const handleBoardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const container = boardScrollRef.current;
    if (!container) return;
    
    // If user is holding Shift or has horizontal scroll wheel, pan horizontally
    if (e.shiftKey) {
      if (e.deltaY !== 0) {
        container.scrollLeft += e.deltaY;
        e.preventDefault();
      }
      return;
    }

    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      return; // native trackpad horizontal scroll works naturally
    }

    // Check if mouse is hovering over any stage column
    const target = e.target as HTMLElement;
    const isOverColumn = Boolean(target.closest('[data-stage-col="true"]') || target.closest('[data-vertical-scroll="true"]'));

    // If mouse is over a column, DO NOT hijack vertical scroll - allow column leads to scroll vertically!
    if (isOverColumn) {
      return;
    }

    // Only if mouse is over empty board background/gaps, scroll horizontally with mouse wheel
    if (e.deltaY !== 0) {
      container.scrollLeft += e.deltaY;
    }
  };

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    leads.forEach((l) => {
      if (l.stage_id) {
        counts[l.stage_id] = (counts[l.stage_id] || 0) + 1;
      }
    });
    return counts;
  }, [leads]);

  // Unread messages map: contactId -> unreadCount
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});

  // Universal Lead variables system across all leads
  const [universalVarKeys, setUniversalVarKeys] = useState<string[]>(getStoredUniversalKeys);
  const [isManageVarsOpen, setIsManageVarsOpen] = useState(false);
  const [newUniversalKeyInput, setNewUniversalKeyInput] = useState('');
  const [varToDelete, setVarToDelete] = useState<string | null>(null);
  const [isDeletingVar, setIsDeletingVar] = useState(false);
  const { success: toastSuccess, error: toastError } = useToast();

  const handleCreateUniversalVariable = () => {
    const cleanKey = newUniversalKeyInput.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!cleanKey || cleanKey === 'first_inquiry') return;

    setUniversalVarKeys(prev => {
      if (prev.includes(cleanKey)) return prev;
      const updated = [...prev, cleanKey];
      try {
        localStorage.setItem('livmore_universal_lead_variables', JSON.stringify(updated));
      } catch (e) {
        // ignore
      }
      return updated;
    });

    setNewUniversalKeyInput('');
  };

  const handleConfirmDeleteUniversalVariable = async () => {
    if (!varToDelete) return;
    const keyToDelete = varToDelete;
    setIsDeletingVar(true);
    try {
      // 1. Remove from universalVarKeys
      const updatedKeys = universalVarKeys.filter(k => k !== keyToDelete);
      setUniversalVarKeys(updatedKeys);
      try {
        localStorage.setItem('livmore_universal_lead_variables', JSON.stringify(updatedKeys));
      } catch (e) {
        // ignore
      }

      // 2. Remove key from custom_variables in database for any lead that has it
      const leadsWithKey = leads.filter(
        l => l.custom_variables && l.custom_variables[keyToDelete] !== undefined
      );

      for (const l of leadsWithKey) {
        const newVars = { ...(l.custom_variables || {}) };
        delete newVars[keyToDelete];
        await supabase
          .from('crm_leads')
          .update({ custom_variables: newVars, updated_at: new Date().toISOString() })
          .eq('id', l.id);
      }

      toastSuccess(`Deleted universal variable "${keyToDelete}".`);
      setVarToDelete(null);
      fetchData();
    } catch (err) {
      console.error('Error deleting universal variable:', err);
      toastError('Failed to delete variable.');
    } finally {
      setIsDeletingVar(false);
    }
  };

  const fetchData = async () => {
    try {
      const [stagesRes, leadsRes, convsRes] = await Promise.all([
        supabase.from('crm_stages').select('*').order('position', { ascending: true }),
        supabase.from('crm_leads').select(`
          *,
          contact:contacts(*),
          stage:crm_stages(*),
          notes:crm_notes(*),
          tasks:crm_tasks(*),
          call_logs:call_logs(*)
        `).order('updated_at', { ascending: false }),
        supabase.from('conversations').select('contact_id, unread_count').gt('unread_count', 0),
      ]);

      if (stagesRes.data) setStages(stagesRes.data);
      if (leadsRes.data) {
        setLeads(leadsRes.data as unknown as CrmLead[]);
        if (highlightLeadId) {
          const matched = leadsRes.data.find(l => l.id === highlightLeadId);
          if (matched) setSelectedLead(matched as unknown as CrmLead);
        } else if (highlightContactId) {
          const matched = leadsRes.data.find(l => l.contact_id === highlightContactId);
          if (matched) setSelectedLead(matched as unknown as CrmLead);
        }
      }
      if (convsRes.data) {
        const map: Record<string, number> = {};
        convsRes.data.forEach((c) => {
          if (c.contact_id && c.unread_count > 0) {
            map[c.contact_id] = c.unread_count;
          }
        });
        setUnreadMap(map);
      }
    } catch (err) {
      console.error('Error fetching CRM data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();

    const leadsChannel = supabase
      .channel('crm_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_notes' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, () => {
        fetchData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, (payload) => {
        if (payload.eventType === 'DELETE') {
          const oldRec = payload.old as { contact_id?: string };
          if (oldRec?.contact_id) {
            setUnreadMap(prev => {
              const next = { ...prev };
              delete next[oldRec.contact_id!];
              return next;
            });
          }
        } else {
          const newRec = payload.new as { contact_id?: string; unread_count?: number };
          if (newRec?.contact_id) {
            setUnreadMap(prev => {
              const next = { ...prev };
              if (newRec.unread_count && newRec.unread_count > 0) {
                next[newRec.contact_id!] = newRec.unread_count;
              } else {
                delete next[newRec.contact_id!];
              }
              return next;
            });
          }
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const msg = payload.new as { contact_id?: string; direction?: string };
        if (msg && msg.direction === 'inbound' && msg.contact_id) {
          setUnreadMap(prev => ({
            ...prev,
            [msg.contact_id!]: (prev[msg.contact_id!] || 0) + 1,
          }));
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(leadsChannel);
    };
  }, [highlightContactId, highlightLeadId]);

  // Automatically learn universal variable keys strictly from incoming lead data across the CRM
  useEffect(() => {
    const setOfKeys = new Set<string>([...DEFAULT_UNIVERSAL_VARIABLES, ...universalVarKeys]);

    // Collect ONLY variables that actually exist in the database from AI agent / webhook pushes
    leads.forEach(lead => {
      if (lead.custom_variables && typeof lead.custom_variables === 'object') {
        Object.keys(lead.custom_variables).forEach(k => {
          if (k !== 'first_inquiry' && k.trim()) {
            setOfKeys.add(k.trim().toLowerCase());
          }
        });
      }
    });

    const merged = Array.from(setOfKeys);
    if (merged.length !== universalVarKeys.length || merged.some((k, i) => k !== universalVarKeys[i])) {
      setUniversalVarKeys(merged);
      try {
        localStorage.setItem('livmore_universal_lead_variables', JSON.stringify(merged));
      } catch (e) {
        // ignore
      }
    }
  }, [leads]);

  // Move lead to another stage
  const handleMoveStage = async (leadId: string, newStageId: string) => {
    try {
      setLeads(prev =>
        prev.map(l => (l.id === leadId ? { ...l, stage_id: newStageId } : l))
      );

      if (selectedLead && selectedLead.id === leadId) {
        setSelectedLead(prev => prev ? { ...prev, stage_id: newStageId } : null);
      }

      await supabase
        .from('crm_leads')
        .update({ stage_id: newStageId, updated_at: new Date().toISOString() })
        .eq('id', leadId);
    } catch (err) {
      console.error('Error moving stage:', err);
      fetchData();
    }
  };

  // Open lead profile card & clear unread messages to stop glowing
  const handleCardClick = (lead: CrmLead) => {
    if (dragStateRef.current.hasMoved) return;
    setSelectedLead(lead);
    if (lead.contact_id && unreadMap[lead.contact_id]) {
      setUnreadMap(prev => {
        const next = { ...prev };
        delete next[lead.contact_id!];
        return next;
      });
      supabase
        .from('conversations')
        .update({ unread_count: 0 })
        .eq('contact_id', lead.contact_id)
        .then();
    }
  };

  const filteredLeads = leads.filter(l => {
    const title = l.title || '';
    const phone = l.contact?.phone_number || '';
    const name = l.contact?.name || '';
    return title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      phone.includes(searchQuery) ||
      name.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="h-full w-full flex flex-col bg-background text-foreground overflow-hidden">
      
      {/* Signature Ambient Glow Header */}
      <div className="ambient-glow enter-fade px-6 pt-5 pb-2 shrink-0">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary font-sans">LEAD PIPELINE</p>
            <h1 className="mt-1 text-2xl md:text-3xl font-display font-semibold tracking-tight text-foreground">CRM Board</h1>
            <p className="mt-1 text-xs text-muted-foreground font-sans">Manage and move buyers through the Livmore Realtors sales pipeline.</p>
          </div>
          <div className="rounded-xl border border-border bg-card/60 px-3.5 py-1.5 text-xs text-muted-foreground tabular-nums shadow-xs font-sans">
            {filteredLeads.length} of {leads.length} leads
          </div>
        </div>
      </div>

      {/* Action Bar & Stage Chips */}
      <div className="px-6 py-2.5 border-b border-border bg-card/40 flex items-center justify-between gap-4 shrink-0 backdrop-blur-md">
        <div className="flex items-center space-x-3 shrink-0">
          <div className="relative w-64 lg:w-72">
            <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="text"
              id="crm_search_query_filter"
              name="crm_search_query_filter"
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
              aria-autocomplete="none"
              placeholder="Search leads by name, phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8.5 pr-8 py-2 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 p-0.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                title="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsManageVarsOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 bg-card/70 hover:bg-accent border border-border hover:border-primary/40 text-foreground rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer shrink-0"
            title="Manage CRM Universal Lead Variables"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
            <span>Universal Variables</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/20 text-primary border border-primary/30">
              {universalVarKeys.length}
            </span>
          </button>
        </div>

        {/* Stage-wise Distribution Cards / Chips */}
        <div
          ref={chipsScrollRef}
          onMouseDown={(e) => handleMouseDownScroll(e, chipsScrollRef.current)}
          onMouseMove={handleMouseMoveScroll}
          onMouseUp={handleMouseUpOrLeaveScroll}
          onMouseLeave={handleMouseUpOrLeaveScroll}
          onWheel={(e) => {
            if (chipsScrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              chipsScrollRef.current.scrollLeft += e.deltaY;
            }
          }}
          className="flex-1 flex items-center justify-start gap-1.5 overflow-x-auto no-scrollbar py-0.5 min-w-0 cursor-grab active:cursor-grabbing select-none"
        >
          {/* All Leads Chip */}
          <button
            type="button"
            onClick={() => {
              if (dragStateRef.current.hasMoved) return;
              setActiveStageFilter(null);
            }}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all shrink-0 cursor-pointer shadow-xs",
              activeStageFilter === null
                ? "bg-primary text-primary-foreground font-semibold border-primary shadow-sm"
                : "bg-card/60 text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
            )}
            title="Show all leads"
          >
            <span>All Leads</span>
            <span
              className={cn(
                "px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums",
                activeStageFilter === null
                  ? "bg-primary-foreground text-primary"
                  : "bg-muted text-muted-foreground border border-border"
              )}
            >
              {leads.length}
            </span>
          </button>

          {/* Dynamic Stage Chips */}
          {stages.map((stage) => {
            const count = stageCounts[stage.id] || 0;
            const stageStyle = getStageColorStyles(stage.slug, stage.color);
            const isSelected = activeStageFilter === stage.id;

            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => {
                  if (dragStateRef.current.hasMoved) return;
                  const newFilter = isSelected ? null : stage.id;
                  setActiveStageFilter(newFilter);
                  const colElem = document.getElementById(`stage-col-${stage.id}`);
                  if (colElem) {
                    colElem.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                  }
                }}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all shrink-0 cursor-pointer shadow-xs",
                  isSelected
                    ? "bg-primary/20 text-primary border-primary font-semibold ring-1 ring-primary"
                    : "bg-card/60 text-muted-foreground border-border hover:border-primary/50 hover:text-foreground"
                )}
                title={stage.description ? `${stage.name} — ${stage.description}` : `Filter by ${stage.name}`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0 shadow-2xs"
                  style={{ backgroundColor: stageStyle.dot }}
                />
                <span className="truncate max-w-[140px]">{stage.name}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-muted text-muted-foreground border border-border tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Kanban Pipeline Columns across full width (Click & Drag or Mouse Wheel anywhere to scroll horizontally) */}
      <div
        ref={boardScrollRef}
        onMouseDown={(e) => handleMouseDownScroll(e, boardScrollRef.current)}
        onMouseMove={handleMouseMoveScroll}
        onMouseUp={handleMouseUpOrLeaveScroll}
        onMouseLeave={handleMouseUpOrLeaveScroll}
        onWheel={handleBoardWheel}
        className={cn(
          "flex-1 overflow-x-auto p-6 select-none",
          isDraggingBoard ? "cursor-grabbing" : "cursor-grab"
        )}
      >
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-slate-400 text-sm">
            Loading CRM pipeline...
          </div>
        ) : (
          <div className="flex space-x-5 h-full min-w-max pb-2">
            {stages.map((stage, stageIndex) => {
              const stageLeads = filteredLeads.filter(l => l.stage_id === stage.id);
              const stageStyle = getStageColorStyles(stage.slug, stage.color);
              const isHighlighted = activeStageFilter === stage.id;
              const isDimmed = activeStageFilter !== null && !isHighlighted;

              return (
                <div
                  key={stage.id}
                  id={`stage-col-${stage.id}`}
                  data-stage-col="true"
                  className={cn(
                    "w-80 flex flex-col glass-panel rounded-2xl p-3 transition-all shrink-0",
                    isHighlighted && "ring-2 ring-primary",
                    isDimmed && "opacity-45 hover:opacity-100"
                  )}
                >
                  {/* Stage Header */}
                  <div className="px-2 py-1.5 mb-2 group/header">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                          style={{ backgroundColor: stageStyle.dot }}
                        />
                        <h3 className="text-sm font-display font-semibold text-foreground tracking-tight truncate" title={stage.name}>
                          {stage.name}
                        </h3>
                      </div>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums border border-border shrink-0 ml-1.5 font-sans">
                        {stageLeads.length}
                      </span>
                    </div>
                    {stage.description && (
                      <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2 leading-relaxed" title={stage.description}>
                        {stage.description}
                      </p>
                    )}
                  </div>

                  {/* Cards Container */}
                  <div
                    data-vertical-scroll="true"
                    onWheel={(e) => e.stopPropagation()}
                    className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden space-y-3 px-1 pt-1.5 pb-2"
                  >
                    {stageLeads.map((lead) => {
                      const contact = lead.contact;
                      const unreadCount = contact?.id ? (unreadMap[contact.id] || 0) : 0;
                      const hasUnread = unreadCount > 0;

                      return (
                        <div
                          key={lead.id}
                          onClick={() => handleCardClick(lead)}
                          style={{
                            borderLeftColor: stageStyle.dot,
                            borderLeftWidth: '3.5px',
                          }}
                          className={cn(
                            "group cursor-pointer rounded-2xl border border-border bg-card/70 p-3.5 shadow-xs backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-primary/50 relative",
                            selectedLead?.id === lead.id && "ring-2 ring-primary border-primary",
                            hasUnread && "ring-2 ring-primary/60 border-primary shadow-md shadow-primary/10 animate-pulse"
                          )}
                        >
                          {/* Title & Priority Header */}
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-medium text-foreground line-clamp-1 flex-1" title={contact?.name || lead.title}>
                              {contact?.name || lead.title}
                            </h4>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {hasUnread && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (lead.contact_id) onOpenChat(lead.contact_id);
                                  }}
                                  className="flex items-center gap-1 bg-primary text-primary-foreground text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow-2xs transition-all cursor-pointer"
                                  title={`${unreadCount} unread WhatsApp message(s). Click to reply.`}
                                >
                                  <MessageSquare className="w-2.5 h-2.5" />
                                  <span>{unreadCount}</span>
                                </button>
                              )}
                              <span
                                className={cn(
                                  "text-[10px] font-medium capitalize px-2 py-0.5 rounded-full",
                                  lead.priority === 'urgent' ? "border border-destructive/40 bg-destructive/10 text-destructive" :
                                  lead.priority === 'high' ? "border border-warning/40 bg-warning/10 text-warning" :
                                  "border border-border bg-muted/60 text-muted-foreground"
                                )}
                              >
                                {lead.priority}
                              </span>
                            </div>
                          </div>

                          {/* Phone Number */}
                          <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1 font-normal">
                            {formatPhoneNumber(contact?.phone_number || '')}
                          </p>

                          {/* Preferred Call Time Badge if set */}
                          {lead.preferred_call_time && (
                            <div className="flex items-center space-x-1.5 mt-2 text-[10px] font-medium text-accent-foreground bg-accent border border-primary/25 px-2 py-0.5 rounded-lg w-fit shadow-2xs">
                              <Calendar className="w-3 h-3 text-primary shrink-0" />
                              <span>
                                {new Date(lead.preferred_call_time).toLocaleString([], {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                              {lead.call_status === 'pending' && new Date(lead.preferred_call_time) <= new Date() && (
                                <span className="text-[9px] bg-primary text-primary-foreground px-1 rounded-sm font-bold animate-pulse">Due</span>
                              )}
                            </div>
                          )}

                          {/* Footer Details & Stage Controls */}
                          <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-border text-[11px] text-muted-foreground">
                            <div className="flex items-center space-x-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (lead.contact_id) onOpenChat(lead.contact_id);
                                }}
                                className="text-primary hover:underline flex items-center space-x-1 font-medium"
                                title="Chat on WhatsApp"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                <span>Chat</span>
                              </button>
                              <span>•</span>
                              <span>{lead.notes?.length || 0} notes</span>
                            </div>

                            {/* Move stage buttons */}
                            <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                              {stageIndex > 0 && (
                                <button
                                  onClick={() => handleMoveStage(lead.id, stages[stageIndex - 1].id)}
                                  className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                                  title={`Move to ${stages[stageIndex - 1].name}`}
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {stageIndex < stages.length - 1 && (
                                <button
                                  onClick={() => handleMoveStage(lead.id, stages[stageIndex + 1].id)}
                                  className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                                  title={`Move to ${stages[stageIndex + 1].name}`}
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                        </div>
                      );
                    })}
                  </div>

                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* LEAD PROFILE MODAL */}
      {selectedLead && (
        <LeadProfileModal
          lead={selectedLead}
          onClose={() => setSelectedLead(null)}
          onUpdate={fetchData}
          onOpenTemplateModal={onOpenTemplateModal}
          stages={stages}
          universalVarKeys={universalVarKeys}
        />
      )}

      {/* MANAGE UNIVERSAL VARIABLES MODAL */}
      {isManageVarsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-card text-foreground rounded-2xl shadow-2xl border border-border w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150 max-h-[85vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card/80">
              <div>
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-primary" />
                  <span>Universal Lead Variables</span>
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Variables defined here or received via Webhook/API automatically apply to all leads in the CRM.
                </p>
              </div>
              <button
                onClick={() => setIsManageVarsOpen(false)}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5">
              {/* Create Variable Section */}
              <div className="p-4 bg-primary/10 border border-primary/20 rounded-xl space-y-2.5">
                <label className="text-xs font-bold text-foreground block">
                  + Create New Universal Variable
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="e.g. possession_timeline, floor_type"
                    value={newUniversalKeyInput}
                    onChange={(e) => setNewUniversalKeyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCreateUniversalVariable();
                      }
                    }}
                    className="flex-1 px-3 py-2 bg-background/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 font-mono transition-colors"
                  />
                  <button
                    type="button"
                    onClick={handleCreateUniversalVariable}
                    disabled={!newUniversalKeyInput.trim()}
                    className="px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer shrink-0"
                  >
                    Create
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  This variable will be added across all leads in the CRM with an empty value.
                </p>
              </div>

              {/* Existing Universal Variables List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between pb-1 border-b border-border">
                  <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Active Universal Variables ({universalVarKeys.length})
                  </span>
                </div>

                {universalVarKeys.length === 0 ? (
                  <div className="py-8 text-center border border-dashed border-border rounded-xl bg-muted/20 p-4">
                    <SlidersHorizontal className="w-6 h-6 text-muted-foreground/50 mx-auto mb-1.5" />
                    <p className="text-xs font-semibold text-foreground">No universal variables yet</p>
                    <p className="text-[11px] text-muted-foreground mt-1 max-w-[280px] mx-auto">
                      Create a variable above or send variables via your AI agent / inbound webhook to automatically register them.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {universalVarKeys.map((key) => {
                      const formattedLabel = key
                        .replace(/_/g, ' ')
                        .replace(/\b\w/g, char => char.toUpperCase());

                      // Count how many leads have this variable populated
                      const leadsCountWithVal = leads.filter(
                        l => l.custom_variables && l.custom_variables[key] !== undefined && String(l.custom_variables[key]).trim() !== ''
                      ).length;

                      return (
                        <div
                          key={key}
                          className="px-3 py-2 bg-muted/30 border border-border rounded-xl hover:border-primary/40 transition-all flex items-center justify-between gap-3 shadow-2xs"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-foreground text-xs truncate">
                                {formattedLabel}
                              </span>
                              <span className="text-[10px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.2 rounded border border-border">
                                {key}
                              </span>
                            </div>
                            <span className="text-[11px] text-muted-foreground font-medium mt-0.5 block">
                              Populated in {leadsCountWithVal} of {leads.length} leads
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setVarToDelete(key)}
                            disabled={isDeletingVar}
                            className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors cursor-pointer shrink-0"
                            title={`Delete "${key}" from all leads`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-border bg-card/80 flex items-center justify-end">
              <button
                onClick={() => setIsManageVarsOpen(false)}
                className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Universal Variable Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(varToDelete)}
        title="Delete Universal Variable"
        message={`Are you sure you want to delete the universal variable "${varToDelete}"?\n\nThis will permanently delete this variable from all leads across the CRM.`}
        confirmText="Delete Variable"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeletingVar}
        onConfirm={handleConfirmDeleteUniversalVariable}
        onCancel={() => setVarToDelete(null)}
      />

    </div>
  );
};
