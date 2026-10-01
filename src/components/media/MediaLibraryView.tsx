import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  FolderArchive, 
  Upload, 
  FileText, 
  Video, 
  Music, 
  Copy, 
  Check, 
  Trash2, 
  Search, 
  RefreshCw, 
  Download, 
  Plus,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/context/ToastContext';
import { ConfirmationModal } from '@/components/ui/ConfirmationModal';
import { supabase } from '@/lib/supabase';

export interface MediaItem {
  id: string;
  name: string;
  full_path: string;
  url: string;
  size: number;
  type: string;
  created_at: string;
}

export const MediaLibraryView: React.FC = () => {
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'image' | 'document' | 'video' | 'audio'>('all');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [itemToDelete, setItemToDelete] = useState<MediaItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { success: toastSuccess, error: toastError, info: toastInfo } = useToast();

  const fetchMedia = async () => {
    try {
      setIsLoading(true);
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ action: 'list_media' }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to list media');
      }

      setMediaList(data.media || []);
    } catch (err: unknown) {
      console.error('Error fetching media:', err);
      toastError('Failed to load media', err instanceof Error ? err.message : 'Please check your connection.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchMedia();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    let successCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadProgress(`Uploading ${i + 1} of ${files.length}: ${file.name} (${formatBytes(file.size)})...`);

      try {
        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const filePath = `${Date.now()}_${cleanName}`;

        // Direct streaming binary upload to Supabase Storage:
        // Handles large files up to 500MB (including 62MB+ video files) without Base64 memory overhead or Edge Function payload size limits
        const { error: uploadError } = await supabase.storage
          .from('media')
          .upload(filePath, file, {
            contentType: file.type || 'application/octet-stream',
            upsert: true,
          });

        if (uploadError) {
          throw new Error(uploadError.message || `Failed to upload ${file.name}`);
        }

        successCount++;
      } catch (err: unknown) {
        console.error(`Upload error for ${file.name}:`, err);
        toastError(`Failed to upload ${file.name}`, err instanceof Error ? err.message : 'Unknown error');
      }
    }

    setIsUploading(false);
    setUploadProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';

    if (successCount > 0) {
      toastSuccess('Upload Complete', `Successfully uploaded ${successCount} file(s) to Media Library.`);
      fetchMedia();
    }
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    setIsDeleting(true);
    try {
      // Direct removal from Supabase Storage bucket
      const { error: delError } = await supabase.storage
        .from('media')
        .remove([itemToDelete.full_path]);

      if (delError) {
        // Fallback to backend automation-api if client policy is constrained
        const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            action: 'delete_media',
            file_path: itemToDelete.full_path,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || delError.message || 'Failed to delete file');
        }
      }

      toastSuccess('Media Deleted', `Removed "${itemToDelete.name}" from library.`);
      setItemToDelete(null);
      fetchMedia();
    } catch (err: unknown) {
      console.error('Delete error:', err);
      toastError('Delete Failed', err instanceof Error ? err.message : 'Could not delete file.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyLink = (item: MediaItem) => {
    navigator.clipboard.writeText(item.url);
    setCopiedId(item.id);
    toastInfo('Link Copied', 'Public media URL copied to clipboard.');
    setTimeout(() => setCopiedId(null), 2500);
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const getItemCategory = (item: MediaItem): 'image' | 'document' | 'video' | 'audio' => {
    const t = (item.type || '').toLowerCase();
    const name = (item.name || '').toLowerCase();
    if (t.startsWith('image/') || name.match(/\.(jpg|jpeg|png|webp|gif|svg)$/)) return 'image';
    if (t.startsWith('video/') || name.match(/\.(mp4|mov|avi|mkv|webm)$/)) return 'video';
    if (t.startsWith('audio/') || name.match(/\.(mp3|wav|ogg|m4a|aac)$/)) return 'audio';
    return 'document';
  };

  const filteredMedia = useMemo(() => {
    return mediaList.filter(item => {
      const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;
      if (filterType === 'all') return true;
      return getItemCategory(item) === filterType;
    });
  }, [mediaList, searchQuery, filterType]);

  const [mediaCurrentPage, setMediaCurrentPage] = useState(1);
  const MEDIA_PER_PAGE = 12;

  useEffect(() => {
    setMediaCurrentPage(1);
  }, [searchQuery, filterType]);

  const totalMediaPages = Math.max(1, Math.ceil(filteredMedia.length / MEDIA_PER_PAGE));
  const paginatedMedia = useMemo(() => {
    const start = (mediaCurrentPage - 1) * MEDIA_PER_PAGE;
    return filteredMedia.slice(start, start + MEDIA_PER_PAGE);
  }, [filteredMedia, mediaCurrentPage]);

  const totalBytes = mediaList.reduce((acc, m) => acc + (m.size || 0), 0);
  const imagesCount = mediaList.filter(m => getItemCategory(m) === 'image').length;
  const docsCount = mediaList.filter(m => getItemCategory(m) === 'document').length;
  const videosCount = mediaList.filter(m => getItemCategory(m) === 'video').length;

  return (
    <div className="h-screen w-full flex flex-col bg-background text-foreground overflow-hidden select-none">
      
      {/* Top Header */}
      <div className="px-6 py-3 bg-card/40 backdrop-blur-md border-b border-border flex items-center justify-between gap-4 shadow-xs shrink-0">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-primary/20 border border-primary/30 text-primary flex items-center justify-center shadow-xs">
            <FolderArchive className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-display font-semibold text-foreground tracking-tight">Media & Document Library</h1>
            <p className="text-xs text-muted-foreground font-sans">
              Upload brochures, floor plans, walk-through videos, and images to share with leads on WhatsApp.
            </p>
          </div>
        </div>

        {/* Header Action Buttons */}
        <div className="flex items-center space-x-2.5">
          <button
            type="button"
            onClick={fetchMedia}
            disabled={isLoading}
            className="p-2 rounded-xl border border-border hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors shadow-2xs cursor-pointer"
            title="Refresh Media Library"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            onChange={handleFileUpload}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="flex items-center space-x-2 px-4 py-2 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-semibold transition-all shadow-xs cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            <span>{isUploading ? 'Uploading...' : 'Upload Media'}</span>
          </button>
        </div>
      </div>

      {/* Sub Header / Filters Bar */}
      <div className="px-6 py-2.5 bg-card/60 border-b border-border flex items-center justify-between gap-4 shrink-0">
        <div className="relative w-72">
          <Search className="absolute left-3 top-2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            type="text"
            id="media_search_filter"
            name="media_search_filter"
            autoComplete="off"
            placeholder="Search media by filename..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-8.5 pr-3 py-1.5 bg-card/70 border border-border rounded-xl text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary transition-all"
          />
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5">
          {[
            { id: 'all' as const, label: 'All Files', count: mediaList.length },
            { id: 'document' as const, label: 'Documents & PDFs', count: docsCount },
            { id: 'image' as const, label: 'Images', count: imagesCount },
            { id: 'video' as const, label: 'Videos', count: videosCount },
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterType(tab.id)}
              className={cn(
                "px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer flex items-center space-x-1.5",
                filterType === tab.id
                  ? "bg-primary text-primary-foreground border-transparent shadow-xs"
                  : "bg-card/60 text-muted-foreground border-border hover:bg-muted/60"
              )}
            >
              <span>{tab.label}</span>
              <span className={cn(
                "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                filterType === tab.id ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground"
              )}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Total Size Indicator */}
        <div className="text-xs text-muted-foreground font-medium">
          Total Storage: <span className="font-semibold text-foreground">{formatBytes(totalBytes)}</span>
        </div>
      </div>

      {/* Uploading Banner */}
      {isUploading && uploadProgress && (
        <div className="px-6 py-2 bg-primary/10 border-b border-primary/20 flex items-center justify-between animate-in fade-in">
          <div className="flex items-center space-x-2 text-xs font-semibold text-primary">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />
            <span>{uploadProgress}</span>
          </div>
          <span className="text-[11px] text-muted-foreground font-medium">Please do not close the window</span>
        </div>
      )}

      {/* Media Grid Container */}
      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? (
          <div className="h-full flex flex-col items-center justify-center text-muted-foreground space-y-2">
            <RefreshCw className="w-6 h-6 animate-spin text-primary" />
            <p className="text-xs font-medium">Loading media library...</p>
          </div>
        ) : filteredMedia.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center mb-4 shadow-sm">
              <Upload className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-foreground">No media assets found</h3>
            <p className="text-xs text-muted-foreground mt-1 mb-5">
              {searchQuery
                ? `No files match your search "${searchQuery}".`
                : "Upload project brochures, property catalogs, videos, and images to easily attach them in customer WhatsApp chats."}
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 bg-primary text-primary-foreground hover:brightness-110 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center space-x-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Upload Your First File</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {paginatedMedia.map((item) => {
                const category = getItemCategory(item);

                return (
                  <div
                    key={item.id}
                    className="glass-panel border border-border bg-card/70 rounded-2xl overflow-hidden shadow-sm hover:border-primary/50 hover:-translate-y-0.5 transition-all flex flex-col group"
                  >
                    {/* Preview Box */}
                    <div className="h-36 bg-muted/40 relative overflow-hidden flex items-center justify-center border-b border-border">
                      {category === 'image' ? (
                        <img
                          src={item.url}
                          alt={item.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : category === 'video' ? (
                        <div className="relative w-full h-full flex items-center justify-center bg-black/60 text-white">
                          <video src={item.url} className="w-full h-full object-cover opacity-75" />
                          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                            <Video className="w-8 h-8 text-white drop-shadow-md" />
                          </div>
                        </div>
                      ) : category === 'audio' ? (
                        <div className="flex flex-col items-center justify-center text-primary space-y-1">
                          <Music className="w-10 h-10" />
                          <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Audio Clip</span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center text-rose-500 space-y-1.5 p-3 text-center">
                          <FileText className="w-10 h-10" />
                          <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-400">
                            {item.name.split('.').pop()?.toUpperCase() || 'DOCUMENT'}
                          </span>
                        </div>
                      )}

                      {/* Category Pill */}
                      <span className="absolute top-2 left-2 text-[9px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-background/85 backdrop-blur-md text-foreground border border-border/80 shadow-xs font-semibold">
                        {category}
                      </span>
                    </div>

                    {/* Card Info */}
                    <div className="p-3.5 flex-1 flex flex-col justify-between">
                      <div>
                        <h4
                          className="text-xs font-bold text-foreground line-clamp-1 group-hover:text-primary transition-colors"
                          title={item.name}
                        >
                          {item.name}
                        </h4>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono mt-1">
                          <span>{formatBytes(item.size)}</span>
                          <span>
                            {new Date(item.created_at).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Action Buttons Row */}
                      <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-border">
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(item)}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors cursor-pointer"
                            title="Copy Public Link"
                          >
                            {copiedId === item.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={item.name}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                            title="Open / Download File"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </div>

                        <button
                          type="button"
                          onClick={() => setItemToDelete(item)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                          title="Delete File"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Media Pagination Controls */}
            {filteredMedia.length > 0 && (
              <div className="p-4 rounded-2xl glass-panel border border-border flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground font-medium">
                  Showing <span className="font-semibold text-foreground">{(mediaCurrentPage - 1) * MEDIA_PER_PAGE + 1}</span> to{' '}
                  <span className="font-semibold text-foreground">{Math.min(mediaCurrentPage * MEDIA_PER_PAGE, filteredMedia.length)}</span> of{' '}
                  <span className="font-semibold text-foreground">{filteredMedia.length}</span> media files
                </div>

                {totalMediaPages > 1 && (
                  <div className="flex items-center space-x-1">
                    <button
                      type="button"
                      onClick={() => setMediaCurrentPage(p => Math.max(1, p - 1))}
                      disabled={mediaCurrentPage === 1}
                      className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Previous Page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {Array.from({ length: totalMediaPages }).map((_, idx) => {
                      const pageNum = idx + 1;
                      if (
                        pageNum === 1 || 
                        pageNum === totalMediaPages || 
                        (pageNum >= mediaCurrentPage - 1 && pageNum <= mediaCurrentPage + 1)
                      ) {
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setMediaCurrentPage(pageNum)}
                            className={cn(
                              "w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-colors cursor-pointer",
                              mediaCurrentPage === pageNum
                                ? "bg-primary text-primary-foreground shadow-2xs font-bold"
                                : "border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {pageNum}
                          </button>
                        );
                      } else if (
                        (pageNum === mediaCurrentPage - 2 && pageNum > 1) ||
                        (pageNum === mediaCurrentPage + 2 && pageNum < totalMediaPages)
                      ) {
                        return <span key={pageNum} className="text-muted-foreground text-xs px-0.5">...</span>;
                      }
                      return null;
                    })}

                    <button
                      type="button"
                      onClick={() => setMediaCurrentPage(p => Math.min(totalMediaPages, p + 1))}
                      disabled={mediaCurrentPage === totalMediaPages}
                      className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:pointer-events-none text-muted-foreground hover:text-foreground cursor-pointer"
                      title="Next Page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={Boolean(itemToDelete)}
        title="Delete Media File"
        message={`Are you sure you want to permanently delete "${itemToDelete?.name}" from your Media Library? Any existing links pointing to this file will become inactive.`}
        confirmText="Delete File"
        cancelText="Cancel"
        variant="danger"
        isConfirming={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setItemToDelete(null)}
      />

    </div>
  );
};
