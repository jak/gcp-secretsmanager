import type { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import type { SecretReference } from "./types.js";

function referenceToName({ project, location, name, version }: SecretReference): string {
  const parent = location ? `projects/${project}/locations/${location}` : `projects/${project}`;
  return `${parent}/secrets/${name}/versions/${version}`;
}

/** Fetch a secret version's payload as raw bytes. */
export async function accessSecret(
  reference: SecretReference,
  client: SecretManagerServiceClient,
): Promise<Uint8Array> {
  const name = referenceToName(reference);

  const [response] = await client.accessSecretVersion({ name });

  const data = response.payload?.data;
  if (data == null) {
    throw new Error(`Secret ${name} has no payload`);
  }

  return typeof data === "string" ? new TextEncoder().encode(data) : data;
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** Decode a payload as UTF-8, throwing on invalid byte sequences. */
export function decodeUtf8(bytes: Uint8Array): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new Error("Secret payload is not valid UTF-8; use retrieveSecretBytes, or ?destination=tempfile with resolveProcessEnv");
  }
}
