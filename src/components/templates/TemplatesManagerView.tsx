import React, { useState, useEffect, useMemo } from 'react';
import { 
  FileText, 
  Plus, 
  Search, 
  RefreshCw, 
  CheckCircle2, 
  Clock, 
  AlertCircle, 
  Trash2, 
  Send, 
  Lock, 
  Image, 
  Video,
  ExternalLink,
  Sliders,
  AlertTriangle,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { 
  getLocalTemplates, 
  syncTemplatesWithMeta, 
  deleteMetaTemplate, 
  type StoredTemplate,
  type TemplateMappingRecord,
  fetchTemplateMappings,
  isValidHttpUrl,
} from '@/lib/templates';
import { TemplateBuilderModal } from '@/components/templates/TemplateBuilderModal';
import { TemplateMappingModal } from '@/components/templates/TemplateMappingModal';
import { CustomSelect, type SelectOption } from '@/components/ui/CustomSelect';
import { useToast } from '@/context/ToastContext';

interface TemplatesManagerViewProps {
  onTestSendTemplate?: (templateName: string) => void;
  onOpenSettings?: () => void;
}

const CATEGORY_FILTER_OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'All Categories', badge: 'All' },
  { value: 'MARKETING', label: 'Marketing', badge: 'Promos', colorDot: '#10b981' },
  { value: 'UTILITY', label: 'Utility', badge: 'Brochures', colorDot: '#3b82f6' },
  { value: 'AUTHENTICATION', label: 'Authentication', badge: 'OTPs', colorDot: '#f59e0b' },
];

