import { supabase } from '@/lib/supabase';

export interface AuthUser {
  email: string;
  name: string;
  role: 'admin';
  loggedInAt: string;
}

export interface AuthSession {
  user: AuthUser;
  token: string;
  rememberMe: boolean;
}

const STORAGE_KEY = 'livmore_auth_session';

// Default Admin Credentials
export const DEFAULT_ADMIN_EMAIL = 'admin@livmore.online';
export const DEFAULT_ADMIN_PASSWORD_HASH = 'aa9634d797c44352731058e227a9c197841447760e0ec98484f31fdc66272da5'; // SHA-256 of Livmore@Estate2026!
const DEFAULT_PASSWORD_FALLBACK = 'Livmore@Estate2026!';

// Helper to compute SHA-256 in browser
async function sha256(message: string): Promise<string> {
  const msgUint8 = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Get configured admin email
 */
export function getAdminEmail(): string {
  return (import.meta.env.VITE_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).toLowerCase().trim();
}

/**
 * Authenticate single admin credentials
 */
export async function loginAdmin(
  emailInput: string,
  passwordInput: string,
  rememberMe: boolean = true
): Promise<{ success: boolean; user?: AuthUser; error?: string }> {
  const normalizedEmail = emailInput.trim().toLowerCase();
  const targetEmail = getAdminEmail();

  if (normalizedEmail !== targetEmail) {
    return {
      success: false,
      error: 'Invalid administrator email address.',
    };
  }

  // Check password against env var, SHA-256 hash, or default fallback
  const envPassword = import.meta.env.VITE_ADMIN_PASSWORD;
  const hash = await sha256(passwordInput);

  const isPasswordValid =
    (envPassword && passwordInput === envPassword) ||
    hash === DEFAULT_ADMIN_PASSWORD_HASH ||
    passwordInput === DEFAULT_PASSWORD_FALLBACK;

  if (!isPasswordValid) {
    return {
      success: false,
      error: 'Incorrect password. Please verify your credentials.',
    };
  }

  // Attempt Supabase Auth in background (optional session sync)
  try {
    await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: passwordInput,
    });
  } catch {
    // Supabase email confirmation might be pending; non-blocking for platform access
  }

  const user: AuthUser = {
    email: normalizedEmail,
    name: 'Livmore Admin',
    role: 'admin',
    loggedInAt: new Date().toISOString(),
  };

  const session: AuthSession = {
    user,
    token: btoa(`livmore_auth_${Date.now()}_${Math.random().toString(36).slice(2)}`),
    rememberMe,
  };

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

  return { success: true, user };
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
