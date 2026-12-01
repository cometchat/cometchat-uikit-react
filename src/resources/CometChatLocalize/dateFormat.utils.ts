/**
 * Shared date formatting utility.
 *
 * Extracted from useCometChatDate so that both the CometChatLocalize.formatDate()
 * method and the useCometChatDate hook can share the same logic.
 */

import type { CometChatDateFormatConfig } from '../../components/base/CometChatDate/CometChatDate.types';

export interface FormatDateOptions {
  /** IANA timezone string (e.g., "America/New_York"). Applied via Intl.DateTimeFormat. */
  timezone?: string | undefined;
  /** BCP 47 locale string (e.g., "en-US", "de"). Applied via Intl.DateTimeFormat. */
  locale?: string | undefined;
}

const DEFAULT_FORMAT_CONFIG: CometChatDateFormatConfig = {
  today: 'Today',
  yesterday: 'Yesterday',
  lastWeek: 'dddd',
  otherDays: 'DD MMM, YYYY',
};

/**
 * A number in the locale's digits ("5" → "٥" for Arabic), for counts written into date texts such
 * as "5 minutes ago". Without a locale, or for one Intl can't read, the plain number.
 */
export function formatLocaleNumber(value: number, locale?: string): string {
  if (!locale) return String(value);
  try {
    return new Intl.NumberFormat(locale, { useGrouping: false }).format(value);
  } catch {
    return String(value);
  }
}

/**
 * The ASCII digits and decimal point of text the kit formatted itself ("2.50", "1:05"), in the
 * locale's digits ("٢٫٥٠", "١:٠٥" in Arabic), as iOS shows durations and sizes. In a locale that
 * writes Latin digits with a "." decimal point, the text comes back unchanged.
 */
export function localizeDigits(text: string, locale?: string): string {
  if (!locale) return text;
  const table = digitTable(locale);
  if (!table) return text;
  const { digits, decimal } = table;
  return text.replace(/[0-9]|\.(?=[0-9])/g, c => (c === '.' ? decimal : (digits[Number(c)] ?? c)));
}

/**
 * Each locale's digits and decimal point, built once: localizeDigits runs on every playback tick
 * of an audio bubble. `null` when the text stays as it is (Latin digits with a "." decimal
 * point, or a locale Intl can't read).
 */
const digitTables = new Map<string, { digits: string[]; decimal: string } | null>();

function digitTable(locale: string): { digits: string[]; decimal: string } | null {
  const cached = digitTables.get(locale);
  if (cached !== undefined) return cached;
  let table: { digits: string[]; decimal: string } | null;
  try {
    const format = new Intl.NumberFormat(locale, { useGrouping: false });
    const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => format.format(d));
    const decimal = format.formatToParts(1.5).find(part => part.type === 'decimal')?.value ?? '.';
    table = digits.join('') === '0123456789' && decimal === '.' ? null : { digits, decimal };
  } catch {
    table = null;
  }
  digitTables.set(locale, table);
  return table;
}

/** The full-screen viewer's date style: month name, no seconds, like the kit's other dates. */
const LOCALE_DATE_TIME_FORMAT: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
};

/**
 * A Unix timestamp (seconds) as a date and time with the month's name, in the locale's own
 * format and digits ("Nov 18, 2026, 2:12 PM" in en-US, "١٨ نوفمبر ٢٠٢٦، ٢:١٢ م" in Arabic),
 * in the kit's locale and timezone. Without a locale, or with one Intl can't read, the
 * browser's.
 */
export function formatLocaleDateTime(timestamp: number, options?: FormatDateOptions): string {
  const date = new Date(timestamp * 1000);
  const format = options?.timezone
    ? { ...LOCALE_DATE_TIME_FORMAT, timeZone: options.timezone }
    : LOCALE_DATE_TIME_FORMAT;
  try {
    return date.toLocaleString(options?.locale, format);
  } catch {
    try {
      return date.toLocaleString(undefined, format);
    } catch {
      return date.toLocaleString(undefined, LOCALE_DATE_TIME_FORMAT);
    }
  }
}

/**
 * Formats a Unix timestamp (seconds) using a CometChatDateFormatConfig.
 *
 * Determines the temporal bucket (today, yesterday, lastWeek, otherDays, relativeTime)
 * and applies the corresponding format pattern.
 */
