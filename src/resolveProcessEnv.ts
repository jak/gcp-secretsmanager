import { secretError, SecretResolutionError } from "./errors.js";
import { retrieveSecret } from "./retrieveSecret.js";

/**
 * Resolve all process.env variables that are secret manager references.
 *
 * Secrets are fetched concurrently and each distinct URI only once.
 * process.env is only modified if every secret resolves; otherwise a
 * SecretResolutionError naming the failing env var is thrown.
 */
export async function resolveProcessEnv(): Promise<void> {
  const refs = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1]?.startsWith("sm://") ?? false,
  );

  const fetches = new Map<string, Promise<string>>();
  for (const [, uri] of refs) {
    if (!fetches.has(uri)) fetches.set(uri, retrieveSecret<string>(uri));
  }

  const results = await Promise.allSettled(fetches.values());
  const values = new Map([...fetches.keys()].map((uri, i) => [uri, results[i]]));

  for (const [envVar, uri] of refs) {
    const result = values.get(uri)!;
    if (result.status === "rejected") {
      const cause =
        result.reason instanceof SecretResolutionError ? result.reason.cause : result.reason;
      throw secretError(uri, cause, envVar);
    }
  }

  for (const [envVar, uri] of refs) {
    process.env[envVar] = String((values.get(uri) as PromiseFulfilledResult<string>).value);
  }
}
