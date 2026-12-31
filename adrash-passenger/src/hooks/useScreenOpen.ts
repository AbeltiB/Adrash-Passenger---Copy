// src/hooks/useScreenOpen.ts
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

/**
 * False while another screen is shown. The booking screens are hidden tabs, so
 * they stay mounted after the passenger leaves them: use this to drop what takes
 * a lot of memory, such as a map.
 */
export function useScreenOpen(): boolean {
    const [open, setOpen] = useState(true);
    useFocusEffect(useCallback(() => {
        setOpen(true);
        return () => setOpen(false);
    }, []));
    return open;
}
