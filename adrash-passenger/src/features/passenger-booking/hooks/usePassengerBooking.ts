import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type {
    BookingDTO,
    BookingStatusDTO,
    CreateBookingDTO,
    CreateReviewDTO,
    InitiatePaymentDTO,
} from '../dtos/bookingDtos';
import { bookingRepository } from '../repositories/bookingRepository';
import { tripRepository, type TripFilters } from '../repositories/tripRepository';
import { getAllPages, nextPage } from '../services/apiEnvelope';
import { ticketStore } from '@/lib/ticketStore';
import { routeService } from '../services/routeService';
import { paymentService } from '../services/paymentService';

// ─── Query keys ──────────────────────────────────────────────────────────────

export const bookingKeys = {
    routes:       ['routes'] as const,
    routeBundle:  (id: string) => ['routes', id, 'bundle'] as const,
    trips:        (ids: string[], f: TripFilters) => ['trips', ids, f] as const,
    trip:         (id: string) => ['trip', id] as const,
    seats:        (id: string) => ['trip', id, 'seats'] as const,
    bookings:     (s: BookingStatusDTO) => ['bookings', s] as const,
    booking:      (id: string) => ['booking', id] as const,
    pickup:       (id: string) => ['booking', id, 'pickup'] as const,
    cancelInfo:   (id: string) => ['booking', id, 'cancelInfo'] as const,
    location:     (id: string) => ['trip', id, 'location'] as const,
};

// ─── Routes ───────────────────────────────────────────────────────────────────

export function useRoutes() {
    return useQuery({
        queryKey: bookingKeys.routes,
        queryFn:  ({ signal }) => routeService.listRoutes(signal),
    });
}

export function useRouteBundle(routeId?: string) {
    return useQuery({
        queryKey: bookingKeys.routeBundle(routeId ?? ''),
        queryFn:  ({ signal }) => routeService.getRouteBundle(routeId!, signal),
        enabled:  Boolean(routeId),
    });
}

// ─── Trips ────────────────────────────────────────────────────────────────────

/** All trips on the given routes. A city can have several terminals, each its own route. */
export function useTrips(routeIds: string[], filters: TripFilters, enabled = true) {
    return useQuery({
        queryKey: bookingKeys.trips(routeIds, filters),
        queryFn:  async ({ signal }) => {
            const perRoute = await Promise.all(routeIds.map((routeId) => getAllPages((page) =>
                tripRepository.list({ ...filters, routeId, page, pageSize: 20 }, signal))));
            return perRoute.flat();
        },
        enabled,
    });
}

export function useTrip(tripId?: string) {
    return useQuery({
        queryKey: bookingKeys.trip(tripId ?? ''),
        queryFn:  ({ signal }) => tripRepository.detail(tripId!, signal),
        enabled:  Boolean(tripId),
    });
}

export function useSeats(tripId?: string) {
    return useQuery({
        queryKey:       bookingKeys.seats(tripId ?? ''),
        queryFn:        ({ signal }) => tripRepository.seats(tripId!, signal),
        enabled:        Boolean(tripId),
        refetchInterval: 30_000,
    });
}

/** Booking spends points and cancelling returns them, so refresh both. */
function refreshBookingsAndPoints(qc: QueryClient): void {
    void qc.invalidateQueries({ queryKey: ['bookings'] });
    void qc.invalidateQueries({ queryKey: ['rewards'] });
}

// ─── Bookings ─────────────────────────────────────────────────────────────────

export function useBookings(status: BookingStatusDTO, enabled = true) {
    return useInfiniteQuery({
        queryKey: bookingKeys.bookings(status),
        enabled,
        queryFn:  ({ pageParam = 1, signal }) =>
            bookingRepository.list(status, pageParam as number, 20, signal),
        // Saved tickets show at once (also offline), then refresh.
        initialData: () => {
            const items = ticketStore.list(status);
            return items.length > 0 ? { pages: [{ items, meta: null }], pageParams: [1] } : undefined;
        },
        initialDataUpdatedAt: 0,
        initialPageParam: 1,
        getNextPageParam: nextPage,
    });
}

