export type ManualInvalidation<T> = {
  subscribe(listener: (value: T) => void): () => void;
  emit(value: T): void;
  history(): readonly T[];
};

export function createManualInvalidation<T>(): ManualInvalidation<T> {
  const listeners = new Set<(value: T) => void>();
  const emittedValues: T[] = [];

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(value) {
      emittedValues.push(value);
      [...listeners].forEach((listener) => listener(value));
    },
    history: () => [...emittedValues]
  };
}
