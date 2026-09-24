import React, { useState, useEffect } from 'react';
import { 
  X, 
  Search, 
  FileText, 
  Video, 
  RefreshCw,
  FolderArchive
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { MediaItem } from '@/components/media/MediaLibraryView';

interface MediaPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (item: MediaItem) => void;
}

export const MediaPickerModal: React.FC<MediaPickerModalProps> = ({
  isOpen,
  onClose,
  onSelect,
}) => {
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'image' | 'document' | 'video'>('all');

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
      if (res.ok && data.success) {
        setMediaList(data.media || []);
      }
    } catch (err) {
      console.error('Error fetching media in picker:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchMedia();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const getItemCategory = (item: MediaItem): 'image' | 'document' | 'video' | 'audio' => {
    const t = (item.type || '').toLowerCase();
    const name = (item.name || '').toLowerCase();
    if (t.startsWith('image/') || name.match(/\.(jpg|jpeg|png|webp|gif|svg)$/)) return 'image';
    if (t.startsWith('video/') || name.match(/\.(mp4|mov|avi|mkv|webm)$/)) return 'video';
    if (t.startsWith('audio/') || name.match(/\.(mp3|wav|ogg|m4a|aac)$/)) return 'audio';
    return 'document';
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const filteredMedia = mediaList.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (filterType === 'all') return true;
    return getItemCategory(item) === filterType;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in select-none">
      <div className="glass-panel bg-card/95 rounded-2xl max-w-2xl w-full flex flex-col max-h-[85vh] shadow-2xl border border-border overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/20">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 text-primary flex items-center justify-center">
              <FolderArchive className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">Choose from Media Library</h2>
              <p className="text-[11px] text-muted-foreground">Select an existing document, brochure, video, or image to attach.</p>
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

        {/* Filter & Search Bar */}
        <div className="px-6 py-3 border-b border-border flex items-center justify-between gap-3 bg-transparent shrink-0">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search files..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-8.5 pr-3 py-1.5 bg-muted/40 border border-border rounded-xl text-xs placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50 text-foreground"
            />
          </div>

          <div className="flex items-center gap-1">
            {[
              { id: 'all' as const, label: 'All' },
              { id: 'document' as const, label: 'Docs' },
              { id: 'image' as const, label: 'Images' },
              { id: 'video' as const, label: 'Videos' },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer",
                  filterType === tab.id
                    ? "bg-primary text-primary-foreground border-primary font-bold shadow-xs"
                    : "bg-muted/40 text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Media Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <div className="h-48 flex items-center justify-center text-muted-foreground gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-primary" />
              <span className="text-xs font-medium">Loading assets...</span>
            </div>
          ) : filteredMedia.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-muted-foreground p-4">
              <FolderArchive className="w-8 h-8 text-muted-foreground/50 mb-2" />
              <p className="text-xs font-semibold text-foreground">No matching files found</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">Upload files in the Media Library tab to access them here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {filteredMedia.map(item => {
                const category = getItemCategory(item);

                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      onSelect(item);
                      onClose();
                    }}
                    className="group glass-panel border border-border hover:border-primary/50 rounded-xl overflow-hidden cursor-pointer hover:shadow-md transition-all flex flex-col bg-card/70"
                  >
                    <div className="h-24 bg-muted/40 relative overflow-hidden flex items-center justify-center border-b border-border">
                      {category === 'image' ? (
                        <img src={item.url} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                      ) : category === 'video' ? (
                        <div className="relative w-full h-full flex items-center justify-center bg-black/60 text-white">
                          <video src={item.url} className="w-full h-full object-cover opacity-75" />
                          <Video className="w-6 h-6 text-white absolute" />
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center text-rose-500 space-y-1 p-2 text-center">
                          <FileText className="w-8 h-8" />
                          <span className="text-[9px] font-mono uppercase text-muted-foreground truncate max-w-[80px]">
                            {item.name.split('.').pop()?.toUpperCase() || 'DOC'}
                          </span>
                        </div>
                      )}

                      <span className="absolute top-1.5 left-1.5 text-[8px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-background/85 text-foreground border border-border font-semibold">
                        {category}
                      </span>
                    </div>

                    <div className="p-2.5 flex-1 flex flex-col justify-between">
                      <h4 className="text-xs font-bold text-foreground line-clamp-1 group-hover:text-primary transition-colors" title={item.name}>
                        {item.name}
                      </h4>
                      <p className="text-[10px] text-muted-foreground font-mono mt-0.5">
                        {formatBytes(item.size)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-border bg-muted/20 flex items-center justify-between text-xs text-muted-foreground">
          <span>Click any file to attach it to your WhatsApp message.</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl border border-border hover:bg-muted text-foreground font-semibold cursor-pointer transition-colors"
          >
            Cancel
          </button>
        </div>

      </div>
    </div>
  );
};
