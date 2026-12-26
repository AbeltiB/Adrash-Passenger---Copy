import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';

/** Infinity: no clean-up timers that keep the test run alive. */
export const emptyClient = () => new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
});

/** Renders a screen the way the app does. Without a client it starts with no data. */
export function open(screen: ReactElement, client: QueryClient = emptyClient()) {
    return render(<QueryClientProvider client={client}>{screen}</QueryClientProvider>);
}

/** Starts from a signed-in passenger with nothing saved from an earlier test. */
export async function signIn({ access = 'GOOD', expiresIn = 900_000 } = {}): Promise<void> {
    useAuthStore.getState().logout();
    useBookingFlowStore.getState().resetFlow();
    await SecureStore.setItemAsync('adrash_at', access);
    await SecureStore.setItemAsync('adrash_rt', 'R1');
    await SecureStore.setItemAsync('adrash_exp', String(Date.now() + expiresIn));
    useAuthStore.setState({ isAuthenticated: true, hasAcceptedAgreement: true, agreementVersion: '1' });
}

export const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** A booking as the API sends it. */
export function booking(id: string, status: string, more: object = {}) {
    return {
        id, status, bookingRef: `REF-${id}`, tripId: 't', routeId: 'r1', seatNumbers: [1], totalFareEtb: 700,
        originCity: 'Adama', destinationCity: 'Hawassa', pickupLocationName: 'Main gate',
        createdAt: '2026-01-01T00:00:00Z', departureTime: inHours(5), passengerDetails: [{ fullName: 'Abebe' }],
        ...more,
    };
}

/** Answers for GET /bookings, which asks for one status at a time. */
export const byStatus = (list: { status: string }[]) =>
    ({ query }: { query: Record<string, string> }) => list.filter((b) => b.status === query.status);
