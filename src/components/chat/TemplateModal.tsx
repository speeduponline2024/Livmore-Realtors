import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Send, 
  Sparkles, 
  AlertCircle, 
  AlertTriangle,
  RefreshCw, 
  Lock, 
  Image as ImageIcon, 
  FileText, 
  Video as VideoIcon, 
  FolderArchive,
  Phone,
  ExternalLink,
  MessageSquare,
  CheckCircle2,
  Clock,
  RotateCcw
} from 'lucide-react';
import { formatPhoneNumber, cn } from '@/lib/utils';
import { supabase, getAutomationApiUrl } from '@/lib/supabase';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { MediaPickerModal } from '@/components/media/MediaPickerModal';
import { 
  getLocalTemplates, 
  syncTemplatesWithMeta, 
  fetchTemplateMappings,
  getLocalTemplateMappings,
  isValidHttpUrl,
  resolveVariableForLead,
  dispatchWhatsAppTemplateMessage,
  type StoredTemplate,
  type TemplateMappingRecord 
} from '@/lib/templates';
import type { MediaItem } from '@/components/media/MediaLibraryView';
import type { Contact, CrmLead } from '@/types/database';

export interface TemplateModalProps {
  contact: Contact | null;
  lead?: CrmLead | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const TemplateModal: React.FC<TemplateModalProps> = ({
  contact,
  lead: propLead,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [templates, setTemplates] = useState<StoredTemplate[]>(() => getLocalTemplates());
  const [selectedTemplateName, setSelectedTemplateName] = useState<string>('');
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [defaultParamValues, setDefaultParamValues] = useState<Record<string, string>>({});
  const [isSending, setIsSending] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Optional custom media override if agent wishes to swap locked asset
  const [customMediaUrl, setCustomMediaUrl] = useState<string | null>(null);
  const [customFilename, setCustomFilename] = useState<string | null>(null);
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);

  const [mappings, setMappings] = useState<Record<string, TemplateMappingRecord>>(() => getLocalTemplateMappings());
  const [lead, setLead] = useState<CrmLead | null>(propLead || null);

  // Sync templates with Meta
  const handleSyncMeta = async () => {
    setIsSyncing(true);
    setErrorMessage(null);
    try {
      const updated = await syncTemplatesWithMeta();
      setTemplates(updated);
    } catch (err) {
      console.warn('Sync templates error:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const initParamsForTemplate = (
    tpl: StoredTemplate, 
    loadedMappings?: Record<string, TemplateMappingRecord>, 
    loadedLead?: CrmLead | null
  ) => {
    const curMappings = loadedMappings || mappings;
    const curLead = loadedLead !== undefined ? loadedLead : lead;
    const tplMapping = curMappings[tpl.name];

    const initial: Record<string, string> = {};
    const varMatches = tpl.body_text.match(/\{\{(\d+)\}\}/g) || [];
    const varIds = Array.from(new Set([
      ...tpl.variables.map(v => v.id),
      ...varMatches.map(m => m.replace(/\D/g, ''))
    ])).filter(Boolean);

    varIds.forEach(id => {
      const mappedField = tplMapping?.variable_mappings?.[id];
      const fallback = tplMapping?.fallback_values?.[id] || '';
      const resolved = resolveVariableForLead(mappedField, fallback, id, curLead, contact);
      initial[id] = resolved.value;
    });

    setParamValues(initial);
    setDefaultParamValues(initial);

    // Apply locked header media if mapped with valid HTTP URL
    if (tplMapping?.header_media_url && isValidHttpUrl(tplMapping.header_media_url)) {
      setCustomMediaUrl(tplMapping.header_media_url);
      setCustomFilename(tplMapping.header_filename || 'Brochure.pdf');
    } else {
      setCustomMediaUrl(null);
      setCustomFilename(null);
    }
  };

  // Reset and initialize parameters whenever modal opens or contact changes
  useEffect(() => {
    if (isOpen && contact) {
      const allTemplates = getLocalTemplates();
      setTemplates(allTemplates);

      const approvedTemplates = allTemplates.filter(t => t.status === 'APPROVED');
      const defaultTpl = approvedTemplates.length > 0 ? approvedTemplates[0] : allTemplates[0];

      if (propLead) {
        setLead(propLead);
      }

      // Fetch lead details and template mappings
      const loadContext = async () => {
        let fetchedLead: CrmLead | null = propLead || null;
        let fetchedMappings: Record<string, TemplateMappingRecord> = mappings;

        try {
          const leadPromise = !propLead 
            ? supabase.from('crm_leads').select('*, stage:crm_stages(*)').eq('contact_id', contact.id).maybeSingle()
            : Promise.resolve({ data: propLead });
          const [leadRes, mappingsRes] = await Promise.all([leadPromise, fetchTemplateMappings()]);

          if (leadRes.data) fetchedLead = leadRes.data as unknown as CrmLead;
          if (mappingsRes) fetchedMappings = mappingsRes;

          setLead(fetchedLead);
          setMappings(fetchedMappings);
        } catch (e) {
          console.warn('Error loading template context:', e);
        }

        if (defaultTpl) {
          setSelectedTemplateName(defaultTpl.name);
          initParamsForTemplate(defaultTpl, fetchedMappings, fetchedLead);
        }
      };

      loadContext();
      setCustomMediaUrl(null);
      setCustomFilename(null);
      setErrorMessage(null);
    }
  }, [isOpen, contact, propLead]);

  // Find currently active template
  const currentTemplate = useMemo(() => {
    return templates.find(t => t.name === selectedTemplateName) || templates[0] || null;
  }, [templates, selectedTemplateName]);

  const handleSelectTemplate = (name: string) => {
    setSelectedTemplateName(name);
    const found = templates.find(t => t.name === name);
    if (found) {
      initParamsForTemplate(found, mappings, lead || propLead || null);
    }
  };

  const handleSelectMediaFromLibrary = (item: MediaItem) => {
    setCustomMediaUrl(item.url);
    setCustomFilename(item.name);
    setIsMediaPickerOpen(false);
  };

  if (!isOpen || !contact) return null;

  // Active media URL: prioritize custom selection, then template mapping (from Media Library), then template record
  const mappedMediaUrl = (selectedTemplateName && mappings[selectedTemplateName]?.header_media_url) || null;
  const mappedFilename = (selectedTemplateName && mappings[selectedTemplateName]?.header_filename) || null;

  const activeMediaUrl = customMediaUrl || 
    (isValidHttpUrl(mappedMediaUrl) ? mappedMediaUrl : null) || 
    (isValidHttpUrl(currentTemplate?.header_media_url) ? currentTemplate.header_media_url : null);
    
  const activeFilename = customFilename || mappedFilename || currentTemplate?.header_filename || 'Brochure.pdf';

  // Live preview body text with dynamic variable substitution
  const renderPreviewBody = () => {
    if (!currentTemplate) return '';
    let preview = currentTemplate.body_text;
    const tplMapping = mappings[currentTemplate.name];

    Object.keys(paramValues).forEach((key) => {
      let val = (paramValues[key] || '').trim();
      if (!val) {
        val = resolveVariableForLead(tplMapping?.variable_mappings?.[key], tplMapping?.fallback_values?.[key], key, lead, contact).value;
      }
      preview = preview.replaceAll(`{{${key}}}`, val && val.trim() ? val : `{{${key}}}`);
    });
    return preview;
  };

  const handleSend = async () => {
    if (!currentTemplate) return;

    // Check if media is required by Meta for this template
    if (currentTemplate.header_type !== 'NONE' && currentTemplate.header_type !== 'TEXT') {
      if (!activeMediaUrl) {
        setErrorMessage(`Template "${currentTemplate.name}" requires a ${currentTemplate.header_type} file. Please click "Choose from Media Library" below to attach a media file before sending.`);
        return;
      }
    }

    setIsSending(true);
    const renderedBody = renderPreviewBody();
    const tplMapping = mappings[currentTemplate.name];
    const finalVariables: Record<string, string> = {};

    Object.keys(paramValues).forEach((key) => {
      let val = (paramValues[key] || '').trim();
      if (!val) {
        val = resolveVariableForLead(tplMapping?.variable_mappings?.[key], tplMapping?.fallback_values?.[key], key, lead, contact).value;
      }
      finalVariables[key] = val;
    });

    try {
      const result = await dispatchWhatsAppTemplateMessage({
        contact,
        template: currentTemplate,
        variables: finalVariables,
        renderedBody,
        headerMediaUrl: activeMediaUrl,
        headerFilename: activeFilename,
      });

      if (!result.success) {
        setErrorMessage(result.error || 'Failed to dispatch template via Meta API.');
        onSuccess(); // Refresh messages so the recorded failed message bubble immediately appears in live chat
      } else {
        onSuccess();
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setErrorMessage(msg);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in">
      <div className="glass-panel rounded-2xl shadow-2xl border border-border w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh] text-foreground">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card/70">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-primary/20 text-primary flex items-center justify-center shadow-xs">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">Send Pre-Approved WhatsApp Template</h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                  Meta v21.0
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Recipient: <strong className="text-foreground">{contact.name || 'Lead'}</strong> ({formatPhoneNumber(contact.phone_number)})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/60 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          
          {/* Template Selection */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-foreground">
                Choose Approved Template
              </label>
              <button
                type="button"
                onClick={handleSyncMeta}
                disabled={isSyncing}
                className="text-[11px] font-medium text-primary hover:underline flex items-center space-x-1 cursor-pointer"
              >
                <RefreshCw className={cn("w-3 h-3", isSyncing && "animate-spin")} />
                <span>{isSyncing ? 'Syncing...' : 'Sync with Meta'}</span>
              </button>
            </div>

            <CustomSelect
              value={selectedTemplateName}
              onChange={handleSelectTemplate}
              options={templates.map((tpl) => ({
                value: tpl.name,
                label: tpl.name,
                badge: tpl.status === 'APPROVED' ? 'APPROVED' : tpl.status,
                description: `${tpl.category} • Header: ${tpl.header_type} • Lang: ${tpl.language}`,
              }))}
              searchable={templates.length > 3}
            />
          </div>

          {currentTemplate && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              
              {/* Left Column: Media Header & Variables */}
              <div className="lg:col-span-6 space-y-5">
                
                {/* Media Header Card */}
                {currentTemplate.header_type !== 'NONE' && (
                  <div className="p-3.5 bg-card/60 border border-border rounded-xl space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2 text-xs font-semibold text-foreground">
                        <Lock className="w-3.5 h-3.5 text-primary" />
                        <span>Locked Header Asset</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground font-mono">
                          {currentTemplate.header_type}
                        </span>
                      </div>
                      
                      {/* Optional Media Library Switch */}
                      {(currentTemplate.header_type === 'IMAGE' || currentTemplate.header_type === 'DOCUMENT' || currentTemplate.header_type === 'VIDEO') && (
                        <button
                          type="button"
                          onClick={() => setIsMediaPickerOpen(true)}
                          className="text-[11px] font-medium text-primary hover:underline flex items-center space-x-1 cursor-pointer"
                        >
                          <FolderArchive className="w-3 h-3" />
                          <span>Change File</span>
                        </button>
                      )}
                    </div>

                    {/* Media Thumbnail or Document Box */}
                    {currentTemplate.header_type === 'IMAGE' && activeMediaUrl && (
                      <div className="relative rounded-lg overflow-hidden border border-border aspect-16/9 bg-muted/40">
                        <img 
                          src={activeMediaUrl} 
                          alt="Template Header" 
                          className="w-full h-full object-cover" 
                        />
                        <div className="absolute bottom-2 left-2 px-2 py-1 rounded-md bg-black/60 backdrop-blur-xs text-[10px] text-white flex items-center gap-1 font-mono">
                          <ImageIcon className="w-3 h-3 text-primary" />
                          <span>Attached from Media Library</span>
                        </div>
                      </div>
                    )}

                    {currentTemplate.header_type === 'DOCUMENT' && activeMediaUrl && (
                      <div className="flex items-center space-x-3 p-3 rounded-lg border border-border bg-muted/30">
                        <div className="w-10 h-10 rounded-lg bg-red-500/10 text-red-500 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {activeFilename}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            PDF attached from Media Library
                          </p>
                        </div>
                        <a
                          href={activeMediaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                          title="Preview document"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}

                    {currentTemplate.header_type === 'VIDEO' && activeMediaUrl && (
                      <div className="flex items-center space-x-3 p-3 rounded-lg border border-border bg-muted/30">
                        <div className="w-10 h-10 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center shrink-0">
                          <VideoIcon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-foreground truncate">
                            {activeFilename || 'Video Walkthrough'}
                          </p>
                          <p className="text-[10px] text-muted-foreground truncate font-mono">
                            {activeMediaUrl}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Warning when required media has not been selected yet */}
                    {(currentTemplate.header_type === 'IMAGE' || currentTemplate.header_type === 'DOCUMENT' || currentTemplate.header_type === 'VIDEO') && !activeMediaUrl && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{currentTemplate.header_type} Media File Missing</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          This template requires an {currentTemplate.header_type.toLowerCase()} file. Please attach an asset from your Media Library to send.
                        </p>
                        <button
                          type="button"
                          onClick={() => setIsMediaPickerOpen(true)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-xs transition-colors cursor-pointer w-fit"
                        >
                          <FolderArchive className="w-3.5 h-3.5" />
                          <span>Choose from Media Library</span>
                        </button>
                      </div>
                    )}

                    {currentTemplate.header_type === 'TEXT' && currentTemplate.header_text && (
                      <div className="p-2.5 rounded-lg bg-muted/30 border border-border text-xs font-bold text-foreground">
                        {currentTemplate.header_text}
                      </div>
                    )}
                  </div>
                )}

                {/* Auto-Mapped & Editable Variables */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-primary" />
                      <label className="text-xs font-semibold text-foreground">
                        Template Variables
                      </label>
                    </div>
                    <span className="text-[10px] text-muted-foreground font-medium">
                      Auto-filled • Editable before sending
                    </span>
                  </div>

                  {Object.keys(paramValues).length === 0 ? (
                    <div className="p-3 bg-muted/20 border border-border rounded-xl text-center text-xs text-muted-foreground">
                      This template has no dynamic variable tokens.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {Object.keys(paramValues)
                        .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
                        .map((varId) => {
                          const val = paramValues[varId] ?? '';
                          const defaultVal = defaultParamValues[varId] ?? '';
                          const isModified = defaultVal !== '' && val !== defaultVal;
                          const tplMapping = mappings[currentTemplate.name];
                          const mappedField = tplMapping?.variable_mappings?.[varId];
                          const fallback = tplMapping?.fallback_values?.[varId];
                          const resolution = resolveVariableForLead(mappedField, fallback, varId, lead, contact);

                          const fieldLabel = mappedField
                            ? (mappedField.startsWith('static:') ? `Static: "${mappedField.slice(7)}"` : mappedField.replace(/_/g, ' '))
                            : (varId === '1' ? 'Customer Name' : `Variable {{${varId}}}`);

                          return (
                            <div
                              key={varId}
                              className="p-3 bg-muted/25 border border-border rounded-xl space-y-2 text-xs shadow-2xs transition-all hover:border-primary/30"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center space-x-2 min-w-0">
                                  <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary font-mono text-[10px] font-bold shrink-0">
                                    {`{{${varId}}}`}
                                  </span>
                                  <span className="font-semibold text-foreground text-xs capitalize truncate">
                                    {fieldLabel}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {isModified ? (
                                    <>
                                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold border border-blue-500/25">
                                        Custom Value
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setParamValues(prev => ({ ...prev, [varId]: defaultVal }))}
                                        className="text-[10px] text-muted-foreground hover:text-foreground flex items-center gap-1 hover:underline cursor-pointer transition-colors"
                                        title={`Reset back to default (${defaultVal || 'fallback'})`}
                                      >
                                        <RotateCcw className="w-2.5 h-2.5" />
                                        <span>Reset</span>
                                      </button>
                                    </>
                                  ) : resolution.isFallback ? (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/25">
                                      Fallback Default
                                    </span>
                                  ) : val ? (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold border border-emerald-500/25">
                                      From Lead
                                    </span>
                                  ) : (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-destructive/10 text-destructive font-semibold border border-destructive/25">
                                      Missing
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Editable Input Box */}
                              <div className="relative">
                                <input
                                  type="text"
                                  value={val}
                                  onChange={(e) => {
                                    const typed = e.target.value;
                                    setParamValues(prev => ({ ...prev, [varId]: typed }));
                                  }}
                                  placeholder={`Type custom value for {{${varId}}} (or leave auto-mapped)...`}
                                  className="w-full px-3 py-1.5 bg-background border border-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary transition-all font-medium"
                                />
                              </div>

                              {/* Mapping Metadata Footnote */}
                              <div className="flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
                                <span className="truncate">
                                  Lead Field: <span className="text-foreground/80 font-mono font-medium">{mappedField || 'None'}</span>
                                </span>
                                {fallback && (
                                  <span className="truncate text-right shrink-0">
                                    Fallback: <span className="italic font-medium">&quot;{fallback}&quot;</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>

                {/* Attached Buttons Info */}
                {currentTemplate.buttons && currentTemplate.buttons.length > 0 && (
                  <div className="p-3 bg-card/60 border border-border rounded-xl space-y-1.5">
                    <span className="text-[11px] font-semibold text-foreground block">
                      Included Action Buttons (Locked to Template)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {currentTemplate.buttons.map((btn, idx) => (
                        <span 
                          key={idx} 
                          className="px-2.5 py-1 rounded-lg bg-muted text-[11px] text-foreground border border-border flex items-center gap-1.5 font-medium"
                        >
                          {btn.type === 'PHONE_NUMBER' ? <Phone className="w-3 h-3 text-emerald-500" /> :
                           btn.type === 'URL' ? <ExternalLink className="w-3 h-3 text-sky-500" /> :
                           <MessageSquare className="w-3 h-3 text-primary" />}
                          <span>{btn.text}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              </div>

              {/* Right Column: Live WhatsApp Bubble Preview */}
              <div className="lg:col-span-6 flex flex-col">
                <span className="text-xs font-semibold text-foreground mb-2 block">
                  Live Preview on Customer's Phone
                </span>
                
                {/* WhatsApp Chat Container Simulator */}
                <div className="flex-1 bg-[#efeae2] dark:bg-zinc-950 p-4 rounded-2xl border border-border flex flex-col justify-start relative overflow-hidden shadow-inner">
                  {/* Subtle WhatsApp background pattern overlay */}
                  <div className="absolute inset-0 opacity-[0.03] dark:opacity-[0.05] pointer-events-none bg-[radial-gradient(#000_1px,transparent_1px)] [background-size:16px_16px]" />

                  {/* Outbound WhatsApp Message Bubble */}
                  <div className="relative self-end max-w-[90%] bg-[#d9fdd3] dark:bg-[#005c4b] text-slate-800 dark:text-zinc-100 rounded-2xl rounded-tr-xs shadow-md p-2.5 border border-emerald-500/20 space-y-2">
                    
                    {/* Header preview in bubble */}
                    {currentTemplate.header_type === 'IMAGE' && activeMediaUrl && (
                      <div className="rounded-xl overflow-hidden aspect-16/9 bg-black/10">
                        <img 
                          src={activeMediaUrl} 
                          alt="Media header" 
                          className="w-full h-full object-cover" 
                        />
                      </div>
                    )}

                    {currentTemplate.header_type === 'DOCUMENT' && (
                      <div className="flex items-center space-x-2.5 p-2 rounded-xl bg-black/5 dark:bg-black/20">
                        <FileText className="w-6 h-6 text-red-500 shrink-0" />
                        <span className="text-xs font-semibold truncate">
                          {activeFilename}
                        </span>
                      </div>
                    )}

                    {currentTemplate.header_type === 'TEXT' && currentTemplate.header_text && (
                      <h4 className="text-xs font-bold leading-tight">
                        {currentTemplate.header_text}
                      </h4>
                    )}

                    {/* Body text with substituted parameters */}
                    <p className="text-xs leading-relaxed whitespace-pre-wrap">
                      {renderPreviewBody()}
                    </p>

                    {/* Footer text */}
                    {currentTemplate.footer_text && (
                      <p className="text-[10px] text-slate-500 dark:text-zinc-400 border-t border-black/5 dark:border-white/10 pt-1">
                        {currentTemplate.footer_text}
                      </p>
                    )}

                    {/* Time & Double Checkmark */}
                    <div className="flex items-center justify-end space-x-1 text-[9px] text-slate-400 dark:text-zinc-400">
                      <span>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <span>✓✓</span>
                    </div>

                    {/* Action buttons list inside WhatsApp bubble */}
                    {currentTemplate.buttons && currentTemplate.buttons.length > 0 && (
                      <div className="border-t border-black/5 dark:border-white/10 pt-1 space-y-1">
                        {currentTemplate.buttons.map((btn, bIdx) => (
                          <div 
                            key={bIdx} 
                            className="py-1.5 px-3 rounded-lg bg-white/70 dark:bg-zinc-900/60 text-center text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 shadow-2xs flex items-center justify-center gap-1.5"
                          >
                            {btn.type === 'PHONE_NUMBER' ? <Phone className="w-3 h-3" /> :
                             btn.type === 'URL' ? <ExternalLink className="w-3 h-3" /> :
                             <MessageSquare className="w-3 h-3" />}
                            <span>{btn.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                  </div>

                </div>
              </div>

            </div>
          )}

          {/* Error Message Alert */}
          {errorMessage && (
            <div className="p-3 bg-destructive/10 border border-destructive/30 rounded-xl flex items-start space-x-2 text-xs text-destructive">
              <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-border bg-card/70 flex items-center justify-between">
          <div className="flex items-center space-x-2 text-xs text-muted-foreground">
            {currentTemplate?.status === 'APPROVED' ? (
              <span className="flex items-center gap-1 text-emerald-500 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Template Approved for WhatsApp Delivery
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-500 font-medium">
                <Clock className="w-3.5 h-3.5" />
                Status: {currentTemplate?.status || 'PENDING'}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={isSending || !currentTemplate}
              className="px-5 py-2.5 bg-primary hover:brightness-110 text-primary-foreground text-xs font-bold rounded-xl shadow-xs flex items-center space-x-2 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isSending ? 'Dispatching...' : 'Send WhatsApp Template'}</span>
            </button>
          </div>
        </div>

      </div>

      {/* Media Picker Modal for optional asset change */}
      <MediaPickerModal
        isOpen={isMediaPickerOpen}
        onClose={() => setIsMediaPickerOpen(false)}
        onSelect={handleSelectMediaFromLibrary}
        zIndex="z-[75]"
      />

    </div>
  );
};
