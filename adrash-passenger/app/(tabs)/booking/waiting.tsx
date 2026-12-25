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
import { useVerifyPayment } from '@/features/passenger-booking/hooks/usePassengerBooking';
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

    const triesRef    = useRef(0);
    const [timedOut,  setTimedOut]  = useState(false);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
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
            void queryClient.invalidateQueries({ queryKey: ['booking', bookingId] });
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
    useFocusEffect(useCallback(() => {
        if (!transactionId || navigatingRef.current) return;
        const txnId = transactionId;
        triesRef.current = 0;

        function stopPolling() {
            if (intervalRef.current) clearInterval(intervalRef.current);
            intervalRef.current = null;
        }

        function doVerify() {
            verify.mutate(txnId, {
                onSuccess: (txn) => {
                    if (txn.status === 'Success') void goToConfirmation();
                    else if (FAILED_STATUSES.has(txn.status)) stopPolling();
                },
            });
        }

        // Immediate first check — no 4-second wait on arrival
        doVerify();

        intervalRef.current = setInterval(() => {
            triesRef.current += 1;
            if (triesRef.current >= MAX_TRIES) {
                stopPolling();
                // One last authoritative check before declaring a timeout —
                // avoids telling the user "timed out" if the payment actually
                // landed right as the poll window closed.
                verify.mutate(txnId, {
                    onSuccess: (txn) => {
                        if (txn.status === 'Success') void goToConfirmation();
                        else setTimedOut(true);
                    },
                    onError: () => setTimedOut(true),
                });
                return;
            }
            doVerify();
        }, POLL_INTERVAL_MS);

        return stopPolling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transactionId, goToConfirmation]));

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
    const status   = verify.data?.status ?? 'Pending';
    const isFailed = FAILED_STATUSES.has(status) || timedOut;

    // ── Back-navigation guard while payment is still in flight ────────────────
    // Leaving mid-poll doesn't cancel anything server-side — it just risks the
    // user tapping "Pay" again from an earlier screen and starting a second
    // transaction for the same booking. Once failed/timed out there's nothing
    // left to protect, so back navigation is allowed through freely.
    useEffect(() => {
        if (isFailed) return;

        const sub = navigation.addListener('beforeRemove', (e) => {
            e.preventDefault();
            Alert.alert(
                'Payment in progress',
                'Your payment is still being confirmed. Leaving now could cause issues if you try paying again. Are you sure you want to leave?',
                [
                    { text: 'Stay', style: 'cancel' },
                    {
                        text: 'Leave anyway',
                        style: 'destructive',
                        onPress: () => navigation.dispatch(e.data.action),
                    },
                ],
            );
        });
        return sub;
    }, [navigation, isFailed]);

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
                        ? (timedOut ? 'Payment timed out' : `Payment ${status.toLowerCase()}`)
                        : t('booking.waiting.title')}
                </Text>

                <Text style={styles.sub}>
                    {isFailed
                        ? 'The payment did not complete. Please try again.'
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
                        Expires in {minutesLeft} min
                    </Text>
                ) : null}

                {/* Booking reference */}
                {pending?.bookingReference ? (
                    <View style={styles.refCard}>
                        <Text style={styles.refLabel}>Booking ref</Text>
                        <Text style={styles.refValue}>{pending.bookingReference}</Text>
                    </View>
                ) : null}

                {/* Manual verify */}
                {!isFailed && (
                    <Pressable
                        style={styles.verifyBtn}
                        onPress={() => transactionId && verify.mutate(transactionId, {
                            onSuccess: (txn) => { if (txn.status === 'Success') void goToConfirmation(); },
                        })}
                        disabled={verify.isPending}
                    >
                        {verify.isPending ? (
                            <ActivityIndicator color={Colors.brand.primary} />
                        ) : (
                            <Text style={styles.verifyBtnText}>Check now</Text>
                        )}
                    </Pressable>
                )}

                {/* Timeout / failed retry */}
                {isFailed && (
                    <Pressable
                        style={styles.retryBtn}
                        onPress={() => router.replace('/(tabs)/booking/payment')}
                    >
                        <Text style={styles.retryBtnText}>Try a different method</Text>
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
