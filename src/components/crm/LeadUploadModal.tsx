import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  FileSpreadsheet, 
  X, 
  CheckCircle2, 
  AlertCircle, 
  FileText, 
  Layers, 
  Check, 
  AlertTriangle,
  RefreshCw,
  ArrowRight
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { parseLeadFile, executeLeadImport, getImportErrorMessage, importFields, mapLeadRows, type LeadMapping, type ImportResult } from '@/lib/leadImport';
import { useToast } from '@/context/ToastContext';
import type { CrmStage } from '@/types/database';

interface LeadUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  onUploadSuccess?: () => void;
  stages?: CrmStage[];
}

export const LeadUploadModal: React.FC<LeadUploadModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onUploadSuccess,
  stages = [],
}) => {
  const [internalStages, setInternalStages] = useState<CrmStage[]>(stages);
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<Awaited<ReturnType<typeof parseLeadFile>> | null>(null);
  const [mapping, setMapping] = useState<LeadMapping>({});
  const [sourceFilter, setSourceFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [permissionFilter, setPermissionFilter] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [selectedStageId, setSelectedStageId] = useState<string>(stages[0]?.id || '');
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');

  useEffect(() => {
    if (stages && stages.length > 0) {
      setInternalStages(stages);
      if (!selectedStageId) setSelectedStageId(stages[0].id);
    } else {
      supabase.from('crm_stages').select('*').order('position', { ascending: true }).then(({ data }: { data: CrmStage[] | null }) => {
        if (data && data.length > 0) {
          setInternalStages(data);
          if (!selectedStageId) setSelectedStageId(data[0].id);
        }
      });
    }
  }, [stages]);

  // Import Execution State
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();
  const allRows = React.useMemo(() => mapLeadRows(sheet?.records || [], mapping), [sheet, mapping]);
  const sources = [...new Set(allRows.map(row => row.source).filter(Boolean))];
  const projects = [...new Set(allRows.map(row => String(row.custom_variables?.project || '')).filter(Boolean))];
  const parsedRows = allRows.filter(row =>
    (!sourceFilter || row.source === sourceFilter) &&
    (!projectFilter || row.custom_variables?.project === projectFilter) &&
    (!permissionFilter || row.custom_variables?.whatsapp_permission === 'opted_in'),
  );
  const validCount = parsedRows.filter(row => row.phone).length;

  if (!isOpen) return null;

  const handleFileChange = async (selectedFile: File) => {
    if (!selectedFile) return;
    const name = selectedFile.name.toLowerCase();
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
      toastWarning('Please select an Excel (.xlsx, .xls) or CSV (.csv) file.');
      return;
    }

    setFile(selectedFile);
    setIsParsing(true);
    setImportResult(null);

    try {
      const parsed = await parseLeadFile(selectedFile);
      const { rows } = parsed;
      setSheet(parsed);
      setMapping(parsed.mapping);
      setSourceFilter('');
      setProjectFilter('');
      setPermissionFilter(false);
      if (rows.length === 0) {
        toastWarning('The uploaded file appears to be empty.');
      } else {
        toastSuccess(`Parsed ${rows.length} lead row(s) from "${selectedFile.name}".`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error reading file';
      toastError(msg);
      setFile(null);
      setSheet(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleStartImport = async () => {
    if (!mapping.phone || validCount === 0) {
      toastWarning('Please upload a file with valid lead rows first.');
      return;
    }

    setIsImporting(true);
    setProgress({ current: 0, total: parsedRows.length });

    try {
      const result = await executeLeadImport(
        parsedRows,
        {
          stageId: selectedStageId || stages[0]?.id,
          duplicateMode,
          onProgress: (current, total) => {
            setProgress({ current, total });
          },
        },
        internalStages
      );

      setImportResult(result);
      toastSuccess(`Import complete: ${result.insertedCount} leads created, ${result.updatedCount} updated, ${result.skippedCount} skipped.`);
      onSuccess?.();
      onUploadSuccess?.();
    } catch (err: unknown) {
      const msg = getImportErrorMessage(err, 'Import failed.');
      toastError(`Import error: ${msg}`);
    } finally {
      setIsImporting(false);
      setProgress(null);
    }
  };

  const handleReset = () => {
    setFile(null);
    setSheet(null);
    setMapping({});
    setImportResult(null);
    setProgress(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-border flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold text-foreground">Import Leads from File</h2>
              <p className="text-xs text-muted-foreground font-sans">
                Upload Excel (.xlsx, .xls) or CSV (.csv) to import leads directly into your CRM pipeline.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            disabled={isImporting}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Result view if finished */}
          {importResult ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-start space-x-3">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-bold text-sm">Lead Import Complete!</p>
                  <p className="text-foreground">
                    Processed <strong>{importResult.totalRows}</strong> rows: created <strong>{importResult.insertedCount}</strong> new leads, updated <strong>{importResult.updatedCount}</strong> existing leads, and skipped <strong>{importResult.skippedCount}</strong> duplicate records.
                  </p>
                </div>
              </div>

              {/* Error list if any */}
              {importResult.errors.length > 0 && (
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-rose-400 flex items-center space-x-1.5">
                    <AlertCircle className="w-4 h-4" />
                    <span>Issues Encountered ({importResult.errors.length}):</span>
                  </span>
                  <div className="max-h-40 overflow-y-auto bg-muted/40 border border-border rounded-xl p-3 text-[11px] font-mono space-y-1.5 text-muted-foreground">
                    {importResult.errors.map((err, idx) => (
                      <div key={idx} className="flex items-start space-x-2">
                        <span className="text-rose-400 font-bold shrink-0">Row {err.row}:</span>
                        <span>{err.error}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold cursor-pointer"
                >
                  Import Another File
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* File Dropzone */}
              {!file ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-border hover:border-primary/50 bg-muted/20 hover:bg-muted/40 transition-all rounded-2xl p-8 text-center cursor-pointer space-y-3"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleFileChange(e.target.files[0]);
                    }}
                  />
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mx-auto shadow-xs">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-foreground">Click or Drag & Drop File Here</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">Supports Microsoft Excel (.xlsx, .xls) and CSV (.csv)</p>
                  </div>
                  <div className="inline-flex items-center space-x-1.5 text-[10px] text-muted-foreground bg-muted/60 px-2.5 py-1 rounded-full border border-border">
                    <span>Expected Columns: Name, Phone (Required), Budget, BHK, Location, Timeline, Source</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* File info card */}
                  <div className="flex items-center justify-between p-3.5 bg-muted/40 border border-border rounded-xl text-xs">
                    <div className="flex items-center space-x-3 min-w-0">
                      <FileSpreadsheet className="w-5 h-5 text-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{file.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {allRows.length} rows detected
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleReset}
                      disabled={isImporting}
                      className="text-xs text-muted-foreground hover:text-destructive font-medium cursor-pointer"
                    >
                      Change File
                    </button>
                  </div>

                  <fieldset disabled={isImporting} className="space-y-3">
                    <legend className="text-xs font-semibold mb-2">Column mapping</legend>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(Object.keys(importFields) as Array<keyof LeadMapping>).map(field => (
                        <label key={field} className="text-xs capitalize grid gap-1">
                          {field.replaceAll('_', ' ')}{field === 'phone' ? ' (required)' : ''}
                          <select className="bg-background border border-border rounded-lg p-2" value={mapping[field] || ''}
                            onChange={event => {
                              setMapping(current => ({ ...current, [field]: event.target.value }));
                              setSourceFilter('');
                              setProjectFilter('');
                            }}>
                            <option value="">Skip column</option>
                            {sheet?.headers.map(header => <option key={header}>{header}</option>)}
                          </select>
                        </label>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-end gap-3 text-xs">
                      <label className="grid gap-1">Source
                        <select aria-label="Source" className="bg-background border border-border rounded-lg p-2" value={sourceFilter} onChange={e => setSourceFilter(e.target.value)}>
                          <option value="">All sources</option>{sources.map(source => <option key={source}>{source}</option>)}
                        </select>
                      </label>
                      <label className="grid gap-1">Project
                        <select aria-label="Project" className="bg-background border border-border rounded-lg p-2" value={projectFilter} onChange={e => setProjectFilter(e.target.value)}>
                          <option value="">All projects</option>{projects.map(project => <option key={project}>{project}</option>)}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 pb-2">
                        <input type="checkbox" checked={permissionFilter} onChange={e => setPermissionFilter(e.target.checked)} />
                        WhatsApp opt-in only
                      </label>
                    </div>
                  </fieldset>

                  {/* Settings grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Destination Stage */}
                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1 flex items-center space-x-1.5">
                        <Layers className="w-3.5 h-3.5 text-primary" />
                        <span>Initial Pipeline Stage</span>
                      </label>
                      <select
                        value={selectedStageId}
                        onChange={(e) => setSelectedStageId(e.target.value)}
                        className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
                      >
                        {internalStages.map((stg) => (
                          <option key={stg.id} value={stg.id}>
                            {stg.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Duplicate Detection Mode */}
                    <div>
                      <label className="text-xs font-semibold text-foreground block mb-1 flex items-center space-x-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                        <span>Duplicate Phone Handling</span>
                      </label>
                      <select
                        value={duplicateMode}
                        onChange={(e) => setDuplicateMode(e.target.value as any)}
                        className="w-full px-3 py-2 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
                      >
                        <option value="skip">Skip Duplicates (Keep Existing Lead)</option>
                        <option value="update">Update Existing (Merge New Fields)</option>
                      </select>
                    </div>
                  </div>

                  {/* Preview Table of first 3 rows */}
                  {parsedRows.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                        Sample Data Preview (First 3 Rows):
                      </span>
                      <div className="overflow-x-auto border border-border rounded-xl bg-background/50">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-muted/40 border-b border-border text-muted-foreground font-semibold">
                            <tr>
                              <th className="py-2 px-3">Name</th>
                              <th className="py-2 px-3">Phone</th>
                              <th className="py-2 px-3">Budget</th>
                              <th className="py-2 px-3">BHK</th>
                              <th className="py-2 px-3">Location</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/60 font-mono">
                            {parsedRows.slice(0, 3).map((r, idx) => (
                              <tr key={idx}>
                                <td className="py-2 px-3 font-sans font-medium text-foreground">{r.name || '—'}</td>
                                <td className="py-2 px-3 text-muted-foreground">{r.phone ? `+${r.phone}` : '—'}</td>
                                <td className="py-2 px-3 text-muted-foreground">{r.budget || '—'}</td>
                                <td className="py-2 px-3 text-muted-foreground">{r.configuration || '—'}</td>
                                <td className="py-2 px-3 text-muted-foreground">{r.location || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Progress Bar during Import */}
                  {isImporting && progress && (
                    <div className="space-y-1.5 p-3 bg-muted/40 border border-border rounded-xl">
                      <div className="flex justify-between text-xs font-semibold text-foreground">
                        <span>Importing leads into pipeline…</span>
                        <span className="font-mono">{progress.current} / {progress.total}</span>
                      </div>
                      <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary transition-all duration-150"
                          style={{ width: `${(progress.current / progress.total) * 100}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {!importResult && (
          <div className="p-4 border-t border-border flex items-center justify-between bg-muted/10">
            <span className="text-[11px] text-muted-foreground">
              {file ? `${validCount} valid of ${parsedRows.length} selected rows` : 'Select a file to begin'}
            </span>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isImporting}
                className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStartImport}
                disabled={isImporting || isParsing || !mapping.phone || validCount === 0}
                className="px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-2 cursor-pointer disabled:opacity-50"
              >
                {isImporting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5" />
                )}
                <span>{isImporting ? 'Importing…' : `Start Import (${parsedRows.length})`}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
