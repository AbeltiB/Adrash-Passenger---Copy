// A strip above the whole app while the phone has no connection. It takes its
// own space instead of covering the screen, so the back button stays usable.

import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import NetInfo from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing } from '../../constants';

export function OfflineBanner() {
    const { t } = useTranslation();
    const { top } = useSafeAreaInsets();
    const [offline, setOffline] = useState(false);

    // Only a definite "no": the state is unknown (null) at first. Reachability
    // is left out, as it depends on Google's servers rather than ours.
    useEffect(() => NetInfo.addEventListener((s) => setOffline(s.isConnected === false)), []);

    if (!offline) return null;
    return (
        <View style={[styles.banner, { paddingTop: top + Spacing.xs }]} accessibilityLiveRegion="polite">
            <Text style={styles.icon}>📵</Text>
            <Text style={styles.text}>{t('common.network_error')}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    banner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: Spacing.sm,
        backgroundColor: Colors.semantic.error,
        paddingBottom: Spacing.xs,
        paddingHorizontal: Spacing.base,
    },
    icon: { fontSize: 16 },
    text: {
        color: Colors.neutral.white,
        fontWeight: '700',
        fontSize: 13,
        textAlign: 'center',
    },
});