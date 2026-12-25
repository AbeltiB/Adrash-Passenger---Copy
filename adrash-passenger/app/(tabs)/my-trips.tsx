// app/(tabs)/my-trips.tsx
// My Trips tab — three tabs: Upcoming / Active / Past
// APIs: GET /bookings?status=… (paginated, one status per request)

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    ActivityIndicator,
    Alert,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Colors, Spacing, BorderRadius, Shadow } from '@/constants';
import type { BookingDTO, BookingStatusDTO } from '@/features/passenger-booking/dtos/bookingDtos';
import { bookingKeys, useBookings, useRouteBundle } from '@/features/passenger-booking/hooks/usePassengerBooking';
import { bookingRepository } from '@/features/passenger-booking/repositories/bookingRepository';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { canTrack, hasTicket as isTicketed, ticketQr } from '@/features/passenger-booking/utils/tickets';
import type { TripsTab } from '@/hooks/useBackTo';
import { QRCode } from '@/components/QRCode';

// ─── Types ────────────────────────────────────────────────────────────────────

type Tab = TripsTab;

// Every status must appear in some tab. Unpaid bookings hold seats and count
// toward the server's limit of 2, so the user must be able to pay or cancel them.
const TAB_STATUSES: Record<Tab, BookingStatusDTO[]> = {
    upcoming: ['Pending', 'Confirmed'],
    active:   ['CheckedIn'],
    past:     ['Completed', 'Cancelled', 'NoShow'],
};

/** The bookings of one tab, merged from one paginated query per status. */
function useTabBookings(tab: Tab) {
    const on = (s: BookingStatusDTO) => TAB_STATUSES[tab].includes(s);
    const all = {
        Pending:   useBookings('Pending',   on('Pending')),
        Confirmed: useBookings('Confirmed', on('Confirmed')),
        CheckedIn: useBookings('CheckedIn', on('CheckedIn')),
        Completed: useBookings('Completed', on('Completed')),
        Cancelled: useBookings('Cancelled', on('Cancelled')),
        NoShow:    useBookings('NoShow',    on('NoShow')),
    };
    const queries = TAB_STATUSES[tab].map((s) => all[s]);
    const failed  = queries.filter((q) => q.isError);

    const bookings = queries.flatMap((q) => q.data?.pages.flatMap((p) => p.items) ?? []);
    if (tab === 'past') {
        const time = (b: BookingDTO) => Date.parse(b.trip?.departureTime || b.createdAt) || 0;
        bookings.sort((a, b) => time(b) - time(a));
    }

    return {
        bookings,
        isLoading:   queries.some((q) => q.isLoading),
        isError:     failed.length > 0,
        hasNextPage: queries.some((q) => q.hasNextPage),
        isFetchingNextPage: queries.some((q) => q.isFetchingNextPage),
        refetch:       () => Promise.all(queries.map((q) => q.refetch())),
        retryFailed:   () => Promise.all(failed.map((q) => q.refetch())),
        fetchNextPage: () => Promise.all(queries.filter((q) => q.hasNextPage).map((q) => q.fetchNextPage())),
    };
}

// ─── Status badge ──────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: BookingStatusDTO }) {
    const map: Record<BookingStatusDTO, { label: string; bg: string; fg: string }> = {
        Confirmed:  { label: 'Confirmed',   bg: Colors.semantic.successLight, fg: Colors.semantic.success },
        CheckedIn:  { label: 'Checked in',  bg: Colors.semantic.infoLight,    fg: Colors.semantic.info },
        Completed:  { label: 'Completed',   bg: Colors.neutral.gray100,       fg: Colors.neutral.gray500 },
        Pending:    { label: 'Pending',     bg: Colors.semantic.warningLight,  fg: Colors.semantic.warning },
        Cancelled:  { label: 'Cancelled',   bg: Colors.semantic.errorLight,   fg: Colors.semantic.error },
        NoShow:     { label: 'No-show',     bg: Colors.semantic.errorLight,   fg: Colors.semantic.error },
    };
    const c = map[status] ?? map.Pending;
    return (
        <View style={[styles.badge, { backgroundColor: c.bg }]}>
            <Text style={[styles.badgeText, { color: c.fg }]}>{c.label}</Text>
        </View>
    );
}

