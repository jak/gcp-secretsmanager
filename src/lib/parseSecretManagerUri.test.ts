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
    ["tempfile", "tempfile"],
    ["tmpfile", "tmpfile"],
    ["%2Fetc%2Fapp%2Fkey.pem", "/etc/app/key.pem"],
  ])("parses destination=%s", (raw, destination) => {
    expect(parseSecretManagerUri(`sm://my-project/n?destination=${raw}#2`)).toEqual({
      project: "my-project",
      name: "n",
      version: "2",
      destination,
    });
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
    "sm://my-project/n?other=1",
    "sm://my-project/n?destination=tempfile&other=1",
    "sm://my-project:443/n",
    "not a uri",
  ])("rejects %s", (uri) => {
    expect(() => parseSecretManagerUri(uri)).toThrow(/^Invalid secret URI/);
  });

  it.each(["sm://user@my-project/n", "sm://user:secret@my-project/n", "sm://:secret@my-project/n"])(
    "rejects userinfo in %s",
    (uri) => {
      expect(() => parseSecretManagerUri(uri)).toThrow(/user info is not supported/);
    },
  );

  it.each([
    "sm://user:hunter2@my-project/n",
    " sm://user:hunter2@my-project/n",
    "\tsm://user:hunter2@my-project/n",
    "https://user:hunter2@my-project/n",
    "sm://user:hunter2@my-project:abc/n",
    "sm://user:hunter2@my project/n",
    "sm://user:hunter2@/n",
    "sm:/\n/user:hunter2@my-project/n",
    "sm:/\t/user:hunter2@my-project/n",
    "https:\\\\user:hunter2@my-project/n",
  ])("does not echo a password from userinfo in the error for %j", (uri) => {
    expect(() => parseSecretManagerUri(uri)).toThrow(/^Invalid secret URI/);
    expect(() => parseSecretManagerUri(uri)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("hunter2") }),
    );
  });

  it.each(["sm://my-project/n?", "sm://my-project/n?#3", "sm://my-project/n?&"])(
    "rejects an empty query in %s",
    (uri) => {
      expect(() => parseSecretManagerUri(uri)).toThrow(/empty query string/);
    },
  );

  it.each(["sm://my-project:/n", "sm://my-project:443/n"])("rejects a port in %s", (uri) => {
    expect(() => parseSecretManagerUri(uri)).toThrow(/port is not supported/);
  });

  it("rejects an empty destination", () => {
    expect(() => parseSecretManagerUri("sm://my-project/n?destination=")).toThrow(
      /empty destination/,
    );
  });
});
