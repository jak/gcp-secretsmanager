import type { SecretReference } from "./types.js";

// GCP project ID (6–30 chars) or numeric project number.
const PROJECT = /^([a-z][a-z0-9-]{4,28}[a-z0-9]|\d+)$/;
// Region such as "europe-west2" or "northamerica-northeast1".
const LOCATION = /^[a-z]+-[a-z]+\d+$/;
const SECRET_NAME = /^[A-Za-z0-9_-]{1,255}$/;
// "latest", a version number, or a version alias.
const VERSION = /^[A-Za-z0-9_-]{1,63}$/;

export function parseSecretManagerUri(uri: string): SecretReference {
  // Never echo credentials: redact everything between the scheme and the last
  // "@". This doesn't depend on "//", which URL also accepts with tabs or
  // newlines inside it, or as backslashes.
  const shown = uri.replace(/^([^:@]*:)?.*@/s, "$1***@");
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
  if (u.username || u.password) fail("user info is not supported");

  // URL normalises away an empty port ("host:") and a bare "?", so check
  // the raw string for those.
  const [beforeFragment = ""] = uri.trim().split("#");
  const authority = beforeFragment.slice("sm://".length).split(/[/?]/)[0] ?? "";
  if (authority.includes(":")) fail("port is not supported");

  const params = [...u.searchParams.keys()];
  if (beforeFragment.includes("?") && params.length === 0) fail("empty query string");
  if (params.some((key) => key !== "destination") || params.length > 1) {
    fail("only a single ?destination= query parameter is supported");
  }
  const destination = u.searchParams.get("destination") ?? undefined;
  if (destination === "") fail("empty destination");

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
