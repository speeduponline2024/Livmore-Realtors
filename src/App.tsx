import { useState, useEffect } from 'react';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase';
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
import { SalesTeamView } from '@/components/team/SalesTeamView';
import { AnalyticsView } from '@/components/analytics/AnalyticsView';
import { CrmAgentPanel } from '@/components/ai/CrmAgentPanel';
import { LoginPage } from '@/components/auth/LoginPage';
import { ToastProvider } from '@/context/ToastContext';
import { ThemeProvider } from '@/lib/theme';
import { Navbar } from '@/components/layout/Navbar';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { getCurrentUser, logoutAdmin, type AuthUser } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { MetaSettings, AutomationSettings, Contact } from '@/types/database';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    const saved = localStorage.getItem('livmore_active_tab');
    const validTabs: AppTab[] = ['dashboard', 'crm', 'chat', 'analytics', 'team', 'templates', 'followups', 'voice', 'media', 'automation', 'settings'];
    if (saved && validTabs.includes(saved as AppTab)) {
      return saved as AppTab;
    }
    return 'dashboard';
  });

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getCurrentUser());
  const [visitedTabs, setVisitedTabs] = useState<Set<AppTab>>(() => new Set([activeTab]));

  useEffect(() => {
    try {
      localStorage.setItem('livmore_active_tab', activeTab);
    } catch (e) {
      // ignore
    }
    setVisitedTabs(prev => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);
  const [metaSettings, setMetaSettings] = useState<MetaSettings | null>(null);
  const [automationSettings, setAutomationSettings] = useState<AutomationSettings | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [leadCount, setLeadCount] = useState(0);
  const [pendingTasksCount, setPendingTasksCount] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isCrmAgentOpen, setIsCrmAgentOpen] = useState(false);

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

        // Auto-sync active project credentials into database so pg_cron dispatcher works out-of-the-box
        if (
          SUPABASE_URL &&
          SUPABASE_ANON_KEY &&
          'supabase_project_url' in autoRes.data &&
          (autoRes.data.supabase_project_url !== SUPABASE_URL || autoRes.data.supabase_anon_key !== SUPABASE_ANON_KEY)
        ) {
          supabase
            .from('automation_settings')
            .update({
              supabase_project_url: SUPABASE_URL,
              supabase_anon_key: SUPABASE_ANON_KEY,
              updated_at: new Date().toISOString(),
            })
            .eq('id', autoRes.data.id)
            .then(() => {});
        }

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

    // Supabase Realtime subscriptions to keep badges in sync.
    // Note: Background call dispatching and 24h follow-ups are handled 24/7 natively
    // in PostgreSQL via Supabase pg_cron, completely eliminating client-side polling and browser dependencies.
    const sub = supabase
      .channel('app_global_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_leads' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_tasks' }, debouncedLoadAppState)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'meta_settings' }, debouncedLoadAppState)
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
      if (loadStateTimeout) clearTimeout(loadStateTimeout);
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
            isMobileOpen={isMobileNavOpen}
            onCloseMobile={() => setIsMobileNavOpen(false)}
          />

          {/* Main Full-Width Content Container */}
          <main className="flex-1 flex flex-col h-screen overflow-y-auto w-full min-w-0 bg-background text-foreground">
            {/* Top Command Bar / Navbar */}
            <Navbar
              currentUser={currentUser}
              unreadCount={unreadCount}
              onLogout={handleLogout}
              onToggleMobileMenu={() => setIsMobileNavOpen(!isMobileNavOpen)}
              onOpenCrmAgent={() => setIsCrmAgentOpen(true)}
            />

            {visitedTabs.has('dashboard') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'dashboard' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Dashboard Error">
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
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('chat') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'chat' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Live Chat Error">
                  <ChatView
                    selectedContactId={chatContactId}
                    onOpenCrmLead={handleOpenCrmLead}
                    onOpenTemplateModal={handleOpenTemplateModal}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('templates') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'templates' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Templates Manager Error">
                  <TemplatesManagerView
                    onTestSendTemplate={(_tplName) => {
                      setActiveTab('chat');
                    }}
                    onOpenSettings={() => setActiveTab('settings')}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('crm') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'crm' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="CRM Pipeline Error">
                  <CrmKanban
                    onOpenChat={(contactId) => {
                      setChatContactId(contactId);
                      setActiveTab('chat');
                    }}
                    highlightContactId={crmContactId}
                    highlightLeadId={crmLeadId}
                    onOpenTemplateModal={handleOpenTemplateModal}
                    currentUser={currentUser}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('analytics') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'analytics' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Analytics Error">
                  <AnalyticsView
                    onOpenChat={(contactId) => {
                      setChatContactId(contactId);
                      setActiveTab('chat');
                    }}
                    onOpenLead={(leadId) => {
                      handleOpenCrmLeadById(leadId);
                    }}
                    currentUser={currentUser}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('team') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0 p-4 sm:p-6 md:p-8", activeTab === 'team' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Sales Team Error">
                  <SalesTeamView currentUser={currentUser} />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('followups') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'followups' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Follow-ups Error">
                  <FollowupsView
                    onOpenChat={(contactId) => {
                      setChatContactId(contactId);
                      setActiveTab('chat');
                    }}
                    onOpenLead={handleOpenCrmLeadById}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('voice') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'voice' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Voice Dashboard Error">
                  <ElevenLabsView
                    onOpenLead={handleOpenCrmLeadById}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('media') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'media' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Media Library Error">
                  <MediaLibraryView />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('automation') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'automation' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Automation Hub Error">
                  <AutomationHub
                    automationSettings={automationSettings}
                    onSettingsUpdated={loadAppState}
                  />
                </ErrorBoundary>
              </div>
            )}

            {visitedTabs.has('settings') && (
              <div className={cn("flex-1 min-h-0 w-full flex flex-col min-w-0", activeTab === 'settings' ? "flex" : "hidden")}>
                <ErrorBoundary fallbackTitle="Settings Error">
                  <MetaSettingsModal
                    metaSettings={metaSettings}
                    onSettingsUpdated={loadAppState}
                  />
                </ErrorBoundary>
              </div>
            )}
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

          {/* AI CRM Agent Panel (Redesigned per brief & image1.png) */}
          <CrmAgentPanel
            isOpen={isCrmAgentOpen}
            onClose={() => setIsCrmAgentOpen(false)}
            currentUser={currentUser}
            onOpenLead={handleOpenCrmLeadById}
            onOpenChat={(contactId) => {
              setChatContactId(contactId);
              setActiveTab('chat');
            }}
          />
        </div>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
