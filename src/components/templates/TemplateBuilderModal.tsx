import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, 
  Sparkles, 
  Send, 
  Image, 
  Video, 
  FileText, 
  Plus, 
  Trash2, 
  Phone, 
  ExternalLink, 
  MessageSquare, 
  FolderArchive,
  AlertCircle,
  RefreshCw,
  Lock,
  ChevronLeft,
  MoreVertical,
  CheckCircle2,
  Smile,
  Mic,
  Paperclip,
  Camera,
  Signal,
  Battery,
  CheckCheck
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { CustomSelect, type SelectOption } from '@/components/ui/CustomSelect';
import { MediaPickerModal } from '@/components/media/MediaPickerModal';
import { 
  createMetaTemplate, 
  type StoredTemplate, 
  type WhatsAppTemplateVariable, 
  type WhatsAppTemplateButton 
} from '@/lib/templates';
import { useToast } from '@/context/ToastContext';
import type { MediaItem } from '@/components/media/MediaLibraryView';

interface TemplateBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (newTemplate: StoredTemplate) => void;
}

const CATEGORY_OPTIONS: SelectOption[] = [
  {
    value: 'MARKETING',
    label: 'Marketing',
    badge: 'Promotions',
    description: 'Special offers, site visit invites, property announcements & discounts',
    colorDot: '#10b981',
  },
  {
    value: 'UTILITY',
    label: 'Utility',
    badge: 'Transactional',
    description: 'Digital brochures, floor plans, legal paperwork, payment & booking receipts',
    colorDot: '#3b82f6',
  },
  {
    value: 'AUTHENTICATION',
    label: 'Authentication',
    badge: 'Security',
    description: 'One-time verification codes, customer portal logins, account authentication',
    colorDot: '#f59e0b',
  },
];

const LANGUAGE_OPTIONS: SelectOption[] = [
  { value: 'en_US', label: 'English (US)', badge: 'en_US', description: 'English United States' },
  { value: 'en_GB', label: 'English (UK)', badge: 'en_GB', description: 'English United Kingdom' },
  { value: 'en', label: 'English (Generic)', badge: 'en', description: 'Universal English' },
  { value: 'hi', label: 'Hindi (हिंदी)', badge: 'hi', description: 'Hindi National Language' },
  { value: 'mr', label: 'Marathi (मराठी)', badge: 'mr', description: 'Maharashtra Region' },
  { value: 'gu', label: 'Gujarati (ગુજરાતી)', badge: 'gu', description: 'Gujarat Region' },
  { value: 'kn', label: 'Kannada (ಕನ್ನಡ)', badge: 'kn', description: 'Karnataka Region' },
  { value: 'te', label: 'Telugu (తెలుగు)', badge: 'te', description: 'Andhra & Telangana Region' },
  { value: 'ta', label: 'Tamil (தமிழ்)', badge: 'ta', description: 'Tamil Nadu Region' },
];

const BUTTON_TYPE_OPTIONS: SelectOption[] = [
  {
    value: 'QUICK_REPLY',
    label: 'Quick Reply Button',
    badge: 'Quick Action',
    description: 'Instant response pill for one-tap lead engagement',
    colorDot: '#10b981',
  },
  {
    value: 'URL',
    label: 'Visit Website (URL)',
    badge: 'Web Link',
    description: 'Clickable link to virtual tour, brochure, or portal',
    colorDot: '#38bdf8',
  },
  {
    value: 'PHONE_NUMBER',
    label: 'Call Phone Number',
    badge: 'Direct Call',
    description: 'Instant tap-to-call direct sales phone dialer',
    colorDot: '#a855f7',
  },
];

