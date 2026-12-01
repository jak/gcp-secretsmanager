/** Thrown when a secret cannot be fetched or decoded. */
export class SecretResolutionError extends Error {
  readonly uri: string;
  readonly envVar?: string;

  constructor(message: string, opts: { uri: string; envVar?: string; cause: unknown }) {
    super(message, { cause: opts.cause });
    this.name = "SecretResolutionError";
    this.uri = opts.uri;
    this.envVar = opts.envVar;
  }
}

const causeMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export function secretError(uri: string, cause: unknown, envVar?: string): SecretResolutionError {
  const subject = envVar ? `env ${envVar} (${uri})` : `secret ${uri}`;
  return new SecretResolutionError(`Failed to resolve ${subject}: ${causeMessage(cause)}`, {
    uri,
    envVar,
    cause,
  });
}
