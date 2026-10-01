import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  X, 
  Check, 
  Sparkles, 
  Image, 
  Video, 
  FileText, 
  FolderArchive,
  Upload,
  Trash2,
  AlertTriangle,
  ExternalLink,
  Loader2,
  Info,
  Eye,
  Sliders
} from 'lucide-react';
import { 
  type StoredTemplate, 
  type TemplateMappingRecord,
  saveTemplateMapping,
  isValidHttpUrl
} from '@/lib/templates';
import { getStoredUniversalKeys } from '@/constants/leadVariables';
import { CustomSelect, type SelectOption } from '@/components/ui/CustomSelect';
import { MediaPickerModal } from '@/components/media/MediaPickerModal';
import type { MediaItem } from '@/components/media/MediaLibraryView';
import { useToast } from '@/context/ToastContext';

interface TemplateMappingModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: StoredTemplate | null;
  initialMapping?: TemplateMappingRecord | null;
  onSaved?: (mapping: TemplateMappingRecord) => void;
}

export const TemplateMappingModal: React.FC<TemplateMappingModalProps> = ({
  isOpen,
  onClose,
  template,
  initialMapping,
  onSaved,
}) => {
  const { success: toastSuccess, error: toastError } = useToast();

  const [headerMediaUrl, setHeaderMediaUrl] = useState<string>('');
  const [headerFilename, setHeaderFilename] = useState<string>('Document.pdf');
  const [variableMappings, setVariableMappings] = useState<Record<string, string>>({});
  const [fallbackValues, setFallbackValues] = useState<Record<string, string>>({});
  const [previewMode, setPreviewMode] = useState<'standard' | 'empty_lead'>('standard');
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Direct media file upload handler (stores directly in Supabase Storage media bucket)
  const handleDirectMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingMedia(true);
    try {
      // Read file as Base64
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'upload_media',
          file_base64: base64Data,
          file_name: file.name,
          file_type: file.type || 'application/octet-stream',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to upload ${file.name}`);
      }

      setHeaderMediaUrl(data.url);
      setHeaderFilename(data.name || file.name);
      toastSuccess('Media Uploaded', `Uploaded "${file.name}" to Media Library and assigned to template.`);
    } catch (err: unknown) {
      console.error('Upload error in TemplateMappingModal:', err);
      toastError('Upload Failed', err instanceof Error ? err.message : 'Unknown upload error');
    } finally {
      setIsUploadingMedia(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Parse variable tokens from body text: {{1}}, {{2}}, etc.
  const detectedVariables = useMemo(() => {
    if (!template) return [];
    const text = template.body_text || '';
    const matches = Array.from(text.matchAll(/\{\{(\d+)\}\}/g));
    const uniqueIds = Array.from(new Set(matches.map(m => m[1]))).sort((a, b) => parseInt(a) - parseInt(b));
    
    return uniqueIds.map(id => {
      // Find surrounding snippet for context
      const index = text.indexOf(`{{${id}}}`);
      const start = Math.max(0, index - 25);
      const end = Math.min(text.length, index + 35);
      let snippet = text.slice(start, end).replace(/\n/g, ' ');
      if (start > 0) snippet = '...' + snippet;
      if (end < text.length) snippet = snippet + '...';

      return {
        id,
        token: `{{${id}}}`,
        snippet,
      };
    });
  }, [template]);

  // Load existing mapping or set smart defaults
  useEffect(() => {
    if (!isOpen || !template) return;

    const existingVars = initialMapping?.variable_mappings || {};
    const existingFallbacks = initialMapping?.fallback_values || {};
    
    const initialMap: Record<string, string> = { ...existingVars };
    const initialFb: Record<string, string> = { ...existingFallbacks };

    // Set smart default for {{1}} if unmapped (99% of templates use {{1}} for recipient name)
    if (detectedVariables.length > 0 && !initialMap['1']) {
      initialMap['1'] = 'first_name';
      if (!initialFb['1']) initialFb['1'] = 'Customer';
    }

    const rawUrl = initialMapping?.header_media_url || template.header_media_url || '';
    const cleanUrl = isValidHttpUrl(rawUrl) ? rawUrl : '';

    setVariableMappings(initialMap);
    setFallbackValues(initialFb);
    setHeaderMediaUrl(cleanUrl);
    setHeaderFilename(initialMapping?.header_filename || template.header_filename || 'Brochure.pdf');
  }, [isOpen, template, initialMapping, detectedVariables]);

  // Generate selectable Lead Variable options
  const leadFieldOptions = useMemo<SelectOption[]>(() => {
    const universalKeys = getStoredUniversalKeys();
    
    const options: SelectOption[] = [
      // Standard Name Variables
      { value: 'first_name', label: 'First Name (e.g. Rahul)', badge: 'Recommended', colorDot: '#10b981' },
      { value: 'full_name', label: 'Full Name (e.g. Rahul Sharma)', badge: 'Contact', colorDot: '#3b82f6' },
      { value: 'last_name', label: 'Last Name (e.g. Sharma)', badge: 'Contact', colorDot: '#6366f1' },
      { value: 'phone_number', label: 'Phone Number', badge: 'Contact', colorDot: '#8b5cf6' },
      
      // Core CRM Attributes
      { value: 'budget', label: 'Budget (e.g. ₹1.2 Cr)', badge: 'Lead Field', colorDot: '#f59e0b' },
      { value: 'configuration', label: 'Configuration (e.g. Villa Plot)', badge: 'Lead Field', colorDot: '#ec4899' },
      { value: 'preferred_call_time', label: 'Preferred Call Time', badge: 'Lead Field', colorDot: '#14b8a6' },
      { value: 'stage', label: 'Pipeline Stage', badge: 'Lead Field', colorDot: '#06b6d4' },

      // Site Visit Derived & Formatted Variables
      { value: 'site_visit_date', label: 'Site Visit Date (e.g. 04 Oct 2026)', badge: 'Site Visit', colorDot: '#10b981' },
      { value: 'site_visit_time_12h', label: 'Site Visit Time 12h (e.g. 12:00 PM)', badge: 'Site Visit', colorDot: '#3b82f6' },
      { value: 'site_visit_slot', label: 'Site Visit Slot (e.g. 12:00 PM)', badge: 'Site Visit', colorDot: '#06b6d4' },
      { value: 'site_visit_time', label: 'Site Visit Full DateTime (e.g. 2026-10-04 12:00:00)', badge: 'Site Visit', colorDot: '#8b5cf6' },

      // Brochure Request Variable
      { value: 'brochure', label: 'Brochure / Presentation (e.g. Yes / Sent)', badge: 'Brochure', colorDot: '#f59e0b' },
    ];

    // Add universal CRM variables
    const standardKeys = new Set([
      'first_name', 'full_name', 'last_name', 'phone_number',
      'budget', 'configuration', 'preferred_call_time', 'stage',
      'site_visit_date', 'site_visit_time_12h', 'site_visit_slot', 'site_visit_time', 'site_visit_datetime', 'brochure'
    ]);
    universalKeys.forEach(k => {
      if (!standardKeys.has(k)) {
        const readable = k.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
        options.push({
          value: k,
          label: `${readable} (${k})`,
          badge: 'Custom Variable',
          colorDot: '#a855f7',
        });
      }
    });

    return options;
  }, []);

  // Sample lead context based on previewMode
  const sampleLead = useMemo<Record<string, string>>(() => {
    if (previewMode === 'empty_lead') {
      return {
        first_name: '',
        full_name: '',
        last_name: '',
        phone_number: '919876543210',
        budget: '', // simulates empty budget on lead
        configuration: '',
        preferred_location: '',
        preferred_call_time: '',
        stage: '',
        site_visit_date: '',
        site_visit_time_12h: '',
        site_visit_slot: '',
        site_visit_time: '',
        brochure: '',
      };
    }
    return {
      first_name: 'Rahul',
      full_name: 'Rahul Sharma',
      last_name: 'Sharma',
      phone_number: '919876543210',
      budget: '₹1.2 Cr',
      configuration: 'Villa Plot',
      preferred_location: 'Prime Belt',
      preferred_call_time: 'Tomorrow, 04:00 PM',
      stage: 'Call Completed',
      site_visit_date: '04 Oct 2026',
      site_visit_time_12h: '12:00 PM',
      site_visit_slot: '12:00 PM',
      site_visit_time: '2026-10-04 12:00:00',
      brochure: 'Yes',
    };
  }, [previewMode]);

  // Live Simulated Preview
  const previewBody = useMemo(() => {
    if (!template) return '';
    let res = template.body_text || '';

    detectedVariables.forEach(v => {
      const mappedKey = variableMappings[v.id];
      let val = '';
      if (mappedKey?.startsWith('static:')) {
        val = mappedKey.slice(7);
      } else if (mappedKey && sampleLead[mappedKey] && sampleLead[mappedKey].trim()) {
        val = sampleLead[mappedKey];
      } else {
        // Fallback value is used when mapped lead field is empty or missing
        val = fallbackValues[v.id] || (v.id === '1' ? 'Customer' : `[${mappedKey || 'Unmapped'}]`);
      }
      res = res.replaceAll(v.token, val);
    });

    return res;
  }, [template, detectedVariables, variableMappings, fallbackValues, sampleLead]);

  if (!isOpen || !template) return null;

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const record: TemplateMappingRecord = {
        template_name: template.name,
        header_type: template.header_type,
        header_media_url: headerMediaUrl.trim() || null,
        header_filename: headerFilename.trim() || null,
        variable_mappings: variableMappings,
        fallback_values: fallbackValues,
      };

      const saved = await saveTemplateMapping(record);
      toastSuccess('Template Variables Mapped', `Variable configuration for "${template.name}" saved!`);
      onSaved?.(saved);
      onClose();
    } catch (err: any) {
      console.error('Failed to save template mapping:', err);
      toastError('Save Failed', err.message || 'Could not save variable mapping.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in">
      <div className="glass-panel rounded-2xl shadow-2xl border border-border w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh] text-foreground">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card/70">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-primary/20 text-primary flex items-center justify-center shadow-xs">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-foreground">Map Template Variables &amp; Assets</h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                  {template.status}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-mono mt-0.5">
                Template: <strong className="text-foreground">{template.name}</strong> ({template.category} • {template.language})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-xs">
          
          {/* Informational Callout */}
          <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/20 flex items-start gap-3">
            <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <div className="space-y-1 text-muted-foreground text-[11px] leading-relaxed">
              <p className="font-semibold text-foreground">Automatic Dynamic Replacement Guarantee:</p>
              <p>
                When an outside agent (n8n), the Follow-up Engine, or an operator triggers this template, the platform automatically extracts the recipient lead’s mapped variables (such as <strong>First Name</strong>, <strong>Full Name</strong>, or <strong>Budget</strong>) and formats them for Meta WhatsApp Cloud API.
              </p>
            </div>
          </div>

          {/* Section 1: Header Media Locking (If template requires media) */}
          {template.header_type !== 'NONE' && (
            <div className="space-y-4 p-4 rounded-xl bg-card/60 border border-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {template.header_type === 'IMAGE' && <Image className="w-4 h-4 text-emerald-500" />}
                  {template.header_type === 'VIDEO' && <Video className="w-4 h-4 text-blue-500" />}
                  {template.header_type === 'DOCUMENT' && <FileText className="w-4 h-4 text-amber-500" />}
                  <span className="font-bold text-foreground">Header {template.header_type} Asset</span>
                </div>

                <div className="flex items-center gap-2">
                  {/* Hidden native file input for direct upload */}
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleDirectMediaUpload}
                    accept={
                      template.header_type === 'IMAGE' 
                        ? 'image/*' 
                        : template.header_type === 'VIDEO' 
                          ? 'video/*' 
                          : 'application/pdf,.pdf'
                    }
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={isUploadingMedia}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingMedia ? (
                      <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>{isUploadingMedia ? 'Uploading...' : 'Upload New'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsMediaPickerOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                  >
                    <FolderArchive className="w-3.5 h-3.5 text-primary" />
                    <span>Choose from Library</span>
                  </button>
                </div>
              </div>

              {/* Media Status & Preview */}
              {isValidHttpUrl(headerMediaUrl) ? (
                <div className="p-3 rounded-xl bg-card border border-border flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  {template.header_type === 'IMAGE' && (
                    <div className="relative w-24 h-20 rounded-lg overflow-hidden border border-border shrink-0 bg-muted/40">
                      <img 
                        src={headerMediaUrl} 
                        alt="Template Header" 
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = '';
                        }}
                      />
                    </div>
                  )}

                  {template.header_type === 'VIDEO' && (
                    <div className="relative w-28 h-20 rounded-lg overflow-hidden border border-border shrink-0 bg-black flex items-center justify-center">
                      <video 
                        src={headerMediaUrl} 
                        className="w-full h-full object-cover" 
                        muted 
                        preload="metadata"
                      />
                      <Video className="w-6 h-6 text-white/80 absolute pointer-events-none" />
                    </div>
                  )}

                  {template.header_type === 'DOCUMENT' && (
                    <div className="w-16 h-16 rounded-lg border border-rose-500/20 bg-rose-500/10 flex flex-col items-center justify-center shrink-0 text-rose-500">
                      <FileText className="w-7 h-7" />
                      <span className="text-[9px] font-bold uppercase mt-0.5">PDF</span>
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                        ✓ Assigned Asset
                      </span>
                      {template.header_type === 'DOCUMENT' && (
                        <span className="text-[11px] font-medium text-foreground truncate">
                          {headerFilename || 'Document.pdf'}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-muted-foreground truncate" title={headerMediaUrl}>
                      {headerMediaUrl}
                    </p>
                    <div className="flex items-center gap-2 pt-0.5">
                      <a 
                        href={headerMediaUrl} 
                        target="_blank" 
                        rel="noreferrer" 
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>View Asset</span>
                      </a>
                      <span className="text-muted-foreground/40">•</span>
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMediaUrl('');
                          setHeaderFilename('');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Unassign</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-amber-700 dark:text-amber-400">
                      Required Header Asset Missing
                    </p>
                    <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80 leading-relaxed">
                      Meta Cloud API requires a valid public HTTPS link to send this <strong>{template.header_type}</strong> template. Upload a new file or assign one from your Media Library to enable sending.
                    </p>
                  </div>
                </div>
              )}

              {/* Direct URL input fallback */}
              <div className="space-y-1.5 pt-1">
                <label className="text-[11px] font-semibold text-muted-foreground block">
                  Media Direct Public URL ({template.header_type})
                </label>
                <input
                  type="url"
                  placeholder={`https://.../asset.${template.header_type === 'IMAGE' ? 'jpg' : template.header_type === 'VIDEO' ? 'mp4' : 'pdf'}`}
                  value={headerMediaUrl}
                  onChange={(e) => setHeaderMediaUrl(e.target.value)}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground font-mono focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>

              {template.header_type === 'DOCUMENT' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-muted-foreground block">
                    Document Filename (displayed in WhatsApp message)
                  </label>
                  <input
                    type="text"
                    placeholder="Livmore_Township_Brochure.pdf"
                    value={headerFilename}
                    onChange={(e) => setHeaderFilename(e.target.value)}
                    className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                  />
                </div>
              )}
            </div>
          )}

          {/* Section 2: Variable Slots Mapping */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-foreground">Body Variable Mapping</h4>
                <p className="text-[11px] text-muted-foreground">
                  Map each variable parameter in this template to a lead field or fallback text.
                </p>
              </div>
              <span className="text-xs px-2.5 py-1 rounded-lg bg-muted text-muted-foreground font-semibold">
                {detectedVariables.length} variable{detectedVariables.length === 1 ? '' : 's'} detected
              </span>
            </div>

            {detectedVariables.length === 0 ? (
              <div className="p-6 text-center rounded-xl bg-card border border-dashed border-border text-muted-foreground">
                <Info className="w-5 h-5 mx-auto mb-1 text-muted-foreground/60" />
                <p className="font-semibold text-foreground">Static Template</p>
                <p className="text-[11px] text-muted-foreground">
                  This template does not contain dynamic variable tokens (<code>&#123;&#123;1&#125;&#125;</code>). It sends identical text to all recipients.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {detectedVariables.map((v) => {
                  const currentMappedVal = variableMappings[v.id] || '';
                  const currentFallback = fallbackValues[v.id] || '';

                  return (
                    <div 
                      key={v.id} 
                      className="p-4 rounded-xl bg-card/70 border border-border space-y-3 transition-colors hover:border-primary/40"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="px-2.5 py-1 rounded-md bg-primary/20 text-primary font-mono font-bold text-xs">
                            {v.token}
                          </span>
                          <span className="text-[11px] text-muted-foreground italic truncate max-w-md">
                            &quot;{v.snippet}&quot;
                          </span>
                        </div>
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">
                          Parameter #{v.id}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {/* Field Selector */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-foreground">
                            Map to Lead Variable
                          </label>
                          <CustomSelect
                            value={currentMappedVal}
                            onChange={(val) => setVariableMappings(prev => ({ ...prev, [v.id]: val }))}
                            options={leadFieldOptions}
                            placeholder="Select lead variable..."
                          />
                        </div>

                        {/* Fallback value */}
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-foreground">
                            Fallback Default (if lead value is blank)
                          </label>
                          <input
                            type="text"
                            placeholder={v.id === '1' ? 'e.g. Customer' : 'e.g. Prime Location'}
                            value={currentFallback}
                            onChange={(e) => setFallbackValues(prev => ({ ...prev, [v.id]: e.target.value }))}
                            className="w-full px-3 py-2 bg-card border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                          />
                        </div>
                      </div>

                      {/* Resolution Helper Hint */}
                      <div className="flex flex-wrap items-center justify-between text-[11px] bg-muted/40 p-2.5 rounded-xl border border-border/60 gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-muted-foreground shrink-0">When Lead Has {currentMappedVal ? currentMappedVal.replace(/_/g, ' ') : 'Data'}:</span>
                          <span className="font-semibold text-foreground truncate">
                            &quot;{sampleLead[currentMappedVal] || (currentMappedVal ? 'Sample Value' : 'Unmapped')}&quot;
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-muted-foreground">When Lead Value is Empty:</span>
                          <span className={`font-semibold px-2 py-0.5 rounded-md text-[10px] ${currentFallback.trim() ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/20' : 'bg-destructive/10 text-destructive border border-destructive/20'}`}>
                            {currentFallback.trim() ? `Fallback: "${currentFallback.trim()}"` : '⚠️ No Fallback (Must Not Be Empty)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 3: Live Preview Box */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" />
                <h4 className="text-xs font-bold text-foreground">Live Message Preview</h4>
              </div>

              {/* Mode Toggle */}
              <div className="flex items-center bg-muted/60 p-0.5 rounded-lg border border-border text-[11px]">
                <button
                  type="button"
                  onClick={() => setPreviewMode('standard')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${previewMode === 'standard' ? 'bg-card text-foreground font-bold shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  Lead With Data
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('empty_lead')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${previewMode === 'empty_lead' ? 'bg-card text-amber-600 dark:text-amber-400 font-bold shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}
                  title="Simulates empty budget & missing fields to test your fallback values"
                >
                  Empty Lead (Test Fallbacks)
                </button>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-card border border-border text-foreground font-sans text-xs whitespace-pre-wrap leading-relaxed shadow-inner">
              {previewBody}
            </div>

            {previewMode === 'empty_lead' && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                💡 Simulating a lead with no budget or profile details: every unpopulated field automatically displays its configured fallback value above.
              </p>
            )}
          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-3 bg-card/70">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSave}
            className="flex items-center gap-2 px-5 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs shadow-xs hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" />
            <span>{isSaving ? 'Saving Mapping...' : 'Save Variable Mapping'}</span>
          </button>
        </div>

      </div>

      {/* Media Picker Modal */}
      {isMediaPickerOpen && (
        <MediaPickerModal
          isOpen={isMediaPickerOpen}
          onClose={() => setIsMediaPickerOpen(false)}
          onSelect={(item: MediaItem) => {
            setHeaderMediaUrl(item.url);
            setHeaderFilename(item.name);
            setIsMediaPickerOpen(false);
          }}
        />
      )}
    </div>
  );
};