export function formatDateWithConfig(
  timestamp: number,
  config: CometChatDateFormatConfig,
  options?: FormatDateOptions
): string {
  const mergedConfig = { ...DEFAULT_FORMAT_CONFIG, ...config };
  const date = new Date(timestamp * 1000);
  const now = new Date();

  const timezone = options?.timezone;
  const locale = options?.locale;

  // When timezone is provided, we need to compare dates in that timezone
  const dateInTz = timezone ? getDatePartsInTimezone(date, timezone) : getLocalDateParts(date);
  const nowInTz = timezone ? getDatePartsInTimezone(now, timezone) : getLocalDateParts(now);

  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  const diffInHours = Math.floor(diffInMinutes / 60);

  // Relative time handling
  if (mergedConfig.relativeTime && Object.keys(mergedConfig.relativeTime).length > 0) {
    if (diffInSeconds >= 0 && diffInSeconds < 60) {
      if (mergedConfig.relativeTime.minute) {
        return mergedConfig.relativeTime.minute.includes('%d')
          ? mergedConfig.relativeTime.minute.replace('%d', formatLocaleNumber(1, locale))
          : mergedConfig.relativeTime.minute;
      }
      if (mergedConfig.today) {
        return formatDateFromPattern(date, mergedConfig.today, { timezone, locale });
      }
    }
    if (diffInMinutes >= 1 && diffInMinutes < 60) {
      if (mergedConfig.relativeTime.minutes) {
        return mergedConfig.relativeTime.minutes.includes('%d')
          ? mergedConfig.relativeTime.minutes.replace(
              '%d',
              formatLocaleNumber(diffInMinutes, locale)
            )
          : mergedConfig.relativeTime.minutes;
      }
      if (mergedConfig.today) {
        return formatDateFromPattern(date, mergedConfig.today, { timezone, locale });
      }
    }
    if (diffInHours >= 1 && diffInHours < 24) {
      if (diffInHours === 1 && mergedConfig.relativeTime.hour) {
        return mergedConfig.relativeTime.hour.replace('%d', formatLocaleNumber(1, locale));
      }
      if (mergedConfig.relativeTime.hours) {
        return mergedConfig.relativeTime.hours.replace(
          '%d',
          formatLocaleNumber(diffInHours, locale)
        );
      }
    }
  }

  // Temporal bucket matching (using timezone-aware date parts)
  if (isSameDay(dateInTz, nowInTz) && mergedConfig.today) {
    return formatDateFromPattern(date, mergedConfig.today, { timezone, locale });
  }
  if (isYesterday(dateInTz, nowInTz) && mergedConfig.yesterday) {
    return formatDateFromPattern(date, mergedConfig.yesterday, { timezone, locale });
  }
  const diffInDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffInDays <= 7 && mergedConfig.lastWeek) {
    return formatDateFromPattern(date, mergedConfig.lastWeek, { timezone, locale });
  }
  return formatDateFromPattern(date, mergedConfig.otherDays ?? 'DD/MM/YYYY', { timezone, locale });
}

// --- Date part helpers for timezone-aware comparisons ---

interface DateParts {
  year: number;
  month: number;
  day: number;
}

/** Extract year/month/day from a Date in a specific IANA timezone. */
function getDatePartsInTimezone(date: Date, timezone: string): DateParts {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    });
    const parts = formatter.formatToParts(date);
    let year = 0,
      month = 0,
      day = 0;
    for (const part of parts) {
      if (part.type === 'year') year = parseInt(part.value, 10);
      if (part.type === 'month') month = parseInt(part.value, 10);
      if (part.type === 'day') day = parseInt(part.value, 10);
    }
    return { year, month, day };
  } catch {
    return getLocalDateParts(date);
  }
}

/** Extract year/month/day from a Date in local timezone. */
function getLocalDateParts(date: Date): DateParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

/** Checks if two date-parts represent the same calendar day. */
export function isSameDay(a: DateParts, b: DateParts): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/** Checks if `date` is the calendar day before `reference`. */
export function isYesterday(date: DateParts, reference: DateParts): boolean {
  // Create a Date from reference parts, subtract one day, compare
  const refDate = new Date(reference.year, reference.month - 1, reference.day);
  refDate.setDate(refDate.getDate() - 1);
  const yesterday: DateParts = {
    year: refDate.getFullYear(),
    month: refDate.getMonth() + 1,
    day: refDate.getDate(),
  };
  return isSameDay(date, yesterday);
}

// --- Pattern formatting ---

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const LONG_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MIN_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface DateTokens {
  DD: string;
  D: string;
  MM: string;
  M: string;
  MMM: string;
  MMMM: string;
  YYYY: string;
  YY: string;
  hh: string;
  h: string;
  mm: string;
  m: string;
  A: string;
  a: string;
  dddd: string;
  ddd: string;
  dd: string;
}

/**
 * Marks text as literal in a date pattern, so a localized word isn't read as tokens: Turkish
 * "Dün" (yesterday) would otherwise show as "30ün", its "D" taken for the day of the month.
 */
