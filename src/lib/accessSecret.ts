import { getClient } from "./client.js";
import type { SecretReference } from "./types.js";

function referenceToName({ project, name, version }: SecretReference): string {
  return `projects/${project}/secrets/${name}/versions/${version}`;
}

export async function accessSecret<T extends string | Uint8Array>(
  reference: SecretReference,
): Promise<T> {
  const name = referenceToName(reference);

  const [response] = await getClient().accessSecretVersion({ name });

  const data = response.payload?.data;
  if (data == null) {
    throw new Error(`Secret ${name} has no payload`);
  }

  return data as T;
}
