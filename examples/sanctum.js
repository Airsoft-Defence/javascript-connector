/** Demonstrate user sign-in and the optional Sanctum challenge in a browser. */
import { createClient, environment as configuredEnvironment } from '../config.js';

/** @typedef {import('../src/airsoft-defense.js').Client} Client */

const environment = document.querySelector('#environment');
environment.value = configuredEnvironment;
const signIn = document.querySelector('#sign-in');
const secondFactor = document.querySelector('#two-factor');
const output = document.querySelector('#output');
let pendingChallenge;

/**
 * Move from sign-in to a challenge or check the newly authenticated session.
 * @param {Awaited<ReturnType<Client['sanctumLogin']>>} result Sign-in result.
 * @param {Client} sdk Client that started this sign-in.
 * @returns {Promise<void>}
 */
async function showResult(result, sdk) {
    if (result.status === 'two_factor_required') {
        // The challenge must be sent back to the same environment that issued it.
        pendingChallenge = { sdk, tempToken: result.tempToken };
        signIn.hidden = true;
        secondFactor.hidden = false;
        document.querySelector('#code').focus();
        output.textContent = 'Enter your authenticator code or a recovery code.';
        return;
    }

    pendingChallenge = undefined;
    secondFactor.hidden = true;
    signIn.hidden = false;
    output.textContent = JSON.stringify(await result.client.sessionCheck(), null, 2);
}

environment.addEventListener('change', () => {
    document.querySelector('#password').value = '';
    output.textContent = '';
});

signIn.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = signIn.querySelector('button');
    const passwordField = document.querySelector('#password');
    const password = passwordField.value;
    passwordField.value = '';
    submit.disabled = true;
    try {
        const sdk = createClient({ environment: environment.value });
        await showResult(await sdk.sanctumLogin(document.querySelector('#email').value, password), sdk);
    } catch (error) {
        output.textContent = error.message;
    } finally {
        submit.disabled = false;
    }
});

secondFactor.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!pendingChallenge) {
        return;
    }

    const { sdk, tempToken } = pendingChallenge;
    const submit = secondFactor.querySelector('button');
    const codeField = document.querySelector('#code');
    const code = codeField.value.trim();
    codeField.value = '';
    submit.disabled = true;
    try {
        const useRecovery = document.querySelector('#code-type').value === 'recovery';
        const result = useRecovery
            ? await sdk.sanctumRecoverTwoFactor(tempToken, code)
            : await sdk.sanctumVerifyTwoFactor(tempToken, code);
        await showResult(result, sdk);
    } catch (error) {
        if (error.statusCode === 401 && pendingChallenge) {
            pendingChallenge = undefined;
            secondFactor.hidden = true;
            signIn.hidden = false;
            output.textContent = 'This challenge expired. Sign in again.';
        } else {
            output.textContent = error.message;
        }
    } finally {
        submit.disabled = false;
    }
});