export function dateLiteral(text: string): string {
  return `[${text}]`;
}

/** Arabic-script languages (Arabic, Persian, Urdu, Pashto, Sorani Kurdish, ...) write the Arabic comma, U+060C. */
const ARABIC_COMMA = '\u060C';

/**
 * The comma the locale writes: a pattern's "," (as in 'DD MMM, YYYY') is punctuation in the
 * user's language, so Arabic-script locales get U+060C rather than a Latin comma.
 */
function localeComma(locale: string): string {
  try {
    return new Intl.Locale(locale).maximize().script === 'Arab' ? ARABIC_COMMA : ',';
  } catch {
    return ',';
  }
}

/**
 * A two-digit date part without its leading zero, in the locale's own digits: "05" → "5", and
 * "٠٥" → "٥" for Arabic, "۰۵" → "۵" for Persian, where parseInt would give NaN.
 */
function withoutLeadingZero(value: string): string {
  return value.replace(/^[0\u0660\u06F0\u0966\u09E6\u0E50](?=.)/u, '');
}

/**
 * Formats a Date using a pattern string with optional timezone and locale support.
 *
 * Supported tokens: DD, D, MMMM, MMM, MM, M, YYYY, YY, hh, h, mm, m, A (AM/PM),
 * a (am/pm), dddd, ddd, dd. Text in [brackets] is literal and loses its brackets; other text
 * without a matching token passes through unchanged.
 */
export function formatDateFromPattern(
  date: Date,
  format: string,
  options?: FormatDateOptions
): string {
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
  const locale = options?.locale || 'en-US';
  const comma = localeComma(locale);
  // Set the [literal] parts aside, so nothing in them is read as a token, and put them back last.
  // The pattern's own commas are written in the locale's script.
  const literals: string[] = [];
  const pattern = format
    .replace(/\[(.*?)\]/g, (_match, text: string) => {
      literals.push(text);
      return `${String(literals.length - 1)}`;
    })
    .replace(/,/g, comma);
  const withLiterals = (text: string) =>
    text.replace(/(\d+)/g, (_match, index: string) => literals[Number(index)] ?? '');

  const hasUpperA = /\bA\b/.test(pattern);
  const hasLowerA = /\ba\b/.test(pattern);
  const intlOptions: Intl.DateTimeFormatOptions = {
    day: pattern.includes('D') ? '2-digit' : undefined,
    month:
      pattern.includes('MMMM') ||
      pattern.includes('MMM') ||
      pattern.includes('MM') ||
      pattern.includes('M')
        ? '2-digit'
        : undefined,
    year: pattern.includes('YYYY') ? 'numeric' : pattern.includes('YY') ? '2-digit' : undefined,
    hour: pattern.includes('hh') ? '2-digit' : pattern.includes('h') ? 'numeric' : undefined,
    minute: pattern.includes('mm') ? '2-digit' : pattern.includes('m') ? 'numeric' : undefined,
    hour12: hasUpperA || hasLowerA,
    weekday: pattern.includes('dddd')
      ? 'long'
      : pattern.includes('ddd') || pattern.includes('dd')
        ? 'short'
        : undefined,
  };

  // Apply timezone if provided
  if (options?.timezone) {
    intlOptions.timeZone = options.timezone;
  }

  // If no Intl tokens are needed (e.g., format is just "Yesterday"), return as-is
  const hasTokens = Object.values(intlOptions).some(v => v !== undefined && v !== false);
  if (!hasTokens) {
    return withLiterals(pattern);
  }

  try {
    const formatter = new Intl.DateTimeFormat(locale, intlOptions);
    const parts = formatter.formatToParts(date);

    // Determine day index in the target timezone
    const dayIndex = options?.timezone
      ? getDayOfWeekInTimezone(date, options.timezone)
      : date.getDay();

    const r: DateTokens = {
      DD: '',
      D: '',
      MM: '',
      M: '',
      MMM: '',
      MMMM: '',
      YYYY: '',
      YY: '',
      hh: '',
      h: '',
      mm: '',
      m: '',
      A: '',
      a: '',
      dddd: '',
      ddd: '',
      dd: '',
    };

    for (const part of parts) {
      switch (part.type) {
        case 'day':
          r.DD = part.value;
          r.D = withoutLeadingZero(part.value);
          break;
        case 'month': {
          const monthIndex = parseInt(part.value, 10) - 1;
          r.MM = part.value;
          r.M = withoutLeadingZero(part.value);
          // Use Intl for localized month names instead of hardcoded English
          r.MMM =
            getLocalizedMonthName(date, 'short', locale, options?.timezone) ??
            SHORT_MONTHS[monthIndex] ??
            part.value;
          r.MMMM =
            getLocalizedMonthName(date, 'long', locale, options?.timezone) ??
            LONG_MONTHS[monthIndex] ??
            part.value;
          break;
        }
        case 'year':
          r.YYYY = part.value;
          r.YY = part.value.slice(-2);
          break;
        case 'hour':
          r.hh = part.value;
          r.h = withoutLeadingZero(part.value);
          break;
        case 'minute':
          r.mm = part.value;
          r.m = withoutLeadingZero(part.value);
          break;
        case 'dayPeriod':
          r.A = part.value;
          r.a = part.value.toLowerCase();
          break;
        case 'weekday':
          // Use Intl-provided value directly for locale-aware weekday names
          r.dddd =
            getLocalizedWeekdayName(date, 'long', locale, options?.timezone) ??
            LONG_WEEKDAYS[dayIndex] ??
            part.value;
          r.ddd =
            getLocalizedWeekdayName(date, 'short', locale, options?.timezone) ??
            SHORT_WEEKDAYS[dayIndex] ??
            part.value;
          r.dd =
            getLocalizedWeekdayName(date, 'narrow', locale, options?.timezone) ??
            MIN_WEEKDAYS[dayIndex] ??
            part.value;
          break;
      }
    }

    const formatted = pattern
      .replace(/\bDD\b/g, r.DD)
      .replace(/\bD\b/g, r.D)
      .replace(/\bMMMM\b/g, r.MMMM)
      .replace(/\bMMM\b/g, r.MMM)
      .replace(/\bMM\b/g, r.MM)
      .replace(/\bM\b/g, r.M)
      .replace(/\bYYYY\b/g, r.YYYY)
      .replace(/\bYY\b/g, r.YY)
      .replace(/\bhh\b/g, r.hh)
      .replace(/\bh\b/g, r.h)
      .replace(/\bmm\b/g, r.mm)
      .replace(/\bm\b/g, r.m)
      .replace(/\bdddd\b/g, r.dddd)
      .replace(/\bddd\b/g, r.ddd)
      .replace(/\bdd\b/g, r.dd)
      .replace(/\sA\s/g, ` ${r.A || 'A'} `)
      .replace(/^A\s/g, `${r.A || 'A'} `)
      .replace(/\sA$/, ` ${r.A || 'A'}`)
      .replace(/^A$/, r.A || 'A')
      .replace(/\sa\s/g, ` ${r.a || 'a'} `)
      .replace(/^a\s/g, `${r.a || 'a'} `)
      .replace(/\sa$/, ` ${r.a || 'a'}`)
      .replace(/^a$/, r.a || 'a');
    return withLiterals(formatted);
  } catch {
    return date.toLocaleDateString();
  }
}

