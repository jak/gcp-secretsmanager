import { SecretManagerServiceClient } from "@google-cloud/secret-manager";
import type { ClientOptions, SecretOptions, SecretReference } from "./types.js";

const DEFAULT_OPTIONS: ClientOptions = {};
// Clients per options object, then per location ("" = global endpoint), so
// gRPC channels are reused across calls.
const clients = new WeakMap<ClientOptions, Map<string, SecretManagerServiceClient>>();

export function regionalEndpoint(location: string): string {
  return `secretmanager.${location}.rep.googleapis.com`;
}

export function getClient(location?: string, clientOptions: ClientOptions = DEFAULT_OPTIONS) {
  let byLocation = clients.get(clientOptions);
  if (!byLocation) clients.set(clientOptions, (byLocation = new Map()));

  let client = byLocation.get(location ?? "");
  if (!client) {
    client = new SecretManagerServiceClient({
      // Caller-supplied options (e.g. a custom apiEndpoint) take precedence.
      ...(location && { apiEndpoint: regionalEndpoint(location) }),
      ...clientOptions,
    });
    byLocation.set(location ?? "", client);
  }
  return client;
}

export function clientFor(reference: SecretReference, options: SecretOptions = {}) {
  return options.client ?? getClient(reference.location, options.clientOptions);
}
