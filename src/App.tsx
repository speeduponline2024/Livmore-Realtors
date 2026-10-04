import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Sidebar, type AppTab } from '@/components/layout/Sidebar';
import { AnalyticsDashboardView } from '@/components/dashboard/AnalyticsDashboardView';
import { ChatView } from '@/components/chat/ChatView';
import { CrmKanban } from '@/components/crm/CrmKanban';
import { FollowupsView } from '@/components/followups/FollowupsView';
import { ElevenLabsView } from '@/components/voice/ElevenLabsView';
import { MediaLibraryView } from '@/components/media/MediaLibraryView';
import { AutomationHub } from '@/components/automation/AutomationHub';
import { MetaSettingsModal } from '@/components/settings/MetaSettingsModal';
import { TemplatesManagerView } from '@/components/templates/TemplatesManagerView';
import { TemplateModal } from '@/components/chat/TemplateModal';
import { LoginPage } from '@/components/auth/LoginPage';
import { ToastProvider } from '@/context/ToastContext';
import { ThemeProvider } from '@/lib/theme';
import { Navbar } from '@/components/layout/Navbar';
import { getCurrentUser, logoutAdmin, type AuthUser } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { MetaSettings, AutomationSettings, Contact } from '@/types/database';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const saved = localStorage.getItem('livmore_active_tab');
    const validTabs: AppTab[] = ['dashboard', 'crm', 'chat', 'templates', 'followups', 'voice', 'media', 'automation', 'settings'];
    if (saved && validTabs.includes(saved as AppTab)) {
      return saved as AppTab;
    }
    return 'dashboard';
  });

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getCurrentUser());

  useEffect(() => {
    try {
      localStorage.setItem('livmore_active_tab', activeTab);
    } catch (e) {
      // ignore
    }
  }, [activeTab]);
  const [metaSettings, setMetaSettings] = useState<MetaSettings | null>(null);
  const [automationSettings, setAutomationSettings] = useState<AutomationSettings | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [leadCount, setLeadCount] = useState(0);
  const [pendingTasksCount, setPendingTasksCount] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Jump from chat or voice to CRM
  const [crmContactId, setCrmContactId] = useState<string | null>(null);
  const [crmLeadId, setCrmLeadId] = useState<string | null>(null);

  // Jump from CRM or Follow-ups to Chat
  const [chatContactId, setChatContactId] = useState<string | null>(null);

  // Template Modal state
  const [templateContact, setTemplateContact] = useState<Contact | null>(null);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  // Fetch initial app state
  const loadAppState = async () => {
    setIsRefreshing(true);
    try {
      const [metaRes, autoRes, convsRes, leadsRes, tasksRes] = await Promise.all([
        supabase.from('meta_settings').select('*').limit(1).maybeSingle(),
        supabase.from('automation_settings').select('*').limit(1).maybeSingle(),
        supabase.from('conversations').select('unread_count'),
        supabase.from('crm_leads').select('id', { count: 'exact', head: true }),
        supabase.from('crm_tasks').select('id', { count: 'exact', head: true }).eq('is_completed', false),
      ]);

      if (metaRes.data) setMetaSettings(metaRes.data);
      if (autoRes.data) {
        setAutomationSettings(autoRes.data);
        try {
          const isPlaceholder = (u?: string | null) =>
            !u || !u.trim() || !u.trim().startsWith('http') || u.includes('webhook.n8n.cloud/webhook/livmore-followup-ai-agent');
          const rawLocal = localStorage.getItem('livmore_followup_settings_v2');
          const parsedLocal = rawLocal ? JSON.parse(rawLocal) : null;
          const localUrl = parsedLocal?.webhook_url;
          const dbUrl = autoRes.data.followup_webhook_url;

          if (!isPlaceholder(localUrl) && isPlaceholder(dbUrl)) {
            supabase
              .from('automation_settings')
              .update({
                followup_webhook_url: localUrl.trim(),
                is_followup_enabled: parsedLocal.is_enabled ?? true,
                followup_inactivity_hours: parsedLocal.inactivity_hours ?? 24,
                updated_at: new Date().toISOString(),
              })
              .eq('id', autoRes.data.id)
              .then(() => {});
          } else if (!isPlaceholder(dbUrl) && localUrl !== dbUrl) {
            localStorage.setItem(
              'livmore_followup_settings_v2',
              JSON.stringify({
                ...(parsedLocal || {}),
                webhook_url: dbUrl.trim(),
                is_enabled: autoRes.data.is_followup_enabled ?? parsedLocal?.is_enabled ?? true,
                inactivity_hours: autoRes.data.followup_inactivity_hours ?? parsedLocal?.inactivity_hours ?? 24,
              })
            );
          } else if (isPlaceholder(localUrl) && parsedLocal?.webhook_url) {
            localStorage.setItem(
              'livmore_followup_settings_v2',
              JSON.stringify({
                ...parsedLocal,
                webhook_url: '',
              })
            );
          }
        } catch {
          // ignore sync errors
        }
      }
      if (convsRes.data) {
        const totalUnread = convsRes.data.reduce((acc, c) => acc + (c.unread_count || 0), 0);
        setUnreadCount(totalUnread);
      }
      if (leadsRes.count !== null && leadsRes.count !== undefined) {
        setLeadCount(leadsRes.count);
      }
      if (tasksRes.count !== null && tasksRes.count !== undefined) {
        setPendingTasksCount(tasksRes.count);
      }
    } catch (err) {
      console.error('Error loading app state:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!currentUser) return;

    loadAppState();

    // Debounce realtime refreshes: Batch rapid database events within 2s into a single query
    let loadStateTimeout: ReturnType<typeof setTimeout> | null = null;
    const debouncedLoadAppState = () => {
      if (loadStateTimeout) clearTimeout(loadStateTimeout);
      loadStateTimeout = setTimeout(() => {
        loadAppState();
      }, 2000);
    };

    // Supabase Realtime subscriptions to keep badges in sync
    const sub = supabase
      .channel('app_global_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meta_settings' }, debouncedLoadAppState)
      .subscribe();

    // User Activity Tracking: Pause dispatcher if user has been away from desk for > 15 minutes
    let lastUserActivity = Date.now();
    const handleUserActivity = () => {
      lastUserActivity = Date.now();
    };
    window.addEventListener('mousemove', handleUserActivity, { passive: true });
    window.addEventListener('keydown', handleUserActivity, { passive: true });
    window.addEventListener('touchstart', handleUserActivity, { passive: true });

    const DISPATCHER_STORAGE_KEY = 'livmore_last_dispatcher_run_ts';
    const runCallAndFollowupDispatcher = async (force = false) => {
      // 1. Don't run background polling if tab is hidden / minimized
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      // 2. Don't run background polling if user is away/idle for > 15 minutes
      if (!force && Date.now() - lastUserActivity > 15 * 60 * 1000) {
        return;
      }
      const now = Date.now();
      const storedLastRun = Number(localStorage.getItem(DISPATCHER_STORAGE_KEY) || 0);

      // Multi-tab coordination:
      // Even if force=true (e.g. tab mounting), ensure no other tab ran within the last 45 seconds.
      // Routine interval requires at least 240 seconds (4 minutes) between runs across all tabs.
      if (now - storedLastRun < (force ? 45000 : 240000)) {
        return;
      }

      // Immediately write the lock timestamp in localStorage so other concurrent tabs waking up abort immediately
      localStorage.setItem(DISPATCHER_STORAGE_KEY, String(now));

      try {
        let localWebhookUrl = '';
        try {
          const raw = localStorage.getItem('livmore_followup_settings_v2');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.webhook_url && !parsed.webhook_url.includes('webhook.n8n.cloud/webhook/livmore-followup-ai-agent')) {
              localWebhookUrl = parsed.webhook_url.trim();
            }
          }
        } catch {}

        await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            action: 'dispatch_due_calls',
            followup_webhook_url: localWebhookUrl || undefined,
          }),
        });
      } catch {
        // silent background check
      }
    };

    runCallAndFollowupDispatcher(true);
    // Poll every 5 minutes (300,000 ms) instead of 3 minutes to drastically minimize log ingestion
    const callDispatcherInterval = setInterval(() => runCallAndFollowupDispatcher(false), 300000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        runCallAndFollowupDispatcher(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      supabase.removeChannel(sub);
      clearInterval(callDispatcherInterval);
      if (loadStateTimeout) clearTimeout(loadStateTimeout);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('mousemove', handleUserActivity);
      window.removeEventListener('keydown', handleUserActivity);
      window.removeEventListener('touchstart', handleUserActivity);
    };
  }, [currentUser]);

  const handleLogout = async () => {
    await logoutAdmin();
    setCurrentUser(null);
  };

  const handleOpenCrmLead = (contactId: string) => {
    setCrmContactId(contactId);
    setCrmLeadId(null);
    setActiveTab('crm');
  };

  const handleOpenCrmLeadById = (leadId: string) => {
    setCrmLeadId(leadId);
    setCrmContactId(null);
    setActiveTab('crm');
  };

  const handleOpenTemplateModal = (contact: Contact) => {
    setTemplateContact(contact);
    setIsTemplateModalOpen(true);
  };

  if (!currentUser) {
    return (
      <ThemeProvider>
        <ToastProvider>
          <LoginPage onLoginSuccess={(user) => setCurrentUser(user)} />
        </ToastProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <ToastProvider>
        <div className="min-h-screen flex flex-row bg-background text-foreground w-full overflow-x-hidden">
          {/* Collapsible Left Sidebar */}
          <Sidebar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            metaSettings={metaSettings}
            unreadCount={unreadCount}
            leadCount={leadCount}
            pendingTasksCount={pendingTasksCount}
            onRefresh={loadAppState}
            isRefreshing={isRefreshing}
            isCollapsed={isSidebarCollapsed}
            setIsCollapsed={setIsSidebarCollapsed}
            currentUser={currentUser}
            onLogout={handleLogout}
          />

          {/* Main Full-Width Content Container */}
          <main className="flex-1 flex flex-col h-screen overflow-y-auto w-full min-w-0 bg-background text-foreground">
            {/* Top Command Bar / Navbar */}
            <Navbar
              currentUser={currentUser}
              unreadCount={unreadCount}
              onLogout={handleLogout}
            />

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'dashboard' ? "flex" : "hidden")}>
              <AnalyticsDashboardView
                onOpenChat={(contactId) => {
                  if (contactId) setChatContactId(contactId);
                  setActiveTab('chat');
                }}
                onOpenLead={(leadId) => {
                  handleOpenCrmLeadById(leadId);
                }}
                onOpenVoice={() => setActiveTab('voice')}
                onOpenFollowups={() => setActiveTab('followups')}
                onOpenKanban={() => setActiveTab('crm')}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'chat' ? "flex" : "hidden")}>
              <ChatView
                selectedContactId={chatContactId}
                onOpenCrmLead={handleOpenCrmLead}
                onOpenTemplateModal={handleOpenTemplateModal}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'templates' ? "flex" : "hidden")}>
              <TemplatesManagerView
                onTestSendTemplate={(_tplName) => {
                  setActiveTab('chat');
                }}
                onOpenSettings={() => setActiveTab('settings')}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'crm' ? "flex" : "hidden")}>
              <CrmKanban
                onOpenChat={(contactId) => {
                  setChatContactId(contactId);
                  setActiveTab('chat');
                }}
                highlightContactId={crmContactId}
                highlightLeadId={crmLeadId}
                onOpenTemplateModal={handleOpenTemplateModal}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'followups' ? "flex" : "hidden")}>
              <FollowupsView
                onOpenChat={(contactId) => {
                  setChatContactId(contactId);
                  setActiveTab('chat');
                }}
                onOpenLead={handleOpenCrmLeadById}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'voice' ? "flex" : "hidden")}>
              <ElevenLabsView
                onOpenLead={handleOpenCrmLeadById}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'media' ? "flex" : "hidden")}>
              <MediaLibraryView />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'automation' ? "flex" : "hidden")}>
              <AutomationHub
                automationSettings={automationSettings}
                onSettingsUpdated={loadAppState}
              />
            </div>

            <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'settings' ? "flex" : "hidden")}>
              <MetaSettingsModal
                metaSettings={metaSettings}
                onSettingsUpdated={loadAppState}
              />
            </div>
          </main>

          {/* Template Sender Modal */}
          {isTemplateModalOpen && (
            <TemplateModal
              contact={templateContact}
              isOpen={isTemplateModalOpen}
              onClose={() => setIsTemplateModalOpen(false)}
              onSuccess={() => {
                loadAppState();
              }}
            />
          )}
        </div>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
