// src/api/client.ts
// Axios instance with:
//   • Bearer token injection
//   • 401 → token refresh → retry
//   • 403 Auth.AgreementUpdateRequired → redirect to re-accept screen
//
// IMPORTANT: This file must NOT import MMKV at the top level.
// All MMKV access goes through the lazy helpers in features/auth/utils/token.ts

import axios, {
    AxiosError,
    AxiosInstance,
    AxiosResponse,
    InternalAxiosRequestConfig,
} from 'axios';
import { router } from 'expo-router';
import { ENDPOINTS } from './endpoints';
import {
    clearTokens,
    getAccessToken,
    getRefreshToken,
    storeTokens,
} from '../features/auth/utils/token';
import { normalizeTokenPair } from '../features/auth/utils/tokenPair';
import type { AuthTokens } from '../types';

const RAW_API_BASE = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://api.adrash.et';

function trimTrailingSlash(url: string): string {
    return url.replace(/\/+$/, '');
}

export const API_ORIGIN = trimTrailingSlash(RAW_API_BASE).replace(/\/api\/v1$/i, '');
export const API_V1_BASE = `${API_ORIGIN}/api/v1`;

// ── Lazy auth store access (avoids circular deps + MMKV init order issues) ───
function getAuthStore() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
    return require('../features/auth/store/authStore').useAuthStore;
}

// ── Token refresh ─────────────────────────────────────────────────────────────

/**
 * The server definitively refused the refresh token (or there is none), so the
 * user has to sign in again. Every other refresh failure (offline, timeout,
 * 5xx) is temporary and must NOT end the session.
 */
export class SessionExpiredError extends Error {
    constructor() {
        super('Session expired');
        this.name = 'SessionExpiredError';
    }
}

function isRefreshRejected(err: unknown): boolean {
    if (!axios.isAxiosError(err)) return false;
    const status = err.response?.status;
    if (status === 400 || status === 401) return true;
    // A bare 403 can come from a firewall or captive portal; only trust one
    // that carries the API's own error code.
    const code = (err.response?.data as { code?: unknown } | undefined)?.code;
    return status === 403 && typeof code === 'string';
}

async function requestNewTokens(): Promise<AuthTokens> {
    const rt = await getRefreshToken();
    if (!rt) throw new SessionExpiredError();

    let body: unknown;
    try {
        const res = await axios.post<unknown>(
            `${API_V1_BASE}${ENDPOINTS.AUTH.REFRESH}`,
            { refreshToken: rt },
            {
                timeout: 30_000,
                headers: {
                    'Content-Type': 'application/json',
                    Accept:         'application/json',
                },
            },
        );
        body = res.data;
    } catch (err) {
        // Only the token we actually sent was refused. If the user signed in
        // again meanwhile, the newer session is still good.
        if (isRefreshRejected(err) && (await getRefreshToken()) === rt) {
            throw new SessionExpiredError();
        }
        throw err;
    }

    const tokens = normalizeTokenPair((body as { data?: unknown } | null)?.data ?? body);
    if (!tokens) throw new Error('Unexpected token refresh response');

    // Signed out (or in as someone else) while this was in flight: storing the
    // result now would bring the old session back.
    if ((await getRefreshToken()) !== rt) throw new Error('Session changed during refresh');

    await storeTokens(tokens);
    return tokens;
}

// Refresh tokens rotate, so two parallel refreshes would make the second one
// fail and sign the user out. Everyone (splash, 401 interceptor, SignalR)
// shares a single in-flight call.
let refreshInFlight: Promise<AuthTokens> | null = null;

export function refreshAccessToken(): Promise<AuthTokens> {
    refreshInFlight ??= requestNewTokens().finally(() => { refreshInFlight = null; });
    return refreshInFlight;
}

async function endSession(): Promise<void> {
    await clearTokens();
    const auth = getAuthStore().getState();
    if (!auth.isAuthenticated) return; // another failed request already did this
    auth.logout();
    router.replace('/(auth)/phone');
}

