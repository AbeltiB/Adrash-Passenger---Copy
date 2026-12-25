// app/(tabs)/search/results.tsx
// Trip search results — filtered by origin/destination/date from bookingFlowStore.
// Sort: earliest departure or most available seats.

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router } from 'expo-router';
import {
    ActivityIndicator,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadow } from '@/constants';
import { ARROWS } from '@/lib/rtl';
import { addDays, ethiopiaMs, isDateString } from '@/lib/ethiopiaTime';
import { formatDayForLang, formatDuration, formatTimeForLang, safeFormat } from '@/utils/date';
import { useToday } from '@/hooks/useToday';
import { useBackTo } from '@/hooks/useBackTo';
import { useRoutes, useTrips } from '@/features/passenger-booking/hooks/usePassengerBooking';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { routeService } from '@/features/passenger-booking/services/routeService';
import type { TripDTO } from '@/features/passenger-booking/dtos/bookingDtos';

// ─── Types ────────────────────────────────────────────────────────────────────

type Sort = 'earliest' | 'cheapest' | 'seats';

const SORT_LABELS: Record<Sort, string> = {
    earliest: 'results.earliest', cheapest: 'results.cheapest', seats: 'results.most_seats',
};

// Buses may leave a little late: still show one due up to 10 minutes ago.
const GRACE_MS = 10 * 60 * 1000;

// ─── Trip card ────────────────────────────────────────────────────────────────

