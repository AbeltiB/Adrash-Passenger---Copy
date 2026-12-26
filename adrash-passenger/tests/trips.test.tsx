import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import Trips from '../app/(tabs)/my-trips';
import Ticket from '../app/(tabs)/trip/[id]/index';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { canTrack, ticketQr } from '@/features/passenger-booking/utils/tickets';
import type { BookingDTO } from '@/features/passenger-booking/dtos/bookingDtos';
import { booking, byStatus, inHours, open } from './helpers';
import { setParams, steps } from './router';
import { page, server } from './server';

const list = (...bookings: ReturnType<typeof booking>[]) => {
    server.on('GET /bookings', byStatus(bookings));
    server.on('GET /bookings/*', ({ path }) => bookings.find((b) => path.endsWith(b.id)) ?? {});
};
const openPast = async () => {
    open(<Trips />);
    fireEvent.press(await screen.findByRole('tab', { name: 'Past' }));
};

test('an unpaid booking can still be paid, until its bus has left', async () => {
    list(booking('NEW', 'Pending'), booking('OLD', 'Pending', { departureTime: inHours(-50) }));
    open(<Trips />);
    fireEvent.press(await screen.findByText(/complete payment/i));
    await waitFor(() => expect(steps.at(-1)?.to).toBe('/(tabs)/booking/payment'));
    expect(useBookingFlowStore.getState().pendingBooking?.id).toBe('NEW');
    expect(screen.queryByText(/REF-OLD/)).toBeNull();

    fireEvent.press(screen.getByRole('tab', { name: 'Past' }));
    expect(await screen.findByText(/REF-OLD/)).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    expect(screen.queryByText(/complete payment/i)).toBeNull();
});

test('past trips of every kind are listed, newest first', async () => {
    list(booking('A', 'Completed', { departureTime: inHours(-90) }), booking('B', 'Cancelled', { departureTime: inHours(-10) }),
        booking('C', 'NoShow', { departureTime: inHours(-50) }));
    await openPast();
    await screen.findByText(/REF-A/);
    expect(screen.getAllByText(/^REF-/).map((n) => n.props.children)).toEqual(['REF-B', 'REF-C', 'REF-A']);
});

test('older trips load on request', async () => {
    server.on('GET /bookings', ({ query }) => (query.status === 'Completed'
        ? page([booking(`P${query.page}`, 'Completed', { departureTime: inHours(-50) })], Number(query.page), 2)
        : []));
    await openPast();
    fireEvent.press(await screen.findByText(/load more/i));
    expect(await screen.findByText(/REF-P2/)).toBeTruthy();
    expect(screen.queryByText(/load more/i)).toBeNull();
});

test('a pickup name missing from the list comes from the full booking', async () => {
    server.on('GET /bookings', byStatus([booking('N', 'Confirmed', { pickupLocationName: null })]));
    server.on('GET /bookings/*', booking('N', 'Confirmed', { pickupLocationName: 'Koke Adebabay' }));
    open(<Trips />);
    expect(await screen.findByText('Koke Adebabay')).toBeTruthy();
});

test('a ticket opens without internet, but not for the next person', async () => {
    list(booking('T', 'Confirmed'));
    open(<Trips />);
    await screen.findByText(/REF-T/);
    await waitFor(() => expect(server.count('GET /bookings/T')).toBeGreaterThan(0));
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    screen.unmount();

    server.offline = true;
    setParams({ id: 'T' });
    open(<Ticket />);
    expect((await screen.findAllByText(/REF-T/)).length).toBeGreaterThan(0);
    screen.unmount();

    useAuthStore.getState().logout();
    open(<Ticket />);
    await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
    expect(screen.queryByText(/REF-T/)).toBeNull();
});

const of = (more: object) => ({ id: 'x', status: 'Confirmed', trip: { departureTime: inHours(0.5) }, ...more }) as BookingDTO;

test('the bus can be followed from an hour before departure', () => {
    expect(canTrack(of({}))).toBe(true);
    expect(canTrack(of({ trip: { departureTime: inHours(30) } }))).toBe(false);
    expect(canTrack(of({ status: 'Pending' }))).toBe(false);
});

test('a QR code only ever comes from the server', () => {
    expect(ticketQr(of({ qrCode: null, bookingReference: 'REF' }))).toEqual({ qr: null, shared: false });
    expect(ticketQr(of({ qrCode: 'S', passengerDetails: [{}, {}] }))).toEqual({ qr: 'S', shared: true });
    expect(ticketQr(of({ qrCode: 'S', status: 'Pending' }))).toEqual({ qr: null, shared: false });
});
