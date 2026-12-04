# Airsoft Defense Connector for browser JavaScript

A framework-free ES module for the [Airsoft Defence API](https://airsoft-defence.co.uk/api). It uses the browser's built-in Fetch API and requires a modern browser with support for ES modules and `AbortSignal.timeout()`. The runtime module has no npm dependencies or build step.

## Run the browser examples

From the JavaScript folder, start a local file server and open the example in your browser.

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/examples/`. **Ping API** exercises the public endpoint. **List stores** and **Check defence status** require a short-lived OAuth access token with the appropriate scope and record permissions. The example stores the pasted token only in the password input for the current page and sends it as a bearer header. Use a test token. [Browser example](examples/index.html)

To use the SDK in a web app, copy `src/airsoft-defense.js` into your app's static modules or install the local package and use a browser-aware bundler.

```js
import { Client } from './airsoft-defense.js';

const sdk = new Client();
console.log(await sdk.ping());
```

Load the script from a page using `<script type="module">`. Serve the files over HTTP on loopback for development or HTTPS for remote hosting.

## Choose production or demo

Open [config.js](config.js) and change the setting to `demo` for `https://demo.airsoft-defence.co.uk/api`.

```js
export const environment = 'demo';
```

Choose `production` for `https://airsoft-defence.co.uk/api`. Use credentials and tokens issued by the selected site.

The examples read `config.js` and use its setting as the default in their environment picker. For an app serving the SDK files, import `createClient` from `./config.js` and call `createClient()` to apply the same setting. With the npm package, use `airsoft-defense-connector-browser/config`. Refresh the page after editing the file. In same-origin session mode, select the API host on your backend.

The browser picker or an explicit `environment` option overrides the file. An explicit `baseUrl` takes priority.

## Sign in a user directly with Sanctum

For an approved first-party browser or mobile app, use a direct API client to sign users in with their Airsoft Defence account. The API issues the user's Sanctum bearer token. No OAuth client credentials or browser cookies are needed for this flow.

```js
const sdk = new Client();
let result = await sdk.sanctumLogin(email, password);

if (result.status === 'two_factor_required') {
    // Keep tempToken in memory while your app prompts for the code.
    result = await sdk.sanctumVerifyTwoFactor(result.tempToken, authenticatorCode);
    // For a recovery code, use sanctumRecoverTwoFactor(tempToken, recoveryCode).
}

const session = await result.client.sessionCheck();
```

On success the wrapper returns an authenticated `client`, the final `token`, and `user` when available. In browsers keep the token in memory, or have your own backend hold it behind an app session. Keep authenticator codes as strings to preserve leading zeroes. The API must permit your browser origin and the required JSON/authentication headers through CORS.

Open [the browser sign-in example](examples/sanctum.html) from the same file server as the other examples. It supports authenticator and recovery codes and displays session status.

A temporary challenge token is single-use on success and expires if the user waits too long. Never attach it as a bearer token. If verification returns 422, prompt for another code using the current challenge. For 401 during verification, restart sign-in. On 429, wait and use the API's Retry-After value when available. A 423 indicates an account hold.

The session check reports server-side activity information, including `sanctum_token_refreshed` and `inactive_expiry_at` when available. It does not return a new bearer token or an OAuth refresh token. If your saved bearer token is rejected, ask the user to sign in again.

## Connect users with OAuth

Use the [Node.js SDK](../Node.js/README.md) or [Python SDK](../Python/README.md) on your application server to register the OAuth client, handle consent, exchange the code, and refresh tokens. Keep the client secret and refresh tokens on the server.

1. Add a Connect button that navigates to your backend's OAuth start route, such as `/connect/airsoft`. The backend saves single-use state and a PKCE verifier for the current user and redirects the browser to Airsoft Defence.
2. The user signs in and approves access on the Airsoft Defence page. Your backend receives the callback, validates state, exchanges the code, and stores the returned tokens against that app user.
3. Expose same-origin JSON routes under a path such as `/api/airsoft`. Your backend verifies the app session and the requested operation, then forwards that operation to Airsoft Defence with its stored access token.

The [session example](examples/session-client.js) shows how to start that navigation and configure the browser client. Provide the backend routes before wiring this example into a page.

## Call your same-origin backend

```js
import { Client } from './airsoft-defense.js';

const api = new Client({
    baseUrl: '/api/airsoft',
    session: true,
    csrfToken: document.querySelector('meta[name="csrf-token"]')?.content,
});

const stores = await api.listStores();
const status = await api.playerStatus('123');
```

With this configuration the SDK calls `GET /api/airsoft/stores` and `GET /api/airsoft/players/123/status` on your app's origin. It uses the app's session cookie and attaches the optional `X-CSRF-Token` to writes. Your backend should enforce CSRF protection for writes and expose only the routes and methods you intend to support. Return JSON and HTTP status codes such as 401 for expired app sessions so the frontend can prompt the user to reconnect.

## Call Airsoft Defence directly

If your backend has issued a short-lived access token to this browser session, attach it in memory. For this mode, Airsoft Defence or your chosen API environment must allow the page origin, method, and authorization header through CORS.

```js
const api = new Client({ token: accessToken });
const stores = await api.listStores({ search: 'Example' });
const status = await api.playerStatus('123');
```

Bearer requests omit cookies. The store directory normally needs `store:list`, and the defence status call needs an applicable user scope such as `user:limited`, plus permission for the requested record. Keep tokens out of URLs, browser storage, source code, and logs. For a browser deployment that needs an OAuth client secret or long-lived session, use the same-origin backend flow above.

## API methods

Pass the printed hexadecimal member ID as a string to `await api.playerStatusByMemberId('00ab12cd34ef5')`. The helper resolves the member ID before checking defence status. An empty search returns `null`. This flow requires permission to search the player list.

Bulk user and player listing is disabled. `listUsers()` and `listPlayers()` remain callable for compatibility. After authentication and authorisation, they raise `ApiError` with HTTP 400 and the respective API message (`User ID is required.` or `Member ID is required.`). Inspect `statusCode` and `response.message` for these details. Authentication and authorisation can return HTTP 401 or 403 first.

Use `getUser(userId)` with a user UUID or `getPlayer(playerId)` with a player record ID for individual lookups. Use `playerStatusByMemberId(memberId)` to check a defence by printed member ID.

For every named wrapper, see the [complete endpoint reference](../API_ENDPOINTS.md). OAuth client management, token grants and hosted store setup use the same-origin application backend described in the reference. Photo methods accept a `File` or `Blob`. Record IDs can be UUIDs or positive numeric IDs on compatible routes.

| Area | Methods |
| --- | --- |
| Connectivity and accounts | `ping()`, `sessionCheck()`, `currentUser()`, `userDetails()` |
| Sites and stores | `listSites()`, `getSite()`, `listStores()`, `getStore()` |
| Games and attendance | `listGames(page, perPage)`, `getGame()`, `checkInPlayer(siteId, userId, data)`, `selfCheckIn(siteId, data)` |
| Player status | `playerStatus(playerId)` |
| Other JSON routes | `request(method, path, { query, json })` |

Pass API-relative paths, such as `/legal/versions`, without the base URL. Pass search and pagination via `query` and a documented JSON write body via `json`. Use a decimal string for IDs outside the JavaScript safe integer range. Successful calls resolve to a decoded JSON object or array, or `null` for an empty body.

### Game check-ins

Both methods accept an optional API-shaped body:

```js
await api.checkInPlayer(siteId, userId, { play_date: '2025-11-08' });
await api.selfCheckIn(siteId, {
    play_date: '2025-11-08',
    location: { latitude: 51.5, longitude: -0.12, accuracy: 18 },
});
```

Omit `play_date` to use the server receipt date in Europe/London. Invalid or future London dates return 422. Self check-ins may also include `location` with latitude and longitude in decimal degrees and accuracy in metres, or `{ status: 'permission_denied' }` / `{ status: 'unavailable' }` when appropriate. Omit `location` entirely if GPS is unsupported; `null` or an empty object is assessed differently. For self check-ins, location and historical dates are advisory and can add risk points. A 201 acknowledges processing, not a saved record; duplicates may return 409. In session mode, the application backend must forward the body.

## Errors and local tests

`ApiError` exposes `statusCode`, any decoded `response` and `retryAfter` if the browser can read that header. Check credentials for 401 and permissions or record access for 403. A 409 on attendance may mean a check-in already exists. On 429, use Retry-After when available. `TransportError` covers CORS and network failures, unreadable redirects, timeouts, and malformed successful responses. Browser security can report a CORS failure as a generic Fetch error. Check the browser's Network panel or use a same-origin backend.

The default timeout is 30 seconds. Supply `timeoutMs` to override it. The SDK sends each request once and treats redirects as errors.

Use Node.js 22+ to run `npm test` from the SDK checkout. The suite mocks Fetch to exercise direct and same-origin requests. The live examples require an authorised account for protected calls.

## Licence

Copyright © 2026 Airsoft Defence Ltd. The MIT License permits commercial use, modification, and redistribution, including in proprietary mobile apps and e-commerce integrations. Include the copyright and licence notices whenever you distribute the SDK or substantial portions of it. [MIT License](LICENSE)
