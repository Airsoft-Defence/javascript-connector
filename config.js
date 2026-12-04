import { Client } from './src/airsoft-defense.js';

/**
 * Airsoft Defence API environment
 *
 * Change 'production' to 'demo' to use demo.airsoft-defence.co.uk.
 * Set it back to 'production' to use airsoft-defence.co.uk.
 * Use credentials and tokens issued by the selected site.
 * In session mode, configure the Airsoft Defence host on your backend.
 */
export const environment = 'production';

/**
 * Create a browser client using the environment configured above.
 * @param {ConstructorParameters<typeof Client>[0]} [options] Optional client overrides.
 * @returns {Client} Configured browser client.
 */
export function createClient(options = {}) {
    return new Client({ ...options, environment: options.environment ?? environment });
}
