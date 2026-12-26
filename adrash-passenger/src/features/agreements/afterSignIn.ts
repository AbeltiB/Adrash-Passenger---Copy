// The first agreement screen comes before sign-in, but the API only records an
// acceptance for a signed-in user. So the "I agree" is kept in memory and sent
// right after sign-in, instead of failing or asking the user twice.

import { router } from 'expo-router';
import { apiClient, markAgreementAccepted } from '../../api/client';
import { ENDPOINTS } from '../../api/endpoints';
import { useAuthStore } from '../auth/store/authStore';
import { forgetPassengerData } from '../../lib/savedData';

let agreedVersion: string | null = null;

/** The user agreed to this version before signing in (null: forget it). */
export function rememberAgreement(version: string | null): void {
    agreedVersion = version;
}

/**
 * Sends the remembered acceptance if the server needs one. Returns true when
 * the user still has to accept, e.g. because the terms changed meanwhile.
 */
export async function stillNeedsAgreement(required: boolean): Promise<boolean> {
    if (!required) return false;
    if (!agreedVersion) return true;
    try {
        await apiClient.post(ENDPOINTS.AGREEMENTS.ACCEPT, {
            agreementType: 'Passenger', documentVersion: agreedVersion,
        });
    } catch {
        return true;
    }
    markAgreementAccepted();
    useAuthStore.getState().acceptAgreement(agreedVersion);
    return false;
}

/** Last step of sign-in: the app, or the agreement screen first. */
export function enterApp(needsAgreement: boolean): void {
    // A session can also end without a sign-out, e.g. expired at the start.
    forgetPassengerData();
    agreedVersion = null;
    if (needsAgreement) {
        router.replace({ pathname: '/(auth)/agreement', params: { reaccept: '1', next: 'tabs' } });
    } else {
        router.replace('/(tabs)');
    }
}
