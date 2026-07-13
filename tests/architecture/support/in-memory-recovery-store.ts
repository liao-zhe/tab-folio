import type {
  RawRecoveryRecordStore,
  RawRecoveryRecordTransaction
} from "../../../src/recovery/recoveryRepository";
import { createCallFaultControl } from "./call-fault-control";

export type RecoveryStoreCall =
  | Readonly<{ operation: "transaction"; mode: "readonly" | "readwrite" }>
  | Readonly<{ operation: "list" }>
  | Readonly<{ operation: "get"; id: string }>
  | Readonly<{ operation: "put"; id: string }>
  | Readonly<{ operation: "delete"; id: string }>;

export class InMemoryRecoveryRecordStore implements RawRecoveryRecordStore {
  readonly calls: RecoveryStoreCall[] = [];
  private records: Map<string, unknown>;
  private transactionTail: Promise<void> = Promise.resolve();
  private nextPutTransform: ((value: unknown) => unknown) | undefined;
  private readonly faults = createCallFaultControl<RecoveryStoreCall>();

  constructor(seed: readonly unknown[] = []) {
    this.records = new Map(
      seed.map((value, index) => [recordId(value) ?? `seed-${index}`, clone(value)])
    );
  }

  async transaction<T>(
    mode: "readonly" | "readwrite",
    work: (transaction: RawRecoveryRecordTransaction) => Promise<T>
  ): Promise<T> {
    this.record({ operation: "transaction", mode });
    const previous = this.transactionTail;
    let release!: () => void;
    this.transactionTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    const working = new Map(
      [...this.records].map(([id, value]) => [id, clone(value)])
    );
    const transaction: RawRecoveryRecordTransaction = {
      list: async () => {
        this.record({ operation: "list" });
        return [...working.values()].map(clone);
      },
      get: async (id) => {
        this.record({ operation: "get", id });
        const value = working.get(id);
        return value === undefined ? undefined : clone(value);
      },
      put: async (id, value) => {
        this.record({ operation: "put", id });
        if (mode !== "readwrite") throw new Error("readonly transaction");
        const transform = this.nextPutTransform;
        this.nextPutTransform = undefined;
        working.set(id, clone(transform ? transform(value) : value));
      },
      delete: async (id) => {
        this.record({ operation: "delete", id });
        if (mode !== "readwrite") throw new Error("readonly transaction");
        working.delete(id);
      }
    };

    try {
      const result = await work(transaction);
      if (mode === "readwrite") this.records = working;
      return result;
    } finally {
      release();
    }
  }

  transformNextPut(transform: (value: unknown) => unknown): void {
    this.nextPutTransform = transform;
  }

  failNext(operation: RecoveryStoreCall["operation"], error: Error): void {
    this.faults.failNext(error, (call) => call.operation === operation);
  }

  failAt(ordinal: number, error: Error): void {
    this.faults.failAt(ordinal, error);
  }

  private record(call: RecoveryStoreCall): void {
    this.calls.push(call);
    this.faults.beforeCall(call);
  }
}

function recordId(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const id = (value as { id?: unknown }).id;
  return typeof id === "string" ? id : undefined;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}
