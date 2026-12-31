import { act, screen } from '@testing-library/react-native';
import Pickup from '../app/(tabs)/booking/pickup';
import { useBookingFlowStore } from '@/features/passenger-booking/store/bookingFlowStore';
import { open } from './helpers';
import { setFocused } from './router';
import { server } from './server';

jest.mock('@/lib/maps', () => ({ MAP_AVAILABLE: true, MAP_STYLE_URL: 'http://map.test' }));
jest.mock('@maplibre/maplibre-react-native', () => {
    const { View } = jest.requireActual('react-native');
    return { Map: () => <View testID="map" /> };
});

test('the map only takes memory while its screen is open', async () => {
    server.on('GET /routes/*', { id: 'r1', stops: [{ id: 'end', name: 'Jemo', sequenceOrder: 2, isDropoff: true, lat: 9.1, lng: 38.1 }] });
    server.on('GET /routes/*/pickup-locations', [{ id: 'p1', name: 'Gate', sequenceOrder: 1, lat: 9, lng: 38 }]);
    useBookingFlowStore.setState({ selectedTrip: { id: 't', routeId: 'r1' } } as never);
    open(<Pickup />);
    await screen.findByTestId('map');

    act(() => setFocused(false));
    expect(screen.queryByTestId('map')).toBeNull();

    act(() => setFocused(true));
    expect(screen.getByTestId('map')).toBeTruthy();
});
