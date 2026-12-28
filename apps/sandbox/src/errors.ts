export function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Unknown error';
  }

  const message = error.message;

  if (error.cause instanceof AggregateError) {
    return `${message}: ${error.cause.errors.map(describeError).join('; ')}`;
  }

  if (error.cause instanceof Error) {
    return `${message}: ${describeError(error.cause)}`;
  }

  return message;
}
