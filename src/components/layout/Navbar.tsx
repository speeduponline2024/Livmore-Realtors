import React from 'react';
import { Search, Moon, Sun, Bell, LogOut, Menu, Sparkles } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import type { AuthUser } from '@/lib/auth';

interface NavbarProps {
  currentUser: AuthUser | null;
  unreadCount: number;
  onLogout: () => void;
  onOpenNotifications?: () => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onToggleMobileMenu?: () => void;
  onOpenCrmAgent?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  unreadCount,
  onLogout,
  onOpenNotifications,
  searchQuery = '',
  onSearchChange,
  onToggleMobileMenu,
  onOpenCrmAgent,
}) => {
  const { theme, toggle } = useTheme();
  const isLight = theme === 'light';

  return (
    <header className="sticky top-0 z-20 flex h-16 sm:h-20 shrink-0 items-center gap-2 sm:gap-3 border-b border-border bg-background/85 px-3 sm:px-4 backdrop-blur-xl md:px-7 transition-colors">
      {/* Mobile Drawer Hamburger Button */}
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden rounded-xl text-muted-foreground hover:text-foreground shrink-0"
        onClick={onToggleMobileMenu}
        aria-label="Open mobile navigation menu"
      >
        <Menu className="size-5" />
      </Button>

      {/* Search Bar with ⌘ Space Pill */}
      <div className="relative hidden max-w-md flex-1 md:block">
        <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange?.(e.target.value)}
          placeholder="Search leads, calls, conversations…"
          className="h-10 w-full rounded-xl border border-border bg-card/60 pl-10 pr-24 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
          ⌘ Space
        </span>
      </div>

      {/* Right Controls */}
      <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
        {/* CRM Agent AI Button */}
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenCrmAgent}
          className="rounded-xl border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 hover:text-amber-400 text-xs font-bold gap-1.5 shadow-2xs cursor-pointer px-2.5 sm:px-3 transition-all hover:scale-105"
          title="Open CRM AI Agent Panel"
        >
          <Sparkles className="size-3.5 text-amber-500 animate-pulse" />
          <span className="inline">CRM Agent</span>
        </Button>

        {/* Dark / Light Mode Toggle */}
        <Button
          variant="ghost"
          size="icon"
          className="rounded-xl text-muted-foreground hover:text-foreground"
          onClick={toggle}
          aria-label="Toggle color theme"
          title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
        >
          {isLight ? <Moon className="size-4" /> : <Sun className="size-4" />}
        </Button>

        {/* Notifications Bell */}
        <Button
          variant="ghost"
          size="icon"
          className="relative rounded-xl text-muted-foreground hover:text-foreground"
          aria-label="Notifications"
          onClick={onOpenNotifications}
        >
          <Bell className="size-4" />
          {unreadCount > 0 && (
            <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-semibold text-primary-foreground leading-none py-0.5">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Button>

        {/* User Profile Chip */}
        <div className="hidden items-center gap-2.5 border-l border-border pl-3 sm:flex">
          <div 
            className="size-8 rounded-full bg-violet-600 flex items-center justify-center text-xs font-bold text-white shadow-sm shrink-0 uppercase"
            title={currentUser?.email || 'admin@livmore.online'}
          >
            {(currentUser?.name || 'A').charAt(0)}
          </div>
          <div className="max-w-36 min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">
              {currentUser?.name || 'Livmore Admin'}
            </p>
            <p className="truncate text-[10px] text-muted-foreground uppercase font-mono">
              {currentUser?.role ? `${currentUser.role} Role` : 'Admin Role'}
            </p>
          </div>
        </div>

        {/* Sign Out Button */}
        <Button
          variant="ghost"
          size="icon"
          onClick={onLogout}
          aria-label="Sign out"
          title="Sign out of command center"
          className="rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10"
        >
          <LogOut className="size-4" />
        </Button>
      </div>
    </header>
  );
};

export default Navbar;
