import { useState, useEffect, useMemo, useRef } from 'react';
import { 
  MessageSquare, 
  ChevronRight, 
  ChevronLeft, 
  ChevronUp, 
  ChevronDown, 
  Search, 
  Trash2, 
  SlidersHorizontal, 
  ArrowUpDown, 
  GripVertical, 
  X, 
  Calendar, 
  Sparkles, 
  Download, 
  Upload, 
  Archive, 
  ArchiveRestore, 
  ArrowRightLeft, 
  RefreshCw,
  LayoutGrid,
  List,
  Eye,
  FileText,
  CheckSquare,
  PhoneCall,
} from 'lucide-react';
import { supabase, getAutomationApiUrl, callAutomationApi } from '@/lib/supabase';
import { cn, formatPhoneNumber, formatFullDateTime, formatConversationTimestamp } from '@/lib/utils';
import { getStageColorStyles } from '@/lib/stages';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { LeadProfileModal } from '@/components/crm/LeadProfileModal';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { ExportLeadsModal } from '@/components/crm/ExportLeadsModal';
import { LeadUploadModal } from '@/components/crm/LeadUploadModal';
import { useToast } from '@/context/ToastContext';
import { canDeleteRecords, canEditRecords, type AuthUser } from '@/lib/auth';
import type { CrmLead, CrmStage, Contact } from '@/types/database';
import { getStoredUniversalKeys, DEFAULT_UNIVERSAL_VARIABLES } from '@/constants/leadVariables';

export type LeadDateFilter = 'all' | 'today' | 'yesterday' | '2d' | '3d' | '6d' | '7d' | '14d' | '30d';

export const LEAD_DATE_FILTER_OPTIONS: { label: string; value: LeadDateFilter; description?: string }[] = [
  { label: 'All Dates', value: 'all', description: 'Show leads across all time' },
  { label: 'Today', value: 'today', description: 'Created or updated today' },
  { label: 'Yesterday', value: 'yesterday', description: 'Created or updated yesterday' },
  { label: 'Last 2 Days', value: '2d', description: 'Past 48 hours' },
  { label: 'Last 3 Days', value: '3d', description: 'Past 3 days' },
  { label: 'Last 6 Days', value: '6d', description: 'Past 6 days' },
  { label: 'Last 7 Days (1 Week)', value: '7d', description: 'Past 7 days' },
  { label: 'Last 14 Days', value: '14d', description: 'Past 2 weeks' },
  { label: 'Last 30 Days', value: '30d', description: 'Past 30 days' },
];

export function matchesLeadDateFilter(lead: CrmLead, filter: LeadDateFilter): boolean {
  if (filter === 'all') return true;

  const timestamps: number[] = [];
  if (lead.created_at) {
    const t = new Date(lead.created_at).getTime();
    if (!isNaN(t)) timestamps.push(t);
  }
  if (lead.updated_at) {
    const t = new Date(lead.updated_at).getTime();
    if (!isNaN(t)) timestamps.push(t);
  }

  if (timestamps.length === 0) return false;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const endOfYesterday = startOfToday - 1;

  if (filter === 'today') {
    return timestamps.some(t => t >= startOfToday && t <= endOfToday);
  }
  if (filter === 'yesterday') {
    return timestamps.some(t => t >= startOfYesterday && t <= endOfYesterday);
  }

  const daysMap: Record<string, number> = {
    '2d': 2,
    '3d': 3,
    '6d': 6,
    '7d': 7,
    '14d': 14,
    '30d': 30,
  };

  const days = daysMap[filter];
  if (days) {
    const cutoff = endOfToday - days * 24 * 60 * 60 * 1000;
    return timestamps.some(t => t >= cutoff && t <= endOfToday);
  }

  return true;
}

interface CrmKanbanProps {
  onOpenChat: (contactId: string) => void;
  highlightContactId?: string | null;
  highlightLeadId?: string | null;
  onOpenTemplateModal?: (contact: Contact) => void;
  currentUser?: AuthUser | null;
}

