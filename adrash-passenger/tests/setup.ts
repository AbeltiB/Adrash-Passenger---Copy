import { server } from './server';
import { resetRouter } from './router';
import { signIn } from './helpers';
import { initI18n } from '@/lib/i18n';

jest.mock('expo-router', () => jest.requireActual('./router'));
jest.mock('expo-secure-store', () => {
    const values = new Map<string, string>();
    return {
        getItemAsync:    async (key: string) => values.get(key) ?? null,
        setItemAsync:    async (key: string, value: string) => { values.set(key, value); },
        deleteItemAsync: async (key: string) => { values.delete(key); },
    };
});
jest.mock('@react-native-community/netinfo', () =>
    jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('react-native-safe-area-context', () =>
    jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@maplibre/maplibre-react-native', () => ({}));

initI18n('en');

beforeEach(async () => {
    server.reset();
    resetRouter();
    await signIn();
});
