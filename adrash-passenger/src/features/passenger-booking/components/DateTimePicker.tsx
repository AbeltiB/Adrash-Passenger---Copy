// src/features/passenger-booking/components/DateTimePicker.tsx
//
// Date + time picker in the app's language: Ethiopian calendar and clock (four
// periods) for Amharic and Tigrinya, Gregorian 12-hour for the others.
//
// Values are always Gregorian, on Ethiopian time: date = "YYYY-MM-DD",
// time = "HH:MM" (24h).

import { useCallback, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius, Shadow } from '@/constants';
import { useToday } from '@/hooks/useToday';
import { addDays, ethiopiaMs, ethiopiaParts } from '@/lib/ethiopiaTime';
import {
    calendarNames, greg24ToEthHour, greg24ToEthPeriod, greg24To12h, toEthiopian,
} from '@/lib/ethiopianCalendar';
import { formatDayForLang, formatMonthYear, formatTimeForLang } from '@/utils/date';

const AM_PERIOD_HOURS: ReadonlyArray<ReadonlyArray<number>> = [
    [12, 1, 2, 3, 4, 5],   // ጥዋት
    [6, 7, 8, 9, 10, 11],  // ቀን
    [12, 1, 2, 3, 4, 5],   // ምሽት
    [6, 7, 8, 9, 10, 11],  // ሌሊት
];

const STD_HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES   = [0, 15, 30, 45];

// ─── Time conversion helpers ──────────────────────────────────────────────────

// Ethiopian hour + period index → Gregorian 24h
function ethToGreg24(ethH: number, period: number): number {
    switch (period) {
        case 0: return (ethH % 12) + 6;      // ጥዋት: 12→6, 1→7 … 5→11
        case 1: return ethH + 6;               // ቀን:  6→12 … 11→17
        case 2: return ((ethH % 12) + 18) % 24; // ምሽት: 12→18 … 5→23
        case 3: return (ethH + 18) % 24;       // ሌሊት: 6→0 … 11→5
        default: return (ethH % 12) + 6;
    }
}

// Gregorian 24h → standard AM(0)/PM(1)
function greg24ToAmPm(h: number): number { return h < 12 ? 0 : 1; }

// Standard 12h + AM/PM → Gregorian 24h
function std12ToGreg24(h12: number, period: number): number {
    return period === 0
        ? h12 === 12 ? 0  : h12
        : h12 === 12 ? 12 : h12 + 12;
}

// ─── Component ────────────────────────────────────────────────────────────────

export interface DateTimePickerProps {
    date: string;   // YYYY-MM-DD (Gregorian)
    time: string;   // HH:MM (24h Gregorian)
    onChange: (date: string, time: string) => void;
}

