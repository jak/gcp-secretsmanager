import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

export type ExecResult =
  | { code: number; signal?: undefined }
  | { code?: undefined; signal: NodeJS.Signals };

// Signals a supervisor such as tini or berglas exec passes on to its child.
// Windows only delivers these three to a Node process.
const FORWARDED: NodeJS.Signals[] =
  process.platform === "win32"
    ? ["SIGINT", "SIGTERM", "SIGHUP"]
    : ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGUSR1", "SIGUSR2"];

// Shell conventions for a command that can't be run.
const SPAWN_ERROR_CODES: Record<string, number> = { ENOENT: 127, EACCES: 126 };

/**
 * Run a command with the current environment and inherited stdio, forwarding
 * signals to it. Once it exits (or fails to start), remove `tempFiles` and
 * report how it ended.
 */
export async function runExec(command: string, args: string[], tempFiles: string[]): Promise<ExecResult> {
  const result = await new Promise<ExecResult>((resolve) => {
    const child = spawn(command, args, { stdio: "inherit" });
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    for (const signal of FORWARDED) process.on(signal, forward);

    let settled = false;
    const settle = (value: ExecResult) => {
      if (settled) return;
      settled = true;
      for (const signal of FORWARDED) process.off(signal, forward);
      resolve(value);
    };

    child.on("error", (err: NodeJS.ErrnoException) => {
      process.stderr.write(`gcp-sm: ${command}: ${err.message}\n`);
      settle({ code: SPAWN_ERROR_CODES[err.code ?? ""] ?? 1 });
    });
    child.on("close", (code, signal) => {
      settle(signal ? { signal } : { code: code ?? 1 });
    });
  });

  await Promise.all(tempFiles.map((path) => rm(path, { force: true })));
  return result;
}
