// Tickets kept on the phone, so they open without internet (e.g. at the bus
// station). Only bookings that can still be boarded are kept. Cleared on logout.

import { getStorage } from '@/lib/storage';
import type { BookingDTO, BookingStatusDTO } from '@/features/passenger-booking/dtos/bookingDtos';

const KEY = 'tickets';
const store = getStorage('tickets');
const KEPT: BookingStatusDTO[] = ['Confirmed', 'CheckedIn'];

type Saved = Record<string, BookingDTO>;

function read(): Saved {
    try {
        return JSON.parse(store.getString(KEY) ?? '{}') as Saved;
    } catch {
        return {};
    }
}

function write(saved: Saved): void {
    store.set(KEY, JSON.stringify(saved));
}

export const ticketStore = {
    get(id: string): BookingDTO | undefined {
        return read()[id];
    },

    list(status: BookingStatusDTO): BookingDTO[] {
        if (!KEPT.includes(status)) return [];
        return Object.values(read())
            .filter((b) => b.status === status)
            .sort((a, b) => Date.parse(a.trip?.departureTime ?? '') - Date.parse(b.trip?.departureTime ?? ''));
    },

    /** Saves a full booking, or drops it once it can't be boarded any more. */
    save(booking: BookingDTO): void {
        const saved = read();
        if (KEPT.includes(booking.status)) saved[booking.id] = booking;
        else if (saved[booking.id]) delete saved[booking.id];
        else return;
        write(saved);
    },

    /**
     * Updates from a list response. List items can hold less than the full
     * booking, so they never replace a saved one with the same status.
     * `complete`: these are all bookings with this status, so others are gone.
     */
    sync(status: BookingStatusDTO, items: BookingDTO[], complete: boolean): void {
        const saved = read();
        const ids = new Set(items.map((b) => b.id));
        for (const b of items) {
            if (!KEPT.includes(b.status)) delete saved[b.id];
            else if (saved[b.id]?.status !== b.status) saved[b.id] = b;
        }
        if (complete) {
            for (const b of Object.values(saved)) {
                if (b.status === status && !ids.has(b.id)) delete saved[b.id];
            }
        }
        write(saved);
    },

    remove(id: string): void {
        const saved = read();
        delete saved[id];
        write(saved);
    },

    clear(): void {
        store.delete(KEY);
    },
};
