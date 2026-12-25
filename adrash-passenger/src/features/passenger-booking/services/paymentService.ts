import type { InitiatePaymentDTO, SantimPayPartner } from '../dtos/bookingDtos';
import { bookingRepository } from '../repositories/bookingRepository';

// Each selectable downstream partner. Its description and instructions are in
// the locale files, under booking.payment.partner.
export interface PartnerInfo {
    partner:  SantimPayPartner;
    label:    string;
    emoji:    string;
    popular?: boolean;
}

export const SANTIMPAY_PARTNERS: PartnerInfo[] = [
    { partner: 'Telebirr', label: 'Telebirr', emoji: '📱', popular: true },
    { partner: 'CBEBirr',  label: 'CBE Birr', emoji: '🏦' },
    { partner: 'MPesa',    label: 'M-Pesa',   emoji: '🌿' },
];

export function maskAccountRef(value: string): string {
    if (value.length <= 6) return '••••';
    return `${value.slice(0, 4)}••••${value.slice(-3)}`;
}

export class PaymentService {
    initiate(body: InitiatePaymentDTO, idempotencyKey: string, signal?: AbortSignal) {
        return bookingRepository.initiatePayment(
            { ...body, accountRef: body.accountRef.trim() },
            idempotencyKey,
            signal,
        );
    }

    verify(transactionId: string, signal?: AbortSignal) {
        return bookingRepository.verifyPayment({ transactionId }, signal);
    }
}

export const paymentService = new PaymentService();
