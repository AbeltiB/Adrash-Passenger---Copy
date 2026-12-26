// Right-to-left layout for Arabic. The layout follows the app's language, not
// the phone's. React Native mirrors rows, margins and text alignment by itself,
// but only from the next start of the app, so a change of direction restarts it.

import { I18nManager } from 'react-native';
import { reloadAppAsync } from 'expo';
import { MMKVKeys } from '../constants/mmkvKeys';
import { readString, writeString } from './storage';

/** Arrow characters are not mirrored by React Native. */
export const ARROWS = I18nManager.isRTL
    ? { back: '→', next: '←', chevron: '‹' }
    : { back: '←', next: '→', chevron: '›' };

/** For numbers that read left to right in every language (phone, code, keypad). */
export const LTR = { direction: 'ltr' } as const;

export function isRtlLanguage(lang: string | null | undefined): boolean {
    return (lang ?? '').split('-')[0] === 'ar';
}

/**
 * Sets the direction for a language. Restarts the app and returns true when the
 * running layout has the other direction. Restarts once per change at most: if
 * the phone refuses the change, the app must not restart forever.
 */
export function applyDirection(lang: string | null | undefined): boolean {
    const rtl = isRtlLanguage(lang);
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);

    const wanted = rtl ? 'rtl' : 'ltr';
    if (I18nManager.isRTL === rtl) {
        writeString(MMKVKeys.DIRECTION_RESTART, '');
        return false;
    }
    if (readString(MMKVKeys.DIRECTION_RESTART) === wanted) return false;
    writeString(MMKVKeys.DIRECTION_RESTART, wanted);
    void reloadAppAsync('Layout direction changed');
    return true;
}
