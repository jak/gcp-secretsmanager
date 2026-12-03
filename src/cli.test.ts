import { describe, expect, it } from "vitest";
import { canReraise, isEntryPoint, parseArgs } from "./cli.js";

describe("parseArgs", () => {
  it("returns the command and its args after exec --", () => {
    expect(parseArgs(["exec", "--", "node", "-v"])).toEqual({ command: "node", args: ["-v"] });
  });

  it.each([[[]], [["exec"]], [["exec", "node"]], [["exec", "--"]], [["run", "--", "x"]], [["exec", "--", ""]]])(
    "rejects %j",
    (argv) => {
      expect(parseArgs(argv)).toBeUndefined();
    },
  );
});

describe("canReraise", () => {
  it("re-raises signals whose default action kills the process", () => {
    expect(canReraise("SIGTERM")).toBe(true);
  });

  it("doesn't re-raise SIGUSR1, which would start Node's inspector", () => {
    expect(canReraise("SIGUSR1")).toBe(false);
  });
});

describe("isEntryPoint", () => {
  it.each([undefined, "-", "/no/such/file"])("is false, without throwing, for %j", (entry) => {
    expect(isEntryPoint(entry)).toBe(false);
  });
});
