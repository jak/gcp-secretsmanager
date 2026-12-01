import type { SecretReference } from "./types.js";

// GCP project ID (6–30 chars) or numeric project number.
const PROJECT = /^([a-z][a-z0-9-]{4,28}[a-z0-9]|\d+)$/;
const SECRET_NAME = /^[A-Za-z0-9_-]{1,255}$/;
// "latest", a version number, or a version alias.
const VERSION = /^[A-Za-z0-9_-]{1,63}$/;

export function parseSecretManagerUri(uri: string): SecretReference {
  const fail = (reason: string): never => {
    throw new Error(`Invalid secret URI "${uri}": ${reason}`);
  };

  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return fail("not a URI");
  }

  if (u.protocol !== "sm:") fail(`expected scheme sm://, got ${u.protocol}//`);
  if (u.search) fail("query parameters are not supported");

  const project = u.host;
  const name = u.pathname.replace(/^\//, "");
  const hasFragment = uri.includes("#");
  const version = u.hash.replace(/^#/, "");

  if (!PROJECT.test(project)) fail(`invalid project "${project}"`);
  if (!SECRET_NAME.test(name)) fail(`invalid secret name "${name}"`);
  if (hasFragment && !VERSION.test(version)) fail(`invalid version "${version}"`);

  return { project, name, version: version || "latest" };
}
