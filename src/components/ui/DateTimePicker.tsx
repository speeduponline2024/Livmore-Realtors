import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, 
  Clock, 
  ChevronLeft, 
  ChevronRight, 
  ChevronUp,
  ChevronDown,
  X, 
  Check 
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface DateTimePickerProps {
  value: string | null; // ISO string or empty
  onChange: (isoString: string | null) => void;
  label?: string;
  placeholder?: string;
  className?: string;
  placement?: 'top' | 'bottom' | 'auto';
}

export const DateTimePicker: React.FC<DateTimePickerProps> = ({
  value,
  onChange,
  label,
  placeholder = 'Pick date & time...',
  className,
  placement = 'auto',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  // Initial date & time parse
  const initialDate = value ? new Date(value) : new Date();
  const [viewDate, setViewDate] = useState<Date>(initialDate);
  const [selectedDate, setSelectedDate] = useState<Date | null>(value ? new Date(value) : null);

  const [hourStr, setHourStr] = useState<string>('10');
  const [minuteStr, setMinuteStr] = useState<string>('00');
  const [ampm, setAmpm] = useState<'AM' | 'PM'>('AM');

  // Sync state if value prop changes
  useEffect(() => {
    if (value) {
      const d = new Date(value);
      if (!isNaN(d.getTime())) {
        setSelectedDate(d);
        setViewDate(d);
        try {
          const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata',
            hour: 'numeric',
            minute: 'numeric',
            hour12: true,
          }).formatToParts(d);
          const hVal = parts.find(p => p.type === 'hour')?.value || '12';
          const mVal = parts.find(p => p.type === 'minute')?.value || '00';
          const pVal = (parts.find(p => p.type === 'dayPeriod')?.value || 'AM').toUpperCase() as 'AM' | 'PM';
          setHourStr(hVal.padStart(2, '0'));
          setMinuteStr(mVal.padStart(2, '0'));
          setAmpm(pVal);
        } catch {
          let h = d.getHours();
          const m = d.getMinutes();
          const period: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
          h = h % 12;
          if (h === 0) h = 12;
          setHourStr(String(h).padStart(2, '0'));
          setMinuteStr(String(m).padStart(2, '0'));
          setAmpm(period);
        }
      }
    } else {
      setSelectedDate(null);
    }
  }, [value]);

  // Position calculation for Portal rendering
  const updatePosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const popoverWidth = 264;
    const popoverHeight = 310;

    let placeAbove = placement === 'top';
    if (placement === 'auto') {
      const spaceBelow = window.innerHeight - rect.bottom;
      placeAbove = spaceBelow < popoverHeight && rect.top > popoverHeight;
    }

    const top = placeAbove
      ? Math.max(8, rect.top - popoverHeight - 6)
      : Math.min(window.innerHeight - popoverHeight - 8, rect.bottom + 6);

    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popoverWidth - 12);
    }

    setPopoverPos({ top, left });
  };

  useEffect(() => {
    if (isOpen) {
      updatePosition();
      const handleScroll = () => updatePosition();
      const handleResize = () => updatePosition();
      window.addEventListener('scroll', handleScroll, true);
      window.addEventListener('resize', handleResize);
      return () => {
        window.removeEventListener('scroll', handleScroll, true);
        window.removeEventListener('resize', handleResize);
      };
    }
  }, [isOpen, placement]);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current && !containerRef.current.contains(target) &&
        popoverRef.current && !popoverRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isOpen]);

  // Calendar calculations
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
  ];

  const handlePrevMonth = () => {
    setViewDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(year, month + 1, 1));
  };

  // Emit full ISO datetime in Asia/Kolkata
  const emitDateTime = (dateObj: Date | null, h: string, m: string, period: 'AM' | 'PM') => {
    if (!dateObj) {
      onChange(null);
      return;
    }
    let hours = parseInt(h, 10) || 12;
    const minutes = parseInt(m, 10) || 0;
    if (period === 'PM' && hours < 12) hours += 12;
    if (period === 'AM' && hours === 12) hours = 0;

    const y = dateObj.getFullYear();
    const mo = String(dateObj.getMonth() + 1).padStart(2, '0');
    const da = String(dateObj.getDate()).padStart(2, '0');
    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');

    // Create timestamp with explicit +05:30 offset
    const isoString = new Date(`${y}-${mo}-${da}T${hh}:${mm}:00+05:30`).toISOString();
    onChange(isoString);
  };

  const handleSelectDay = (day: number) => {
    const newDate = new Date(year, month, day);
    setSelectedDate(newDate);
    emitDateTime(newDate, hourStr, minuteStr, ampm);
  };

  // Hour Steppers & Input
  const stepHour = (delta: number) => {
    let h = parseInt(hourStr, 10) || 12;
    h = ((h - 1 + delta + 12) % 12) + 1;
    const newH = String(h).padStart(2, '0');
    setHourStr(newH);
    emitDateTime(selectedDate || new Date(), newH, minuteStr, ampm);
  };

  const handleHourInput = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 2);
    setHourStr(digits);
    if (digits.length > 0) {
      let num = parseInt(digits, 10);
      if (num > 12) num = 12;
      if (num < 1) num = 1;
      emitDateTime(selectedDate || new Date(), String(num).padStart(2, '0'), minuteStr, ampm);
    }
  };

  const handleHourBlur = () => {
    let num = parseInt(hourStr, 10) || 12;
    if (num > 12) num = 12;
    if (num < 1) num = 1;
    const padded = String(num).padStart(2, '0');
    setHourStr(padded);
    emitDateTime(selectedDate || new Date(), padded, minuteStr, ampm);
  };

  // Minute Steppers & Input (Allows typing ANY minute 0-59)
  const stepMinute = (delta: number) => {
    let m = parseInt(minuteStr, 10) || 0;
    m = (m + delta + 60) % 60;
    const newM = String(m).padStart(2, '0');
    setMinuteStr(newM);
    emitDateTime(selectedDate || new Date(), hourStr, newM, ampm);
  };

  const handleMinuteInput = (val: string) => {
    const digits = val.replace(/\D/g, '').slice(0, 2);
    setMinuteStr(digits);
    if (digits.length > 0) {
      const num = Math.min(59, Math.max(0, parseInt(digits, 10)));
      emitDateTime(selectedDate || new Date(), hourStr, String(num).padStart(2, '0'), ampm);
    }
  };

  const handleMinuteBlur = () => {
    const num = Math.min(59, Math.max(0, parseInt(minuteStr, 10) || 0));
    const padded = String(num).padStart(2, '0');
    setMinuteStr(padded);
    emitDateTime(selectedDate || new Date(), hourStr, padded, ampm);
  };

  const handleAmpmChange = (newPeriod: 'AM' | 'PM') => {
    setAmpm(newPeriod);
    emitDateTime(selectedDate || new Date(), hourStr, minuteStr, newPeriod);
  };

  // Quick Preset Handlers
  const applyPreset = (daysFromNow: number) => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    setViewDate(d);
    setSelectedDate(d);
    emitDateTime(d, hourStr, minuteStr, ampm);
  };

  const formattedDisplay = value
    ? `${new Date(value).toLocaleDateString([], {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        day: 'numeric',
      })}, ${new Date(value).toLocaleTimeString([], {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })}`
    : null;

  return (
    <div className={cn('relative w-full', className)} ref={containerRef}>
      {label && (
        <label className="text-xs font-semibold text-foreground mb-1 block select-none">
          {label}
        </label>
      )}

      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => {
          if (!isOpen) updatePosition();
          setIsOpen(!isOpen);
        }}
        className={cn(
          'w-full flex items-center justify-between px-2.5 py-1.5 bg-card/70 border border-border rounded-xl text-left text-xs transition-all shadow-2xs hover:border-primary/50 focus:outline-hidden text-foreground cursor-pointer',
          isOpen && 'ring-1 ring-primary border-primary',
          value && 'bg-primary/10 border-primary/30 text-primary font-medium'
        )}
      >
        <div className="flex items-center space-x-1.5 truncate">
          <CalendarIcon className={cn('w-3.5 h-3.5 shrink-0', value ? 'text-primary' : 'text-muted-foreground')} />
          <span className="truncate text-[11px]">{formattedDisplay || placeholder}</span>
        </div>

        {value && (
          <div
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                onChange(null);
              }
            }}
            className="text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors cursor-pointer"
            title="Clear date"
          >
            <X className="w-3.5 h-3.5" />
          </div>
        )}
      </button>

      {/* Portal-Rendered Compact Calendar & Direct Time Picker */}
      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          style={{
            position: 'fixed',
            top: `${popoverPos.top}px`,
            left: `${popoverPos.left}px`,
            zIndex: 99999,
          }}
          className="w-[264px] glass-panel rounded-2xl shadow-2xl p-3 flex flex-col space-y-2 animate-in fade-in zoom-in-95 duration-150 text-foreground border border-border select-none"
        >
          {/* Quick Date Presets Bar */}
          <div className="flex items-center justify-between border-b border-border pb-1.5 text-[10px]">
            <span className="font-bold text-muted-foreground uppercase tracking-wider text-[9px]">Date</span>
            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={() => applyPreset(0)}
                className="px-2 py-0.5 bg-card/80 hover:bg-primary/20 hover:text-primary text-muted-foreground rounded-md font-medium text-[10px] transition-colors cursor-pointer border border-border"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applyPreset(1)}
                className="px-2 py-0.5 bg-card/80 hover:bg-primary/20 hover:text-primary text-muted-foreground rounded-md font-medium text-[10px] transition-colors cursor-pointer border border-border"
              >
                Tomorrow
              </button>
            </div>
          </div>

          {/* Month & Year Navigation */}
          <div className="flex items-center justify-between px-0.5">
            <span className="text-xs font-semibold text-foreground">
              {monthNames[month]} {year}
            </span>
            <div className="flex items-center space-x-0.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-lg transition-colors cursor-pointer"
                title="Previous Month"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted/60 rounded-lg transition-colors cursor-pointer"
                title="Next Month"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Compact Days Grid */}
          <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <span key={d} className="text-[9px] font-bold text-muted-foreground py-0.5">
                {d}
              </span>
            ))}

            {/* Empty slots before first day */}
            {Array.from({ length: firstDayOfMonth }).map((_, i) => (
              <div key={`empty-${i}`} className="h-6 w-6" />
            ))}

            {/* Month Days */}
            {Array.from({ length: daysInMonth }).map((_, i) => {
              const day = i + 1;
              const isToday =
                new Date().getDate() === day &&
                new Date().getMonth() === month &&
                new Date().getFullYear() === year;

              const isSelected =
                selectedDate &&
                selectedDate.getDate() === day &&
                selectedDate.getMonth() === month &&
                selectedDate.getFullYear() === year;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  className={cn(
                    'h-6 w-6 mx-auto rounded-md flex items-center justify-center font-medium text-[10px] transition-all cursor-pointer',
                    isSelected
                      ? 'bg-primary text-primary-foreground font-bold shadow-2xs'
                      : isToday
                      ? 'bg-primary/20 text-primary font-bold border border-primary/30'
                      : 'text-foreground hover:bg-card/80'
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Direct Flexible Time Selector (Any Hour & Any Minute) */}
          <div className="pt-2 border-t border-border space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                <Clock className="w-3 h-3 text-primary" />
                <span>Call Time</span>
              </div>
              <span className="text-[10px] font-bold text-primary font-mono">
                {hourStr}:{minuteStr} {ampm}
              </span>
            </div>

            {/* Hour : Minute : AM/PM Control Row */}
            <div className="flex items-center justify-center space-x-1.5 bg-card/60 border border-border p-1.5 rounded-xl">
              {/* Hour Input + Steppers */}
              <div className="flex items-center space-x-0.5">
                <input
                  type="text"
                  maxLength={2}
                  value={hourStr}
                  onChange={(e) => handleHourInput(e.target.value)}
                  onBlur={handleHourBlur}
                  placeholder="10"
                  className="w-8 h-7 text-center text-xs font-mono font-bold bg-card border border-border rounded-lg text-foreground focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                  title="Type any hour (1-12)"
                />
                <div className="flex flex-col space-y-0.5">
                  <button
                    type="button"
                    onClick={() => stepHour(1)}
                    className="p-0.5 bg-card hover:bg-muted border border-border rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Hour Up"
                  >
                    <ChevronUp className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepHour(-1)}
                    className="p-0.5 bg-card hover:bg-muted border border-border rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Hour Down"
                  >
                    <ChevronDown className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>

              <span className="font-bold text-muted-foreground font-mono text-xs">:</span>

              {/* Minute Input + Steppers (Type ANY Minute) */}
              <div className="flex items-center space-x-0.5">
                <input
                  type="text"
                  maxLength={2}
                  value={minuteStr}
                  onChange={(e) => handleMinuteInput(e.target.value)}
                  onBlur={handleMinuteBlur}
                  placeholder="00"
                  className="w-8 h-7 text-center text-xs font-mono font-bold bg-card border border-border rounded-lg text-primary focus:outline-hidden focus:border-primary focus:ring-1 focus:ring-primary"
                  title="Type any exact minute (0-59)"
                />
                <div className="flex flex-col space-y-0.5">
                  <button
                    type="button"
                    onClick={() => stepMinute(1)}
                    className="p-0.5 bg-card hover:bg-muted border border-border rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Minute Up (+1)"
                  >
                    <ChevronUp className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepMinute(-1)}
                    className="p-0.5 bg-card hover:bg-muted border border-border rounded text-muted-foreground hover:text-foreground cursor-pointer"
                    title="Minute Down (-1)"
                  >
                    <ChevronDown className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>

              {/* AM / PM Segmented Toggle */}
              <div className="flex items-center bg-card border border-border rounded-lg p-0.5 space-x-0.5">
                <button
                  type="button"
                  onClick={() => handleAmpmChange('AM')}
                  className={cn(
                    'px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer',
                    ampm === 'AM'
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  AM
                </button>
                <button
                  type="button"
                  onClick={() => handleAmpmChange('PM')}
                  className={cn(
                    'px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer',
                    ampm === 'PM'
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  PM
                </button>
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-2 border-t border-border">
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setIsOpen(false);
              }}
              className="text-[10px] text-muted-foreground hover:text-destructive font-semibold cursor-pointer transition-colors"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-3 py-1 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg text-xs font-semibold shadow-2xs flex items-center space-x-1 cursor-pointer transition-colors"
            >
              <Check className="w-3 h-3" />
              <span>Done</span>
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
