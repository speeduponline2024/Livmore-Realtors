import { supabase } from '@/lib/supabase';
import type { UserRole, SalesExecutive } from '@/types/database';

export interface AuthUser {
  id?: string;
  email: string;
  name: string;
  role: UserRole;
  phone?: string | null;
  mustChangePassword?: boolean;
  loggedInAt: string;
}

export interface AuthSession {
  user: AuthUser;
  token: string;
  rememberMe: boolean;
}

const STORAGE_KEY = 'livmore_auth_session';

// Default Master Admin Credentials
export const DEFAULT_ADMIN_EMAIL = 'admin@livmore.online';
export const DEFAULT_ADMIN_PASSWORD_HASH = 'aa9634d797c44352731058e227a9c197841447760e0ec98484f31fdc66272da5'; // SHA-256 of Livmore@Estate2026!
const DEFAULT_PASSWORD_FALLBACK = 'Livmore@Estate2026!';

// Helper to compute SHA-256 in browser
export async function sha256(message: string): Promise<string> {
  const msgUint8 = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// Role-based permission guards
export const canManageTeam = (user?: AuthUser | null): boolean => user?.role === 'admin';
export const canModifySettings = (user?: AuthUser | null): boolean => user?.role === 'admin';
export const canDeleteRecords = (user?: AuthUser | null): boolean => user?.role === 'admin';
export const canEditRecords = (user?: AuthUser | null): boolean => user?.role === 'admin' || user?.role === 'editor';
export const canViewRecords = (user?: AuthUser | null): boolean => Boolean(user);

/**
 * Get configured master admin email
 */
export function getAdminEmail(): string {
  return (import.meta.env.VITE_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).toLowerCase().trim();
}

/**
 * Authenticate any user (Master Admin or Sales Executive)
 */
export async function loginAdmin(
  emailInput: string,
  passwordInput: string,
  rememberMe: boolean = true
): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  const normalizedEmail = emailInput.trim().toLowerCase();
  const masterAdminEmail = getAdminEmail();
  const hash = await sha256(passwordInput);

  // 1. Check Master Admin Credentials
  if (normalizedEmail === masterAdminEmail) {
    const envPassword = import.meta.env.VITE_ADMIN_PASSWORD;
    const isMasterPasswordValid =
      (envPassword && passwordInput === envPassword) ||
      hash === DEFAULT_ADMIN_PASSWORD_HASH ||
      passwordInput === DEFAULT_PASSWORD_FALLBACK;

    if (!isMasterPasswordValid) {
      // Check if master admin has a customized password in sales_executives table
      const { data: adminRecord } = await supabase
        .from('sales_executives')
        .select('*')
        .ilike('email', normalizedEmail)
        .maybeSingle();

      if (!adminRecord || (adminRecord.password_hash !== hash && adminRecord.password_hash !== passwordInput)) {
        return {
          success: false,
          error: 'Incorrect master admin password. Please verify credentials.',
        };
      }
    }

    const user: AuthUser = {
      id: 'master_admin',
      email: normalizedEmail,
      name: 'Livmore Admin',
      role: 'admin',
      mustChangePassword: false,
      loggedInAt: new Date().toISOString(),
    };

    const session: AuthSession = {
      user,
      token: btoa(`livmore_auth_${Date.now()}_${Math.random().toString(36).slice(2)}`),
      rememberMe,
    };

    persistSession(session, rememberMe);
    return { success: true, user };
  }

  // 2. Check Sales Executives Database Table
  try {
    const { data: executive, error: execError } = await supabase
      .from('sales_executives')
      .select('*')
      .ilike('email', normalizedEmail)
      .maybeSingle();

    if (execError) {
      console.warn('Database executive auth query error:', execError);
    }

    if (!executive) {
      return {
        success: false,
        error: 'No executive account found with this email address.',
      };
    }

    if (!executive.is_active) {
      return {
        success: false,
        error: 'Your account has been deactivated. Please contact an administrator.',
      };
    }

    // Verify password hash
    const isPasswordMatch =
      executive.password_hash === hash ||
      executive.password_hash === passwordInput; // fallback for unhashed initial passwords

    if (!isPasswordMatch) {
      return {
        success: false,
        error: 'Incorrect password. Please verify your credentials.',
      };
    }

    // Update invitation acceptance & last login timestamp
    const updates: Partial<SalesExecutive> = {
      last_login_at: new Date().toISOString(),
    };
    if (executive.invitation_status === 'pending') {
      updates.invitation_status = 'accepted';
    }

    await supabase
      .from('sales_executives')
      .update(updates)
      .eq('id', executive.id);

    const user: AuthUser = {
      id: executive.id,
      email: executive.email,
      name: executive.name,
      phone: executive.phone,
      role: executive.role,
      mustChangePassword: executive.must_change_password,
      loggedInAt: new Date().toISOString(),
    };

    const session: AuthSession = {
      user,
      token: btoa(`livmore_auth_${Date.now()}_${Math.random().toString(36).slice(2)}`),
      rememberMe,
    };

    persistSession(session, rememberMe);
    return { success: true, user };
  } catch (err) {
    console.error('Login exception:', err);
    return {
      success: false,
      error: 'An unexpected authentication error occurred. Please try again.',
    };
  }
}

function persistSession(session: AuthSession, rememberMe: boolean) {
  try {
    if (rememberMe) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (err) {
    console.error('Failed to persist auth session:', err);
  }
}

/**
 * Change executive password (for initial forced reset or user self-change)
 */
export async function changeExecutivePassword(
  email: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const hash = await sha256(newPassword);

    const { error } = await supabase
      .from('sales_executives')
      .update({
        password_hash: hash,
        must_change_password: false,
        updated_at: new Date().toISOString(),
      })
      .ilike('email', normalizedEmail);

    if (error) throw error;

    // Update active session locally
    const current = getCurrentUser();
    if (current && current.email.toLowerCase() === normalizedEmail) {
      const updatedUser: AuthUser = { ...current, mustChangePassword: false };
      const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const session = JSON.parse(raw) as AuthSession;
        session.user = updatedUser;
        if (session.rememberMe) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
        } else {
          sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
        }
      }
    }

    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update password';
    return { success: false, error: msg };
  }
}

/**
 * Get current authenticated user
 */
export function getCurrentUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (session?.user?.email) {
      return session.user;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Check if current user is authenticated
 */
export function isAuthenticated(): boolean {
  return getCurrentUser() !== null;
}

/**
 * Log out and clear stored session
 */
export async function logoutAdmin(): Promise<void> {
  try {
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    await supabase.auth.signOut();
  } catch (err) {
    console.error('Logout error:', err);
  }
}
