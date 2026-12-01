import { secretError } from "./errors.js";
import { accessSecret } from "./lib/accessSecret.js";
import { parseSecretManagerUri } from "./lib/parseSecretManagerUri.js";

/**
 * Fetch a Secret from Google Secrets Manager.
 *
 * The URI must follow the format:
 *  sm://project/name
 *
 * If you need a specific version, use the format:
 *  sm://project/name#version
 *
 * Invalid URIs throw an Error; failures fetching the secret throw a
 * SecretResolutionError.
 */
export async function retrieveSecret<T extends string | Uint8Array>(
  uri: string,
): Promise<T> {
  const reference = parseSecretManagerUri(uri);

  try {
    return await accessSecret<T>(reference);
  } catch (cause) {
    throw secretError(uri, cause);
  }
}
