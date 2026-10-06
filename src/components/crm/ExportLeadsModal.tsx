import React, { useState, useMemo } from 'react';
import { 
  X, 
  Download, 
  FileSpreadsheet, 
  FileText, 
  Sparkles, 
  Calendar, 
  CheckSquare, 
  Square, 
  Filter, 
  AlertCircle,
  Loader2,
  CheckCircle2
} from 'lucide-react';
import { cn, formatPhoneNumber } from '@/lib/utils';
import { getAutomationApiUrl } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import { downloadExcelWorkbook, downloadCsvFile, type LeadExportRow, type ExportAnalytics } from '@/lib/excelExport';
import type { CrmLead, CrmStage } from '@/types/database';

interface ExportLeadsModalProps {
  isOpen: boolean;
  onClose: () => void;
  leads: CrmLead[];
  stages: CrmStage[];
  activeStageFilter: string | null;
  searchQuery: string;
}

export const ExportLeadsModal: React.FC<ExportLeadsModalProps> = ({
  isOpen,
  onClose,
  leads,
  stages,
  activeStageFilter,
  searchQuery,
}) => {
  const { success: toastSuccess, error: toastError } = useToast();

  // Export Filter Controls
  const [scope, setScope] = useState<'all' | 'filtered' | 'stages'>('filtered');
  const [selectedStageIds, setSelectedStageIds] = useState<string[]>(
    () => (activeStageFilter ? [activeStageFilter] : stages.map(s => s.id))
  );
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [includeAiSummary, setIncludeAiSummary] = useState(true);
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv'>('xlsx');

  // Export Execution State
  const [isExporting, setIsExporting] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');

  // Compute eligible leads based on selected filters
  const candidateLeads = useMemo(() => {
    let list = [...leads];

    // 1. Scope filter
    if (scope === 'filtered') {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        list = list.filter(l => 
          (l.title || '').toLowerCase().includes(q) ||
          (l.contact?.name || '').toLowerCase().includes(q) ||
          (l.contact?.phone_number || '').includes(q)
        );
      }
      if (activeStageFilter) {
        list = list.filter(l => l.stage_id === activeStageFilter);
      }
    } else if (scope === 'stages') {
      list = list.filter(l => l.stage_id && selectedStageIds.includes(l.stage_id));
    }

    // 2. Date filter
    if (dateFilter !== 'all') {
      const now = new Date();
      list = list.filter(l => {
        if (!l.created_at) return true;
        const d = new Date(l.created_at);
        if (dateFilter === 'today') {
          return d.toDateString() === now.toDateString();
        } else if (dateFilter === '7days') {
          return now.getTime() - d.getTime() <= 7 * 24 * 60 * 60 * 1000;
        } else if (dateFilter === '30days') {
          return now.getTime() - d.getTime() <= 30 * 24 * 60 * 60 * 1000;
        }
        return true;
      });
    }

    return list;
  }, [leads, scope, selectedStageIds, dateFilter, activeStageFilter, searchQuery]);

  if (!isOpen) return null;

  const handleToggleStage = (stageId: string) => {
    setSelectedStageIds(prev => 
      prev.includes(stageId) 
        ? prev.filter(id => id !== stageId) 
        : [...prev, stageId]
    );
  };

  const handleSelectAllStages = () => {
    setSelectedStageIds(stages.map(s => s.id));
  };

  const handleDeselectAllStages = () => {
    setSelectedStageIds([]);
  };

  const handleExecuteExport = async () => {
    if (candidateLeads.length === 0) {
      toastError('No leads match your selected filters to export.');
      return;
    }

    setIsExporting(true);
    setProgressPercent(10);
    setStatusMessage(`Preparing ${candidateLeads.length} leads for export...`);

    const summariesMap: Record<string, {
      is_collected: boolean;
      chat_summary: string;
      call_status: string;
      call_summary: string;
      requirement: string;
    }> = {};

    try {
      if (includeAiSummary) {
        // Chunk into batches of 15 to prevent any network timeouts
        const BATCH_SIZE = 15;
        const batches: string[][] = [];
        for (let i = 0; i < candidateLeads.length; i += BATCH_SIZE) {
          batches.push(candidateLeads.slice(i, i + BATCH_SIZE).map(l => l.id));
        }

        const endpoint = getAutomationApiUrl();
        for (let idx = 0; idx < batches.length; idx++) {
          const batch = batches[idx];
          const pct = Math.round(15 + ((idx + 1) / batches.length) * 75);
          setProgressPercent(pct);
          setStatusMessage(`Analyzing conversations & briefings (Batch ${idx + 1} of ${batches.length})...`);

          try {
            const res = await fetch(endpoint, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
              },
              body: JSON.stringify({
                action: 'get_leads_chat_summaries',
                lead_ids: batch,
              }),
            });

            if (res.ok) {
              const data = await res.json();
              if (data.summaries) {
                Object.assign(summariesMap, data.summaries);
              }
            }
          } catch (batchErr) {
            console.warn('Batch summarization warning:', batchErr);
          }
        }
      }

      setProgressPercent(95);
      setStatusMessage('Assembling interactive spreadsheet...');

      // Build export rows
      const stageMap = new Map(stages.map(s => [s.id, s.name]));
      const stageDistribution: Record<string, number> = {};
      const callDistribution: Record<string, number> = {};
      let collectedCount = 0;

      const rows: LeadExportRow[] = candidateLeads.map((lead, index) => {
        const intel = summariesMap[lead.id];
        const stageName = (lead.stage_id && stageMap.get(lead.stage_id)) || 'Unassigned';

        // Distribution trackers
        stageDistribution[stageName] = (stageDistribution[stageName] || 0) + 1;

        // Date format
        const createdDate = lead.created_at 
          ? new Date(lead.created_at).toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'N/A';

        // Phone format
        const phone = lead.contact?.phone_number 
          ? formatPhoneNumber(lead.contact.phone_number)
          : 'N/A';

        // Requirement text
        let requirementText = intel?.requirement;
        if (!requirementText || requirementText === 'Unspecified') {
          const parts: string[] = [];
          if (lead.configuration) parts.push(lead.configuration);
          if (lead.budget) parts.push(`Budget: ${lead.budget}`);
          if (lead.preferred_location) parts.push(`Loc: ${lead.preferred_location}`);
          requirementText = parts.join(' | ') || lead.custom_variables?.call_agenda || 'Unspecified';
        }

        // Collected status
        const isCollected: 'Yes' | 'No' = (intel?.is_collected || lead.configuration || lead.budget) ? 'Yes' : 'No';
        if (isCollected === 'Yes') collectedCount++;

        // Call details
        const callStatus = intel?.call_status || (lead.call_status ? lead.call_status.toUpperCase() : 'NOT INITIATED');
        callDistribution[callStatus] = (callDistribution[callStatus] || 0) + 1;
        const callDetails = intel?.call_summary || 'No call records';

        // Chat summary
        const chatSummary = intel?.chat_summary || (
          includeAiSummary 
            ? 'No conversation records.' 
            : 'Chat summary skipped.'
        );

        return {
          srNo: index + 1,
          date: createdDate,
          leadName: lead.contact?.name || lead.title || 'Unassigned',
          phoneNumber: phone,
          stageName: stageName,
          requirement: requirementText,
          isCollected: isCollected,
          chatSummary: chatSummary,
          callStatus: callStatus,
          callDetails: callDetails,
        };
      });

      const analytics: ExportAnalytics = {
        totalLeads: rows.length,
        collectedCount: collectedCount,
        uncollectedCount: rows.length - collectedCount,
        stageDistribution: stageDistribution,
        callDistribution: callDistribution,
        exportedAt: new Date().toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
      };

      const dateStamp = new Date().toISOString().split('T')[0];

      if (exportFormat === 'xlsx') {
        downloadExcelWorkbook(rows, analytics, `Livmore_Leads_Export_${dateStamp}.xlsx`);
      } else {
        downloadCsvFile(rows, `Livmore_Leads_Export_${dateStamp}.csv`);
      }

      setProgressPercent(100);
      setStatusMessage('Export generated successfully!');
      toastSuccess(`Exported ${rows.length} leads successfully!`);
      
      setTimeout(() => {
        setIsExporting(false);
        onClose();
      }, 700);

    } catch (err: unknown) {
      console.error('Export error:', err);
      const msg = err instanceof Error ? err.message : 'Export failed';
      toastError(`Failed to export leads: ${msg}`);
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div 
        className="w-full max-w-xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-card/60">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">Export Leads Intelligence</h2>
              <p className="text-xs text-muted-foreground">Download interactive Excel spreadsheet with AI chat briefings</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isExporting}
            className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-accent transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 1. Export Scope */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-2">
              1. Leads Selection Scope
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setScope('filtered')}
                className={cn(
                  "flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer",
                  scope === 'filtered' 
                    ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/40 shadow-xs" 
                    : "border-border bg-card/40 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                )}
              >
                <div className="flex items-center space-x-1.5">
                  <Filter className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs font-semibold text-foreground">Current View</span>
                </div>
                <span className="text-[11px] text-muted-foreground mt-1">
                  Active search & stage filter
                </span>
              </button>

              <button
                type="button"
                onClick={() => setScope('all')}
                className={cn(
                  "flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer",
                  scope === 'all' 
                    ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/40 shadow-xs" 
                    : "border-border bg-card/40 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                )}
              >
                <div className="flex items-center space-x-1.5">
                  <CheckSquare className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs font-semibold text-foreground">All Pipeline</span>
                </div>
                <span className="text-[11px] text-muted-foreground mt-1">
                  All {leads.length} leads in database
                </span>
              </button>

              <button
                type="button"
                onClick={() => setScope('stages')}
                className={cn(
                  "flex flex-col items-start p-3 rounded-xl border text-left transition-all cursor-pointer",
                  scope === 'stages' 
                    ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/40 shadow-xs" 
                    : "border-border bg-card/40 text-muted-foreground hover:border-primary/40 hover:text-foreground"
                )}
              >
                <div className="flex items-center space-x-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-primary" />
                  <span className="text-xs font-semibold text-foreground">By Stage</span>
                </div>
                <span className="text-[11px] text-muted-foreground mt-1">
                  Select specific stages
                </span>
              </button>
            </div>
          </div>

          {/* Stage selection sub-panel if scope === 'stages' */}
          {scope === 'stages' && (
            <div className="p-3.5 rounded-xl border border-border bg-card/40 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Choose Stages to Include:</span>
                <div className="space-x-2">
                  <button 
                    type="button" 
                    onClick={handleSelectAllStages}
                    className="text-primary hover:underline text-[11px]"
                  >
                    Select All
                  </button>
                  <span className="text-muted-foreground">•</span>
                  <button 
                    type="button" 
                    onClick={handleDeselectAllStages}
                    className="text-muted-foreground hover:text-foreground text-[11px]"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                {stages.map(stage => {
                  const isChecked = selectedStageIds.includes(stage.id);
                  const count = leads.filter(l => l.stage_id === stage.id).length;
                  return (
                    <button
                      key={stage.id}
                      type="button"
                      onClick={() => handleToggleStage(stage.id)}
                      className={cn(
                        "flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs text-left transition-colors cursor-pointer",
                        isChecked 
                          ? "border-primary/50 bg-primary/10 text-foreground" 
                          : "border-border/60 bg-card/20 text-muted-foreground hover:border-border"
                      )}
                    >
                      <div className="flex items-center space-x-2 truncate">
                        {isChecked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-primary shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        )}
                        <span className="truncate">{stage.name}</span>
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-card border border-border/60 shrink-0">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 2. Date Range Filter */}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block mb-2">
              2. Date Created Range
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: 'all', label: 'All Time' },
                { id: 'today', label: 'Today' },
                { id: '7days', label: 'Last 7 Days' },
                { id: '30days', label: 'Last 30 Days' },
              ].map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateFilter(opt.id as any)}
                  className={cn(
                    "px-3 py-2 rounded-xl border text-xs font-medium transition-all cursor-pointer text-center",
                    dateFilter === opt.id
                      ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                      : "border-border bg-card/40 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Export Options & AI Briefing Toggle */}
          <div className="p-4 rounded-xl border border-border bg-card/40 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-start space-x-2.5">
                <div className="p-1.5 rounded-lg bg-primary/10 text-primary mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    Include AI WhatsApp Chat Summary
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                      GPT-4o-mini
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Generates 2-3 sentence buyer briefing, quotes, and next steps. Unresponsive leads are skipped automatically.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIncludeAiSummary(!includeAiSummary)}
                className={cn(
                  "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden",
                  includeAiSummary ? "bg-primary" : "bg-muted"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out",
                    includeAiSummary ? "translate-x-4" : "translate-x-0"
                  )}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">Export File Format:</span>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setExportFormat('xlsx')}
                  className={cn(
                    "flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors",
                    exportFormat === 'xlsx'
                      ? "border-primary bg-primary/15 text-primary font-semibold"
                      : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportFormat('csv')}
                  className={cn(
                    "flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer transition-colors",
                    exportFormat === 'csv'
                      ? "border-primary bg-primary/15 text-primary font-semibold"
                      : "border-border text-muted-foreground hover:text-foreground"
                  )}
                >
                  <FileText className="w-3.5 h-3.5 text-sky-500" />
                  <span>CSV (.csv)</span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Progress Bar during active export */}
          {isExporting && (
            <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-2 animate-in fade-in duration-150">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                  {statusMessage}
                </span>
                <span className="font-bold text-primary tabular-nums">{progressPercent}%</span>
              </div>
              <div className="w-full bg-border rounded-full h-2 overflow-hidden">
                <div 
                  className="bg-primary h-2 rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Summary Preview Count */}
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-border/80 bg-card/60 text-xs">
            <span className="text-muted-foreground">Ready to export:</span>
            <span className="font-bold text-foreground">
              {candidateLeads.length} {candidateLeads.length === 1 ? 'lead' : 'leads'} selected
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-3 px-6 py-4 border-t border-border bg-card/60">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-accent rounded-xl border border-transparent transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExecuteExport}
            disabled={isExporting || candidateLeads.length === 0}
            className="flex items-center space-x-2 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating Export...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Export {candidateLeads.length} Leads ({exportFormat.toUpperCase()})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
