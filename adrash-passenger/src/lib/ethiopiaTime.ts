// Ethiopia's clock, whatever time zone the phone is set to. Departures happen
// on Ethiopian time, so a passenger travelling from abroad must see that, not
// their phone's zone. Ethiopia is UTC+3 all year, with no daylight saving.

const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS    = 24 * 60 * 60 * 1000;

export interface EthiopiaParts {
    year: number;
    month: number; // 1-12
    day: number;
    hour: number;  // 0-23
    minute: number;
    dow: number;   // 0 = Sunday
}

const pad = (n: number) => String(n).padStart(2, '0');

export function ethiopiaParts(at: string | number): EthiopiaParts {
    const d = new Date(new Date(at).getTime() + OFFSET_MS);
    if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid date: ${at}`);
    return {
        year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
        hour: d.getUTCHours(), minute: d.getUTCMinutes(), dow: d.getUTCDay(),
    };
}

/** Today's (or another moment's) date in Ethiopia: 'YYYY-MM-DD'. */
export function ethiopiaDate(at: number = Date.now()): string {
    const p = ethiopiaParts(at);
    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** The time in Ethiopia: 'HH:MM'. */
export function ethiopiaTime(at: number = Date.now()): string {
    const p = ethiopiaParts(at);
    return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** The moment an Ethiopian date and time stand for, in ms. */
export function ethiopiaMs(date: string, time = '00:00'): number {
    return Date.parse(`${date}T${time}:00+03:00`);
}

export function addDays(date: string, days: number): string {
    return ethiopiaDate(ethiopiaMs(date) + days * DAY_MS);
}

export function isDateString(v: unknown): v is string {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(ethiopiaMs(v));
}
