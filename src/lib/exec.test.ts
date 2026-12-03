import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runExec } from "./exec.js";

const node = process.execPath;
const scratch = () => mkdtempSync(join(tmpdir(), "gcp-sm-exec-test-"));

const waitFor = async (path: string) => {
  for (let i = 0; i < 200 && !existsSync(path); i++) await new Promise((r) => setTimeout(r, 10));
  if (!existsSync(path)) throw new Error(`timed out waiting for ${path}`);
};

describe("runExec", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns the child's exit code", async () => {
    expect(await runExec(node, ["-e", "process.exit(3)"], [])).toEqual({ code: 3 });
  });

  it("passes the environment through", async () => {
    vi.stubEnv("GCP_SM_EXEC_TEST", "resolved");
    const script = 'process.exit(process.env.GCP_SM_EXEC_TEST === "resolved" ? 0 : 1)';
    expect(await runExec(node, ["-e", script], [])).toEqual({ code: 0 });
  });

  it("passes flag-like args through", async () => {
    const script = 'process.exit(process.argv[1] === "--version" ? 0 : 1)';
    expect(await runExec(node, ["-e", script, "--", "--version"], [])).toEqual({ code: 0 });
  });

  it.skipIf(process.platform === "win32")("forwards SIGTERM to the child", async () => {
    const ready = join(scratch(), "ready");
    const script = `
      process.on("SIGTERM", () => process.exit(42));
      require("node:fs").writeFileSync(${JSON.stringify(ready)}, "");
      setInterval(() => {}, 1000);
    `;
    const result = runExec(node, ["-e", script], []);
    await waitFor(ready);
    process.emit("SIGTERM");
    expect(await result).toEqual({ code: 42 });
  });

  it.skipIf(process.platform === "win32")("reports a child killed by a signal", async () => {
    const script = 'process.kill(process.pid, "SIGKILL")';
    expect(await runExec(node, ["-e", script], [])).toEqual({ signal: "SIGKILL" });
  });

  it("removes its signal listeners after the child exits", async () => {
    const before = process.listenerCount("SIGTERM");
    await runExec(node, ["-e", ""], []);
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  it("removes temp files after the child exits", async () => {
    const temp = join(scratch(), "secret");
    writeFileSync(temp, "s3cret");
    expect(await runExec(node, ["-e", ""], [temp])).toEqual({ code: 0 });
    expect(existsSync(temp)).toBe(false);
  });

  it("returns 127 and removes temp files when the command is missing", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const temp = join(scratch(), "secret");
    writeFileSync(temp, "s3cret");
    expect(await runExec("gcp-sm-no-such-command", [], [temp])).toEqual({ code: 127 });
    expect(existsSync(temp)).toBe(false);
    expect(process.stderr.write).toHaveBeenCalledWith(expect.stringContaining("gcp-sm: gcp-sm-no-such-command:"));
  });

  it.skipIf(process.platform === "win32")("returns 126 for a non-executable file", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const file = join(scratch(), "not-executable");
    writeFileSync(file, "#!/bin/sh\n", { mode: 0o644 });
    expect(await runExec(file, [], [])).toEqual({ code: 126 });
  });
});
