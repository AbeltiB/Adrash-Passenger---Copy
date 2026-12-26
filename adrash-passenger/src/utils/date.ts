// Dates and times as passengers see them: in their language, on Ethiopian time
// (see ethiopiaTime.ts). Amharic and Tigrinya use the Ethiopian calendar and
// clock. Every full date names its calendar.

import i18n from '../lib/i18n';
import { ethiopiaParts } from '../lib/ethiopiaTime';
import {
    calendarNames, greg24ToEthHour, greg24ToEthPeriod, greg24To12h, toEthiopian,
} from '../lib/ethiopianCalendar';

type Moment = string | number;

function dayMonth(at: Moment, lang: string) {
    const names = calendarNames(lang);
    const p = ethiopiaParts(at);
    const d = names.ethiopian ? toEthiopian(p.year, p.month, p.day) : p;
    const month = names.months[d.month - 1] ?? '';
    return { names, dow: names.days[p.dow] ?? '', month, day: d.day, year: d.year };
}

/** '13 Jul', 'ሐምሌ 6' */
export function formatShortDate(at: Moment, lang: string): string {
    const { names, month, day } = dayMonth(at, lang);
    return names.ethiopian || lang === 'om' ? `${month} ${day}` : `${day} ${month}`;
}

/** 'Mon, 13 Jul (GC)' */
export function formatDayForLang(at: Moment, lang: string): string {
    const { names, dow } = dayMonth(at, lang);
    return `${dow}${names.comma}${formatShortDate(at, lang)} (${names.tag})`;
}

/** 'Mon, 13 Jul 2026 (GC)', 'ሰኞ፣ ሐምሌ 6 2018 (ኢ.አ.)' */
export function formatDateForLang(at: Moment, lang: string): string {
    const { names, dow, year } = dayMonth(at, lang);
    return `${dow}${names.comma}${formatShortDate(at, lang)} ${year} (${names.tag})`;
}

/** 'Jul 2026 (GC)', 'ሐምሌ 2018 (ኢ.አ.)' */
export function formatMonthYear(at: Moment, lang: string): string {
    const { names, month, year } = dayMonth(at, lang);
    return `${month} ${year} (${names.tag})`;
}

/** '2:30 PM', '8:30 ቀን' */
export function formatTimeForLang(at: Moment, lang: string): string {
    const { periods, ethiopian } = calendarNames(lang);
    const { hour, minute } = ethiopiaParts(at);
    const min = String(minute).padStart(2, '0');
    return ethiopian
        ? `${greg24ToEthHour(hour)}:${min} ${periods[greg24ToEthPeriod(hour)]}`
        : `${greg24To12h(hour)}:${min} ${periods[hour < 12 ? 0 : 1]}`;
}

/** 'Mon, 13 Jul 2026 (GC) · 2:30 PM' */
export function formatDateTimeForLang(at: Moment, lang: string): string {
    return `${formatDateForLang(at, lang)} · ${formatTimeForLang(at, lang)}`;
}

/** Ethiopian calendar and clock whatever the app language: receipts show it
 *  next to the main departure time. */
export function formatEthiopianDateTime(at: Moment): string {
    return formatDateTimeForLang(at, 'am');
}

/** Runs a formatter on a value from the API: '—' if missing, as is if unreadable. */
export function safeFormat(iso: string | null | undefined, format: (iso: string) => string): string {
    if (!iso) return '—';
    try { return format(iso); } catch { return iso; }
}

/** 75 → '1h 15m' */
export function formatDuration(minutes: number): string {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    if (h === 0) return i18n.t('time.m', { m });
    return m > 0 ? i18n.t('time.hm', { h, m }) : i18n.t('time.h', { h });
}

/** 'Just now', '5m ago', 'Yesterday', then the date. */
export function timeAgo(iso: string, lang: string): string {
    const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
    if (Number.isNaN(minutes)) return '';
    if (minutes < 1)  return i18n.t('time.just_now');
    if (minutes < 60) return i18n.t('time.minutes_ago', { m: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24)   return i18n.t('time.hours_ago', { h: hours });
    const days = Math.floor(hours / 24);
    if (days === 1)   return i18n.t('time.yesterday');
    if (days < 7)     return i18n.t('time.days_ago', { d: days });
    return formatShortDate(iso, lang);
}
