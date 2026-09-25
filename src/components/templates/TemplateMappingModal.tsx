import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Check, 
  Sparkles, 
  Image, 
  Video, 
  FileText, 
  FolderArchive,
  Info,
  Eye,
  Sliders
} from 'lucide-react';
import { 
  type StoredTemplate, 
  type TemplateMappingRecord,
  saveTemplateMapping 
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
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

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

    setVariableMappings(initialMap);
    setFallbackValues(initialFb);
    setHeaderMediaUrl(initialMapping?.header_media_url || template.header_media_url || '');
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
    ];

    // Add universal CRM variables
    universalKeys.forEach(k => {
      if (!['first_name', 'full_name', 'last_name', 'budget', 'configuration', 'preferred_call_time'].includes(k)) {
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

  // Live Simulated Preview
  const previewBody = useMemo(() => {
    if (!template) return '';
    let res = template.body_text || '';
    
    // Sample lead context
    const sampleLead: Record<string, string> = {
      first_name: 'Rahul',
      full_name: 'Rahul Sharma',
      last_name: 'Sharma',
      phone_number: '919876543210',
      budget: '₹1.2 Cr',
      configuration: 'Villa Plot',
      preferred_location: 'Prime Belt',
      preferred_call_time: 'Tomorrow, 04:00 PM',
      stage: 'Call Completed',
    };

    detectedVariables.forEach(v => {
      const mappedKey = variableMappings[v.id];
      let val = '';
      if (mappedKey?.startsWith('static:')) {
        val = mappedKey.slice(7);
      } else if (mappedKey && sampleLead[mappedKey]) {
        val = sampleLead[mappedKey];
      } else {
        val = fallbackValues[v.id] || `[${mappedKey || 'Unmapped'}]`;
      }
      res = res.replaceAll(v.token, val);
    });

    return res;
  }, [template, detectedVariables, variableMappings, fallbackValues]);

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
            <div className="space-y-3 p-4 rounded-xl bg-card/60 border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {template.header_type === 'IMAGE' && <Image className="w-4 h-4 text-emerald-500" />}
                  {template.header_type === 'VIDEO' && <Video className="w-4 h-4 text-blue-500" />}
                  {template.header_type === 'DOCUMENT' && <FileText className="w-4 h-4 text-amber-500" />}
                  <span className="font-bold text-foreground">Locked Header {template.header_type} Asset</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMediaPickerOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                >
                  <FolderArchive className="w-3.5 h-3.5 text-primary" />
                  <span>Choose from Media Library</span>
                </button>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-muted-foreground block">
                  Public Media URL ({template.header_type})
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
                <div className="space-y-2">
                  <label className="text-[11px] font-semibold text-muted-foreground block">
                    Document Filename (displayed in WhatsApp)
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
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Section 3: Live Preview Box */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-primary" />
              <h4 className="text-xs font-bold text-foreground">Live Message Preview (Sample Lead)</h4>
            </div>
            <div className="p-4 rounded-xl bg-card border border-border text-foreground font-sans text-xs whitespace-pre-wrap leading-relaxed shadow-inner">
              {previewBody}
            </div>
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
