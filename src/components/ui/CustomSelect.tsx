import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  badge?: string;
  description?: string;
  colorDot?: string;
  colorBg?: string;     // very light background color (e.g. #fff7ed or #f0fdf4)
  colorText?: string;   // contrasting readable text color
  colorBorder?: string; // matching light border
}

interface CustomSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  menuHeader?: string;
  menuWidth?: string;
  align?: 'left' | 'right';
  className?: string;
  searchable?: boolean;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select an option...',
  label,
  menuHeader,
  menuWidth,
  align = 'left',
  className,
  searchable = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);
  const isDarkMode = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredOptions = searchable
    ? options.filter((opt) =>
        opt.label.toLowerCase().includes(search.toLowerCase()) ||
        opt.description?.toLowerCase().includes(search.toLowerCase())
      )
    : options;

  return (
    <div className={cn('relative w-full', className)} ref={dropdownRef}>
      {label && (
        <label className="text-xs font-semibold text-foreground mb-1.5 block select-none">
          {label}
        </label>
      )}

      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        style={selectedOption?.colorBg && !isDarkMode ? {
          backgroundColor: selectedOption.colorBg,
          borderColor: selectedOption.colorBorder || undefined,
          color: selectedOption.colorText || undefined,
        } : undefined}
        className={cn(
          'w-full flex items-center justify-between px-3 py-2 bg-card/70 border border-border rounded-xl text-left text-xs transition-all shadow-2xs hover:border-primary/50 focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary cursor-pointer text-foreground',
          isOpen && 'ring-1 ring-primary border-primary'
        )}
      >
        <div className="flex-1 min-w-0 pr-2">
          {selectedOption ? (
            <div className="flex items-center space-x-2 truncate">
              {selectedOption.colorDot && (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                  style={{ backgroundColor: selectedOption.colorDot }}
                />
              )}
              <span className={cn("truncate font-semibold", !selectedOption.colorText && "text-foreground")}>
                {selectedOption.label}
              </span>
              {selectedOption.badge && (
                <span
                  className="px-1.5 py-0.5 text-[9px] font-bold rounded-md shrink-0 border"
                  style={selectedOption.colorBg ? {
                    backgroundColor: 'rgba(255,255,255,0.2)',
                    borderColor: selectedOption.colorBorder || 'rgba(255,255,255,0.1)',
                    color: selectedOption.colorText || undefined,
                  } : {
                    backgroundColor: 'var(--primary)',
                    borderColor: 'transparent',
                    color: 'var(--primary-foreground)'
                  }}
                >
                  {selectedOption.badge}
                </span>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground font-normal">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={cn(
            'w-4 h-4 shrink-0 transition-transform duration-200',
            selectedOption?.colorText ? 'opacity-80' : 'text-muted-foreground',
            isOpen && 'rotate-180'
          )}
        />
      </button>

      {/* Dropdown Menu Popup */}
      {isOpen && (
        <div
          className={cn(
            'absolute z-50 mt-1.5 bg-popover text-popover-foreground rounded-2xl shadow-2xl overflow-hidden p-1.5 animate-in fade-in zoom-in-95 duration-100 max-h-80 flex flex-col border border-border',
            menuWidth || 'w-full min-w-[200px]',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          {/* Optional Menu Header */}
          {menuHeader && (
            <div className="px-3 py-2 border-b border-border bg-muted/40 rounded-xl mb-1 shrink-0 flex items-center justify-between">
              <span className="text-[11px] font-bold text-foreground uppercase tracking-wider">
                {menuHeader}
              </span>
              <span className="text-[10px] text-muted-foreground font-medium">
                {filteredOptions.length} options
              </span>
            </div>
          )}

          {/* Optional Search */}
          {searchable && (
            <div className="p-1.5 border-b border-border bg-card/60 rounded-xl mb-1 shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search options..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary focus:border-primary"
                  autoFocus
                />
              </div>
            </div>
          )}

          {/* Options List */}
          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {filteredOptions.length === 0 ? (
              <div className="px-4 py-3 text-xs text-muted-foreground text-center">
                No matching options
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                      setSearch('');
                    }}
                    style={opt.colorBg && !isDarkMode ? {
                      backgroundColor: opt.colorBg,
                      borderColor: isSelected ? (opt.colorText || opt.colorBorder) : (opt.colorBorder || 'transparent'),
                      color: opt.colorText || undefined,
                    } : undefined}
                    className={cn(
                      'w-full px-3 py-2 text-left flex items-center justify-between text-xs rounded-xl transition-all border cursor-pointer',
                      opt.colorBg && !isDarkMode ? 'hover:brightness-98' : 'border-transparent hover:bg-muted text-foreground',
                      isSelected && (!opt.colorBg || isDarkMode) && 'bg-primary/10 font-semibold text-primary border-primary/30'
                    )}
                  >
                    <div className="flex-1 min-w-0 pr-2">
                      <div className="flex items-center space-x-2">
                        {opt.colorDot && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                            style={{ backgroundColor: opt.colorDot }}
                          />
                        )}
                        <span className={cn('truncate', isSelected ? 'font-bold' : 'font-medium', !opt.colorText && (isSelected ? 'text-primary' : 'text-foreground'))}>
                          {opt.label}
                        </span>
                        {opt.badge && (
                          <span
                            className="px-1.5 py-0.5 text-[9px] font-bold rounded-md shrink-0 border"
                            style={opt.colorBg ? {
                              backgroundColor: 'rgba(255,255,255,0.2)',
                              borderColor: opt.colorBorder || 'rgba(255,255,255,0.1)',
                              color: opt.colorText || undefined,
                            } : {
                              backgroundColor: 'var(--primary)',
                              borderColor: 'transparent',
                              color: 'var(--primary-foreground)'
                            }}
                          >
                            {opt.badge}
                          </span>
                        )}
                      </div>
                      {opt.description && (
                        <p className="text-[11px] opacity-75 truncate mt-0.5 font-normal text-muted-foreground">
                          {opt.description}
                        </p>
                      )}
                    </div>

                    {isSelected && (
                      <Check
                        className="w-4 h-4 shrink-0 ml-2"
                        style={{ color: opt.colorText || 'var(--primary)' }}
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
