import { type ChildProcess, spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { constants } from "node:os";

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

/**
 * Run `work`, and if a handled signal arrives meanwhile, synchronously remove
 * the temp files recorded in `tempFiles` so far and exit as a shell would
 * (128 + signal number). Used while secrets are being resolved, before there's
 * a child to forward signals to.
 */
export async function cleanupOnSignal<T>(
  tempFiles: string[],
  work: () => Promise<T>,
  exit: (code: number) => never = process.exit,
): Promise<T> {
  const listeners = handledSignals().map((signal) => {
    const interrupted = () => {
      for (const path of tempFiles) rmSync(path, { force: true });
      exit(128 + constants.signals[signal]);
    };
    process.on(signal, interrupted);
    return () => process.off(signal, interrupted);
  });
  try {
    return await work();
  } finally {
    for (const off of listeners) off();
  }
}

/**
 * Signals to listen for. On Windows these aren't forwarded, but listening
 * keeps gcp-sm alive (Ctrl+C would otherwise end it at once) so the temp
 * files can be removed once the child, which got the same console event, exits.
 */
export function handledSignals(platform: NodeJS.Platform = process.platform): NodeJS.Signals[] {
  return platform === "win32" ? ["SIGINT", "SIGBREAK", "SIGHUP"] : forwardedSignals(platform);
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
  let child: ChildProcess | undefined;
  const forwarded = forwardedSignals();
  const listeners = handledSignals().map((signal) => {
    const forward = () => {
      if (forwarded.includes(signal)) child?.kill(signal);
    };
    process.on(signal, forward);
    return () => process.off(signal, forward);
  });

  try {
    // spawn() itself throws for invalid arguments (e.g. a null byte).
    try {
      child = spawn(command, args, { stdio: "inherit" });
    } catch (err) {
      report(command, err);
      return { code: 1 };
    }
    const started = child;
    return await new Promise<ExecResult>((resolve) => {
      started.on("error", (err: NodeJS.ErrnoException) => {
        report(command, err);
        // "error" also fires when kill() fails; only a spawn failure (no pid)
        // ends the run. Otherwise keep waiting for the child to exit.
        if (started.pid === undefined) resolve({ code: SPAWN_ERROR_CODES[err.code ?? ""] ?? 1 });
      });
      started.on("close", (code, signal) => resolve(signal ? { signal } : { code: code ?? 1 }));
    });
  } finally {
    // Keep the listeners until cleanup is done, so a late signal can't kill
    // us with secret files still on disk. A failed removal is reported but
    // doesn't hide how the child ended.
    const removals = await Promise.allSettled(tempFiles.map((path) => rm(path, { force: true })));
    for (const removal of removals) if (removal.status === "rejected") report(command, removal.reason);
    for (const off of listeners) off();
  }
}
