import { isAxiosError } from 'axios';
import i18n from '@/lib/i18n';

export class AppError extends Error {
    constructor(message: string, public code = 'UNKNOWN', public status?: number) { super(message); }
}

// The API sends ProblemDetails ({ title, detail, code, errors: { Field: [msg] } }),
// or { errors: [msg] } / { message } from its own envelope.
interface ErrorBody { errors?: unknown; detail?: unknown; message?: unknown; title?: unknown; code?: unknown }

function text(v: unknown): string | undefined {
    return typeof v === 'string' && v.trim() ? v : undefined;
}

function firstError(errors: unknown): string | undefined {
    if (!errors || typeof errors !== 'object') return undefined;
    for (const e of Object.values(errors).flat() as unknown[]) {
        const message = text(e) ?? text((e as { message?: unknown } | null)?.message);
        if (message) return message;
    }
    return undefined;
}

export function toAppError(error: unknown): AppError {
    if (error instanceof AppError) return error;
    if (isAxiosError(error)) {
        const res = error.response;
        if (!res) return new AppError(i18n.t('common.network_error'), 'NETWORK');

        const body = (res.data && typeof res.data === 'object' ? res.data : {}) as ErrorBody;
        const code = text(body.code) ?? 'API_ERROR';
        if (code === 'Auth.AgreementUpdateRequired') {
            return new AppError(i18n.t('auth.agreement.update_banner'), code, res.status);
        }
        // Server faults can carry technical text that means nothing to a passenger.
        if (res.status >= 500) return new AppError(i18n.t('errors.server'), code, res.status);

        const message = firstError(body.errors) ?? text(body.detail) ?? text(body.message)
            ?? text(body.title) ?? i18n.t('errors.generic');
        return new AppError(message, code, res.status);
    }
    return new AppError(error instanceof Error ? error.message : i18n.t('errors.generic'));
}

/** What to show the user for any failed request. */
export function errorMessage(error: unknown): string {
    return toAppError(error).message;
}