export const TemplatesManagerView: React.FC<TemplatesManagerViewProps> = ({
  onTestSendTemplate,
  onOpenSettings,
}) => {
  const [templates, setTemplates] = useState<StoredTemplate[]>(() => getLocalTemplates());
  const [mappings, setMappings] = useState<Record<string, TemplateMappingRecord>>({});
  const [mappingModalTemplate, setMappingModalTemplate] = useState<StoredTemplate | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'APPROVED' | 'PENDING' | 'REJECTED'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'>('ALL');
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [deletingTemplateName, setDeletingTemplateName] = useState<string | null>(null);

  const { success: toastSuccess, error: toastError } = useToast();

  const handleSyncWithMeta = async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const updated = await syncTemplatesWithMeta();
      setTemplates(updated);
      setSyncError(null);
      toastSuccess('Synced with Meta', `Fetched ${updated.length} templates with live approval statuses.`);
    } catch (err: any) {
      console.error('Error syncing templates with Meta:', err);
      const msg = err.message || 'Could not fetch live statuses from Meta.';
      setSyncError(msg);
      toastError('Sync Failed', msg);
    } finally {
      setIsSyncing(false);
    }
  };

  const loadMappings = async () => {
    try {
      const data = await fetchTemplateMappings();
      setMappings(data);
    } catch (e) {
      console.warn('Failed to load template mappings:', e);
    }
  };

  useEffect(() => {
    // Attempt background sync on mount
    handleSyncWithMeta();
    loadMappings();
  }, []);

  const handleMappingSaved = (saved: TemplateMappingRecord) => {
    setMappings(prev => ({ ...prev, [saved.template_name]: saved }));
  };

  const handleDelete = async (templateName: string) => {
    setDeletingTemplateName(templateName);
    try {
      await deleteMetaTemplate(templateName);
      setTemplates(prev => prev.filter(t => t.name !== templateName));
      toastSuccess('Template Deleted', `Template "${templateName}" was removed.`);
    } catch (err) {
      toastError('Delete Failed', 'Failed to delete template.');
    } finally {
      setDeletingTemplateName(null);
    }
  };

  // Filtered Templates
  const filteredTemplates = useMemo(() => {
    return templates.filter(t => {
      const matchesSearch = t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            t.body_text.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;

      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;

      return true;
    });
  }, [templates, searchQuery, statusFilter, categoryFilter]);

  const [templateCurrentPage, setTemplateCurrentPage] = useState(1);
  const TEMPLATES_PER_PAGE = 9;

  useEffect(() => {
    setTemplateCurrentPage(1);
  }, [searchQuery, statusFilter, categoryFilter]);

  const totalTemplatePages = Math.max(1, Math.ceil(filteredTemplates.length / TEMPLATES_PER_PAGE));
  const paginatedTemplates = useMemo(() => {
    const start = (templateCurrentPage - 1) * TEMPLATES_PER_PAGE;
    return filteredTemplates.slice(start, start + TEMPLATES_PER_PAGE);
  }, [filteredTemplates, templateCurrentPage]);

  // Stat metrics
  const totalCount = templates.length;
  const approvedCount = templates.filter(t => t.status === 'APPROVED').length;
  const pendingCount = templates.filter(t => t.status === 'PENDING').length;
  const rejectedCount = templates.filter(t => t.status === 'REJECTED').length;

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 py-6 space-y-6 select-none">
      
      {/* Top Header */}
      <div className="ambient-glow enter-fade flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-xs uppercase tracking-[0.2em] text-primary font-bold">Messaging Engine</span>
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            <span className="text-[10px] text-muted-foreground font-mono">Meta WhatsApp Cloud API</span>
          </div>
          <h1 className="mt-1 text-2xl md:text-3xl font-display font-semibold text-foreground tracking-tight flex items-center gap-3">
            <span>WhatsApp Message Templates</span>
          </h1>
          <p className="mt-1 text-xs text-muted-foreground font-sans">
            Create pre-approved message templates with media headers, dynamic variables, and buttons for 24h re-engagement and automations.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleSyncWithMeta}
            disabled={isSyncing}
            className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors flex items-center space-x-1.5 cursor-pointer shadow-xs"
          >
            <RefreshCw className={cn("w-3.5 h-3.5", isSyncing && "animate-spin text-primary")} />
            <span>{isSyncing ? 'Syncing with Meta...' : 'Sync with Meta'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsBuilderOpen(true)}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:brightness-110 shadow-sm transition-all flex items-center space-x-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Template</span>
          </button>
        </div>
      </div>

      {/* Meta API Diagnostic & Error Troubleshooting Banner */}
      {syncError && (
        <div className="p-5 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-foreground space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start space-x-3">
              <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0 mt-0.5">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <span>Unable to fetch templates from Meta WhatsApp Cloud API</span>
                </h4>
                <p className="text-xs text-muted-foreground font-mono bg-background/60 px-2.5 py-1.5 rounded-lg border border-border inline-block break-all">
                  {syncError}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="text-muted-foreground hover:text-foreground text-xs p-1"
              title="Dismiss banner"
            >
              ✕
            </button>
          </div>

          {syncError.includes('#200') || syncError.toLowerCase().includes('permission on whatsapp business account') ? (
            <div className="p-4 rounded-xl bg-card/80 border border-border text-xs space-y-2.5">
              <p className="font-semibold text-foreground">
                Why are your 42 templates not showing?
              </p>
              <p className="text-muted-foreground leading-relaxed">
                Even though you created 42 templates in your WhatsApp Manager, your Meta <strong>System User Access Token</strong> does not have permission on your WhatsApp Business Account (WABA ID: <code className="font-mono text-primary font-bold">1004340845996284</code>). Meta requires explicitly assigning the WhatsApp Account asset to your System User with <em>Full Control</em> before templates can be retrieved via the API.
              </p>

              <div className="space-y-1.5 pt-1">
                <p className="font-bold text-foreground">How to resolve in Meta Business Suite (60 seconds):</p>
                <ol className="list-decimal list-inside space-y-1 text-muted-foreground leading-relaxed pl-1">
                  <li>
                    Open <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noreferrer" className="text-primary underline font-medium inline-flex items-center gap-0.5">Meta Business Settings &gt; System Users <ExternalLink className="w-3 h-3 inline" /></a>.
                  </li>
                  <li>
                    Click your System User (<span className="font-mono font-bold text-foreground">Arka sasmal</span>) and click <strong>Add Assets</strong> (or <strong>Assign Assets</strong>).
                  </li>
                  <li>
                    Select <strong>WhatsApp Accounts</strong> on the left, choose <span className="font-bold text-foreground">Livmore Realtors</span>, and toggle ON <strong>Full Control (Manage WhatsApp Account)</strong>. Click <strong>Save Changes</strong>.
                  </li>
                  <li>
                    Click <strong>Generate New Token</strong>, select your app (<span className="font-mono text-foreground font-bold">Hiranandani project app</span>), check <span className="font-mono font-bold text-foreground">whatsapp_business_management</span> and <span className="font-mono font-bold text-foreground">whatsapp_business_messaging</span>, and generate the token.
                  </li>
                  <li>
                    Paste the new token into <button type="button" onClick={onOpenSettings} className="text-primary underline font-bold cursor-pointer">Livmore Meta Settings</button> and click <strong>Save &amp; Connect</strong>.
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:brightness-110 transition-all cursor-pointer shadow-xs"
                  >
                    Open Meta Settings
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSyncWithMeta}
                  disabled={isSyncing}
                  className="px-3.5 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <RefreshCw className={cn("w-3 h-3", isSyncing && "animate-spin")} />
                  <span>Retry Sync</span>
                </button>
                <a
                  href="https://business.facebook.com/settings/system-users"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors inline-flex items-center gap-1.5"
                >
                  <span>Go to Meta Business Suite</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-1">
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:brightness-110 transition-all cursor-pointer shadow-xs"
                >
                  Check Meta Settings
                </button>
              )}
              <button
                type="button"
                onClick={handleSyncWithMeta}
                disabled={isSyncing}
                className="px-3.5 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <RefreshCw className={cn("w-3 h-3", isSyncing && "animate-spin")} />
                <span>Retry Sync</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* KPI Stats Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 shadow-sm">
          <span className="text-xs font-medium text-muted-foreground font-sans">Total Templates</span>
          <p className="text-4xl font-display font-semibold tabular-nums text-foreground mt-2">{totalCount}</p>
          <span className="text-[10px] text-muted-foreground mt-1 block font-sans">Active across sales pipeline</span>
        </div>

        <div className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Approved by Meta</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-emerald-500 mt-2">{approvedCount}</p>
          <span className="text-[10px] text-emerald-500/80 mt-1 block font-mono">Ready to dispatch</span>
        </div>

        <div className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Under Meta Review</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-amber-400 mt-2">{pendingCount}</p>
          <span className="text-[10px] text-amber-500/80 mt-1 block font-mono">Pending verification</span>
        </div>

        <div className="glass-panel rounded-2xl p-4.5 border border-border bg-card/70 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground font-sans">Rejected / Action Needed</span>
            <AlertCircle className="w-4 h-4 text-destructive" />
          </div>
          <p className="text-4xl font-display font-semibold tabular-nums text-destructive mt-2">{rejectedCount}</p>
          <span className="text-[10px] text-destructive/80 mt-1 block font-mono">Requires content edit</span>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <section className="glass-panel rounded-2xl p-4 border border-border bg-card/70 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search templates by name or text..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Status Tabs */}
          <div className="flex items-center gap-1 bg-muted/40 p-1 rounded-xl border border-border">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'APPROVED', label: 'Approved' },
                { id: 'PENDING', label: 'Pending' },
                { id: 'REJECTED', label: 'Rejected' },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                  statusFilter === tab.id
                    ? "bg-primary text-primary-foreground font-bold shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Category CustomSelect Dropdown */}
          <div className="w-48 shrink-0">
            <CustomSelect
              value={categoryFilter}
              onChange={(val) => setCategoryFilter(val as any)}
              options={CATEGORY_FILTER_OPTIONS}
            />
          </div>
        </div>
      </section>

      {/* Templates Cards Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredTemplates.length === 0 ? (
          <div className="col-span-full py-16 text-center glass-panel rounded-2xl border border-border p-8">
            <FileText className="w-10 h-10 text-muted-foreground mx-auto mb-2 opacity-50" />
            <h3 className="text-sm font-bold text-foreground">No templates match your filter</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
              Create a new template for Meta WhatsApp approval or clear your search criteria.
            </p>
            <button
              type="button"
              onClick={() => setIsBuilderOpen(true)}
              className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:brightness-110 transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Template</span>
            </button>
          </div>
        ) : (
          paginatedTemplates.map(template => {
            const isApproved = template.status === 'APPROVED';
            const isPending = template.status === 'PENDING';
            const isRejected = template.status === 'REJECTED';

            return (
              <div
                key={template.name}
                className="glass-panel rounded-2xl border border-border bg-card/70 shadow-sm overflow-hidden flex flex-col justify-between hover:border-primary/50 transition-all group hover:-translate-y-0.5"
              >
                {/* Card Top: Badges and Title */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <span className="px-2 py-0.5 rounded-md text-[9px] font-mono uppercase font-bold bg-muted text-muted-foreground border border-border">
                        {template.category}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[9px] font-mono font-bold bg-muted/60 text-muted-foreground border border-border">
                        {template.language}
                      </span>
                    </div>

                    <div className="flex items-center space-x-1.5">
                      {isApproved && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center gap-1 font-mono">
                          <CheckCircle2 className="w-3 h-3" /> Approved
                        </span>
                      )}
                      {isPending && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 animate-spin" /> In Review
                        </span>
                      )}
                      {isRejected && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-destructive/10 text-destructive border border-destructive/20 flex items-center gap-1 font-mono">
                          <AlertCircle className="w-3 h-3" /> Rejected
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-bold text-foreground font-mono truncate group-hover:text-primary transition-colors" title={template.name}>
                      {template.name}
                    </h3>
                  </div>

                  {/* Media Header Indicator */}
                  {template.header_type !== 'NONE' && (() => {
                    const isMediaHeader = ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(template.header_type);
                    const currentMapping = mappings[template.name];
                    const assignedUrl = currentMapping?.header_media_url || template.header_media_url;
                    const hasValidMedia = isValidHttpUrl(assignedUrl);

                    if (isMediaHeader) {
                      if (hasValidMedia) {
                        return (
                          <div className="flex items-center space-x-2.5 p-2 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              {template.header_type === 'IMAGE' && <Image className="w-4 h-4" />}
                              {template.header_type === 'VIDEO' && <Video className="w-4 h-4" />}
                              {template.header_type === 'DOCUMENT' && <FileText className="w-4 h-4" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-bold text-foreground uppercase tracking-wider font-mono">
                                  {template.header_type} Header
                                </span>
                                <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                                  ✓ Media Mapped
                                </span>
                              </div>
                              <p className="text-[11px] text-muted-foreground truncate font-mono">
                                {currentMapping?.header_filename || template.header_filename || 'Asset Assigned'}
                              </p>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div 
                          onClick={() => setMappingModalTemplate(template)}
                          className="flex items-center space-x-2.5 p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 cursor-pointer hover:bg-amber-500/15 transition-colors group/media"
                          title="Click to assign media asset from Media Library"
                        >
                          <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0 group-hover/media:scale-105 transition-transform">
                            <AlertTriangle className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider font-mono">
                                {template.header_type} Header
                              </span>
                              <span className="px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] font-bold">
                                ⚠️ Needs Media
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80 truncate font-sans">
                              Required before send • Click to map asset
                            </p>
                          </div>
                        </div>
                      );
                    }

                    // TEXT Header
                    return (
                      <div className="flex items-center space-x-2 p-2 rounded-xl bg-muted/40 border border-border">
                        <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                          <span className="font-bold text-xs font-mono">T</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] font-bold text-foreground flex items-center gap-1 uppercase tracking-wider font-mono">
                            <Lock className="w-2.5 h-2.5 text-primary" />
                            Text Header
                          </span>
                          <p className="text-[11px] text-muted-foreground truncate font-mono">
                            {template.header_text || 'Header Text'}
                          </p>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Rejection Alert if present */}
                  {isRejected && template.rejection_reason && (
                    <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-[11px] space-y-0.5">
                      <strong className="block font-semibold">Meta Rejection Reason:</strong>
                      <p className="line-clamp-2">{template.rejection_reason}</p>
                    </div>
                  )}

                  {/* Body Preview */}
                  <div className="p-3 rounded-xl bg-card border border-border text-xs text-foreground/90 leading-relaxed font-sans line-clamp-3">
                    {template.body_text}
                  </div>

                  {/* Variables & Buttons summary */}
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono pt-1">
                    <span className="flex items-center gap-1.5">
                      <span>{template.variables.length} variable{template.variables.length !== 1 ? 's' : ''}</span>
                      {template.variables.length > 0 && (
                        mappings[template.name] && Object.keys(mappings[template.name]?.variable_mappings || {}).length > 0 ? (
                          <span className="px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-500 text-[10px] font-bold">
                            Mapped
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-500 text-[10px] font-bold">
                            Needs Mapping
                          </span>
                        )
                      )}
                    </span>
                    <span>{template.buttons.length} button{template.buttons.length !== 1 ? 's' : ''}</span>
                  </div>
                </div>

                {/* Card Bottom: Action Buttons */}
                <div className="px-4 py-3 border-t border-border bg-muted/20 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setMappingModalTemplate(template)}
                    className="flex-1 py-1.5 px-3 rounded-xl border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                    title="Configure dynamic variable tokens & locked media header"
                  >
                    <Sliders className="w-3.5 h-3.5 text-primary" />
                    <span>Map Variables</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onTestSendTemplate?.(template.name)}
                    className="flex-1 py-1.5 px-3 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:brightness-110 transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(template.name)}
                    disabled={deletingTemplateName === template.name}
                    className="p-1.5 text-muted-foreground hover:text-destructive rounded-lg hover:bg-destructive/10 transition-colors cursor-pointer"
                    title="Delete template"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Templates Pagination Controls */}
      {filteredTemplates.length > 0 && (
        <div className="p-4 rounded-2xl glass-panel border border-border flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground font-medium">
            Showing <span className="font-semibold text-foreground">{(templateCurrentPage - 1) * TEMPLATES_PER_PAGE + 1}</span> to{' '}
            <span className="font-semibold text-foreground">{Math.min(templateCurrentPage * TEMPLATES_PER_PAGE, filteredTemplates.length)}</span> of{' '}
            <span className="font-semibold text-foreground">{filteredTemplates.length}</span> templates
          </div>

          {totalTemplatePages > 1 && (
            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={() => setTemplateCurrentPage(p => Math.max(1, p - 1))}
                disabled={templateCurrentPage === 1}
                className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                title="Previous Page"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              {Array.from({ length: totalTemplatePages }).map((_, idx) => {
                const pageNum = idx + 1;
                if (
                  pageNum === 1 || 
                  pageNum === totalTemplatePages || 
                  (pageNum >= templateCurrentPage - 1 && pageNum <= templateCurrentPage + 1)
                ) {
                  return (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setTemplateCurrentPage(pageNum)}
                      className={cn(
                        "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                        templateCurrentPage === pageNum
                          ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                          : "border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {pageNum}
                    </button>
                  );
                } else if (
                  (pageNum === templateCurrentPage - 2 && pageNum > 1) ||
                  (pageNum === templateCurrentPage + 2 && pageNum < totalTemplatePages)
                ) {
                  return <span key={pageNum} className="text-muted-foreground text-xs px-0.5">...</span>;
                }
                return null;
              })}

              <button
                type="button"
                onClick={() => setTemplateCurrentPage(p => Math.min(totalTemplatePages, p + 1))}
                disabled={templateCurrentPage === totalTemplatePages}
                className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                title="Next Page"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Template Variable Mapping Modal */}
      {mappingModalTemplate && (
        <TemplateMappingModal
          isOpen={Boolean(mappingModalTemplate)}
          onClose={() => setMappingModalTemplate(null)}
          template={mappingModalTemplate}
          initialMapping={mappings[mappingModalTemplate.name] || null}
          onSaved={handleMappingSaved}
        />
      )}

      {/* Template Builder Modal */}
      {isBuilderOpen && (
        <TemplateBuilderModal
          isOpen={isBuilderOpen}
          onClose={() => setIsBuilderOpen(false)}
          onCreated={(newTemplate) => {
            setTemplates(prev => [newTemplate, ...prev.filter(t => t.name !== newTemplate.name)]);
          }}
        />
      )}
    </div>
  );
};
