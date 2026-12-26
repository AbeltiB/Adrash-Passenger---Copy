// Gregorian → Ethiopian calendar conversion, the Ethiopian clock, and the day,
// month and period names of every app language. Single source for the search
// date picker and every screen that shows a date.

import type { Language } from '../types';

export interface EthiopianDate {
    year:  number;
    month: number;
    day:   number;
}

const ETH_EPOCH = 1724221; // Julian day number of 1 Meskerem 1

function gregorianToJDN(y: number, m: number, d: number): number {
    const a = Math.floor((14 - m) / 12);
    const Y = y + 4800 - a;
    const M = m + 12 * a - 3;
    return (
        d +
        Math.floor((153 * M + 2) / 5) +
        365 * Y +
        Math.floor(Y / 4) -
        Math.floor(Y / 100) +
        Math.floor(Y / 400) -
        32045
    );
}

/** Leap years (6-day Pagume) are those where year % 4 === 3, e.g. 2015, 2019. */
export function toEthiopian(y: number, m: number, d: number): EthiopianDate {
    const days = gregorianToJDN(y, m, d) - ETH_EPOCH;
    const year = Math.floor((4 * days + 1463) / 1461);
    const dayOfYear = days - (365 * (year - 1) + Math.floor(year / 4));
    return { year, month: Math.floor(dayOfYear / 30) + 1, day: (dayOfYear % 30) + 1 };
}

// ── Ethiopian clock ────────────────────────────────────────────────────────
// The day starts at 6:00: 7:00 is "1 o'clock in the morning".
//   morning 06–11 → 12,1,2,3,4,5     daytime 12–17 → 6–11
//   evening 18–23 → 12,1,2,3,4,5     night   00–05 → 6–11

export function greg24ToEthPeriod(h: number): number {
    if (h >= 6  && h < 12) return 0;
    if (h >= 12 && h < 18) return 1;
    if (h >= 18)            return 2;
    return 3; // 0–5
}

export function greg24ToEthHour(h: number): number {
    return (h + 6) % 12 || 12;
}

export function greg24To12h(h: number): number {
    return h % 12 || 12;
}

// ── Names per language ────────────────────────────────────────────────────────

export interface CalendarNames {
    /** Dates in the Ethiopian calendar and times on the Ethiopian clock. */
    ethiopian: boolean;
    /** Always shown with a date: the same numbers mean another day in the other calendar. */
    tag:     string;
    days:    readonly string[]; // Sunday first
    months:  readonly string[];
    /** [before noon, after noon], or the four Ethiopian ones. */
    periods: readonly string[];
    comma:   string;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const NAMES: Record<Language, CalendarNames> = {
    en: {
        ethiopian: false, tag: 'GC', comma: ', ',
        days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        months: MONTHS_EN,
        periods: ['AM', 'PM'],
    },
    am: {
        ethiopian: true, tag: 'ኢ.አ.', comma: '፣ ',
        days: ['እሑድ', 'ሰኞ', 'ማክሰ', 'ረቡዕ', 'ሐሙስ', 'ዓርብ', 'ቅዳሜ'],
        months: ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜ'],
        periods: ['ጥዋት', 'ቀን', 'ምሽት', 'ሌሊት'],
    },
    ti: {
        ethiopian: true, tag: 'ኢ.አ.', comma: '፣ ',
        days: ['ሰንበት', 'ሰኑይ', 'ሰሉስ', 'ረቡዕ', 'ሓሙስ', 'ዓርቢ', 'ቀዳም'],
        months: ['መስከረም', 'ጥቅምቲ', 'ሕዳር', 'ታሕሳስ', 'ጥሪ', 'ለካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰነ', 'ሓምለ', 'ነሓሰ', 'ጳጉሜን'],
        periods: ['ንጉሆ', 'ቀትሪ', 'ምሸት', 'ለይቲ'],
    },
    om: {
        ethiopian: false, tag: 'GC', comma: ', ',
        days: ['Dil', 'Wix', 'Qib', 'Rob', 'Kam', 'Jim', 'San'],
        months: ['Amajjii', 'Guraandhala', 'Bitootessa', 'Elba', 'Caamsa', 'Waxabajjii', 'Adoolessa', 'Hagayya', 'Fuulbana', 'Onkoloolessa', 'Sadaasa', 'Muddee'],
        periods: ['ganama', 'galgala'],
    },
    so: {
        ethiopian: false, tag: 'GC', comma: ', ',
        days: ['Axd', 'Isn', 'Tal', 'Arb', 'Kha', 'Jim', 'Sab'],
        months: ['Jan', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Lul', 'Ogs', 'Seb', 'Okt', 'Nof', 'Dis'],
        periods: ['GH', 'GD'],
    },
    ar: {
        ethiopian: false, tag: 'م', comma: '، ',
        days: ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
        months: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
        periods: ['ص', 'م'],
    },
};

export function calendarNames(lang: string | undefined): CalendarNames {
    return NAMES[(lang ?? '').split('-')[0] as Language] ?? NAMES.en;
}
