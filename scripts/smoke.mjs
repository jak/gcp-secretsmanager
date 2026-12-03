// Packs the package, installs the tarball into a throwaway project and imports
// it with plain Node ESM (no bundler) — the way a consumer would.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const work = mkdtempSync(join(tmpdir(), "gcp-sm-smoke-"));
// Under `npm publish` (prepublishOnly), npm passes its command-line flags to
// children as npm_config_*: dry_run stops `npm pack` writing the tarball, and
// tag/provenance/access don't belong to the smoke install. Drop just those;
// registry, proxy, auth and ignore-scripts settings must still apply.
const PUBLISH_FLAGS = /^npm_config_(dry_run|tag|provenance|access)$/i;
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !PUBLISH_FLAGS.test(key)),
);
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

try {
  const [{ filename }] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", work], root),
  );
  writeFileSync(join(work, "package.json"), JSON.stringify({ name: "smoke", type: "module" }));
  run("npm", ["install", "--no-audit", "--no-fund", join(work, filename)], work);

  const check = `
    const m = await import("@jakspalding/gcp-secretsmanager");
    const missing = ["retrieveSecret", "retrieveSecretBytes", "resolveProcessEnv"].filter((k) => typeof m[k] !== "function");
    if (missing.length) { console.error("missing exports:", missing); process.exit(1); }
  `;
  run("node", ["--input-type=module", "-e", check], work);
  // require(esm) (Node >= 20.19 / 22.12) and CJS-condition resolvers such as Jest.
  run("node", ["-e", 'require("@jakspalding/gcp-secretsmanager")'], work);

  // The gcp-sm bin, as installed. No sm:// vars are set, so nothing is fetched.
  const bin = join(work, "node_modules", ".bin", process.platform === "win32" ? "gcp-sm.cmd" : "gcp-sm");
  const gcpSm = (...args) =>
    spawnSync(bin, args, { cwd: work, env, stdio: "ignore", shell: process.platform === "win32" });
  const expectExit = (what, result, expected) => {
    const actual = { status: result.status, signal: result.signal };
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`gcp-sm ${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  };
  expectExit("exit code", gcpSm("exec", "--", "node", "-e", "process.exit(3)"), { status: 3, signal: null });
  expectExit("usage", gcpSm(), { status: 2, signal: null });
  expectExit("missing command", gcpSm("exec", "--", "gcp-sm-no-such-command"), { status: 127, signal: null });
  if (process.platform !== "win32") {
    const killed = gcpSm("exec", "--", "node", "-e", "process.kill(process.pid, 'SIGTERM')");
    expectExit("signal", killed, { status: null, signal: "SIGTERM" });
  }
  console.log("smoke: OK");
} catch (err) {
  // Child processes' stderr is already shown; this adds the script's own cause.
  console.error("smoke: FAILED:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
