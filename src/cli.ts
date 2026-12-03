#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { constants } from "node:os";
import { pathToFileURL } from "node:url";
import { cleanupOnSignal, runExec } from "./lib/exec.js";
import { resolveEnv } from "./resolveProcessEnv.js";

const USAGE = "Usage: gcp-sm exec -- <command> [args...]\n";

/** Parse `exec -- <command> [args...]` (argv without node and the script). */
export function parseArgs(argv: string[]): { command: string; args: string[] } | undefined {
  const [subcommand, separator, command, ...args] = argv;
  if (subcommand !== "exec" || separator !== "--" || !command) return undefined;
  return { command, args };
}

/**
 * Whether re-raising a signal on ourselves should kill us. Not SIGUSR1: Node
 * handles that itself by starting the inspector.
 */
export function canReraise(signal: NodeJS.Signals): boolean {
  return signal !== "SIGUSR1";
}

// process.exit, not exitCode: the Secret Manager client keeps handles open.
async function main(): Promise<never> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed) {
    process.stderr.write(USAGE);
    process.exit(2);
  }

  const tempFiles: string[] = [];
  try {
    await cleanupOnSignal(tempFiles, () => resolveEnv(undefined, tempFiles));
  } catch (err) {
    process.stderr.write(`gcp-sm: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }

  const result = await runExec(parsed.command, parsed.args, tempFiles);
  if (result.signal === undefined) process.exit(result.code);

  // Die the way the child did. Our forwarding listeners are gone, so the
  // default action applies, except where it doesn't kill (PID 1 in a
  // container, or signals Node handles itself): then exit as a shell would.
  if (canReraise(result.signal)) process.kill(process.pid, result.signal);
  return new Promise(() => {
    setTimeout(() => process.exit(128 + constants.signals[result.signal]), 100);
  });
}

// Run only as the entry point. npm's bin is a symlink, so compare real paths;
// argv[1] may not name a file as-is (e.g. `node dist/cli` without ".js").
export function isEntryPoint(entry: string | undefined): boolean {
  if (entry === undefined) return false;
  for (const candidate of [entry, `${entry}.js`]) {
    try {
      return import.meta.url === pathToFileURL(realpathSync(candidate)).href;
    } catch {
      // Not a file; try the next candidate.
    }
  }
  return false;
}
if (isEntryPoint(process.argv[1])) await main();
