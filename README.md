# @jakspalding/gcp-secretsmanager

Utility to easily fetch secrets from Google's Secret Manager, and to automatically convert environment variables
from a [Berglas](https://github.com/GoogleCloudPlatform/berglas)-style format to their actual values.

## Table of Contents
- [Installation](#installation)
- [Secret URIs](#secret-uris)
- [API](#api)
- [CLI](#cli)
- [Examples](#examples)
- [Migrating from 2.x](#migrating-from-2x)
- [Contributing](#contributing)
- [License](#license)

## Installation

Requires Node.js 22.12 or later.

```sh
npm install @jakspalding/gcp-secretsmanager
```

You will need the `roles/secretmanager.secretAccessor` role to access secrets.

## Secret URIs

```
sm://<project>/<name>[?destination=<destination>][#<version>]
sm://<project>/<location>/<name>[?destination=<destination>][#<version>]
```

- `project`: a GCP project ID or project number.
- `location` (optional): the region of a [regional secret](https://cloud.google.com/secret-manager/regional-secrets/regional-secrets-overview),
  e.g. `europe-west2`. Requests then go to that region's endpoint. **This is an extension: Berglas does not
  support regional secrets and will reject these URIs.**
- `name`: the secret name (letters, numbers, `_` and `-`).
- `version` (optional): a version number, an alias, or `latest` (the default).
- `destination` (optional, `resolveProcessEnv` only): as in Berglas, `tempfile` (or `tmpfile`) writes the secret
  to a new file in the OS temp directory, and any other value is a file path to write it to (URL-encode it).
  The file is readable only by the current user, and the environment variable is set to its path.
  If `resolveProcessEnv` fails, temp files it created are removed; files at explicit paths are not rolled back.
  As in Berglas, an explicit path that is a symlink is followed.

An invalid URI throws an `Error` before any request is made. User info (`sm://user@project/...`), ports,
an empty query string and an empty `?destination=` are rejected; credentials are never echoed in the error.

## API

All functions accept an optional `options` object:
- `client`: a `SecretManagerServiceClient` to use for every request. For regional secrets it must already
  be configured for that region's endpoint.
- `clientOptions`: options for the clients this library creates (e.g. `credentials`, `projectId`).
  Clients are reused for the same options object, so pass a stable object rather than a new one per call.
  An `apiEndpoint` (or `servicePath`) here takes precedence over the regional endpoint: regional URIs are then
  sent to your endpoint, so it must serve that region. Regional endpoints assume the default `googleapis.com`
  universe; with a non-default universe (`universeDomain` or `GOOGLE_CLOUD_UNIVERSE_DOMAIN`), set `apiEndpoint`
  or pass a `client` for regional secrets.

Without options, one shared client is created per location and reused.

### retrieveSecret(uri, options?)

Fetches a secret and decodes it as a UTF-8 **string**. Rejects with a `SecretResolutionError` if the
payload isn't valid UTF-8; use `retrieveSecretBytes` for binary secrets.

### retrieveSecretBytes(uri, options?)

Fetches a secret as raw bytes (`Uint8Array`), e.g. for keystores or certificates.

### resolveProcessEnv(options?)

Converts all `process.env` variables from their `sm://` format to the actual secret value
(or, with `?destination=`, to the path of a file containing it).

All `sm://` values are validated first; an invalid one throws an `Error` before anything is fetched.
Secrets are then fetched concurrently, and a URI used by several variables is fetched once. If any
secret fails, `process.env` is left unchanged and a `SecretResolutionError` naming the variable is thrown.

### SecretResolutionError

Thrown when a secret can't be fetched or decoded. Properties:
- `uri` (string): the secret URI that failed.
- `envVar` (string | undefined): the environment variable, when thrown by `resolveProcessEnv`.
- `code` (number | undefined): the gRPC status code from Secret Manager, e.g. `5` (NOT_FOUND) or `7` (PERMISSION_DENIED).
- `cause`: the underlying error.

## CLI

```sh
gcp-sm exec -- <command> [args...]
```

Resolves `sm://` environment variables exactly like `resolveProcessEnv`, then runs the command with the
resolved environment, like `berglas exec`. Use it for apps that read their config at startup and can't call
the library first. Credentials come from [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials).

- If any secret can't be resolved, the error is printed and `gcp-sm` exits with `1` without running the command.
- `SIGINT`, `SIGTERM`, `SIGHUP`, `SIGQUIT`, `SIGUSR1` and `SIGUSR2` are forwarded to the command, so
  `docker stop` reaches your app. (On Windows nothing is forwarded; the console delivers Ctrl+C to the command directly.)
- When the command exits, temp files from `?destination=tempfile` are removed (files at explicit paths are kept).
- `gcp-sm` exits with the command's exit code, or is killed by the same signal (exiting `128 + n` where that
  isn't possible, e.g. as PID 1 in a container). It exits `127` if the command isn't found, `126` if it isn't
  executable, and `2` on a usage error.

In a Dockerfile, run the bin directly rather than through `npx`, which adds another process in between:

```dockerfile
ENTRYPOINT ["./node_modules/.bin/gcp-sm", "exec", "--"]
CMD ["node", "server.js"]
```

`gcp-sm` doesn't reap orphaned processes the way an init does. If your app leaves background processes behind,
also run the container with `docker run --init` (or put `tini` in front).

Locally, from an npm script (which puts the installed bin on `PATH`):

```json
"scripts": {
  "start": "gcp-sm exec -- node server.js"
}
```

## Examples

### retrieveSecret

```typescript
import { retrieveSecret } from '@jakspalding/gcp-secretsmanager';

const value = await retrieveSecret('sm://google-project-name/secret-name');
```

### Regional secrets and custom credentials

```typescript
import { retrieveSecret } from '@jakspalding/gcp-secretsmanager';

const clientOptions = { keyFilename: '/path/to/service-account.json' };

const value = await retrieveSecret('sm://google-project-name/europe-west2/secret-name', { clientOptions });
```

### resolveProcessEnv

For Next.js, you can use it in `next.config.mjs`:

```js
import { resolveProcessEnv } from '@jakspalding/gcp-secretsmanager';

await resolveProcessEnv();

...nextjs config...
```

This would resolve all environment variables before they are used. For example:

```sh
DB_PASSWORD=sm://my-project/db-password          # → the secret's value
TLS_KEY=sm://my-project/tls-key?destination=tempfile  # → path to a file containing the secret
```

## Migrating from 2.x

- **Node.js 22.12 or later** is required.
- `retrieveSecret` no longer takes a type parameter and always returns a `string`
  (`retrieveSecret<string>()` used to return a `Buffer` at runtime). Use `retrieveSecretBytes` for binary data.
- `resolveProcessEnv` now rejects if a secret isn't valid UTF-8 (2.x silently mangled it). For binary secrets
  in environment variables, use `?destination=tempfile` and read the file instead.
- URIs are validated strictly (see [Secret URIs](#secret-uris)), and query parameters other than `destination`
  are rejected.
- Failures throw `SecretResolutionError`. The gRPC status code is still available as `err.code`.

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

This project is licensed under the MIT License.
