import { randomBytes } from "node:crypto";
import { open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function isTempDestination(destination: string): boolean {
  return destination === "tempfile" || destination === "tmpfile";
}

/**
 * Write a secret to its `?destination=` and return the file path, mirroring
 * Berglas: "tempfile"/"tmpfile" create a new private file in the OS temp
 * directory; any other value is used as the file path.
 *
 * As in Berglas, the file is opened with mode 0600 and chmod'ed to 0600
 * before any secret bytes are written, so a pre-existing file is never left
 * readable by others with the secret in it.
 *
 * `onTempFileCreated` is called with a temp file's path just before it's created.
 */
export async function writeDestination(
  destination: string,
  data: Uint8Array,
  onTempFileCreated?: (path: string) => void,
): Promise<string> {
  const temp = isTempDestination(destination);
  const path = temp ? join(tmpdir(), `berglas-${randomBytes(8).toString("hex")}`) : destination;

  // Report a temp file before it's created, so a caller interrupted at any
  // point afterwards knows to remove it. (The name is random, so it can't
  // belong to anyone else.)
  if (temp) onTempFileCreated?.(path);
  const file = await open(path, temp ? "wx" : "w", 0o600);
  try {
    try {
      await file.chmod(0o600);
      await file.writeFile(data);
    } finally {
      await file.close();
    }
  } catch (err) {
    // Don't leave a partially written secret behind in a file we created.
    if (temp) await rm(path, { force: true });
    throw err;
  }
  return path;
}
