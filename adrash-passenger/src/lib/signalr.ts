import * as signalR from '@microsoft/signalr';
import { API_ORIGIN, refreshAccessToken } from '../api/client';
import { getAccessToken, isTokenExpired } from '../features/auth/utils/token';

const HUB_URL =
    process.env.EXPO_PUBLIC_SIGNALR_HUB_URL ?? `${API_ORIGIN}/hubs/tracking`;

// Locations are broadcast to the server group `trip-{tripId}`. The API docs
// don't name the hub method that puts a passenger in that group. Until the
// backend confirms it, no join is sent and the tracking screen relies on
// polling; set this variable (e.g. in eas.json) once the name is known.
const JOIN_METHOD = process.env.EXPO_PUBLIC_SIGNALR_JOIN_METHOD;

// Called by the client on every (re)connect, so a tracking session that
// outlives the short access token still reconnects with a valid one.
async function accessToken(): Promise<string> {
    if (await isTokenExpired()) {
        try { await refreshAccessToken(); } catch { /* use what we have */ }
    }
    return (await getAccessToken()) ?? '';
}

/**
 * A new, not yet started connection. The caller owns it: register handlers,
 * start() it, and stop() it (safe in any state) when done.
 */
export function createTrackingHub(): signalR.HubConnection {
    return new signalR.HubConnectionBuilder()
        .withUrl(HUB_URL, { accessTokenFactory: accessToken })
        .withAutomaticReconnect([0, 2_000, 5_000, 10_000, 30_000])
        .configureLogging(__DEV__ ? signalR.LogLevel.Information : signalR.LogLevel.Error)
        .build();
}

/** Subscribe to one trip. Needed again after every reconnect: groups are lost. */
export async function joinTrip(hub: signalR.HubConnection, tripId: string): Promise<void> {
    if (JOIN_METHOD) await hub.invoke(JOIN_METHOD, tripId);
}
