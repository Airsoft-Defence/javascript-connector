/** Demonstrate public ping and two authorised read calls from a browser. */
import { createClient, environment as configuredEnvironment } from '../config.js';

const output = document.querySelector('#output');
const tokenField = document.querySelector('#token');
const environment = document.querySelector('#environment');
environment.value = configuredEnvironment;
const memberId = document.querySelector('#member-id');

/**
 * Run the clicked example and show its result as text.
 * @param {Function} call Example operation.
 * @param {boolean} [requiresToken=false] Whether the route requires authentication.
 * @returns {Promise<void>}
 */
async function runExample(call, requiresToken = false) {
    output.textContent = 'Working…';
    try {
        const token = requiresToken ? tokenField.value.trim() : undefined;
        if (requiresToken && !token) {
            throw new Error('Enter a short-lived access token for this call.');
        }
        const result = await call(createClient({ token, environment: environment.value }));
        // A response can contain API-controlled text. Render it as text, not HTML.
        output.textContent = JSON.stringify(result, null, 2);
    } catch (error) {
        output.textContent = error.message;
    }
}

environment.addEventListener('change', () => {
    // A token from one host should never be reused on the other.
    tokenField.value = '';
    output.textContent = '';
});

document.querySelector('#ping').addEventListener('click', () => runExample((client) => client.ping()));
document.querySelector('#stores').addEventListener('click', () => runExample((client) => client.listStores(), true));
document.querySelector('#player-status').addEventListener('submit', (event) => {
    event.preventDefault();
    void runExample(async (client) => {
        const status = await client.playerStatusByMemberId(memberId.value.trim());
        return status ?? { message: 'No player found for this member ID.' };
    }, true);
});
