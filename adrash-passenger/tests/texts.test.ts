import { I18nManager } from 'react-native';
import { reloadAppAsync } from 'expo';
import en from '../assets/locales/en.json';
import am from '../assets/locales/am.json';
import om from '../assets/locales/om.json';
import so from '../assets/locales/so.json';
import ti from '../assets/locales/ti.json';
import ar from '../assets/locales/ar.json';
import { addDays, ethiopiaDate, ethiopiaMs, ethiopiaTime } from '@/lib/ethiopiaTime';
import { toEthiopian } from '@/lib/ethiopianCalendar';
import { applyDirection } from '@/lib/rtl';

jest.mock('expo', () => ({ ...jest.requireActual('expo'), reloadAppAsync: jest.fn(async () => undefined) }));

/** 'home.title' -> the {{values}} its text needs. */
function texts(tree: object, path = ''): Record<string, string[]> {
    return Object.assign({}, ...Object.entries(tree).map(([key, value]) => (typeof value === 'string'
        ? { [path + key]: [...new Set(value.match(/{{\w+}}/g) ?? [])].sort() }
        : texts(value as object, `${path}${key}.`))));
}

test.each(Object.entries({ am, om, so, ti, ar }))('%s has every text of the app, with the same values in it', (_, language) => {
    expect(texts(language)).toEqual(texts(en));
});

test('dates and times are Ethiopian, whatever the phone is set to', () => {
    const at = Date.parse('2026-12-30T21:30:00Z');
    expect([ethiopiaDate(at), ethiopiaTime(at)]).toEqual(['2026-12-31', '00:30']);
    expect(ethiopiaMs('2026-12-31', '00:30')).toBe(at);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
});

test('the Ethiopian calendar, also around its new year', () => {
    expect(['2026-09-10', '2026-09-11', '2027-09-11', '2027-09-12'].map((d) => {
        const { year, month, day } = toEthiopian(...d.split('-').map(Number) as [number, number, number]);
        return [year, month, day];
    })).toEqual([[2018, 13, 5], [2019, 1, 1], [2019, 13, 6], [2020, 1, 1]]);
});

test('changing to Arabic restarts the app once, never again and again', () => {
    expect(I18nManager.isRTL).toBe(false);
    expect([applyDirection('ar'), applyDirection('ar')]).toEqual([true, false]);
    expect(reloadAppAsync).toHaveBeenCalledTimes(1);
});
