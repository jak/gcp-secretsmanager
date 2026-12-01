/** Thrown when a secret cannot be fetched or decoded. */
export class SecretResolutionError extends Error {
  readonly uri: string;
  readonly envVar?: string;
  /** gRPC status code from Secret Manager (e.g. 5 NOT_FOUND, 7 PERMISSION_DENIED), when available. */
  readonly code?: number;

  constructor(message: string, opts: { uri: string; envVar?: string; cause: unknown }) {
    super(message, { cause: opts.cause });
    this.name = "SecretResolutionError";
    this.uri = opts.uri;
    this.envVar = opts.envVar;
    const code = (opts.cause as { code?: unknown } | null)?.code;
    if (typeof code === "number") this.code = code;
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
