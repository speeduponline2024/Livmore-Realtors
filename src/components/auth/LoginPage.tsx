import React, { useState } from 'react';
import { Mail, LockKeyhole, Eye, EyeOff, ShieldCheck, ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { loginAdmin, changeExecutivePassword, type AuthUser } from '@/lib/auth';

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // First login password reset state
  const [pendingUser, setPendingUser] = useState<AuthUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [changePasswordError, setChangePasswordError] = useState('');

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      await new Promise(resolve => setTimeout(resolve, 250));
      const result = await loginAdmin(email, password, rememberMe);

      if (result.success && result.user) {
        if (result.user.mustChangePassword) {
          setPendingUser(result.user);
        } else {
          onLoginSuccess(result.user);
        }
      } else {
        setError(result.error || 'Invalid email or password. Access denied.');
      }
    } catch {
      setError('An unexpected authentication error occurred.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordChangeSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pendingUser) return;
    setChangePasswordError('');

    if (newPassword.length < 6) {
      setChangePasswordError('New password must be at least 6 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setChangePasswordError('Passwords do not match. Please re-enter.');
      return;
    }

    setIsChangingPassword(true);
    try {
      const res = await changeExecutivePassword(pendingUser.email, newPassword);
      if (res.success) {
        onLoginSuccess({ ...pendingUser, mustChangePassword: false });
      } else {
        setChangePasswordError(res.error || 'Failed to update password.');
      }
    } catch {
      setChangePasswordError('An unexpected error occurred while updating your password.');
    } finally {
      setIsChangingPassword(false);
    }
  }

  return (
    <main className="relative flex min-h-screen overflow-hidden bg-background text-foreground select-none">
      {/* Left 54% Hero Column (Desktop) */}
      <section className="relative hidden min-h-screen w-[54%] flex-col justify-between border-r border-border p-14 lg:flex">
        <div className="absolute inset-0 bg-login-grid opacity-40 pointer-events-none" />
        
        {/* Brand Header with Real Livmore Logo */}
        <div className="relative flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Livmore Realtors"
            className="h-16 w-auto object-contain drop-shadow-sm"
          />
        </div>

        {/* Hero Pitch */}
        <div className="relative max-w-xl">
          <p className="mb-5 text-xs font-medium uppercase tracking-[0.22em] text-primary font-sans">
            LIVMORE REALTORS · LUXURY REAL ESTATE
          </p>
          <h1 className="text-4xl lg:text-6xl font-display font-semibold leading-[1.08] tracking-tight text-foreground">
            Turn every enquiry into a clear next move.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-muted-foreground font-sans">
            One intelligent command center for leads, WhatsApp conversations, AI voice calls, site visits, and bookings.
          </p>
        </div>

        {/* Live Metrics Proof */}
        <div className="relative grid grid-cols-3 gap-6 border-t border-border/80 pt-8 max-w-lg">
          {[
            ['100%', 'Real-time Live Sync'],
            ['< 3s', 'Voice & AI Dispatch'],
            ['24/7', 'Autonomous Follow-ups'],
          ].map(([value, label]) => (
            <div key={label}>
              <p className="text-2xl font-display font-semibold tabular-nums text-foreground">{value}</p>
              <p className="mt-1 text-xs text-muted-foreground font-sans">{label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Right 46% Sign-In Column */}
      <section className="flex min-h-screen flex-1 items-center justify-center px-6 py-12 relative">
        <div className="w-full max-w-md">
          {/* Mobile Header with Real Livmore Logo */}
          <div className="mb-10 flex items-center justify-center lg:hidden">
            <img
              src="/logo.png"
              alt="Livmore Realtors"
              className="h-14 w-auto object-contain"
            />
          </div>

          {/* First Login Password Change Modal */}
          {pendingUser ? (
            <div className="space-y-6">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center">
                <KeyRound className="w-6 h-6" />
              </div>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">First Login Security</span>
                <h2 className="text-2xl font-display font-semibold tracking-tight text-foreground mt-1">Set Your Permanent Password</h2>
                <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                  Welcome to Livmore Realtors, <strong>{pendingUser.name}</strong>! As required for security, please replace your initial temporary password with a new personal password.
                </p>
              </div>

              {changePasswordError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl text-xs font-medium">
                  {changePasswordError}
                </div>
              )}

              <form onSubmit={handlePasswordChangeSubmit} className="space-y-4">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-foreground">New Password</span>
                  <div className="relative">
                    <LockKeyhole className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="h-11 w-full rounded-xl border border-border bg-card/60 pl-10 pr-10 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                    >
                      {showNewPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-foreground">Confirm New Password</span>
                  <div className="relative">
                    <LockKeyhole className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="h-11 w-full rounded-xl border border-border bg-card/60 pl-10 pr-4 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                    />
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={isChangingPassword}
                  className="w-full h-11 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold rounded-xl shadow-sm transition-all flex items-center justify-center space-x-2 cursor-pointer mt-2 disabled:opacity-50"
                >
                  {isChangingPassword ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Save Password & Enter Dashboard</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </div>
          ) : (
            <>
              <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary font-sans">
                Secure workspace
              </p>
              <h2 className="mt-3 text-2xl font-display font-semibold tracking-tight text-foreground">
                Welcome back
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in to access the Livmore Realtors sales platform.
              </p>

              <form onSubmit={handleSubmit} className="mt-8 space-y-4">
                {/* Work Email */}
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold text-foreground">
                    Work email
                  </span>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="e.g. name@livmore.online"
                      autoComplete="email"
                      className="h-11 w-full rounded-xl border border-border bg-card/60 pl-10 pr-4 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                    />
                  </div>
                </label>

                {/* Password */}
                <label className="block">
                  <span className="mb-2 block text-xs font-semibold text-foreground">
                    Password
                  </span>
                  <div className="relative">
                    <LockKeyhole className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="••••••••••••"
                      autoComplete="current-password"
                      className="h-11 w-full rounded-xl border border-border bg-card/60 pl-10 pr-10 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 transition-colors cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </label>

                {/* Remember Me */}
                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) => setRememberMe(event.target.checked)}
                      className="size-4 rounded-sm border-border text-primary focus:ring-primary"
                    />
                    <span className="text-xs text-muted-foreground">Keep me signed in</span>
                  </label>
                </div>

                {/* Error Banner */}
                {error && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400 font-medium">
                    {error}
                  </div>
                )}

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 transition-all cursor-pointer disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="size-4 animate-spin text-primary-foreground" />
                  ) : (
                    <>
                      <span>Enter Command Center</span>
                      <ArrowRight className="size-4" />
                    </>
                  )}
                </button>
              </form>

              {/* Security Badge */}
              <div className="mt-8 flex items-center justify-center gap-2 text-xs text-muted-foreground/80">
                <ShieldCheck className="size-4 text-emerald-500" />
                <span>Authorized team access only. End-to-end encrypted.</span>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
};