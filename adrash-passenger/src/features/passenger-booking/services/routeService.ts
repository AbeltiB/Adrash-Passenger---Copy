import type { PickupLocationDTO, RouteDTO, StopDTO } from '../dtos/bookingDtos';
import { getAllPages } from './apiEnvelope';
import { routeRepository } from '../repositories/routeRepository';
export class RouteService {
  listRoutes(signal?: AbortSignal) { return getAllPages((page) => routeRepository.list(page, 50, signal)); }
  async getRouteBundle(routeId: string, signal?: AbortSignal) { const [route, pickups] = await Promise.all([routeRepository.detail(routeId, signal), routeRepository.pickupLocations(routeId, signal)]); return { route, pickups, stops: this.buildStops(route, pickups) }; }
  // Pickups and stops come from two lists with separate numbering, so a third
  // pickup could sort after the terminal and become impossible to book. The
  // terminal always goes last, and the merged list gets its own numbering.
  buildStops(route: RouteDTO, pickups: PickupLocationDTO[]): StopDTO[] {
      const pickupStops: StopDTO[] = pickups.map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, sequenceOrder: p.sequenceOrder, isPickup: true, isDropoff: false }));
      const all = [...pickupStops, ...(route.stops ?? [])].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      const terminal = all.filter((s) => s.isDropoff).at(-1);
      const ordered = terminal ? [...all.filter((s) => s !== terminal), terminal] : all;
      return ordered.map((s, i) => ({ ...s, sequenceOrder: i + 1 }));
  }
  filter(routes: RouteDTO[], origin = '', destination = '') { const has = (city: string | undefined, q: string) => (city ?? '').toLowerCase().includes(q.trim().toLowerCase()); return routes.filter((r) => has(r.originCity, origin) && has(r.destinationCity, destination)); }
  // Compares POSITION within the already-merged, already-sorted `stops` list
  // (the same one the route timeline renders), not the two ends' raw
  // `sequenceOrder` fields directly. pickup.sequenceOrder comes from the
  // /pickup-locations endpoint and dropoff.sequenceOrder from /routes/{id}'s
  // own stops — two independently-numbered lists with no guarantee their
  // values share one scale. Comparing them directly falsely rejected any
  // pickup past the first one on a multi-pickup route ("Dropoff must be
  // downstream of pickup" even for a pickup that's visibly upstream of the
  // terminal in the same timeline the app just rendered).
  isDownstream(pickup: PickupLocationDTO | null, dropoff: StopDTO | null, stops: StopDTO[]) {
      if (!pickup || !dropoff || !dropoff.isDropoff) return false;
      const pickupIdx  = stops.findIndex((s) => s.id === pickup.id);
      const dropoffIdx = stops.findIndex((s) => s.id === dropoff.id);
      return pickupIdx !== -1 && dropoffIdx !== -1 && dropoffIdx > pickupIdx;
  }
}
export const routeService = new RouteService();
