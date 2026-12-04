/**
 * Browser client for Airsoft Defence. OAuth credentials and token refresh
 * belong on the application server.
 * @module airsoft-defense
 */

/** @typedef {Record<string, unknown>|unknown[]|null} JsonResponse */
/** @typedef {string|number|boolean} QueryValue */
/** @typedef {Record<string, QueryValue|QueryValue[]|null|undefined>} Query */
/** @typedef {string|number|bigint} ResourceId */

/** @typedef {{status: 'two_factor_required', tempToken: string}} SanctumChallenge */
/** @typedef {{status: 'authenticated', token: string, user: object|null, client: Client}} SanctumSession */
/** @typedef {SanctumChallenge|SanctumSession} SanctumResult */

const BASE_URL = 'https://airsoft-defence.co.uk/api';
const DEMO_BASE_URL = 'https://demo.airsoft-defence.co.uk/api';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

/** The server returned an HTTP error, including a redirect visible to Fetch. */
export class ApiError extends Error {
    /**
     * @param {number} statusCode API response status.
     * @param {JsonResponse} response JSON error details, when available.
     * @param {string|null} retryAfter Retry-After response header if readable.
     */
    constructor(statusCode, response, retryAfter) {
        super('Airsoft Defence request returned HTTP ' + statusCode + '.');
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.response = response;
        this.retryAfter = retryAfter;
    }
}

/** Fetch failed, timed out, or returned an invalid successful response. */
export class TransportError extends Error {
    /**
     * @param {string} message Safe description of what failed.
     * @param {Error} [cause] Underlying failure, when available.
     */
    constructor(message, cause) {
        super(message, { cause });
        this.name = 'TransportError';
    }
}

/**
 * Validate an identifier and preserve its decimal or UUID representation.
 * @param {ResourceId} value Player, user, game, site, or store ID.
 * @returns {string} Validated route segment.
 */
function recordId(value) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) {
        throw new TypeError('Pass large numeric IDs as decimal strings.');
    }

    const id = String(value);
    const valid = /^(?:[1-9][0-9]*|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
    if (!['string', 'number', 'bigint'].includes(typeof value) || /\s/.test(id) || !valid.test(id)) {
        throw new TypeError('Provide a positive numeric record ID or UUID.');
    }

    return id;
}

/**
 * Call Airsoft Defence directly with a short-lived bearer token, or send
 * requests to your application's same-origin backend using its session cookie.
 */
export class Client {
    #baseUrl;
    #token;
    #csrfToken;
    #timeoutMs;
    #session;