/** Get the day of week (0=Sunday) for a date in a specific timezone. */
function getDayOfWeekInTimezone(date: Date, timezone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'short',
    });
    const weekday = formatter.format(date);
    const index = SHORT_WEEKDAYS.indexOf(weekday);
    return index >= 0 ? index : date.getDay();
  } catch {
    return date.getDay();
  }
}

/** Get localized weekday name using Intl.DateTimeFormat. */
function getLocalizedWeekdayName(
  date: Date,
  style: 'long' | 'short' | 'narrow',
  locale: string,
  timezone?: string
): string | undefined {
  try {
    const opts: Intl.DateTimeFormatOptions = { weekday: style };
    if (timezone) opts.timeZone = timezone;
    return new Intl.DateTimeFormat(locale, opts).format(date);
  } catch {
    return undefined;
  }
}

/** Get localized month name using Intl.DateTimeFormat. */
function getLocalizedMonthName(
  date: Date,
  style: 'long' | 'short',
  locale: string,
  timezone?: string
): string | undefined {
  try {
    const opts: Intl.DateTimeFormatOptions = { month: style };
    if (timezone) opts.timeZone = timezone;
    return new Intl.DateTimeFormat(locale, opts).format(date);
  } catch {
    return undefined;
  }
}

/**
 * Generates a human-readable full date/time string for screen readers.
 */
export function formatFullDateLabel(date: Date, options?: FormatDateOptions): string {
  try {
    const intlOptions: Intl.DateTimeFormatOptions = {
      dateStyle: 'long',
      timeStyle: 'short',
    };
    if (options?.timezone) {
      intlOptions.timeZone = options.timezone;
    }
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
    return new Intl.DateTimeFormat(options?.locale || 'en-US', intlOptions).format(date);
  } catch {
    return date.toLocaleString();
  }
}
