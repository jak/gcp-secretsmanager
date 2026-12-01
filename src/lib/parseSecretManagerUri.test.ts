import { describe, expect, it } from "vitest";
import { parseSecretManagerUri } from "./parseSecretManagerUri.js";

describe("parseSecretManagerUri", () => {
  it.each([
    ["sm://my-project/db_pass", { project: "my-project", name: "db_pass", version: "latest" }],
    ["sm://123456789/n#7", { project: "123456789", name: "n", version: "7" }],
    ["sm://my-project/n#prod", { project: "my-project", name: "n", version: "prod" }],
    [
      "sm://my-project/europe-west2/n#3",
      { project: "my-project", location: "europe-west2", name: "n", version: "3" },
    ],
    [
      "sm://my-project/northamerica-northeast1/n",
      { project: "my-project", location: "northamerica-northeast1", name: "n", version: "latest" },
    ],
  ])("parses %s", (uri, expected) => {
    expect(parseSecretManagerUri(uri)).toEqual(expected);
  });

  it.each([
    "https://my-project/n",
    "sm://my-project",
    "sm://my-project/",
    "sm://my-project/n#",
    "sm://my-project/a/b",
    "sm://my-project/Bad/n",
    "sm://my-project/europe-west2/",
    "sm://my-project/europe-west2/a/b",
    "sm://ab/n",
    "sm://my-project/bad.name",
    "sm://my-project/n?destination=tempfile",
    "not a uri",
  ])("rejects %s", (uri) => {
    expect(() => parseSecretManagerUri(uri)).toThrow(/^Invalid secret URI/);
  });
});
