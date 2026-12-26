import { useState } from 'react';

/**
 * For RefreshControl. The spinner only answers a pull by the user, not the
 * refreshes the app does by itself.
 */
export function usePullToRefresh(refresh: () => Promise<unknown>) {
    const [refreshing, setRefreshing] = useState(false);

    async function onRefresh() {
        setRefreshing(true);
        try { await refresh(); } finally { setRefreshing(false); }
    }

    return { refreshing, onRefresh: () => void onRefresh() };
}
