import { useCallback, useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

/**
 * Back behaviour for the hidden screens inside (tabs).
 *
 * They are tab screens, not a stack, so router.back() always lands on Home.
 * Each one therefore names its own previous screen. The returned function is
 * for the header arrow; Android's back button and gesture do the same thing.
 */
export function useBackTo(goBack: () => void): () => void {
    const latest = useRef(goBack);
    useEffect(() => { latest.current = goBack; });

    useFocusEffect(useCallback(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            latest.current();
            return true;
        });
        return () => sub.remove();
    }, []));

    return goBack;
}

export type TripsTab = 'upcoming' | 'active' | 'past';

/** Opens My Trips on the given tab, even if it is already open on another one. */
export function goToMyTrips(tab: TripsTab = 'upcoming'): void {
    router.navigate({
        pathname: '/(tabs)/my-trips',
        params: { tab, at: String(Date.now()) }, // `at` makes every visit distinct
    });
}
