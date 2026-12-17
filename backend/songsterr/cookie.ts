/**
 * Optional Songsterr session cookie.
 *
 * Songsterr can put a network behind a reCAPTCHA "Quick check" (HTTP 429 +
 * `X-Gate: challenge`). Completing that check in a browser stores a
 * songsterr.com cookie; sending the same `Cookie` header lets the importer and
 * reference-sync API calls through. The value is set from the Settings UI
 * (persisted in Deno KV) or from the SONGSTERR_COOKIE environment variable.
 */
let memoryCookie = "";

export function setSongsterrCookie(value: unknown): void {
    memoryCookie = typeof value === "string" ? value.trim() : "";
}

export function getSongsterrCookie(): string {
    return memoryCookie || Deno.env.get("SONGSTERR_COOKIE")?.trim() || "";
}
