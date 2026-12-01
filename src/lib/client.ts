import { SecretManagerServiceClient } from "@google-cloud/secret-manager";

let client: SecretManagerServiceClient | undefined;

/** Lazily created client shared by every call, so the gRPC channel is reused. */
export function getClient(): SecretManagerServiceClient {
  return (client ??= new SecretManagerServiceClient());
}
