import type { CreateBookingDTO, PassengerDetailDTO, PickupLocationDTO, StopDTO } from '../dtos/bookingDtos';
import type { RewardsBalanceDto } from '@/api/types';
import i18n from '@/lib/i18n';
import { bookingRepository } from '../repositories/bookingRepository';
import { routeService } from './routeService';

// Accepts Ethio Telecom (9...) and Safaricom Ethiopia (7...) with local 0 prefix or +251 prefix.
const ETH_PHONE = /^(\+251|0)?[79]\d{8}$/;

// Normalize any valid Ethiopian phone to E.164 (+251XXXXXXXXX).
// The server forwards phone numbers verbatim to SantimPay and other providers,
// so local-format numbers (09...) must be converted before any API call.
export function normalizePhone(raw: string): string {
    const s = raw.replace(/[\s\-()+]/g, '');
    if (/^\+251[79]\d{8}$/.test(raw.trim())) return raw.trim();
    if (/^251[79]\d{8}$/.test(s))  return `+${s}`;
    if (/^0[79]\d{8}$/.test(s))    return `+251${s.slice(1)}`;
    if (/^[79]\d{8}$/.test(s))     return `+251${s}`;
    return raw.trim();
}
function round2(n: number): number {
    return Math.round(n * 100) / 100;
}

export class BookingService {
  validatePassenger(p: PassengerDetailDTO) { if (!p.fullName.trim()) return i18n.t('booking.passengers.name_required'); if (!ETH_PHONE.test(p.phone)) return i18n.t('booking.passengers.invalid_phone'); if (!p.nextOfKinName.trim()) return i18n.t('booking.passengers.kin_name_required'); if (!ETH_PHONE.test(p.nextOfKinPhone)) return i18n.t('booking.passengers.kin_phone_invalid'); return null; }
  validateBooking(input: CreateBookingDTO, pickup: PickupLocationDTO | null, dropoff: StopDTO | null, stops: StopDTO[]) { if (input.seatNumbers.length === 0) return i18n.t('booking.summary.check_seats'); if (input.seatNumbers.length !== input.passengerDetails.length) return i18n.t('booking.summary.check_seats'); if (!pickup || pickup.id !== input.pickupLocationId) return i18n.t('booking.summary.stops_invalid'); if (!routeService.isDownstream(pickup, dropoff, stops)) return i18n.t('booking.summary.stops_invalid'); const bad = input.passengerDetails.map((p) => this.validatePassenger(p)).find(Boolean); return bad ?? null; }
  // The API's fare already includes Adrash's fee, so nothing is added to it.
  calculateFare(seatCount: number, farePerSeat: number, discountEtb: number) {
      const subtotal = round2(seatCount * farePerSeat);
      const rewardsDiscount = Math.min(discountEtb, subtotal);
      return { subtotal, rewardsDiscount, total: round2(subtotal - rewardsDiscount) };
  }

  // The API takes POINTS, not birr. The rate comes from the balance itself
  // (e.g. 480 points worth ETB 48). `fareEtb` caps it at the price of the trip.
  // Returns 0 points when the server's minimum isn't reached.
  redeemable(balance: RewardsBalanceDto | undefined, fareEtb?: number): { points: number; etb: number } {
      const none = { points: 0, etb: 0 };
      if (!balance || !(balance.pointsBalance > 0) || !(balance.etbEquivalent > 0)) return none;
      const pointsPerEtb = balance.pointsBalance / balance.etbEquivalent;
      const cap = fareEtb == null ? Infinity : Math.floor(round2(fareEtb * pointsPerEtb));
      const points = Math.min(balance.pointsBalance, cap);
      if (points <= 0 || points < balance.minRedemptionPoints) return none;
      return { points, etb: round2(points / pointsPerEtb) };
  }
  create(input: CreateBookingDTO, idempotencyKey?: string, signal?: AbortSignal) { return bookingRepository.create(input, idempotencyKey, signal); }
}
export const bookingService = new BookingService();
