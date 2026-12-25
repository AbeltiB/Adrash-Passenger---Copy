import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { ethiopiaDate } from '@/lib/ethiopiaTime';

/** Today's date in Ethiopia. Updates at midnight and when the app is reopened. */
export function useToday(): string {
    const [today, setToday] = useState(() => ethiopiaDate());

    useEffect(() => {
        const update = () => setToday(ethiopiaDate());
        const timer = setInterval(update, 30_000);
        const sub = AppState.addEventListener('change', (state) => { if (state === 'active') update(); });
        return () => { clearInterval(timer); sub.remove(); };
    }, []);

    return today;
}
