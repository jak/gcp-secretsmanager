import { rm } from "node:fs/promises";
import { secretError } from "./errors.js";
import { accessSecret, decodeUtf8 } from "./lib/accessSecret.js";
import { clientFor } from "./lib/client.js";
import { parseSecretManagerUri } from "./lib/parseSecretManagerUri.js";
import type { SecretOptions, SecretReference } from "./lib/types.js";
import { isTempDestination, writeDestination } from "./lib/writeDestination.js";

/**
 * Resolve all process.env variables that are secret manager references.
 *
 * Every URI is validated before anything is fetched (an invalid one throws
 * an Error). Distinct URIs are then fetched once each, concurrently. The
 * first failure rejects with a SecretResolutionError naming the env var,
 * and process.env is only modified if every secret resolves.
 *
 * A URI with `?destination=tempfile` (or `tmpfile`, or a file path) writes
 * the secret to a file readable only by the current user and sets the env
 * var to that file's path, as Berglas does.
 */
export async function resolveProcessEnv(options?: SecretOptions): Promise<void> {
  await resolveEnv(options);
}

/**
 * resolveProcessEnv, returning the paths of the temp files it created so a
 * caller (the exec CLI) can remove them later. Each path is pushed onto
 * `tempFiles` as soon as its file exists, so a caller can also clean up if
 * interrupted part-way.
 */
export async function resolveEnv(options?: SecretOptions, tempFiles: string[] = []): Promise<string[]> {
  const refs = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1]?.startsWith("sm://") ?? false,
  );

  // Validate everything first; the first env var per URI is named in errors.
  const references = new Map<string, { envVar: string; reference: SecretReference }>();
  for (const [envVar, uri] of refs) {
    if (!references.has(uri)) {
      references.set(uri, { envVar, reference: parseSecretManagerUri(uri) });
    }
  }

  const wrap = (uri: string, envVar: string) => (cause: unknown) => {
    throw secretError(uri, cause, envVar);
  };

  // Fetch (and decode text secrets) concurrently.
  const fetches = [...references].map(([uri, { envVar, reference }]) =>
    accessSecret(reference, clientFor(reference, options))
      .then((bytes) => (reference.destination ? bytes : decodeUtf8(bytes)))
      .catch(wrap(uri, envVar)),
  );
  // Avoid unhandled rejections from fetches still pending after the first failure.
  for (const fetch of fetches) fetch.catch(() => {});
  const fetched = await Promise.all(fetches);

  // Only once everything has been fetched: write destination files. If a
  // write fails, remove the temp files created so far so no secret is left
  // behind. (Files at explicit paths are not rolled back.)
  const values = new Map<string, string>();
  try {
    let i = 0;
    for (const [uri, { envVar, reference }] of references) {
      const value = fetched[i++];
      if (typeof value === "string") {
        values.set(uri, value);
        continue;
      }
      const path = await writeDestination(reference.destination!, value).catch(wrap(uri, envVar));
      if (isTempDestination(reference.destination!)) tempFiles.push(path);
      values.set(uri, path);
    }
  } catch (err) {
    await Promise.all(tempFiles.map((path) => rm(path, { force: true })));
    throw err;
  }

  for (const [envVar, uri] of refs) {
    process.env[envVar] = values.get(uri)!;
  }
  return tempFiles;
}
