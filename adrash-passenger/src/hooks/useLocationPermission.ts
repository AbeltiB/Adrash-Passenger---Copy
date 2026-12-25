import { useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { LocationManager } from '@maplibre/maplibre-react-native';
import { MAP_AVAILABLE } from '@/lib/maps';

async function request(): Promise<boolean> {
    if (Platform.OS !== 'android') return LocationManager.requestPermissions();
    // "Approximate" location is enough to show the passenger on the map, so
    // either permission will do (MapLibre's own helper insists on both).
    const { ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION } = PermissionsAndroid.PERMISSIONS;
    const result = await PermissionsAndroid.requestMultiple([ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION]);
    return Object.values(result).includes(PermissionsAndroid.RESULTS.GRANTED);
}

/** Asks for the passenger's location once the map is shown. False until granted. */
export function useLocationPermission(enabled: boolean): boolean {
    const [granted, setGranted] = useState(false);

    useEffect(() => {
        if (!enabled || !MAP_AVAILABLE) return;
        let mounted = true;
        request()
            .then((ok) => { if (mounted) setGranted(ok); })
            .catch(() => { /* the map works without it */ });
        return () => { mounted = false; };
    }, [enabled]);

    return granted;
}