export const CrmKanban: React.FC<CrmKanbanProps> = ({
  onOpenChat,
  highlightContactId,
  highlightLeadId,
  onOpenTemplateModal,
  currentUser,
}) => {
  const [stages, setStages] = useState<CrmStage[]>([]);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [selectedLead, setSelectedLead] = useState<CrmLead | null>(null);
  const [leadToDelete, setLeadToDelete] = useState<CrmLead | null>(null);
  const [isDeletingLead, setIsDeletingLead] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [activeStageFilter, setActiveStageFilter] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<LeadDateFilter>('all');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');

  // Lead Card Drag & Drop State
  const [draggedLead, setDraggedLead] = useState<CrmLead | null>(null);
  const [dragOverStageId, setDragOverStageId] = useState<string | null>(null);
  const justDraggedCardRef = useRef(false);

  // Stage Column Drag & Drop Reordering State
  const [draggedStage, setDraggedStage] = useState<CrmStage | null>(null);
  const [draggedStageIndex, setDraggedStageIndex] = useState<number | null>(null);
  const [dragOverStageIndex, setDragOverStageIndex] = useState<number | null>(null);
  const [isReorderStagesModalOpen, setIsReorderStagesModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [leadToArchive, setLeadToArchive] = useState<CrmLead | null>(null);
  const [activeMoveStageMenuLeadId, setActiveMoveStageMenuLeadId] = useState<string | null>(null);
  const [dragOverLeadId, setDragOverLeadId] = useState<string | null>(null);
  const [draggedModalStageIndex, setDraggedModalStageIndex] = useState<number | null>(null);
  const [dragOverModalStageIndex, setDragOverModalStageIndex] = useState<number | null>(null);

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
    const target = e.target as HTMLElement;

    // Do not hijack clicks or drags on interactive inputs, buttons, or draggable items (leads & stage headers)
    if (
      target.closest('[draggable="true"]') ||
      target.closest('[data-draggable="true"]') ||
      target.closest('[data-drag-handle="true"]') ||
      target.closest('button') ||
      target.closest('input') ||
      target.closest('textarea') ||
      target.closest('select') ||
      target.closest('a')
    ) {
      return;
    }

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

  const archivedCount = useMemo(() => {
    return leads.filter(l => Boolean(l.is_archived)).length;
  }, [leads]);

  const activeLeads = useMemo(() => {
    return leads.filter(l => showArchived ? Boolean(l.is_archived) : !l.is_archived);
  }, [leads, showArchived]);

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    activeLeads.forEach((l) => {
      if (l.stage_id) {
        counts[l.stage_id] = (counts[l.stage_id] || 0) + 1;
      }
    });
    return counts;
  }, [activeLeads]);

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
          notes:crm_notes(id),
          tasks:crm_tasks(id),
          call_logs:call_logs(id)
        `).order('position', { ascending: true }).order('updated_at', { ascending: false }),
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

    // 5-second debounce batches bursts of rapid database updates into a single query to reduce egress
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const debouncedFetchData = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchData();
      }, 5000);
    };

    const leadsChannel = supabase
      .channel('crm_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, debouncedFetchData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_notes' }, debouncedFetchData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, debouncedFetchData)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, debouncedFetchData)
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
      if (debounceTimer) clearTimeout(debounceTimer);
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

  // Move lead to another stage (with optimistic update and user toast)
  const handleMoveStage = async (leadId: string, newStageId: string) => {
    const targetStage = stages.find(s => s.id === newStageId);
    const targetLead = leads.find(l => l.id === leadId);

    if (!targetLead || targetLead.stage_id === newStageId) return;

    try {
      setLeads(prev =>
        prev.map(l => (l.id === leadId ? { ...l, stage_id: newStageId } : l))
      );

      if (selectedLead && selectedLead.id === leadId) {
        setSelectedLead(prev => prev ? { ...prev, stage_id: newStageId } : null);
      }

      if (targetStage) {
        const leadName = targetLead.contact?.name || targetLead.title || 'Lead';
        toastSuccess(`Moved "${leadName}" to ${targetStage.name}`);
      }

      await supabase
        .from('crm_leads')
        .update({ stage_id: newStageId, updated_at: new Date().toISOString() })
        .eq('id', leadId);
    } catch (err) {
      console.error('Error moving stage:', err);
      toastError('Failed to move lead to new stage.');
      fetchData();
    }
  };

  // Rearrange pipeline stages order and persist to crm_stages
  const handleReorderStages = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= stages.length ||
      toIndex >= stages.length
    ) {
      return;
    }

    const reordered = [...stages];
    const [movedStage] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, movedStage);

    // Optimistic UI update
    setStages(reordered);
    toastSuccess(`Moved stage "${movedStage.name}" to position ${toIndex + 1}`);

    try {
      // Update each stage position in Supabase
      const updates = reordered.map((stage, idx) =>
        supabase
          .from('crm_stages')
          .update({ position: idx })
          .eq('id', stage.id)
      );
      await Promise.all(updates);
    } catch (err) {
      console.error('Failed to update stage positions in database:', err);
      toastError('Failed to save stage order.');
      fetchData();
    }
  };

  // Lead Card Drag & Drop Handlers
  const handleLeadDragStart = (e: React.DragEvent, lead: CrmLead) => {
    setDraggedLead(lead);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/json', JSON.stringify({
      type: 'lead',
      leadId: lead.id,
      fromStageId: lead.stage_id,
    }));
    e.dataTransfer.setData('text/plain', lead.id);
  };

  const handleLeadDragEnd = () => {
    setDraggedLead(null);
    setDragOverStageId(null);
    justDraggedCardRef.current = true;
    setTimeout(() => {
      justDraggedCardRef.current = false;
    }, 200);
  };

  // Stage Column Drag & Drop Reorder Handlers
  const handleStageDragStart = (e: React.DragEvent, stage: CrmStage, index: number) => {
    setDraggedStage(stage);
    setDraggedStageIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/json', JSON.stringify({
      type: 'stage',
      stageId: stage.id,
      fromIndex: index,
    }));
  };

  const handleStageDragEnd = () => {
    setDraggedStage(null);
    setDraggedStageIndex(null);
    setDragOverStageIndex(null);
  };

  const handleStageDragEnter = (e: React.DragEvent, stageId: string, stageIndex: number) => {
    e.preventDefault();
    if (draggedStageIndex !== null) {
      if (dragOverStageIndex !== stageIndex) {
        setDragOverStageIndex(stageIndex);
      }
    } else if (draggedLead) {
      if (dragOverStageId !== stageId) {
        setDragOverStageId(stageId);
      }
    }
  };

  const handleStageDragOver = (e: React.DragEvent, stageId: string, stageIndex: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (draggedStageIndex !== null) {
      if (dragOverStageIndex !== stageIndex) {
        setDragOverStageIndex(stageIndex);
      }
    } else if (draggedLead) {
      if (dragOverStageId !== stageId) {
        setDragOverStageId(stageId);
      }
    }
  };

  const handleStageDragLeave = (e: React.DragEvent, stageId: string) => {
    const relatedTarget = e.relatedTarget as HTMLElement;
    const currentColumn = e.currentTarget as HTMLElement;
    if (!currentColumn.contains(relatedTarget)) {
      if (dragOverStageId === stageId) {
        setDragOverStageId(null);
      }
    }
  };

  const handleStageDrop = async (e: React.DragEvent, targetStageId: string, targetStageIndex: number) => {
    e.preventDefault();
    e.stopPropagation();

    try {
      const rawData = e.dataTransfer.getData('application/json');
      const data = rawData ? JSON.parse(rawData) : null;

      if (data?.type === 'lead') {
        const { leadId, fromStageId } = data;
        if (fromStageId !== targetStageId) {
          await handleMoveStage(leadId, targetStageId);
        }
      } else if (data?.type === 'stage') {
        const { fromIndex } = data;
        if (typeof fromIndex === 'number' && fromIndex !== targetStageIndex) {
          await handleReorderStages(fromIndex, targetStageIndex);
        }
      } else if (draggedLead) {
        if (draggedLead.stage_id !== targetStageId) {
          await handleMoveStage(draggedLead.id, targetStageId);
        }
      } else if (draggedStageIndex !== null && draggedStageIndex !== targetStageIndex) {
        await handleReorderStages(draggedStageIndex, targetStageIndex);
      }
    } catch (err) {
      console.error('Error handling drop on stage:', err);
      if (draggedLead && draggedLead.stage_id !== targetStageId) {
        await handleMoveStage(draggedLead.id, targetStageId);
      }
    } finally {
      setDraggedLead(null);
      setDragOverStageId(null);
      setDraggedStage(null);
      setDraggedStageIndex(null);
      setDragOverStageIndex(null);
      setDragOverLeadId(null);
    }
  };

  const handleLeadCardDragOver = (e: React.DragEvent, targetLead: CrmLead) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (draggedLead && draggedLead.id !== targetLead.id) {
      setDragOverLeadId(targetLead.id);
    }
  };

  const handleLeadCardDragLeave = (e: React.DragEvent, targetLead: CrmLead) => {
    const relatedTarget = e.relatedTarget as HTMLElement;
    const cardElem = e.currentTarget as HTMLElement;
    if (!cardElem.contains(relatedTarget)) {
      if (dragOverLeadId === targetLead.id) {
        setDragOverLeadId(null);
      }
    }
  };

  const handleLeadCardDrop = async (e: React.DragEvent, targetLead: CrmLead, targetStageId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverLeadId(null);

    const rawData = e.dataTransfer.getData('application/json');
    let sourceLeadId = draggedLead?.id;
    let sourceStageId = draggedLead?.stage_id;
    if (rawData) {
      try {
        const parsed = JSON.parse(rawData);
        if (parsed.type === 'lead') {
          sourceLeadId = parsed.leadId;
          sourceStageId = parsed.fromStageId;
        }
      } catch (err) {
        // ignore
      }
    }

    if (!sourceLeadId || sourceLeadId === targetLead.id) {
      return;
    }

    const previousLeads = [...leads];

    if (sourceStageId === targetStageId) {
      // Reorder WITHIN stage
      const stageLeadList = leads
        .filter(l => l.stage_id === targetStageId && (showArchived ? l.is_archived : !l.is_archived))
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      const fromIndex = stageLeadList.findIndex(l => l.id === sourceLeadId);
      const toIndex = stageLeadList.findIndex(l => l.id === targetLead.id);

      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;

      const reordered = [...stageLeadList];
      const [movedLead] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, movedLead);

      const updatedWithPos = reordered.map((l, idx) => ({ ...l, position: idx }));

      setLeads(prev => {
        const others = prev.filter(l => l.stage_id !== targetStageId || (showArchived ? !l.is_archived : l.is_archived));
        return [...others, ...updatedWithPos];
      });

      try {
        const updates = updatedWithPos.map(l =>
          supabase
            .from('crm_leads')
            .update({ position: l.position, updated_at: new Date().toISOString() })
            .eq('id', l.id)
        );
        await Promise.all(updates);
        toastSuccess('Lead card position updated');
      } catch (err) {
        console.error('Failed to update lead order:', err);
        toastError('Failed to save card position. Restoring original order.');
        setLeads(previousLeads);
      }
    } else {
      // Move CROSS-STAGE to this specific position
      const targetStageLeads = leads
        .filter(l => l.stage_id === targetStageId && !l.is_archived)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

      const targetIndex = targetStageLeads.findIndex(l => l.id === targetLead.id);
      const sourceLead = leads.find(l => l.id === sourceLeadId);
      if (!sourceLead) return;

      const updatedLead = { ...sourceLead, stage_id: targetStageId };
      const reordered = [...targetStageLeads];
      const insertAt = targetIndex >= 0 ? targetIndex : reordered.length;
      reordered.splice(insertAt, 0, updatedLead);

      const updatedWithPos = reordered.map((l, idx) => ({ ...l, position: idx }));

      setLeads(prev => {
        const filtered = prev.filter(l => l.id !== sourceLeadId && l.stage_id !== targetStageId);
        return [...filtered, ...updatedWithPos];
      });

      try {
        await supabase
          .from('crm_leads')
          .update({
            stage_id: targetStageId,
            position: insertAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', sourceLeadId);

        const targetStage = stages.find(s => s.id === targetStageId);
        toastSuccess(`Moved to ${targetStage?.name || 'stage'}`);
      } catch (err) {
        console.error('Failed to move lead across stages:', err);
        toastError('Failed to move lead. Restoring previous position.');
        setLeads(previousLeads);
      }
    }
  };

  const handleArchiveLead = async (lead: CrmLead) => {
    const previousLeads = [...leads];
    setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, is_archived: true } : l));
    try {
      await supabase
        .from('crm_leads')
        .update({ is_archived: true, updated_at: new Date().toISOString() })
        .eq('id', lead.id);
      toastSuccess(`Lead "${lead.contact?.name || lead.title}" archived. You can view or restore it from Archived Leads.`);
      if (selectedLead?.id === lead.id) setSelectedLead(null);
      setLeadToArchive(null);
    } catch (err) {
      console.error('Failed to archive lead:', err);
      toastError('Failed to archive lead.');
      setLeads(previousLeads);
    }
  };

  const handleRestoreLead = async (lead: CrmLead) => {
    const previousLeads = [...leads];
    setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, is_archived: false } : l));
    try {
      await supabase
        .from('crm_leads')
        .update({ is_archived: false, updated_at: new Date().toISOString() })
        .eq('id', lead.id);
      toastSuccess(`Lead "${lead.contact?.name || lead.title}" restored to active pipeline.`);
    } catch (err) {
      console.error('Failed to restore lead:', err);
      toastError('Failed to restore lead.');
      setLeads(previousLeads);
    }
  };

  // Permanently delete a junk lead and all its associated data
  const handleConfirmDeleteLead = async () => {
    if (!leadToDelete) return;
    setIsDeletingLead(true);
    try {
      const contactId = leadToDelete.contact_id || leadToDelete.contact?.id;
      const phone = leadToDelete.contact?.phone_number;

      const result = await callAutomationApi({
        action: 'delete_lead',
        lead_id: leadToDelete.id,
        contact_id: contactId,
        phone_number: phone,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to delete lead from database');
      }

      toastSuccess('Junk lead and all related call & chat records permanently deleted.');
      if (selectedLead?.id === leadToDelete.id) {
        setSelectedLead(null);
      }
      setLeads(prev => prev.filter(l => l.id !== leadToDelete.id));
      setLeadToDelete(null);
      fetchData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error deleting lead';
      toastError(`Deletion failed: ${msg}`);
    } finally {
      setIsDeletingLead(false);
    }
  };

  // Open lead profile card & clear unread messages to stop glowing
  const handleCardClick = (lead: CrmLead) => {
    if (dragStateRef.current.hasMoved || justDraggedCardRef.current) return;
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

  const filteredLeads = activeLeads.filter(l => {
    const title = l.title || '';
    const phone = l.contact?.phone_number || '';
    const name = l.contact?.name || '';
    const matchesSearch =
      title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      phone.includes(searchQuery) ||
      name.toLowerCase().includes(searchQuery.toLowerCase());

    if (!matchesSearch) return false;

    return matchesLeadDateFilter(l, dateFilter);
  });

  return (
    <div className="h-full w-full flex flex-col bg-background text-foreground overflow-hidden">
      
      {/* Signature Ambient Glow Header */}
      <div className="ambient-glow enter-fade px-6 pt-5 pb-2 shrink-0">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary font-sans">
              {showArchived ? 'ARCHIVED LEADS' : 'LEAD PIPELINE'}
            </p>
            <h1 className="mt-1 text-2xl md:text-3xl font-display font-semibold tracking-tight text-foreground">
              {showArchived ? 'Archived Records' : 'CRM Board'}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground font-sans">
              {showArchived 
                ? 'View, restore, or permanently remove soft-deleted leads.' 
                : 'Manage and move buyers through the Livmore Realtors sales pipeline.'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="rounded-xl border border-border bg-card/60 px-3.5 py-1.5 text-xs text-muted-foreground tabular-nums shadow-xs font-sans">
              {filteredLeads.length} of {activeLeads.length} {showArchived ? 'archived' : 'active'} leads
            </div>

            {/* Active Date Filter Indicator Badge with 1-Click Clear */}
            {dateFilter !== 'all' && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-primary/15 text-primary border border-primary/30 text-xs font-semibold shadow-xs animate-in fade-in">
                <Calendar className="w-3.5 h-3.5" />
                <span>{LEAD_DATE_FILTER_OPTIONS.find(o => o.value === dateFilter)?.label}</span>
                <button
                  type="button"
                  onClick={() => setDateFilter('all')}
                  className="ml-1 p-0.5 rounded-full hover:bg-primary/25 text-primary transition-colors cursor-pointer"
                  title="Clear date filter"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {showArchived && (
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className="flex items-center space-x-1.5 px-3 py-1.5 bg-primary text-primary-foreground hover:bg-primary/90 rounded-xl text-xs font-semibold shadow-xs cursor-pointer transition-all"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
                <span>Return to Active Board</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Action Bar & Stage Chips */}
      <div className="relative z-30 px-6 py-2.5 border-b border-border bg-card/40 flex items-center justify-between gap-4 shrink-0 backdrop-blur-md">
        <div className="flex items-center space-x-2.5 shrink-0 flex-wrap">
          <div className="relative w-52 lg:w-60">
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

          {/* Date Filter Dropdown with 9 Presets */}
          <div className="w-44 lg:w-52 shrink-0">
            <CustomSelect
              value={dateFilter}
              onChange={(val) => setDateFilter(val as LeadDateFilter)}
              options={LEAD_DATE_FILTER_OPTIONS}
              placeholder="Filter by date..."
              menuWidth="w-56"
            />
          </div>

          {/* Kanban Board vs List View Toggle */}
          <div className="flex items-center rounded-xl border border-border bg-card/70 p-0.5 shrink-0 shadow-2xs">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer",
                viewMode === 'kanban'
                  ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title="Kanban Board View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={cn(
                "flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer",
                viewMode === 'list'
                  ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title="List Table View"
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsUploadModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 bg-card/70 hover:bg-accent border border-border hover:border-primary/40 text-foreground rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer shrink-0"
            title="Import Leads from Excel (.xlsx) or CSV"
          >
            <Upload className="w-3.5 h-3.5 text-primary" />
            <span>Import Leads</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 bg-primary/10 hover:bg-primary/20 border border-primary/30 hover:border-primary/50 text-primary rounded-xl text-xs font-semibold transition-all shadow-xs cursor-pointer shrink-0"
            title="Export Leads with AI Chat Summary & Intelligence"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={() => setIsReorderStagesModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 bg-card/70 hover:bg-accent border border-border hover:border-primary/40 text-foreground rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer shrink-0"
            title="Rearrange CRM Pipeline Stages"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-primary" />
            <span>Rearrange</span>
          </button>

          <button
            type="button"
            onClick={() => setIsManageVarsOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 bg-card/70 hover:bg-accent border border-border hover:border-primary/40 text-foreground rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer shrink-0"
            title="Manage CRM Universal Lead Variables"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
            <span>Variables</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary/20 text-primary border border-primary/30">
              {universalVarKeys.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowArchived(!showArchived)}
            className={cn(
              "flex items-center space-x-1.5 px-3 py-2 border rounded-xl text-xs font-medium transition-all shadow-xs cursor-pointer shrink-0",
              showArchived
                ? "bg-amber-500/20 text-amber-500 border-amber-500/50 font-semibold"
                : "bg-card/70 hover:bg-accent border-border hover:border-primary/40 text-foreground"
            )}
            title={showArchived ? "Switch to active leads" : "View soft-deleted / archived leads"}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archived</span>
            {archivedCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-500 border border-amber-500/30">
                {archivedCount}
              </span>
            )}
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

      {/* Kanban Board or List View Container */}
      {viewMode === 'kanban' ? (
        <div
          ref={boardScrollRef}
          onMouseDown={(e) => handleMouseDownScroll(e, boardScrollRef.current)}
          onMouseMove={handleMouseMoveScroll}
          onMouseUp={handleMouseUpOrLeaveScroll}
          onMouseLeave={handleMouseUpOrLeaveScroll}
          onWheel={handleBoardWheel}
          className={cn(
            "relative z-0 flex-1 overflow-x-auto p-6 select-none",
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
              const isLeadDragOver = Boolean(draggedLead && dragOverStageId === stage.id && draggedLead.stage_id !== stage.id);
              const isStageBeingDragged = draggedStageIndex === stageIndex;
              const isStageDragOver = Boolean(draggedStageIndex !== null && dragOverStageIndex === stageIndex && draggedStageIndex !== stageIndex);

              return (
                <div
                  key={stage.id}
                  id={`stage-col-${stage.id}`}
                  data-stage-col="true"
                  onDragOver={(e) => handleStageDragOver(e, stage.id, stageIndex)}
                  onDragEnter={(e) => handleStageDragEnter(e, stage.id, stageIndex)}
                  onDragLeave={(e) => handleStageDragLeave(e, stage.id)}
                  onDrop={(e) => handleStageDrop(e, stage.id, stageIndex)}
                  className={cn(
                    "w-80 flex flex-col glass-panel rounded-2xl p-3 transition-all shrink-0 relative",
                    isHighlighted && "ring-2 ring-primary",
                    isDimmed && "opacity-45 hover:opacity-100",
                    isLeadDragOver && "ring-2 ring-offset-2 ring-offset-background shadow-xl scale-[1.01] transition-transform",
                    isStageBeingDragged && "opacity-30 border-dashed border-2 border-primary scale-95",
                    isStageDragOver && "ring-2 ring-primary border-primary bg-primary/5"
                  )}
                  style={{
                    borderColor: isLeadDragOver ? stageStyle.dot : undefined,
                    boxShadow: isLeadDragOver ? `0 0 20px ${stageStyle.dot}30` : undefined,
                  }}
                >
                  {/* Stage Header */}
                  <div className="px-2 py-1.5 mb-2 group/header">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-1.5 min-w-0">
                        {/* Column Reorder Drag Handle */}
                        <div
                          draggable={true}
                          data-drag-handle="true"
                          onDragStart={(e) => handleStageDragStart(e, stage, stageIndex)}
                          onDragEnd={handleStageDragEnd}
                          className="cursor-grab active:cursor-grabbing p-1 -ml-1 text-muted-foreground/40 hover:text-foreground hover:bg-muted/70 rounded-md transition-colors shrink-0"
                          title="Drag to rearrange stage column"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </div>

                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                          style={{ backgroundColor: stageStyle.dot }}
                        />
                        <h3 className="text-sm font-display font-semibold text-foreground tracking-tight truncate" title={stage.name}>
                          {stage.name}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
                        {/* Quick Move Column Left / Right Arrows on Hover */}
                        <div className="opacity-0 group-hover/header:opacity-100 transition-opacity flex items-center bg-muted/80 rounded-lg p-0.5 border border-border/70 shadow-2xs">
                          <button
                            type="button"
                            disabled={stageIndex === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleReorderStages(stageIndex, stageIndex - 1);
                            }}
                            className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:hover:text-muted-foreground transition-colors cursor-pointer"
                            title={stageIndex === 0 ? "First stage" : `Move left (before ${stages[stageIndex - 1]?.name})`}
                          >
                            <ChevronLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={stageIndex === stages.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleReorderStages(stageIndex, stageIndex + 1);
                            }}
                            className="p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-20 disabled:hover:text-muted-foreground transition-colors cursor-pointer"
                            title={stageIndex === stages.length - 1 ? "Last stage" : `Move right (after ${stages[stageIndex + 1]?.name})`}
                          >
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>

                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums border border-border shrink-0 font-sans">
                          {stageLeads.length}
                        </span>
                      </div>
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
                    {/* Active Drop Target Banner when dragging a lead from another stage */}
                    {isLeadDragOver && (
                      <div
                        className="rounded-2xl border-2 border-dashed p-3.5 flex flex-col items-center justify-center gap-1.5 transition-all animate-in fade-in zoom-in-95 duration-150"
                        style={{
                          borderColor: stageStyle.dot,
                          backgroundColor: `${stageStyle.dot}14`,
                        }}
                      >
                        <div className="flex items-center gap-1.5 font-bold text-xs" style={{ color: stageStyle.dot }}>
                          <Sparkles className="w-3.5 h-3.5 animate-spin" />
                          <span>Drop lead to move here</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground text-center">
                          Move to <span className="font-semibold text-foreground">{stage.name}</span>
                        </p>
                      </div>
                    )}

                    {stageLeads.length === 0 && !isLeadDragOver && (
                      <div className="h-32 flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 p-4 text-center bg-card/30">
                        <p className="text-xs text-muted-foreground font-medium">No leads in this stage</p>
                        <p className="text-[10px] text-muted-foreground/70 mt-1">Drag and drop a lead card here</p>
                      </div>
                    )}

                    {stageLeads.map((lead) => {
                      const contact = lead.contact;
                      const unreadCount = contact?.id ? (unreadMap[contact.id] || 0) : 0;
                      const hasUnread = unreadCount > 0;
                      const isCardBeingDragged = draggedLead?.id === lead.id;
                      const isDropTargetCard = dragOverLeadId === lead.id;

                      return (
                        <div
                          key={lead.id}
                          draggable={!isDraggingBoard}
                          data-draggable="true"
                          onDragStart={(e) => handleLeadDragStart(e, lead)}
                          onDragEnd={handleLeadDragEnd}
                          onDragOver={(e) => handleLeadCardDragOver(e, lead)}
                          onDragLeave={(e) => handleLeadCardDragLeave(e, lead)}
                          onDrop={(e) => handleLeadCardDrop(e, lead, stage.id)}
                          onClick={() => handleCardClick(lead)}
                          style={{
                            borderLeftColor: stageStyle.dot,
                            borderLeftWidth: '3.5px',
                          }}
                          className={cn(
                            "group cursor-grab active:cursor-grabbing rounded-2xl border border-border bg-card/70 p-3.5 shadow-xs backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-primary/50 relative select-none",
                            selectedLead?.id === lead.id && "ring-2 ring-primary border-primary",
                            hasUnread && "ring-2 ring-primary/60 border-primary shadow-md shadow-primary/10 animate-pulse",
                            isCardBeingDragged && "opacity-30 scale-[0.98] border-dashed border-primary shadow-inner",
                            isDropTargetCard && "ring-2 ring-primary border-primary bg-primary/10 shadow-lg scale-[1.01]"
                          )}
                        >
                          {/* Title & Priority Header */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <GripVertical className="w-3 h-3 text-muted-foreground/30 group-hover:text-muted-foreground/70 shrink-0 transition-colors" />
                              <h4 className="text-sm font-medium text-foreground line-clamp-1 truncate" title={contact?.name || lead.title}>
                                {contact?.name || lead.title}
                              </h4>
                            </div>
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
                          <p className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1 font-normal pl-4.5">
                            {formatPhoneNumber(contact?.phone_number || '')}
                          </p>

                          {/* Preferred Call Time Badge if set */}
                          {lead.preferred_call_time && (
                            <div className="flex items-center space-x-1.5 mt-2 ml-4.5 text-[10px] font-medium text-accent-foreground bg-accent border border-primary/25 px-2 py-0.5 rounded-lg w-fit shadow-2xs">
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

                            {/* Card action buttons */}
                            <div className="flex items-center space-x-1" onClick={(e) => e.stopPropagation()}>
                              {showArchived ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleRestoreLead(lead)}
                                    className="p-1 rounded-lg hover:bg-primary/15 text-primary transition-colors cursor-pointer flex items-center gap-1 text-[10px] font-semibold"
                                    title="Restore lead to active pipeline"
                                  >
                                    <ArchiveRestore className="w-3.5 h-3.5" />
                                    <span>Restore</span>
                                  </button>
                                  {canDeleteRecords(currentUser) && (
                                    <button
                                      type="button"
                                      onClick={() => setLeadToDelete(lead)}
                                      className="p-1 rounded-lg hover:bg-destructive/15 text-muted-foreground/50 hover:text-destructive transition-colors cursor-pointer"
                                      title="Permanently Delete"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  {/* Explicit Move-to-Stage Dropdown Action */}
                                  <div className="relative">
                                    <button
                                      type="button"
                                      onClick={() => setActiveMoveStageMenuLeadId(activeMoveStageMenuLeadId === lead.id ? null : lead.id)}
                                      className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-primary transition-colors flex items-center gap-0.5 text-[10px] font-semibold"
                                      title="Move directly to any stage"
                                    >
                                      <ArrowRightLeft className="w-3 h-3 text-primary" />
                                      <span className="hidden sm:inline">Move</span>
                                    </button>

                                    {activeMoveStageMenuLeadId === lead.id && (
                                      <div
                                        onClick={(e) => e.stopPropagation()}
                                        className="absolute bottom-full right-0 mb-1 w-48 bg-card border border-border rounded-xl shadow-2xl p-1.5 z-50 animate-in fade-in zoom-in-95 backdrop-blur-md"
                                      >
                                        <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border/70 mb-1">
                                          Select Destination Stage
                                        </div>
                                        <div className="max-h-48 overflow-y-auto space-y-0.5">
                                          {stages.map((s) => {
                                            const sStyle = getStageColorStyles(s.slug, s.color);
                                            const isCurrent = s.id === lead.stage_id;
                                            return (
                                              <button
                                                key={s.id}
                                                disabled={isCurrent}
                                                onClick={() => {
                                                  handleMoveStage(lead.id, s.id);
                                                  setActiveMoveStageMenuLeadId(null);
                                                }}
                                                className={cn(
                                                  "w-full flex items-center gap-2 px-2 py-1 rounded-lg text-xs text-left transition-colors cursor-pointer",
                                                  isCurrent
                                                    ? "bg-muted/50 text-muted-foreground opacity-50 cursor-not-allowed"
                                                    : "hover:bg-accent text-foreground"
                                                )}
                                              >
                                                <span
                                                  className="w-2 h-2 rounded-full shrink-0"
                                                  style={{ backgroundColor: sStyle.dot }}
                                                />
                                                <span className="truncate flex-1">{s.name}</span>
                                                {isCurrent && <span className="text-[9px] text-muted-foreground">Current</span>}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>

                                  {/* Archive Lead Button (Recoverable Soft-Delete) */}
                                  <button
                                    type="button"
                                    onClick={() => handleArchiveLead(lead)}
                                    className="p-1 rounded-lg hover:bg-amber-500/15 text-muted-foreground/60 hover:text-amber-500 transition-colors cursor-pointer"
                                    title="Archive lead (recoverable soft-delete)"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Permanent Delete Lead Button */}
                                  {canDeleteRecords(currentUser) && (
                                    <button
                                      type="button"
                                      onClick={() => setLeadToDelete(lead)}
                                      className="p-1 rounded-lg hover:bg-destructive/15 text-muted-foreground/40 hover:text-destructive transition-colors cursor-pointer"
                                      title="Permanently Delete Junk Lead"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  {/* Prev / Next Stage Arrows */}
                                  {stageIndex > 0 && (
                                    <button
                                      onClick={() => handleMoveStage(lead.id, stages[stageIndex - 1].id)}
                                      className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                                      title={`Move left to ${stages[stageIndex - 1].name}`}
                                    >
                                      <ChevronLeft className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {stageIndex < stages.length - 1 && (
                                    <button
                                      onClick={() => handleMoveStage(lead.id, stages[stageIndex + 1].id)}
                                      className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                                      title={`Move right to ${stages[stageIndex + 1].name}`}
                                    >
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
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
      ) : (
        /* List View Container */
        <div className="relative z-0 flex-1 overflow-y-auto p-6 select-text custom-scrollbar">
          {isLoading ? (
            <div className="flex items-center justify-center h-64 text-muted-foreground text-sm">
              Loading CRM leads...
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-72 rounded-2xl border border-dashed border-border bg-card/30 p-8 text-center">
              <Calendar className="w-10 h-10 text-muted-foreground/50 mb-3" />
              <h3 className="text-base font-semibold text-foreground">No leads found</h3>
              <p className="mt-1 text-xs text-muted-foreground max-w-sm">
                No leads match your current date range ({LEAD_DATE_FILTER_OPTIONS.find(o => o.value === dateFilter)?.label}) or search query.
              </p>
              <div className="mt-4 flex items-center gap-2">
                {dateFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setDateFilter('all')}
                    className="px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-all cursor-pointer"
                  >
                    Reset Date Filter
                  </button>
                )}
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-accent text-foreground text-xs font-medium transition-all cursor-pointer"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-card/50 overflow-hidden shadow-xs backdrop-blur-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Lead / Contact</th>
                      <th className="py-3 px-4">Stage</th>
                      <th className="py-3 px-4">Interest / Title</th>
                      <th className="py-3 px-4">Priority</th>
                      <th className="py-3 px-4">Preferred Call Time</th>
                      <th className="py-3 px-4">Activity</th>
                      <th className="py-3 px-4">Created / Updated</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredLeads.map((lead) => {
                      const stage = stages.find(s => s.id === lead.stage_id);
                      const stageStyle = stage ? getStageColorStyles(stage.slug, stage.color) : { dot: '#10b981', border: 'border-emerald-500/30', bg: 'bg-emerald-500/10', text: 'text-emerald-500' };
                      const unreadCount = lead.contact_id ? unreadMap[lead.contact_id] || 0 : 0;
                      const notesCount = lead.notes?.length || 0;
                      const tasksCount = lead.tasks?.length || 0;
                      const callLogsCount = lead.call_logs?.length || 0;

                      return (
                        <tr
                          key={lead.id}
                          onClick={() => setSelectedLead(lead)}
                          className="hover:bg-accent/40 transition-colors cursor-pointer group"
                        >
                          {/* Lead / Contact */}
                          <td className="py-3 px-4">
                            <div className="font-semibold text-foreground group-hover:text-primary transition-colors flex items-center gap-2">
                              <span>{lead.contact?.name || lead.title || 'Unnamed Lead'}</span>
                              {unreadCount > 0 && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-primary text-primary-foreground animate-pulse">
                                  {unreadCount} new
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5 font-mono">
                              {formatPhoneNumber(lead.contact?.phone_number || '')}
                            </div>
                          </td>

                          {/* Stage */}
                          <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                            <div
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border"
                              style={{
                                backgroundColor: `${stageStyle.dot}18`,
                                borderColor: `${stageStyle.dot}40`,
                                color: stageStyle.dot,
                              }}
                            >
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: stageStyle.dot }} />
                              <span>{stage?.name || 'Unassigned'}</span>
                            </div>
                          </td>

                          {/* Interest / Title */}
                          <td className="py-3 px-4 max-w-[200px]">
                            <span className="truncate block text-foreground font-medium" title={lead.title}>
                              {lead.title || 'General Enquiry'}
                            </span>
                            {lead.custom_variables?.project && (
                              <span className="text-[11px] text-primary truncate block mt-0.5">
                                {String(lead.custom_variables.project)}
                              </span>
                            )}
                          </td>

                          {/* Priority */}
                          <td className="py-3 px-4">
                            <span className={cn(
                              "inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider",
                              lead.priority === 'urgent' && "bg-rose-500/15 text-rose-500 border border-rose-500/30",
                              lead.priority === 'high' && "bg-amber-500/15 text-amber-500 border border-amber-500/30",
                              lead.priority === 'medium' && "bg-blue-500/15 text-blue-500 border border-blue-500/30",
                              (!lead.priority || lead.priority === 'low') && "bg-muted text-muted-foreground"
                            )}>
                              {lead.priority || 'normal'}
                            </span>
                          </td>

                          {/* Preferred Call Time */}
                          <td className="py-3 px-4">
                            {lead.preferred_call_time ? (
                              <div className="flex items-center gap-1.5 text-foreground text-[11px]">
                                <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
                                <span>{new Date(lead.preferred_call_time).toLocaleString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}</span>
                              </div>
                            ) : (
                              <span className="text-muted-foreground/60 text-[11px]">Not scheduled</span>
                            )}
                          </td>

                          {/* Activity Counters */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span title={`${notesCount} notes`} className="flex items-center gap-0.5">
                                <FileText className="w-3 h-3 text-muted-foreground" />
                                <span>{notesCount}</span>
                              </span>
                              <span title={`${tasksCount} tasks`} className="flex items-center gap-0.5">
                                <CheckSquare className="w-3 h-3 text-muted-foreground" />
                                <span>{tasksCount}</span>
                              </span>
                              <span title={`${callLogsCount} calls`} className="flex items-center gap-0.5">
                                <PhoneCall className="w-3 h-3 text-muted-foreground" />
                                <span>{callLogsCount}</span>
                              </span>
                            </div>
                          </td>

                          {/* Created / Updated */}
                          <td className="py-3 px-4 text-muted-foreground text-[11px]">
                            <span
                              title={`Created: ${formatFullDateTime(lead.created_at)}\nUpdated: ${formatFullDateTime(lead.updated_at)}`}
                              className="cursor-help"
                            >
                              {lead.updated_at ? formatConversationTimestamp(lead.updated_at) : '—'}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1.5">
                              {lead.contact_id && (
                                <button
                                  type="button"
                                  onClick={() => onOpenChat(lead.contact_id!)}
                                  className="p-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary transition-all cursor-pointer"
                                  title="Open WhatsApp Chat"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedLead(lead)}
                                className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                                title="Open Lead Profile"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {canDeleteRecords(currentUser) && (
                                <button
                                  type="button"
                                  onClick={() => setLeadToDelete(lead)}
                                  className="p-1.5 rounded-lg hover:bg-destructive/15 text-muted-foreground/60 hover:text-destructive transition-all cursor-pointer"
                                  title="Delete Lead"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LEAD PROFILE MODAL */}
      {selectedLead && (
        <LeadProfileModal
          lead={selectedLead}
          onClose={() => setSelectedLead(null)}
          onUpdate={fetchData}
          onOpenTemplateModal={onOpenTemplateModal}
          stages={stages}
          universalVarKeys={universalVarKeys}
          currentUser={currentUser}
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

      {/* Junk Lead Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(leadToDelete)}
        title="Delete Junk Lead"
        message={`Are you sure you want to permanently delete "${leadToDelete?.contact?.name || leadToDelete?.title}"?\n\nThis will permanently purge this junk lead and clear all associated data from the database, including WhatsApp chats, AI voice call logs, notes, and tasks. This action cannot be undone.`}
        confirmText="Permanently Delete Lead"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeletingLead}
        onConfirm={handleConfirmDeleteLead}
        onCancel={() => setLeadToDelete(null)}
      />

      {/* REARRANGE STAGES MODAL */}
      {isReorderStagesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
          <div className="bg-card text-foreground rounded-2xl shadow-2xl border border-border w-full max-w-lg overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150 max-h-[85vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card/80">
              <div>
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ArrowUpDown className="w-4 h-4 text-primary" />
                  <span>Rearrange Lead Pipeline Stages</span>
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Drag rows or use the up/down arrows to reorder your CRM stages. Columns on the board update in real time.
                </p>
              </div>
              <button
                onClick={() => setIsReorderStagesModalOpen(false)}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-2">
              {stages.map((stage, idx) => {
                const style = getStageColorStyles(stage.slug, stage.color);
                const count = stageCounts[stage.id] || 0;
                const isModalDragging = draggedModalStageIndex === idx;
                const isModalDragOver = dragOverModalStageIndex === idx;

                return (
                  <div
                    key={stage.id}
                    draggable={true}
                    onDragStart={(e) => {
                      setDraggedModalStageIndex(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverModalStageIndex !== idx) {
                        setDragOverModalStageIndex(idx);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedModalStageIndex !== null && draggedModalStageIndex !== idx) {
                        handleReorderStages(draggedModalStageIndex, idx);
                      }
                      setDraggedModalStageIndex(null);
                      setDragOverModalStageIndex(null);
                    }}
                    onDragEnd={() => {
                      setDraggedModalStageIndex(null);
                      setDragOverModalStageIndex(null);
                    }}
                    className={cn(
                      "flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border transition-all cursor-grab active:cursor-grabbing select-none",
                      isModalDragging
                        ? "opacity-40 border-dashed border-primary bg-primary/10"
                        : isModalDragOver
                        ? "border-primary ring-1 ring-primary bg-accent"
                        : "bg-muted/30 border-border hover:border-primary/40 hover:bg-card"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <GripVertical className="w-4 h-4 text-muted-foreground/60 shrink-0" />
                      <span className="w-5 h-5 rounded-full bg-muted border border-border flex items-center justify-center text-[10px] font-bold text-muted-foreground tabular-nums shrink-0">
                        {idx + 1}
                      </span>
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                        style={{ backgroundColor: style.dot }}
                      />
                      <span className="text-xs font-semibold text-foreground truncate" title={stage.name}>
                        {stage.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono bg-muted/60 px-1.5 py-0.2 rounded border border-border shrink-0">
                        {stage.slug}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-full border border-border tabular-nums mr-1">
                        {count} {count === 1 ? 'lead' : 'leads'}
                      </span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleReorderStages(idx, idx - 1)}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-25 transition-colors cursor-pointer"
                        title="Move Up"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === stages.length - 1}
                        onClick={() => handleReorderStages(idx, idx + 1)}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-25 transition-colors cursor-pointer"
                        title="Move Down"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-border bg-card/80 flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">
                {stages.length} stages in active pipeline
              </p>
              <button
                onClick={() => setIsReorderStagesModalOpen(false)}
                className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Export Leads Modal */}
      <ExportLeadsModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        leads={leads}
        stages={stages}
        activeStageFilter={activeStageFilter}
        searchQuery={searchQuery}
      />

      {/* Import Leads Modal (Pipeline Entry Point) */}
      {isUploadModalOpen && (
        <LeadUploadModal
          isOpen={isUploadModalOpen}
          stages={stages}
          onClose={() => setIsUploadModalOpen(false)}
          onSuccess={() => {
            fetchData();
          }}
        />
      )}

    </div>
  );
};
