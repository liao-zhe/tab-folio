export type CallFaultControl<TAttempt> = {
  beforeCall(attempt: TAttempt): void;
  failNext(error: Error, predicate?: (attempt: TAttempt) => boolean): void;
  failAt(ordinal: number, error: Error): void;
  attempts(): readonly TAttempt[];
};

export function createCallFaultControl<TAttempt>(): CallFaultControl<TAttempt> {
  const recordedAttempts: TAttempt[] = [];
  const failuresByOrdinal = new Map<number, Error>();
  let nextFailure: { error: Error; predicate: (attempt: TAttempt) => boolean } | undefined;

  return {
    beforeCall(attempt) {
      recordedAttempts.push(attempt);
      const ordinal = recordedAttempts.length;
      const ordinalFailure = failuresByOrdinal.get(ordinal);
      if (ordinalFailure) {
        failuresByOrdinal.delete(ordinal);
        throw ordinalFailure;
      }

      if (nextFailure?.predicate(attempt)) {
        const { error } = nextFailure;
        nextFailure = undefined;
        throw error;
      }
    },
    failNext(error, predicate = () => true) {
      nextFailure = { error, predicate };
    },
    failAt(ordinal, error) {
      failuresByOrdinal.set(ordinal, error);
    },
    attempts: () => [...recordedAttempts]
  };
}
