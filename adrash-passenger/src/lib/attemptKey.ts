// Idempotency keys for "create booking" and "start payment".
//
// The rule: a double-tap, or a retry after a lost connection, must reuse the
// same key (the first request may have reached the server). A different request,
// or a new try after the server gave its answer, must use a new key.

import axios from 'axios';
import { uuidv4 } from './id';

export class AttemptKey {
    private current: { fingerprint: string; key: string } | null = null;

    /** Same request body → same key, until settle() is called. */
    keyFor(body: unknown): string {
        const fingerprint = JSON.stringify(body);
        if (this.current?.fingerprint !== fingerprint) {
            this.current = { fingerprint, key: uuidv4() };
        }
        return this.current.key;
    }

    /** The server answered this attempt; the next one is a new attempt. */
    settle(): void {
        this.current = null;
    }

    /** Settle only if the error is a real answer, not a lost connection. */
    settleOnError(err: unknown): void {
        if (isServerAnswer(err)) this.settle();
    }
}

/** True when the server clearly processed and refused the request. */
export function isServerAnswer(err: unknown): boolean {
    if (!axios.isAxiosError(err)) return true; // e.g. envelope { success: false }
    const res = err.response;
    if (!res) return false;                    // offline / timeout: outcome unknown
    if (res.status === 408 || res.status === 429) return false;
    if (res.status < 500) return true;
    // Gateway errors (502/504 HTML pages) say nothing about the outcome; the
    // API's own errors carry a code.
    return typeof (res.data as { code?: unknown } | null)?.code === 'string';
}
