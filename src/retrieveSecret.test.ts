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

    expect(secret).toBe("test-secret");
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

  it("decodes the payload as UTF-8 and returns a string", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("héllo ✓"));

    const secret = await retrieveSecret("sm://test-project/a");

    expect(typeof secret).toBe("string");
    expect(secret).toBe("héllo ✓");
  });

  it("rejects payloads that are not valid UTF-8", async () => {
    const { retrieveSecret, SecretResolutionError } = await load();
    accessSecretVersionMock.mockResolvedValue([{ payload: { data: Uint8Array.of(0xff) } }]);

    await expect(retrieveSecret("sm://test-project/a")).rejects.toBeInstanceOf(SecretResolutionError);
  });
});

describe("retrieveSecret payload fidelity", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("keeps a leading byte order mark", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("\uFEFFvalue"));

    expect(await retrieveSecret("sm://test-project/a")).toBe("\uFEFFvalue");
  });

  it("points to destination files when a secret is not UTF-8", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue([{ payload: { data: Uint8Array.of(0xff) } }]);

    await expect(retrieveSecret("sm://test-project/a")).rejects.toThrow(/destination=tempfile/);
  });
});

describe("retrieveSecretBytes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("returns the raw payload bytes", async () => {
    const { retrieveSecretBytes } = await load();
    accessSecretVersionMock.mockResolvedValue([{ payload: { data: Uint8Array.of(0xff, 0x00, 0x41) } }]);

    const bytes = await retrieveSecretBytes("sm://test-project/a");

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([...bytes]).toEqual([0xff, 0x00, 0x41]);
  });

  it("decodes a string payload as base64, the protobuf JSON form of bytes", async () => {
    const { retrieveSecret, retrieveSecretBytes } = await load();
    accessSecretVersionMock.mockResolvedValue([{ payload: { data: "c2VjcmV0" } }]);

    expect(await retrieveSecret("sm://test-project/a")).toBe("secret");
    expect([...(await retrieveSecretBytes("sm://test-project/b"))]).toEqual([...Buffer.from("secret")]);
  });
});

describe("client options and regional secrets", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("uses the regional resource name and endpoint for sm://project/location/name", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));

    await retrieveSecret("sm://test-project/europe-west2/n#3");

    expect(accessSecretVersionMock).toHaveBeenCalledWith({
      name: "projects/test-project/locations/europe-west2/secrets/n/versions/3",
    });
    expect(await clientConstructor()).toHaveBeenCalledWith(
      expect.objectContaining({ apiEndpoint: "secretmanager.europe-west2.rep.googleapis.com" }),
    );
  });

  it("lets clientOptions.apiEndpoint override the regional endpoint", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));
    const clientOptions = { apiEndpoint: "secretmanager.example.internal" };

    await retrieveSecret("sm://test-project/europe-west2/n", { clientOptions });

    expect(accessSecretVersionMock).toHaveBeenCalledWith({
      name: "projects/test-project/locations/europe-west2/secrets/n/versions/latest",
    });
    expect(await clientConstructor()).toHaveBeenCalledWith(
      expect.objectContaining({ apiEndpoint: "secretmanager.example.internal" }),
    );
  });

  it("lets clientOptions.servicePath override the regional endpoint", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));
    const clientOptions = { servicePath: "secretmanager.example.internal" };

    await retrieveSecret("sm://test-project/europe-west2/n", { clientOptions });

    expect(await clientConstructor()).toHaveBeenCalledWith(
      expect.objectContaining({ servicePath: "secretmanager.example.internal" }),
    );
  });

  it("keeps the regional endpoint when clientOptions.apiEndpoint is undefined", async () => {
    const { retrieveSecret } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));
    const clientOptions = { apiEndpoint: undefined };

    await retrieveSecret("sm://test-project/europe-west2/n", { clientOptions });

    expect(await clientConstructor()).toHaveBeenCalledWith(
      expect.objectContaining({ apiEndpoint: "secretmanager.europe-west2.rep.googleapis.com" }),
    );
  });

  it("uses a supplied client instead of constructing one", async () => {
    const { retrieveSecret } = await load();
    const client = { accessSecretVersion: vi.fn().mockResolvedValue(payload("from-client")) };

    const secret = await retrieveSecret("sm://test-project/n", { client: client as any });

    expect(secret).toBe("from-client");
    expect(await clientConstructor()).not.toHaveBeenCalled();
  });

  it("passes clientOptions to the client and reuses it for the same options object", async () => {
    const { retrieveSecret, retrieveSecretBytes } = await load();
    accessSecretVersionMock.mockResolvedValue(payload("x"));
    const clientOptions = { projectId: "other-project" };

    await retrieveSecret("sm://test-project/a", { clientOptions });
    await retrieveSecretBytes("sm://test-project/b", { clientOptions });

    const ctor = await clientConstructor();
    expect(ctor).toHaveBeenCalledTimes(1);
    expect(ctor).toHaveBeenCalledWith(expect.objectContaining({ projectId: "other-project" }));
  });
});
