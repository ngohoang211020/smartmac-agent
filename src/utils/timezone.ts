export interface TimezoneOption {
  id: string;
  labelVi: string;
  labelEn: string;
  short: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
  { id: 'Asia/Ho_Chi_Minh', labelVi: 'Việt Nam (UTC+7)', labelEn: 'Vietnam (UTC+7)', short: 'VN UTC+7' },
  { id: 'America/New_York', labelVi: 'Mỹ — New York (ET)', labelEn: 'US Eastern (NY)', short: 'US-ET' },
  { id: 'America/Los_Angeles', labelVi: 'Mỹ — Los Angeles (PT)', labelEn: 'US Pacific (LA)', short: 'US-PT' },
  { id: 'UTC', labelVi: 'Quốc tế (UTC)', labelEn: 'UTC (GMT+0)', short: 'UTC' },
  { id: 'Asia/Tokyo', labelVi: 'Nhật Bản (UTC+9)', labelEn: 'Tokyo (UTC+9)', short: 'JP UTC+9' },
  { id: 'Asia/Singapore', labelVi: 'Singapore (UTC+8)', labelEn: 'Singapore (UTC+8)', short: 'SG UTC+8' },
  { id: 'Europe/London', labelVi: 'Anh — London (UK)', labelEn: 'London (UK)', short: 'UK' },
];

const TZ_STORAGE_KEY = 'smartmac_timezone';

export function getStoredTimezone(): string {
  try {
    const saved = localStorage.getItem(TZ_STORAGE_KEY);
    if (saved && TIMEZONE_OPTIONS.some((o) => o.id === saved)) return saved;
  } catch {
    // ignore
  }
  return 'Asia/Ho_Chi_Minh';
}

export function setStoredTimezone(tz: string) {
  try {
    localStorage.setItem(TZ_STORAGE_KEY, tz);
    window.dispatchEvent(new CustomEvent('smartmac-tz-change', { detail: tz }));
  } catch {
    // ignore
  }
}

export function getTimezoneShortLabel(tz: string): string {
  return TIMEZONE_OPTIONS.find((o) => o.id === tz)?.short || tz;
}

export function formatTsInTimezone(
  ts: number,
  tz: string,
  mode: 'time' | 'dateTime' | 'full' = 'time'
): string {
  try {
    const date = new Date(ts);
    if (mode === 'full') {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(date);
    }
    if (mode === 'dateTime') {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date);
    }
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
}
