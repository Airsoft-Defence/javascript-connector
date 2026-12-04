/**
 * Use this example on a page served by your app's backend.
 * The backend owns the OAuth flow and exposes same-origin JSON API routes.
 */
import { Client } from '../src/airsoft-defense.js';

/** Make the browser navigate to your server's Airsoft Defence connect handler. */
export function connectAirsoftDefence() {
    window.location.assign('/connect/airsoft');
}

/**
 * Create a client for the current app session.
 * @param {string} [csrfToken] CSRF token supplied by the backend for JSON writes.
 * @returns {Client} Client that uses the app's same-origin session cookie.
 */
export function createSessionClient(csrfToken) {
    return new Client({ baseUrl: '/api/airsoft', session: true, csrfToken });
}
