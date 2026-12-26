import { act, screen } from '@testing-library/react-native';
import Rewards from '../app/(tabs)/rewards';
import Trips from '../app/(tabs)/my-trips';
import { queryClient } from '@/lib/queryClient';
import { startSavedData } from '@/lib/savedData';
import { getStorage } from '@/lib/storage';
import { useAuthStore } from '@/features/auth/store/authStore';
import { enterApp } from '@/features/agreements/afterSignIn';
import { booking, byStatus, inHours, open } from './helpers';
import { server } from './server';

const saved = () => getStorage('saved-data').getString('queries') ?? '';
const saveTime = () => act(async () => { await new Promise((r) => { setTimeout(r, 1_100); }); });

/** Closes the app and opens it again: the memory is empty, the phone is not. */
function restart(): void {
    screen.unmount();
    queryClient.getQueryCache().clear();
    startSavedData();
}

beforeEach(() => {
    startSavedData();
    server.on('GET /rewards/balance', { pointsBalance: 120, etbEquivalent: 12 });
    server.on('GET /rewards/history', []);
    server.on('GET /rewards/referral', { code: 'ABC' });
});

test('after a restart without internet the last data is still shown', async () => {
    open(<Rewards />, queryClient);
    await screen.findByText('ABC');
    await saveTime();

    restart();
    server.offline = true;
    open(<Rewards />, queryClient);
    expect(screen.getByText('ABC')).toBeTruthy();
    expect(screen.getByText(/ETB 12\.00/)).toBeTruthy();
});

test('saved data is shown first, then refreshed', async () => {
    open(<Rewards />, queryClient);
    await screen.findByText('ABC');
    await saveTime();

    restart();
    server.on('GET /rewards/referral', { code: 'NEW' });
    open(<Rewards />, queryClient);
    expect(screen.getByText('ABC')).toBeTruthy();
    expect(await screen.findByText('NEW')).toBeTruthy();
});

test('an unpaid booking whose bus left meanwhile is not offered for payment', async () => {
    server.on('GET /bookings', byStatus([booking('A', 'Pending', { departureTime: inHours(1) })]));
    open(<Trips />, queryClient);
    await screen.findByText(/REF-A/);
    await saveTime();

    restart();
    server.offline = true;
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 3_600_000);
    open(<Trips />, queryClient);
    expect(screen.queryByText(/REF-A/)).toBeNull();
    jest.restoreAllMocks();
});

test('personal details and quickly outdated data are never saved', async () => {
    queryClient.setQueryData(['profile', 'me'], { fullName: 'SECRET' });
    queryClient.setQueryData(['trip', 't', 'seats'], ['SECRET']);
    queryClient.setQueryData(['bookings', 'Confirmed'], { pages: [['SECRET']], pageParams: [1] });
    queryClient.setQueryData(['routes'], ['KEPT']);
    await saveTime();
    expect(saved()).toContain('KEPT');
    expect(saved()).not.toContain('SECRET');
});

test.each([
    ['signing out', () => useAuthStore.getState().logout()],
    ['signing in',  () => enterApp(false)],
])('%s forgets everything, also a save that was still waiting', async (_, action) => {
    queryClient.setQueryData(['routes'], ['OLD']);
    await saveTime();
    queryClient.setQueryData(['rewards', 'balance'], { pointsBalance: 1 });
    action();
    await saveTime();
    expect(saved()).toBe('');
    expect(queryClient.getQueryData(['routes'])).toBeUndefined();
});

test('unreadable saved data, or data of another version, is ignored', () => {
    getStorage('saved-data').set('queries', '{broken');
    expect(startSavedData).not.toThrow();
    getStorage('saved-data').set('queries', JSON.stringify({ version: '0', queries: [{ key: ['routes'], data: ['OLD'] }] }));
    startSavedData();
    expect(queryClient.getQueryData(['routes'])).toBeUndefined();
});
