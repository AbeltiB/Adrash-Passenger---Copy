import { fireEvent, screen } from '@testing-library/react-native';
import Notifications from '../app/(tabs)/notifications';
import Rewards from '../app/(tabs)/rewards';
import { open } from './helpers';
import { page, server } from './server';

const PAST = '2026-09-03T08:00:00Z';

beforeEach(() => {
    server.on('GET /rewards/balance', { pointsBalance: 3, etbEquivalent: 0.03 });
    server.on('GET /rewards/referral', { code: 'ABC' });
    server.on('GET /rewards/history', []);
});

test('notifications: the next page loads on request', async () => {
    server.on('GET /notifications', ({ query }) => page(
        [{ id: query.page, title: `Message ${query.page}`, body: '', isRead: true, eventType: null, createdAt: PAST }],
        Number(query.page), 2));
    open(<Notifications />);
    fireEvent.press(await screen.findByText(/load more/i));
    expect(await screen.findByText('Message 2')).toBeTruthy();
    expect(screen.getByText('Message 1')).toBeTruthy();
    expect(screen.queryByText(/load more/i)).toBeNull();
});

test('notifications: a failed load can be repeated', async () => {
    server.offline = true;
    open(<Notifications />);
    const retry = await screen.findByText(/try again/i);
    server.offline = false;
    server.on('GET /notifications', []);
    fireEvent.press(retry);
    expect(await screen.findByText(/caught up/i)).toBeTruthy();
});

test('rewards: raw ids from the server are not shown, real texts are', async () => {
    const tx = (id: string, type: string, description: string) => ({ id, type, points: 1, description, createdAt: PAST });
    server.on('GET /rewards/history', [
        tx('1', 'Earn', 'Earn from trip 816474de383e4bb5bc1d02aca331bd40'), tx('2', 'Adjustment', 'Welcome gift')]);
    open(<Rewards />);
    expect(await screen.findByText('Welcome gift')).toBeTruthy();
    expect(screen.getByText('Earned')).toBeTruthy();
    expect(screen.queryByText(/816474de/)).toBeNull();
});

test('rewards: the value of points is only told when the server makes it certain', async () => {
    open(<Rewards />);
    await screen.findByText('ABC');
    expect(screen.queryByText(/100 points/i)).toBeNull();
    screen.unmount();

    server.on('GET /rewards/balance', { pointsBalance: 480, etbEquivalent: 48 });
    open(<Rewards />);
    expect(await screen.findByText(/100 points.*\b10\b/i)).toBeTruthy();
});
