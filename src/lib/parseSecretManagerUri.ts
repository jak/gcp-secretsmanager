import type { SecretReference } from "./types.js";

// GCP project ID (6–30 chars) or numeric project number.
const PROJECT = /^([a-z][a-z0-9-]{4,28}[a-z0-9]|\d+)$/;
// Region such as "europe-west2" or "northamerica-northeast1".
const LOCATION = /^[a-z]+-[a-z]+\d+$/;
const SECRET_NAME = /^[A-Za-z0-9_-]{1,255}$/;
// "latest", a version number, or a version alias.
const VERSION = /^[A-Za-z0-9_-]{1,63}$/;

export function parseSecretManagerUri(uri: string): SecretReference {
  let shown = uri;
  const fail = (reason: string): never => {
    throw new Error(`Invalid secret URI "${shown}": ${reason}`);
  };

  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return fail("not a URI");
  }

  if (u.protocol !== "sm:") fail(`expected scheme sm://, got ${u.protocol}//`);
  if (u.username || u.password) {
    // Don't echo credentials back in the error.
    shown = uri.replace(/^(sm:\/\/)[^/]*@/i, "$1***@");
    fail("user info is not supported");
  }
  // URL drops a bare "?", so look for it in the raw string (before any fragment).
  if (!u.search && uri.split("#")[0].includes("?")) fail("empty query string");
  const params = [...u.searchParams.keys()];
  if (params.some((key) => key !== "destination") || params.length > 1) {
    fail("only a single ?destination= query parameter is supported");
  }
  const destination = u.searchParams.get("destination") || undefined;

  const project = u.host;
  // sm://project/name (global) or sm://project/location/name (regional, a
  // non-Berglas extension).
  const segments = u.pathname.replace(/^\//, "").split("/");
  if (segments.length > 2) fail("expected sm://project/name or sm://project/location/name");
  const [location, name] = segments.length === 2 ? segments : [undefined, segments[0]];
  const hasFragment = uri.includes("#");
  const version = u.hash.replace(/^#/, "");

  if (!PROJECT.test(project)) fail(`invalid project "${project}"`);
  if (location !== undefined && !LOCATION.test(location)) fail(`invalid location "${location}"`);
  if (!SECRET_NAME.test(name)) fail(`invalid secret name "${name}"`);
  if (hasFragment && !VERSION.test(version)) fail(`invalid version "${version}"`);

  return {
    project,
    ...(location && { location }),
    name,
    version: version || "latest",
    ...(destination && { destination }),
  };
}
