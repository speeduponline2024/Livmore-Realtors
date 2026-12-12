import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { CrmLead, CrmStage, CrmTask } from '@/types/database';

export interface EnrichedTask extends CrmTask {
  lead?: CrmLead;
}

export const CRM_QUERY_KEYS = {
  all: ['crm'] as const,
  stages: ['crm', 'stages'] as const,
  leads: ['crm', 'leads'] as const,
  tasks: ['crm', 'tasks'] as const,
  unreadMap: ['crm', 'unread_map'] as const,
  automationSettings: ['automation_settings'] as const,
};

/**
 * Fetch all pipeline stages ordered by position
 */
export async function fetchCrmStages(): Promise<CrmStage[]> {
  const { data, error } = await supabase
    .from('crm_stages')
    .select('*')
    .order('position', { ascending: true });
  if (error) throw error;
  return data || [];
}

/**
 * Fetch all CRM leads with rich relations (contact, stage, notes, tasks, call logs)
 */
export async function fetchCrmLeads(): Promise<CrmLead[]> {
  const leads: CrmLead[] = [];
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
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
      .order('position', { ascending: true })
      .order('updated_at', { ascending: false })
      .order('id')
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = (data || []) as unknown as CrmLead[];
    leads.push(...page);
    if (page.length < pageSize) return leads;
  }
}

/**
 * Fetch all CRM tasks with associated lead information
 */
export async function fetchCrmTasks(): Promise<EnrichedTask[]> {
  const { data, error } = await supabase
    .from('crm_tasks')
    .select(`
      *,
      lead:crm_leads(
        *,
        contact:contacts(*),
        stage:crm_stages(*)
      )
    `)
    .order('due_date', { ascending: true });
  if (error) throw error;
  return (data || []) as unknown as EnrichedTask[];
}

/**
 * Fetch unread conversation counts mapped by contact_id
 */
export async function fetchUnreadMap(): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('conversations')
    .select('contact_id, unread_count')
    .gt('unread_count', 0);
  if (error) throw error;
  const map: Record<string, number> = {};
  (data || []).forEach(c => {
    if (c.contact_id && c.unread_count > 0) {
      map[c.contact_id] = c.unread_count;
    }
  });
  return map;
}

/**
 * Hook to access CRM pipeline stages with 30-min cache
 */
export function useCrmStages() {
  return useQuery({
    queryKey: CRM_QUERY_KEYS.stages,
    queryFn: fetchCrmStages,
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  });
}

/**
 * Hook to access CRM leads with 5-min cache
 */
export function useCrmLeads() {
  return useQuery({
    queryKey: CRM_QUERY_KEYS.leads,
    queryFn: fetchCrmLeads,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

/**
 * Hook to access CRM tasks with 5-min cache
 */
export function useCrmTasks() {
  return useQuery({
    queryKey: CRM_QUERY_KEYS.tasks,
    queryFn: fetchCrmTasks,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

/**
 * Hook to access unread conversation counts
 */
export function useUnreadMap() {
  return useQuery({
    queryKey: CRM_QUERY_KEYS.unreadMap,
    queryFn: fetchUnreadMap,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
  });
}

let activeCrmChannel: ReturnType<typeof supabase.channel> | null = null;
let crmSubscriberCount = 0;

/**
 * Centralized Realtime Synchronization Hook
 * Listens to database events and debounces cache invalidations
 */
export function useCrmRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const triggerDebouncedInvalidate = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: CRM_QUERY_KEYS.leads });
        queryClient.invalidateQueries({ queryKey: CRM_QUERY_KEYS.tasks });
      }, 2500);
    };

    crmSubscriberCount++;

    if (crmSubscriberCount === 1) {
      try {
        // Clean up any stale channel with this topic if it exists
        const existing = supabase.getChannels().find(c => c.topic === 'realtime:crm_shared_realtime');
        if (existing) {
          supabase.removeChannel(existing);
        }

        activeCrmChannel = supabase
          .channel('crm_shared_realtime')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, triggerDebouncedInvalidate)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_notes' }, triggerDebouncedInvalidate)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, triggerDebouncedInvalidate)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'call_logs' }, triggerDebouncedInvalidate)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, (payload) => {
            queryClient.setQueryData<Record<string, number>>(CRM_QUERY_KEYS.unreadMap, (old = {}) => {
              const next = { ...old };
              if (payload.eventType === 'DELETE') {
                const oldRec = payload.old as { contact_id?: string };
                if (oldRec?.contact_id) delete next[oldRec.contact_id];
              } else {
                const newRec = payload.new as { contact_id?: string; unread_count?: number };
                if (newRec?.contact_id) {
                  if (newRec.unread_count && newRec.unread_count > 0) {
                    next[newRec.contact_id] = newRec.unread_count;
                  } else {
                    delete next[newRec.contact_id];
                  }
                }
              }
              return next;
            });
          })
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
            const msg = payload.new as { contact_id?: string; direction?: string };
            if (msg && msg.direction === 'inbound' && msg.contact_id) {
              queryClient.setQueryData<Record<string, number>>(CRM_QUERY_KEYS.unreadMap, (old = {}) => ({
                ...old,
                [msg.contact_id!]: (old[msg.contact_id!] || 0) + 1,
              }));
            }
          });

        activeCrmChannel.subscribe();
      } catch (err) {
        console.error('[useCrmRealtimeSync] Error initializing channel:', err);
      }
    }

    return () => {
      crmSubscriberCount--;
      if (crmSubscriberCount <= 0) {
        crmSubscriberCount = 0;
        if (activeCrmChannel) {
          try {
            supabase.removeChannel(activeCrmChannel);
          } catch (e) {
            // ignore
          }
          activeCrmChannel = null;
        }
      }
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [queryClient]);
}
