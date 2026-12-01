import { secretError } from "./errors.js";
import { accessSecret, decodeUtf8 } from "./lib/accessSecret.js";
import { parseSecretManagerUri } from "./lib/parseSecretManagerUri.js";
import { clientFor } from "./lib/client.js";
import type { SecretOptions, SecretReference } from "./lib/types.js";

/**
 * Resolve all process.env variables that are secret manager references.
 *
 * Every URI is validated before anything is fetched (an invalid one throws
 * an Error). Distinct URIs are then fetched once each, concurrently. The
 * first failure rejects with a SecretResolutionError naming the env var,
 * and process.env is only modified if every secret resolves.
 */
export async function resolveProcessEnv(options?: SecretOptions): Promise<void> {
  const refs = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1]?.startsWith("sm://") ?? false,
  );

  // Validate everything first; first env var per URI is named in errors.
  const references = new Map<string, { envVar: string; reference: SecretReference }>();
  for (const [envVar, uri] of refs) {
    if (!references.has(uri)) {
      references.set(uri, { envVar, reference: parseSecretManagerUri(uri) });
    }
  }

  const fetches = new Map<string, Promise<string>>();
  for (const [uri, { envVar, reference }] of references) {
    fetches.set(
      uri,
      accessSecret(reference, clientFor(reference, options)).then(decodeUtf8).catch((cause) => {
        throw secretError(uri, cause, envVar);
      }),
    );
  }
  // Avoid unhandled rejections from fetches still pending after the first failure.
  for (const fetch of fetches.values()) fetch.catch(() => {});

  const values = new Map(
    await Promise.all([...fetches].map(async ([uri, fetch]) => [uri, await fetch] as const)),
  );

  for (const [envVar, uri] of refs) {
    process.env[envVar] = values.get(uri)!;
  }
}