export const TemplateBuilderModal: React.FC<TemplateBuilderModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  // Form State
  const [templateName, setTemplateName] = useState('');
  const [category, setCategory] = useState<'MARKETING' | 'UTILITY' | 'AUTHENTICATION'>('MARKETING');
  const [language, setLanguage] = useState('en_US');

  // Header State
  const [headerType, setHeaderType] = useState<'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'>('IMAGE');
  const [headerText, setHeaderText] = useState('');
  const [headerMediaUrl, setHeaderMediaUrl] = useState('');
  const [headerFilename, setHeaderFilename] = useState('');

  // Body State
  const [bodyText, setBodyText] = useState(
    'Hello {{1}}, thank you for your interest in Livmore Realtors! We would love to share our exclusive project details and brochure for {{2}}. Would you like to schedule a private walkthrough this weekend?'
  );
  const [variableLabels, setVariableLabels] = useState<Record<string, { name: string; example: string }>>({
    '1': { name: 'Customer Name', example: 'Client Name' },
    '2': { name: 'Property Configuration', example: 'Luxury Villa Plots' },
  });

  // Footer State
  const [footerText, setFooterText] = useState('LIVMORE REALTORS · AI SALES SYSTEM');

  // Buttons State
  const [buttons, setButtons] = useState<WhatsAppTemplateButton[]>([
    { type: 'QUICK_REPLY', text: 'Yes, Schedule Visit' },
    { type: 'PHONE_NUMBER', text: 'Call Advisory Team', phone_number: '+919876543210' },
  ]);

  // Media Picker state
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const { success: toastSuccess, error: toastError } = useToast();

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setTemplateName('');
      setCategory('MARKETING');
      setValidationError(null);
    }
  }, [isOpen]);

  // Auto-detect variable tokens in bodyText (e.g. {{1}}, {{2}})
  const detectedVarNumbers = useMemo(() => {
    const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
    const unique = Array.from(new Set(matches.map(m => m.replace(/\D/g, ''))));
    return unique.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  }, [bodyText]);

  // Keep variableLabels in sync with detected tokens
  useEffect(() => {
    setVariableLabels(prev => {
      const next: Record<string, { name: string; example: string }> = {};
      detectedVarNumbers.forEach((num) => {
        next[num] = prev[num] || {
          name: num === '1' ? 'Customer Name' : num === '2' ? 'Property Name' : `Variable ${num}`,
          example: num === '1' ? 'Client Name' : num === '2' ? 'Luxury Villa Plots' : `Sample ${num}`,
        };
      });
      return next;
    });
  }, [detectedVarNumbers]);

  // Live Preview calculation - Must be declared before any return
  const previewBody = useMemo(() => {
    let text = bodyText;
    detectedVarNumbers.forEach(num => {
      const exampleVal = variableLabels[num]?.example || `[${variableLabels[num]?.name || `Var ${num}`}]`;
      text = text.replaceAll(`{{${num}}}`, exampleVal);
    });
    return text;
  }, [bodyText, detectedVarNumbers, variableLabels]);

  if (!isOpen) return null;

  // Insert a new variable {{N}} into body text
  const handleAddVariable = () => {
    const nextNum = detectedVarNumbers.length > 0 
      ? Math.max(...detectedVarNumbers.map(n => parseInt(n, 10))) + 1 
      : 1;
    setBodyText(prev => `${prev} {{${nextNum}}}`);
  };

  // Add formatting tag (*bold*, _italic_, ~strike~, code)
  const handleInsertFormatting = (prefix: string, suffix: string) => {
    setBodyText(prev => `${prev} ${prefix}text${suffix}`);
  };

  // Handle Media Selection from Platform Library
  const handleSelectMedia = (item: MediaItem) => {
    setHeaderMediaUrl(item.url);
    setHeaderFilename(item.name);
    
    // Auto-align header type based on media file
    const lowerName = item.name.toLowerCase();
    const type = (item.type || '').toLowerCase();
    if (type.startsWith('image/') || lowerName.match(/\.(jpg|jpeg|png|webp|gif)$/)) {
      setHeaderType('IMAGE');
    } else if (type.startsWith('video/') || lowerName.match(/\.(mp4|mov|avi|mkv)$/)) {
      setHeaderType('VIDEO');
    } else {
      setHeaderType('DOCUMENT');
    }
  };

  // Add a button
  const handleAddButton = () => {
    if (buttons.length >= 3) {
      toastError('Maximum 3 buttons allowed per WhatsApp template.');
      return;
    }
    setButtons(prev => [...prev, { type: 'QUICK_REPLY', text: 'Quick Action' }]);
  };

  const handleRemoveButton = (index: number) => {
    setButtons(prev => prev.filter((_, idx) => idx !== index));
  };

  // Submit to Meta
  const handleSubmit = async () => {
    setValidationError(null);

    // Validation
    const cleanName = templateName.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!cleanName) {
      setValidationError('Please enter a valid Template Name (letters, numbers and underscores only).');
      return;
    }

    if (!bodyText.trim()) {
      setValidationError('Message body text cannot be empty.');
      return;
    }

    if (headerType !== 'NONE' && headerType !== 'TEXT' && !headerMediaUrl.trim()) {
      setValidationError(`Please attach a ${headerType.toLowerCase()} file from your Media Library for Meta approval.`);
      return;
    }

    // Check variable examples
    for (const num of detectedVarNumbers) {
      if (!variableLabels[num]?.example?.trim()) {
        setValidationError(`Please provide an example value for Variable {{${num}}} (${variableLabels[num]?.name || 'Variable'}).`);
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const variablesArray: WhatsAppTemplateVariable[] = detectedVarNumbers.map(num => ({
        id: num,
        name: variableLabels[num]?.name || `Variable ${num}`,
        example: variableLabels[num]?.example || 'Sample',
      }));

      const res = await createMetaTemplate({
        name: cleanName,
        category,
        language,
        header_type: headerType,
        header_text: headerType === 'TEXT' ? headerText : undefined,
        header_media_url: headerMediaUrl || null,
        header_filename: headerFilename || null,
        body_text: bodyText,
        variables: variablesArray,
        footer_text: footerText,
        buttons,
      });

      if (!res.success || !res.template) {
        throw new Error(res.error || 'Failed to submit template to Meta.');
      }

      toastSuccess('Template Submitted!', `Template "${cleanName}" submitted for Meta review.`);
      onCreated(res.template);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error creating template';
      setValidationError(msg);
      toastError('Submission Failed', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-3 sm:p-4 animate-in fade-in select-none">
      <div className="glass-panel bg-card/95 rounded-2xl max-w-5xl w-full flex flex-col max-h-[94vh] shadow-2xl border border-border overflow-hidden text-foreground">
        
        {/* Modal Header */}
        <div className="px-6 py-3.5 border-b border-border flex items-center justify-between bg-muted/20 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-foreground">Create WhatsApp Template for Meta Approval</h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-bold">
                  v21.0 API
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Design message templates with media headers, dynamic variables, and buttons.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Validation Error Alert */}
        {validationError && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center space-x-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        {/* Body Split: Left Editor (58%) | Right Live Mobile Smartphone WhatsApp View (42%) */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-0">
          
          {/* LEFT: TEMPLATE BUILDER FORM */}
          <div className="lg:col-span-7 p-5 sm:p-6 overflow-y-auto space-y-6 border-b lg:border-b-0 lg:border-r border-border">
            
            {/* 1. Template Basics */}
            <div className="space-y-3">
              <div className="flex items-center space-x-2">
                <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center font-mono">1</span>
                <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Template Information</h3>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Template Name <span className="text-primary">*</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. livmore_brochure_invite"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))}
                  className="w-full px-3 py-2 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
                />
                <span className="text-[10px] text-muted-foreground mt-0.5 block font-mono">
                  Lowercase letters and underscores only (Meta standard)
                </span>
              </div>

              {/* Styled Category and Language Dropdowns */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1.5">
                    Category <span className="text-primary">*</span>
                  </label>
                  <CustomSelect
                    value={category}
                    onChange={(val) => setCategory(val as any)}
                    options={CATEGORY_OPTIONS}
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1.5">
                    Language <span className="text-primary">*</span>
                  </label>
                  <CustomSelect
                    value={language}
                    onChange={(val) => setLanguage(val)}
                    options={LANGUAGE_OPTIONS}
                    searchable
                  />
                </div>
              </div>
            </div>

            {/* 2. Header Section */}
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center font-mono">2</span>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Header (Optional)</h3>
                </div>
                <span className="text-[10px] text-muted-foreground">Locked media asset or text</span>
              </div>

              {/* Header Type Tabs */}
              <div className="grid grid-cols-5 gap-1.5 p-1 bg-muted/40 rounded-xl border border-border">
                {(
                  [
                    { id: 'NONE', label: 'None' },
                    { id: 'TEXT', label: 'Text' },
                    { id: 'IMAGE', label: 'Image' },
                    { id: 'VIDEO', label: 'Video' },
                    { id: 'DOCUMENT', label: 'PDF' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHeaderType(tab.id)}
                    className={cn(
                      "py-1.5 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center",
                      headerType === tab.id
                        ? "bg-primary text-primary-foreground font-bold shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Text Header Input */}
              {headerType === 'TEXT' && (
                <div className="space-y-1 animate-in fade-in">
                  <label className="text-xs font-semibold text-foreground block">Header Text</label>
                  <input
                    type="text"
                    placeholder="e.g. Exclusive Property Showcase 🏡"
                    value={headerText}
                    onChange={(e) => setHeaderText(e.target.value)}
                    maxLength={60}
                    className="w-full px-3 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground">
                    <span>Keep text brief and engaging</span>
                    <span className="font-mono">{headerText.length}/60</span>
                  </div>
                </div>
              )}

              {/* Media Header File Selection */}
              {(headerType === 'IMAGE' || headerType === 'VIDEO' || headerType === 'DOCUMENT') && (
                <div className="p-3.5 bg-muted/20 border border-border rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Lock className="w-3.5 h-3.5 text-primary" />
                      <span className="text-xs font-bold text-foreground">
                        {headerType === 'IMAGE' ? 'Image Sample (Photo/Banner)' :
                         headerType === 'VIDEO' ? 'Video Sample (Walkthrough)' :
                         'Document Sample (PDF Brochure)'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsMediaPickerOpen(true)}
                      className="px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-xs font-bold transition-colors flex items-center space-x-1.5 cursor-pointer"
                    >
                      <FolderArchive className="w-3.5 h-3.5" />
                      <span>Choose from Media Library</span>
                    </button>
                  </div>

                  {headerMediaUrl ? (
                    <div className="flex items-center space-x-3 p-2 bg-card rounded-lg border border-border">
                      {headerType === 'IMAGE' && (
                        <img src={headerMediaUrl} alt="Thumbnail" className="w-12 h-12 object-cover rounded-md border border-border" />
                      )}
                      {headerType === 'DOCUMENT' && (
                        <div className="w-12 h-12 rounded-md bg-red-500/10 text-red-500 flex items-center justify-center">
                          <FileText className="w-6 h-6" />
                        </div>
                      )}
                      {headerType === 'VIDEO' && (
                        <div className="w-12 h-12 rounded-md bg-blue-500/10 text-blue-500 flex items-center justify-center">
                          <Video className="w-6 h-6" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-foreground truncate">{headerFilename || 'Asset from Media Library'}</p>
                        <p className="text-[10px] text-muted-foreground font-mono truncate">{headerMediaUrl}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setHeaderMediaUrl('');
                          setHeaderFilename('');
                        }}
                        className="text-muted-foreground hover:text-destructive p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="text-center py-4 border border-dashed border-border rounded-lg">
                      <p className="text-xs text-muted-foreground">No media asset chosen yet.</p>
                      <p className="text-[10px] text-muted-foreground/80 mt-0.5">
                        Meta requires an approved sample file of your {headerType.toLowerCase()} to approve the template.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Body Section */}
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center font-mono">3</span>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Message Body <span className="text-primary">*</span>
                  </h3>
                </div>

                <div className="flex items-center space-x-1.5">
                  <button
                    type="button"
                    onClick={() => handleInsertFormatting('*', '*')}
                    className="px-2 py-0.5 text-xs font-bold rounded-md bg-muted/60 hover:bg-muted text-foreground"
                    title="Bold"
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertFormatting('_', '_')}
                    className="px-2 py-0.5 text-xs italic rounded-md bg-muted/60 hover:bg-muted text-foreground"
                    title="Italic"
                  >
                    I
                  </button>
                  <button
                    type="button"
                    onClick={handleAddVariable}
                    className="px-2.5 py-1 text-xs font-bold rounded-lg bg-primary/15 text-primary hover:bg-primary/25 flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Variable</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={5}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="Enter template message text here. Use {{1}}, {{2}} for dynamic customer parameters..."
                className="w-full px-3 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 leading-relaxed font-sans"
              />

              {/* Dynamic Variables Mapping Box */}
              {detectedVarNumbers.length > 0 && (
                <div className="p-3.5 bg-muted/20 border border-border rounded-xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">
                      Dynamic Variables & Meta Examples ({detectedVarNumbers.length})
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">Required by Meta review</span>
                  </div>

                  <div className="space-y-2.5">
                    {detectedVarNumbers.map(num => (
                      <div key={num} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-card p-2.5 rounded-xl border border-border">
                        <div className="sm:col-span-2 flex items-center space-x-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-primary/20 text-primary font-mono font-bold text-xs">
                            {`{{${num}}}`}
                          </span>
                        </div>

                        <div className="sm:col-span-5">
                          <label className="text-[10px] text-muted-foreground block font-medium mb-0.5">Variable Name / Label</label>
                          <input
                            type="text"
                            placeholder="e.g. Customer Name"
                            value={variableLabels[num]?.name || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariableLabels(prev => ({
                                ...prev,
                                [num]: { ...prev[num], name: val }
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 bg-muted/40 border border-border rounded-lg text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40"
                          />
                        </div>

                        <div className="sm:col-span-5">
                          <label className="text-[10px] text-muted-foreground block font-medium mb-0.5">Sample Value for Meta</label>
                          <input
                            type="text"
                            placeholder="e.g. Rahul Sharma"
                            value={variableLabels[num]?.example || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVariableLabels(prev => ({
                                ...prev,
                                [num]: { ...prev[num], example: val }
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 bg-muted/40 border border-border rounded-lg text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 4. Footer Section */}
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center font-mono">4</span>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Footer (Optional)</h3>
                </div>
                <span className="text-[10px] text-muted-foreground">Disclaimer or brand slogan</span>
              </div>

              <input
                type="text"
                placeholder="e.g. Reply STOP to unsubscribe · Livmore Realtors"
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                className="w-full px-3 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
              />
            </div>

            {/* 5. Buttons Section */}
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center font-mono">5</span>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Buttons (Optional)</h3>
                </div>

                <button
                  type="button"
                  onClick={handleAddButton}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-muted hover:bg-muted/80 text-foreground flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Button</span>
                </button>
              </div>

              {buttons.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">No buttons added.</p>
              ) : (
                <div className="space-y-3">
                  {buttons.map((btn, idx) => (
                    <div key={idx} className="p-3 bg-muted/20 border border-border rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        {/* Custom Styled Dropdown for Button Type */}
                        <div className="flex-1 min-w-0">
                          <CustomSelect
                            value={btn.type}
                            onChange={(val) => {
                              setButtons(prev => prev.map((b, i) => i === idx ? { ...b, type: val as any } : b));
                            }}
                            options={BUTTON_TYPE_OPTIONS}
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveButton(idx)}
                          className="text-muted-foreground hover:text-destructive p-1.5 rounded-lg hover:bg-destructive/10 transition-colors cursor-pointer shrink-0"
                          title="Remove button"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <input
                            type="text"
                            placeholder="Button label (e.g. Schedule Visit)"
                            value={btn.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setButtons(prev => prev.map((b, i) => i === idx ? { ...b, text: val } : b));
                            }}
                            className="w-full px-2.5 py-1.5 bg-card border border-border rounded-lg text-xs text-foreground"
                          />
                        </div>

                        {btn.type === 'URL' && (
                          <div>
                            <input
                              type="url"
                              placeholder="https://livmore.online"
                              value={btn.url || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setButtons(prev => prev.map((b, i) => i === idx ? { ...b, url: val } : b));
                              }}
                              className="w-full px-2.5 py-1.5 bg-card border border-border rounded-lg text-xs text-foreground font-mono"
                            />
                          </div>
                        )}

                        {btn.type === 'PHONE_NUMBER' && (
                          <div>
                            <input
                              type="text"
                              placeholder="+919876543210"
                              value={btn.phone_number || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setButtons(prev => prev.map((b, i) => i === idx ? { ...b, phone_number: val } : b));
                              }}
                              className="w-full px-2.5 py-1.5 bg-card border border-border rounded-lg text-xs text-foreground font-mono"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>

          {/* RIGHT: REALISTIC MOBILE PHONE SCREEN WHATSAPP PREVIEW */}
          <div className="lg:col-span-5 p-4 sm:p-6 bg-muted/15 flex flex-col justify-between overflow-y-auto">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-primary" />
                  <span>Mobile Phone Preview</span>
                </span>
                <span className="text-[10px] font-mono text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 font-bold">
                  WhatsApp Live
                </span>
              </div>

              {/* Realistic Smartphone Hardware Chassis */}
              <div className="relative w-full max-w-[325px] mx-auto rounded-[46px] p-2.5 bg-gradient-to-b from-slate-800 via-slate-900 to-black shadow-[0_25px_60px_-15px_rgba(0,0,0,0.8)] border-4 border-slate-700/60 flex flex-col">
                
                {/* Inner Mobile Screen Bezel */}
                <div className="rounded-[36px] overflow-hidden bg-[#0b141a] flex flex-col h-[560px] border border-white/10 relative shadow-inner select-none">
                  
                  {/* Top Mobile Status Bar */}
                  <div className="pt-2 px-6 pb-1 bg-[#1f2c34] flex items-center justify-between text-white text-[11px] font-semibold shrink-0 z-10 select-none">
                    <span>9:41</span>
                    {/* Dynamic Island / Notch */}
                    <div className="w-20 h-4 bg-black rounded-full mx-auto flex items-center justify-end pr-1.5 shadow-xs">
                      <span className="w-2 h-2 rounded-full bg-slate-900 border border-slate-800" />
                    </div>
                    <div className="flex items-center space-x-1.5 text-white">
                      <Signal className="w-3 h-3" />
                      <span className="text-[10px] font-bold">5G</span>
                      <Battery className="w-3.5 h-3.5" />
                    </div>
                  </div>

                  {/* WhatsApp App Navigation Bar */}
                  <div className="px-3 py-2 bg-[#1f2c34] border-b border-black/20 flex items-center justify-between text-white shrink-0 z-10">
                    <div className="flex items-center space-x-2 min-w-0">
                      <ChevronLeft className="w-4 h-4 text-[#00a884] -ml-1 shrink-0" />
                      <div className="relative shrink-0">
                        <div className="w-7 h-7 rounded-full bg-emerald-600 text-white font-bold text-[10px] flex items-center justify-center shadow-xs">
                          SF
                        </div>
                        <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-emerald-400 border border-[#1f2c34]" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center space-x-1">
                          <span className="text-[11px] font-bold text-white truncate max-w-[105px]">
                            Livmore Realtors
                          </span>
                          <CheckCircle2 className="w-3 h-3 text-[#00a884] shrink-0" />
                        </div>
                        <span className="text-[9px] text-emerald-400 block leading-none">
                          Official Business
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center space-x-3 text-white/80 shrink-0">
                      <Video className="w-3.5 h-3.5 hover:text-white transition-colors" />
                      <Phone className="w-3 h-3 hover:text-white transition-colors" />
                      <MoreVertical className="w-3.5 h-3.5 hover:text-white transition-colors" />
                    </div>
                  </div>

                  {/* WhatsApp Chat Conversation Area */}
                  <div className="flex-1 p-2.5 overflow-y-auto space-y-2.5 bg-[#0b141a] relative flex flex-col justify-start">
                    {/* Subtle wallpaper background pattern */}
                    <div className="absolute inset-0 opacity-[0.04] pointer-events-none bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]" />

                    {/* Security Encryption Pill */}
                    <div className="relative mx-auto max-w-[210px] px-2.5 py-1 rounded-md bg-[#182229] border border-amber-500/20 text-center shadow-2xs">
                      <p className="text-[8px] text-[#ffd279] font-medium leading-tight">
                        🔒 Messages and calls are end-to-end encrypted.
                      </p>
                    </div>

                    {/* Date Pill */}
                    <div className="relative mx-auto px-2 py-0.5 rounded-md bg-[#182229] border border-white/5 text-[8px] text-white/60 font-medium uppercase tracking-wider">
                      Today
                    </div>

                    {/* Outbound Template Message Bubble */}
                    <div className="relative self-end max-w-[94%] bg-[#005c4b] text-[#e9edef] rounded-2xl rounded-tr-xs shadow-lg overflow-hidden border border-emerald-500/20 animate-in fade-in">
                      
                      {/* Header Preview inside WhatsApp Bubble */}
                      {headerType === 'IMAGE' && (
                        <div className="h-36 bg-black/40 relative overflow-hidden flex items-center justify-center">
                          {headerMediaUrl ? (
                            <img src={headerMediaUrl} alt="Preview" className="w-full h-full object-cover" />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-white/60 space-y-1">
                              <Image className="w-7 h-7 opacity-75" />
                              <span className="text-[10px]">Header Image</span>
                            </div>
                          )}
                        </div>
                      )}

                      {headerType === 'VIDEO' && (
                        <div className="h-36 bg-black/60 relative overflow-hidden flex items-center justify-center">
                          {headerMediaUrl ? (
                            <video src={headerMediaUrl} controls className="w-full h-full object-cover" />
                          ) : (
                            <div className="flex flex-col items-center justify-center text-white/60 space-y-1">
                              <Video className="w-7 h-7 opacity-75" />
                              <span className="text-[10px]">Header Video</span>
                            </div>
                          )}
                        </div>
                      )}

                      {headerType === 'DOCUMENT' && (
                        <div className="p-2.5 bg-black/30 border-b border-white/10 flex items-center space-x-2">
                          <div className="w-8 h-8 rounded-lg bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-bold text-white truncate">{headerFilename || 'Document.pdf'}</p>
                            <p className="text-[9px] text-white/60 uppercase font-mono">1.4 MB • PDF Document</p>
                          </div>
                        </div>
                      )}

                      {headerType === 'TEXT' && headerText && (
                        <div className="px-3 pt-2.5 text-xs font-bold text-white leading-tight">
                          {headerText}
                        </div>
                      )}

                      {/* Body Text with Dynamic Variables Substituted */}
                      <div className="p-2.5 text-[11px] text-[#e9edef] leading-relaxed whitespace-pre-wrap">
                        {previewBody}
                      </div>

                      {/* Footer & Timestamp */}
                      <div className="px-2.5 pb-2 flex items-center justify-between text-[9px] text-white/60 border-t border-white/5 pt-1">
                        <span className="truncate pr-1 text-[8px]">{footerText || 'Livmore Realtors AI Sales System'}</span>
                        <div className="flex items-center space-x-1 shrink-0 font-mono">
                          <span>9:41 AM</span>
                          <CheckCheck className="w-3 h-3 text-[#53bdeb]" />
                        </div>
                      </div>

                      {/* Action Buttons Rendered inside WhatsApp Bubble */}
                      {buttons.length > 0 && (
                        <div className="border-t border-white/10 divide-y divide-white/10 bg-black/10">
                          {buttons.map((b, i) => (
                            <div
                              key={i}
                              className="py-1.5 px-2 text-center text-[10px] font-bold text-[#53bdeb] flex items-center justify-center gap-1.5"
                            >
                              {b.type === 'PHONE_NUMBER' && <Phone className="w-2.5 h-2.5" />}
                              {b.type === 'URL' && <ExternalLink className="w-2.5 h-2.5" />}
                              {b.type === 'QUICK_REPLY' && <MessageSquare className="w-2.5 h-2.5" />}
                              <span className="truncate">{b.text}</span>
                            </div>
                          ))}
                        </div>
                      )}

                    </div>

                  </div>

                  {/* Phone Bottom WhatsApp Message Input Mockup */}
                  <div className="p-1.5 bg-[#1f2c34] border-t border-black/20 flex items-center space-x-1.5 shrink-0 z-10">
                    <div className="flex-1 bg-[#2a3942] rounded-full px-2.5 py-1 flex items-center space-x-1.5 text-white/60 text-xs">
                      <Smile className="w-3.5 h-3.5 shrink-0" />
                      <span className="flex-1 text-[10px] text-white/40">Message</span>
                      <Paperclip className="w-3 h-3 shrink-0" />
                      <Camera className="w-3 h-3 shrink-0" />
                    </div>
                    <div className="w-6 h-6 rounded-full bg-[#00a884] text-white flex items-center justify-center shrink-0 shadow-xs">
                      <Mic className="w-3 h-3" />
                    </div>
                  </div>

                  {/* Home Bar */}
                  <div className="bg-[#1f2c34] pb-1 pt-0.5 shrink-0 z-10">
                    <div className="w-24 h-1 bg-white/40 rounded-full mx-auto" />
                  </div>

                </div>
              </div>
            </div>

            {/* Modal Bottom Submit Actions */}
            <div className="pt-4 border-t border-border flex items-center justify-end space-x-2.5 mt-3">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-3.5 py-2 rounded-xl border border-border text-foreground hover:bg-muted text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs hover:brightness-110 shadow-sm transition-all flex items-center space-x-2 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Submitting to Meta...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit Template for Approval</span>
                  </>
                )}
              </button>
            </div>

          </div>

        </div>

      </div>

      {/* Media Picker Modal */}
      <MediaPickerModal
        isOpen={isMediaPickerOpen}
        onClose={() => setIsMediaPickerOpen(false)}
        onSelect={handleSelectMedia}
      />
    </div>
  );
};
