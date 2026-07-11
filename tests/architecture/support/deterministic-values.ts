export type ManualClock = {
  now(): number;
  set(value: number): void;
  advanceBy(delta: number): void;
};

export type SequentialIds = {
  next(): string;
};

export function createManualClock(initialValue: number): ManualClock {
  let currentValue = initialValue;

  return {
    now: () => currentValue,
    set(value) {
      currentValue = value;
    },
    advanceBy(delta) {
      currentValue += delta;
    }
  };
}

export function createSequentialIds(prefix: string, start = 1): SequentialIds {
  let nextValue = start;

  return {
    next() {
      return `${prefix}${nextValue++}`;
    }
  };
}
