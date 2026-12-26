import { act, renderHook } from '@testing-library/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import Splash from '../app/(auth)/index';
import { apiClient, refreshAccessToken } from '@/api/client';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useLogout } from '@/features/auth/hooks/useLogout';
import { emptyClient, open, signIn } from './helpers';
import { steps } from './router';
import { dropped, reply, server } from './server';

const accessToken  = () => SecureStore.getItemAsync('adrash_at');
const refreshToken = () => SecureStore.getItemAsync('adrash_rt');
const signedIn     = () => useAuthStore.getState().isAuthenticated;
const settle       = () => act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });

/** Refresh tokens work once: the server only knows the newest one. */
let current: string;

beforeEach(() => {
    current = 'R1';
    server.on('POST /auth/refresh', async ({ body }) => {
        await new Promise((r) => { setTimeout(r, 10); }); // slower than the requests that need it
        if (body.refreshToken !== current) return reply(401, { code: 'Auth.TokenExpired' });
        current += '+';
        return { accessToken: 'GOOD', refreshToken: current, expiresIn: 900 };
    });
    server.on('GET /bookings/*', ({ headers }) => (headers.authorization === 'Bearer GOOD' ? { id: 'Z' } : reply(401, { code: 'x' })));
    server.on('GET /auth/agreements/current', { version: '1', isSigned: true });
});

test('an expired access token is refreshed and the request succeeds', async () => {
    await signIn({ access: 'OLD' });
    expect((await apiClient.get('/bookings/Z')).status).toBe(200);
    expect(await accessToken()).toBe('GOOD');
});

test('requests that expire together share one refresh', async () => {
    await signIn({ access: 'OLD' });
    await Promise.all([refreshAccessToken(), ...[1, 2, 3, 4].map(() => apiClient.get('/bookings/Z'))]);
    expect(server.count('POST /auth/refresh')).toBe(1);
});

test.each([['the server is down', () => reply(503)], ['the connection drops', () => dropped]])(
    'when %s the passenger stays signed in', async (_, answer) => {
        await signIn({ access: 'OLD' });
        server.on('POST /auth/refresh', answer);
        await expect(apiClient.get('/bookings/Z')).rejects.toThrow();
        expect([signedIn(), await refreshToken(), steps.length]).toEqual([true, 'R1', 0]);
    });

test('a rejected refresh token signs out, once', async () => {
    await signIn({ access: 'OLD' });
    current = 'other';
    await Promise.allSettled([1, 2, 3].map(() => apiClient.get('/bookings/Z')));
    expect([signedIn(), await refreshToken()]).toEqual([false, null]);
    expect(steps.map((s) => s.to)).toEqual(['/(auth)/phone']);
});

test('signing out during a refresh is not undone by it', async () => {
    await signIn({ access: 'OLD' });
    const refresh = refreshAccessToken();
    await SecureStore.deleteItemAsync('adrash_rt');
    await expect(refresh).rejects.toThrow();
    expect(await accessToken()).toBe('OLD');
});

test.each([['with internet', false], ['without internet', true]])('the app opens after a long time, %s', async (_, offline) => {
    await signIn({ access: 'OLD', expiresIn: -1 });
    server.offline = offline;
    open(<Splash />);
    await settle();
    expect(steps.at(-1)?.to).toBe('/(tabs)');
});

test('an ended session goes to sign-in, not into the app', async () => {
    await signIn({ access: 'OLD', expiresIn: -1 });
    current = 'other';
    open(<Splash />);
    await settle();
    expect(steps.some((s) => s.to === '/(tabs)')).toBe(false);
});

test.each([['on the server too', 'GOOD', false, ['R1']], ['also with an expired access token', 'OLD', false, ['R1+']], ['on the phone without internet', 'GOOD', true, []]])(
    'signing out ends the session %s', async (_, access, offline, revoked) => {
        await signIn({ access });
        const sent: unknown[] = [];
        server.on('POST /auth/logout', ({ headers, body }) => {
            if (headers.authorization !== 'Bearer GOOD') return reply(401, { code: 'x' });
            sent.push(body.refreshToken);
            return reply(204);
        });
        server.offline = offline;
        const client = emptyClient();
        const { result } = renderHook(() => useLogout(), {
            wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
        });
        act(() => result.current.mutate());
        await settle();
        expect(sent).toEqual(revoked);
        expect([signedIn(), await accessToken(), await refreshToken()]).toEqual([false, null, null]);
    });
