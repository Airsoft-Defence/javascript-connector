import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, Client, TransportError } from '../src/airsoft-defense.js';

/** Confirm the browser's bearer token is used only for authenticated API calls. */
test('direct calls use explicit credentials and retain query parameters and IDs', async (context) => {
    const requests = [];
    context.mock.method(globalThis, 'fetch', async (url, init) => {
        requests.push(new Request(url, init));
        return Response.json({ valid: true });
    });

    const api = new Client().withToken('fixture-token');
    assert.deepEqual(await api.ping(), { valid: true });
    assert.equal(requests.at(-1).headers.get('authorization'), null);
    await api.listStores({ search: 'A & B' });
    assert.equal(new URL(requests.at(-1).url).searchParams.get('search'), 'A & B');
    assert.equal(requests.at(-1).headers.get('authorization'), 'Bearer fixture-token');
    assert.equal(requests.at(-1).credentials, 'omit');
    await api.playerStatus('9007199254740993');
    assert.match(requests.at(-1).url, /\/players\/9007199254740993\/status$/);
    assert.throws(() => api.playerStatus('123\n'), TypeError);
    await assert.rejects(api.request('GET', '//example.test'), TypeError);
});

/** Check the same-origin backend uses the app cookie and includes CSRF on writes. */
test('session mode constrains the origin and protects write requests', async (context) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'location');
    Object.defineProperty(globalThis, 'location', {
        value: new URL('https://app.example.test/page'),
        configurable: true,
    });
    context.after(() => {
        if (previous) {
            Object.defineProperty(globalThis, 'location', previous);
        } else {
            delete globalThis.location;
        }
    });

    const requests = [];
    context.mock.method(globalThis, 'fetch', async (url, init) => {
        requests.push(new Request(url, init));
        return new Response(null, { status: 204 });
    });

    const api = new Client({ baseUrl: '/api/airsoft', session: true, csrfToken: 'fixture-csrf' });
    await api.listStores();
    assert.equal(requests.at(-1).url, 'https://app.example.test/api/airsoft/stores');
    assert.equal(requests.at(-1).credentials, 'same-origin');
    assert.equal(requests.at(-1).headers.get('x-csrf-token'), null);
    assert.equal(await api.checkInPlayer(12, 34), null);
    assert.equal(requests.at(-1).method, 'POST');
    assert.equal(requests.at(-1).headers.get('x-csrf-token'), 'fixture-csrf');
    assert.equal(requests.at(-1).headers.get('authorization'), null);
    await api.selfCheckIn(12, { location: { status: 'unavailable' } });
    assert.equal(requests.at(-1).url, 'https://app.example.test/api/airsoft/games/self-checkin/12');
    assert.equal(requests.at(-1).headers.get('x-csrf-token'), 'fixture-csrf');
    assert.deepEqual(await requests.at(-1).json(), { location: { status: 'unavailable' } });
    assert.throws(() => new Client({ session: true, baseUrl: 'https://other.example.test/api' }), TypeError);
});

test('check-in bodies pass optional dates and location through unchanged', async (context) => {
    const requests = [];
    context.mock.method(globalThis, 'fetch', async (url, init) => {
        requests.push(new Request(url, init));
        return Response.json({});
    });
    const api = new Client({ token: 'fixture-token' });
    for (const [call, path] of [
        [() => api.checkInPlayer(12, 34), '/api/games/checkin/12/34'],
        [() => api.selfCheckIn(12), '/api/games/self-checkin/12'],
    ]) {
        await call();
        assert.equal(new URL(requests.at(-1).url).pathname, path);
        assert.equal(requests.at(-1).body, null);
    }

    await api.checkInPlayer(12, 34, { play_date: '2025-11-08' });
    assert.equal(requests.at(-1).headers.get('content-type'), 'application/json');
    assert.deepEqual(await requests.at(-1).json(), { play_date: '2025-11-08' });
    for (const data of [
        { play_date: '2025-11-08', location: { latitude: 0, longitude: -0.12, accuracy: 18 } },
        { location: { status: 'permission_denied' } },
        { location: { status: 'unavailable' } },
        { location: null },
        { location: {} },
        {},
    ]) {
        await api.selfCheckIn(12, data);
        assert.equal(new URL(requests.at(-1).url).pathname, '/api/games/self-checkin/12');
        assert.equal(requests.at(-1).headers.get('content-type'), 'application/json');
        assert.deepEqual(await requests.at(-1).json(), data);
    }
});

/** Preserve API errors and treat browser-only unreadable redirects as transport errors. */
test('HTTP errors, redirects and malformed JSON are reported', async (context) => {
    context.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(init.redirect, 'manual');
        switch (url.pathname) {
            case '/api/limit':
                return Response.json({ message: 'Limited' }, { status: 429, headers: { 'Retry-After': '5' } });
            case '/api/redirect':
                return { type: 'opaqueredirect' };
            default:
                return new Response('<p>Not JSON</p>');
        }
    });

    const api = new Client();
    await assert.rejects(api.request('GET', '/limit'), (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.statusCode, 429);
        assert.equal(error.retryAfter, '5');
        assert.deepEqual(error.response, { message: 'Limited' });
        return true;
    });
    await assert.rejects(api.request('GET', '/redirect'), TransportError);
    await assert.rejects(api.request('GET', '/invalid'), TransportError);
});
