import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import Payment from '../app/(tabs)/booking/payment';
import Summary from '../app/(tabs)/booking/summary';
import Waiting from '../app/(tabs)/booking/waiting';
import Results from '../app/(tabs)/search/results';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { routeService } from '@/features/passenger-booking/services/routeService';
import type { PickupLocationDTO, RouteDTO, StopDTO } from '@/features/passenger-booking/dtos/bookingDtos';
import { addDays, ethiopiaDate, ethiopiaMs } from '@/lib/ethiopiaTime';
import { booking, open } from './helpers';
import { setParams, steps } from './router';
import { dropped, reply, server } from './server';

const ROUTES = [
    { id: 'r1', originCity: 'Adama', destinationCity: 'Addis Ababa (Jemo)' },
    { id: 'r2', originCity: 'Adama', destinationCity: 'Addis Ababa (Megenagna)' },
    { id: 'r3', originCity: 'Bishoftu', destinationCity: 'Addis Ababa (Goro)' },
];
const PASSENGER = { fullName: 'Abebe K', phone: '0911223344', nextOfKinName: 'Sara', nextOfKinPhone: '0911223344' };

function flow(state: object): void {
    act(() => {
        useBookingFlowStore.setState({
            origin: 'Adama', destination: 'Addis Ababa', selectedRoute: null,
            selectedTrip: { id: 't', routeId: 'r1', fare: 700 }, selectedPickup: { id: 'p1', name: 'Gate' },
            selectedDropoff: { id: 'end', name: 'Jemo', isDropoff: true }, selectedSeats: [1],
            passengerDetails: [PASSENGER], pendingBooking: null, ...state,
        } as never);
    });
}

beforeEach(() => {
    server.on('GET /routes', ROUTES);
    server.on('GET /routes/*', { ...ROUTES[0], stops: [{ id: 'end', name: 'Jemo', sequenceOrder: 2, isDropoff: true }] });
    server.on('GET /routes/*/pickup-locations', [{ id: 'p1', name: 'Gate', sequenceOrder: 1, lat: 9, lng: 38 }]);
    server.on('GET /bookings/*', ({ path }) => booking(path.split('/')[2]!, 'Confirmed'));
});

describe('price and points', () => {
    let sent: Record<string, unknown>[];
    beforeEach(() => {
        sent = [];
        server.on('GET /rewards/balance', { pointsBalance: 480, etbEquivalent: 48, minRedemptionPoints: 100 });
        server.on('POST /bookings', ({ body }) => { sent.push(body); return booking('NEW', 'Pending'); });
    });

    test.each([['all points', 700, '652', 480], ['no more points than the fare is worth', 30, '0', 300]])(
        'uses %s', async (_, fare, pay, points) => {
            flow({ selectedTrip: { id: 't', routeId: 'r1', fare } });
            open(<Summary />);
            fireEvent.press(await screen.findByText(/^Apply rewards/));
            fireEvent.press(await screen.findByText(new RegExp(`pay.*\\b${pay}\\b`, 'i')));
            await waitFor(() => expect(sent[0]?.pointsToRedeem).toBe(points));
        });
});

describe('payment', () => {
    const keys: string[] = [];
    beforeEach(() => {
        keys.length = 0;
    });
    const answerWith = (result: unknown) => server.on('POST /payments/initiate', ({ headers }) => {
        keys.push(headers['idempotency-key'] ?? '');
        return result;
    });
    async function payTwice(first: unknown): Promise<void> {
        flow({ pendingBooking: { id: 'C', status: 'Pending', seatNumbers: [1], totalFare: 100 } });
        open(<Payment />);
        fireEvent.press(await screen.findByText(/telebirr/i));
        answerWith(first);
        fireEvent.press(screen.getByText(/^Pay ETB/));
        await waitFor(() => expect(keys).toHaveLength(1));
        await waitFor(() => expect(screen.getByText(/^Pay ETB/)).toBeTruthy());
        answerWith({ transactionId: 'x' });
        fireEvent.press(screen.getByText(/^Pay ETB/));
        await waitFor(() => expect(keys).toHaveLength(2));
    }

    test('a lost connection repeats the same payment, so nobody pays twice', async () => {
        await payTwice(dropped);
        expect(keys[0]).toBe(keys[1]);
    });

    test('after a declined payment the next try is a new payment', async () => {
        await payTwice(reply(400, { code: 'Payment.ProviderError' }));
        expect(keys[0]).not.toBe(keys[1]);
    });

    test('a second booking in a row also reaches its ticket', async () => {
        server.on('POST /payments/verify', { status: 'Success' });
        for (const id of ['B1', 'B2']) {
            flow({ pendingBooking: { id, status: 'Pending', seatNumbers: [1] } });
            act(() => setParams({ transactionId: `tx${id}`, bookingId: id, attempt: id }));
            if (id === 'B1') open(<Waiting />);
            const before = steps.length;
            await waitFor(() => expect(steps.length).toBeGreaterThan(before));
            expect(steps.at(-1)?.to).toBe('/(tabs)/booking/confirmation');
        }
    });
});

describe('search', () => {
    const tomorrow = addDays(ethiopiaDate(), 1);
    const trip = (routeId: string, time: string) => ({
        id: `${routeId}-${time}`, routeId, status: 'Scheduled', passengerFareEtb: 700, seatsAvailable: 9, seatsTotal: 12,
        departureTime: new Date(ethiopiaMs(tomorrow, time)).toISOString(),
        arrivalEstimate: new Date(ethiopiaMs(tomorrow, time) + 3_600_000).toISOString(),
    });

    test('covers every terminal between the two cities, and no other', async () => {
        server.on('GET /trips', ({ query }) => [trip(query.routeId!, '16:00')]);
        flow({ date: tomorrow, time: '06:00' });
        open(<Results />);
        expect(await screen.findByText(/Addis Ababa \(Jemo\)/)).toBeTruthy();
        expect(screen.getByText(/Addis Ababa \(Megenagna\)/)).toBeTruthy();
        expect(screen.queryByText(/Goro/)).toBeNull();
    });

    test('trips before the chosen time stay visible, below the others', async () => {
        server.on('GET /trips', ({ query }) => (query.routeId === 'r1' ? [trip('r1', '08:00'), trip('r1', '16:00')] : []));
        flow({ date: tomorrow, time: '14:00' });
        open(<Results />);
        const times = (await screen.findAllByText(/^(8:00 AM|4:00 PM)$/)).map((n) => n.props.children);
        expect(times).toEqual(['4:00 PM', '8:00 AM']);
    });
});

test('every boarding point of a route can be booked', () => {
    const pickups = [1, 2, 3].map((n) => ({ id: `p${n}`, name: '', lat: 0, lng: 0, sequenceOrder: n }) as PickupLocationDTO);
    const terminal = { id: 'end', name: '', lat: 0, lng: 0, sequenceOrder: 2, isPickup: false, isDropoff: true } as StopDTO;
    const stops = routeService.buildStops({ stops: [terminal] } as RouteDTO, pickups);
    expect(pickups.map((p) => routeService.isDownstream(p, terminal, stops))).toEqual([true, true, true]);
    expect(stops.at(-1)?.id).toBe('end');
});