// ─── Unpaid booking: pay or see time left ─────────────────────────────────────

function PendingPayment({ booking }: { booking: BookingDTO }) {
    const { t: tFn } = useTranslation();
    const queryClient   = useQueryClient();
    const resumeBooking = useBookingFlowStore((s) => s.resumeBooking);
    const [busy, setBusy] = useState(false);

    const msLeft  = booking.expiresAt ? Date.parse(booking.expiresAt) - Date.now() : NaN;
    const expired = msLeft <= 0;

    async function pay() {
        if (busy) return;
        setBusy(true);
        try {
            // The list may be old: check it is still unpaid and still held.
            const fresh = await bookingRepository.detail(booking.id);
            if (fresh.status === 'Pending') {
                resumeBooking(fresh);
                router.push('/(tabs)/booking/payment');
                return;
            }
            void queryClient.invalidateQueries({ queryKey: ['bookings'] });
            if (fresh.status !== 'Confirmed') Alert.alert(tFn('trips.no_longer_payable'));
        } catch {
            Alert.alert(tFn('trips.could_not_load'));
        } finally {
            setBusy(false);
        }
    }

    return (
        <>
            <Text style={styles.pendingText}>
                {expired
                    ? tFn('trips.hold_expired')
                    : Number.isNaN(msLeft)
                    ? tFn('trips.payment_pending')
                    : tFn('trips.pay_within', { minutes: Math.ceil(msLeft / 60_000) })}
            </Text>
            {!expired && (
                <Pressable
                    style={styles.primaryBtn}
                    onPress={() => void pay()}
                    disabled={busy}
                    accessibilityRole="button"
                >
                    {busy
                        ? <ActivityIndicator color="#fff" />
                        : <Text style={styles.primaryBtnText}>{tFn('trips.complete_payment')}</Text>}
                </Pressable>
            )}
        </>
    );
}

// ─── Booking card ──────────────────────────────────────────────────────────────

