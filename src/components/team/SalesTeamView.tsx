import React, { useState, useEffect, useMemo } from 'react';
import { 
  Users2, 
  UserPlus, 
  Search, 
  ShieldCheck, 
  ShieldAlert, 
  Shield, 
  KeyRound, 
  Copy, 
  Check, 
  RefreshCw, 
  Trash2, 
  Edit2, 
  Send, 
  ExternalLink, 
  CheckCircle2, 
  Clock, 
  Ban, 
  Power, 
  Phone, 
  Mail, 
  User, 
  Eye, 
  EyeOff, 
  Sparkles,
  Lock,
  Share2
} from 'lucide-react';
import { supabase, callAutomationApi } from '@/lib/supabase';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { canManageTeam, type AuthUser } from '@/lib/auth';
import type { SalesExecutive, UserRole } from '@/types/database';

interface SalesTeamViewProps {
  currentUser: AuthUser | null;
}

export const SalesTeamView: React.FC<SalesTeamViewProps> = ({ currentUser }) => {
  const [executives, setExecutives] = useState<SalesExecutive[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'deactivated'>('all');

  // Modal States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditingExec, setIsEditingExec] = useState<SalesExecutive | null>(null);
  const [isResetPasswordExec, setIsResetPasswordExec] = useState<SalesExecutive | null>(null);
  const [execToDelete, setExecToDelete] = useState<SalesExecutive | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Add Executive Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('editor');
  const [initialPassword, setInitialPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Generated Invitation Modal State
  const [createdInvite, setCreatedInvite] = useState<{
    name: string;
    email: string;
    phone?: string;
    token: string;
    inviteUrl: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Reset Password State
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();
  const isAdmin = canManageTeam(currentUser);

  // Fetch executives
  const fetchExecutives = async () => {
    try {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('sales_executives')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setExecutives((data as SalesExecutive[]) || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error loading sales team';
      console.error('Fetch sales team error:', err);
      toastError(`Failed to load sales team: ${msg}`);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchExecutives();

    // Subscribe to realtime updates
    const channel = supabase
      .channel('sales_executives_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_executives' }, () => {
        fetchExecutives();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Filtered executives
  const filteredExecutives = useMemo(() => {
    return executives.filter(exec => {
      const query = searchQuery.toLowerCase().trim();
      const matchesSearch = 
        !query ||
        exec.name.toLowerCase().includes(query) ||
        exec.email.toLowerCase().includes(query) ||
        (exec.phone && exec.phone.includes(query));

      const matchesRole = roleFilter === 'all' || exec.role === roleFilter;
      const matchesStatus = 
        statusFilter === 'all' ||
        (statusFilter === 'active' && exec.is_active) ||
        (statusFilter === 'deactivated' && !exec.is_active);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [executives, searchQuery, roleFilter, statusFilter]);

  // Generate random strong password
  const generateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let pass = '';
    for (let i = 0; i < 10; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setInitialPassword(pass);
    setShowPassword(true);
  };

  // Submit Add Executive
  const handleAddExecutiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      toastError('Only administrators can add sales executives.');
      return;
    }

    setFormError('');
    if (!name.trim()) {
      setFormError('Please enter the full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setFormError('Please enter a valid email address.');
      return;
    }
    if (!initialPassword || initialPassword.length < 6) {
      setFormError('Initial password must be at least 6 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await callAutomationApi({
        action: 'create_sales_executive',
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        role,
        initial_password: initialPassword.trim(),
        is_active: isActive,
        notifications_enabled: notificationsEnabled,
      });

      if (!result.success) {
        throw new Error(result.error || 'Failed to create sales executive.');
      }

      const inviteToken = result.data?.invitation_token || 'inv_' + Math.random().toString(36).slice(2);
      const inviteUrl = `${window.location.origin}/#accept-invite?token=${inviteToken}&email=${encodeURIComponent(email.trim().toLowerCase())}`;

      toastSuccess(`Sales executive ${name} added successfully!`);
      setIsAddModalOpen(false);

      // Open invitation link dialog
      setCreatedInvite({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        token: inviteToken,
        inviteUrl,
      });

      // Reset form
      setName('');
      setEmail('');
      setPhone('');
      setInitialPassword('');
      setRole('editor');
      setIsActive(true);
      setNotificationsEnabled(true);
      fetchExecutives();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save executive.';
      setFormError(msg);
      toastError(`Failed to save: ${msg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Toggle active status
  const handleToggleActive = async (exec: SalesExecutive) => {
    if (!isAdmin) {
      toastError('Only administrators can deactivate accounts.');
      return;
    }

    try {
      const newActive = !exec.is_active;
      const result = await callAutomationApi({
        action: 'update_sales_executive',
        id: exec.id,
        is_active: newActive,
      });

      if (!result.success) throw new Error(result.error);
      toastSuccess(`Account ${newActive ? 'activated' : 'deactivated'} for ${exec.name}.`);
      setExecutives(prev => prev.map(e => e.id === exec.id ? { ...e, is_active: newActive } : e));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error updating status';
      toastError(msg);
    }
  };

  // Toggle notifications
  const handleToggleNotifications = async (exec: SalesExecutive) => {
    if (!isAdmin) {
      toastError('Only administrators can update notification settings.');
      return;
    }

    try {
      const newNotif = !exec.notifications_enabled;
      const result = await callAutomationApi({
        action: 'update_sales_executive',
        id: exec.id,
        notifications_enabled: newNotif,
      });

      if (!result.success) throw new Error(result.error);
      toastSuccess(`WhatsApp notifications ${newNotif ? 'enabled' : 'paused'} for ${exec.name}.`);
      setExecutives(prev => prev.map(e => e.id === exec.id ? { ...e, notifications_enabled: newNotif } : e));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error updating notifications';
      toastError(msg);
    }
  };

  // Resend invitation
  const handleResendInvite = async (exec: SalesExecutive) => {
    try {
      const result = await callAutomationApi({
        action: 'resend_sales_executive_invitation',
        id: exec.id,
      });

      if (!result.success) throw new Error(result.error);
      const token = result.data?.invitation_token || 'inv_' + Math.random().toString(36).slice(2);
      const inviteUrl = `${window.location.origin}/#accept-invite?token=${token}&email=${encodeURIComponent(exec.email)}`;

      setCreatedInvite({
        name: exec.name,
        email: exec.email,
        phone: exec.phone || undefined,
        token,
        inviteUrl,
      });
      toastSuccess(`Fresh invitation link generated for ${exec.name}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to resend invite';
      toastError(msg);
    }
  };

  // Delete executive
  const handleConfirmDelete = async () => {
    if (!execToDelete) return;
    setIsDeleting(true);
    try {
      const result = await callAutomationApi({
        action: 'delete_sales_executive',
        id: execToDelete.id,
      });

      if (!result.success) throw new Error(result.error);
      toastSuccess(`Executive ${execToDelete.name} removed successfully.`);
      setExecutives(prev => prev.filter(e => e.id !== execToDelete.id));
      setExecToDelete(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete';
      toastError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  // Submit Password Reset
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isResetPasswordExec) return;

    if (!newPasswordInput || newPasswordInput.length < 6) {
      toastWarning('Password must be at least 6 characters.');
      return;
    }

    setIsResettingPassword(true);
    try {
      const result = await callAutomationApi({
        action: 'reset_sales_executive_password',
        id: isResetPasswordExec.id,
        new_password: newPasswordInput.trim(),
      });

      if (!result.success) throw new Error(result.error);
      toastSuccess(`Password reset for ${isResetPasswordExec.name}. User must change it on next login.`);
      setIsResetPasswordExec(null);
      setNewPasswordInput('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to reset password';
      toastError(msg);
    } finally {
      setIsResettingPassword(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2500);
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Stats */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shadow-xs">
              <Users2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-display font-bold text-foreground tracking-tight">Sales Team Management</h1>
              <p className="text-xs text-muted-foreground font-sans">
                Manage executive access, role permissions (Admin, Editor, User), initial credentials, and WhatsApp alert rosters.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => fetchExecutives()}
            className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground text-xs transition-colors cursor-pointer"
            title="Refresh list"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin text-primary")} />
          </button>

          {isAdmin && (
            <button
              onClick={() => {
                setFormError('');
                setIsAddModalOpen(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Add Executive</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="glass-panel border border-border bg-card/60 rounded-xl p-4 space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Total Team</span>
          <p className="text-2xl font-bold font-display text-foreground">{executives.length}</p>
        </div>
        <div className="glass-panel border border-border bg-card/60 rounded-xl p-4 space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Active Roster</span>
          <p className="text-2xl font-bold font-display text-emerald-500">
            {executives.filter(e => e.is_active).length}
          </p>
        </div>
        <div className="glass-panel border border-border bg-card/60 rounded-xl p-4 space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Pending Invites</span>
          <p className="text-2xl font-bold font-display text-amber-500">
            {executives.filter(e => e.invitation_status === 'pending').length}
          </p>
        </div>
        <div className="glass-panel border border-border bg-card/60 rounded-xl p-4 space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wider">Alerts Active</span>
          <p className="text-2xl font-bold font-display text-purple-500">
            {executives.filter(e => e.notifications_enabled && e.is_active).length}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, or phone…"
            className="w-full pl-9 pr-3.5 py-2 bg-background border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Role Filter */}
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as any)}
            className="px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admins</option>
            <option value="editor">Editors</option>
            <option value="user">Users (View-Only)</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>
      </div>

      {/* Executives Table */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/40 border-b border-border/80 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Executive</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Invitation</th>
                <th className="py-3 px-4">WhatsApp Alerts</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredExecutives.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    <Users2 className="w-8 h-8 text-muted-foreground/30 mx-auto mb-2" />
                    <p className="font-medium text-xs">No sales executives found matching the filters.</p>
                  </td>
                </tr>
              ) : (
                filteredExecutives.map((exec) => {
                  const roleBadge = 
                    exec.role === 'admin'
                      ? 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                      : exec.role === 'editor'
                      ? 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                      : 'bg-muted text-muted-foreground border-border';

                  return (
                    <tr key={exec.id} className="hover:bg-muted/25 transition-colors">
                      {/* Name & Avatar */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center space-x-3">
                          <div className={cn(
                            "w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs uppercase shrink-0 shadow-xs",
                            exec.role === 'admin'
                              ? "bg-purple-600/20 text-purple-400 border border-purple-500/30"
                              : exec.role === 'editor'
                              ? "bg-blue-600/20 text-blue-400 border border-blue-500/30"
                              : "bg-muted text-foreground border border-border"
                          )}>
                            {exec.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-semibold text-foreground text-xs">{exec.name}</p>
                            <p className="text-[11px] text-muted-foreground font-mono">{exec.email}</p>
                          </div>
                        </div>
                      </td>

                      {/* Role Badge */}
                      <td className="py-3.5 px-4">
                        <span className={cn("inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider", roleBadge)}>
                          {exec.role === 'admin' && <ShieldAlert className="w-3 h-3 mr-1" />}
                          {exec.role === 'editor' && <ShieldCheck className="w-3 h-3 mr-1" />}
                          {exec.role === 'user' && <Shield className="w-3 h-3 mr-1" />}
                          {exec.role}
                        </span>
                      </td>

                      {/* Contact Phone */}
                      <td className="py-3.5 px-4 font-mono text-[11px] text-muted-foreground">
                        {exec.phone ? `+${exec.phone}` : '—'}
                      </td>

                      {/* Invitation Status */}
                      <td className="py-3.5 px-4">
                        {exec.invitation_status === 'accepted' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Accepted
                          </span>
                        ) : (
                          <div className="flex items-center space-x-2">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                              <Clock className="w-3 h-3 mr-1" />
                              Pending
                            </span>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleResendInvite(exec)}
                                className="text-[10px] text-primary hover:underline font-semibold cursor-pointer"
                              >
                                Link
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Notifications Toggle */}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleNotifications(exec)}
                          disabled={!isAdmin}
                          className={cn(
                            "px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer",
                            exec.notifications_enabled
                              ? "bg-purple-500/10 border-purple-500/20 text-purple-400 hover:bg-purple-500/20"
                              : "bg-muted border-border text-muted-foreground hover:bg-muted/80",
                            !isAdmin && "opacity-60 cursor-not-allowed"
                          )}
                        >
                          {exec.notifications_enabled ? 'Active' : 'Paused'}
                        </button>
                      </td>

                      {/* Status Active / Deactivated */}
                      <td className="py-3.5 px-4">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(exec)}
                          disabled={!isAdmin}
                          className={cn(
                            "px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-all cursor-pointer",
                            exec.is_active
                              ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20"
                              : "bg-rose-500/10 border-rose-500/20 text-rose-400 hover:bg-rose-500/20",
                            !isAdmin && "opacity-60 cursor-not-allowed"
                          )}
                        >
                          {exec.is_active ? 'Active' : 'Deactivated'}
                        </button>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end space-x-1.5">
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsResetPasswordExec(exec);
                                  setNewPasswordInput('');
                                }}
                                title="Reset Initial Password"
                                className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() => setExecToDelete(exec)}
                                title="Delete Executive"
                                className="p-1.5 rounded-lg border border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/20 text-rose-400 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD EXECUTIVE MODAL (Modeled after image2.png) */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-xl overflow-hidden p-6 space-y-5 animate-in zoom-in-95 duration-150">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-primary">NEW EXEC</span>
              <h2 className="text-xl font-display font-bold text-foreground mt-0.5">Add sales exec</h2>
            </div>

            {formError && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl text-xs font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleAddExecutiveSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* NAME */}
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    NAME
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. SOUMODIP MANNA"
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                {/* ROLE */}
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    ROLE
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
                  >
                    <option value="editor">Editor (Operational)</option>
                    <option value="admin">Admin (Full Access)</option>
                    <option value="user">User (View-Only)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* PHONE */}
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    PHONE
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919564490755"
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>

                {/* EMAIL */}
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    EMAIL
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="soumodipmanna655@gmail.com"
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>

              {/* INITIAL PASSWORD */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-foreground">
                    INITIAL PASSWORD
                  </label>
                  <button
                    type="button"
                    onClick={generateRandomPassword}
                    className="text-[11px] text-primary hover:underline font-semibold flex items-center space-x-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Generate Strong</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={initialPassword}
                    onChange={(e) => setInitialPassword(e.target.value)}
                    placeholder="Set temporary password (min 6 chars)"
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground font-mono placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[10.5px] text-muted-foreground mt-1">
                  Share this password with the executive securely. They will be forced to change it on their first login.
                </p>
              </div>

              {/* CHECKBOXES */}
              <div className="space-y-2 pt-1">
                <label className="flex items-center space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="size-4 rounded-sm border-border text-primary focus:ring-primary"
                  />
                  <span className="text-xs font-medium text-foreground">Active on sales roster</span>
                </label>

                <label className="flex items-center space-x-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notificationsEnabled}
                    onChange={(e) => setNotificationsEnabled(e.target.checked)}
                    className="size-4 rounded-sm border-border text-primary focus:ring-primary"
                  />
                  <span className="text-xs font-medium text-foreground">Enable automatic WhatsApp call/visit appointment alerts</span>
                </label>
              </div>

              {/* FOOTER ACTIONS */}
              <div className="flex items-center justify-end space-x-2.5 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-2 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserPlus className="w-3.5 h-3.5" />
                  )}
                  <span>{isSubmitting ? 'Saving Exec...' : 'Add Exec'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INVITATION GENERATED MODAL */}
      {createdInvite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-xl overflow-hidden p-6 space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-display font-bold text-foreground">Executive Created Successfully!</h3>
                <p className="text-xs text-muted-foreground">Share the acceptance link with {createdInvite.name}.</p>
              </div>
            </div>

            <div className="bg-muted/40 border border-border rounded-xl p-3.5 space-y-2 text-xs">
              <span className="text-[11px] font-semibold text-muted-foreground block">Invitation Acceptance Link:</span>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  readOnly
                  value={createdInvite.inviteUrl}
                  className="flex-1 bg-background border border-border rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-foreground select-all"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(createdInvite.inviteUrl)}
                  className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold flex items-center space-x-1 cursor-pointer shrink-0"
                >
                  {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedInvite ? 'Copied!' : 'Copy'}</span>
                </button>
              </div>
            </div>

            {createdInvite.phone && (
              <a
                href={`https://wa.me/${createdInvite.phone.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi ${createdInvite.name}, you have been invited to join the Livmore Realtors sales platform. Please accept your invitation and sign in here: ${createdInvite.inviteUrl}`)}`}
                target="_blank"
                rel="noreferrer"
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-2 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Send Invitation Via WhatsApp</span>
              </a>
            )}

            <div className="text-[11px] text-muted-foreground bg-muted/20 border border-border/60 rounded-xl p-3 space-y-1">
              <p className="font-semibold text-foreground">Security Reminder:</p>
              <p>For security, the initial password is NOT included in the invitation link. Share their initial password with them separately through your direct channel.</p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCreatedInvite(null)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {isResetPasswordExec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-xl overflow-hidden p-6 space-y-4 animate-in zoom-in-95 duration-150">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-primary">ADMIN OVERRIDE</span>
              <h3 className="text-lg font-display font-bold text-foreground">Reset Password for {isResetPasswordExec.name}</h3>
              <p className="text-xs text-muted-foreground mt-1">
                Enter a new temporary password. The executive will be prompted to change it when they next log in.
              </p>
            </div>

            <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  NEW TEMPORARY PASSWORD
                </label>
                <input
                  type="text"
                  required
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsResetPasswordExec(null)}
                  className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResettingPassword}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isResettingPassword ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  <span>Save Temporary Password</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL FOR DELETION */}
      <ConfirmationModal
        isOpen={Boolean(execToDelete)}
        title="Remove Sales Executive"
        message={`Are you sure you want to permanently remove "${execToDelete?.name}" (${execToDelete?.email})?\n\nThis will revoke their access to the Livmore Realtors sales platform.`}
        confirmText="Remove Executive"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setExecToDelete(null)}
      />
    </div>
  );
};