import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  FileSpreadsheet, 
  CheckCircle2, 
  AlertCircle, 
  Layers, 
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  Kanban
} from 'lucide-react';
import { parseLeadFile, executeLeadImport, getImportErrorMessage, type RawLeadRow, type ImportResult } from '@/lib/leadImport';
import { supabase } from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';
import type { CrmStage } from '@/types/database';

interface UploadLeadsViewProps {
  onGoToPipeline: () => void;
}

export const UploadLeadsView: React.FC<UploadLeadsViewProps> = ({ onGoToPipeline }) => {
  const [stages, setStages] = useState<CrmStage[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<RawLeadRow[]>([]);
  const [selectedStageId, setSelectedStageId] = useState<string>('');
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('skip');

  // Execution state
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();

  useEffect(() => {
    supabase
      .from('crm_stages')
      .select('*')
      .order('position', { ascending: true })
      .then(({ data }) => {
        if (data && data.length > 0) {
          setStages(data);
          setSelectedStageId(data[0].id);
        }
      });
  }, []);

  const handleFileChange = async (selectedFile: File) => {
    if (!selectedFile) return;
    const name = selectedFile.name.toLowerCase();
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
      toastWarning('Please select an Excel (.xlsx, .xls) or CSV (.csv) file.');
      return;
    }

    setFile(selectedFile);
    setImportResult(null);

    try {
      const { rows } = await parseLeadFile(selectedFile);
      setParsedRows(rows);
      if (rows.length === 0) {
        toastWarning('The uploaded file appears to be empty.');
      } else {
        toastSuccess(`Parsed ${rows.length} lead row(s) from "${selectedFile.name}".`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error reading file';
      toastError(msg);
      setFile(null);
      setParsedRows([]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handleStartImport = async () => {
    if (parsedRows.length === 0) {
      toastWarning('Please select a file with valid lead rows first.');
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
        stages
      );

      setImportResult(result);
      toastSuccess(`Import complete: ${result.insertedCount} leads created, ${result.updatedCount} updated, ${result.skippedCount} skipped.`);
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
    setParsedRows([]);
    setImportResult(null);
    setProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center shadow-xs">
            <Upload className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-display font-bold text-foreground tracking-tight">Upload Leads</h1>
            <p className="text-xs text-muted-foreground font-sans">
              Batch import leads from Excel or CSV files with automatic deduplication and pipeline assignment.
            </p>
          </div>
        </div>

        <button
          onClick={onGoToPipeline}
          className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-all flex items-center space-x-2 cursor-pointer self-start sm:self-center"
        >
          <Kanban className="w-4 h-4 text-primary" />
          <span>View Lead Pipeline</span>
        </button>
      </div>

      {/* Main Import Card */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
        {importResult ? (
          <div className="space-y-6">
            <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-start space-x-3.5">
              <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5" />
              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-base">Leads Successfully Imported!</p>
                <p className="text-foreground text-xs leading-relaxed">
                  Processed <strong>{importResult.totalRows}</strong> total rows:
                  created <strong className="text-emerald-400">{importResult.insertedCount}</strong> new leads,
                  updated <strong className="text-blue-400">{importResult.updatedCount}</strong> existing leads,
                  and safely skipped <strong className="text-amber-400">{importResult.skippedCount}</strong> duplicate records.
                </p>
              </div>
            </div>

            {importResult.errors.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-semibold text-rose-400 flex items-center space-x-1.5">
                  <AlertCircle className="w-4 h-4" />
                  <span>Skipped Invalid Rows ({importResult.errors.length}):</span>
                </span>
                <div className="max-h-48 overflow-y-auto bg-muted/40 border border-border rounded-xl p-3 text-xs font-mono space-y-1 text-muted-foreground">
                  {importResult.errors.map((e, idx) => (
                    <div key={idx}>Row {e.row}: {e.error}</div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onGoToPipeline}
                className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-2 cursor-pointer"
              >
                <Kanban className="w-4 h-4" />
                <span>Go to Lead Pipeline</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground transition-all cursor-pointer"
              >
                Upload Another File
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Dropzone */}
            {!file ? (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-border hover:border-primary/50 bg-muted/20 hover:bg-muted/40 transition-all rounded-2xl p-10 text-center cursor-pointer space-y-3"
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
                <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mx-auto shadow-xs">
                  <FileSpreadsheet className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">Select or Drop Your Lead Spreadsheet</p>
                  <p className="text-xs text-muted-foreground mt-1">Supports Microsoft Excel (.xlsx, .xls) and CSV (.csv)</p>
                </div>
                <div className="inline-flex items-center space-x-2 text-[11px] text-muted-foreground bg-muted/60 px-3 py-1.5 rounded-full border border-border">
                  <span>Required: Phone/Mobile • Optional: Name, Budget, BHK, Location, Timeline, Source</span>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center justify-between p-4 bg-muted/40 border border-border rounded-xl text-xs">
                  <div className="flex items-center space-x-3 min-w-0">
                    <FileSpreadsheet className="w-6 h-6 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate text-sm">{file.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(file.size / 1024).toFixed(1)} KB • {parsedRows.length} total rows detected
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-xs text-muted-foreground hover:text-destructive font-semibold cursor-pointer"
                  >
                    Change File
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-1 flex items-center space-x-1.5">
                      <Layers className="w-4 h-4 text-primary" />
                      <span>Assign Initial Pipeline Stage</span>
                    </label>
                    <select
                      value={selectedStageId}
                      onChange={(e) => setSelectedStageId(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
                    >
                      {stages.map((stg) => (
                        <option key={stg.id} value={stg.id}>{stg.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-foreground block mb-1 flex items-center space-x-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                      <span>Duplicate Phone Number Handling</span>
                    </label>
                    <select
                      value={duplicateMode}
                      onChange={(e) => setDuplicateMode(e.target.value as any)}
                      className="w-full px-3.5 py-2.5 bg-background border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer font-medium"
                    >
                      <option value="skip">Skip Duplicates (Preserve Existing Lead)</option>
                      <option value="update">Update Existing (Merge New Data)</option>
                    </select>
                  </div>
                </div>

                {/* Data Preview */}
                {parsedRows.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Preview (First 5 Rows):
                    </span>
                    <div className="overflow-x-auto border border-border rounded-xl bg-background/50">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-muted/40 border-b border-border text-muted-foreground font-semibold">
                          <tr>
                            <th className="py-2.5 px-3.5">Name</th>
                            <th className="py-2.5 px-3.5">Phone</th>
                            <th className="py-2.5 px-3.5">Budget</th>
                            <th className="py-2.5 px-3.5">BHK</th>
                            <th className="py-2.5 px-3.5">Location</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60 font-mono text-[11px]">
                          {parsedRows.slice(0, 5).map((r, idx) => (
                            <tr key={idx}>
                              <td className="py-2.5 px-3.5 font-sans font-medium text-foreground">{r.name || '—'}</td>
                              <td className="py-2.5 px-3.5 text-muted-foreground">{r.phone ? `+${r.phone}` : '—'}</td>
                              <td className="py-2.5 px-3.5 text-muted-foreground">{r.budget || '—'}</td>
                              <td className="py-2.5 px-3.5 text-muted-foreground">{r.configuration || '—'}</td>
                              <td className="py-2.5 px-3.5 text-muted-foreground">{r.location || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Progress bar */}
                {isImporting && progress && (
                  <div className="space-y-2 p-4 bg-muted/40 border border-border rounded-xl">
                    <div className="flex justify-between text-xs font-semibold text-foreground">
                      <span>Importing leads into database…</span>
                      <span className="font-mono">{progress.current} / {progress.total}</span>
                    </div>
                    <div className="w-full h-2.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-150"
                        style={{ width: `${(progress.current / progress.total) * 100}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-4 border-t border-border">
                  <span className="text-xs text-muted-foreground">
                    {parsedRows.length} leads ready for import
                  </span>
                  <button
                    type="button"
                    onClick={handleStartImport}
                    disabled={isImporting || parsedRows.length === 0}
                    className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-sm transition-all flex items-center space-x-2 cursor-pointer disabled:opacity-50"
                  >
                    {isImporting ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRight className="w-4 h-4" />
                    )}
                    <span>{isImporting ? 'Importing…' : `Start Import (${parsedRows.length} Leads)`}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
