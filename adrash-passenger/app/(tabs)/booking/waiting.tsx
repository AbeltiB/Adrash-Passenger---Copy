// app/(tabs)/booking/waiting.tsx
// Polls payment status every 4 s (up to 30 tries = 2 min).
// Also listens for the deep-link callback from the payment provider:
//   adrash://payment/callback?status=success&ref=<gatewayRef>
//
// Neither the poll result nor the deep link's `status` param is trusted by
// itself — both are just triggers to re-fetch the booking from the server and
// check its own status. Only a booking the server reports as Confirmed sends
// the user to the confirmation screen; anything else keeps them here.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
    ActivityIndicator,
    Alert,
    Linking,
    Pressable,
    StyleSheet,
    Text,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadow } from '@/constants';
import { goToMyTrips, useBackTo } from '@/hooks/useBackTo';
import { bookingKeys, useVerifyPayment } from '@/features/passenger-booking/hooks/usePassengerBooking';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { bookingRepository } from '@/features/passenger-booking/repositories/bookingRepository';

const POLL_INTERVAL_MS = 4_000;
const MAX_TRIES        = 30; // 2 minutes

// PaymentStatusDTO terminal failure states (from spec + server enum)
const FAILED_STATUSES = new Set(['Failed', 'TimedOut', 'Expired']);

type WaitingParams = {
    transactionId:         string;
    bookingId:             string;
    attempt:               string; // new for every visit, even to the same transaction
    providerInstructions?: string;
    expiresAt?:            string;
};

// Tab screens stay mounted between bookings, so remount per payment attempt:
// otherwise the "already navigated" guard, try counter, timeout and last status
// of the previous payment would carry over into the next one.
export default function WaitingScreen() {
    const params = useLocalSearchParams<WaitingParams>();
    return <WaitingContent key={params.attempt ?? params.transactionId} {...params} />;
}

