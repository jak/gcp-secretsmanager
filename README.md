# @jakspalding/gcp-secretsmanager

Utility to easily fetch secrets from Google's Secret Manager, and to automatically convert environment variables
from a [Berglas](https://github.com/GoogleCloudPlatform/berglas)-style format to their actual values.

## Table of Contents
- [Installation](#installation)
- [API](#api)
- [Examples](#examples)
- [Contributing](#contributing)
- [License](#license)

## Installation

Requires Node.js 22.12 or later.

```sh
npm install @jakspalding/gcp-secretsmanager
```

## API

### retrieveSecret(uri)

Fetches a secret from GCP's Secret Manager

You will need `roles/secretmanager.secretAccessor` role to access secrets.

#### Arguments
- `uri` (string): A URI following Berglas format, e.g. `sm://project/name` or `sm://project/name#version`.
  - `project` is a GCP project ID or project number.
  - `name` is a secret name (letters, numbers, `_` and `-`).
  - `version` is optional: a version number, an alias, or `latest` (the default).

  An invalid URI throws an `Error` before any request is made.

#### Returns
A string or binary data (Uint8Array). If you know the type, and you are using TypeScript, you can provide it
e.g. `retrieveSecret<string>('sm://my-google-project/mysql-password')`


### resolveProcessEnv()

Converts all process.env variables from their `sm://` format to the actual secret value.

All `sm://` values are validated first; an invalid one throws an `Error` before anything is fetched.
Secrets are then fetched concurrently, and a URI used by several variables is fetched once. If any
secret fails, `process.env` is left unchanged and a `SecretResolutionError` naming the variable is thrown.

### SecretResolutionError

Thrown when a secret can't be fetched. Properties:
- `uri` (string): the secret URI that failed.
- `envVar` (string | undefined): the environment variable, when thrown by `resolveProcessEnv`.
- `code` (number | undefined): the gRPC status code from Secret Manager, e.g. `5` (NOT_FOUND) or `7` (PERMISSION_DENIED).
- `cause`: the underlying error from Secret Manager.

## Examples

### retrieveSecret

```typescript
import { retrieveSecret } from '@jakspalding/gcp-secretsmanager';

async function printSecret() {
  const secret = 'sm://google-project-name/secret-name'; // you could use process.env here
  const value = await retrieveSecret<string>(secret);
  console.log(value);
}

printSecret();
```

### resolveProcessEnv

For Next.js, you can use it in `next.config.mjs`:

```js
import { resolveProcessEnv } from '@jakspalding/gcp-secretsmanager';

await resolveProcessEnv();

...nextjs config...
```

This would resolve all environment variables before they are used.


## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

This project is licensed under the MIT License.