// ── Agreement redirect guard ──────────────────────────────────────────────────
// Prevents a race condition where a 403 fires in the brief window between
// the user accepting the agreement and the server registering that acceptance.
// Call markAgreementAccepted() from the agreement screen's onSuccess handler.
let _agreementJustAccepted = false;
export function markAgreementAccepted() {
    _agreementJustAccepted = true;
    // Clear after 30 s — long enough to cover any server propagation delay.
    setTimeout(() => { _agreementJustAccepted = false; }, 30_000);
}

const AGREEMENT_RETRIES  = 3;
const AGREEMENT_RETRY_MS = 1_500;

// Several requests usually fail together: open the agreement screen once.
let lastAgreementRedirect = 0;
function openAgreement() {
    if (Date.now() - lastAgreementRedirect < 3_000) return;
    lastAgreementRedirect = Date.now();
    router.replace({
        pathname: '/(auth)/agreement',
        params:   { reaccept: '1', next: 'tabs' },
    });
}

// ── Axios instance ────────────────────────────────────────────────────────────
export const apiClient: AxiosInstance = axios.create({
    baseURL: API_V1_BASE,
    timeout: 30_000,
    headers: {
        'Content-Type': 'application/json',
        Accept:         'application/json',
    },
});

// ── Request interceptor: attach access token ──────────────────────────────────
apiClient.interceptors.request.use(
    async (cfg: InternalAxiosRequestConfig) => {
        const token = await getAccessToken();
        if (token) cfg.headers.Authorization = `Bearer ${token}`;
        return cfg;
    },
    (err) => Promise.reject(err),
);

// ── Response interceptor ──────────────────────────────────────────────────────
apiClient.interceptors.response.use(
    (res: AxiosResponse) => res,

    async (err: AxiosError) => {
        const original = err.config as InternalAxiosRequestConfig & {
            _retry?: boolean;
            _agreementTries?: number;
        };

        // ── 403: Agreement update required ────────────────────────────────────
        // The server returns this when the passenger hasn't accepted the latest
        // T&C version.  We redirect to the agreement screen (re-accept mode).
        // The request itself still fails: a promise that never settles would
        // leave its screen loading forever. Accepting refetches everything.
        const errorCode = (err.response?.data as Record<string, unknown>)?.code;
        if (
            err.response?.status === 403 &&
            errorCode === 'Auth.AgreementUpdateRequired'
        ) {
            // Just accepted: the server may need a moment to register it.
            const tries = original?._agreementTries ?? 0;
            if (_agreementJustAccepted && original && tries < AGREEMENT_RETRIES) {
                original._agreementTries = tries + 1;
                await new Promise((resolve) => setTimeout(resolve, AGREEMENT_RETRY_MS));
                return apiClient(original);
            }
            if (!_agreementJustAccepted) openAgreement();
            return Promise.reject(err);
        }

        // ── 401: Try token refresh ────────────────────────────────────────────
        if (
            !original ||
            original.url === ENDPOINTS.AUTH.REFRESH ||
            original.url === ENDPOINTS.AUTH.LOGOUT || // useLogout refreshes by itself
            err.response?.status !== 401 ||
            original._retry
        ) {
            return Promise.reject(err);
        }

        // A 401 on a request sent without a session (e.g. a wrong OTP code) is
        // that request's own answer, not an expired session.
        if (!original.headers?.Authorization && !getAuthStore().getState().isAuthenticated) {
            return Promise.reject(err);
        }

        original._retry = true;

        let tokens: AuthTokens;
        try {
            tokens = await refreshAccessToken();
        } catch (refreshErr) {
            if (refreshErr instanceof SessionExpiredError) {
                await endSession();
                return Promise.reject(err);
            }
            // Offline / server trouble: stay signed in, let the screen offer retry.
            return Promise.reject(refreshErr);
        }

        original.headers.Authorization = `Bearer ${tokens.accessToken}`;
        return apiClient(original);
    },
);