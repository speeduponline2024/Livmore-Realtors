import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail, Loader2 } from 'lucide-react';
import { loginAdmin, getAdminEmail, type AuthUser } from '@/lib/auth';
import { Button } from '@/components/ui/button';

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const defaultEmail = getAdminEmail();
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      // Smooth micro-delay for UX
      await new Promise(resolve => setTimeout(resolve, 250));

      const result = await loginAdmin(email, password, rememberMe);

      if (result.success && result.user) {
        onLoginSuccess(result.user);
      } else {
        setError(result.error || 'Invalid email or password. Access denied.');
      }
    } catch {
      setError('An unexpected authentication error occurred.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen overflow-hidden bg-background text-foreground select-none">
      {/* Left 54% Hero Column (Desktop) */}
      <section className="relative hidden min-h-screen w-[54%] flex-col justify-between border-r border-border p-14 lg:flex">
        <div className="absolute inset-0 bg-login-grid opacity-40 pointer-events-none" />
        
        {/* Brand Header */}
        <div className="relative flex items-center gap-3">
          <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 border border-primary/25 text-primary font-bold text-xl shadow-sm">
            LR
          </div>
          <div>
            <p className="font-display font-semibold text-lg tracking-tight text-foreground">Livmore Realtors</p>
            <p className="text-xs text-muted-foreground uppercase tracking-wider font-sans font-medium">AI SALES SYSTEM</p>
          </div>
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

        {/* Platform Capability Metrics */}
        <div className="relative grid grid-cols-3 gap-6 border-t border-border pt-8">
          {[
            ['100%', 'Real-Time Sync'],
            ['AI Voice', 'Conversational'],
            ['WhatsApp', 'Cloud API'],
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
          {/* Mobile Header */}
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <div className="flex size-14 items-center justify-center rounded-xl bg-primary/10 border border-primary/25 text-primary font-bold text-2xl shadow-sm">
              LR
            </div>
            <div>
              <span className="text-lg font-display font-semibold text-foreground">Livmore Realtors</span>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-sans">AI SALES SYSTEM</p>
            </div>
          </div>

          <p className="text-xs font-medium uppercase tracking-[0.2em] text-primary font-sans">
            Secure workspace
          </p>
          <h2 className="mt-3 text-2xl font-display font-semibold tracking-tight text-foreground">
            Welcome back
          </h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Sign in to access the Livmore Realtors command center.
          </p>

          <form onSubmit={handleSubmit} className="mt-9 space-y-5">
            {/* Work Email */}
            <label className="block">
              <span className="mb-2 block text-sm text-muted-foreground">
                Work email
              </span>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="admin@livmore.online"
                  autoComplete="email"
                  className="h-12 w-full rounded-xl border border-border bg-card/60 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                />
              </div>
            </label>

            {/* Password */}
            <label className="block">
              <span className="mb-2 block text-sm text-muted-foreground">
                Password
              </span>
              <div className="relative">
                <LockKeyhole className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="h-12 w-full rounded-xl border border-border bg-card/60 pl-10 pr-11 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none p-1 rounded-md"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>

            {/* Remember Me */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-border bg-card/60 text-primary focus:ring-primary cursor-pointer accent-[#BAF91A]"
                />
                <span>Remember me on this browser</span>
              </label>
            </div>

            {/* Error Banner */}
            {error && (
              <p className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive animate-in fade-in duration-150">
                {error}
              </p>
            )}

            {/* Submit Button */}
            <Button
              type="submit"
              variant="premium"
              className="h-12 w-full rounded-xl text-sm font-semibold flex items-center justify-center gap-2"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin text-primary-foreground" />
                  <span>Signing in…</span>
                </>
              ) : (
                <>
                  <span>Enter command center</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>

          <p className="mt-8 text-center text-xs text-muted-foreground">
            Access is managed by your Livmore Realtors administrator.
          </p>
        </div>
      </section>
    </main>
  );
};

export default LoginPage;
