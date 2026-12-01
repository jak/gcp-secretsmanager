import { secretError } from "./errors.js";
import { accessSecret, decodeUtf8 } from "./lib/accessSecret.js";
import { clientFor } from "./lib/client.js";
import { parseSecretManagerUri } from "./lib/parseSecretManagerUri.js";
import type { SecretOptions } from "./lib/types.js";

/**
 * Fetch a secret from Google Secret Manager and decode it as a UTF-8 string.
 *
 * The URI must follow the format `sm://project/name`, optionally with a
 * version: `sm://project/name#version` (defaults to `latest`).
 *
 * A regional secret can be addressed as `sm://project/location/name`.
 *
 * Invalid URIs throw an Error; failures fetching or decoding the secret
 * throw a SecretResolutionError.
 */
export async function retrieveSecret(uri: string, options?: SecretOptions): Promise<string> {
  const bytes = await retrieveSecretBytes(uri, options);
  try {
    return decodeUtf8(bytes);
  } catch (cause) {
    throw secretError(uri, cause);
  }
}

/**
 * Fetch a secret from Google Secret Manager as raw bytes, for binary
 * payloads such as keystores or certificates.
 */
export async function retrieveSecretBytes(
  uri: string,
  options?: SecretOptions,
): Promise<Uint8Array> {
  const reference = parseSecretManagerUri(uri);

  try {
    return await accessSecret(reference, clientFor(reference, options));
  } catch (cause) {
    throw secretError(uri, cause);
  }
}
