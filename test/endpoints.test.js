import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, Client } from '../src/airsoft-defense.js';

// Payload fixtures exercise wrapper encoding. API field validation belongs to the service.
const endpoints = [
    ["legalVersions","GET","/legal/versions",[],null,null,false],
    ["termsOfService","GET","/legal/terms",[],null,null,false],
    ["privacyPolicy","GET","/legal/privacy",[],null,null,false],
    ["acceptLegalDocuments","POST","/legal/accept",[],null,null,false],
    ["listAudits","GET","/audits",[{"page":2}],null,"page=2",false],
    ["listRoles","GET","/roles",[{"page":2}],null,"page=2",false],
    ["getRole","GET","/roles/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["updateRole","PUT","/roles/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["assignRole","POST","/roles/assign/550e8400-e29b-41d4-a716-446655440000/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["replaceUserRoles","POST","/roles/assign/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",["Player"]],{"roles":["Player"]},null,false],
    ["createSite","POST","/sites",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["siteCount","GET","/sites/count",[],null,null,false],
    ["updateSite","PUT","/sites/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["uploadSitePhoto","POST","/sites/550e8400-e29b-41d4-a716-446655440000/photo",["550e8400-e29b-41d4-a716-446655440000","@photo"],null,"multipart",false],
    ["attachUserToSite","POST","/sites/550e8400-e29b-41d4-a716-446655440000/attach-user/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["removeUserFromSite","POST","/sites/550e8400-e29b-41d4-a716-446655440000/remove-user/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["siteHistory","GET","/sites/550e8400-e29b-41d4-a716-446655440000/history",["550e8400-e29b-41d4-a716-446655440000",{"page":2}],null,"page=2",false],
    ["createStore","POST","/stores",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["storeCount","GET","/stores/count",[],null,null,false],
    ["uploadStorePhoto","POST","/stores/550e8400-e29b-41d4-a716-446655440000/photo",["550e8400-e29b-41d4-a716-446655440000","@photo"],null,"multipart",false],
    ["attachUserToStore","POST","/stores/550e8400-e29b-41d4-a716-446655440000/attach-user/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["removeUserFromStore","POST","/stores/550e8400-e29b-41d4-a716-446655440000/remove-user/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["getUser","GET","/users/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["changePassword","POST","/users/password",["old","new"],{"old_password":"old","password":"new","password_confirmation":"new"},null,false],
    ["gameCount","GET","/games/count",[],null,null,false],
    ["issuePenaltyPoint","POST","/penalty-points",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["updatePenaltyPoint","PUT","/penalty-points/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["revokePenaltyPoint","POST","/penalty-points/550e8400-e29b-41d4-a716-446655440000/revoke",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["reinstatePenaltyPoint","POST","/penalty-points/550e8400-e29b-41d4-a716-446655440000/reinstate",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["listPenaltyPointTypes","GET","/penalty-point-types",[],null,null,false],
    ["getMetrics","GET","/metrics",["player_count"],null,"metric=player_count",false],
    ["hasActivePayment","GET","/payments/active/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["getPaymentAmount","GET","/payments/amount",[],null,null,false],
    ["processPayment","POST","/payments/process",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["getPaymentStatus","GET","/payments/status/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["markPaymentFailed","POST","/payments/failed/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000","declined"],{"error":"declined"},null,false],
    ["createPlayer","POST","/players",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["playerCount","GET","/players/count",[],null,null,false],
    ["searchPlayer","POST","/players/search",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["searchPlayers","POST","/players/search-list",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["getPlayer","GET","/players/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["updatePlayer","PUT","/players/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["validatePlayer","POST","/players/550e8400-e29b-41d4-a716-446655440000/validate",["550e8400-e29b-41d4-a716-446655440000",{"name":true}],{"verified":{"name":true}},null,false],
    ["siteSponsoredRenewal","POST","/players/550e8400-e29b-41d4-a716-446655440000/site-sponsored-renewal",["550e8400-e29b-41d4-a716-446655440000","550e8400-e29b-41d4-a716-446655440000"],{"site_id":"550e8400-e29b-41d4-a716-446655440000"},null,false],
    ["uploadPlayerPhoto","POST","/players/550e8400-e29b-41d4-a716-446655440000/photo",["550e8400-e29b-41d4-a716-446655440000","@photo"],null,"multipart",false],
    ["listPoliceHolds","GET","/police-holds/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["createPoliceHold","POST","/police-holds",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["updatePoliceHold","PUT","/police-holds/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["deletePoliceHold","DELETE","/police-holds/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["liftPoliceHold","POST","/police-holds/550e8400-e29b-41d4-a716-446655440000/lift",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["generateLookupOtp","POST","/player-lookup/otp",[],null,null,false],
    ["requestPlayerLookupAccess","POST","/player-lookup/request",["00ab12cd34ef5"],{"member_id":"00ab12cd34ef5"},null,false],
    ["listPendingLookupRequests","GET","/player-lookup/pending",[],null,null,false],
    ["getPlayerLookupStatus","GET","/player-lookup/550e8400-e29b-41d4-a716-446655440000/status",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["decidePlayerLookupRequest","POST","/player-lookup/550e8400-e29b-41d4-a716-446655440000/decision",["550e8400-e29b-41d4-a716-446655440000","approve"],{"decision":"approve"},null,false],
    ["signalPlayerLookupRequesterAway","POST","/player-lookup/550e8400-e29b-41d4-a716-446655440000/signal-away",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["getProfile","GET","/profile",[],null,null,false],
    ["updateProfile","PUT","/profile",[{"note":"fixture"}],{"note":"fixture"},null,false],
    ["searchUri","POST","/uri/search",["A1B2"],{"lookup_code":"A1B2"},null,false],
    ["startStoreConnection","POST","/integrations/store/connections",[],null,null,false],
    ["redeemStoreConnection","POST","/integrations/store/connections/550e8400-e29b-41d4-a716-446655440000/redeem",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["listOAuthClients","GET","/oauth/clients",[{"page":2}],null,"page=2",false],
    ["getOAuthClient","GET","/oauth/clients/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["updateOAuthClient","PUT","/oauth/clients/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000",{"note":"fixture"}],{"note":"fixture"},null,false],
    ["revokeOAuthClient","DELETE","/oauth/clients/550e8400-e29b-41d4-a716-446655440000",["550e8400-e29b-41d4-a716-446655440000"],null,null,false],
    ["getAvailableOAuthScopes","GET","/oauth/available-scopes",[],null,null,false],
    ["registerOAuthClient","POST","/oauth/clients",["Fixture","https://shop.example/callback","Example"],{"name":"Fixture","redirect_uri":"https://shop.example/callback","description":"Example"},null,false],
    ["clientCredentials","POST","/oauth/token",["client","user"],{"grant_type":"client_credentials","client_id":"client","scope":"user"},null,false],
    ["exchangeAuthorizationCode","POST","/oauth/token",["client"],{"grant_type":"authorization_code","client_id":"client"},null,false],
    ["refreshOAuthToken","POST","/oauth/token",["client"],{"grant_type":"refresh_token","client_id":"client"},null,false],
];

test('named endpoint wrappers send the documented request', async (context) => {
    const location = Object.getOwnPropertyDescriptor(globalThis, 'location');
    Object.defineProperty(globalThis, 'location', { value: new URL('https://app.example.test'), configurable: true });
    context.after(() => {
        if (location) Object.defineProperty(globalThis, 'location', location);
        else delete globalThis.location;
    });
    const client = new Client({ baseUrl: '/api', session: true, csrfToken: 'fixture-csrf' });
    const photo = new Blob(['fixture'], { type: 'image/png' });
    let request;
    context.mock.method(globalThis, 'fetch', async (url, options) => {
        request = new Request(url, options);
        return Response.json({ ok: true });
    });
    for (const [name, verb, path, args, payload, encoding, bearer] of endpoints) {
        await context.test(name, async () => {
            assert.deepEqual(await client[name](...args.map((arg) => arg === '@photo' ? photo : arg)), { ok: true });
            const url = new URL(request.url);
            assert.equal(url.pathname, '/api' + path);
            assert.equal(url.search, encoding && encoding !== 'multipart' ? '?' + encoding : '');
            assert.equal(request.method, verb);
            assert.equal(request.headers.get('authorization'), bearer ? 'Bearer fixture-token' : null);
            if (encoding === 'multipart') {
                assert.match(request.headers.get('content-type'), /^multipart\/form-data; boundary=/);
                assert.equal(await (await request.formData()).get('photo').text(), 'fixture');
            } else if (payload !== null) {
                assert.deepEqual(await request.json(), payload);
            } else {
                assert.equal(await request.text(), '');
            }
        });
    }

    await client.playerStatus('550e8400-e29b-41d4-a716-446655440000');
    assert.match(request.url, /550e8400-e29b-41d4-a716-446655440000\/status$/);
    assert.throws(() => client.getPlayer('../admin'), TypeError);
    const directClient = new Client();
    assert.throws(() => directClient.refreshOAuthToken('client'), TypeError);
    assert.throws(() => directClient.startStoreConnection(), TypeError);
});

/** Keep the member string separate from the record ID used in the status URL. */
test('checks defence by hexadecimal member ID', async (context) => {
    const memberId = '00ab12cd34ef5';
    const playerId = '550e8400-e29b-41d4-a716-446655440000';
    let members = [{ id: playerId, member_id: memberId }];
    const paths = [];
    context.mock.method(globalThis, 'fetch', async (url, options) => {
        const request = new Request(url, options);
        const path = new URL(request.url).pathname;
        paths.push(path);
        if (path.endsWith('/search-list')) {
            assert.equal(request.method, 'POST');
            assert.deepEqual(await request.json(), { member_id: memberId });
            return Response.json({ members });
        }
        return Response.json({ valid: false });
    });

    const client = new Client();
    assert.deepEqual(await client.playerStatusByMemberId(memberId), { valid: false });
    assert.deepEqual(paths, ['/api/players/search-list', '/api/players/' + playerId + '/status']);
    members = [];
    assert.equal(await client.playerStatusByMemberId(memberId), null);
    members = [{ id: playerId }, { id: playerId }];
    await assert.rejects(client.playerStatusByMemberId(memberId), /matched more than one/);
    assert.equal(paths.filter((path) => path.endsWith('/status')).length, 1);
});

test('disabled directory wrappers preserve API errors without retrying', async (context) => {
    const client = new Client({ baseUrl: 'https://app.example.test/api', token: 'fixture-token' });
    const fixtures = [
        ['/users', () => client.listUsers({ page: 2 }), 'User ID is required.'],
        ['/players', () => client.listPlayers({ page: 2 }), 'Member ID is required.'],
    ];
    for (const [path, call, requiredMessage] of fixtures) {
        for (const status of [400, 401, 403, 404, 429, 500]) {
            await context.test(path + ' HTTP ' + status, async (fixture) => {
                const message = status === 400 ? requiredMessage : 'Fixture HTTP ' + status;
                const fetch = fixture.mock.method(globalThis, 'fetch', async (url, options) => {
                    const request = new Request(url, options);
                    assert.equal(request.method, 'GET');
                    assert.equal(request.url, 'https://app.example.test/api' + path + '?page=2');
                    return Response.json({ message }, { status });
                });
                await assert.rejects(call, (error) => error instanceof ApiError
                    && error.statusCode === status && error.response?.message === message);
                assert.equal(fetch.mock.callCount(), 1);
            });
        }
    }
});
