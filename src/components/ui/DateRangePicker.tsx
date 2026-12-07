import React, { useState, useRef } from 'react';
import { startOfDay, startOfWeek, startOfMonth, startOfYear, subDays, subMonths, format, parseISO } from "date-fns";
import { Button } from './Button';
import DatePicker from './DatePicker';
import Portal from './Portal';
import { usePopoverPosition } from '@/hooks/usePopoverPosition';
import { getStartOfDay } from '@/lib/dateUtils';

export type DateRangePreset = 'all' | 'today' | '7days' | '30days' | 'thisMonth' | 'custom';

export interface DateRange {
  preset: DateRangePreset;
  start: Date | null;
  end: Date | null;
}

interface DateRangePickerProps {
  value: DateRangePreset;
  onChange: (range: DateRange) => void;
  className?: string;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({ value, onChange, className = "" }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const triggerRef = useRef<HTMLDivElement>(null);
  const coords = usePopoverPosition(triggerRef, isOpen, 260, value === 'custom' ? 380 : 280);

  const presets: { id: DateRangePreset; label: string }[] = [
    { id: 'all', label: 'All Time' },
    { id: 'today', label: 'Today' },
    { id: '7days', label: 'Last 7 Days' },
    { id: '30days', label: 'Last 30 Days' },
    { id: 'thisMonth', label: 'This Month' },
    { id: 'custom', label: 'Custom Range' },
  ];

  const handleSelect = (presetId: DateRangePreset) => {
    const today = getStartOfDay();
    let start: Date | null = null;
    let end: Date | null = new Date(); // now

    switch (presetId) {
      case 'today':
        start = today;
        break;
      case '7days':
        start = new Date(today);
        start.setDate(today.getDate() - 7);
        break;
      case '30days':
        start = new Date(today);
        start.setDate(today.getDate() - 30);
        break;
      case 'thisMonth':
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        break;
      case 'custom':
        if (customStart) {
          start = new Date(customStart);
          start.setHours(0, 0, 0, 0);
        }
        if (customEnd) {
          end = new Date(customEnd);
          end.setHours(23, 59, 59, 999);
        }
        onChange({ preset: presetId, start, end });
        return; // don't close, or let them click apply
      case 'all':
      default:
        start = null;
        end = null;
        break;
    }

    onChange({ preset: presetId, start, end });
    setIsOpen(false);
  };

  const handleApplyCustom = () => {
    let start: Date | null = null;
    let end: Date | null = null;
    if (customStart) {
      start = new Date(customStart);
      start.setHours(0, 0, 0, 0);
    }
    if (customEnd) {
      end = new Date(customEnd);
      end.setHours(23, 59, 59, 999);
    }
    onChange({ preset: 'custom', start, end });
    setIsOpen(false);
  };

  const selectedLabel = presets.find(p => p.id === value)?.label || 'All Time';

  return (
    <div className={`relative ${className}`} ref={triggerRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center justify-between gap-2 px-4 h-11 bg-surface/80 backdrop-blur-md border border-default rounded-xl text-sm font-bold text-primary hover:bg-elevated hover:shadow-md transition-all duration-300 min-w-[160px] group"
      >
        <div className="flex items-center gap-2">
          <i className="las la-calendar text-lg text-primary/70 group-hover:text-primary transition-colors"></i>
          {selectedLabel}
        </div>
        <i className={`las la-angle-down text-primary/70 group-hover:text-primary transition-all duration-300 ${isOpen ? 'rotate-180' : ''}`}></i>
      </button>

      {isOpen && coords && (
        <Portal>
          <div className="fixed inset-0 z-[9989]" onClick={() => setIsOpen(false)} />
          <div
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              transform: coords.openUp ? "translateY(-100%)" : "none",
            }}
            className="w-64 bg-surface border border-default rounded-2xl shadow-2xl z-[9990] overflow-hidden py-1 animate-in fade-in zoom-in-95 duration-200"
          >
            {presets.map(preset => (
              <div key={preset.id}>
                <button
                  onClick={() => handleSelect(preset.id)}
                  className={`w-full text-left px-4 py-3 text-sm font-medium transition-all duration-200 min-h-[44px] flex items-center justify-between ${
                    value === preset.id && preset.id !== 'custom'
                      ? 'bg-primary/10 text-primary font-bold pl-5' 
                      : 'text-secondary hover:bg-elevated hover:text-primary hover:pl-5'
                  }`}
                >
                  {preset.label}
                  {value === preset.id && preset.id !== 'custom' && <i className="las la-check text-primary"></i>}
                </button>
                
                {preset.id === 'custom' && value === 'custom' && (
                  <div className="px-4 pb-4 pt-2 border-t border-default/50 mt-1 space-y-3 bg-elevated/30">
                    <div>
                      <label className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1 block">Start Date</label>
                      <DatePicker 
                        value={customStart}
                        onChange={setCustomStart}
                        placeholder="Select start date"
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-muted uppercase tracking-wider mb-1 block">End Date</label>
                      <DatePicker 
                        value={customEnd}
                        onChange={setCustomEnd}
                        placeholder="Select end date"
                        className="text-xs"
                      />
                    </div>
                    <Button onClick={handleApplyCustom} size="sm" className="w-full justify-center">Apply</Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Portal>
      )}
    </div>
  );
};