export function DateTimePicker({ date, time, onChange }: DateTimePickerProps) {
    const { t, i18n } = useTranslation();
    const lang    = i18n.language ?? 'en';
    const { ethiopian, periods, days } = calendarNames(lang);
    const today   = useToday();
    const insets  = useSafeAreaInsets();

    const [open,         setOpen]         = useState(false);
    const [pickerDate,   setPickerDate]   = useState(date);
    const [pickerPeriod, setPickerPeriod] = useState(0);
    const [pickerHour,   setPickerHour]   = useState(9);
    const [pickerMinute, setPickerMinute] = useState(0);

    const dateOptions = Array.from({ length: 14 }, (_, i) => addDays(today, i));

    const openPicker = useCallback(() => {
        setPickerDate(date < today ? today : date);
        // Down to the quarter hour: rounding up could skip a departure.
        const [h = 0, m = 0] = time.split(':').map(Number);
        if (ethiopian) {
            setPickerPeriod(greg24ToEthPeriod(h));
            setPickerHour(greg24ToEthHour(h));
        } else {
            setPickerPeriod(greg24ToAmPm(h));
            setPickerHour(greg24To12h(h));
        }
        setPickerMinute(Math.floor(m / 15) * 15);
        setOpen(true);
    }, [date, time, ethiopian, today]);

    const onPeriodChange = useCallback((p: number) => {
        setPickerPeriod(p);
        const valid = ethiopian ? (AM_PERIOD_HOURS[p] ?? STD_HOURS) : STD_HOURS;
        if (!valid.includes(pickerHour)) setPickerHour(valid[0] ?? 1);
    }, [ethiopian, pickerHour]);

    const confirm = useCallback(() => {
        let h24: number;
        if (ethiopian) {
            h24 = ((ethToGreg24(pickerHour, pickerPeriod)) % 24 + 24) % 24;
        } else {
            h24 = std12ToGreg24(pickerHour, pickerPeriod);
        }
        onChange(pickerDate, `${String(h24).padStart(2, '0')}:${String(pickerMinute).padStart(2, '0')}`);
        setOpen(false);
    }, [ethiopian, pickerHour, pickerPeriod, pickerMinute, pickerDate, onChange]);

    const validHours = ethiopian ? (AM_PERIOD_HOURS[pickerPeriod] ?? STD_HOURS) : STD_HOURS;

    // ── Date chip renderer ──────────────────────────────────────────────────
    function renderDateChip(dateStr: string) {
        const { year, month, day, dow } = ethiopiaParts(ethiopiaMs(dateStr));
        const active = dateStr === pickerDate;
        const topLabel    = days[dow] ?? '';
        const bottomLabel = ethiopian ? toEthiopian(year, month, day).day : day;

        return (
            <Pressable
                key={dateStr}
                style={[styles.dateChip, active && styles.dateChipActive]}
                onPress={() => setPickerDate(dateStr)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
            >
                <Text style={[styles.dateChipTop, active && styles.dateChipActiveText]}>{topLabel}</Text>
                <Text style={[styles.dateChipBot, active && styles.dateChipActiveText]}>{bottomLabel}</Text>
            </Pressable>
        );
    }

    return (
        <>
            {/* ── Display trigger ── */}
            <Pressable style={styles.trigger} onPress={openPicker} accessibilityRole="button">
                <View style={styles.triggerContent}>
                    <Text style={styles.triggerLabel}>{t('home.date_time')}</Text>
                    <Text style={styles.triggerValue} numberOfLines={1}>
                        {formatDayForLang(ethiopiaMs(date), lang)}{'  ·  '}{formatTimeForLang(ethiopiaMs(date, time), lang)}
                    </Text>
                </View>
                <Text style={styles.calIcon}>📅</Text>
            </Pressable>

            {/* ── Bottom-sheet modal ── */}
            <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
                <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
                    <Pressable
                        style={[styles.sheet, { paddingBottom: Math.max(Spacing['3xl'], insets.bottom + Spacing.lg) }]}
                        onPress={(e) => e.stopPropagation()}
                    >

                        {/* Header */}
                        <View style={styles.sheetHeader}>
                            <Text style={styles.sheetTitle}>{t('booking.date_picker.title')}</Text>
                            <Pressable onPress={() => setOpen(false)} style={styles.closeBtn}>
                                <Text style={styles.closeBtnText}>✕</Text>
                            </Pressable>
                        </View>

                        {/* ── DATE ── */}
                        <Text style={styles.sectionLabel}>{t('booking.date_picker.select_date')}</Text>
                        <Text style={styles.monthYear}>{formatMonthYear(ethiopiaMs(pickerDate), lang)}</Text>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.dateRow}
                        >
                            {dateOptions.map(renderDateChip)}
                        </ScrollView>

                        {/* ── TIME ── */}
                        <Text style={[styles.sectionLabel, styles.timeSectionLabel]}>
                            {t('booking.date_picker.select_time')}
                        </Text>

                        {/* Period tabs */}
                        <View style={styles.periodRow}>
                            {periods.map((label, i) => (
                                <Pressable
                                    key={label}
                                    style={[styles.periodBtn, pickerPeriod === i && styles.periodBtnActive]}
                                    onPress={() => onPeriodChange(i)}
                                >
                                    <Text style={[styles.periodText, pickerPeriod === i && styles.periodTextActive]}>
                                        {label}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>

                        {/* Hour chips */}
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.hourRow}
                        >
                            {validHours.map((h) => (
                                <Pressable
                                    key={h}
                                    style={[styles.hourChip, pickerHour === h && styles.hourChipActive]}
                                    onPress={() => setPickerHour(h)}
                                >
                                    <Text style={[styles.hourText, pickerHour === h && styles.hourTextActive]}>
                                        {h}
                                    </Text>
                                </Pressable>
                            ))}
                        </ScrollView>

                        {/* Minute chips */}
                        <View style={styles.minuteRow}>
                            {MINUTES.map((m) => (
                                <Pressable
                                    key={m}
                                    style={[styles.minuteChip, pickerMinute === m && styles.minuteChipActive]}
                                    onPress={() => setPickerMinute(m)}
                                >
                                    <Text style={[styles.minuteText, pickerMinute === m && styles.minuteTextActive]}>
                                        :{String(m).padStart(2, '0')}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>

                        {/* Confirm */}
                        <Pressable style={styles.confirmBtn} onPress={confirm} accessibilityRole="button">
                            <Text style={styles.confirmText}>{t('booking.date_picker.confirm')}</Text>
                        </Pressable>

                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    // Trigger button
    trigger: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderWidth: 1,
        borderColor: Colors.border.medium,
        borderRadius: BorderRadius.md,
        paddingHorizontal: Spacing.md,
        paddingVertical: Spacing.md,
        backgroundColor: Colors.background.primary,
        gap: Spacing.sm,
    },
    triggerContent: { flex: 1, gap: 3 },
    triggerLabel:   { color: Colors.text.tertiary, fontWeight: '700', fontSize: 11, letterSpacing: 0.4 },
    triggerValue:   { color: Colors.text.primary, fontWeight: '600', fontSize: 14 },
    calIcon:        { fontSize: 18 },

    // Backdrop + sheet
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.45)',
        justifyContent: 'flex-end',
    },
    sheet: {
        backgroundColor: Colors.background.primary,
        borderTopLeftRadius:  BorderRadius['2xl'],
        borderTopRightRadius: BorderRadius['2xl'],
        padding: Spacing.xl,
        gap: Spacing.md,
        ...Shadow.lg,
    },

    // Sheet header
    sheetHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: Spacing.xs,
    },
    sheetTitle:   { fontSize: 18, fontWeight: '900', color: Colors.text.primary },
    closeBtn:     { padding: 6 },
    closeBtnText: { fontSize: 18, color: Colors.text.tertiary, fontWeight: '700' },

    // Section labels
    sectionLabel: {
        fontSize: 11,
        fontWeight: '700',
        color: Colors.text.tertiary,
        letterSpacing: 0.7,
        textTransform: 'uppercase',
    },
    timeSectionLabel: { marginTop: Spacing.sm },
    monthYear: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.text.secondary,
        marginTop: -Spacing.xs,
    },

    // Date chips
    dateRow: { gap: Spacing.sm, paddingVertical: Spacing.xs },
    dateChip: {
        alignItems: 'center',
        justifyContent: 'center',
        width: 50,
        paddingVertical: Spacing.sm,
        borderRadius: BorderRadius.lg,
        borderWidth: 1.5,
        borderColor: Colors.border.light,
        gap: 3,
    },
    dateChipActive:     { borderColor: Colors.brand.primary, backgroundColor: Colors.brand.primary },
    dateChipTop:        { fontSize: 11, fontWeight: '700', color: Colors.text.tertiary },
    dateChipBot:        { fontSize: 16, fontWeight: '800', color: Colors.text.primary },
    dateChipActiveText: { color: Colors.neutral.white },

    // Period tabs
    periodRow: { flexDirection: 'row', gap: Spacing.sm },
    periodBtn: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: BorderRadius.md,
        borderWidth: 1.5,
        borderColor: Colors.border.light,
        alignItems: 'center',
        backgroundColor: Colors.background.secondary,
    },
    periodBtnActive:  { borderColor: Colors.brand.primary, backgroundColor: Colors.brand.primaryTint },
    periodText:       { fontWeight: '700', color: Colors.text.secondary, fontSize: 13 },
    periodTextActive: { color: Colors.brand.primary },

    // Hour chips
    hourRow: { gap: Spacing.sm, paddingVertical: Spacing.xs },
    hourChip: {
        width: 46,
        height: 46,
        borderRadius: BorderRadius.md,
        borderWidth: 1.5,
        borderColor: Colors.border.light,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.background.secondary,
    },
    hourChipActive:  { borderColor: Colors.brand.primary, backgroundColor: Colors.brand.primary },
    hourText:        { fontSize: 15, fontWeight: '700', color: Colors.text.primary },
    hourTextActive:  { color: Colors.neutral.white },

    // Minute chips
    minuteRow: { flexDirection: 'row', gap: Spacing.sm },
    minuteChip: {
        flex: 1,
        paddingVertical: 13,
        borderRadius: BorderRadius.md,
        borderWidth: 1.5,
        borderColor: Colors.border.light,
        alignItems: 'center',
        backgroundColor: Colors.background.secondary,
    },
    minuteChipActive:  { borderColor: Colors.brand.primary, backgroundColor: Colors.brand.primaryTint },
    minuteText:        { fontWeight: '700', color: Colors.text.secondary, fontSize: 15 },
    minuteTextActive:  { color: Colors.brand.primary, fontWeight: '800' },

    // Confirm button
    confirmBtn: {
        backgroundColor: Colors.brand.primary,
        borderRadius: BorderRadius.lg,
        paddingVertical: 15,
        alignItems: 'center',
        marginTop: Spacing.sm,
        ...Shadow.sm,
    },
    confirmText: { color: Colors.neutral.white, fontWeight: '800', fontSize: 16 },
});