function WaitingContent({
    transactionId, bookingId, providerInstructions, expiresAt,
}: Partial<WaitingParams>) {
    const { t } = useTranslation();
    const navigation = useNavigation();
    const queryClient = useQueryClient();

    const verify          = useVerifyPayment();
    const pending         = useBookingFlowStore((s) => (s.pendingBooking?.id === bookingId ? s.pendingBooking : null));
    const setPending      = useBookingFlowStore((s) => s.setPendingBooking);

    // Kept here, not read from the last request: a new request clears that one's
    // result, which made the screen flicker between "failed" and "waiting".
    const [outcome, setOutcome] = useState<'failed' | 'timedOut' | null>(null);
    const [checkingNow, setCheckingNow] = useState(false); // "Check now" pressed
    const failedRef     = useRef(false);
    const timedOutRef   = useRef(false);
    const intervalRef   = useRef<ReturnType<typeof setInterval> | null>(null);
    const checkRef      = useRef<Promise<void> | null>(null); // the check in progress
    const navigatingRef = useRef(false); // guard: only navigate once
    const checkingRef   = useRef(false); // guard: only one in-flight confirmation check at a time

    // ── Expiry countdown ──────────────────────────────────────────────────────
    const [minutesLeft, setMinutesLeft] = useState<number | null>(null);

    useEffect(() => {
        if (!expiresAt) return;
        const tick = () => {
            const diff = Math.max(0, new Date(expiresAt).getTime() - Date.now());
            setMinutesLeft(Math.ceil(diff / 60_000));
        };
        tick();
        const id = setInterval(tick, 30_000);
        return () => clearInterval(id);
    }, [expiresAt]);

    // ── Navigate to confirmation — only once the SERVER says the booking is
    // actually confirmed. A payment-status poll succeeding or a deep link
    // arriving with `status=success` are both just *signals to go check* —
    // neither is treated as proof by itself. If the re-fetch fails or the
    // booking still isn't Confirmed, we stay here and let polling/manual
    // "Check now" retry, instead of showing a receipt for an unpaid booking.
    const goToConfirmation = useCallback(async () => {
        if (navigatingRef.current || checkingRef.current || !bookingId) return;

        checkingRef.current = true;
        try {
            const confirmed = await bookingRepository.detail(bookingId);
            if (confirmed.status !== 'Confirmed') return;
            void queryClient.invalidateQueries({ queryKey: ['bookings'] });
            // Not just invalidated: the confirmation screen must not start from
            // an older, unpaid copy.
            queryClient.setQueryData(bookingKeys.booking(bookingId), confirmed);
            // The user moved on meanwhile (maybe to another booking): My Trips
            // shows the ticket, don't pull them away.
            if (!navigation.isFocused()) return;

            navigatingRef.current = true;
            if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
            setPending(confirmed);
            router.replace('/(tabs)/booking/confirmation');
        } catch {
            // Could not verify with the server — do not navigate.
        } finally {
            checkingRef.current = false;
        }
    }, [bookingId, setPending, queryClient, navigation]);

    // ── Polling ───────────────────────────────────────────────────────────────
    // Runs only while this screen is shown (switching to the wallet app doesn't
    // count as leaving it).
    const stopPolling = useCallback(() => {
        if (intervalRef.current) clearInterval(intervalRef.current);
        intervalRef.current = null;
    }, []);

    // One check at a time: a slow answer is waited for, not dropped.
    const { mutateAsync: verifyPayment } = verify;
    const check = useCallback((): Promise<void> => {
        if (!transactionId || failedRef.current || navigatingRef.current) return Promise.resolve();
        checkRef.current ??= (async () => {
            try {
                const { status } = await verifyPayment(transactionId);
                if (status === 'Success') {
                    await goToConfirmation();
                } else if (FAILED_STATUSES.has(status)) {
                    failedRef.current = true;
                    stopPolling();
                    setOutcome('failed');
                }
            } catch {
                // No answer: the next check tries again.
            } finally {
                checkRef.current = null;
            }
        })();
        return checkRef.current;
    }, [transactionId, verifyPayment, goToConfirmation, stopPolling]);

    useFocusEffect(useCallback(() => {
        if (!transactionId || navigatingRef.current || failedRef.current || timedOutRef.current) return;
        let tries = 0;

        void check(); // at once, without waiting for the first interval

        intervalRef.current = setInterval(() => {
            tries += 1;
            if (tries < MAX_TRIES) { void check(); return; }
            stopPolling();
            // One last check before giving up, in case the payment landed just now.
            void check().then(() => {
                if (failedRef.current || navigatingRef.current) return;
                timedOutRef.current = true;
                setOutcome('timedOut');
            });
        }, POLL_INTERVAL_MS);

        return stopPolling;
    }, [transactionId, check, stopPolling]));

    async function checkNow() {
        setCheckingNow(true);
        await check();
        setCheckingNow(false);
    }

    // ── Deep-link listener (adrash://payment/callback) ────────────────────────
    useEffect(() => {
        const handler = ({ url }: { url: string }) => {
            try {
                const parsed = new URL(url);
                if (parsed.hostname === 'payment' && parsed.pathname === '/callback') {
                    const status = parsed.searchParams.get('status');
                    if (status === 'success') void goToConfirmation();
                }
            } catch { /* malformed URL — ignore */ }
        };

        const sub = Linking.addEventListener('url', handler);
        Linking.getInitialURL().then((url) => { if (url) handler({ url }); });
        return () => sub.remove();
    }, [goToConfirmation]);

    // ── UI ────────────────────────────────────────────────────────────────────
    const isFailed = outcome !== null;

    // Leaving doesn't cancel the payment, but paying again could start a second
    // one, so ask first. My Trips shows the ticket once the payment lands.
    useBackTo(() => {
        if (isFailed) { goToMyTrips(); return; }
        Alert.alert(
            t('booking.waiting.leave_title'),
            t('booking.waiting.leave_body'),
            [
                { text: t('booking.waiting.stay'), style: 'cancel' },
                { text: t('booking.waiting.leave'), style: 'destructive', onPress: () => goToMyTrips() },
            ],
        );
    });

    const instructions = (providerInstructions ?? '').trim();

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
          <View style={styles.inner}>
            <View style={styles.content}>
                {/* Icon */}
                <View style={[styles.iconRing, isFailed && styles.iconRingError]}>
                    {isFailed ? (
                        <Text style={styles.icon}>✕</Text>
                    ) : (
                        <ActivityIndicator size="large" color={Colors.brand.primary} />
                    )}
                </View>

                {/* Status title */}
                <Text style={[styles.heading, isFailed && styles.headingError]}>
                    {isFailed
                        ? t(outcome === 'timedOut' ? 'booking.waiting.timed_out' : 'booking.waiting.failed')
                        : t('booking.waiting.title')}
                </Text>

                <Text style={styles.sub}>
                    {isFailed
                        ? t(outcome === 'timedOut' ? 'booking.waiting.timed_out_body' : 'booking.waiting.failed_body')
                        : t('booking.waiting.message')}
                </Text>

                {/* Provider instructions (from initiate response) */}
                {!isFailed && instructions ? (
                    <View style={styles.instructionCard}>
                        <Text style={styles.instructionText}>{instructions}</Text>
                    </View>
                ) : null}

                {/* Expiry */}
                {!isFailed && minutesLeft !== null && minutesLeft > 0 ? (
                    <Text style={styles.expiry}>
                        {t('booking.waiting.expires_in', { minutes: minutesLeft })}
                    </Text>
                ) : null}

                {/* Booking reference */}
                {pending?.bookingReference ? (
                    <View style={styles.refCard}>
                        <Text style={styles.refLabel}>{t('common.booking_ref')}</Text>
                        <Text style={styles.refValue}>{pending.bookingReference}</Text>
                    </View>
                ) : null}

                {/* Manual check. Also after a timeout: the money may just be late. */}
                {outcome !== 'failed' && (
                    <Pressable
                        style={styles.verifyBtn}
                        onPress={() => void checkNow()}
                        disabled={checkingNow}
                    >
                        {checkingNow ? (
                            <ActivityIndicator color={Colors.brand.primary} />
                        ) : (
                            <Text style={styles.verifyBtnText}>{t('booking.waiting.check_now')}</Text>
                        )}
                    </Pressable>
                )}

                {/* Timeout / failed retry */}
                {isFailed && (
                    <Pressable
                        style={styles.retryBtn}
                        onPress={() => router.replace('/(tabs)/booking/payment')}
                    >
                        <Text style={styles.retryBtnText}>{t('booking.waiting.other_method')}</Text>
                    </Pressable>
                )}
            </View>
          </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.brand.primaryDark },
    inner:     { flex: 1, backgroundColor: Colors.background.secondary },
    content: {
        flex: 1, alignItems: 'center', justifyContent: 'center',
        padding: Spacing['2xl'], gap: Spacing.lg,
    },
    iconRing: {
        width: 80, height: 80, borderRadius: 40,
        backgroundColor: Colors.brand.primaryTint,
        alignItems: 'center', justifyContent: 'center',
        ...Shadow.sm,
    },
    iconRingError: { backgroundColor: Colors.semantic.errorLight },
    icon:         { fontSize: 36, color: Colors.semantic.error, fontWeight: '800' },
    heading:      { fontSize: 22, fontWeight: '900', color: Colors.text.primary, textAlign: 'center' },
    headingError: { color: Colors.semantic.error },
    sub:          { fontSize: 14, color: Colors.text.tertiary, textAlign: 'center', lineHeight: 20 },

    instructionCard: {
        backgroundColor: Colors.semantic.infoLight,
        borderRadius: BorderRadius.lg,
        padding: Spacing.md,
        width: '100%',
    },
    instructionText: { fontSize: 13, color: Colors.semantic.info, lineHeight: 20, textAlign: 'center' },

    expiry: {
        fontSize: 12, color: Colors.text.tertiary, fontWeight: '600',
    },

    refCard: {
        backgroundColor: Colors.background.primary,
        borderRadius: BorderRadius.lg,
        paddingVertical: Spacing.md,
        paddingHorizontal: Spacing.xl,
        alignItems: 'center',
        ...Shadow.sm,
    },
    refLabel: { fontSize: 11, color: Colors.text.tertiary, fontWeight: '600', letterSpacing: 0.5 },
    refValue: { fontSize: 18, fontWeight: '800', color: Colors.text.primary, marginTop: 2 },

    verifyBtn: {
        borderWidth: 1.5, borderColor: Colors.brand.primary,
        borderRadius: BorderRadius.lg,
        paddingVertical: 12, paddingHorizontal: Spacing.xl,
        minWidth: 160, alignItems: 'center',
    },
    verifyBtnText: { color: Colors.brand.primary, fontWeight: '700' },

    retryBtn: {
        backgroundColor: Colors.semantic.error,
        borderRadius: BorderRadius.lg,
        paddingVertical: 14, paddingHorizontal: Spacing.xl,
        alignItems: 'center',
    },
    retryBtnText: { color: Colors.neutral.white, fontWeight: '700' },
});
