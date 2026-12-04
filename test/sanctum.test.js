import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, Client, TransportError } from '../src/airsoft-defense.js';

/** Cover direct success, both challenge methods, and invalid server results. */
test('Sanctum sign-in only attaches a final bearer token', async (context) => {
    const requests = [];
    context.mock.method(globalThis, 'fetch', async (url, init) => {
        const request = new Request(url, init);
        requests.push(request);
        const body = request.method === 'POST' ? await request.json() : undefined;
        switch (url.pathname) {
            case '/api/login':
                if (body.email === 'bad@example.test') {
                    return Response.json({ requires_2fa: true, token: 'misleading' });
                }
                if (body.email === 'plain@example.test') {
                    return Response.json({ token: '1|plain', user: { id: 1 } });
                }
                return Response.json({ requires_2fa: true, temp_token: 'fixture-challenge' });
            case '/api/two-factor/verify':
                assert.equal(body.temp_token, 'fixture-challenge');
                if (body.code === 'invalid') {
                    return Response.json({ message: 'Invalid code' }, { status: 422 });
                }
                if (body.code === 'expiry') {
                    return Response.json({ message: 'Expired' }, { status: 401 });
                }
                assert.equal(body.code, '012345');
                return Response.json({ token: '2|verified', user: { id: 2 } });
            case '/api/two-factor/recovery':
                assert.deepEqual(body, { temp_token: 'fixture-challenge', recovery_code: 'one-time-code' });
                return Response.json({ token: '2|recovered' });
            case '/api/session-check':
                return Response.json({ authenticated: true, sanctum_token_refreshed: true });
            default:
                assert.fail('Unexpected path: ' + url.pathname);
        }
    });

    const sdk = new Client({ token: 'previous-token' });
    const plain = await sdk.sanctumLogin('plain@example.test', 'fixture-password');
    assert.equal(plain.status, 'authenticated');
    assert.equal(plain.token, '1|plain');
    assert.deepEqual(plain.user, { id: 1 });
    assert.equal(requests.at(-1).headers.get('Authorization'), null);
    assert.equal((await plain.client.sessionCheck()).sanctum_token_refreshed, true);
    assert.equal(requests.at(-1).headers.get('Authorization'), 'Bearer 1|plain');

    const challenge = await sdk.sanctumLogin('challenge@example.test', 'fixture-password');
    assert.deepEqual(challenge, { status: 'two_factor_required', tempToken: 'fixture-challenge' });
    await assert.rejects(sdk.sanctumVerifyTwoFactor(challenge.tempToken, 'invalid'), {
        name: 'ApiError',
        statusCode: 422,
    });
    await assert.rejects(
        sdk.sanctumVerifyTwoFactor(challenge.tempToken, 'expiry'),
        (error) => error instanceof ApiError && error.statusCode === 401,
    );
    const verified = await sdk.sanctumVerifyTwoFactor(challenge.tempToken, '012345');
    assert.equal(verified.status, 'authenticated');
    assert.equal(requests.at(-1).headers.get('Authorization'), null);
    await verified.client.sessionCheck();
    assert.equal(requests.at(-1).headers.get('Authorization'), 'Bearer 2|verified');

    const recovered = await sdk.sanctumRecoverTwoFactor(challenge.tempToken, 'one-time-code');
    assert.equal(recovered.token, '2|recovered');
    assert.equal(requests.at(-1).headers.get('Authorization'), null);
    await assert.rejects(sdk.sanctumLogin('bad@example.test', 'fixture-password'), TransportError);
});