function BookingCard({ booking, tab }: { booking: BookingDTO; tab: Tab }) {
    const { t: tFn } = useTranslation();
    const route  = booking.trip?.route;
    const driver = booking.trip?.driver;
    const bus    = booking.trip?.bus;
    const depTime = booking.trip?.departureTime
        ? new Date(booking.trip.departureTime).toLocaleString('en-ET', {
              weekday: 'short', month: 'short', day: 'numeric',
              hour: '2-digit', minute: '2-digit',
          })
        : '—';

    const driverName  = driver?.fullName ?? driver?.name ?? null;
    const busLabel    = [bus?.model, bus?.plateNumber].filter(Boolean).join('  ·  ') || null;
    const hasVehicleInfo = Boolean(driverName ?? busLabel);

    const passengerCount = booking.passengerDetails?.length ?? 1;
    const hasTicket = isTicketed(booking);
    const { qr: qrData, shared: groupQr } = ticketQr(booking, booking.passengerDetails?.[0]);

    // The booking API only ever returns pickupLocationId (a raw id), never a
    // resolved name — booking.pickupLocation was always going to be empty.
    // Resolve it against the route's own pickup list (cached per routeId, so
    // this is one extra request per distinct route shown, not per card).
    const routeBundle  = useRouteBundle(booking.trip?.routeId);
    const pickupName   = booking.pickupLocation?.name
        ?? routeBundle.data?.pickups?.find((p) => p.id === booking.pickupLocationId)?.name
        ?? null;
    // Drop-off is always the route's destination terminal — the city name is
    // already reliably present on booking.trip.route (unlike a resolved stop),
    // so prefer it over the equally-unpopulated dropoffStop.name.
    const dropoffName = booking.dropoffStop?.name ?? route?.destinationCity ?? null;

    return (
        <View style={styles.card}>
            {/* Route + status */}
            <View style={styles.cardHeader}>
                <Text style={styles.routeText}>
                    {route?.originCity ?? 'Origin'} → {route?.destinationCity ?? 'Destination'}
                </Text>
                <StatusBadge status={booking.status} />
            </View>

            <Text style={styles.cardMeta}>{depTime}</Text>

            <Text style={styles.cardSub}>
                Ref: <Text style={styles.refText}>{booking.bookingReference}</Text>
                {'  ·  '}Seat{booking.seatNumbers.length > 1 ? 's' : ''}{' '}
                {booking.seatNumbers.join(', ')}
            </Text>

            <Text style={styles.fareText}>
                ETB {(booking.totalFare ?? 0).toFixed(2)}
            </Text>

            {/* Driver + vehicle info */}
            {hasVehicleInfo && (
                <View style={styles.vehicleRow}>
                    {driverName && (
                        <View style={styles.vehicleChip}>
                            <Text style={styles.vehicleChipIcon}>👤</Text>
                            <Text style={styles.vehicleChipText} numberOfLines={1}>{driverName}</Text>
                        </View>
                    )}
                    {busLabel && (
                        <View style={styles.vehicleChip}>
                            <Text style={styles.vehicleChipIcon}>🚌</Text>
                            <Text style={styles.vehicleChipText} numberOfLines={1}>{busLabel}</Text>
                        </View>
                    )}
                </View>
            )}

            {/* Pickup + drop-off */}
            <View style={styles.boardingSection}>
                <View style={styles.boardingRow}>
                    <Text style={styles.boardingLabel}>Pickup</Text>
                    <Text style={styles.boardingValue} numberOfLines={1}>
                        {pickupName ?? '—'}
                    </Text>
                </View>
                <View style={styles.boardingDivider} />
                <View style={styles.boardingRow}>
                    <Text style={styles.boardingLabel}>Drop-off</Text>
                    <Text style={styles.boardingValue} numberOfLines={1}>
                        {dropoffName ?? '—'}
                    </Text>
                </View>
            </View>

            {/* QR code — only shown inline when there's exactly one passenger.
                A multi-passenger booking has a separate QR per person now
                (see View ticket); showing just the first one here would look
                like "the" ticket when it's only one of several. */}
            {!hasTicket ? null : groupQr && qrData ? (
                <>
                    <QRCode value={qrData} size={100} padding={6} />
                    <Text style={styles.multiTicketNote}>{tFn('trips.group_qr')}</Text>
                </>
            ) : passengerCount > 1 ? (
                <Text style={styles.multiTicketNote}>
                    🎫 {passengerCount} separate tickets — open "View ticket" for each passenger's own QR
                </Text>
            ) : qrData ? (
                <QRCode value={qrData} size={100} padding={6} />
            ) : tab === 'upcoming' ? (
                <Text style={styles.qrPendingText}>QR code not ready yet — pull to refresh shortly.</Text>
            ) : null}

            {/* Refund status (cancelled/past) */}
            {booking.refundStatus ? (
                <Text style={styles.refundText}>{booking.refundStatus}</Text>
            ) : null}

            {/* Action buttons */}
            <View style={styles.cardActions}>
                {booking.status === 'Pending' && <PendingPayment booking={booking} />}

                {canTrack(booking) && (
                    <Pressable
                        style={styles.primaryBtn}
                        onPress={() => router.push({
                            pathname: '/trip/[id]/tracking',
                            params: {
                                id: booking.tripId,
                                originCity: route?.originCity ?? '',
                                destinationCity: route?.destinationCity ?? '',
                            },
                        })}
                    >
                        <Text style={styles.primaryBtnText}>
                            {tFn('trips.track_bus')}
                        </Text>
                    </Pressable>
                )}

                {booking.status === 'Completed' && !booking.hasReview && (
                    <Pressable
                        style={styles.primaryBtn}
                        onPress={() => router.push({ pathname: '/reviews/[bookingId]', params: { bookingId: booking.id } })}
                    >
                        <Text style={styles.primaryBtnText}>Rate this trip  ★</Text>
                    </Pressable>
                )}

                {booking.status === 'Completed' && booking.hasReview && (
                    <Text style={styles.reviewedText}>✓ Reviewed</Text>
                )}

                {tab === 'upcoming' && (
                    <Pressable
                        style={styles.cancelBtn}
                        onPress={() => router.push(`/trips/${booking.id}/cancel`)}
                    >
                        <Text style={styles.cancelBtnText}>{tFn('trips.cancel_trip')}</Text>
                    </Pressable>
                )}

                {hasTicket && <Pressable
                    style={styles.ghostBtn}
                    onPress={() => router.push({
                        pathname: '/(tabs)/trip/[id]',
                        params: { id: booking.id, fromTab: tab },
                    })}
                >
                    <Text style={styles.ghostBtnText}>View ticket</Text>
                </Pressable>}
            </View>
        </View>
    );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MyTripsTab() {
    const { t: tFn } = useTranslation();
    // "View ticket" passes back the tab it was opened from (see BookingCard
    // below) so returning from the ticket screen lands back on the same
    // tab instead of always resetting to Upcoming.
    // `at` changes on every such visit, as this screen stays mounted.
    const { tab: tabParam, at } = useLocalSearchParams<{ tab?: Tab; at?: string }>();
    const asked: Tab = tabParam && tabParam in TAB_STATUSES ? tabParam : 'upcoming';
    const [tab, setTab] = useState<Tab>(asked);
    const [seenVisit, setSeenVisit] = useState(at);
    if (at !== seenVisit) {
        setSeenVisit(at);
        setTab(asked);
    }
    const query = useTabBookings(tab);
    const { bookings } = query;
    const [pulling, setPulling] = useState(false);

    // This tab stays mounted, so refresh it whenever it is shown again: a
    // booking may have been paid, cancelled or expired since.
    const queryClient = useQueryClient();
    useFocusEffect(useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: ['bookings'] }, { cancelRefetch: false });
    }, [queryClient]));

    // Download full tickets while online, so they also open without internet.
    const ticketIds = bookings
        .filter((b) => b.status === 'Confirmed' || b.status === 'CheckedIn')
        .slice(0, 10).map((b) => b.id).join();
    useEffect(() => {
        for (const id of ticketIds ? ticketIds.split(',') : []) {
            void queryClient.prefetchQuery({
                queryKey: bookingKeys.booking(id),
                queryFn:  ({ signal }) => bookingRepository.detail(id, signal),
                staleTime: 5 * 60_000,
            });
        }
    }, [ticketIds, queryClient]);

    async function onPull() {
        setPulling(true);
        try { await query.refetch(); } finally { setPulling(false); }
    }

    const emptyMessages: Record<Tab, string> = {
        upcoming: tFn('trips.no_upcoming'),
        active:   tFn('trips.no_active'),
        past:     tFn('trips.no_past'),
    };

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
          <View style={styles.inner}>
            {/* ── Header ── */}
            <View style={styles.header}>
                <Text style={styles.title}>{tFn('trips.title')}</Text>
            </View>

            {/* ── Tab pills ── */}
            <View style={styles.tabRow}>
                {(['upcoming', 'active', 'past'] as Tab[]).map((tabKey) => (
                    <Pressable
                        key={tabKey}
                        style={[styles.tab, tab === tabKey && styles.tabActive]}
                        onPress={() => setTab(tabKey)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === tabKey }}
                    >
                        <Text style={[styles.tabText, tab === tabKey && styles.tabTextActive]}>
                            {tFn(`trips.${tabKey}`)}
                        </Text>
                    </Pressable>
                ))}
            </View>

            {/* ── List ── */}
            <ScrollView
                contentContainerStyle={styles.list}
                refreshControl={
                    <RefreshControl
                        refreshing={pulling}
                        onRefresh={() => void onPull()}
                    />
                }
            >
                {query.isLoading && bookings.length === 0 ? (
                    <View style={styles.centred}>
                        <ActivityIndicator size="large" color={Colors.brand.primary} />
                        <Text style={styles.loadingText}>{tFn('trips.loading')}</Text>
                    </View>
                ) : query.isError && bookings.length === 0 ? (
                    <View style={styles.centred}>
                        <Text style={styles.emptyIcon}>⚠️</Text>
                        <Text style={styles.emptyText}>{tFn('trips.could_not_load')}</Text>
                        <Pressable style={styles.retryBtn} onPress={() => void query.refetch()}>
                            <Text style={styles.retryText}>{tFn('common.retry')}</Text>
                        </Pressable>
                    </View>
                ) : bookings.length === 0 ? (
                    <View style={styles.centred}>
                        <Text style={styles.emptyIcon}>🎫</Text>
                        <Text style={styles.emptyText}>{emptyMessages[tab]}</Text>
                        {tab === 'upcoming' && (
                            <Pressable
                                style={styles.retryBtn}
                                onPress={() => router.push('/(tabs)')}
                            >
                                <Text style={styles.retryText}>{tFn('trips.book_trip')}</Text>
                            </Pressable>
                        )}
                    </View>
                ) : (
                    <>
                        {/* One status failed to load: say so, don't hide it */}
                        {query.isError && (
                            <Pressable onPress={() => void query.retryFailed()} accessibilityRole="button">
                                <Text style={styles.partialError}>
                                    ⚠️ {tFn('trips.could_not_load')} · {tFn('common.retry')}
                                </Text>
                            </Pressable>
                        )}

                        {bookings.map((b) => (
                            <BookingCard key={b.id} booking={b} tab={tab} />
                        ))}

                        {query.hasNextPage && (
                            <Pressable
                                style={styles.loadMore}
                                onPress={() => void query.fetchNextPage()}
                                disabled={query.isFetchingNextPage}
                            >
                                {query.isFetchingNextPage ? (
                                    <ActivityIndicator color={Colors.brand.primary} />
                                ) : (
                                    <Text style={styles.loadMoreText}>{tFn('trips.load_more')}</Text>
                                )}
                            </Pressable>
                        )}
                    </>
                )}
            </ScrollView>
          </View>
        </SafeAreaView>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.brand.primaryDark },
    inner:     { flex: 1, backgroundColor: Colors.background.secondary },

    header: {
        paddingHorizontal: Spacing.lg,
        paddingTop: Spacing.md,
        paddingBottom: Spacing.sm,
    },
    title: { fontSize: 26, fontWeight: '900', color: Colors.text.primary },

    tabRow: {
        flexDirection: 'row',
        gap: Spacing.sm,
        paddingHorizontal: Spacing.lg,
        paddingBottom: Spacing.md,
    },
    tab: {
        flex: 1, paddingVertical: 10,
        borderRadius: BorderRadius.lg,
        backgroundColor: Colors.background.primary,
        alignItems: 'center',
    },
    tabActive: { backgroundColor: Colors.brand.primary },
    tabText:   { color: Colors.text.secondary, fontWeight: '700', fontSize: 12 },
    tabTextActive: { color: '#fff' },

    list:    { padding: Spacing.lg, gap: Spacing.md, paddingTop: 0 },

    card: {
        backgroundColor: Colors.background.primary,
        borderRadius: BorderRadius.xl,
        padding: Spacing.md,
        gap: Spacing.sm,
        ...Shadow.sm,
    },
    cardHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    routeText:   { fontSize: 16, fontWeight: '800', color: Colors.text.primary, flex: 1, marginRight: Spacing.sm },
    cardMeta:    { color: Colors.text.tertiary, fontSize: 13 },
    cardSub:     { color: Colors.text.secondary, fontSize: 13 },
    refText:     { fontFamily: 'monospace', fontWeight: '700', color: Colors.text.primary },
    fareText:    { fontWeight: '800', color: Colors.brand.primary, fontSize: 15 },

    badge: {
        paddingHorizontal: 10, paddingVertical: 4,
        borderRadius: BorderRadius.full, flexShrink: 0,
    },
    badgeText: { fontSize: 11, fontWeight: '800' },

    refundText: { color: Colors.semantic.info, fontWeight: '700', fontSize: 13 },
    reviewedText: { color: Colors.semantic.success, fontWeight: '700', fontSize: 13 },

    cardActions: { gap: Spacing.sm, marginTop: Spacing.xs },

    primaryBtn: {
        backgroundColor: Colors.brand.primary,
        borderRadius: BorderRadius.md,
        paddingVertical: 11,
        alignItems: 'center',
    },
    primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },

    ghostBtn: {
        borderWidth: 1, borderColor: Colors.border.medium,
        borderRadius: BorderRadius.md,
        paddingVertical: 11,
        alignItems: 'center',
    },
    ghostBtnText: { color: Colors.text.primary, fontWeight: '700', fontSize: 13 },

    cancelBtn: {
        borderWidth: 1, borderColor: Colors.semantic.error,
        borderRadius: BorderRadius.md,
        paddingVertical: 11,
        alignItems: 'center',
    },
    cancelBtnText: { color: Colors.semantic.error, fontWeight: '700', fontSize: 13 },
    pendingText:  { color: Colors.semantic.warning, fontWeight: '700', fontSize: 13 },
    partialError: { color: Colors.semantic.error, fontWeight: '700', fontSize: 13, textAlign: 'center' },
    qrPendingText: { color: Colors.text.tertiary, fontSize: 12, fontStyle: 'italic' },
    multiTicketNote: { color: Colors.text.tertiary, fontSize: 12, fontWeight: '600' },

    centred:     { alignItems: 'center', justifyContent: 'center', padding: Spacing['2xl'], gap: Spacing.md },
    emptyIcon:   { fontSize: 44 },
    emptyText:   { color: Colors.text.secondary, fontWeight: '600', textAlign: 'center', fontSize: 14 },
    loadingText: { color: Colors.text.tertiary, marginTop: Spacing.sm },
    retryBtn: {
        backgroundColor: Colors.brand.primary,
        paddingHorizontal: Spacing.xl, paddingVertical: 10,
        borderRadius: BorderRadius.lg,
    },
    retryText: { color: '#fff', fontWeight: '700' },

    loadMore:     { alignItems: 'center', padding: Spacing.lg },
    loadMoreText: { color: Colors.brand.primary, fontWeight: '700' },

    boardingSection: {
        backgroundColor: Colors.background.secondary,
        borderRadius: BorderRadius.md,
        paddingVertical: 6, paddingHorizontal: 10,
        gap: 0,
    },
    boardingRow: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        paddingVertical: 5,
    },
    boardingDivider: { height: 1, backgroundColor: Colors.border.light },
    boardingLabel:   { fontSize: 12, color: Colors.text.tertiary, fontWeight: '600', flexShrink: 0, marginRight: 8 },
    boardingValue:   { fontSize: 12, color: Colors.text.primary, fontWeight: '700', textAlign: 'right', flex: 1 },

    vehicleRow: {
        flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: 2,
    },
    vehicleChip: {
        flexDirection: 'row', alignItems: 'center', gap: 5,
        backgroundColor: Colors.background.secondary,
        borderRadius: BorderRadius.full,
        paddingHorizontal: Spacing.sm, paddingVertical: 5,
        flexShrink: 1,
    },
    vehicleChipIcon: { fontSize: 13 },
    vehicleChipText: { fontSize: 12, fontWeight: '600', color: Colors.text.secondary, flexShrink: 1 },
});
