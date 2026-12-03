import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChildProcess } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupOnSignal, forwardedSignals, handledSignals, runExec } from "./exec.js";

// Calls through to the real rm, recording whether exec's SIGTERM listener was
// still installed at the time; rmFailure makes the next call reject.
const fsState = vi.hoisted(() => ({ listenersDuringRm: [] as number[], rmFailure: undefined as Error | undefined }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rm: vi.fn(async (...args: Parameters<typeof actual.rm>) => {
      fsState.listenersDuringRm.push(process.listenerCount("SIGTERM"));
      const failure = fsState.rmFailure;
      fsState.rmFailure = undefined;
      if (failure) throw failure;
      return actual.rm(...args);
    }),
  };
});

const node = process.execPath;
const scratchDirs: string[] = [];
const scratch = () => {
  const dir = mkdtempSync(join(tmpdir(), "gcp-sm-exec-test-"));
  scratchDirs.push(dir);
  return dir;
};

const waitFor = async (path: string) => {
  for (let i = 0; i < 200 && !existsSync(path); i++) await new Promise((r) => setTimeout(r, 10));
  if (!existsSync(path)) throw new Error(`timed out waiting for ${path}`);
};

describe("runExec", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fsState.listenersDuringRm.length = 0;
    for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("still handles Ctrl+C and console close on Windows, so cleanup can run", () => {
    expect(handledSignals("win32")).toEqual(["SIGINT", "SIGBREAK", "SIGHUP"]);
    expect(handledSignals("linux")).toEqual(forwardedSignals("linux"));
  });

  it("forwards no signals on Windows, where the console already delivers them", () => {
    expect(forwardedSignals("win32")).toEqual([]);
    expect(forwardedSignals("linux")).toContain("SIGTERM");
  });

  it.skipIf(process.platform === "win32")("keeps forwarding signals until temp files are removed", async () => {
    const before = process.listenerCount("SIGTERM");
    const temp = join(scratch(), "secret");
    writeFileSync(temp, "s3cret");
    await runExec(node, ["-e", ""], [temp]);
    expect(fsState.listenersDuringRm).toEqual([before + 1]);
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });

  it("still reports the child's exit when a temp file can't be removed", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    fsState.rmFailure = Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
    expect(await runExec(node, ["-e", "process.exit(4)"], ["/nonexistent/secret"])).toEqual({ code: 4 });
    expect(process.stderr.write).toHaveBeenCalledWith(expect.stringContaining("EPERM"));
  });

  it.skipIf(process.platform === "win32")("keeps waiting for the child when forwarding a signal fails", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    vi.spyOn(ChildProcess.prototype, "kill").mockImplementation(function (this: ChildProcess) {
      this.emit("error", Object.assign(new Error("kill EPERM"), { code: "EPERM" }));
      return false;
    });
    const ready = join(scratch(), "ready");
    const script = `
      require("node:fs").writeFileSync(${JSON.stringify(ready)}, "");
      setTimeout(() => process.exit(5), 300);
    `;
    const result = runExec(node, ["-e", script], []);
    await waitFor(ready);
    process.emit("SIGTERM");
    expect(await result).toEqual({ code: 5 });
  });

  it("removes temp files when spawn throws", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const temp = join(scratch(), "secret");
    writeFileSync(temp, "s3cret");
    const before = process.listenerCount("SIGTERM");
    expect(await runExec(node, ["bad\0arg"], [temp])).toEqual({ code: 1 });
    expect(existsSync(temp)).toBe(false);
    expect(process.listenerCount("SIGTERM")).toBe(before);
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

  it.skipIf(process.platform === "win32")("forwards the signal it received to the child", async () => {
    const ready = join(scratch(), "ready");
    const script = `
      process.on("SIGUSR2", () => process.exit(42));
      require("node:fs").writeFileSync(${JSON.stringify(ready)}, "");
      setInterval(() => {}, 1000);
    `;
    const result = runExec(node, ["-e", script], []);
    await waitFor(ready);
    process.emit("SIGUSR2");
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

describe.skipIf(process.platform === "win32")("cleanupOnSignal", () => {
  it("removes the temp files created so far and exits like a shell on a signal", async () => {
    const temp = join(mkdtempSync(join(tmpdir(), "gcp-sm-exec-test-")), "secret");
    const exit = vi.fn();
    const tempFiles: string[] = [];
    await cleanupOnSignal(tempFiles, async () => {
      writeFileSync(temp, "s3cret");
      tempFiles.push(temp);
      process.emit("SIGTERM");
    }, exit as (code: number) => never);
    expect(existsSync(temp)).toBe(false);
    expect(exit).toHaveBeenCalledWith(143);
  });

  it("removes its listeners and returns the result when no signal arrives", async () => {
    const before = process.listenerCount("SIGTERM");
    expect(await cleanupOnSignal([], async () => "done")).toBe("done");
    expect(process.listenerCount("SIGTERM")).toBe(before);
  });
});
