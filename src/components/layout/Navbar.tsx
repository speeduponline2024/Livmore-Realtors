import React from 'react';
import { Search, Moon, Sun, Bell, LogOut } from 'lucide-react';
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
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  unreadCount,
  onLogout,
  onOpenNotifications,
  searchQuery = '',
  onSearchChange,
}) => {
  const { theme, toggle } = useTheme();
  const isLight = theme === 'light';

  return (
    <header className="sticky top-0 z-20 flex h-16 sm:h-20 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-xl md:px-7 transition-colors">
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
            className="size-8 rounded-full bg-violet flex items-center justify-center text-xs font-semibold text-white shadow-sm shrink-0"
            title={currentUser?.email || 'admin@livmore.online'}
          >
            LR
          </div>
          <div className="max-w-32 min-w-0">
            <p className="truncate text-xs font-medium text-foreground">
              {currentUser?.name || 'Livmore Admin'}
            </p>
            <p className="truncate text-[10px] text-muted-foreground">
              Internal Admin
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
