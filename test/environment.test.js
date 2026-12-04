import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '../src/airsoft-defense.js';
import { createClient, environment as configuredEnvironment } from '../config.js';

/** A Sanctum login and its authenticated client stay on the selected browser host. */
test('browser selects production, demo, or a custom URL', async (context) => {
    const urls = [];
    context.mock.method(globalThis, 'fetch', async (url) => {
        urls.push(url.href);
        return Response.json({ token: '1|fixture' });
    });

    await new Client().ping();
    assert.equal(urls.at(-1), 'https://airsoft-defence.co.uk/api/ping');

    const configuredHost = configuredEnvironment === 'demo'
        ? 'https://demo.airsoft-defence.co.uk/api'
        : 'https://airsoft-defence.co.uk/api';
    await createClient().ping();
    assert.equal(urls.at(-1), configuredHost + '/ping');

    const demo = createClient({ environment: 'demo' });
    const result = await demo.sanctumLogin('fixture@example.test', 'fixture-password');
    assert.equal(urls.at(-1), 'https://demo.airsoft-defence.co.uk/api/login');
    await result.client.sessionCheck();
    assert.equal(urls.at(-1), 'https://demo.airsoft-defence.co.uk/api/session-check');

    await new Client({ environment: 'demo', baseUrl: 'https://api.example.test/v1' }).ping();
    assert.equal(urls.at(-1), 'https://api.example.test/v1/ping');
    assert.throws(() => new Client({ environment: 'invalid' }), TypeError);
});
