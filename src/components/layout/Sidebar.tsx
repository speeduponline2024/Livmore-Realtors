import React from 'react';
import { 
  LayoutDashboard,
  MessageSquare, 
  Kanban, 
  Zap, 
  Settings, 
  CheckCircle2, 
  AlertCircle,
  RefreshCw, 
  ChevronLeft,
  ChevronRight,
  PhoneCall,
  CalendarClock,
  FolderArchive,
  LogOut,
  LayoutTemplate
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MetaSettings } from '@/types/database';
import type { AuthUser } from '@/lib/auth';

export type AppTab = 'dashboard' | 'crm' | 'chat' | 'templates' | 'followups' | 'voice' | 'media' | 'automation' | 'settings';

interface SidebarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  metaSettings: MetaSettings | null;
  unreadCount: number;
  leadCount: number;
  pendingTasksCount?: number;
  onRefresh: () => void;
  isRefreshing: boolean;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  metaSettings,
  unreadCount,
  leadCount,
  pendingTasksCount = 0,
  onRefresh,
  isRefreshing,
  isCollapsed,
  setIsCollapsed,
  currentUser,
  onLogout,
}) => {
  const isConnected = metaSettings?.is_connected;

  const navItems = [
    {
      id: 'dashboard' as const,
      label: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'crm' as const,
      label: 'Lead Pipeline',
      icon: Kanban,
      badge: leadCount > 0 ? leadCount : null,
    },
    {
      id: 'chat' as const,
      label: 'Live Chat',
      icon: MessageSquare,
      badge: unreadCount > 0 ? unreadCount : null,
      isUnread: true,
    },
    {
      id: 'templates' as const,
      label: 'WhatsApp Templates',
      icon: LayoutTemplate,
    },
    {
      id: 'followups' as const,
      label: 'Follow-ups & Triggers',
      icon: CalendarClock,
      badge: pendingTasksCount > 0 ? pendingTasksCount : null,
    },
    {
      id: 'voice' as const,
      label: 'AI Voice Calls',
      icon: PhoneCall,
    },
    {
      id: 'media' as const,
      label: 'Media Library',
      icon: FolderArchive,
    },
    {
      id: 'automation' as const,
      label: 'Automation (n8n)',
      icon: Zap,
    },
    {
      id: 'settings' as const,
      label: 'Meta Setup',
      icon: Settings,
    },
  ];

  return (
    <aside
      className={cn(
        "h-screen sticky top-0 z-30 bg-sidebar border-r border-sidebar-border shadow-sm flex flex-col transition-all duration-300 select-none shrink-0 text-sidebar-foreground",
        isCollapsed ? "w-[72px]" : "w-64"
      )}
    >
      {/* Sidebar Header / Brand */}
      <div className="h-16 sm:h-20 border-b border-sidebar-border flex items-center justify-between px-3.5">
        <div className="flex items-center space-x-3 overflow-hidden">
          <div className="size-9 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary font-bold text-sm shrink-0 shadow-sm">
            LR
          </div>
          {!isCollapsed && (
            <div className="truncate min-w-0">
              <p className="font-display font-semibold text-base tracking-tight text-sidebar-foreground">Livmore</p>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium font-sans">REALTORS CRM</p>
            </div>
          )}
        </div>

        {/* Collapse Toggle Button */}
        <button
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1.5 rounded-lg text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
          title={isCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Navigation Items */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        <div className={cn("px-2 py-1 text-[11px] font-medium text-muted-foreground uppercase tracking-wider", isCollapsed && "sr-only")}>
          Workspace
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={cn(
                "w-full flex items-center rounded-xl text-xs font-medium transition-all group relative cursor-pointer",
                isCollapsed ? "justify-center py-3 px-2" : "px-3.5 py-2.5 space-x-3",
                isActive
                  ? "bg-sidebar-primary text-sidebar-primary-foreground font-semibold shadow-xs"
                  : "text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent"
              )}
              title={isCollapsed ? item.label : undefined}
            >
              <Icon className={cn("w-4 h-4 shrink-0", isActive ? "text-sidebar-primary-foreground" : "text-muted-foreground group-hover:text-sidebar-foreground")} />
              
              {!isCollapsed && (
                <span className="flex-1 text-left truncate">{item.label}</span>
              )}

              {item.badge !== null && item.badge !== undefined && (
                <span
                  className={cn(
                    "px-2 py-0.5 text-[10px] font-semibold rounded-full tabular-nums",
                    isActive
                      ? "bg-sidebar-primary-foreground text-sidebar-primary"
                      : item.isUnread
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                    isCollapsed && "absolute top-1.5 right-1.5 min-w-[16px] h-4 flex items-center justify-center text-[9px] px-1"
                  )}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer / Meta Status, Refresh & User */}
      <div className="p-3 border-t border-sidebar-border bg-sidebar/50 space-y-2">
        {/* Meta Connection Status */}
        <button
          onClick={() => setActiveTab('settings')}
          className={cn(
            "w-full flex items-center rounded-xl transition-all border",
            isCollapsed ? "justify-center p-2.5" : "px-3 py-2 space-x-2.5",
            isConnected
              ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
              : "bg-amber-500/10 text-amber-400 border-amber-500/20 hover:bg-amber-500/20"
          )}
          title={isConnected ? "Meta WhatsApp API Connected" : "Meta API Not Connected"}
        >
          <span className="relative flex h-2 w-2 shrink-0">
            <span
              className={cn(
                "animate-ping absolute inline-flex h-full w-full rounded-full opacity-75",
                isConnected ? "bg-emerald-400" : "bg-amber-400"
              )}
            />
            <span
              className={cn(
                "relative inline-flex rounded-full h-2 w-2",
                isConnected ? "bg-emerald-500" : "bg-amber-500"
              )}
            />
          </span>

          {!isCollapsed && (
            <div className="flex-1 text-left min-w-0">
              <p className="text-[11px] font-bold leading-tight truncate">
                {isConnected ? "Meta Connected" : "Connect Meta"}
              </p>
              <p className="text-[10px] text-muted-foreground truncate">
                {isConnected ? "Cloud API Active" : "Click to setup"}
              </p>
            </div>
          )}

          {!isCollapsed && (
            isConnected ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )
          )}
        </button>

        {/* Refresh button */}
        <button
          onClick={onRefresh}
          disabled={isRefreshing}
          className={cn(
            "w-full flex items-center rounded-xl text-xs font-medium text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent transition-colors",
            isCollapsed ? "justify-center p-2" : "px-3 py-2 space-x-2"
          )}
          title="Refresh Data"
        >
          <RefreshCw className={cn("w-3.5 h-3.5 shrink-0", isRefreshing && "animate-spin text-primary")} />
          {!isCollapsed && <span>Sync Data</span>}
        </button>

        {/* User Profile & Logout */}
        <div className="pt-2 border-t border-sidebar-border">
          <div className={cn("flex items-center min-w-0", isCollapsed ? "justify-center" : "justify-between")}>
            <div className={cn("flex items-center min-w-0", !isCollapsed && "space-x-2.5")}>
              <div 
                className="size-8 rounded-full bg-violet text-white font-semibold text-xs flex items-center justify-center shrink-0 shadow-sm"
                title={currentUser?.email || 'admin@livmore.online'}
              >
                LR
              </div>
              {!isCollapsed && (
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-sidebar-foreground truncate">
                    {currentUser?.name || 'Livmore Admin'}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate" title={currentUser?.email || 'admin@livmore.online'}>
                    LIVMORE REALTORS
                  </p>
                </div>
              )}
            </div>

            {!isCollapsed && onLogout && (
              <button
                onClick={onLogout}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                title="Log Out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isCollapsed && onLogout && (
            <button
              onClick={onLogout}
              className="w-full mt-2 flex justify-center p-2 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Log Out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
