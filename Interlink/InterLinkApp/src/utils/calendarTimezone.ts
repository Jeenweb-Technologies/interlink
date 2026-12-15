import AsyncStorage from '@react-native-async-storage/async-storage';

export const CALENDAR_TIMEZONE_STORAGE_KEY = '@interlink_calendar_timezone';
export const DEFAULT_CALENDAR_TIMEZONE = 'Asia/Kolkata';

export interface CalendarTimezoneOption {
  value: string;
  label: string;
}

export const COMMON_CALENDAR_TIMEZONES: CalendarTimezoneOption[] = [
  { value: 'Asia/Kolkata', label: 'IST (Asia/Kolkata)' },
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'EST/EDT (America/New_York)' },
  { value: 'America/Los_Angeles', label: 'PST/PDT (America/Los_Angeles)' },
  { value: 'Europe/London', label: 'GMT/BST (Europe/London)' },
  { value: 'Asia/Dubai', label: 'GST (Asia/Dubai)' },
  { value: 'Asia/Singapore', label: 'SGT (Asia/Singapore)' },
];

export const normalizeTimezone = (tz?: string | null): string => {
  if (!tz) return DEFAULT_CALENDAR_TIMEZONE;
  return tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz;
};

/**
 * Resolve the user's default calendar timezone, preferring IST (Asia/Kolkata) over UTC.
 */
export const resolveInitialCalendarTimezone = (): string => {
  try {
    const detected = normalizeTimezone(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
    if (!detected || detected === 'UTC' || detected === 'Etc/UTC') {
      return DEFAULT_CALENDAR_TIMEZONE;
    }
    return detected;
  } catch {
    return DEFAULT_CALENDAR_TIMEZONE;
  }
};

export const loadSavedCalendarTimezone = async (): Promise<string> => {
  try {
    const saved = await AsyncStorage.getItem(CALENDAR_TIMEZONE_STORAGE_KEY);
    if (saved) return normalizeTimezone(saved);
  } catch {
    // fallback to device/default timezone
  }
  return resolveInitialCalendarTimezone();
};

export const saveCalendarTimezone = async (tz: string): Promise<void> => {
  try {
    await AsyncStorage.setItem(CALENDAR_TIMEZONE_STORAGE_KEY, normalizeTimezone(tz));
  } catch (err) {
    console.warn('Could not persist calendar timezone:', err);
  }
};

const toValidDate = (dateInput: Date | string | number): Date | null => {
  if (dateInput instanceof Date) {
    return Number.isNaN(dateInput.getTime()) ? null : dateInput;
  }
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(dateInput)) {
    const parsed = new Date(dateInput.replace(' ', 'T'));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const d = new Date(dateInput);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Format a Date/timestamp as YYYY-MM-DD in the specified IANA timezone.
 */
export const formatDateStrInTz = (
  dateInput: Date | string | number,
  tz: string = DEFAULT_CALENDAR_TIMEZONE
): string => {
  const d = toValidDate(dateInput);
  if (!d) return '';
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: normalizeTimezone(tz),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(formatted)) {
      return formatted;
    }
  } catch {
    // fallback below
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Format a Date/timestamp as HH:mm (24h) in the specified IANA timezone.
 */
export const formatTimeInputInTz = (
  dateInput: Date | string | number,
  tz: string = DEFAULT_CALENDAR_TIMEZONE
): string => {
  const d = toValidDate(dateInput);
  if (!d) return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: normalizeTimezone(tz),
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(d)
      .replace(/^24:/, '00:');
  } catch {
    return d.toTimeString().slice(0, 5);
  }
};

/**
 * Format a Date/timestamp for display (e.g. 09:30 AM) in the specified IANA timezone.
 */
export const formatTimeDisplayInTz = (
  dateInput?: string | Date | null,
  tz: string = DEFAULT_CALENDAR_TIMEZONE
): string => {
  if (!dateInput) return '';
  const d = toValidDate(dateInput);
  if (!d) return '';
  try {
    return d.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: normalizeTimezone(tz),
    });
  } catch {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
};
