import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { 
  X, 
  Check, 
  CheckCheck,
  Clock,
  AlertCircle,
  PhoneCall, 
  Calendar, 
  SlidersHorizontal, 
  Send, 
  Volume2, 
  Sparkles,
  FileText,
  Paperclip,
  Upload,
  FolderArchive,
  Bot,
  User,
  MapPin,
  ExternalLink,
  Zap,
  Power,
  Ban,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { supabase, getAutomationApiUrl, callAutomationApi } from '@/lib/supabase';
import { 
  cn, 
  formatPhoneNumber, 
  formatMessageDateDivider, 
  formatFullDateTime, 
  isSameCalendarDay 
} from '@/lib/utils';
import { getStageColorStyles } from '@/lib/stages';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { DateTimePicker } from '@/components/ui/DateTimePicker';
import { CallDispatchModal } from '@/components/voice/CallDispatchModal';
import { MediaPickerModal } from '@/components/media/MediaPickerModal';
import { TemplateModal } from '@/components/chat/TemplateModal';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { useToast } from '@/context/ToastContext';
import { getStoredUniversalKeys, DEFAULT_UNIVERSAL_VARIABLES } from '@/constants/leadVariables';
import { 
  getFollowupSettings, 
  formatUnifiedConversation, 
  formatUnifiedCalls, 
  formatUnifiedPreviousFollowups, 
  saveFollowupAction,
  buildUnifiedFollowupPayload,
  toggleLeadFollowupStatus
} from '@/lib/followups';
import { parseSiteVisitDateTime, renderTemplateMessageBody } from '@/lib/templates';
import { canDeleteRecords, canEditRecords, type AuthUser } from '@/lib/auth';
import type { MediaItem } from '@/components/media/MediaLibraryView';
import type { CrmLead, CrmStage, CrmTask, CrmNote, Message, Conversation, CallLog, Contact } from '@/types/database';

export interface LeadProfileModalProps {
  lead: CrmLead;
  onClose: () => void;
  onUpdate?: () => void;
  onOpenTemplateModal?: (contact: Contact) => void;
  stages?: CrmStage[];
  universalVarKeys?: string[];
  currentUser?: AuthUser | null;
}

export const LeadProfileModal: React.FC<LeadProfileModalProps> = ({
  lead: initialLead,
  onClose,
  onUpdate,
  onOpenTemplateModal,
  stages: passedStages,
  universalVarKeys: passedUniversalKeys,
  currentUser,
}) => {
  const [currentLead, setCurrentLead] = useState<CrmLead>(initialLead);
  const [stages, setStages] = useState<CrmStage[]>(passedStages || []);
  const [universalKeys, setUniversalKeys] = useState<string[]>(passedUniversalKeys || []);
  const [isCallDispatchedOpen, setIsCallDispatchedOpen] = useState(false);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const { success: toastSuccess, error: toastError } = useToast();

  // Left column active tab ('notes' | 'tasks')
  const [leftColumnTab, setLeftColumnTab] = useState<'notes' | 'tasks'>('notes');

  // Priority and Variable edits
  const [editPriority, setEditPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>(
    initialLead.priority || 'medium'
  );
  const [editCustomVariables, setEditCustomVariables] = useState<Record<string, string>>({});
  const [isSavingDetails, setIsSavingDetails] = useState(false);

  // Notes state
  const [newNoteContent, setNewNoteContent] = useState('');
  const [isPostingNote, setIsPostingNote] = useState(false);

  // Tasks state
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDate, setNewTaskDate] = useState('');
  const [isSchedulingTask, setIsSchedulingTask] = useState(false);

  // ElevenLabs call state
  const [isTriggeringCall, setIsTriggeringCall] = useState(false);
  const [isTriggeringFollowup, setIsTriggeringFollowup] = useState(false);

  // Junk Lead Deletion state
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeletingLead, setIsDeletingLead] = useState(false);

  const handleDeleteLeadPermanently = async () => {
    setIsDeletingLead(true);
    try {
      const contactId = currentLead.contact_id || currentLead.contact?.id;
      const phone = currentLead.contact?.phone_number;

      const result = await callAutomationApi({
        action: 'delete_lead',
        lead_id: currentLead.id,
        contact_id: contactId,
        phone_number: phone,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to delete lead from database');
      }

      toastSuccess('Junk lead and all related call & chat records permanently deleted.');
      setIsDeleteDialogOpen(false);
      onUpdate?.();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error deleting lead';
      toastError(`Deletion failed: ${msg}`);
    } finally {
      setIsDeletingLead(false);
    }
  };
  const [isToggling24hFollowup, setIsToggling24hFollowup] = useState(false);
  const [selectedCallTranscriptLog, setSelectedCallTranscriptLog] = useState<CallLog | null>(null);

  // WhatsApp chat state
  const [leadConversation, setLeadConversation] = useState<Conversation | null>(null);
  const [leadMessages, setLeadMessages] = useState<Message[]>([]);
  const [leadChatInput, setLeadChatInput] = useState('');
  const [isSendingLeadChat, setIsSendingLeadChat] = useState(false);
  const leadMessagesEndRef = useRef<HTMLDivElement>(null);

  // Attachment state for CRM Lead Chat
  interface LeadPendingAttachment {
    name: string;
    size?: number;
    type: string;
    url?: string;
    file?: File;
    previewUrl?: string;
    source: 'pc' | 'library';
  }
  const [leadPendingAttachment, setLeadPendingAttachment] = useState<LeadPendingAttachment | null>(null);
  const [isLeadAttachMenuOpen, setIsLeadAttachMenuOpen] = useState(false);
  const [isLeadMediaPickerOpen, setIsLeadMediaPickerOpen] = useState(false);
  const leadFileInputRef = useRef<HTMLInputElement>(null);

  // 1. Fetch fresh lead data with notes, tasks, call_logs, contact
  const refreshLeadData = async (targetLeadId?: string) => {
    const idToFetch = targetLeadId || currentLead.id || initialLead.id;
    if (!idToFetch) return;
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
        .eq('id', idToFetch)
        .single();

      if (data && !error) {
        const sortedLogs = ((data.call_logs || []) as CallLog[]).sort((a, b) => {
          const timeA = new Date(a.created_at || a.call_started_at || 0).getTime();
          const timeB = new Date(b.created_at || b.call_started_at || 0).getTime();
          return timeB - timeA;
        });

        setCurrentLead({
          ...(data as unknown as CrmLead),
          call_logs: sortedLogs,
        });
      }
    } catch (err) {
      console.error('Error refreshing lead data:', err);
    }
  };

  // Automatically refresh complete lead details on mount / id change
  useEffect(() => {
    setCurrentLead(initialLead);
    refreshLeadData(initialLead.id);
  }, [initialLead.id]);

  // 2. Fetch stages if not provided
  useEffect(() => {
    if (!passedStages || passedStages.length === 0) {
      supabase
        .from('crm_stages')
        .select('*')
        .order('position', { ascending: true })
        .then(({ data }) => {
          if (data) setStages(data);
        });
    }
  }, [passedStages]);

  // 3. Load or compute universal keys
  useEffect(() => {
    const normalizeKeys = (raw: string[]) => {
      const set = new Set<string>();
      raw.forEach(k => {
        const clean = k?.trim().toLowerCase();
        if (clean && clean !== 'first_inquiry') {
          if (clean === 'call_preferred_time' || clean === 'preffered_call_time') {
            set.add('preferred_call_time');
          } else {
            set.add(clean);
          }
        }
      });
      return Array.from(set);
    };

    if (passedUniversalKeys && passedUniversalKeys.length > 0) {
      setUniversalKeys(normalizeKeys([...DEFAULT_UNIVERSAL_VARIABLES, ...passedUniversalKeys]));
    } else {
      setUniversalKeys(normalizeKeys(getStoredUniversalKeys()));
    }
  }, [passedUniversalKeys]);

  // 4. Populate edit custom variables
  useEffect(() => {
    setEditPriority(currentLead.priority || 'medium');

    const vars: Record<string, string> = {};
    universalKeys.forEach(k => {
      vars[k] = '';
    });

    if (currentLead.custom_variables && typeof currentLead.custom_variables === 'object') {
      Object.entries(currentLead.custom_variables).forEach(([k, v]) => {
        if (k !== 'first_inquiry' && v !== null && v !== undefined && String(v).trim() !== '') {
          if (k === 'call_preferred_time' || k === 'preffered_call_time') {
            vars.preferred_call_time = String(v);
          } else {
            vars[k] = String(v);
          }
        }
      });
    }

    // Also pull from dedicated column if set and not in custom_variables yet
    if (currentLead.preferred_call_time && !vars.preferred_call_time) {
      vars.preferred_call_time = currentLead.preferred_call_time;
    }

    // Sync site_visit_time and site_visit_datetime
    if (vars.site_visit_time && !vars.site_visit_datetime) {
      vars.site_visit_datetime = vars.site_visit_time;
    } else if (vars.site_visit_datetime && !vars.site_visit_time) {
      vars.site_visit_time = vars.site_visit_datetime;
    }

    delete vars.first_inquiry;
    delete vars.call_preferred_time;
    delete vars.preffered_call_time;

    setEditCustomVariables(vars);
  }, [currentLead, universalKeys]);

  // Sorted Call Logs: Always latest call at the top, oldest at the bottom
  const sortedCallLogs = useMemo(() => {
    return [...(currentLead.call_logs || [])].sort((a, b) => {
      const timeA = new Date(a.created_at || a.call_started_at || 0).getTime();
      const timeB = new Date(b.created_at || b.call_started_at || 0).getTime();
      return timeB - timeA;
    });
  }, [currentLead.call_logs]);

  // Sorted Universal Keys: Populated variables at the top, empty variables at the bottom
  const sortedUniversalKeys = useMemo(() => {
    return [...universalKeys].sort((a, b) => {
      const valA = editCustomVariables[a];
      const valB = editCustomVariables[b];
      const isSetA = valA !== null && valA !== undefined && String(valA).trim() !== '';
      const isSetB = valB !== null && valB !== undefined && String(valB).trim() !== '';

      if (isSetA && !isSetB) return -1;
      if (!isSetA && isSetB) return 1;
      return 0;
    });
  }, [universalKeys, editCustomVariables]);

  // 5. Load WhatsApp Chat Messages & Subscribe to Realtime
  const loadLeadChat = useCallback(async () => {
    const targetContactId = currentLead?.contact_id || currentLead?.contact?.id;
    if (!targetContactId) {
      setLeadConversation(null);
      setLeadMessages([]);
      return;
    }

    try {
      const { data: conv } = await supabase
        .from('conversations')
        .select('*')
        .eq('contact_id', targetContactId)
        .maybeSingle();

      setLeadConversation(conv || null);

      // Reset unread count immediately since user opened the lead card & is viewing chat
      if (conv && conv.unread_count > 0) {
        supabase
          .from('conversations')
          .update({ unread_count: 0 })
          .eq('id', conv.id)
          .then();
        setLeadConversation(prev => prev ? { ...prev, unread_count: 0 } : null);
        onUpdate?.();
      }

      if (conv) {
        const { data: msgs } = await supabase
          .from('messages')
          .select('*')
          .eq('conversation_id', conv.id)
          .order('created_at', { ascending: true })
          .limit(100);

        setLeadMessages(msgs || []);
      } else {
        const { data: directMsgs } = await supabase
          .from('messages')
          .select('*')
          .eq('contact_id', targetContactId)
          .order('created_at', { ascending: true })
          .limit(100);

        setLeadMessages(directMsgs || []);
      }
    } catch (err) {
      console.error('Error loading lead chat:', err);
    }
  }, [currentLead?.contact_id, currentLead?.contact?.id, onUpdate]);

  useEffect(() => {
    const targetContactId = currentLead?.contact_id || currentLead?.contact?.id;
    if (!targetContactId) return;

    loadLeadChat();

    const chatChannel = supabase
      .channel(`lead_modal_realtime_${targetContactId}_${currentLead.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `contact_id=eq.${targetContactId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newMsg = payload.new as Message;
            setLeadMessages(prev => {
              if (prev.some(m => m.id === newMsg.id)) return prev;
              return [...prev, newMsg];
            });
            // Modal is open, clear unread_count in DB so card never glows while user is viewing
            supabase
              .from('conversations')
              .update({ unread_count: 0 })
              .eq('contact_id', targetContactId)
              .then();
          } else if (payload.eventType === 'UPDATE') {
            const updatedMsg = payload.new as Message;
            setLeadMessages(prev => prev.map(m => (m.id === updatedMsg.id ? updatedMsg : m)));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'crm_notes', filter: `lead_id=eq.${currentLead.id}` },
        () => refreshLeadData(currentLead.id)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'crm_tasks', filter: `lead_id=eq.${currentLead.id}` },
        () => refreshLeadData(currentLead.id)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'crm_leads', filter: `id=eq.${currentLead.id}` },
        () => {
          refreshLeadData(currentLead.id);
          onUpdate?.();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'call_logs' },
        (payload) => {
          const log = (payload.new || payload.old) as CallLog;
          const matchesLead = log?.lead_id && log.lead_id === currentLead.id;
          const matchesContact = targetContactId && log?.contact_id === targetContactId;
          const cleanPhone = currentLead.contact?.phone_number?.replace(/\D/g, '');
          const logPhone = log?.to_number?.replace(/\D/g, '');
          const matchesPhone = Boolean(
            cleanPhone &&
            logPhone &&
            (logPhone.includes(cleanPhone.slice(-10)) || cleanPhone.includes(logPhone.slice(-10)))
          );

          if (matchesLead || matchesContact || matchesPhone) {
            console.log('[Realtime Call Log matched for Lead Modal]', payload);
            const newLog = payload.new as CallLog;
            if (newLog && newLog.id) {
              setCurrentLead(prev => {
                const prevLogs = prev.call_logs || [];
                const existsIdx = prevLogs.findIndex(l => l.id === newLog.id);
                let nextLogs: CallLog[];
                if (existsIdx !== -1) {
                  nextLogs = [...prevLogs];
                  nextLogs[existsIdx] = { ...nextLogs[existsIdx], ...newLog };
                } else {
                  nextLogs = [newLog, ...prevLogs];
                }
                nextLogs.sort((a, b) => {
                  const timeA = new Date(a.created_at || a.call_started_at || 0).getTime();
                  const timeB = new Date(b.created_at || b.call_started_at || 0).getTime();
                  return timeB - timeA;
                });
                return { ...prev, call_logs: nextLogs };
              });
            }
            refreshLeadData(currentLead.id);
            onUpdate?.();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(chatChannel);
    };
  }, [currentLead?.contact_id, currentLead?.contact?.id, currentLead?.id]);

  useEffect(() => {
    leadMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [leadMessages]);

  // Stage change handler
  const handleMoveStage = async (stageId: string) => {
    try {
      await supabase
        .from('crm_leads')
        .update({ stage_id: stageId, updated_at: new Date().toISOString() })
        .eq('id', currentLead.id);

      setCurrentLead(prev => ({ ...prev, stage_id: stageId }));
      onUpdate?.();
    } catch (err) {
      console.error('Error updating stage:', err);
    }
  };

  // Priority change handler
  const handleUpdatePriority = async (val: string) => {
    const p = val as 'low' | 'medium' | 'high' | 'urgent';
    setEditPriority(p);
    try {
      await supabase
        .from('crm_leads')
        .update({ priority: p, updated_at: new Date().toISOString() })
        .eq('id', currentLead.id);

      setCurrentLead(prev => ({ ...prev, priority: p }));
      onUpdate?.();
    } catch (err) {
      console.error('Error updating priority:', err);
    }
  };

  // Add Note handler
  const handleAddNote = async () => {
    if (!newNoteContent.trim() || isPostingNote) return;
    setIsPostingNote(true);
    try {
      const { data: note } = await supabase
        .from('crm_notes')
        .insert({
          lead_id: currentLead.id,
          author_name: 'Agent',
          content: newNoteContent.trim(),
        })
        .select()
        .single();

      if (note) {
        setCurrentLead(prev => ({ ...prev, notes: [...(prev.notes || []), note as CrmNote] }));
        setNewNoteContent('');
        onUpdate?.();
      }
    } catch (err) {
      console.error('Error adding note:', err);
    } finally {
      setIsPostingNote(false);
    }
  };

  // Add Task handler
  const handleAddTask = async () => {
    if (!newTaskTitle.trim() || isSchedulingTask) return;
    setIsSchedulingTask(true);
    try {
      const { data: task } = await supabase
        .from('crm_tasks')
        .insert({
          lead_id: currentLead.id,
          title: newTaskTitle.trim(),
          due_date: newTaskDate ? new Date(newTaskDate).toISOString() : null,
          is_completed: false,
        })
        .select()
        .single();

      if (task) {
        setCurrentLead(prev => ({ ...prev, tasks: [...(prev.tasks || []), task as CrmTask] }));
        setNewTaskTitle('');
        setNewTaskDate('');
        onUpdate?.();
      }
    } catch (err) {
      console.error('Error adding task:', err);
    } finally {
      setIsSchedulingTask(false);
    }
  };

  // Toggle Task handler
  const handleToggleTask = async (task: CrmTask) => {
    try {
      const newStatus = !task.is_completed;
      await supabase
        .from('crm_tasks')
        .update({
          is_completed: newStatus,
          completed_at: newStatus ? new Date().toISOString() : null,
        })
        .eq('id', task.id);

      setCurrentLead(prev => ({
        ...prev,
        tasks: (prev.tasks || []).map(t => (t.id === task.id ? { ...t, is_completed: newStatus } : t)),
      }));
      onUpdate?.();
    } catch (err) {
      console.error('Error toggling task:', err);
    }
  };

  // Save Custom Variables handler
  const handleSaveVariables = async () => {
    setIsSavingDetails(true);
    try {
      const varsToSave = { ...editCustomVariables };
      delete varsToSave.first_inquiry;

      const updates: Record<string, any> = {
        custom_variables: varsToSave,
        updated_at: new Date().toISOString(),
      };
      if (varsToSave.configuration !== undefined) updates.configuration = String(varsToSave.configuration);
      if (varsToSave.budget !== undefined) updates.budget = String(varsToSave.budget);
      if (varsToSave.preferred_location !== undefined) updates.preferred_location = String(varsToSave.preferred_location);
      const pTimeRaw = varsToSave.preferred_call_time ?? varsToSave.call_preferred_time ?? varsToSave.preffered_call_time;
      if (pTimeRaw !== undefined) {
        const pTime = pTimeRaw ? String(pTimeRaw).trim() : null;
        updates.preferred_call_time = pTime || null;
        if (pTime) {
          updates.call_status = 'pending';
        }
        varsToSave.preferred_call_time = pTime || '';
        varsToSave.call_preferred_time = pTime || '';
        delete varsToSave.preffered_call_time;
      }

      const svRaw = varsToSave.site_visit_time ?? varsToSave.site_visit_datetime;
      if (svRaw !== undefined) {
        const svTime = svRaw ? String(svRaw).trim() : '';
        varsToSave.site_visit_time = svTime;
        varsToSave.site_visit_datetime = svTime;
        if (svTime) {
          varsToSave.site_visit_scheduled = 'true';
          const parsedSv = parseSiteVisitDateTime(svTime);
          if (parsedSv) {
            varsToSave.site_visit_date = parsedSv.date;
            varsToSave.site_visit_time_12h = parsedSv.time;
            varsToSave.site_visit_slot = parsedSv.time;
            varsToSave.visit_date = parsedSv.date;
            varsToSave.visit_time = parsedSv.time;
          }
        }
      }

      // Check if brochure variable is set to affirmative (e.g. Yes, Y, Yes, Yes, true)
      const brochureCandidate = varsToSave.brochure ?? varsToSave.send_brochure;
      const prevBrochure = currentLead.custom_variables?.brochure ?? currentLead.custom_variables?.send_brochure;
      const isAffirmative = (v: unknown) => {
        if (v === true || v === 1) return true;
        if (!v) return false;
        const s = String(v).trim().toLowerCase();
        return (
          s === 'yes' ||
          s === 'y' ||
          s === 'yes, yes' ||
          s === 'yes yes' ||
          s === 'sent' ||
          s === 'send' ||
          s === 'true' ||
          s === '1' ||
          s.startsWith('yes') ||
          s.startsWith('sent') ||
          s.includes('sent')
        );
      };

      if (isAffirmative(brochureCandidate)) {
        const valStr = String(brochureCandidate).trim().toLowerCase();
        varsToSave.brochure = valStr.includes('sent') ? 'Sent' : 'Yes';
      }

      const shouldTriggerBrochure = isAffirmative(brochureCandidate) && !isAffirmative(prevBrochure);

      await supabase
        .from('crm_leads')
        .update(updates)
        .eq('id', currentLead.id);

      // Auto-dispatch brochure PDF via WhatsApp if requested
      if (shouldTriggerBrochure && currentLead.contact?.phone_number) {
        fetch(getAutomationApiUrl(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            action: 'send_brochure',
            lead_id: currentLead.id,
            phone: currentLead.contact.phone_number,
            contact_id: currentLead.contact_id,
          }),
        }).catch(bErr => console.warn('Failed to dispatch brochure:', bErr));
      }

      setCurrentLead(prev => ({
        ...prev,
        ...updates,
        custom_variables: varsToSave,
      }));
      onUpdate?.();
      toastSuccess('Variables Saved', 'Lead variables saved successfully!');
    } catch (err) {
      console.error('Error updating lead variables:', err);
      toastError('Update Failed', 'Failed to update lead variables.');
    } finally {
      setIsSavingDetails(false);
    }
  };

  // Dispatch ElevenLabs Outbound AI Voice Call
  const handleTriggerCallForLead = async () => {
    if (!currentLead.contact?.phone_number || isTriggeringCall) return;
    setIsTriggeringCall(true);
    try {
      const response = await fetch(getAutomationApiUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'trigger_elevenlabs_call',
          lead_id: currentLead.id,
          phone_number: currentLead.contact.phone_number,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        toastError('Call Dispatch Failed', data.error || 'Check ElevenLabs Agent ID & API key in AI Voice Calls tab');
      } else {
        setIsCallDispatchedOpen(true);
        setCurrentLead(prev => ({ ...prev, call_status: 'calling' }));
        refreshLeadData();
        onUpdate?.();
      }
    } catch (err) {
      console.error('Error triggering ElevenLabs call:', err);
      toastError('Network Error', 'Network error while requesting call.');
    } finally {
      setIsTriggeringCall(false);
    }
  };

  // Dispatch Follow-up Webhook Action for this Lead
  const handleTriggerManualFollowup = async () => {
    const phone = currentLead.contact?.phone_number;
    if (!phone || isTriggeringFollowup) return;
    setIsTriggeringFollowup(true);
    try {
      const contactId = currentLead.contact_id || currentLead.contact?.id;
      let msgs = leadMessages;
      if (!msgs || msgs.length === 0) {
        if (contactId) {
          const { data: fetchedMsgs } = await supabase
            .from('messages')
            .select('*')
            .eq('contact_id', contactId)
            .order('created_at', { ascending: true })
            .limit(100);
          if (fetchedMsgs) msgs = fetchedMsgs;
        }
      }

      // Fetch calls for lead/contact
      const last10 = phone.slice(-10);
      const { data: callLogs } = await supabase
        .from('call_logs')
        .select('*')
        .or(`lead_id.eq.${currentLead.id}${contactId ? `,contact_id.eq.${contactId}` : ''},to_number.ilike.%${last10}%`)
        .order('created_at', { ascending: true });

      // Fetch notes for lead
      const { data: notes } = await supabase
        .from('crm_notes')
        .select('*')
        .eq('lead_id', currentLead.id)
        .order('created_at', { ascending: true });

      // Format conversation, call, and previous follow-ups as unified single strings
      const conversationHistory = formatUnifiedConversation(msgs || []);
      const callHistory = formatUnifiedCalls(callLogs || currentLead.call_logs || []);
      const previousFollowups = formatUnifiedPreviousFollowups(
        currentLead.custom_variables?.followup_history,
        notes || currentLead.notes
      );

      const followupSettings = getFollowupSettings();

      // Build clean outbound payload strictly matching user specifications (discrete top-level variables)
      const followupPayload = buildUnifiedFollowupPayload({
        phone_number: phone,
        contact_name: currentLead.contact?.name || currentLead.title || 'Customer',
        lead_stage: currentLead.stage?.name || 'Lead',
        source: currentLead.source || currentLead.custom_variables?.source,
        budget: currentLead.budget,
        configuration: currentLead.configuration,
        preferred_location: currentLead.preferred_location,
        preferred_call_time: currentLead.preferred_call_time,
        conversation_history: conversationHistory,
        call_history: callHistory,
        previous_followups: previousFollowups,
        custom_variables: currentLead.custom_variables || {},
        trigger_description: 'Manual follow-up triggered from CRM Lead Profile',
      });

      // 1. Primary & Reliable Dispatch: Server-to-server via automation-api (guarantees pure application/json with no browser CORS downgrades)
      let backendDispatched = false;
      try {
        const res = await fetch(getAutomationApiUrl(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'x-api-key': 'liv_sec_53227e83b0416803263b1e1f645c302b',
          },
          body: JSON.stringify({
            action: 'trigger_followup_webhook',
            phone_number: phone,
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

      // Save a local record so operator gets immediate feedback in dashboard
      saveFollowupAction({
        lead_id: currentLead.id,
        contact_name: currentLead.contact?.name || 'Unnamed Lead',
        phone_number: phone,
        follow_up_type: 'template',
        template_name: 'Webhook Triggered',
        reason: 'Manual trigger from Lead Profile Modal',
        internal_note: 'Dispatched full context to external follow-up webhook',
        lead_stage: currentLead.stage?.name || 'Lead',
      });

      toastSuccess('Follow-up Triggered', `Lead data and conversation history dispatched to Follow-up Agent!`);
      refreshLeadData();
      onUpdate?.();
    } catch (err) {
      console.error('Error triggering follow-up webhook:', err);
      toastError('Network Error', 'Network error while triggering follow-up webhook.');
    } finally {
      setIsTriggeringFollowup(false);
    }
  };

  // Per-number 24h Auto Follow-up status check & toggle
  const isFollowupDisabled = Boolean(
    currentLead.custom_variables?.disable_followup === true ||
    currentLead.custom_variables?.disable_inactivity_followup === true ||
    currentLead.contact?.custom_variables?.disable_followup === true
  );

  const handleToggle24hFollowup = async () => {
    if (isToggling24hFollowup) return;
    setIsToggling24hFollowup(true);
    const newDisabled = !isFollowupDisabled;
    try {
      const updatedVars = {
        ...(currentLead.custom_variables || {}),
        disable_followup: newDisabled,
      };

      setCurrentLead(prev => ({
        ...prev,
        custom_variables: updatedVars,
      }));

      const res = await toggleLeadFollowupStatus(supabase, currentLead.id, newDisabled);
      if (res.success) {
        toastSuccess(
          'Follow-up Updated',
          `24-hour automated follow-up ${newDisabled ? 'disabled' : 'enabled'} for this lead.`
        );
        onUpdate?.();
      } else {
        toastError('Failed to update', res.error || 'Could not update follow-up setting');
        refreshLeadData();
      }
    } catch {
      toastError('Network Error', 'Could not update follow-up setting');
      refreshLeadData();
    } finally {
      setIsToggling24hFollowup(false);
    }
  };

  // File handlers for Lead Chat
  const handleLeadFileFromPc = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    setLeadPendingAttachment({
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
      file,
      previewUrl,
      source: 'pc',
    });
    setIsLeadAttachMenuOpen(false);
    if (leadFileInputRef.current) leadFileInputRef.current.value = '';
  };

  const handleSelectLeadMediaFromLibrary = (item: MediaItem) => {
    setLeadPendingAttachment({
      name: item.name,
      size: item.size,
      type: item.type,
      url: item.url,
      previewUrl: item.type.startsWith('image/') ? item.url : undefined,
      source: 'library',
    });
    setIsLeadMediaPickerOpen(false);
    setIsLeadAttachMenuOpen(false);
  };

  // Toggle AI Agent vs Human Mode
  const handleToggleLeadAgentMode = async (newMode: 'ai' | 'human') => {
    if (!currentLead.contact_id) return;
    const oldMode = leadConversation?.agent_mode || 'ai';
    if (oldMode === newMode) return;

    if (leadConversation) {
      setLeadConversation({ ...leadConversation, agent_mode: newMode });
    }

    try {
      if (leadConversation?.id) {
        const { error } = await supabase
          .from('conversations')
          .update({ agent_mode: newMode })
          .eq('id', leadConversation.id);
        if (error) throw error;
      } else {
        const { data: conv, error } = await supabase
          .from('conversations')
          .update({ agent_mode: newMode })
          .eq('contact_id', currentLead.contact_id)
          .select()
          .single();
        if (error) throw error;
        if (conv) setLeadConversation(conv as Conversation);
      }

      if (newMode === 'human') {
        toastSuccess('Human Mode Active', 'External AI webhook paused for this lead. You can reply manually.');
      } else {
        toastSuccess('AI Agent Mode Active', 'External AI webhook resumed. Automated replies are enabled.');
      }
    } catch (err) {
      console.error('Error toggling lead agent mode:', err);
      toastError('Update Failed', 'Failed to update agent mode in database.');
      if (leadConversation) {
        setLeadConversation({ ...leadConversation, agent_mode: oldMode });
      }
    }
  };

  // Send WhatsApp message handler with Media support
  const handleSendLeadChatMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!leadChatInput.trim() && !leadPendingAttachment) || !currentLead.contact?.phone_number || isSendingLeadChat) return;

    setIsSendingLeadChat(true);
    const textToSend = leadChatInput.trim();
    const currentAttachment = leadPendingAttachment;
    setLeadChatInput('');
    setLeadPendingAttachment(null);

    // Optimistic UI update
    let msgType: Message['message_type'] = 'text';
    if (currentAttachment) {
      const mime = currentAttachment.type.toLowerCase();
      if (mime.startsWith('image/')) msgType = 'image';
      else if (mime.startsWith('video/')) msgType = 'video';
      else if (mime.startsWith('audio/')) msgType = 'audio';
      else msgType = 'document';
    }

    const optimisticId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: Message = {
      id: optimisticId,
      conversation_id: leadConversation?.id || '',
      contact_id: currentLead.contact.id,
      meta_message_id: null,
      direction: 'outbound',
      sender_type: 'agent',
      message_type: msgType,
      body: textToSend || currentAttachment?.name || `Sent ${msgType}`,
      media_url: currentAttachment?.url || currentAttachment?.previewUrl || null,
      media_type: currentAttachment?.type || null,
      template_name: null,
      template_data: null,
      raw_payload: null,
      status: 'sent',
      error_message: null,
      created_at: new Date().toISOString(),
    };
    setLeadMessages(prev => [...prev, optimisticMsg]);

    try {
      let finalMediaUrl = currentAttachment?.url;

      // If attached from PC, upload to storage first
      if (currentAttachment?.file && !finalMediaUrl) {
        const base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(currentAttachment.file!);
        });

        const uploadRes = await fetch(getAutomationApiUrl(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            action: 'upload_media',
            file_base64: base64Data,
            file_name: currentAttachment.name,
            file_type: currentAttachment.type,
          }),
        });

        const uploadData = await uploadRes.json();
        if (!uploadRes.ok || !uploadData.success) {
          throw new Error(uploadData.error || 'Failed to upload attachment');
        }
        finalMediaUrl = uploadData.url;
      }

      const response = await fetch(getAutomationApiUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'send_message',
          phone_number: currentLead.contact.phone_number,
          message: textToSend,
          media_url: finalMediaUrl || undefined,
          media_type: currentAttachment?.type || undefined,
          filename: currentAttachment?.name || undefined,
        }),
      });

      const resData = await response.json();
      if (!response.ok || !resData.success) {
        toastError('WhatsApp Error', resData.error || 'Check Meta Cloud API configuration in Settings.');
        setLeadMessages(prev => prev.filter(m => m.id !== optimisticId));
      } else {
        toastSuccess('Message Sent', 'WhatsApp message dispatched successfully.');
        if (resData.message) {
          const realMsg = resData.message as Message;
          setLeadMessages(prev => {
            const optIdx = prev.findIndex(m => m.id === optimisticId);
            if (optIdx !== -1) {
              const updated = [...prev];
              updated[optIdx] = realMsg;
              return updated;
            }
            if (!prev.some(m => m.id === realMsg.id)) {
              return [...prev, realMsg];
            }
            return prev;
          });
        }
      }
    } catch (err: unknown) {
      console.error('Error sending message:', err);
      toastError('Network Error', err instanceof Error ? err.message : 'Network error sending message.');
      setLeadMessages(prev => prev.filter(m => m.id !== optimisticId));
    } finally {
      setIsSendingLeadChat(false);
    }
  };

  // 24-hr session window status
  const calculateWindowStatus = (expireAt: string | undefined, messages: Message[]) => {
    let effectiveExpireAt = expireAt;
    if (!effectiveExpireAt && messages && messages.length > 0) {
      const lastInbound = [...messages].reverse().find(m => m.direction === 'inbound' || m.sender_type === 'contact');
      if (lastInbound?.created_at) {
        effectiveExpireAt = new Date(new Date(lastInbound.created_at).getTime() + 24 * 60 * 60 * 1000).toISOString();
      }
    }

    if (!effectiveExpireAt) return { isExpired: true, text: 'No active session' };
    const remainingMs = new Date(effectiveExpireAt).getTime() - new Date().getTime();
    if (remainingMs <= 0) return { isExpired: true, text: '24h Window Expired' };
    const hours = Math.floor(remainingMs / (1000 * 60 * 60));
    const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
    return { isExpired: false, text: `${hours}h ${minutes}m left` };
  };

  const leadWindowStatus = calculateWindowStatus(leadConversation?.session_expire_at, leadMessages);
  const currentStage = stages.find(s => s.id === currentLead.stage_id);
  const currentStageStyle = currentStage ? getStageColorStyles(currentStage.slug, currentStage.color) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in duration-200">
      <div className="bg-background/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-border w-[94vw] max-w-[1780px] h-[92vh] overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150 text-foreground">
        
        {/* Modal Header: Title, Phone, Priority, Stage Dropdown & Close */}
        <div className="relative z-30 px-5 py-2.5 border-b border-border flex items-center justify-between gap-3 bg-card/70 shrink-0 backdrop-blur-md min-h-[58px]">
          {/* Left Profile Info */}
          <div className="flex items-center space-x-3 min-w-0 max-w-[220px] md:max-w-[260px] lg:max-w-[320px] xl:max-w-[380px] shrink-0">
            <div className="w-9 h-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs shadow-sm shrink-0">
              {currentLead.contact?.name ? currentLead.contact.name.slice(0, 2).toUpperCase() : "LD"}
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <h2 
                className="text-sm sm:text-base font-display font-bold text-foreground tracking-tight truncate whitespace-nowrap leading-tight"
                title={currentLead.contact?.name || currentLead.title}
              >
                {currentLead.contact?.name || currentLead.title}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5 text-xs text-muted-foreground whitespace-nowrap overflow-hidden text-ellipsis">
                <span className="font-medium text-[11px] text-muted-foreground shrink-0">
                  {formatPhoneNumber(currentLead.contact?.phone_number || '')}
                </span>
                <span
                  className={cn(
                    "text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-md shrink-0",
                    currentLead.priority === 'urgent' ? "border border-destructive/40 bg-destructive/10 text-destructive" :
                    currentLead.priority === 'high' ? "border border-warning/40 bg-warning/10 text-warning" :
                    "border border-border bg-muted/60 text-muted-foreground"
                  )}
                >
                  {currentLead.priority}
                </span>
                {currentStage && currentStageStyle && (
                  <span
                    className="text-[9px] font-bold px-1.5 py-0.5 rounded-md border border-border bg-card text-foreground flex items-center space-x-1 shrink-0"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: currentStageStyle.dot }}
                    />
                    <span className="truncate max-w-[90px]">{currentStage.name}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: ElevenLabs Call Trigger, Priority Selector, Pipeline Stage & Close */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap justify-end">
            {currentLead.contact?.phone_number && (
              <>
                {/* 24h Auto Follow-up Toggle Button */}
                <button
                  type="button"
                  onClick={handleToggle24hFollowup}
                  disabled={isToggling24hFollowup}
                  className={cn(
                    "h-8 flex items-center space-x-1.5 px-2.5 border rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0 whitespace-nowrap",
                    isFollowupDisabled
                      ? "bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 border-rose-500/30"
                      : "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 border-emerald-500/30"
                  )}
                  title={isFollowupDisabled ? "24-hour Auto Follow-up is disabled for this number. Click to Turn ON." : "24-hour Auto Follow-up is active. Click to Turn OFF."}
                >
                  {isToggling24hFollowup ? (
                    <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
                  ) : isFollowupDisabled ? (
                    <Ban className="w-3 h-3 shrink-0" />
                  ) : (
                    <Power className="w-3 h-3 shrink-0" />
                  )}
                  <span className="whitespace-nowrap text-[11px] font-semibold">{isFollowupDisabled ? '24h Auto: OFF' : '24h Auto: ON'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerManualFollowup}
                  disabled={isTriggeringFollowup}
                  className="h-8 flex items-center space-x-1.5 px-2.5 bg-violet/15 hover:bg-violet/25 text-violet border border-violet/30 rounded-xl text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                  title="Send full conversation transcript, call history, and lead context to Follow-up AI Agent"
                >
                  <Zap className={cn("w-3 h-3 shrink-0", isTriggeringFollowup && "animate-spin text-violet")} />
                  <span className="whitespace-nowrap text-[11px] font-semibold">{isTriggeringFollowup ? 'Sending...' : 'Trigger Follow-up'}</span>
                </button>

                <button
                  onClick={handleTriggerCallForLead}
                  disabled={isTriggeringCall}
                  className="h-8 flex items-center space-x-1.5 px-2.5 sm:px-3 bg-primary text-primary-foreground shadow-[0_0_15px_var(--primary-glow)] hover:bg-primary/85 rounded-xl text-xs font-semibold transition-all disabled:opacity-50 cursor-pointer shrink-0 whitespace-nowrap"
                  title={`Place Outbound AI Call via ElevenLabs to ${formatPhoneNumber(currentLead.contact.phone_number)}`}
                >
                  <PhoneCall className={cn("w-3.5 h-3.5 shrink-0", isTriggeringCall && "animate-bounce")} />
                  <span className="whitespace-nowrap text-[11px] font-bold">{isTriggeringCall ? 'Calling...' : 'Call with ElevenLabs AI'}</span>
                </button>
              </>
            )}

            {/* Priority Selector */}
            <div className="h-8 flex items-center space-x-1 shrink-0">
              <span className="text-[11px] font-medium text-muted-foreground hidden xl:inline shrink-0">Priority:</span>
              <div className="w-28 sm:w-32">
                <CustomSelect
                  value={editPriority || currentLead.priority || 'medium'}
                  menuHeader="Lead Priority"
                  menuWidth="w-52"
                  align="right"
                  onChange={handleUpdatePriority}
                  options={[
                    { 
                      value: 'low', 
                      label: 'Low', 
                      badge: 'Standard', 
                      colorDot: '#64748b', 
                      description: 'Regular follow-up timeline'
                    },
                    { 
                      value: 'medium', 
                      label: 'Medium', 
                      badge: 'Normal', 
                      colorDot: '#3b82f6', 
                      description: 'Standard active lead'
                    },
                    { 
                      value: 'high', 
                      label: 'High', 
                      badge: 'High', 
                      colorDot: '#f97316', 
                      description: 'High buying intent'
                    },
                    { 
                      value: 'urgent', 
                      label: 'Urgent 🔥', 
                      badge: 'Immediate', 
                      colorDot: '#ef4444', 
                      description: 'Requires immediate action'
                    },
                  ]}
                />
              </div>
            </div>

            {/* Pipeline Stage Selector */}
            <div className="h-8 flex items-center space-x-1 shrink-0">
              <span className="text-[11px] font-medium text-muted-foreground hidden xl:inline shrink-0">Stage:</span>
              <div className="w-36 sm:w-44">
                <CustomSelect
                  value={currentLead.stage_id || ''}
                  menuHeader="Pipeline Stage"
                  menuWidth="w-60"
                  align="right"
                  onChange={handleMoveStage}
                  options={stages.map((st) => {
                    const stStyle = getStageColorStyles(st.slug, st.color);
                    return {
                      value: st.id,
                      label: st.name,
                      badge: `Stage ${st.position + 1}`,
                      colorDot: stStyle.dot,
                    };
                  })}
                />
              </div>
            </div>

            {/* Delete Junk Lead Button (Authorized Admin only) */}
            {canDeleteRecords(currentUser) && (
              <button
                type="button"
                onClick={() => setIsDeleteDialogOpen(true)}
                disabled={isDeletingLead}
                className="h-8 w-8 flex items-center justify-center text-rose-500/70 hover:text-rose-500 hover:bg-rose-500/10 rounded-xl transition-colors cursor-pointer border border-transparent hover:border-rose-500/25 shrink-0"
                title="Delete Junk Lead (permanently erase lead, chats, calls & tasks)"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              onClick={onClose}
              className="h-8 w-8 flex items-center justify-center text-muted-foreground hover:text-foreground rounded-xl hover:bg-muted transition-colors cursor-pointer shrink-0"
              title="Close lead profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body: 4 Dedicated Vertical Columns */}
        <div className="flex-1 p-5 overflow-hidden grid grid-cols-1 lg:grid-cols-12 gap-4 bg-background/60">
          
          {/* COLUMN 1: Internal Notes & Tasks/Follow-ups (Tabbed - 25% width) */}
          <div className="lg:col-span-3 flex flex-col h-full bg-card/70 rounded-2xl border border-border shadow-xs p-4 overflow-hidden backdrop-blur-md">
            {/* Tabbed Header */}
            <div className="flex items-center p-1 bg-muted/50 rounded-xl mb-3 shrink-0 border border-border gap-1">
              <button
                type="button"
                onClick={() => setLeftColumnTab('notes')}
                title="Internal Notes"
                className={cn(
                  "flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap min-w-0",
                  leftColumnTab === 'notes'
                    ? "bg-card text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">Notes</span>
                <span className={cn(
                  "px-1.5 py-0.2 text-[10px] rounded-full font-bold shrink-0",
                  leftColumnTab === 'notes' ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
                )}>
                  {currentLead.notes?.length || 0}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setLeftColumnTab('tasks')}
                title="Tasks & Follow-up"
                className={cn(
                  "flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap min-w-0",
                  leftColumnTab === 'tasks'
                    ? "bg-card text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">Tasks</span>
                <span className={cn(
                  "px-1.5 py-0.2 text-[10px] rounded-full font-bold shrink-0",
                  leftColumnTab === 'tasks' ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
                )}>
                  {currentLead.tasks?.length || 0}
                </span>
              </button>
            </div>

            {/* TAB 1 CONTENT: Internal Notes */}
            {leftColumnTab === 'notes' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* Notes Feed */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 mb-3">
                  {(currentLead.notes || []).length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs italic text-center p-4">
                      <FileText className="w-6 h-6 text-muted-foreground/50 mb-1.5" />
                      <span>No internal notes yet.</span>
                    </div>
                  ) : (
                    (currentLead.notes || []).map((n) => (
                      <div key={n.id} className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5 shadow-2xs">
                        <p className="text-foreground whitespace-pre-wrap leading-relaxed">{n.content}</p>
                        <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1.5 border-t border-border">
                          <span className="font-semibold text-foreground/80">{n.author_name}</span>
                          <span>{new Date(n.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Note Input */}
                <div className="pt-2 border-t border-border space-y-2 shrink-0">
                  <textarea
                    rows={2}
                    placeholder="Write a private internal note..."
                    value={newNoteContent}
                    onChange={(e) => setNewNoteContent(e.target.value)}
                    className="w-full px-3 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground resize-none focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                  />
                  <button
                    onClick={handleAddNote}
                    disabled={!newNoteContent.trim() || isPostingNote}
                    className="w-full py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isPostingNote ? 'Posting...' : 'Post Note'}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 2 CONTENT: Tasks & Follow-up */}
            {leftColumnTab === 'tasks' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {/* Tasks List */}
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 mb-3">
                  {(currentLead.tasks || []).length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs italic text-center p-4">
                      <Calendar className="w-6 h-6 text-muted-foreground/50 mb-1.5" />
                      <span>No follow-up tasks scheduled.</span>
                    </div>
                  ) : (
                    (currentLead.tasks || []).map((t) => (
                      <div
                        key={t.id}
                        onClick={() => handleToggleTask(t)}
                        className={cn(
                          "p-2.5 rounded-xl border flex items-start space-x-2.5 cursor-pointer transition-colors",
                          t.is_completed
                            ? "bg-muted/20 border-border text-muted-foreground line-through opacity-70"
                            : "bg-card border-border hover:border-emerald-500/50 shadow-2xs text-foreground"
                        )}
                      >
                        <div
                          className={cn(
                            "w-4 h-4 rounded-md border flex items-center justify-center text-white mt-0.5 shrink-0",
                            t.is_completed ? "bg-emerald-600 border-emerald-600" : "border-border bg-muted/50"
                          )}
                        >
                          {t.is_completed && <Check className="w-3 h-3" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-foreground leading-snug">{t.title}</p>
                          {t.due_date && (
                            <span className="inline-block text-[10px] text-primary font-semibold bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20 mt-1">
                              Due: {new Date(t.due_date).toLocaleDateString([], {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                              })} at {new Date(t.due_date).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Add Task Form */}
                <div className="pt-2 border-t border-border space-y-2 shrink-0">
                  <input
                    type="text"
                    placeholder="Follow-up task title..."
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-muted/40 border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors"
                  />
                  <DateTimePicker
                    value={newTaskDate}
                    onChange={(iso) => setNewTaskDate(iso || '')}
                    placeholder="Pick date & time..."
                    placement="top"
                  />
                  <button
                    onClick={handleAddTask}
                    disabled={!newTaskTitle.trim() || isSchedulingTask}
                    className="w-full py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isSchedulingTask ? 'Scheduling...' : 'Schedule Task'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* COLUMN 2: ElevenLabs Call Logs (Full Height - 25% width) */}
          <div className="lg:col-span-3 flex flex-col h-full bg-card/70 rounded-2xl border border-border shadow-xs p-4 overflow-hidden backdrop-blur-md">
            <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-border shrink-0">
              <div className="flex items-center space-x-2">
                <div className="size-7 rounded-xl bg-violet text-white flex items-center justify-center shadow-xs">
                  <PhoneCall className="w-3.5 h-3.5" />
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-foreground">ElevenLabs Call Logs</h4>
                  <p className="text-[10px] text-muted-foreground">AI voice recordings & summaries</p>
                </div>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-medium bg-muted text-muted-foreground rounded-full border border-border">
                {sortedCallLogs.length} calls
              </span>
            </div>

            {/* Scrollable Call Logs List (Latest at Top) */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
              {sortedCallLogs.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-muted-foreground text-xs italic">
                  <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mb-2">
                    <PhoneCall className="w-5 h-5 text-primary" />
                  </div>
                  <span className="font-semibold text-foreground">No AI voice calls yet</span>
                  <span className="text-[10px] text-muted-foreground mt-1">Click "Call with ElevenLabs AI" in the header to start a call.</span>
                </div>
              ) : (
                sortedCallLogs.map((log) => {
                  const hasRecording = Boolean(log.recording_url || log.elevenlabs_conversation_id);
                  const analysisObj = (log.analysis || {}) as Record<string, any>;
                  const summaryTitle = analysisObj.summary_title;
                  const durationText = log.duration_seconds > 0 
                    ? `${Math.floor(log.duration_seconds / 60)}m ${log.duration_seconds % 60}s` 
                    : '0s';

                  return (
                    <div key={log.id} className="p-3 bg-muted/30 rounded-xl border border-border shadow-2xs space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-1.5">
                          <span
                            className={cn(
                              "text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border flex items-center gap-1",
                              log.status === 'completed' ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30" :
                              log.status === 'in-progress' ? "bg-blue-500/10 text-blue-400 border-blue-500/30 animate-pulse font-extrabold" :
                              "bg-destructive/10 text-destructive border-destructive/30"
                            )}
                          >
                            {log.status === 'in-progress' && <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-ping" />}
                            <span>{log.status === 'in-progress' ? 'In Progress...' : log.status}</span>
                          </span>
                          {hasRecording && (
                            <span title="Audio recording available" className="text-emerald-500 inline-flex items-center">
                              <Volume2 className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-muted-foreground font-medium">
                          {durationText}
                        </span>
                      </div>

                      {/* Summary / Outcome Title */}
                      {Boolean(summaryTitle) && (
                        <div className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/30 flex items-center space-x-1">
                          <span>🎯</span>
                          <span className="truncate">{String(summaryTitle)}</span>
                        </div>
                      )}

                      {log.summary && (
                        <p className="text-xs text-foreground/90 line-clamp-3 leading-relaxed">
                          <strong className="text-foreground font-semibold">Summary: </strong>
                          {log.summary}
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-1.5 border-t border-border text-[10px] text-muted-foreground">
                        <span>{new Date(log.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedCallTranscriptLog(log)}
                          className="font-bold text-primary hover:underline cursor-pointer flex items-center space-x-1"
                        >
                          <span>{hasRecording ? 'Recording & Transcript' : 'View Transcript'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* COLUMN 3: Lead Variables & Parameters (Full Height - 25% width) */}
          <div className="lg:col-span-3 flex flex-col h-full bg-card/70 rounded-2xl border border-border shadow-xs p-4 overflow-hidden backdrop-blur-md">
            <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-border shrink-0">
              <div>
                <h4 className="text-xs font-bold text-foreground flex items-center space-x-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                  <span>Lead Variables & Parameters</span>
                </h4>
                <p className="text-[10px] text-muted-foreground mt-0.5">Universal parameters across all leads</p>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-primary/10 text-primary rounded-full border border-primary/20">
                {universalKeys.length} vars
              </span>
            </div>

            {/* Scrollable Variables List */}
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 mb-2">
              {universalKeys.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 border border-dashed border-border rounded-xl bg-muted/20">
                  <SlidersHorizontal className="w-6 h-6 text-muted-foreground/50 mb-1.5" />
                  <p className="text-xs font-semibold text-foreground">No universal variables yet</p>
                  <p className="text-[10px] text-muted-foreground mt-1 max-w-[200px]">
                    Variables sent via AI agent or webhook will appear here.
                  </p>
                </div>
              ) : (
                sortedUniversalKeys.map((k) => {
                  const formattedLabel = k
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, char => char.toUpperCase());
                  const val = editCustomVariables[k] ?? '';
                  const isSet = String(val).trim() !== '';

                  return (
                    <div
                      key={k}
                      className={cn(
                        "p-2 rounded-xl border transition-all",
                        isSet
                          ? "bg-muted/40 border-border shadow-2xs hover:border-primary/40"
                          : "bg-card/50 border-dashed border-border hover:border-border/80"
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1">
                        <span className={cn("text-[11px] truncate", isSet ? "font-bold text-foreground" : "font-medium text-muted-foreground")}>
                          {formattedLabel}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[9px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border">
                            {k}
                          </span>
                          {isSet ? (
                            <span className="text-[9px] font-bold text-emerald-400 bg-emerald-500/10 px-1.5 py-0.2 rounded-full border border-emerald-500/30">
                              Set
                            </span>
                          ) : (
                            <span className="text-[9px] text-muted-foreground italic">
                              Empty
                            </span>
                          )}
                        </div>
                      </div>
                      {k === 'preferred_call_time' || k === 'call_preferred_time' || k === 'preffered_call_time' ? (
                        <div className="pt-0.5">
                          <DateTimePicker
                            value={val ? String(val) : null}
                            onChange={(iso) => setEditCustomVariables(prev => {
                              const next: Record<string, string> = { 
                                ...prev, 
                                preferred_call_time: iso || '',
                                call_preferred_time: iso || '' 
                              };
                              delete next.preffered_call_time;
                              return next;
                            })}
                            placeholder="Schedule call date & time..."
                            placement="auto"
                          />
                        </div>
                      ) : (k === 'site_visit_time' || k === 'site_visit_datetime') ? (
                        <div className="pt-0.5">
                          <DateTimePicker
                            value={val ? String(val) : null}
                            onChange={(iso) => setEditCustomVariables(prev => ({
                              ...prev,
                              site_visit_time: iso || '',
                              site_visit_datetime: iso || '',
                            }))}
                            placeholder="Select site visit date & time..."
                            placement="auto"
                          />
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={String(val)}
                          onChange={(e) => setEditCustomVariables(prev => ({ ...prev, [k]: e.target.value }))}
                          placeholder="Empty (click to set)..."
                          className="w-full px-2.5 py-1 bg-background/70 border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 font-medium transition-colors"
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Save Variables Button */}
            <div className="pt-2 border-t border-border shrink-0">
              <button
                onClick={handleSaveVariables}
                disabled={isSavingDetails}
                className="w-full py-2 bg-primary text-primary-foreground text-xs font-semibold rounded-xl shadow-sm hover:bg-primary/90 transition-all cursor-pointer disabled:opacity-50"
              >
                {isSavingDetails ? 'Saving...' : 'Save Lead Variables'}
              </button>
            </div>
          </div>

          {/* COLUMN 4: WhatsApp Live Chat Box (25% width) */}
          <div className="lg:col-span-3 flex flex-col h-full bg-card/70 rounded-2xl border border-border shadow-xs overflow-hidden backdrop-blur-md">
            {/* Chat Header */}
            <div className="px-3.5 py-2.5 border-b border-border bg-card/60 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <span className="text-xs font-semibold text-foreground">WhatsApp Chat</span>
              </div>

              <div className="flex items-center space-x-2">
                {currentLead.contact && (
                  <button
                    type="button"
                    onClick={() => setIsTemplateModalOpen(true)}
                    className="flex items-center gap-1 px-2 py-0.5 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/25 rounded-md text-[10px] font-bold transition-all cursor-pointer shadow-2xs shrink-0"
                    title="Send Pre-Approved WhatsApp Template (Available 24/7)"
                  >
                    <Sparkles className="w-3 h-3 text-primary" />
                    <span>Send Template</span>
                  </button>
                )}

                {/* AI Agent vs Human Mode Switcher */}
                <div className="flex items-center bg-muted/60 p-0.5 rounded-lg border border-border shadow-xs">
                  <button
                    type="button"
                    onClick={() => handleToggleLeadAgentMode('ai')}
                    title="AI Agent Mode: Incoming messages are forwarded to your automation webhook / AI bot"
                    className={cn(
                      "flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer",
                      leadConversation?.agent_mode !== 'human'
                        ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Bot className="w-3 h-3" />
                    <span>AI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleLeadAgentMode('human')}
                    title="Human Mode: External AI webhook is paused so you can handle this lead manually"
                    className={cn(
                      "flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer",
                      leadConversation?.agent_mode === 'human'
                        ? "bg-amber-500 text-slate-950 font-bold shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <User className="w-3 h-3" />
                    <span>Human</span>
                  </button>
                </div>

                {/* 24h Window Badge */}
                <span
                  className={cn(
                    "text-[10px] font-bold px-2 py-0.5 rounded-full border",
                    leadWindowStatus.isExpired
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  )}
                >
                  {leadWindowStatus.text}
                </span>
              </div>
            </div>

            {/* Ambient Banner if Human Mode is active */}
            {leadConversation?.agent_mode === 'human' && (
              <div className="bg-amber-500/10 border-b border-amber-500/30 px-3 py-1.5 flex items-center justify-between text-[11px] text-amber-400 shrink-0">
                <div className="flex items-center space-x-1.5 truncate">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span className="font-bold">Human Mode:</span>
                  <span className="text-amber-300 truncate">AI webhook paused</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleLeadAgentMode('ai')}
                  className="text-[10px] font-bold text-amber-400 hover:underline shrink-0 ml-2 cursor-pointer"
                >
                  Resume AI
                </button>
              </div>
            )}

            {/* Messages Feed */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-background/50">
              {leadMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-muted-foreground text-xs text-center p-4">
                  No chat messages for this contact yet.
                </div>
              ) : (
                leadMessages.map((msg, idx) => {
                  const isInbound = msg.direction === 'inbound';
                  const isTemplate = msg.message_type === 'template';
                  const showDateDivider = idx === 0 || !isSameCalendarDay(leadMessages[idx - 1]?.created_at, msg.created_at);

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateDivider && (
                        <div className="flex justify-center my-2.5 select-none w-full">
                          <span className="px-3 py-0.5 rounded-full text-[10px] font-semibold bg-muted/90 text-muted-foreground border border-border shadow-2xs backdrop-blur-xs">
                            {formatMessageDateDivider(msg.created_at)}
                          </span>
                        </div>
                      )}
                      <div
                        className={cn(
                          "flex flex-col max-w-[85%] text-xs",
                          isInbound ? "self-start items-start" : "self-end items-end ml-auto"
                        )}
                      >
                      <div
                        className={cn(
                          "px-3 py-2 rounded-2xl shadow-xs leading-relaxed break-words",
                          isInbound
                            ? "bg-card border border-border text-foreground rounded-tl-sm"
                            : msg.status === 'failed'
                            ? "bg-rose-500/10 text-foreground border border-rose-500/30 rounded-tr-sm"
                            : isTemplate
                            ? "bg-violet text-white rounded-tr-sm shadow-sm"
                            : "bg-primary/20 text-foreground border border-primary/30 rounded-tr-sm"
                        )}
                      >
                        {isTemplate && (
                          <span className={cn(
                            "block text-[9px] font-bold uppercase tracking-wider mb-0.5",
                            msg.status === 'failed' ? "text-rose-600 dark:text-rose-400" : "opacity-80"
                          )}>
                            WhatsApp Template: {msg.template_name || 'APPROVED'}
                          </span>
                        )}

                        {/* Image Attachment */}
                        {(msg.message_type === 'image' || msg.media_type?.startsWith('image/')) && msg.media_url && (
                          <div className="mb-1.5 overflow-hidden rounded-xl border border-black/10">
                            <a href={msg.media_url} target="_blank" rel="noopener noreferrer">
                              <img
                                src={msg.media_url}
                                alt="Attachment"
                                className="max-h-56 w-full object-cover hover:opacity-95 transition-opacity"
                                loading="lazy"
                              />
                            </a>
                          </div>
                        )}

                        {/* Video Attachment */}
                        {(msg.message_type === 'video' || msg.media_type?.startsWith('video/')) && msg.media_url && (
                          <div className="mb-1.5 overflow-hidden rounded-xl border border-black/10">
                            <video controls src={msg.media_url} className="max-h-56 w-full rounded-lg" />
                          </div>
                        )}

                        {/* Audio Attachment */}
                        {(msg.message_type === 'audio' || msg.media_type?.startsWith('audio/')) && msg.media_url && (
                          <div className="mb-1.5 p-2 rounded-xl bg-black/5 dark:bg-white/5 border border-black/10">
                            <audio controls src={msg.media_url} className="w-full h-8" />
                          </div>
                        )}

                        {/* Document Attachment */}
                        {(msg.message_type === 'document' || msg.media_type?.includes('pdf')) && msg.media_url && (
                          <a
                            href={msg.media_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border mb-1.5 transition-colors",
                              isInbound
                                ? "bg-muted/60 text-foreground border-border hover:bg-muted"
                                : "bg-white/20 text-white border-white/30 hover:bg-white/30"
                            )}
                          >
                            <FileText className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[170px]">Download Document</span>
                          </a>
                        )}

                        {/* Location Link */}
                        {msg.message_type === 'location' && msg.media_url && (
                          <a
                            href={msg.media_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary bg-primary/10 px-2 py-1 rounded-lg border border-primary/20 mb-1.5"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>Google Maps</span>
                            <ExternalLink className="w-2.5 h-2.5 ml-0.5" />
                          </a>
                        )}

                        {/* Body Text & AI Badges */}
                        {(() => {
                          if (!msg.body) return null;

                          // 1. Voice Note with Whisper Transcript
                          if (msg.body.startsWith('🎤 [Voice Note]: "') && msg.body.endsWith('"')) {
                            const transcript = msg.body.slice('🎤 [Voice Note]: "'.length, -1);
                            return (
                              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs">
                                <div className="flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 text-[10px] mb-0.5">
                                  <Sparkles className="w-3 h-3 text-emerald-600" />
                                  <span>Voice Note Transcript</span>
                                </div>
                                <p className="italic leading-relaxed">&ldquo;{transcript}&rdquo;</p>
                              </div>
                            );
                          }

                          // 2. Image Analysis with OpenAI Vision
                          if (msg.body.includes('📷 [Image Analysis]:')) {
                            const parts = msg.body.split('📷 [Image Analysis]:');
                            const caption = parts[0]?.trim();
                            const analysis = parts[1]?.trim();

                            return (
                              <div className="space-y-1">
                                {caption && <p className="whitespace-pre-wrap">{caption}</p>}
                                <div className="p-2 rounded-lg bg-purple-500/10 border border-purple-500/20 text-xs">
                                  <div className="flex items-center gap-1 font-bold text-purple-700 dark:text-purple-400 text-[10px] mb-0.5">
                                    <Sparkles className="w-3 h-3 text-purple-600" />
                                    <span>Vision Analysis & OCR</span>
                                  </div>
                                  <p className="leading-relaxed font-normal">{analysis}</p>
                                </div>
                              </div>
                            );
                          }

                          const displayBody = isTemplate
                            ? renderTemplateMessageBody(msg.body, msg.template_name, msg.template_data)
                            : msg.body;

                          return <p className="whitespace-pre-wrap">{displayBody}</p>;
                        })()}

                        {/* Delivery Failure Reason Banner */}
                        {msg.status === 'failed' && (
                          <div className="mt-2 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] leading-normal flex items-start gap-1.5 shadow-2xs">
                            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                            <div className="min-w-0">
                              <span className="font-bold block text-rose-800 dark:text-rose-200">WhatsApp Delivery Failed</span>
                              <span className="break-words opacity-95 text-[10px]">{msg.error_message || "Meta could not deliver this message."}</span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Time & Delivery Status */}
                      <div className="flex items-center space-x-1 text-[9px] text-muted-foreground mt-0.5 px-1">
                        <span
                          title={formatFullDateTime(msg.created_at)}
                          className="cursor-help"
                        >
                          {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>

                        {!isInbound && (
                          <span className="inline-flex items-center gap-0.5 ml-1">
                            {msg.status === 'failed' ? (
                              <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-bold" title={msg.error_message || 'Delivery Failed'}>
                                <AlertCircle className="w-3 h-3 inline shrink-0" />
                                <span>Failed</span>
                              </span>
                            ) : msg.status === 'read' ? (
                              <span className="inline-flex items-center gap-0.5" title="Read">
                                <CheckCheck className="w-3 h-3 text-sky-400 inline shrink-0" />
                                <span className="opacity-80">Read</span>
                              </span>
                            ) : msg.status === 'delivered' ? (
                              <span className="inline-flex items-center gap-0.5" title="Delivered">
                                <CheckCheck className="w-3 h-3 text-muted-foreground opacity-90 inline shrink-0" />
                                <span className="opacity-80">Delivered</span>
                              </span>
                            ) : msg.status === 'sent' ? (
                              <span className="inline-flex items-center gap-0.5" title="Sent to WhatsApp">
                                <Check className="w-3 h-3 text-muted-foreground opacity-80 inline shrink-0" />
                                <span className="opacity-75">Sent</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 opacity-75" title="Sending...">
                                <Clock className="w-2.5 h-2.5 animate-pulse inline shrink-0" />
                                <span>Sending</span>
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </React.Fragment>
                );
                })
              )}
              <div ref={leadMessagesEndRef} />
            </div>

            {/* Chat Input & Attachments & Template Sender */}
            <div className="p-2.5 border-t border-border bg-card/60 shrink-0 space-y-2">
              {leadWindowStatus.isExpired && (
                <div className="flex items-center justify-between p-2 bg-amber-500/10 border border-amber-500/30 rounded-lg text-[11px] text-amber-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                    <span className="truncate">24h Meta Window Closed</span>
                  </div>
                  {currentLead.contact && (
                    <button
                      type="button"
                      onClick={() => setIsTemplateModalOpen(true)}
                      className="px-2 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded text-[10px] font-bold shrink-0 transition-colors cursor-pointer shadow-xs flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Send Template</span>
                    </button>
                  )}
                </div>
              )}

              {/* Hidden File Input */}
              <input
                ref={leadFileInputRef}
                type="file"
                className="hidden"
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                onChange={handleLeadFileFromPc}
              />

              {/* Pending Attachment Preview Bar */}
              {leadPendingAttachment && (
                <div className="p-2 bg-muted/40 border border-border rounded-xl flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-1 duration-150">
                  <div className="flex items-center gap-2 min-w-0">
                    {leadPendingAttachment.previewUrl ? (
                      <img
                        src={leadPendingAttachment.previewUrl}
                        alt="Preview"
                        className="w-8 h-8 object-cover rounded-lg border border-border shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate max-w-[150px]">
                        {leadPendingAttachment.name}
                      </p>
                      <div className="flex items-center gap-1.5 text-[9px] text-muted-foreground">
                        {leadPendingAttachment.size && (
                          <span>
                            {(leadPendingAttachment.size / (1024 * 1024)).toFixed(2)} MB
                          </span>
                        )}
                        <span className="bg-muted text-muted-foreground px-1 py-0.2 rounded text-[8px] font-bold uppercase">
                          {leadPendingAttachment.source === 'library' ? 'Library' : 'PC'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLeadPendingAttachment(null)}
                    className="p-1 hover:bg-muted text-muted-foreground hover:text-foreground rounded-lg transition-colors cursor-pointer shrink-0"
                    title="Remove attachment"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSendLeadChatMessage} className="flex items-center space-x-1.5 relative">
                {/* Attachment Menu Button */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setIsLeadAttachMenuOpen(prev => !prev)}
                    disabled={leadWindowStatus.isExpired || isSendingLeadChat}
                    title="Attach file or media"
                    className={cn(
                      "p-1.5 rounded-xl border transition-colors cursor-pointer",
                      leadPendingAttachment
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400 font-bold"
                        : "bg-muted/50 hover:bg-muted border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  {/* Attachment Popover */}
                  {isLeadAttachMenuOpen && (
                    <div className="absolute bottom-full left-0 mb-2 w-52 bg-card rounded-xl shadow-xl border border-border p-1.5 z-50 flex flex-col gap-1 animate-in fade-in zoom-in-95 duration-100">
                      <button
                        type="button"
                        onClick={() => {
                          leadFileInputRef.current?.click();
                          setIsLeadAttachMenuOpen(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted rounded-lg text-left transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Upload from PC</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsLeadMediaPickerOpen(true);
                          setIsLeadAttachMenuOpen(false);
                        }}
                        className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted rounded-lg text-left transition-colors cursor-pointer"
                      >
                        <FolderArchive className="w-3.5 h-3.5 text-teal-500" />
                        <span>Choose from Media Library</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Permanent WhatsApp Template Picker Button (Always available 24/7) */}
                {currentLead.contact && (
                  <button
                    type="button"
                    onClick={() => setIsTemplateModalOpen(true)}
                    title="Send Pre-Approved WhatsApp Template (Available 24/7)"
                    className="p-1.5 rounded-xl border border-border bg-muted/50 hover:bg-primary/10 hover:border-primary/40 text-muted-foreground hover:text-primary transition-all cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-4 h-4 text-primary" />
                  </button>
                )}

                <input
                  type="text"
                  placeholder={
                    leadWindowStatus.isExpired
                      ? "Window closed (templates only)..."
                      : leadPendingAttachment
                      ? "Add a caption (optional)..."
                      : "Type a message..."
                  }
                  value={leadChatInput}
                  disabled={leadWindowStatus.isExpired || isSendingLeadChat}
                  onChange={(e) => setLeadChatInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 transition-colors disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={(!leadChatInput.trim() && !leadPendingAttachment) || isSendingLeadChat || leadWindowStatus.isExpired}
                  className="p-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-xl transition-colors cursor-pointer shadow-xs"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>

        </div>

      </div>

      {/* CALL TRANSCRIPT & AUDIO MODAL */}
      {selectedCallTranscriptLog && (() => {
        const audioSrc = selectedCallTranscriptLog.recording_url || (selectedCallTranscriptLog.elevenlabs_conversation_id 
          ? `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/automation-api?action=get_call_audio&conversation_id=${selectedCallTranscriptLog.elevenlabs_conversation_id}` 
          : null);

        const analysisObj = (selectedCallTranscriptLog.analysis || {}) as Record<string, any>;
        const dataCollection = (analysisObj.data_collection_results || {}) as Record<string, any>;
        const extractedVars = (analysisObj.extracted_variables || {}) as Record<string, any>;
        const allKeys = Array.from(new Set([...Object.keys(dataCollection), ...Object.keys(extractedVars)]));

        return (
          <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-in fade-in duration-150">
            <div className="bg-card text-foreground rounded-2xl shadow-2xl border border-border w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="px-5 py-3.5 border-b border-border bg-card/80 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center font-bold">
                    <PhoneCall className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Call Record • {formatPhoneNumber(selectedCallTranscriptLog.to_number)}
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Duration: {selectedCallTranscriptLog.duration_seconds > 0 ? `${Math.floor(selectedCallTranscriptLog.duration_seconds / 60)}m ${selectedCallTranscriptLog.duration_seconds % 60}s` : '0s'}
                      {' • '}
                      Status: <span className="font-semibold uppercase">{selectedCallTranscriptLog.status}</span>
                      {' • '}
                      {new Date(selectedCallTranscriptLog.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setSelectedCallTranscriptLog(null)}
                  className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                
                {/* Audio Recording Player */}
                {audioSrc ? (
                  <div className="p-3.5 bg-gradient-to-r from-slate-900 to-slate-800 rounded-xl text-white shadow-xs space-y-2 border border-border">
                    <div className="flex items-center space-x-2">
                      <Volume2 className="w-4 h-4 text-emerald-400" />
                      <span className="text-xs font-bold">Call Audio Recording</span>
                      {selectedCallTranscriptLog.recording_url && (
                        <span className="text-[9px] font-bold bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded border border-emerald-500/30">
                          Cloud Storage
                        </span>
                      )}
                    </div>
                    <audio controls className="w-full h-9 rounded-lg accent-emerald-500" preload="none">
                      <source src={audioSrc} type="audio/mpeg" />
                      Your browser does not support audio playback.
                    </audio>
                  </div>
                ) : selectedCallTranscriptLog.status === 'completed' ? (
                  <div className="p-3 bg-muted/40 rounded-xl text-muted-foreground text-xs italic text-center border border-border">
                    Audio recording is processing or not available.
                  </div>
                ) : null}

                {/* Outcome Title & Summary */}
                {(selectedCallTranscriptLog.summary || analysisObj.summary_title) && (
                  <div className="p-3.5 bg-primary/10 border border-primary/20 rounded-xl text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-primary text-[11px] uppercase tracking-wider flex items-center space-x-1">
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                        <span>AI Call Summary</span>
                      </span>
                      {Boolean(analysisObj.summary_title) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                          🎯 {String(analysisObj.summary_title)}
                        </span>
                      )}
                    </div>
                    {selectedCallTranscriptLog.summary && (
                      <p className="leading-relaxed text-foreground/90">{selectedCallTranscriptLog.summary}</p>
                    )}
                  </div>
                )}

                {/* Extracted Parameters */}
                {allKeys.length > 0 && (
                  <div className="p-3.5 bg-muted/30 border border-border rounded-xl space-y-2">
                    <span className="font-bold text-foreground text-[11px] uppercase tracking-wider block">
                      Extracted Data Points:
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {allKeys.map(k => {
                        const dcItem = dataCollection[k];
                        const val = dcItem?.value !== undefined ? dcItem.value : extractedVars[k];
                        const displayVal = typeof val === 'object' && val !== null ? JSON.stringify(val) : String(val ?? '—');
                        return (
                          <div key={k} className="p-2 bg-card rounded-lg border border-border text-xs space-y-0.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-mono text-muted-foreground">{k}</span>
                              <span className="text-[11px] font-bold text-primary">{displayVal}</span>
                            </div>
                            {dcItem?.rationale && (
                              <p className="text-[9px] text-muted-foreground italic line-clamp-2">"{dcItem.rationale}"</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Transcript Turns */}
                <div>
                  <h4 className="text-xs font-bold text-foreground mb-2">Conversation Transcript</h4>
                  <div className="space-y-2 bg-muted/30 p-3.5 rounded-xl border border-border max-h-60 overflow-y-auto">
                    {(!selectedCallTranscriptLog.transcript || selectedCallTranscriptLog.transcript.length === 0) ? (
                      <div className="text-center py-6 text-muted-foreground text-xs italic">
                        No turn-by-turn transcript recorded for this call.
                      </div>
                    ) : (
                      selectedCallTranscriptLog.transcript.map((turn, i) => (
                        <div
                          key={i}
                          className={cn(
                            "flex flex-col text-xs",
                            turn.role === 'agent' ? "items-start" : "items-end"
                          )}
                        >
                          <span className="text-[9px] font-bold text-muted-foreground mb-0.5 px-1 uppercase tracking-wider">
                            {turn.role === 'agent' ? 'ElevenLabs AI Agent' : 'Customer'}
                          </span>
                          <div
                            className={cn(
                              "max-w-[85%] px-3 py-2 rounded-xl leading-relaxed shadow-2xs",
                              turn.role === 'agent'
                                ? "bg-primary/20 text-foreground border border-primary/30"
                                : "bg-card text-foreground border border-border"
                            )}
                          >
                            {turn.message}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

              </div>

              {/* Footer */}
              <div className="p-3 border-t border-border bg-card/80 flex justify-end">
                <button
                  onClick={() => setSelectedCallTranscriptLog(null)}
                  className="px-4 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Call Dispatch Feedback Modal */}
      <CallDispatchModal
        isOpen={isCallDispatchedOpen}
        phoneNumber={currentLead.contact?.phone_number || ''}
        leadName={currentLead.contact?.name || currentLead.title}
        onClose={() => setIsCallDispatchedOpen(false)}
      />

      {/* Media Picker Modal for WhatsApp Chat Attachments */}
      <MediaPickerModal
        isOpen={isLeadMediaPickerOpen}
        onClose={() => setIsLeadMediaPickerOpen(false)}
        onSelect={handleSelectLeadMediaFromLibrary}
      />

      {/* Template Sender Modal with Full Lead Context */}
      {isTemplateModalOpen && currentLead.contact && (
        <TemplateModal
          contact={currentLead.contact}
          lead={currentLead}
          isOpen={isTemplateModalOpen}
          onClose={() => setIsTemplateModalOpen(false)}
          onSuccess={() => {
            loadLeadChat();
            if (onUpdate) onUpdate();
          }}
        />
      )}

      {/* Confirmation Modal to Delete Junk Lead */}
      <ConfirmationModal
        isOpen={isDeleteDialogOpen}
        title="Delete Junk Lead"
        message={`Are you sure you want to permanently delete "${currentLead.contact?.name || currentLead.title}"?\n\nThis will completely erase all associated data from the database, including WhatsApp chats, AI voice call logs, notes, and tasks. This action cannot be undone.`}
        confirmText="Permanently Delete Lead"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeletingLead}
        onConfirm={handleDeleteLeadPermanently}
        onCancel={() => setIsDeleteDialogOpen(false)}
      />

    </div>
  );
};
