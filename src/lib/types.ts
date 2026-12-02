import type { SecretManagerServiceClient } from "@google-cloud/secret-manager";

export interface SecretReference {
  project: string;
  /** Set for regional secrets, e.g. "europe-west2". */
  location?: string;
  name: string;
  version: string;
  /** Berglas `?destination=`: "tempfile", "tmpfile", or a file path. */
  destination?: string;
}

/** Options accepted by the SecretManagerServiceClient constructor. */
export type ClientOptions = NonNullable<ConstructorParameters<typeof SecretManagerServiceClient>[0]>;

export interface SecretOptions {
  /**
   * Client to use for every request. Takes precedence over `clientOptions`.
   * For regional secrets it must be configured for that region's endpoint.
   */
  client?: SecretManagerServiceClient;
  /**
   * Options for the clients this library creates (credentials, projectId, ...).
   * Clients are reused for the same options object, so pass a stable object.
   * An `apiEndpoint` or `servicePath` here overrides the regional endpoint
   * for regional URIs, so it must serve that region.
   */
  clientOptions?: ClientOptions;
}
