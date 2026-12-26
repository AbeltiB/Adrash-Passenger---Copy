// Turns any token payload the backend sends into the app's AuthTokens.
//
// The API documents `{ accessToken, accessTokenExpiresAt, refreshToken }`, but
// older code assumed snake_case with `expires_in`. Accept both here so every
// sign-in path and the refresh call read tokens the same way.

import type { AuthTokens } from '../../../types';

/** Used only when the server gives no expiry: matches its documented 15 min. */
const DEFAULT_EXPIRES_IN_SEC = 15 * 60;

function nonEmpty(v: unknown): string | undefined {
    return typeof v === 'string' && v.length > 0 ? v : undefined;
}

export function normalizeTokenPair(raw: unknown, now = Date.now()): AuthTokens | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;

    const accessToken = nonEmpty(r.accessToken) ?? nonEmpty(r.access_token);
    if (!accessToken) return null;
    const refreshToken = nonEmpty(r.refreshToken) ?? nonEmpty(r.refresh_token);

    const expiresAt = Date.parse(nonEmpty(r.accessTokenExpiresAt) ?? '');
    const seconds   = Number(r.expiresIn ?? r.expires_in);
    const expiresIn = Number.isFinite(expiresAt)
        ? Math.max(0, Math.floor((expiresAt - now) / 1_000))
        : Number.isFinite(seconds) && seconds > 0
        ? seconds
        : DEFAULT_EXPIRES_IN_SEC;

    return { accessToken, expiresIn, ...(refreshToken ? { refreshToken } : {}) };
}
