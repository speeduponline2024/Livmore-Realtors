import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { 
  Search, 
  Send, 
  Clock, 
  AlertTriangle, 
  AlertCircle,
  FileText, 
  ExternalLink, 
  Check, 
  CheckCheck, 
  Building2, 
  Sparkles, 
  MousePointerClick, 
  MapPin,
  Paperclip,
  Upload,
  FolderArchive,
  X,
  Bot,
  User,
  Maximize2,
  Download,
  Mic,
  ChevronDown,
  Image as ImageIcon
} from 'lucide-react';
import { supabase, getAutomationApiUrl } from '@/lib/supabase';
import { 
  cn, 
  formatPhoneNumber, 
  formatMessageDateDivider, 
  formatConversationTimestamp, 
  formatFullDateTime, 
  isSameCalendarDay 
} from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { MediaPickerModal } from '@/components/media/MediaPickerModal';
import { 
  renderTemplateMessageBody, 
  resolveConversationPreviewText, 
  getLocalTemplates, 
  syncTemplatesWithMeta, 
  type StoredTemplate 
} from '@/lib/templates';
import type { MediaItem } from '@/components/media/MediaLibraryView';
import type { Conversation, Message, Contact } from '@/types/database';

interface ChatViewProps {
  selectedContactId?: string | null;
  onOpenCrmLead?: (contactId: string) => void;
  onOpenTemplateModal: (contact: Contact) => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  selectedContactId,
  onOpenCrmLead,
  onOpenTemplateModal,
}) => {
  const CONVERSATIONS_PAGE_SIZE = 25;
  const MESSAGES_PAGE_SIZE = 20;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [convPage, setConvPage] = useState(0);
  const [hasMoreConvs, setHasMoreConvs] = useState(true);
  const [isLoadingMoreConvs, setIsLoadingMoreConvs] = useState(false);

  // Template definitions cache for resolving full message text
  const [templates, setTemplates] = useState<StoredTemplate[]>(() => getLocalTemplates());

  useEffect(() => {
    const cached = getLocalTemplates();
    if (cached.length === 0) {
      syncTemplatesWithMeta()
        .then(fetched => {
          if (fetched && fetched.length > 0) setTemplates(fetched);
        })
        .catch(() => {});
    } else {
      setTemplates(cached);
    }
  }, []);

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const selectedConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedConvIdRef.current = selectedConvId;
  }, [selectedConvId]);

  // Jump to specific contact conversation if selectedContactId prop is provided
  useEffect(() => {
    if (!selectedContactId) return;
    const existing = conversations.find(c => c.contact_id === selectedContactId);
    if (existing) {
      setSelectedConvId(existing.id);
    } else {
      supabase
        .from('conversations')
        .select(`*, contact:contacts(*)`)
        .eq('contact_id', selectedContactId)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            const fetched = data as unknown as Conversation;
            setConversations(prev => [fetched, ...prev.filter(c => c.id !== fetched.id)]);
            setSelectedConvId(fetched.id);
          }
        });
    }
  }, [selectedContactId]);

  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false);
  const [oldestMessageTimestamp, setOldestMessageTimestamp] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Pending Attachment State
  interface PendingAttachment {
    name: string;
    size?: number;
    type: string;
    url?: string;
    file?: File;
    previewUrl?: string;
  }
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<{ url: string; title?: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Close media preview on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewMedia(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleFileFromPc = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
    setPendingAttachment({
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
      file,
      previewUrl,
    });
    setIsAttachMenuOpen(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSelectMediaFromLibrary = (item: MediaItem) => {
    setPendingAttachment({
      name: item.name,
      size: item.size,
      type: item.type,
      url: item.url,
      previewUrl: item.type.startsWith('image/') ? item.url : undefined,
    });
  };

  const formatBytes = (bytes?: number) => {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollSnapshotRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const isPrependingOlderRef = useRef(false);
  const isInitialLoadForConvRef = useRef(true);
  const shouldScrollToBottomRef = useRef(false);
  const [showScrollBottomBtn, setShowScrollBottomBtn] = useState(false);
  const messagesCacheRef = useRef<Map<string, { msgs: Message[]; hasMore: boolean; oldestTs: string | null }>>(new Map());

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  }, []);

  const handleChatScroll = useCallback(() => {
    const container = chatScrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    setShowScrollBottomBtn(distanceFromBottom > 220);
  }, []);

  const { error: toastError, success: toastSuccess } = useToast();

  // Fetch initial conversations (limit 25)
  const fetchConversations = async () => {
    try {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('conversations')
        .select(`
          *,
          contact:contacts(*)
        `)
        .order('last_message_at', { ascending: false })
        .range(0, CONVERSATIONS_PAGE_SIZE - 1);

      if (error) throw error;
      const initialConvs = (data || []) as Conversation[];
      setConversations(initialConvs);
      setConvPage(0);
      setHasMoreConvs(initialConvs.length === CONVERSATIONS_PAGE_SIZE);

      // Auto-select first if none selected
      if (!selectedConvIdRef.current && initialConvs.length > 0) {
        setSelectedConvId(initialConvs[0].id);
      }
    } catch (err) {
      console.error('Error fetching conversations:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // Load next 25 conversations
  const loadMoreConversations = async () => {
    if (isLoadingMoreConvs || !hasMoreConvs) return;
    setIsLoadingMoreConvs(true);
    try {
      const nextPage = convPage + 1;
      const start = nextPage * CONVERSATIONS_PAGE_SIZE;
      const end = start + CONVERSATIONS_PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from('conversations')
        .select(`
          *,
          contact:contacts(*)
        `)
        .order('last_message_at', { ascending: false })
        .range(start, end);

      if (error) throw error;
      const newConvs = (data || []) as Conversation[];
      if (newConvs.length > 0) {
        setConversations(prev => {
          const existingIds = new Set(prev.map(c => c.id));
          const filtered = newConvs.filter(c => !existingIds.has(c.id));
          return [...prev, ...filtered];
        });
        setConvPage(nextPage);
        if (newConvs.length < CONVERSATIONS_PAGE_SIZE) {
          setHasMoreConvs(false);
        }
      } else {
        setHasMoreConvs(false);
      }
    } catch (err) {
      console.error('Error loading more conversations:', err);
    } finally {
      setIsLoadingMoreConvs(false);
    }
  };

  // Fetch latest 20 messages for active conversation with instant cache-first display
  const fetchMessages = async (convId: string) => {
    try {
      const cached = messagesCacheRef.current.get(convId);
      if (cached && cached.msgs.length > 0) {
        setMessages(cached.msgs);
        setHasMoreMessages(cached.hasMore);
        setOldestMessageTimestamp(cached.oldestTs);
        setIsLoadingMessages(false);
      } else {
        setIsLoadingMessages(true);
      }

      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', convId)
        .order('created_at', { ascending: false })
        .limit(MESSAGES_PAGE_SIZE);

      if (error) throw error;
      const rawMsgs = (data || []) as Message[];
      const chronMsgs = [...rawMsgs].reverse();
      const hasMore = rawMsgs.length === MESSAGES_PAGE_SIZE;
      const oldestTs = chronMsgs.length > 0 ? chronMsgs[0].created_at : null;

      setMessages(chronMsgs);
      setHasMoreMessages(hasMore);
      setOldestMessageTimestamp(oldestTs);

      messagesCacheRef.current.set(convId, {
        msgs: chronMsgs,
        hasMore,
        oldestTs,
      });

      // Reset unread count in DB and in memory
      await supabase
        .from('conversations')
        .update({ unread_count: 0 })
        .eq('id', convId);

      setConversations(prev =>
        prev.map(c => (c.id === convId ? { ...c, unread_count: 0 } : c))
      );
    } catch (err) {
      console.error('Error fetching messages:', err);
    } finally {
      setIsLoadingMessages(false);
    }
  };

  // Load older 20 messages for active conversation with smooth scroll anchoring
  const loadOlderMessages = async () => {
    if (!selectedConvId || isLoadingOlderMessages || !hasMoreMessages || !oldestMessageTimestamp) return;

    // Capture exact scroll dimensions before prepending DOM elements
    const container = chatScrollContainerRef.current;
    if (container) {
      scrollSnapshotRef.current = {
        scrollHeight: container.scrollHeight,
        scrollTop: container.scrollTop,
      };
      isPrependingOlderRef.current = true;
    }

    setIsLoadingOlderMessages(true);
    try {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('conversation_id', selectedConvId)
        .lt('created_at', oldestMessageTimestamp)
        .order('created_at', { ascending: false })
        .limit(MESSAGES_PAGE_SIZE);

      if (error) throw error;
      const olderRaw = (data || []) as Message[];
      if (olderRaw.length > 0) {
        const chronOlder = [...olderRaw].reverse();
        setMessages(prev => {
          const updated = [...chronOlder, ...prev];
          if (selectedConvId) {
            messagesCacheRef.current.set(selectedConvId, {
              msgs: updated,
              hasMore: olderRaw.length === MESSAGES_PAGE_SIZE,
              oldestTs: chronOlder[0].created_at,
            });
          }
          return updated;
        });
        setOldestMessageTimestamp(chronOlder[0].created_at);
        if (olderRaw.length < MESSAGES_PAGE_SIZE) {
          setHasMoreMessages(false);
        }
      } else {
        setHasMoreMessages(false);
        isPrependingOlderRef.current = false;
        scrollSnapshotRef.current = null;
      }
    } catch (err) {
      console.error('Error loading older messages:', err);
      isPrependingOlderRef.current = false;
      scrollSnapshotRef.current = null;
    } finally {
      setIsLoadingOlderMessages(false);
    }
  };

  // Setup Realtime subscriptions once on mount (decoupled from active conversation)
  useEffect(() => {
    fetchConversations();

    const convSubscription = supabase
      .channel('public:conversations_realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, (payload) => {
        const updated = payload.new as Conversation;
        if (payload.eventType === 'INSERT') {
          supabase
            .from('conversations')
            .select('*, contact:contacts(*)')
            .eq('id', updated.id)
            .single()
            .then(({ data }) => {
              if (data) {
                setConversations(prev => [data as Conversation, ...prev.filter(c => c.id !== data.id)]);
              }
            });
        } else if (payload.eventType === 'UPDATE') {
          setConversations(prev =>
            prev.map(c => (c.id === updated.id ? { ...c, ...updated, contact: c.contact } : c))
          );
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'contacts' }, (payload) => {
        const updatedContact = payload.new as Contact;
        setConversations(prev =>
          prev.map(c => (c.contact_id === updatedContact.id ? { ...c, contact: { ...c.contact, ...updatedContact } } : c))
        );
      })
      .subscribe();

    const msgSubscription = supabase
      .channel('public:messages_realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
        const newMsg = payload.new as Message;
        if (newMsg.conversation_id === selectedConvIdRef.current) {
          setMessages(prev => {
            if (prev.some(m => m.id === newMsg.id)) return prev;

            // Reconcile outbound message with optimistic temp message
            if (newMsg.direction === 'outbound') {
              const optIndex = prev.findIndex(m =>
                m.id.startsWith('temp-') &&
                m.conversation_id === newMsg.conversation_id &&
                (m.body === newMsg.body || (m.media_url && newMsg.media_url && m.media_url === newMsg.media_url))
              );
              if (optIndex !== -1) {
                const next = [...prev];
                next[optIndex] = newMsg;
                return next;
              }
            }

            return [...prev, newMsg];
          });
        }

        // Update in-memory conversation snippet & unread count reactively
        setConversations(prev => {
          return prev
            .map(c => {
              if (c.id === newMsg.conversation_id) {
                const isCurrent = c.id === selectedConvIdRef.current;
                return {
                  ...c,
                  last_message_text: newMsg.body,
                  last_message_at: newMsg.created_at,
                  unread_count: isCurrent ? 0 : (c.unread_count || 0) + 1,
                };
              }
              return c;
            })
            .sort((a, b) => new Date(b.last_message_at || 0).getTime() - new Date(a.last_message_at || 0).getTime());
        });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
        const updatedMsg = payload.new as Message;
        setMessages(prev => prev.map(m => (m.id === updatedMsg.id ? updatedMsg : m)));
      })
      .subscribe();

    return () => {
      supabase.removeChannel(convSubscription);
      supabase.removeChannel(msgSubscription);
    };
  }, []);

  useEffect(() => {
    if (selectedConvId) {
      isInitialLoadForConvRef.current = true;
      setShowScrollBottomBtn(false);
      fetchMessages(selectedConvId);
    }
  }, [selectedConvId]);

  useLayoutEffect(() => {
    const container = chatScrollContainerRef.current;
    if (!container) return;

    // 1. If we just prepended older messages, maintain exact visual scroll anchor
    if (isPrependingOlderRef.current && scrollSnapshotRef.current) {
      const heightDiff = container.scrollHeight - scrollSnapshotRef.current.scrollHeight;
      container.scrollTop = scrollSnapshotRef.current.scrollTop + heightDiff;
      scrollSnapshotRef.current = null;
      isPrependingOlderRef.current = false;
      return;
    }

    // 2. Initial load for conversation: jump immediately to bottom
    if (isInitialLoadForConvRef.current && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      isInitialLoadForConvRef.current = false;
      return;
    }

    // 3. User explicitly sent a message: smooth scroll to bottom
    if (shouldScrollToBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      shouldScrollToBottomRef.current = false;
      return;
    }

    // 4. Inbound real-time message: auto-scroll ONLY if user is already near bottom
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 160) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const activeConversation = conversations.find(c => c.id === selectedConvId);
  const activeContact = activeConversation?.contact;

  // Calculate 24-hour window status
  const calculateWindowStatus = (expireAt: string | undefined) => {
    if (!expireAt) return { isExpired: true, text: 'No active session', remainingMs: 0 };
    const now = new Date().getTime();
    const expireTime = new Date(expireAt).getTime();
    const remainingMs = expireTime - now;

    if (remainingMs <= 0) {
      return { isExpired: true, text: '24h Window Expired', remainingMs: 0 };
    }

    const hours = Math.floor(remainingMs / (1000 * 60 * 60));
    const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
    return {
      isExpired: false,
      text: `${hours}h ${minutes}m left`,
      remainingMs,
    };
  };

  const windowStatus = calculateWindowStatus(activeConversation?.session_expire_at);

  // Send message (text or attachment)
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!inputText.trim() && !pendingAttachment) || !activeContact || !activeConversation || isSending) return;

    if (windowStatus.isExpired) {
      toastError('24-Hour Window Expired', 'The Meta 24-hour messaging window has closed. Please send an approved Meta Template.');
      return;
    }

    setIsSending(true);
    const textToSend = inputText.trim();
    const currentAttachment = pendingAttachment;
    setInputText('');
    setPendingAttachment(null);
    setIsAttachMenuOpen(false);

    // Determine message type
    let msgType: 'text' | 'document' | 'image' | 'video' | 'audio' = 'text';
    if (currentAttachment) {
      const mime = (currentAttachment.type || '').toLowerCase();
      const name = (currentAttachment.name || '').toLowerCase();
      if (mime.includes('pdf') || mime.includes('document') || mime.includes('word') || mime.includes('sheet') || name.match(/\.(pdf|doc|docx|xlsx|txt)$/)) {
        msgType = 'document';
      } else if (mime.startsWith('image/') || name.match(/\.(jpg|jpeg|png|webp|gif)$/)) {
        msgType = 'image';
      } else if (mime.startsWith('video/') || name.match(/\.(mp4|mov|3gp)$/)) {
        msgType = 'video';
      } else if (mime.startsWith('audio/') || name.match(/\.(mp3|aac|m4a|wav|ogg)$/)) {
        msgType = 'audio';
      } else {
        msgType = 'document';
      }
    }

    const optimisticId = `temp-${Date.now()}`;
    const optimisticMsg: Message = {
      id: optimisticId,
      conversation_id: activeConversation.id,
      contact_id: activeContact.id,
      meta_message_id: null,
      direction: 'outbound',
      sender_type: 'agent',
      message_type: msgType,
      body: textToSend || currentAttachment?.name || `Sent ${msgType}`,
      media_url: currentAttachment?.url || currentAttachment?.previewUrl || null,
      media_type: currentAttachment?.type || null,
      template_name: null,
      template_data: null,
      raw_payload: null,
      status: 'sent',
      error_message: null,
      created_at: new Date().toISOString(),
    };
    shouldScrollToBottomRef.current = true;
    setMessages(prev => [...prev, optimisticMsg]);

    try {
      let finalMediaUrl = currentAttachment?.url;

      // If attached from PC, stream directly to Supabase storage (supports large video/audio/files)
      if (currentAttachment?.file && !finalMediaUrl) {
        const cleanName = (currentAttachment.name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
        const filePath = `${Date.now()}_${cleanName}`;

        const { error: uploadErr } = await supabase.storage
          .from('media')
          .upload(filePath, currentAttachment.file, {
            contentType: currentAttachment.type || 'application/octet-stream',
            upsert: true,
          });

        if (uploadErr) {
          throw new Error(uploadErr.message || 'Failed to upload attachment');
        }

        const { data: publicData } = supabase.storage.from('media').getPublicUrl(filePath);
        finalMediaUrl = publicData.publicUrl;
      }

      const response = await fetch(getAutomationApiUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'send_message',
          phone_number: activeContact.phone_number,
          message: textToSend,
          media_url: finalMediaUrl || undefined,
          media_type: currentAttachment?.type || undefined,
          filename: currentAttachment?.name || undefined,
        }),
      });

      const resData = await response.json();

      if (!response.ok || !resData.success) {
        console.error('Failed to send WhatsApp message:', resData.error);
        toastError('Failed to send WhatsApp message', resData.error || 'Check Meta Cloud API configuration in Settings.');
        setMessages(prev => prev.filter(m => m.id !== optimisticId));
      } else {
        if (resData.message) {
          const realMsg = resData.message as Message;
          setMessages(prev => {
            const optIdx = prev.findIndex(m => m.id === optimisticId);
            if (optIdx !== -1) {
              const next = [...prev];
              next[optIdx] = realMsg;
              return next;
            }
            if (!prev.some(m => m.id === realMsg.id)) {
              return [...prev, realMsg];
            }
            return prev;
          });
        }
        toastSuccess('Message Sent', `Sent message to ${activeContact.name || activeContact.phone_number}`);
      }
    } catch (err: unknown) {
      console.error('Network error sending message:', err);
      toastError('Send Failed', err instanceof Error ? err.message : 'Network error while dispatching message.');
      setMessages(prev => prev.filter(m => m.id !== optimisticId));
    } finally {
      setIsSending(false);
    }
  };

  // Toggle AI Agent Mode vs Human Mode
  const handleToggleAgentMode = async (newMode: 'ai' | 'human') => {
    if (!activeConversation) return;
    const oldMode = activeConversation.agent_mode || 'ai';
    if (oldMode === newMode) return;

    // Optimistic UI update
    setConversations(prev =>
      prev.map(c => c.id === activeConversation.id ? { ...c, agent_mode: newMode } : c)
    );

    try {
      const { error } = await supabase
        .from('conversations')
        .update({ agent_mode: newMode })
        .eq('id', activeConversation.id);

      if (error) throw error;

      if (newMode === 'human') {
        toastSuccess('Human Mode Active', 'External AI webhook paused for this chat. You can now reply manually.');
      } else {
        toastSuccess('AI Agent Mode Active', 'External AI webhook resumed. Automated replies are now active.');
      }
    } catch (err) {
      console.error('Error toggling agent mode:', err);
      toastError('Update Failed', 'Failed to update agent mode in database.');
      // Revert optimistic update
      setConversations(prev =>
        prev.map(c => c.id === activeConversation.id ? { ...c, agent_mode: oldMode } : c)
      );
    }
  };

  const filteredConversations = conversations.filter(c => {
    const name = c.contact?.name || '';
    const phone = c.contact?.phone_number || '';
    return name.toLowerCase().includes(searchQuery.toLowerCase()) || phone.includes(searchQuery);
  });

  return (
    <div className="flex h-full w-full bg-background text-foreground overflow-hidden">
      
      {/* 1. Left Conversations Sidebar */}
      <div className="w-80 sm:w-96 border-r border-border flex flex-col bg-card/40 backdrop-blur-md">
        
        {/* Search header */}
        <div className="p-4 border-b border-border bg-card/60">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              type="text"
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary transition-all"
            />
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {isLoading ? (
            <div className="p-6 text-center text-muted-foreground text-xs">Loading chats...</div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-card border border-border text-muted-foreground flex items-center justify-center mx-auto mb-3">
                <Building2 className="w-6 h-6 text-primary" />
              </div>
              <p className="text-sm font-medium text-foreground">No chats found</p>
              <p className="text-xs text-muted-foreground mt-1">
                Incoming WhatsApp messages will appear here automatically.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const contact = conv.contact;
              const isSelected = conv.id === selectedConvId;
              const convStatus = calculateWindowStatus(conv.session_expire_at);

              return (
                <button
                  key={conv.id}
                  onClick={() => setSelectedConvId(conv.id)}
                  className={cn(
                    "w-full text-left p-3.5 flex items-start space-x-3 transition-colors hover:bg-card/80 cursor-pointer",
                    isSelected && "bg-primary/10 border-l-4 border-primary"
                  )}
                >
                  {/* Contact Avatar */}
                  <div className="size-10 rounded-full bg-violet text-white flex items-center justify-center font-semibold text-xs shrink-0 shadow-sm">
                    {contact?.name ? contact.name.slice(0, 2).toUpperCase() : "WA"}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium text-foreground truncate">
                        {contact?.name || formatPhoneNumber(contact?.phone_number || '')}
                      </h4>
                      <span 
                        className="text-[11px] text-muted-foreground shrink-0 cursor-help"
                        title={conv.last_message_at ? formatFullDateTime(conv.last_message_at) : undefined}
                      >
                        {conv.last_message_at
                          ? formatConversationTimestamp(conv.last_message_at)
                          : ''}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 font-medium truncate mt-0.5">
                      {formatPhoneNumber(contact?.phone_number || '')}
                    </p>

                    <p className="text-xs text-slate-500 truncate mt-1">
                      {resolveConversationPreviewText(conv.last_message_text, templates) || "No messages yet"}
                    </p>

                    {/* Window status & Agent Mode badges */}
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={cn(
                            "inline-flex items-center space-x-1 text-[10px] font-medium px-2 py-0.5 rounded-full border",
                            convStatus.isExpired
                              ? "bg-slate-100 text-slate-500 border-slate-200"
                              : "bg-emerald-50 text-emerald-700 border-emerald-200"
                          )}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          <span>{convStatus.text}</span>
                        </span>

                        {conv.agent_mode === 'human' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200" title="Human Mode Active">
                            <User className="w-2.5 h-2.5 text-amber-600" />
                            <span>Human</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200" title="AI Agent Auto-reply Active">
                            <Bot className="w-2.5 h-2.5 text-emerald-600" />
                            <span>AI</span>
                          </span>
                        )}
                      </div>

                      {conv.unread_count > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-600 text-white rounded-full">
                          {conv.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}

          {/* Pagination: Load More Chats */}
          {hasMoreConvs && !searchQuery && (
            <div className="p-3 bg-card/50 border-t border-border text-center shrink-0">
              <button
                type="button"
                onClick={loadMoreConversations}
                disabled={isLoadingMoreConvs}
                className="w-full py-1.5 px-3 bg-card/70 hover:bg-accent border border-border rounded-xl text-xs font-medium text-foreground transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {isLoadingMoreConvs ? 'Loading more chats...' : 'Load More Conversations'}
              </button>
            </div>
          )}
        </div>

      </div>

      {/* 2. Right Main Chat Pane */}
      <div className="flex-1 flex flex-col bg-background/50">
        {activeConversation && activeContact ? (
          <>
            {/* Chat Top Header */}
            <div className="h-16 sm:h-20 px-6 border-b border-border bg-card/60 backdrop-blur-md flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="size-10 rounded-full bg-primary text-primary-foreground font-semibold flex items-center justify-center text-sm shadow-sm">
                  {activeContact.name ? activeContact.name.slice(0, 2).toUpperCase() : "WA"}
                </div>
                <div>
                  <h3 className="text-base font-display font-semibold text-foreground leading-tight tracking-tight">
                    {activeContact.name || formatPhoneNumber(activeContact.phone_number)}
                  </h3>
                  <p className="text-xs text-muted-foreground font-sans">
                    {formatPhoneNumber(activeContact.phone_number)}
                  </p>
                </div>
              </div>

              {/* Header Right Actions */}
              <div className="flex items-center space-x-2.5">
                {/* AI Agent vs Human Mode Switcher */}
                <div className="flex items-center bg-muted/60 p-0.5 rounded-xl border border-border shadow-xs">
                  <button
                    type="button"
                    onClick={() => handleToggleAgentMode('ai')}
                    title="AI Agent Mode: Incoming messages trigger your external automation webhook / AI bot"
                    className={cn(
                      "flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                      activeConversation.agent_mode !== 'human'
                        ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>AI Agent</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAgentMode('human')}
                    title="Human Mode: External AI webhook is paused so you can chat manually"
                    className={cn(
                      "flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                      activeConversation.agent_mode === 'human'
                        ? "bg-amber-500 text-slate-950 font-bold shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <User className="w-3.5 h-3.5" />
                    <span>Human</span>
                  </button>
                </div>

                {/* 24h Window Badge */}
                <div
                  className={cn(
                    "flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-medium border",
                    windowStatus.isExpired
                      ? "bg-amber-50 text-amber-800 border-amber-200"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  )}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{windowStatus.text}</span>
                </div>

                {/* View in CRM Button */}
                {onOpenCrmLead && (
                  <button
                    onClick={() => onOpenCrmLead(activeContact.id)}
                    className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-card/70 text-foreground border border-border hover:bg-muted/60 transition-colors cursor-pointer"
                  >
                    <span>View in CRM</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Send Meta Template button */}
                <button
                  onClick={() => onOpenTemplateModal(activeContact)}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors shadow-xs cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Send Template</span>
                </button>
              </div>
            </div>

            {/* Ambient Banner: Active Human Mode Indicator */}
            {activeConversation.agent_mode === 'human' && (
              <div className="bg-amber-500/10 border-b border-amber-500/30 px-6 py-2 flex items-center justify-between text-xs text-amber-200 shrink-0 animate-in fade-in duration-150">
                <div className="flex items-center space-x-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span className="font-bold">👤 Human Takeover Active:</span>
                  <span className="text-muted-foreground">Incoming messages will not be forwarded to your external automation / AI webhook.</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleAgentMode('ai')}
                  className="text-[11px] font-bold text-primary hover:underline shrink-0 cursor-pointer ml-4"
                >
                  Resume AI Agent Auto-Reply →
                </button>
              </div>
            )}

            {/* Messages Scroll Area */}
            <div ref={chatScrollContainerRef} onScroll={handleChatScroll} className="relative flex-1 overflow-y-auto p-6 space-y-4 bg-background">
              {/* Pagination: Load Older Messages */}
              {hasMoreMessages && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    onClick={loadOlderMessages}
                    disabled={isLoadingOlderMessages}
                    className="px-3.5 py-1 bg-card/80 hover:bg-muted border border-border rounded-full text-xs font-semibold text-foreground shadow-2xs transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                  >
                    <span>{isLoadingOlderMessages ? 'Loading older messages...' : '↑ Load Older Messages'}</span>
                  </button>
                </div>
              )}

              {isLoadingMessages && messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center p-8 text-muted-foreground">
                  <p className="text-sm">Loading messages...</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center p-8 text-muted-foreground">
                  <p className="text-sm">No messages yet in this conversation.</p>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const isInbound = msg.direction === 'inbound';
                  const isTemplate = msg.message_type === 'template';
                  const showDateDivider = idx === 0 || !isSameCalendarDay(messages[idx - 1]?.created_at, msg.created_at);

                  return (
                    <div key={msg.id} className="flex flex-col space-y-1">
                      {showDateDivider && (
                        <div className="flex justify-center my-3 select-none">
                          <span className="px-3.5 py-1 rounded-full text-[11px] font-semibold bg-muted/90 text-muted-foreground border border-border shadow-xs backdrop-blur-sm">
                            {formatMessageDateDivider(msg.created_at)}
                          </span>
                        </div>
                      )}

                      <div
                        className={cn("flex flex-col", isInbound ? "items-start" : "items-end")}
                      >
                      <div
                        className={cn(
                          "max-w-md px-4 py-2.5 rounded-2xl shadow-xs text-sm relative group",
                          isInbound
                            ? "bg-card/90 text-foreground border border-border rounded-tl-xs"
                            : msg.status === 'failed'
                            ? "bg-rose-500/10 text-foreground border border-rose-500/30 rounded-tr-xs"
                            : isTemplate
                            ? "bg-primary/20 text-primary border border-primary/30 rounded-tr-xs"
                            : "bg-primary text-primary-foreground font-medium rounded-tr-xs"
                        )}
                      >
                        {/* If Template message banner */}
                        {isTemplate && (
                          <div className={cn(
                            "flex items-center space-x-1 text-[11px] font-bold mb-1 border-b pb-1",
                            msg.status === 'failed'
                              ? "text-rose-700 dark:text-rose-400 border-rose-500/30"
                              : "text-emerald-800 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/40"
                          )}>
                            <FileText className="w-3 h-3" />
                            <span>META TEMPLATE: {msg.template_name || 'APPROVED'}</span>
                          </div>
                        )}

                        {/* Interactive List or Button Reply Badge */}
                        {(msg.message_type === 'interactive' || msg.message_type === 'button') && (
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md mb-1.5 border border-blue-200/70 w-fit">
                            <MousePointerClick className="w-3 h-3" />
                            <span>{msg.message_type === 'interactive' ? 'List / Button Reply' : 'Quick Reply'}</span>
                          </div>
                        )}

                        {/* Image Preview if available */}
                        {(msg.message_type === 'image' || msg.media_type?.startsWith('image/')) && msg.media_url && (
                          <div 
                            onClick={() => setPreviewMedia({ url: msg.media_url!, title: msg.body || 'WhatsApp Photo' })}
                            className="mb-2 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 relative group cursor-pointer shadow-xs bg-slate-900/5 max-w-sm"
                          >
                            <img
                              src={msg.media_url}
                              alt="WhatsApp Attachment"
                              className="max-h-72 w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                              loading="lazy"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white text-xs font-semibold backdrop-blur-[2px]">
                              <Maximize2 className="w-4 h-4" />
                              <span>Click to expand</span>
                            </div>
                          </div>
                        )}

                        {/* Video Player if available */}
                        {(msg.message_type === 'video' || msg.media_type?.startsWith('video/')) && msg.media_url && (
                          <div className="mb-2 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-black shadow-xs max-w-md">
                            <video controls preload="none" src={msg.media_url} className="max-h-72 w-full rounded-xl" />
                          </div>
                        )}

                        {/* Audio Player if available */}
                        {(msg.message_type === 'audio' || msg.media_type?.startsWith('audio/')) && msg.media_url && (
                          <div className="mb-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 shadow-2xs max-w-sm">
                            <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                                <Mic className="w-3.5 h-3.5" />
                                <span>{msg.body?.includes("🎤 [Voice Note]") ? "Voice Note" : "Audio Message"}</span>
                              </div>
                              <a 
                                href={msg.media_url} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                download
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                                title="Download Audio"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            </div>
                            <audio controls src={msg.media_url} className="w-full h-8" preload="none" />
                          </div>
                        )}

                        {/* Location link if available */}
                        {msg.message_type === 'location' && msg.media_url && (
                          <a
                            href={msg.media_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200 mb-2 transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>View on Google Maps</span>
                            <ExternalLink className="w-3 h-3 ml-0.5" />
                          </a>
                        )}

                        {/* Document Download Link if available */}
                        {msg.message_type === 'document' && msg.media_url && (
                          <div className="mb-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 shadow-2xs flex items-center justify-between gap-3 max-w-sm">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 border border-rose-200/50">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                                  {msg.body?.replace(/^📄\s*\[Document\]\s*/i, '') || "Document Attachment"}
                                </p>
                                <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                                  {msg.media_type?.split('/')?.[1] || 'PDF'}
                                </span>
                              </div>
                            </div>
                            <a
                              href={msg.media_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:text-primary/80 bg-primary/10 hover:bg-primary/20 px-2.5 py-1.5 rounded-lg border border-primary/20 shrink-0 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Open</span>
                            </a>
                          </div>
                        )}

                        {/* Body Text & AI Badges */}
                        {(() => {
                          if (!msg.body) return null;

                          // 1. Voice Note with Whisper Transcript
                          if (msg.body.startsWith('🎤 [Voice Note]: "') && msg.body.endsWith('"')) {
                            const transcript = msg.body.slice('🎤 [Voice Note]: "'.length, -1);
                            return (
                              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
                                <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-400 text-[11px] mb-1">
                                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Whisper AI Voice Transcription</span>
                                </div>
                                <p className="text-slate-800 dark:text-slate-200 italic leading-relaxed">
                                  &ldquo;{transcript}&rdquo;
                                </p>
                              </div>
                            );
                          }

                          // 2. Image Analysis with OpenAI Vision
                          if (msg.body.includes('📷 [Image Analysis]:')) {
                            const parts = msg.body.split('📷 [Image Analysis]:');
                            const caption = parts[0]?.trim();
                            const analysis = parts[1]?.trim();

                            return (
                              <div className="space-y-1.5">
                                {caption && <p className="whitespace-pre-wrap leading-relaxed">{caption}</p>}
                                <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs">
                                  <div className="flex items-center gap-1.5 font-bold text-purple-700 dark:text-purple-400 text-[11px] mb-1">
                                    <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                                    <span>OpenAI Vision Analysis & OCR</span>
                                  </div>
                                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-normal">
                                    {analysis}
                                  </p>
                                </div>
                              </div>
                            );
                          }

                          // 3. Unsupported WhatsApp Message (View-once media, live location, poll, etc.)
                          if (msg.body.includes('Unsupported WhatsApp Message') || msg.body.includes('[Unsupported Message:')) {
                            return (
                              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-900 dark:text-amber-200">
                                <div className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-400 text-[11px] mb-1">
                                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>Unsupported WhatsApp Format</span>
                                </div>
                                <p className="leading-relaxed font-normal text-slate-700 dark:text-slate-300">
                                  Customer sent a view-once photo/video, live location, poll, or format not supported by the WhatsApp Business API.
                                </p>
                              </div>
                            );
                          }

                          const displayBody = isTemplate
                            ? renderTemplateMessageBody(msg.body, msg.template_name, msg.template_data, templates)
                            : msg.body;

                          return <p className="whitespace-pre-wrap leading-relaxed">{displayBody}</p>;
                        })()}

                        {/* Delivery Failure Reason Banner */}
                        {msg.status === 'failed' && (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs leading-normal flex items-start gap-2 shadow-2xs">
                            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                            <div className="min-w-0">
                              <span className="font-bold block text-rose-800 dark:text-rose-200">WhatsApp Delivery Failed</span>
                              <span className="text-[11px] break-words opacity-95">{msg.error_message || "Meta could not deliver this message to the recipient."}</span>
                            </div>
                          </div>
                        )}

                        {/* Time & Status Ticks */}
                        <div
                          className={cn(
                            "flex items-center justify-end space-x-1 text-[10px] mt-1 select-none",
                            isInbound
                              ? "text-slate-400"
                              : msg.status === 'failed'
                              ? "text-rose-600 dark:text-rose-400"
                              : isTemplate
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-emerald-100"
                          )}
                        >
                          <span
                            title={formatFullDateTime(msg.created_at)}
                            className="cursor-help"
                          >
                            {new Date(msg.created_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>

                          {!isInbound && (
                            <span className="inline-flex items-center gap-1 ml-1">
                              {msg.status === 'failed' ? (
                                <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-bold" title={msg.error_message || 'Delivery Failed'}>
                                  <AlertCircle className="w-3.5 h-3.5 inline shrink-0" />
                                  <span>Failed</span>
                                </span>
                              ) : msg.status === 'read' ? (
                                <span className="inline-flex items-center gap-0.5" title="Read">
                                  <CheckCheck className="w-3.5 h-3.5 text-sky-300 inline shrink-0" />
                                  <span className="opacity-80">Read</span>
                                </span>
                              ) : msg.status === 'delivered' ? (
                                <span className="inline-flex items-center gap-0.5" title="Delivered">
                                  <CheckCheck className="w-3.5 h-3.5 opacity-90 inline shrink-0" />
                                  <span className="opacity-80">Delivered</span>
                                </span>
                              ) : msg.status === 'sent' ? (
                                <span className="inline-flex items-center gap-0.5" title="Sent to WhatsApp">
                                  <Check className="w-3.5 h-3.5 opacity-80 inline shrink-0" />
                                  <span className="opacity-75">Sent</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 opacity-75" title="Sending...">
                                  <Clock className="w-3 h-3 animate-pulse inline shrink-0" />
                                  <span>Sending</span>
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
              {showScrollBottomBtn && (
                <div className="sticky bottom-2 flex justify-end pointer-events-none z-20">
                  <button
                    type="button"
                    onClick={() => scrollToBottom('smooth')}
                    className="pointer-events-auto px-3 py-1.5 bg-card/95 hover:bg-card border border-border shadow-md rounded-full text-xs font-medium text-foreground flex items-center gap-1.5 transition-all animate-in fade-in cursor-pointer hover:border-primary"
                  >
                    <ChevronDown className="w-3.5 h-3.5 text-primary" />
                    <span>Scroll to latest</span>
                  </button>
                </div>
              )}
            </div>

            {/* Chat Input Section */}
            <div className="p-4 border-t border-border bg-card/60 backdrop-blur-md">
              {windowStatus.isExpired ? (
                /* Locked Care Window Alert */
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-foreground">
                        24-Hour WhatsApp Window Closed
                      </h4>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Free-form replies are locked by WhatsApp. Send an approved Meta Template to re-open the conversation.
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => onOpenTemplateModal(activeContact)}
                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-xs transition-colors shrink-0 cursor-pointer"
                  >
                    Select Template
                  </button>
                </div>
              ) : (
                /* Normal Chat Input */
                <div className="flex flex-col space-y-2">
                  {/* Pending Attachment Preview Bar */}
                  {pendingAttachment && (
                    <div className="p-2.5 bg-card/80 border border-border rounded-xl flex items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-2 shadow-2xs">
                      <div className="flex items-center space-x-2.5 min-w-0">
                        {pendingAttachment.previewUrl ? (
                          <img
                            src={pendingAttachment.previewUrl}
                            alt="Preview"
                            className="w-10 h-10 rounded-lg object-cover border border-border"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-primary/20 border border-primary/30 text-primary flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground truncate">{pendingAttachment.name}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {formatBytes(pendingAttachment.size)} • {pendingAttachment.url ? 'From Media Library' : 'From PC'}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setPendingAttachment(null)}
                        className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
                        title="Remove attachment"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleSendMessage} className="flex items-center space-x-2 relative">
                    {/* Hidden Native File Input for PC Upload */}
                    <input
                      ref={fileInputRef}
                      type="file"
                      onChange={handleFileFromPc}
                      className="hidden"
                    />

                    {/* Paperclip Button & Popover Menu */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsAttachMenuOpen(prev => !prev)}
                        className={cn(
                          "p-2.5 rounded-xl border transition-all cursor-pointer",
                          isAttachMenuOpen || pendingAttachment
                            ? "bg-primary/20 text-primary border-primary/40"
                            : "border-border text-muted-foreground hover:text-foreground hover:bg-muted/60"
                        )}
                        title="Attach document, image, or video"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>

                      {/* Attach Options Dropdown Menu */}
                      {isAttachMenuOpen && (
                        <div className="absolute bottom-12 left-0 z-30 w-56 glass-panel rounded-2xl shadow-xl border border-border p-1.5 space-y-1 animate-in fade-in zoom-in-95 text-foreground">
                          <button
                            type="button"
                            onClick={() => {
                              setIsAttachMenuOpen(false);
                              fileInputRef.current?.click();
                            }}
                            className="w-full flex items-center space-x-2.5 px-3 py-2 text-left rounded-xl text-xs font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
                          >
                            <Upload className="w-4 h-4 text-primary shrink-0" />
                            <div>
                              <span className="block font-semibold">Upload from PC</span>
                              <span className="text-[10px] text-muted-foreground font-normal">PDF, DOC, images, videos</span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsAttachMenuOpen(false);
                              setIsMediaPickerOpen(true);
                            }}
                            className="w-full flex items-center space-x-2.5 px-3 py-2 text-left rounded-xl text-xs font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
                          >
                            <FolderArchive className="w-4 h-4 text-primary shrink-0" />
                            <div>
                              <span className="block font-semibold">Media Library</span>
                              <span className="text-[10px] text-muted-foreground font-normal">Select existing assets/brochures</span>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Quick WhatsApp Template Picker Button (Active inside or outside 24h window) */}
                    <button
                      type="button"
                      onClick={() => onOpenTemplateModal(activeContact)}
                      className="p-2.5 rounded-xl border border-border text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-primary/10 transition-all cursor-pointer shrink-0"
                      title="Send Pre-Approved WhatsApp Template (Interactive Brochures, Site Visits, Invites)"
                    >
                      <Sparkles className="w-4 h-4 text-primary" />
                    </button>

                    <input
                      type="text"
                      placeholder={pendingAttachment ? "Add a caption (optional)..." : "Type a message to reply on WhatsApp..."}
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      disabled={isSending}
                      className="flex-1 px-4 py-2.5 bg-card/80 border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary transition-all"
                    />

                    <button
                      type="submit"
                      disabled={(!inputText.trim() && !pendingAttachment) || isSending}
                      className={cn(
                        "p-2.5 rounded-xl font-medium transition-all shadow-xs flex items-center justify-center cursor-pointer",
                        (inputText.trim() || pendingAttachment) && !isSending
                          ? "bg-primary text-primary-foreground hover:bg-primary/90"
                          : "bg-muted text-muted-foreground cursor-not-allowed"
                      )}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-primary/20 border border-primary/30 text-primary flex items-center justify-center mb-3 shadow-xs">
              <Building2 className="w-7 h-7" />
            </div>
            <h3 className="text-base font-semibold text-foreground">No Chat Selected</h3>
            <p className="text-xs text-muted-foreground max-w-sm mt-1">
              Select a conversation from the sidebar to view message history, manage leads, or send templates.
            </p>
          </div>
        )}
      </div>

      {/* Media Picker Modal */}
      <MediaPickerModal
        isOpen={isMediaPickerOpen}
        onClose={() => setIsMediaPickerOpen(false)}
        onSelect={handleSelectMediaFromLibrary}
      />

      {/* Fullscreen Image / Media Lightbox Modal */}
      {previewMedia && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150"
          onClick={() => setPreviewMedia(null)}
        >
          <div 
            className="relative max-w-4xl max-h-[90vh] w-full flex flex-col items-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top action bar */}
            <div className="w-full flex items-center justify-between text-white pb-3 px-1">
              <span className="text-xs font-medium text-slate-300 truncate max-w-md">
                {previewMedia.title || "WhatsApp Media Attachment"}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={previewMedia.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer flex items-center gap-1.5 text-xs font-semibold px-2.5"
                  title="Download full resolution"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  onClick={() => setPreviewMedia(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                  title="Close (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Image container */}
            <div className="overflow-hidden rounded-2xl border border-white/15 bg-black/40 shadow-2xl flex items-center justify-center max-h-[80vh] w-full">
              <img
                src={previewMedia.url}
                alt={previewMedia.title || "WhatsApp Image Preview"}
                className="max-h-[80vh] max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