export function useBookingDetail(bookingId?: string) {
    return useQuery({
        queryKey: bookingKeys.booking(bookingId ?? ''),
        queryFn:  ({ signal }) => bookingRepository.detail(bookingId!, signal),
        enabled:  Boolean(bookingId),
        initialData: () => (bookingId ? ticketStore.get(bookingId) : undefined),
        initialDataUpdatedAt: 0,
    });
}

/**
 * The name of a booking's pickup point (null: unknown). The booking list leaves
 * it out, so it comes from the full booking, or else from the route.
 */
export function usePickupName(booking: BookingDTO) {
    const qc    = useQueryClient();
    const known = booking.pickupLocation?.name;
    const query = useQuery({
        queryKey: bookingKeys.pickup(booking.id),
        queryFn:  async ({ signal }) => {
            const listed = booking.pickupLocationId && booking.trip?.routeId;
            const full   = listed ? booking : await bookingRepository.detail(booking.id, signal);
            if (full.pickupLocation?.name) return full.pickupLocation.name;

            const routeId = full.trip?.routeId;
            if (!routeId || !full.pickupLocationId) return null;
            const { pickups } = await qc.fetchQuery({
                queryKey: bookingKeys.routeBundle(routeId),
                queryFn:  () => routeService.getRouteBundle(routeId),
            });
            return pickups.find((p) => p.id === full.pickupLocationId)?.name ?? null;
        },
        enabled:   !known,
        staleTime: Infinity, // a booking's pickup point never changes
    });
    return known ?? query.data ?? null;
}

interface CreateBookingPayload {
    body:           CreateBookingDTO;
    idempotencyKey: string;
}

export function useCreateBooking() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: ({ body, idempotencyKey }: CreateBookingPayload) =>
            bookingRepository.create(body, idempotencyKey),
        onSuccess:  () => refreshBookingsAndPoints(qc),
    });
}

export function useCancellationInfo(bookingId?: string) {
    return useQuery({
        queryKey: bookingKeys.cancelInfo(bookingId ?? ''),
        queryFn:  ({ signal }) => bookingRepository.cancellationInfo(bookingId!, signal),
        enabled:  Boolean(bookingId),
        staleTime: 30 * 1000,
    });
}

export function useCancelBooking() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (bookingId: string) => bookingRepository.cancel(bookingId),
        onSuccess:  (_, bookingId) => {
            refreshBookingsAndPoints(qc);
            // Mark stale only: the cancel screen still shows the old booking.
            void qc.invalidateQueries({ queryKey: bookingKeys.booking(bookingId), refetchType: 'none' });
        },
    });
}

// ─── Payments ─────────────────────────────────────────────────────────────────

interface InitiatePayload {
    body:           InitiatePaymentDTO;
    idempotencyKey: string;
}

export function useInitiatePayment() {
    return useMutation({
        mutationFn: ({ body, idempotencyKey }: InitiatePayload) =>
            paymentService.initiate(body, idempotencyKey),
    });
}

export function useVerifyPayment() {
    return useMutation({
        mutationFn: (transactionId: string) => paymentService.verify(transactionId),
    });
}

// ─── Reviews ─────────────────────────────────────────────────────────────────

export function useSubmitReview() {
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (body: CreateReviewDTO) => bookingRepository.review(body),
        onSuccess:  () => void qc.invalidateQueries({ queryKey: ['bookings'] }),
    });
}

// ─── Tracking ─────────────────────────────────────────────────────────────────

export function useTripLocation(tripId?: string) {
    return useQuery({
        queryKey:        bookingKeys.location(tripId ?? ''),
        queryFn:         ({ signal }) => tripRepository.latestLocation(tripId!, signal),
        enabled:         Boolean(tripId),
        refetchInterval: 5_000,
    });
}