function TripCard({ trip, routeLabel, onPress }: { trip: TripDTO; routeLabel: string | null; onPress: () => void }) {
    const { t, i18n } = useTranslation();
    const depStr  = safeFormat(trip.departureTime,   (d) => formatTimeForLang(d, i18n.language));
    const arrStr  = safeFormat(trip.arrivalEstimate, (d) => formatTimeForLang(d, i18n.language));
    const minutes = (Date.parse(trip.arrivalEstimate) - Date.parse(trip.departureTime)) / 60_000;
    const durationStr = minutes > 0 ? formatDuration(minutes) : '—';

    const seatsLeft = trip.availableSeats ?? trip.totalSeats ?? trip.bus?.capacity;
    const soldOut   = trip.availableSeats === 0;
    const lowSeats  = !soldOut && seatsLeft != null && seatsLeft <= 5;

    const seatsColor = soldOut  ? Colors.semantic.error
        : lowSeats              ? Colors.semantic.warning
        : Colors.semantic.success;

    // Vehicle label — prefer real data over fallback
    const busModel   = trip.bus?.model;
    const busPlate   = trip.bus?.plateNumber;
    const driverName = trip.driver?.fullName ?? trip.driver?.name;
    const amenities  = trip.bus?.amenities ?? [];

    return (
        <Pressable
            style={({ pressed }) => [
                styles.card,
                soldOut && styles.cardDimmed,
                pressed && !soldOut && styles.cardPressed,
            ]}
            onPress={soldOut ? undefined : onPress}
            disabled={soldOut}
            accessibilityRole="button"
            accessibilityLabel={t('results.trip_at', { time: depStr })}
        >
            {/* ── Left accent stripe ── */}
            <View style={[styles.accent, soldOut && styles.accentDimmed]} />

            <View style={styles.cardInner}>
                {/* Several terminals in the list: say which one this trip uses */}
                {routeLabel && <Text style={styles.cardRoute}>{routeLabel}</Text>}

                {/* ── Times row ── */}
                <View style={styles.timesRow}>
                    <View style={styles.timeBlock}>
                        <Text style={styles.timeText}>{depStr}</Text>
                        <Text style={styles.timeLabel}>{t('common.departure')}</Text>
                    </View>

                    <View style={styles.durationWrap}>
                        <View style={styles.durationLine} />
                        <View style={styles.durationBubble}>
                            <Text style={styles.durationText}>{durationStr}</Text>
                        </View>
                        <View style={styles.durationLine} />
                    </View>

                    <View style={[styles.timeBlock, { alignItems: 'flex-end' }]}>
                        <Text style={styles.timeText}>{arrStr}</Text>
                        <Text style={styles.timeLabel}>{t('common.arrival_est')}</Text>
                    </View>
                </View>

                {/* ── Divider ── */}
                <View style={styles.innerDivider} />

                {/* ── Vehicle + Price row ── */}
                <View style={styles.detailRow}>
                    <View style={{ flex: 1, gap: 4 }}>
                        {/* Bus info */}
                        <View style={styles.busRow}>
                            <Text style={styles.busIcon}>🚌</Text>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.busModel} numberOfLines={1}>
                                    {busModel ?? 'Adrash Coach'}
                                    {busPlate ? `  ·  ${busPlate}` : ''}
                                </Text>
                                {driverName ? (
                                    <Text style={styles.driverText} numberOfLines={1}>
                                        👤 {driverName}
                                        {trip.driver?.rating != null
                                            ? `  ★ ${trip.driver.rating.toFixed(1)}`
                                            : ''}
                                    </Text>
                                ) : null}
                            </View>
                        </View>

                        {/* Amenity chips */}
                        {amenities.length > 0 && (
                            <View style={styles.amenitiesRow}>
                                {amenities.slice(0, 3).map((a, i) => (
                                    <View key={i} style={styles.amenityChip}>
                                        <Text style={styles.amenityText}>{a}</Text>
                                    </View>
                                ))}
                                {amenities.length > 3 && (
                                    <Text style={styles.amenityMore}>+{amenities.length - 3}</Text>
                                )}
                            </View>
                        )}
                    </View>

                    {/* Price block */}
                    <View style={styles.priceBlock}>
                        {trip.fare != null ? (
                            <>
                                <Text style={styles.fareFrom}>{t('results.price_from')}</Text>
                                <Text style={styles.fareValue}>ETB {trip.fare}</Text>
                                <Text style={styles.farePer}>{t('results.per_seat')}</Text>
                            </>
                        ) : (
                            <>
                                <Text style={styles.fareFrom}>{t('results.price')}</Text>
                                <Text style={styles.fareTbd}>{t('results.at_booking')}</Text>
                            </>
                        )}
                    </View>
                </View>

                {/* ── Seats status bar ── */}
                <View style={[styles.seatsBar, { backgroundColor: seatsColor + '18' }]}>
                    <View style={[styles.seatsDot, { backgroundColor: seatsColor }]} />
                    <Text style={[styles.seatsLabel, { color: seatsColor }]}>
                        {soldOut
                            ? t('results.sold_out')
                            : seatsLeft != null
                                ? (lowSeats
                                    ? t('results.few_left', { n: seatsLeft })
                                    : t('route.seats_available', { count: seatsLeft }))
                                : t('results.seats_available')}
                    </Text>
                </View>
            </View>
        </Pressable>
    );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function ResultsScreen() {
    const { t, i18n } = useTranslation();
    const goBack = useBackTo(() => router.navigate('/(tabs)'));
    const [sort, setSort] = useState<Sort>('earliest');
    const flow = useBookingFlowStore();

    // A day that has passed since the search was made means today.
    const today = useToday();
    const date  = isDateString(flow.date) && flow.date > today ? flow.date : today;

    const tripFilters = useMemo(() => ({
        from: new Date(date === today ? Date.now() - GRACE_MS : ethiopiaMs(date)).toISOString(),
        to:   new Date(ethiopiaMs(addDays(date, 1)) - 1).toISOString(),
        status: 'Scheduled' as const,
    }), [date, today]);

    // Either the one route the user picked, or every route between the two cities.
    const routesQuery = useRoutes();
    const routes = useMemo(
        () => flow.selectedRoute
            ? [flow.selectedRoute]
            : routeService.filter(routesQuery.data ?? [], flow.origin, flow.destination),
        [flow.selectedRoute, routesQuery.data, flow.origin, flow.destination],
    );
    const tripsQuery = useTrips(routes.map((r) => r.id), tripFilters, routes.length > 0);
    const query      = routes.length > 0 ? tripsQuery : routesQuery;

    // Trips from the chosen time on come first; earlier ones that day follow
    // under their own heading, so nobody misses a trip by an hour.
    const chosenAt = ethiopiaMs(date, flow.time);
    const { later, earlier } = useMemo(() => {
        const all = routes.length > 0 ? tripsQuery.data ?? [] : [];
        const now = Date.now();
        const at  = (trip: TripDTO) => Date.parse(trip.departureTime);
        const sorted = all.filter((trip) => at(trip) >= now - GRACE_MS).sort((a, b) => {
            if (sort === 'earliest') return at(a) - at(b);
            if (sort === 'cheapest') return (a.fare ?? 999999) - (b.fare ?? 999999);
            // Unknown seat count must sort as worst-case (below even a
            // confirmed 0), the same way unknown fare above sorts as most
            // expensive — not sort to the TOP of "Most seats" as if absence
            // of data meant abundance. -1 is below any real availableSeats
            // value (which is never negative).
            return (b.availableSeats ?? -1) - (a.availableSeats ?? -1);
        });
        // A chosen time that has passed (or is unreadable) splits nothing.
        const isEarlier = (trip: TripDTO) => chosenAt > now && at(trip) < chosenAt;
        return { later: sorted.filter((trip) => !isEarlier(trip)), earlier: sorted.filter(isEarlier) };
    }, [routes.length, tripsQuery.data, sort, chosenAt]);
    const tripCount = later.length + earlier.length;

    const routeOf = (trip: TripDTO) =>
        trip.route?.originCity ? trip.route : routes.find((r) => r.id === trip.routeId);

    function routeLabelOf(trip: TripDTO): string | null {
        const route = routeOf(trip);
        return route ? `${route.originCity}  →  ${route.destinationCity}` : null;
    }

    function selectTrip(trip: TripDTO) {
        // Only block on an explicit zero — null/undefined means the API didn't return
        // the count yet (e.g. new trip), not that it's sold out.
        if (trip.availableSeats === 0) return;
        // Later screens show this trip's own cities, not the search text.
        flow.selectTrip({ ...trip, route: routeOf(trip) ?? null });
        router.push('/(tabs)/booking/pickup');
    }

    const renderTrip = (trip: TripDTO) => (
        <TripCard
            key={trip.id}
            trip={trip}
            routeLabel={routes.length > 1 ? routeLabelOf(trip) : null}
            onPress={() => selectTrip(trip)}
        />
    );

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
          <View style={styles.inner}>
            {/* ── Header ── */}
            <View style={styles.header}>
                <Pressable
                    onPress={goBack}
                    style={styles.backBtn}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.back')}
                >
                    <Text style={styles.back}>{ARROWS.back}</Text>
                </Pressable>
                <View style={{ flex: 1 }}>
                    <Text style={styles.routeTitle}>
                        {flow.origin}  →  {flow.destination}
                    </Text>
                    <Text style={styles.routeMeta}>
                        {formatDayForLang(ethiopiaMs(date), i18n.language)}  ·  {t('common.passengers_n', { n: flow.passengersCount })}
                    </Text>
                </View>
                <Pressable onPress={() => router.push('/(tabs)')}>
                    <Text style={styles.editLink}>{t('common.edit')}</Text>
                </Pressable>
            </View>

            {/* ── Sort pills ── */}
            <View style={styles.sortRow}>
                {(['earliest', 'cheapest', 'seats'] as Sort[]).map((s) => (
                    <Pressable
                        key={s}
                        style={[styles.pill, sort === s && styles.pillActive]}
                        onPress={() => setSort(s)}
                    >
                        <Text style={[styles.pillText, sort === s && styles.pillTextActive]}>
                            {t(SORT_LABELS[s])}
                        </Text>
                    </Pressable>
                ))}
            </View>

            {/* ── Results ── */}
            <ScrollView
                contentContainerStyle={styles.list}
                refreshControl={
                    <RefreshControl
                        refreshing={query.isRefetching}
                        onRefresh={() => void query.refetch()}
                    />
                }
            >
                {query.isLoading ? (
                    <View style={styles.centred}>
                        <ActivityIndicator size="large" color={Colors.brand.primary} />
                        <Text style={styles.loadingText}>{t('results.finding')}</Text>
                    </View>
                ) : query.isError ? (
                    <View style={styles.centred}>
                        <Text style={styles.emptyIcon}>⚠️</Text>
                        <Text style={styles.emptyText}>{t('trips.could_not_load')}</Text>
                        <Pressable style={styles.retryBtn} onPress={() => void query.refetch()}>
                            <Text style={styles.retryText}>{t('common.retry')}</Text>
                        </Pressable>
                    </View>
                ) : tripCount === 0 ? (
                    <View style={styles.centred}>
                        <Text style={styles.emptyIcon}>🚌</Text>
                        <Text style={styles.emptyText}>{t('results.none')}</Text>
                        <Text style={styles.emptySubText}>
                            {t('results.none_sub')}
                        </Text>
                        <Pressable style={styles.retryBtn} onPress={() => router.push('/(tabs)')}>
                            <Text style={styles.retryText}>{t('results.change_search')}</Text>
                        </Pressable>
                    </View>
                ) : (
                    <>
                        <Text style={styles.resultCount}>{t('results.found', { n: tripCount })}</Text>

                        {earlier.length > 0 && (
                            <Text style={styles.groupTitle}>
                                {t(later.length > 0 ? 'results.from_time' : 'results.none_from_time', {
                                    time: formatTimeForLang(chosenAt, i18n.language),
                                })}
                            </Text>
                        )}
                        {later.map(renderTrip)}

                        {earlier.length > 0 && later.length > 0 && (
                            <Text style={styles.groupTitle}>{t('results.earlier')}</Text>
                        )}
                        {earlier.map(renderTrip)}
                    </>
                )}
            </ScrollView>
          </View>
        </SafeAreaView>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    groupTitle: { color: Colors.text.secondary, fontSize: 13, fontWeight: '700' },
    container: { flex: 1, backgroundColor: Colors.brand.primaryDark },
    inner:     { flex: 1, backgroundColor: Colors.background.secondary },

    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.md,
        padding: Spacing.lg,
        paddingBottom: Spacing.md,
        backgroundColor: Colors.background.primary,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border.light,
    },
    backBtn:    { padding: 4 },
    back:       { fontSize: 24, color: Colors.text.primary, fontWeight: '600' },
    routeTitle: { fontWeight: '800', fontSize: 15, color: Colors.text.primary },
    routeMeta:  { color: Colors.text.tertiary, fontSize: 12, marginTop: 2 },
    editLink:   { color: Colors.brand.primary, fontWeight: '800', fontSize: 14 },

    sortRow: {
        flexDirection: 'row',
        gap: Spacing.sm,
        padding: Spacing.md,
        backgroundColor: Colors.background.primary,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border.light,
    },
    pill: {
        paddingHorizontal: Spacing.md, paddingVertical: 8,
        borderRadius: BorderRadius.full,
        backgroundColor: Colors.background.secondary,
    },
    pillActive:    { backgroundColor: Colors.brand.primary },
    pillText:      { color: Colors.text.secondary, fontWeight: '600', fontSize: 13 },
    pillTextActive: { color: '#fff' },

    list:        { padding: Spacing.lg, gap: Spacing.md },
    resultCount: { color: Colors.text.tertiary, fontSize: 13, fontWeight: '600' },

    // ── Card ──
    card: {
        backgroundColor: Colors.background.primary,
        borderRadius: BorderRadius.xl,
        overflow: 'hidden',
        flexDirection: 'row',
        ...Shadow.md,
    },
    cardDimmed:  { opacity: 0.5 },
    cardPressed: { opacity: 0.85 },

    accent: {
        width: 4,
        backgroundColor: Colors.brand.primary,
    },
    accentDimmed: { backgroundColor: Colors.neutral.gray300 },

    cardInner: {
        flex: 1,
        padding: Spacing.md,
        gap: Spacing.sm,
    },

    // ── Times ──
    cardRoute:  { fontWeight: '700', fontSize: 13, color: Colors.brand.primary },
    timesRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: Spacing.sm,
    },
    timeBlock: { alignItems: 'flex-start', minWidth: 72 },
    timeText:  { fontSize: 22, fontWeight: '900', color: Colors.text.primary },
    timeLabel: { fontSize: 10, color: Colors.text.tertiary, fontWeight: '600', marginTop: 1 },

    durationWrap: {
        flex: 1, flexDirection: 'row', alignItems: 'center',
    },
    durationLine: {
        flex: 1, height: 1,
        backgroundColor: Colors.brand.primary,
        opacity: 0.25,
    },
    durationBubble: {
        backgroundColor: Colors.brand.primaryTint,
        borderRadius: BorderRadius.full,
        paddingHorizontal: 8, paddingVertical: 3,
        marginHorizontal: 4,
    },
    durationText: {
        fontSize: 10, fontWeight: '800',
        color: Colors.brand.primary,
    },

    innerDivider: {
        height: 1,
        backgroundColor: Colors.border.light,
        marginVertical: 2,
    },

    // ── Detail row ──
    detailRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: Spacing.sm,
    },

    busRow:    { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
    busIcon:   { fontSize: 18, marginTop: 1 },
    busModel:  { fontSize: 13, fontWeight: '700', color: Colors.text.primary },
    driverText:{ fontSize: 11, color: Colors.text.tertiary, marginTop: 2 },

    amenitiesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
    amenityChip: {
        backgroundColor: Colors.background.secondary,
        borderRadius: BorderRadius.full,
        paddingHorizontal: 8, paddingVertical: 3,
        borderWidth: 1,
        borderColor: Colors.border.light,
    },
    amenityText: { fontSize: 10, color: Colors.text.secondary, fontWeight: '600' },
    amenityMore: { fontSize: 10, color: Colors.text.tertiary, alignSelf: 'center' },

    // ── Price ──
    priceBlock: { alignItems: 'flex-end', minWidth: 80, gap: 1 },
    fareFrom:   { fontSize: 10, color: Colors.text.tertiary, fontWeight: '600' },
    fareValue:  { fontSize: 18, fontWeight: '900', color: Colors.brand.primary },
    farePer:    { fontSize: 10, color: Colors.text.tertiary },
    fareTbd: {
        fontSize: 12, fontWeight: '700',
        color: Colors.text.tertiary,
        fontStyle: 'italic',
    },

    // ── Seats bar ──
    seatsBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: BorderRadius.md,
        paddingHorizontal: 10, paddingVertical: 6,
    },
    seatsDot:   { width: 7, height: 7, borderRadius: 4 },
    seatsLabel: { fontSize: 12, fontWeight: '700' },

    centred:      { alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing['4xl'], gap: Spacing.md },
    emptyIcon:    { fontSize: 44 },
    emptyText:    { fontWeight: '700', color: Colors.text.primary, textAlign: 'center' },
    emptySubText: { color: Colors.text.tertiary, textAlign: 'center', fontSize: 13 },
    loadingText:  { color: Colors.text.tertiary },
    retryBtn: {
        backgroundColor: Colors.brand.primary,
        paddingHorizontal: Spacing.xl, paddingVertical: 10,
        borderRadius: BorderRadius.lg,
    },
    retryText: { color: '#fff', fontWeight: '700' },
});
