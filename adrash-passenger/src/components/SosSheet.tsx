// SOS options. Adrash has no emergency backend, so this only offers calls and
// messages the passenger makes from their own phone, and says so.

import { Alert, Linking, Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Colors, Spacing, BorderRadius } from '@/constants';
import { AMBULANCE_NUMBER, POLICE_NUMBER } from '@/constants/emergency';

interface SosSheetProps {
    visible:      boolean;
    onClose:      () => void;
    driverPhone?: string | undefined;
    /** Trip facts to send to family or friends: route, plate, map link. */
    shareText:    string;
}

export function SosSheet({ visible, onClose, driverPhone, shareText }: SosSheetProps) {
    const { t } = useTranslation();

    function call(number: string) {
        // Without a phone app the call fails: show the number to dial elsewhere.
        Linking.openURL(`tel:${number}`).catch(() => Alert.alert(number));
    }

    const actions = [
        { label: t('sos.call_police'),    detail: POLICE_NUMBER,    onPress: () => call(POLICE_NUMBER) },
        { label: t('sos.call_ambulance'), detail: AMBULANCE_NUMBER, onPress: () => call(AMBULANCE_NUMBER) },
        ...(driverPhone
            ? [{ label: t('sos.call_driver'), detail: driverPhone, onPress: () => call(driverPhone) }]
            : []),
    ];

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.backdrop}>
                <SafeAreaView style={styles.sheet} edges={['bottom']}>
                    <Text style={styles.title}>{t('sos.title')}</Text>
                    <Text style={styles.note}>{t('sos.note')}</Text>

                    {actions.map((a) => (
                        <Pressable key={a.detail} style={styles.callBtn} onPress={a.onPress} accessibilityRole="button">
                            <Text style={styles.callText}>📞  {a.label}</Text>
                            <Text style={styles.callText}>{a.detail}</Text>
                        </Pressable>
                    ))}

                    <Pressable
                        style={styles.shareBtn}
                        onPress={() => { Share.share({ message: shareText }).catch(() => { /* closed */ }); }}
                        accessibilityRole="button"
                    >
                        <Text style={styles.shareText}>📍  {t('sos.share_trip')}</Text>
                    </Pressable>

                    <Pressable style={styles.closeBtn} onPress={onClose} accessibilityRole="button">
                        <Text style={styles.closeText}>{t('common.close')}</Text>
                    </Pressable>
                </SafeAreaView>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
    sheet: {
        backgroundColor: Colors.background.primary,
        borderTopLeftRadius: BorderRadius.xl, borderTopRightRadius: BorderRadius.xl,
        padding: Spacing.lg, gap: Spacing.md,
    },
    title: { fontSize: 20, fontWeight: '900', color: Colors.semantic.error },
    note:  { fontSize: 13, lineHeight: 19, color: Colors.text.secondary },
    callBtn: {
        flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
        minHeight: 56, paddingHorizontal: Spacing.lg,
        backgroundColor: Colors.semantic.error, borderRadius: BorderRadius.lg,
    },
    callText: { color: Colors.neutral.white, fontWeight: '800', fontSize: 16 },
    shareBtn: {
        minHeight: 56, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1.5, borderColor: Colors.brand.primary, borderRadius: BorderRadius.lg,
    },
    shareText: { color: Colors.brand.primary, fontWeight: '800', fontSize: 16 },
    closeBtn:  { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    closeText: { color: Colors.text.secondary, fontWeight: '700', fontSize: 15 },
});
