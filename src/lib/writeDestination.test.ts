import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

// Record the order of filesystem operations so we can check permissions are
// restricted before any secret bytes are written.
const ops: string[] = [];
vi.mock("node:fs/promises", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...fs,
    writeFile: (...args: Parameters<typeof fs.writeFile>) => {
      ops.push("path:writeFile");
      return fs.writeFile(...args);
    },
    chmod: (...args: Parameters<typeof fs.chmod>) => {
      ops.push("path:chmod");
      return fs.chmod(...args);
    },
    open: async (...args: Parameters<typeof fs.open>) => {
      ops.push("open");
      const handle = await fs.open(...args);
      return new Proxy(handle, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (typeof value !== "function") return value;
          return (...a: unknown[]) => {
            if (prop === "chmod" || prop === "writeFile" || prop === "write") ops.push(`fh:${String(prop)}`);
            return value.apply(target, a);
          };
        },
      });
    },
  };
});

const { writeDestination } = await import("./writeDestination.js");

describe("writeDestination", () => {
  it("restricts permissions on the open file before writing the secret to a path", async () => {
    ops.length = 0;
    const path = join(mkdtempSync(join(tmpdir(), "gcp-sm-test-")), "key");

    await writeDestination(path, Uint8Array.of(1, 2, 3));

    expect(ops).not.toContain("path:writeFile");
    expect(ops.indexOf("fh:chmod")).toBeGreaterThan(-1);
    expect(ops.indexOf("fh:chmod")).toBeLessThan(ops.findIndex((op) => op === "fh:writeFile" || op === "fh:write"));
  });
});
