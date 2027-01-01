'use client';

import { useState, useEffect } from 'react';
import './date-time-picker.css';
import { Calendar } from '@/src/components/ui/calendar';
import { TimeEntry } from '@/src/components/ui/time-entry';
import { cn } from '@/src/lib/utils';
import { isValid } from 'date-fns';
import { useTimezone } from '@/app/context/timezone';
import { formatDateLong, formatTimeDisplay } from '@/src/utils/dateFormat';
import { CalendarIcon, Clock } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/src/components/ui/popover';
import { useLocalization } from '@/src/context/localization';

// Import types and styles
import { DateTimePickerProps } from './date-time-picker.types';
import {
  dateTimePickerContainerStyles,
  dateTimePickerButtonStyles,
  dateTimePickerPopoverContentStyles,
  dateTimePickerCalendarContainerStyles,
  dateTimePickerTimeContainerStyles,
  dateTimePickerFooterStyles, // Keep footer style for potential future use or spacing
} from './date-time-picker.styles';

/**
 * DateTimePicker Component
 * 
 * A component that combines the Calendar for date selection and TimeEntry for time selection,
 * using two separate buttons with popovers.
 * 
 * Features:
 * - Two buttons for date and time selection
 * - Calendar component for date selection in a popover
 * - TimeEntry component for time selection in a popover with a done button
 * - Fixed dimensions for both popovers (360px height, 350px width)
 * - Bottom-aware positioning with margin
 */
export function DateTimePicker({
  value,
  onChange,
  className,
  disabled = false,
  placeholder = "Select date and time...",
}: DateTimePickerProps) {
  const { dateFormat, timeFormat } = useTimezone();
  const { t } = useLocalization();

  // Allow for null date value
  const [date, setDate] = useState<Date | null>(() => {
    // Check if value is a valid Date
    if (value instanceof Date && isValid(value)) {
      return value;
    }
    // Return null if value is null
    if (value === null) {
      return null;
    }
    // Fallback to current date for invalid dates
    return new Date();
  });
  
  // State for popovers
  const [dateOpen, setDateOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  
  // Update the date when the value prop changes
  useEffect(() => {
    if (value === null) {
      setDate(null);
    } else if (value instanceof Date && isValid(value)) {
      setDate(value);
    }
  }, [value]);
  
  // Handle date selection from Calendar
  const handleDateSelect = (newDate: Date | undefined) => {
    if (!newDate) return;
    
    // Create a new date with the selected date but keep the time from the current value if it exists
    const updatedDate = new Date(newDate);
    
    if (date) {
      updatedDate.setHours(date.getHours());
      updatedDate.setMinutes(date.getMinutes());
    } else {
      // Default to midnight if no previous time
      updatedDate.setHours(0);
      updatedDate.setMinutes(0);
    }
    updatedDate.setSeconds(0);
    updatedDate.setMilliseconds(0);
    
    setDate(updatedDate);
    onChange(updatedDate);
    
    // Close the date popover when a date is selected
    setDateOpen(false);
  };
  
  // Handle time change from TimeEntry
  const handleTimeChange = (newDate: Date) => {
    setDate(newDate);
    onChange(newDate);
  };
  
  // Format the date for display
  const formatDate = (date: Date | null): string => {
    if (!date || !isValid(date)) return t('Select date');
    try {
      return formatDateLong(date, dateFormat);
    } catch (error) {
      console.error('Error formatting date:', error);
      return t('Select date');
    }
  };

  // Format the time for display
  const formatTime = (date: Date | null): string => {
    if (!date || !isValid(date)) return t('Select time');
    try {
      return formatTimeDisplay(date, timeFormat);
    } catch (error) {
      console.error('Error formatting time:', error);
      return t('Select time');
    }
  };
  
  // The time popover will now close when clicking outside, removing the need for a "Done" button.
  
  return (
    <div className={cn(dateTimePickerContainerStyles, "date-time-picker-container", className)}>
      {/* Date Button with Popover */}
      <Popover open={dateOpen} onOpenChange={setDateOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(dateTimePickerButtonStyles, "date-time-picker-button")}
            disabled={disabled}
          >
            <CalendarIcon className="h-4 w-4 date-time-picker-calendar-icon" aria-hidden="true" />
            <span>{formatDate(date)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent 
          className={cn(dateTimePickerPopoverContentStyles, "date-time-picker-popover")}
          align="start"
          sideOffset={4}
        >
          <div className={dateTimePickerCalendarContainerStyles}>
            <Calendar
              selected={date}
              onSelect={handleDateSelect}
              isDateDisabled={disabled ? () => true : undefined}
              initialFocus
              variant="date-time-picker"
              className="mx-auto"
            />
          </div>
        </PopoverContent>
      </Popover>
      
      {/* Touch devices use their system time picker. The desktop clock's
          focus trap can open a keyboard and obscure the dialog on iOS. */}
      <label className="date-time-picker-touch-time">
        <Clock className="h-4 w-4 date-time-picker-clock-icon" aria-hidden="true" />
        <input
          className="date-time-picker-native-time"
          type="time"
          aria-label={t('Select time')}
          disabled={disabled}
          value={date ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : ''}
          onChange={(event) => {
            const time = event.currentTarget.value;
            if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) return;
            const [hours, minutes] = time.split(':').map(Number);
            const updatedDate = date ? new Date(date) : new Date();
            updatedDate.setHours(hours, minutes, 0, 0);
            handleTimeChange(updatedDate);
          }}
        />
      </label>

      {/* Desktop time button and clock */}
      <Popover open={timeOpen} onOpenChange={setTimeOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className={cn(dateTimePickerButtonStyles, "date-time-picker-button date-time-picker-desktop-trigger")}
            disabled={disabled}
          >
            <Clock className="h-4 w-4 date-time-picker-clock-icon" aria-hidden="true" />
            <span>{formatTime(date)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent 
          className={cn(dateTimePickerPopoverContentStyles, "date-time-picker-popover date-time-picker-desktop-content")}
          align="start"
          sideOffset={4}
        >
          <div className={dateTimePickerTimeContainerStyles}>
            <TimeEntry
              value={date}
              onChange={handleTimeChange}
              disabled={disabled}
              className="mx-auto w-full"
            />
          </div>
          {/* Removed Footer with done button */}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default DateTimePicker;
