import { useMutation } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { apiClient, refreshAccessToken } from '../../../api/client';
import { ENDPOINTS } from '../../../api/endpoints';
import { clearAllSecureData, getRefreshToken } from '../utils/token';
import { useAuthStore } from '../store/authStore';
import { useBookingFlowStore } from '../../passenger-booking/store/bookingFlowStore';
import { rememberAgreement } from '../../agreements/afterSignIn';
import { queryClient } from '../../../lib/queryClient';
import { removeKey } from '../../../lib/storage';
import { MMKVKeys } from '../../../constants/mmkvKeys';

/** Tells the server to stop accepting this session's refresh token. */
async function revokeSession(): Promise<void> {
    const refreshToken = await getRefreshToken();
    // Signing out must not hang on a bad connection.
    await apiClient.post(ENDPOINTS.AUTH.LOGOUT, { refreshToken }, { timeout: 10_000 });
}

/**
 * Handles graceful logout: notifies backend, then clears everything local —
 * tokens, device token/phone, cached passenger/booking PII, and react-query
 * cache. This is a shared device's only real reset point: if a different
 * person signs in next, nothing from this session should still be readable
 * or pre-filled for them.
 */
export function useLogout() {
    const { logout } = useAuthStore();

    return useMutation<void, unknown, void>({
        mutationFn: async () => {
            try {
                await revokeSession();
            } catch (err) {
                // Access token expired. Refreshing replaces the refresh token
                // too, so send the new one instead of repeating the request.
                if (!isAxiosError(err) || err.response?.status !== 401) throw err;
                await refreshAccessToken();
                await revokeSession();
            }
        },
        onSettled: async () => {
            await clearAllSecureData();
            logout();
            rememberAgreement(null);
            useBookingFlowStore.getState().resetFlow();
            removeKey(MMKVKeys.PIN_HAS_BEEN_SET);
            queryClient.clear();
        },
    });
}
