// Product decision (temporary): PIN sign-in is switched off — every login goes
// through OTP instead. The PIN setup/verify screens, hooks, and API calls are
// left in place so this can be flipped back on later without rebuilding them.
export const PIN_LOGIN_ENABLED = false;

/**
 * Short login IDs that aren't phone numbers (used for app-store review). Any
 * 4 digits are passed to the server, which alone decides who may sign in. Never
 * list real IDs or codes here: anyone can read them from the installed app.
 */
export function isShortLoginId(digits: string): boolean {
    return /^\d{4}$/.test(digits);
}