    /**
     * @param {object} [options] Client settings.
     * @param {string} [options.baseUrl] Absolute API URL or same-origin backend path. Overrides environment.
     * @param {'production'|'demo'} [options.environment='production'] Select the direct API host.
     * @param {string} [options.token] Short-lived bearer access token held in memory.
     * @param {boolean} [options.session=false] Use cookies with a same-origin backend.
     * @param {string} [options.csrfToken] Value from the backend for X-CSRF-Token on writes.
     * @param {number} [options.timeoutMs=30000] Timeout in milliseconds.
     * @throws {TypeError|RangeError} If settings are invalid.
     */
    constructor({
        baseUrl,
        token,
        session = false,
        csrfToken,
        timeoutMs = 30_000,
        environment = 'production',
    } = {}) {
        if (baseUrl === undefined) {
            if (environment !== 'production' && environment !== 'demo') {
                throw new TypeError('The environment must be production or demo.');
            }
            baseUrl = environment === 'demo' ? DEMO_BASE_URL : BASE_URL;
        }

        const currentOrigin = globalThis.location?.origin;
        if (typeof baseUrl !== 'string' || baseUrl.trim() !== baseUrl || /[?#]/.test(baseUrl)) {
            throw new TypeError('Use an API URL without whitespace padding, a query, or a fragment.');
        }
        const url = new URL(baseUrl, currentOrigin);
        if (url.username || url.password
            || (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname)))) {
            throw new TypeError('Use HTTPS for the API URL. HTTP is allowed for loopback.');
        }
        if (session && (url.origin !== currentOrigin || token !== undefined)) {
            throw new TypeError('Session mode requires a same-origin backend and uses its cookies.');
        }
        if (token !== undefined && (typeof token !== 'string' || !token || /[^!-~]/.test(token))) {
            throw new TypeError('Provide a bearer token without whitespace or control characters.');
        }
        if (csrfToken !== undefined && (!session || typeof csrfToken !== 'string'
            || !csrfToken || /[^!-~]/.test(csrfToken))) {
            throw new TypeError('Provide a valid CSRF token only in same-origin session mode.');
        }
        if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
            throw new RangeError('timeoutMs must be an integer between 1 and 2147483647.');
        }

        this.#baseUrl = url.href.replace(/\/+$/, '');
        this.#token = token;
        this.#csrfToken = csrfToken;
        this.#timeoutMs = timeoutMs;
        this.#session = session;
    }

    /**
     * Request the API login response without using a browser cookie or bearer token.
     * @param {string} email Account email.
     * @param {string} password Account password.
     * @returns {Promise<JsonResponse>} Raw login response.
     */
    login(email, password) {
        this.#requireDirectSignIn();
        return this.#send('POST', '/login', { json: { email, password }, anonymous: true });
    }

    /**
     * Submit the authenticator code for a pending API challenge.
     * @param {string} tempToken The temporary challenge token.
     * @param {string} code Six-digit authenticator code as text.
     * @returns {Promise<JsonResponse>} Raw verification response.
     */
    verifyTwoFactor(tempToken, code) {
        this.#requireDirectSignIn();
        return this.#send('POST', '/two-factor/verify', {
            json: { temp_token: tempToken, code },
            anonymous: true,
        });
    }

    /**
     * Submit an unused account recovery code for a pending API challenge.
     * @param {string} tempToken The temporary challenge token.
     * @param {string} recoveryCode One-time recovery code.
     * @returns {Promise<JsonResponse>} Raw verification response.
     */
    recoverTwoFactor(tempToken, recoveryCode) {
        this.#requireDirectSignIn();
        return this.#send('POST', '/two-factor/recovery', {
            json: { temp_token: tempToken, recovery_code: recoveryCode },
            anonymous: true,
        });
    }

    /** Keep direct Sanctum bearer authentication separate from app-cookie mode. */
    #requireDirectSignIn() {
        if (this.#session) {
            throw new TypeError('Use a direct API client for Sanctum bearer sign-in.');
        }
    }

    /**
     * Start a Sanctum sign-in with the user's email and password.
     * @param {string} email Account email.
     * @param {string} password Account password.
     * @returns {Promise<SanctumResult>} Pending two-factor challenge or authenticated session.
     * @throws {ApiError|TransportError} If sign-in fails or the response is unexpected.
     */
    async sanctumLogin(email, password) {
        return this.#sanctumResult(await this.login(email, password), true);
    }

    /**
     * Complete a Sanctum challenge with its current six-digit authenticator code.
     * @param {string} tempToken The temporary token from sanctumLogin().
     * @param {string} code Authenticator code as text, preserving leading zeroes.
     * @returns {Promise<SanctumSession>} Authenticated session.
     * @throws {ApiError|TransportError} If verification fails or the response is unexpected.
     */
    async sanctumVerifyTwoFactor(tempToken, code) {
        return this.#sanctumResult(await this.verifyTwoFactor(tempToken, code), false);
    }

    /**
     * Complete a Sanctum challenge with an unused account recovery code.
     * @param {string} tempToken The temporary token from sanctumLogin().
     * @param {string} recoveryCode One-time recovery code as text.
     * @returns {Promise<SanctumSession>} Authenticated session.
     * @throws {ApiError|TransportError} If recovery fails or the response is unexpected.
     */
    async sanctumRecoverTwoFactor(tempToken, recoveryCode) {
        return this.#sanctumResult(await this.recoverTwoFactor(tempToken, recoveryCode), false);
    }

    /**
     * Convert the API's response into the SDK's login or challenge result.
     * @param {object|null} response Decoded API response.
     * @param {boolean} allowChallenge Whether this endpoint can initiate a challenge.
     * @returns {SanctumResult}
     */
    #sanctumResult(response, allowChallenge) {
        if (response?.requires_2fa === true) {
            const tempToken = response.temp_token;
            if (allowChallenge && typeof tempToken === 'string' && tempToken && !/[^!-~]/.test(tempToken)) {
                return { status: 'two_factor_required', tempToken };
            }
            throw new TransportError('Airsoft Defence returned an invalid two-factor challenge.');
        }

        const token = response?.token;
        if (typeof token !== 'string' || !token || /[^!-~]/.test(token)) {
            throw new TransportError('Airsoft Defence did not return a valid Sanctum bearer token.');
        }

        return {
            status: 'authenticated',
            token,
            user: response.user && typeof response.user === 'object' && !Array.isArray(response.user)
                ? response.user
                : null,
            client: this.withToken(token),
        };
    }

    /**
     * Return a new direct client with a replacement bearer token.
     * @param {string} token New short-lived access token.
     * @returns {Client}
     */
    withToken(token) {
        if (this.#session) {
            throw new TypeError('Session mode uses your backend session for authentication.');
        }

        return new Client({ baseUrl: this.#baseUrl, token, timeoutMs: this.#timeoutMs });
    }

    /** @returns {Promise<JsonResponse>} Public API health response. */
    ping() {
        return this.#send('GET', '/ping', { anonymous: true });
    }

    /** @returns {Promise<JsonResponse>} State of the current API session. */
    sessionCheck() {
        return this.request('GET', '/session-check');
    }

    /** @returns {Promise<JsonResponse>} User represented by the active session or token. */
    currentUser() {
        return this.request('GET', '/user');
    }

    /** @returns {Promise<JsonResponse>} Account details available to the active user. */
    userDetails() {
        return this.request('GET', '/users/details');
    }

    /**
     * List the sites visible to the current account.
     * @param {Query} [query] Filters documented for GET /sites.
     * @returns {Promise<JsonResponse>}
     */
    listSites(query) {
        return this.request('GET', '/sites', { query });
    }

    /**
     * Read a site by ID.
     * @param {ResourceId} siteId site record ID.
     * @returns {Promise<JsonResponse>}
     */
    getSite(siteId) {
        return this.request('GET', '/sites/' + recordId(siteId));
    }

    /**
     * List the stores visible to the current account.
     * @param {Query} [query] Filters such as search.
     * @returns {Promise<JsonResponse>}
     */
    listStores(query) {
        return this.request('GET', '/stores', { query });
    }

    /**
     * Read a store by ID.
     * @param {ResourceId} storeId store record ID.
     * @returns {Promise<JsonResponse>}
     */
    getStore(storeId) {
        return this.request('GET', '/stores/' + recordId(storeId));
    }

    /**
     * List one page of games. Response pagination follows the API.
     * @param {number} [page=1] Requested page.
     * @param {number} [perPage=25] Requested page size.
     * @returns {Promise<JsonResponse>}
     */
    listGames(page = 1, perPage = 25) {
        return this.request('GET', '/games', { query: { page, per_page: perPage } });
    }

    /**
     * Read a game by ID.
     * @param {ResourceId} gameId game record ID.
     * @returns {Promise<JsonResponse>}
     */
    getGame(gameId) {
        return this.request('GET', '/games/' + recordId(gameId));
    }

    /**
     * Read the API's defence status for an authorised player lookup.
     * @param {ResourceId} playerId Player record ID returned by the API.
     * @returns {Promise<JsonResponse>}
     */
    playerStatus(playerId) {
        return this.request('GET', '/players/' + recordId(playerId) + '/status');
    }

    /**
     * Record an attendee's check-in. The API may reject duplicate attendance with 409.
     * @param {ResourceId} siteId site record ID.
     * @param {ResourceId} userId Attendee's user record ID.
     * @param {object} [data] Optional request body, including play_date (YYYY-MM-DD).
     * @returns {Promise<JsonResponse>}
     */
    checkInPlayer(siteId, userId, data) {
        return this.request('POST', '/games/checkin/' + recordId(siteId) + '/' + recordId(userId), { json: data });
    }

    /**
     * Record the current user's check-in at the specified site.
     * @param {ResourceId} siteId site record ID.
     * @param {object} [data] Optional request body, including play_date and location.
     * @returns {Promise<JsonResponse>}
     */
    selfCheckIn(siteId, data) {
        return this.request('POST', '/games/self-checkin/' + recordId(siteId), { json: data });
    }

    /**
     * Read the current legal document versions.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    legalVersions() {
        return this.request('GET', '/legal/versions');
    }

    /**
     * Read the current terms of service.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    termsOfService() {
        return this.request('GET', '/legal/terms');
    }

    /**
     * Read the current privacy policy.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    privacyPolicy() {
        return this.request('GET', '/legal/privacy');
    }

    /**
     * Record the signed-in user's acceptance of the current terms.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    acceptLegalDocuments() {
        return this.request('POST', '/legal/accept');
    }

    /**
     * List audit entries visible to the authenticated account.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listAudits(query) {
        return this.request('GET', '/audits', { query });
    }

    /**
     * List roles available to the authenticated account.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listRoles(query) {
        return this.request('GET', '/roles', { query });
    }

    /**
     * Read one role.
     * @param {ResourceId} roleId ID of the role.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getRole(roleId) {
        return this.request('GET', `/roles/${recordId(roleId)}`);
    }

    /**
     * Update a role using the API's role fields.
     * @param {ResourceId} roleId ID of the role.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updateRole(roleId, data) {
        return this.request('PUT', `/roles/${recordId(roleId)}`, { json: data });
    }

    /**
     * Assign one role to a user.
     * @param {ResourceId} userId ID of the user.
     * @param {ResourceId} roleId ID of the role.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    assignRole(userId, roleId) {
        return this.request('POST', `/roles/assign/${recordId(userId)}/${recordId(roleId)}`);
    }

    /**
     * Replace a user's roles by name.
     * @param {ResourceId} userId ID of the user.
     * @param {string[]} roles Role names to assign.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    replaceUserRoles(userId, roles) {
        return this.request('POST', `/roles/assign/${recordId(userId)}`, { json: {roles} });
    }

    /**
     * Create a site using its details and address fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    createSite(data) {
        return this.request('POST', '/sites', { json: data });
    }

    /**
     * Read the site count visible to the account.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    siteCount() {
        return this.request('GET', '/sites/count');
    }

    /**
     * Update a site's details and address fields.
     * @param {ResourceId} siteId ID of the site.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updateSite(siteId, data) {
        return this.request('PUT', `/sites/${recordId(siteId)}`, { json: data });
    }

    /**
     * Upload a JPEG, PNG or WebP photo for a site.
     * @param {ResourceId} siteId ID of the site.
     * @param {Blob} photo Image file to upload.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    uploadSitePhoto(siteId, photo) {
        return this.#uploadPhoto(`/sites/${recordId(siteId)}/photo`, photo);
    }

    /**
     * Attach a user to a site.
     * @param {ResourceId} siteId ID of the site.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    attachUserToSite(siteId, userId) {
        return this.request('POST', `/sites/${recordId(siteId)}/attach-user/${recordId(userId)}`);
    }

    /**
     * Remove a user from a site.
     * @param {ResourceId} siteId ID of the site.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    removeUserFromSite(siteId, userId) {
        return this.request('POST', `/sites/${recordId(siteId)}/remove-user/${recordId(userId)}`);
    }

    /**
     * Read a site's paginated history.
     * @param {ResourceId} siteId ID of the site.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    siteHistory(siteId, query) {
        return this.request('GET', `/sites/${recordId(siteId)}/history`, { query });
    }

    /**
     * Create a store using its details and address fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    createStore(data) {
        return this.request('POST', '/stores', { json: data });
    }

    /**
     * Read the store count visible to the account.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    storeCount() {
        return this.request('GET', '/stores/count');
    }

    /**
     * Upload a JPEG, PNG or WebP photo for a store.
     * @param {ResourceId} storeId ID of the store.
     * @param {Blob} photo Image file to upload.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    uploadStorePhoto(storeId, photo) {
        return this.#uploadPhoto(`/stores/${recordId(storeId)}/photo`, photo);
    }

    /**
     * Attach a user to a store.
     * @param {ResourceId} storeId ID of the store.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    attachUserToStore(storeId, userId) {
        return this.request('POST', `/stores/${recordId(storeId)}/attach-user/${recordId(userId)}`);
    }

    /**
     * Remove a user from a store.
     * @param {ResourceId} storeId ID of the store.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    removeUserFromStore(storeId, userId) {
        return this.request('POST', `/stores/${recordId(storeId)}/remove-user/${recordId(userId)}`);
    }

    /**
     * List users visible to the authenticated account.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listUsers(query) {
        return this.request('GET', '/users', { query });
    }

    /**
     * List user identifiers with optional pagination.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listUserIds(query) {
        return this.request('GET', '/users/ids', { query });
    }

    /**
     * Read a user by ID.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getUser(userId) {
        return this.request('GET', `/users/${recordId(userId)}`);
    }

    /**
     * Change the authenticated user's password.
     * @param {string} oldPassword Current password.
     * @param {string} password New password.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    changePassword(oldPassword, password) {
        return this.request('POST', '/users/password', { json: {old_password: oldPassword, password, password_confirmation: password} });
    }

    /**
     * Read the game count visible to the account.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    gameCount() {
        return this.request('GET', '/games/count');
    }

    /**
     * Issue a penalty point using the game and penalty type IDs.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    issuePenaltyPoint(data) {
        return this.request('POST', '/penalty-points', { json: data });
    }

    /**
     * Update a penalty point using its editable fields.
     * @param {ResourceId} penaltyPointId ID of the penalty point.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updatePenaltyPoint(penaltyPointId, data) {
        return this.request('PUT', `/penalty-points/${recordId(penaltyPointId)}`, { json: data });
    }

    /**
     * Revoke a penalty point.
     * @param {ResourceId} penaltyPointId ID of the penalty point.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    revokePenaltyPoint(penaltyPointId) {
        return this.request('POST', `/penalty-points/${recordId(penaltyPointId)}/revoke`);
    }

    /**
     * Reinstate a revoked penalty point.
     * @param {ResourceId} penaltyPointId ID of the penalty point.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    reinstatePenaltyPoint(penaltyPointId) {
        return this.request('POST', `/penalty-points/${recordId(penaltyPointId)}/reinstate`);
    }

    /**
     * List the available penalty point types.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listPenaltyPointTypes() {
        return this.request('GET', '/penalty-point-types');
    }

    /**
     * Read the history for a metric such as player_count.
     * @param {string} metric Metric key.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getMetrics(metric) {
        return this.request('GET', '/metrics', { query: { metric } });
    }

    /**
     * Check whether a user has an active membership payment.
     * @param {ResourceId} userId ID of the user.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    hasActivePayment(userId) {
        return this.request('GET', `/payments/active/${recordId(userId)}`);
    }

    /**
     * Read the current membership payment amount.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getPaymentAmount() {
        return this.request('GET', '/payments/amount');
    }

    /**
     * Submit the API's membership payment fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    processPayment(data) {
        return this.request('POST', '/payments/process', { json: data });
    }

    /**
     * Read the status of a payment.
     * @param {ResourceId} paymentId ID of the payment.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getPaymentStatus(paymentId) {
        return this.request('GET', `/payments/status/${recordId(paymentId)}`);
    }

    /**
     * Record a payment failure and an optional error code.
     * @param {ResourceId} paymentId ID of the payment.
     * @param {string} [error] Optional payment error code.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    markPaymentFailed(paymentId, error) {
        return this.request('POST', `/payments/failed/${recordId(paymentId)}`, { json: error === undefined ? {} : { error } });
    }

    /**
     * List players visible to the authenticated account.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listPlayers(query) {
        return this.request('GET', '/players', { query });
    }

    /**
     * Create a player using the API's registration fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    createPlayer(data) {
        return this.request('POST', '/players', { json: data });
    }

    /**
     * Read the player count visible to the account.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    playerCount() {
        return this.request('GET', '/players/count');
    }

    /**
     * Search or resolve a player using the account's permitted lookup fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    searchPlayer(data) {
        return this.request('POST', '/players/search', { json: data });
    }

    /**
     * Search by a printed member_id string or a player record id (UUID).
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    searchPlayers(data) {
        return this.request('POST', '/players/search-list', { json: data });
    }

    /**
     * Resolve a printed member ID, then check the matching player's defence.
     * @param {string} memberId Membership reference, typically a hexadecimal string.
     * @returns {Promise<JsonResponse|null>} Defence status, or null when no player matches.
     * @throws {TransportError} If the lookup is ambiguous or the API response is invalid.
     */
    async playerStatusByMemberId(memberId) {
        if (typeof memberId !== 'string') {
            throw new TypeError('Pass the member ID as a string.');
        }

        const lookup = await this.searchPlayers({ member_id: memberId });
        const members = lookup?.members;
        if (!Array.isArray(members)) {
            throw new TransportError('The API did not return a player list.');
        }
        if (members.length === 0) {
            return null;
        }
        if (members.length !== 1) {
            throw new TransportError('The member ID matched more than one player.');
        }

        const playerId = members[0]?.id;
        if (typeof playerId !== 'string' && typeof playerId !== 'number') {
            throw new TransportError('The API did not return a player record ID.');
        }

        const status = await this.playerStatus(playerId);
        if (typeof status?.valid !== 'boolean') {
            throw new TransportError('The API did not return a boolean defence status.');
        }
        return status;
    }


    /**
     * Read one player by ID.
     * @param {ResourceId} playerId ID of the player.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getPlayer(playerId) {
        return this.request('GET', `/players/${recordId(playerId)}`);
    }

    /**
     * Update a player using the API's editable fields.
     * @param {ResourceId} playerId ID of the player.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updatePlayer(playerId, data) {
        return this.request('PUT', `/players/${recordId(playerId)}`, { json: data });
    }

    /**
     * Submit the checks that were completed during player validation.
     * @param {ResourceId} playerId ID of the player.
     * @param {Record<string, boolean>} verified Verification flags by field.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    validatePlayer(playerId, verified) {
        return this.request('POST', `/players/${recordId(playerId)}/validate`, { json: {verified} });
    }

    /**
     * Renew a player membership under the sponsoring site.
     * @param {ResourceId} playerId ID of the player.
     * @param {ResourceId} siteId Sponsoring site ID.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    siteSponsoredRenewal(playerId, siteId) {
        return this.request('POST', `/players/${recordId(playerId)}/site-sponsored-renewal`, { json: {site_id: siteId} });
    }

    /**
     * Upload a JPEG, PNG or WebP photo for a player.
     * @param {ResourceId} playerId ID of the player.
     * @param {Blob} photo Image file to upload.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    uploadPlayerPhoto(playerId, photo) {
        return this.#uploadPhoto(`/players/${recordId(playerId)}/photo`, photo);
    }

    /**
     * Read the police holds visible for a player.
     * @param {ResourceId} playerId ID of the player.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listPoliceHolds(playerId) {
        return this.request('GET', `/police-holds/${recordId(playerId)}`);
    }

    /**
     * Create a police hold using its player ID and note fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    createPoliceHold(data) {
        return this.request('POST', '/police-holds', { json: data });
    }

    /**
     * Update the editable details of a police hold.
     * @param {ResourceId} policeHoldId ID of the police hold.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updatePoliceHold(policeHoldId, data) {
        return this.request('PUT', `/police-holds/${recordId(policeHoldId)}`, { json: data });
    }

    /**
     * Delete a police hold.
     * @param {ResourceId} policeHoldId ID of the police hold.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    deletePoliceHold(policeHoldId) {
        return this.request('DELETE', `/police-holds/${recordId(policeHoldId)}`);
    }

    /**
     * Lift a police hold.
     * @param {ResourceId} policeHoldId ID of the police hold.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    liftPoliceHold(policeHoldId) {
        return this.request('POST', `/police-holds/${recordId(policeHoldId)}/lift`);
    }

    /**
     * Generate a one-time code for the signed-in player lookup flow.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    generateLookupOtp() {
        return this.request('POST', '/player-lookup/otp');
    }

    /**
     * Request lookup access using the player's member ID.
     * @param {string} memberId Printed member ID, typically a hexadecimal string.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    requestPlayerLookupAccess(memberId) {
        return this.request('POST', '/player-lookup/request', { json: {member_id: memberId} });
    }

    /**
     * List pending requests for the authenticated player.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listPendingLookupRequests() {
        return this.request('GET', '/player-lookup/pending');
    }

    /**
     * Read the state of a player lookup request.
     * @param {ResourceId} lookupAccessId ID of the lookup access.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getPlayerLookupStatus(lookupAccessId) {
        return this.request('GET', `/player-lookup/${recordId(lookupAccessId)}/status`);
    }

    /**
     * Approve or deny a player lookup request.
     * @param {ResourceId} lookupAccessId ID of the lookup access.
     * @param {'approve'|'deny'} decision Lookup decision.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    decidePlayerLookupRequest(lookupAccessId, decision) {
        return this.request('POST', `/player-lookup/${recordId(lookupAccessId)}/decision`, { json: {decision} });
    }

    /**
     * Signal that the requester is away.
     * @param {ResourceId} lookupAccessId ID of the lookup access.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    signalPlayerLookupRequesterAway(lookupAccessId) {
        return this.request('POST', `/player-lookup/${recordId(lookupAccessId)}/signal-away`);
    }

    /**
     * Read the authenticated user's profile.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getProfile() {
        return this.request('GET', '/profile');
    }

    /**
     * Update the authenticated user's profile fields.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updateProfile(data) {
        return this.request('PUT', '/profile', { json: data });
    }

    /**
     * Resolve an Airsoft Defence lookup code.
     * @param {string} lookupCode Airsoft Defence lookup code.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    searchUri(lookupCode) {
        return this.request('POST', '/uri/search', { json: {lookup_code: lookupCode} });
    }

    /**
     * Start hosted retailer approval with an installation ID, callback and PKCE challenge. Your same-origin backend supplies the saved setup proof and returns safe connection details.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    startStoreConnection() {
        this.#requireServerProxy();
        return this.request('POST', '/integrations/store/connections');
    }

    /**
     * Redeem hosted retailer approval using the original verifier and one-time proof. Your same-origin backend supplies the saved setup proof and returns safe connection details.
     * @param {ResourceId} attemptId ID of the attempt.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    redeemStoreConnection(attemptId) {
        this.#requireServerProxy();
        return this.request('POST', `/integrations/store/connections/${recordId(attemptId)}/redeem`);
    }

    /**
     * List OAuth clients owned by the authorised account. Requires a same-origin backend that handles OAuth credentials.
     * @param {Query} [query] Optional filters and pagination.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    listOAuthClients(query) {
        this.#requireServerProxy();
        return this.request('GET', '/oauth/clients', { query });
    }

    /**
     * Read an OAuth client owned by the authorised account. Requires a same-origin backend that handles OAuth credentials.
     * @param {ResourceId} clientId ID of the client.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getOAuthClient(clientId) {
        this.#requireServerProxy();
        return this.request('GET', `/oauth/clients/${recordId(clientId)}`);
    }

    /**
     * Update an OAuth client's permitted settings. Requires a same-origin backend that handles OAuth credentials.
     * @param {ResourceId} clientId ID of the client.
     * @param {object} data Payload fields documented for this action.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    updateOAuthClient(clientId, data) {
        this.#requireServerProxy();
        return this.request('PUT', `/oauth/clients/${recordId(clientId)}`, { json: data });
    }

    /**
     * Revoke an owned OAuth client. Requires a same-origin backend that handles OAuth credentials.
     * @param {ResourceId} clientId ID of the client.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    revokeOAuthClient(clientId) {
        this.#requireServerProxy();
        return this.request('DELETE', `/oauth/clients/${recordId(clientId)}`);
    }

    /**
     * Read the OAuth scopes available to the authorised account. Requires a same-origin backend that handles OAuth credentials.
     * @returns {Promise<JsonResponse|null>} Decoded response.
     */
    getAvailableOAuthScopes() {
        this.#requireServerProxy();
        return this.request('GET', '/oauth/available-scopes');
    }

    /**
     * Call a documented JSON endpoint relative to the configured API URL.
     * @param {string} method HTTP method.
     * @param {string} path API-relative path, such as /legal/versions.
     * @param {object} [options] Query and body configuration.
     * @param {Query} [options.query] Query parameters passed separately from the path.
     * @param {object} [options.json] JSON object or array for writes.
     * @returns {Promise<JsonResponse>}
     * @throws {ApiError|TransportError|TypeError}
     */
    request(method, path, { query, json } = {}) {
        return this.#send(method, path, { query, json });
    }


    /** Upload one image using Fetch's generated multipart boundary. */
    #uploadPhoto(path, photo) {
        if (!(photo instanceof Blob)) {
            throw new TypeError('Provide an image File or Blob.');
        }
        const multipart = new FormData();
        multipart.append('photo', photo);
        return this.#send('POST', path, { multipart });
    }


    /** Require the app's own backend for operations involving confidential credentials. */
    #requireServerProxy() {
        if (!this.#session) {
            throw new TypeError('Use a same-origin session backend for this operation.');
        }
    }

    /**
     * Ask the same-origin backend to register an OAuth client and keep its secret server-side.
     * @param {string} name Application name.
     * @param {string} redirectUri Registered callback URL.
     * @param {string} [description] Application description.
     * @returns {Promise<JsonResponse>}
     */
    registerOAuthClient(name, redirectUri, description) {
        this.#requireServerProxy();
        return this.request('POST', '/oauth/clients', { json: { name, redirect_uri: redirectUri, description } });
    }

    /**
     * Ask the same-origin backend to obtain a client-credentials token.
     * The backend uses its saved secret and returns application session information.
     * @param {string} clientId ID of a client managed by your backend.
     * @param {string} [scope] Requested OAuth scope.
     * @returns {Promise<JsonResponse>}
     */
    clientCredentials(clientId, scope) {
        this.#requireServerProxy();
        return this.request('POST', '/oauth/token', { json: { grant_type: 'client_credentials', client_id: clientId, scope } });
    }

    /**
     * Ask the backend to exchange the authorisation code it saved after browser consent.
     * @param {string} clientId ID of a client managed by your backend.
     * @returns {Promise<JsonResponse>}
     */
    exchangeAuthorizationCode(clientId) {
        this.#requireServerProxy();
        return this.request('POST', '/oauth/token', { json: { grant_type: 'authorization_code', client_id: clientId } });
    }

    /**
     * Ask the backend to refresh its stored token for the current application session.
     * @param {string} clientId ID of a client managed by your backend.
     * @returns {Promise<JsonResponse>}
     */
    refreshOAuthToken(clientId) {
        this.#requireServerProxy();
        return this.request('POST', '/oauth/token', { json: { grant_type: 'refresh_token', client_id: clientId } });
    }


    /**
     * Prepare a single Fetch request and classify the response.
     * @param {string} method HTTP method.
     * @param {string} path API-relative route.
     * @param {{query?: Query, json?: object, multipart?: FormData, anonymous?: boolean}} options Request options.
     * @returns {Promise<JsonResponse>}
     */
    async #send(method, path, { query, json, multipart, anonymous = false }) {
        const verb = typeof method === 'string' ? method.toUpperCase() : '';
        if (!HTTP_METHODS.has(verb) || typeof path !== 'string' || /\s/.test(path)
            || !/^(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/.test(path)) {
            throw new TypeError('Provide a supported method and an API-relative path.');
        }

        const url = new URL(this.#baseUrl + path);
        for (const [key, value] of Object.entries(query ?? {})) {
            for (const entry of Array.isArray(value) ? value : [value]) {
                if (entry !== undefined && entry !== null) {
                    url.searchParams.append(key, String(entry));
                }
            }
        }

        const headers = { Accept: 'application/json' };
        // Direct requests never carry cookies. Same-origin session requests
        // rely on the backend's cookie and may carry its CSRF header.
        if (!anonymous && this.#token) {
            headers.Authorization = 'Bearer ' + this.#token;
        }
        if (this.#csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(verb)) {
            headers['X-CSRF-Token'] = this.#csrfToken;
        }

        let body;
        if (multipart !== undefined) {
            body = multipart;
        } else if (json !== undefined) {
            if (json === null || typeof json !== 'object' || verb === 'GET' || verb === 'HEAD') {
                throw new TypeError('Provide a JSON object or array for a method that permits a body.');
            }
            headers['Content-Type'] = 'application/json';
            body = JSON.stringify(json);
        }

        let response;
        let raw;
        try {
            response = await fetch(url, {
                method: verb,
                headers,
                body,
                credentials: this.#session && !anonymous ? 'same-origin' : 'omit',
                redirect: 'manual',
                signal: AbortSignal.timeout(this.#timeoutMs),
            });
            // Browsers hide the status and headers of manually handled redirects.
            if (response.type !== 'opaqueredirect') {
                raw = await response.text();
            }
        } catch (cause) {
            throw new TransportError('Could not complete the Airsoft Defence HTTP request.', cause);
        }
        if (response.type === 'opaqueredirect') {
            throw new TransportError('The request redirected. Check the API URL or your app session.');
        }

        let decoded = null;
        if (raw) {
            try {
                const candidate = JSON.parse(raw);
                if (candidate !== null && typeof candidate === 'object') {
                    decoded = candidate;
                }
            } catch (cause) {
                if (response.ok) {
                    throw new TransportError('Airsoft Defence returned invalid JSON.', cause);
                }
            }
        }
        if (!response.ok) {
            throw new ApiError(response.status, decoded, response.headers.get('Retry-After'));
        }
        if (raw && decoded === null) {
            throw new TransportError('Airsoft Defence returned an unexpected JSON response.');
        }

        return decoded;
    }
}
