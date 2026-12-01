import { beforeEach, describe, expect, it, vi } from "vitest";
const helper = await vi.hoisted(() => import("./test/mockSecretManager.js"));
const { accessSecretVersionMock, clientConstructor, payload } = helper;

vi.mock("@google-cloud/secret-manager", (importOriginal) =>
  helper.mockSecretManagerModule(importOriginal),
);

const load = () => import("./index.js");
const byName = (values: Record<string, string>) =>
  ({ name }: { name: string }) => {
    const secret = name.split("/")[3];
    return secret in values
      ? Promise.resolve(payload(values[secret]))
      : Promise.reject(new Error(`5 NOT_FOUND: ${secret}`));
  };

describe("resolveProcessEnv", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it("converts sm:// env vars to their values and leaves others alone", async () => {
    vi.stubEnv("NOT_A_SECRET", "sm-not-a-secret");
    vi.stubEnv("A_SECRET", "sm://env-test-project/env-test-secret-name");
    accessSecretVersionMock.mockResolvedValue(payload("resolved-secret"));

    await (await load()).resolveProcessEnv();

    expect(process.env.A_SECRET).toEqual("resolved-secret");
    expect(process.env.NOT_A_SECRET).toEqual("sm-not-a-secret");
  });

  it("leaves the env var untouched when the secret has no payload", async () => {
    vi.stubEnv("A_SECRET", "sm://test-project/n");
    accessSecretVersionMock.mockResolvedValue([{ payload: {} }]);

    await expect((await load()).resolveProcessEnv()).rejects.toThrow();
    expect(process.env.A_SECRET).toEqual("sm://test-project/n");
  });

  it("fetches a URI referenced by several env vars only once", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    vi.stubEnv("B", "sm://p1-proj/b");
    vi.stubEnv("C", "sm://p1-proj/a");
    accessSecretVersionMock.mockImplementation(byName({ a: "va", b: "vb" }));

    await (await load()).resolveProcessEnv();

    expect(accessSecretVersionMock).toHaveBeenCalledTimes(2);
    expect([process.env.A, process.env.B, process.env.C]).toEqual(["va", "vb", "va"]);
  });

  it("changes nothing and names the env var when one secret fails", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    vi.stubEnv("B", "sm://p1-proj/b");
    accessSecretVersionMock.mockImplementation(byName({ a: "va" }));
    const { resolveProcessEnv, SecretResolutionError } = await load();

    const err = await resolveProcessEnv().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SecretResolutionError);
    expect(err).toMatchObject({ envVar: "B", uri: "sm://p1-proj/b" });
    expect((err as Error).message).toContain("NOT_FOUND");
    expect(process.env.A).toEqual("sm://p1-proj/a");
  });

  it("fetches secrets concurrently", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    vi.stubEnv("B", "sm://p1-proj/b");
    const pending: Array<() => void> = [];
    accessSecretVersionMock.mockImplementation(
      () => new Promise((resolve) => pending.push(() => resolve(payload("v")))),
    );

    const done = (await load()).resolveProcessEnv();
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    pending.forEach((release) => release());
    await done;
  });
});
