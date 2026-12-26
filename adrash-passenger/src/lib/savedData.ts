// Keeps the last lists from the server on the phone, so the app opens with
// content instead of a spinner, also without internet. Saved data is only a
// first picture: it counts as out of date and is refreshed when it is shown.

import Constants from 'expo-constants';
import type { QueryKey } from '@tanstack/react-query';
import { queryClient } from './queryClient';
import { getStorage } from './storage';
import { ticketStore } from './ticketStore';

const KEY = 'queries';
const SAVE_DELAY_MS = 1_000;
const store = getStorage('saved-data');

/** Data of another release may have another shape, so it is not read. */
const version = [Constants.expoConfig?.version, Constants.expoConfig?.android?.versionCode].join('/');

interface Saved { version: string; queries: { key: QueryKey; data: unknown }[] }

/**
 * Left out on purpose: the profile (personal details), seats, trips and
 * locations (useless when old), and bookings with a ticket, which ticketStore
 * keeps more completely.
 */
function isSaved([name, second, third]: QueryKey): boolean {
    switch (name) {
        case 'routes':
        case 'rewards':
        case 'notifications': return true;
        case 'bookings':      return second !== 'Confirmed' && second !== 'CheckedIn';
        case 'booking':       return third === 'pickup';
        default:              return false;
    }
}

/** Only the first page of a long list; the rest loads when asked for. */
function firstPage(data: unknown): unknown {
    const list = data as { pages?: unknown[]; pageParams?: unknown[] };
    return Array.isArray(list.pages) && Array.isArray(list.pageParams)
        ? { pages: list.pages.slice(0, 1), pageParams: list.pageParams.slice(0, 1) }
        : data;
}

let timer: ReturnType<typeof setTimeout> | undefined;

function save(): void {
    timer = undefined;
    const queries = queryClient.getQueryCache().getAll()
        .filter((q) => isSaved(q.queryKey) && q.state.data != null)
        .map((q) => ({ key: q.queryKey, data: firstPage(q.state.data) }));
    store.set(KEY, JSON.stringify({ version, queries } satisfies Saved));
}

/** Puts the saved data back and keeps it up to date. Call once, at the start. */
export function startSavedData(): void {
    // Otherwise unused data leaves the memory after a while, and so the next save.
    for (const name of ['routes', 'rewards', 'notifications', 'bookings', 'booking']) {
        queryClient.setQueryDefaults([name], { gcTime: Infinity });
    }

    try {
        const saved = JSON.parse(store.getString(KEY) ?? 'null') as Saved | null;
        if (saved?.version === version) {
            for (const { key, data } of saved.queries) {
                queryClient.setQueryData(key, data, { updatedAt: 0 });
            }
        }
    } catch {
        store.delete(KEY);
    }

    queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'success') return;
        if (isSaved(event.query.queryKey)) timer ??= setTimeout(save, SAVE_DELAY_MS);
    });
}

/**
 * Forgets everything loaded for the current passenger, in memory and on the
 * phone. Called when a session ends and again when one starts, so the next
 * person on this phone never sees it.
 */
export function forgetPassengerData(): void {
    clearTimeout(timer);
    timer = undefined;
    store.delete(KEY);
    ticketStore.clear();
    queryClient.clear();
}
