import { describe, expect, it } from "vitest";
import { parseArgs } from "./cli.js";

describe("parseArgs", () => {
  it("returns the command and its args after exec --", () => {
    expect(parseArgs(["exec", "--", "node", "-v"])).toEqual({ command: "node", args: ["-v"] });
  });

  it.each([[[]], [["exec"]], [["exec", "node"]], [["exec", "--"]], [["run", "--", "x"]]])(
    "rejects %j",
    (argv) => {
      expect(parseArgs(argv)).toBeUndefined();
    },
  );
});
