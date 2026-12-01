import { randomBytes } from "node:crypto";
import { chmod, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Write a secret to its `?destination=` and return the file path, mirroring
 * Berglas: "tempfile"/"tmpfile" create a new private file in the OS temp
 * directory; any other value is used as the file path.
 */
export async function writeDestination(destination: string, data: Uint8Array): Promise<string> {
  if (destination === "tempfile" || destination === "tmpfile") {
    const path = join(tmpdir(), `berglas-${randomBytes(8).toString("hex")}`);
    await writeFile(path, data, { mode: 0o600, flag: "wx" });
    return path;
  }

  await writeFile(destination, data, { mode: 0o600 });
  await chmod(destination, 0o600); // mode only applies when the file is created
  return destination;
}
