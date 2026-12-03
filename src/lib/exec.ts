import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

export type ExecResult =
  | { code: number; signal?: undefined }
  | { code?: undefined; signal: NodeJS.Signals };

/**
 * Signals passed on to the child, as berglas exec does. None on Windows:
 * there the console already delivers Ctrl+C and close to the child, and
 * ChildProcess.kill() terminates it outright for most signals.
 */
export function forwardedSignals(platform: NodeJS.Platform = process.platform): NodeJS.Signals[] {
  return platform === "win32" ? [] : ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGUSR1", "SIGUSR2"];
}

// Shell conventions for a command that can't be run.
const SPAWN_ERROR_CODES: Record<string, number> = { ENOENT: 127, EACCES: 126 };

const report = (command: string, err: unknown) =>
  process.stderr.write(`gcp-sm: ${command}: ${err instanceof Error ? err.message : String(err)}\n`);

/**
 * Run a command with the current environment and inherited stdio, forwarding
 * signals to it. Once it exits (or fails to start), remove `tempFiles` and
 * report how it ended.
 */
export async function runExec(command: string, args: string[], tempFiles: string[]): Promise<ExecResult> {
  const signals = forwardedSignals();
  const child = spawn(command, args, { stdio: "inherit" });
  const forward = (signal: NodeJS.Signals) => child.kill(signal);
  for (const signal of signals) process.on(signal, forward);

  try {
    return await new Promise<ExecResult>((resolve) => {
      child.on("error", (err: NodeJS.ErrnoException) => {
        report(command, err);
        // "error" also fires when kill() fails; only a spawn failure (no pid)
        // ends the run. Otherwise keep waiting for the child to exit.
        if (child.pid === undefined) resolve({ code: SPAWN_ERROR_CODES[err.code ?? ""] ?? 1 });
      });
      child.on("close", (code, signal) => resolve(signal ? { signal } : { code: code ?? 1 }));
    });
  } finally {
    // Keep the listeners until cleanup is done, so a late signal can't kill
    // us with secret files still on disk. A failed removal is reported but
    // doesn't hide how the child ended.
    const removals = await Promise.allSettled(tempFiles.map((path) => rm(path, { force: true })));
    for (const removal of removals) if (removal.status === "rejected") report(command, removal.reason);
    for (const signal of signals) process.off(signal, forward);
  }
}
