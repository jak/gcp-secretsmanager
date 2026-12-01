import { beforeEach, describe, expect, it, vi } from "vitest";
const helper = await vi.hoisted(() => import("./test/mockSecretManager.js"));
const { accessSecretVersionMock, clientConstructor, payload } = helper;

vi.mock("@google-cloud/secret-manager", (importOriginal) =>
  helper.mockSecretManagerModule(importOriginal),
);

const load = () => import("./index.js");

describe("retrieveSecret", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("fetches the latest version by default", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("test-secret"));

    const secret = await retrieveSecret("sm://test-project/test-secret-name");

    expect(String(secret)).toEqual("test-secret");
    expect(accessSecretVersionMock).toHaveBeenCalledWith({
      name: "projects/test-project/secrets/test-secret-name/versions/latest",
    });
  });

  it("fetches the specified version when provided", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("test-secret"));

    await retrieveSecret("sm://test-project/test-secret-name#5");

    expect(accessSecretVersionMock).toHaveBeenCalledWith({
      name: "projects/test-project/secrets/test-secret-name/versions/5",
    });
  });

  it("throws when the secret version has no payload", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue([{ payload: null }]);

    await expect(retrieveSecret("sm://test-project/n")).rejects.toThrow(
      "projects/test-project/secrets/n/versions/latest",
    );
  });

  it("reuses a single client across calls", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));

    await retrieveSecret("sm://test-project/a");
    await retrieveSecret("sm://test-project/b");

    expect(await clientConstructor()).toHaveBeenCalledTimes(1);
  });

  it("wraps gRPC failures in SecretResolutionError naming the URI", async () => {
    const { retrieveSecret, SecretResolutionError } = await load();
    accessSecretVersionMock.mockRejectedValue(new Error("7 PERMISSION_DENIED: nope"));

    const err = await retrieveSecret("sm://test-project/a").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SecretResolutionError);
    expect(err).toMatchObject({ uri: "sm://test-project/a" });
    expect((err as Error).message).toContain("PERMISSION_DENIED");
    expect((err as Error).message).toContain("sm://test-project/a");
  });

  it("exposes the gRPC status code on SecretResolutionError", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockRejectedValue(
      Object.assign(new Error("5 NOT_FOUND: missing"), { code: 5 }),
    );

    await expect(retrieveSecret("sm://test-project/a")).rejects.toMatchObject({ code: 5 });
  });
});
