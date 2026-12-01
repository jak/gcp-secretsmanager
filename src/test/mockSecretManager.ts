import { vi } from "vitest";

/** Shared gRPC mock; install with vi.mock("@google-cloud/secret-manager", mockSecretManagerModule). */
export const accessSecretVersionMock = vi.fn();

export async function mockSecretManagerModule(
  importOriginal: () => Promise<Record<string, unknown>>,
) {
  return {
    ...(await importOriginal()),
    SecretManagerServiceClient: vi.fn().mockImplementation(() => ({
      accessSecretVersion: accessSecretVersionMock,
    })),
  };
}

export const payload = (value: string) => [{ payload: { data: Buffer.from(value) } }];

export async function clientConstructor() {
  const { SecretManagerServiceClient } = await import("@google-cloud/secret-manager");
  return SecretManagerServiceClient as unknown as ReturnType<typeof vi.fn>;
}
