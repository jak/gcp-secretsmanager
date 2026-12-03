import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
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
    expect(process.env.B).toEqual("sm://p1-proj/b");
  });

  it("rejects an invalid URI before fetching anything", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    vi.stubEnv("BAD", "sm://p1-proj/a/b");
    accessSecretVersionMock.mockResolvedValue(payload("va"));

    await expect((await load()).resolveProcessEnv()).rejects.toThrow(/^Invalid secret URI "sm:\/\/p1-proj\/a\/b"/);
    expect(accessSecretVersionMock).not.toHaveBeenCalled();
    expect(process.env.A).toEqual("sm://p1-proj/a");
  });

  it("fails fast without waiting for slower secrets", async () => {
    vi.stubEnv("SLOW", "sm://p1-proj/slow");
    vi.stubEnv("FAILS", "sm://p1-proj/fails");
    accessSecretVersionMock.mockImplementation(({ name }: { name: string }) =>
      name.includes("/fails/")
        ? Promise.reject(new Error("7 PERMISSION_DENIED"))
        : new Promise(() => {}),
    );

    await expect((await load()).resolveProcessEnv()).rejects.toMatchObject({ envVar: "FAILS" });
    expect(process.env.SLOW).toEqual("sm://p1-proj/slow");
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
    expect([process.env.A, process.env.B]).toEqual(["v", "v"]);
  });

  it("decodes multi-byte UTF-8 secrets into env vars", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    accessSecretVersionMock.mockResolvedValue(payload("pässwörd ✓"));

    await (await load()).resolveProcessEnv();

    expect(process.env.A).toBe("pässwörd ✓");
  });

  it("resolves env vars with a supplied client", async () => {
    vi.stubEnv("A", "sm://p1-proj/a");
    const client = { accessSecretVersion: vi.fn().mockResolvedValue(payload("va")) };

    await (await load()).resolveProcessEnv({ client: client as any });

    expect(process.env.A).toBe("va");
    expect(accessSecretVersionMock).not.toHaveBeenCalled();
  });

  it.each(["tempfile", "tmpfile"])("writes ?destination=%s secrets to a private temp file", async (dest) => {
    vi.stubEnv("CERT", `sm://p1-proj/cert?destination=${dest}`);
    accessSecretVersionMock.mockResolvedValue(payload("-----BEGIN CERT-----"));

    await (await load()).resolveProcessEnv();

    const path = process.env.CERT!;
    expect(dirname(path)).toBe(tmpdir());
    expect(basename(path)).toMatch(/^berglas-/);
    expect(readFileSync(path, "utf8")).toBe("-----BEGIN CERT-----");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("writes ?destination=<path> secrets to that path", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "gcp-sm-test-")), "key.bin");
    vi.stubEnv("KEY", `sm://p1-proj/key?destination=${encodeURIComponent(path)}`);
    accessSecretVersionMock.mockResolvedValue([{ payload: { data: Uint8Array.of(0xff, 0x00) } }]);

    await (await load()).resolveProcessEnv();

    expect(process.env.KEY).toBe(path);
    expect([...readFileSync(path)]).toEqual([0xff, 0x00]);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("ignores destination in retrieveSecret", async () => {
    accessSecretVersionMock.mockResolvedValue(payload("v"));

    expect(await (await load()).retrieveSecret("sm://p1-proj/a?destination=tempfile")).toBe("v");
  });

  it("removes temp files it created when a later destination fails", async () => {
    const berglasFiles = () => new Set(readdirSync(tmpdir()).filter((f) => f.startsWith("berglas-")));
    const before = berglasFiles();
    vi.stubEnv("TMP_FIRST", "sm://p1-proj/a?destination=tempfile");
    vi.stubEnv("PATH_SECOND", `sm://p1-proj/b?destination=${encodeURIComponent("/nonexistent-dir/x")}`);
    accessSecretVersionMock.mockResolvedValue(payload("secret"));

    await expect((await load()).resolveProcessEnv()).rejects.toMatchObject({ envVar: "PATH_SECOND" });

    expect([...berglasFiles()].filter((f) => !before.has(f))).toEqual([]);
    expect(process.env.TMP_FIRST).toBe("sm://p1-proj/a?destination=tempfile");
  });

  it("resolveEnv returns the temp files it created, not explicit paths", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "gcp-sm-test-")), "key.bin");
    vi.stubEnv("A", "sm://p1-proj/a?destination=tempfile");
    vi.stubEnv("B", `sm://p1-proj/b?destination=${encodeURIComponent(path)}`);
    accessSecretVersionMock.mockImplementation(byName({ a: "va", b: "vb" }));

    const { resolveEnv } = await import("./resolveProcessEnv.js");
    const created = await resolveEnv();

    expect(created).toEqual([process.env.A]);
    expect(existsSync(created[0]!)).toBe(true);
    expect(process.env.B).toBe(path);
  });

  it("resolveEnv records each temp file in the caller's array as it is created", async () => {
    vi.stubEnv("A", "sm://p1-proj/a?destination=tempfile");
    accessSecretVersionMock.mockImplementation(byName({ a: "va" }));

    const { resolveEnv } = await import("./resolveProcessEnv.js");
    const created: string[] = [];
    const returned = await resolveEnv(undefined, created);

    expect(created).toEqual([process.env.A]);
    expect(returned).toBe(created);
  });
});
