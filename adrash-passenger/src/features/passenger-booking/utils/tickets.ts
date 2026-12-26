import type { BookingDTO, PassengerDetailDTO } from '../dtos/bookingDtos';

const HOUR = 3_600_000;

/** Never paid, and the bus has left: it can't be paid for any more. */
export function isMissed(booking: BookingDTO, now = Date.now()): boolean {
    return booking.status === 'Pending' && Date.parse(booking.trip?.departureTime ?? '') <= now;
}

/** Paid bookings: these have a ticket. */
export function hasTicket(booking: BookingDTO): boolean {
    return ['Confirmed', 'CheckedIn', 'Completed'].includes(booking.status);
}

/**
 * The QR code for one passenger: their own if the server sent one, otherwise
 * the booking's. Both are signed by the server. Never build one from the
 * booking reference: it is printed on the ticket, so anyone could forge it.
 */
export function ticketQr(
    booking: BookingDTO | null | undefined,
    passenger?: PassengerDetailDTO,
): { qr: string | null; shared: boolean } {
    if (!booking || !hasTicket(booking)) return { qr: null, shared: false };
    if (passenger?.qrCode) return { qr: passenger.qrCode, shared: false };
    const qr = booking.qrCode ?? null;
    return { qr, shared: qr !== null && (booking.passengerDetails?.length ?? 1) > 1 };
}

/**
 * Passengers mostly need the bus's position before boarding, so tracking opens
 * an hour before departure (drivers may start 30 minutes early).
 */
export function canTrack(booking: BookingDTO, now = Date.now()): boolean {
    if (booking.status === 'CheckedIn') return true;
    if (booking.status !== 'Confirmed') return false;
    const departure = Date.parse(booking.trip?.departureTime ?? '');
    return now >= departure - HOUR && now <= departure + 24 * HOUR;
}
