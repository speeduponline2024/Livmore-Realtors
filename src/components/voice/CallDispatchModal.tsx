import React from 'react';
import { PhoneCall, CheckCircle2, X, Sparkles } from 'lucide-react';
import { formatPhoneNumber } from '@/lib/utils';

interface CallDispatchModalProps {
  isOpen: boolean;
  phoneNumber: string;
  leadName?: string;
  onClose: () => void;
  onViewLogs?: () => void;
}

export const CallDispatchModal: React.FC<CallDispatchModalProps> = ({
  isOpen,
  phoneNumber,
  leadName,
  onClose,
  onViewLogs,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in duration-200 select-none">
      <div className="glass-panel rounded-3xl max-w-md w-full p-6 shadow-2xl border border-border flex flex-col items-center text-center relative overflow-hidden animate-in zoom-in-95 duration-200 text-foreground">
        
        {/* Subtle decorative background gradient */}
        <div className="absolute -top-16 -right-16 w-36 h-36 bg-primary/20 rounded-full blur-2xl opacity-60 pointer-events-none" />
        <div className="absolute -bottom-16 -left-16 w-36 h-36 bg-violet/20 rounded-full blur-2xl opacity-60 pointer-events-none" />

        {/* Close icon top-right */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Animated Phone Icon */}
        <div className="relative mt-2 mb-4">
          <div className="w-16 h-16 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary shadow-inner">
            <PhoneCall className="w-8 h-8 animate-bounce" />
          </div>
          <div className="absolute -bottom-1 -right-1 bg-primary text-primary-foreground p-1 rounded-full shadow-sm">
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Title */}
        <h3 className="text-base font-semibold text-foreground flex items-center gap-1.5 justify-center">
          <span>AI Voice Call Dispatched!</span>
          <Sparkles className="w-4 h-4 text-primary" />
        </h3>

        {/* Target Details */}
        <div className="my-3 px-4 py-2.5 bg-card/60 border border-border rounded-2xl w-full flex flex-col items-center gap-0.5">
          {leadName && (
            <span className="text-xs font-semibold text-foreground truncate max-w-[280px]">
              {leadName}
            </span>
          )}
          <span className="text-sm font-mono font-semibold text-primary">
            {formatPhoneNumber(phoneNumber)}
          </span>
        </div>

        {/* Description */}
        <p className="text-xs text-muted-foreground font-medium leading-relaxed max-w-xs mb-5">
          The ElevenLabs AI Voice Agent is dialing this lead right now. Call recording and transcript will synchronize to your dashboard automatically.
        </p>

        {/* Actions */}
        <div className="flex items-center gap-2.5 w-full">
          {onViewLogs && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onViewLogs();
              }}
              className="flex-1 py-2.5 px-4 rounded-xl border border-border bg-card/60 hover:bg-muted/60 text-foreground text-xs font-semibold transition-all cursor-pointer"
            >
              View Call Logs
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold transition-all shadow-xs hover:shadow-md cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
