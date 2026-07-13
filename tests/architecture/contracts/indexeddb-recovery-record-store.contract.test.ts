import { describe, expect, it } from "vitest";
import {
  RECOVERY_DATABASE_NAME,
  RECOVERY_DATABASE_VERSION,
  RECOVERY_OBJECT_STORE_NAME,
  createIndexedDbRecoveryRecordStore
} from "../../../src/background/indexedDbRecoveryRecordStore";

describe("IndexedDB Recovery Record Store contract", () => {
  it("creates its single v1 object store during upgrade and uses one transaction for all operations", async () => {
    const factory = new FakeIndexedDbFactory();
    const store = createIndexedDbRecoveryRecordStore(factory.asIdbFactory());

    const result = await store.transaction("readwrite", async (transaction) => {
      await transaction.put("record-a", { id: "record-a", revision: 1 });
      await transaction.put("record-b", { id: "record-b", revision: 1 });
      expect(await transaction.get("record-a")).toEqual({ id: "record-a", revision: 1 });
      await transaction.delete("record-b");
      return transaction.list();
    });

    expect(result).toEqual([{ id: "record-a", revision: 1 }]);
    expect(factory.openCalls).toEqual([{
      name: RECOVERY_DATABASE_NAME,
      version: RECOVERY_DATABASE_VERSION
    }]);
    expect(factory.database.createdStores).toEqual([RECOVERY_OBJECT_STORE_NAME]);
    expect(factory.database.transactions).toHaveLength(1);
    expect(factory.database.transactions[0]?.mode).toBe("readwrite");
    expect(factory.database.transactions[0]?.objectStoreCalls).toEqual([
      RECOVERY_OBJECT_STORE_NAME
    ]);
  });

  it("does not resolve a successful callback until its IndexedDB transaction completes", async () => {
    const factory = new FakeIndexedDbFactory({ autoCompleteTransactions: false });
    const store = createIndexedDbRecoveryRecordStore(factory.asIdbFactory());
    let settled = false;

    const pending = store.transaction("readwrite", async (transaction) => {
      await transaction.put("record-a", { id: "record-a" });
      return "committed";
    });
    pending.finally(() => {
      settled = true;
    });

    const nativeTransaction = await factory.database.waitForTransaction();
    await nativeTransaction.waitForRequestCount(1);
    expect(settled).toBe(false);

    nativeTransaction.completeNow();
    await expect(pending).resolves.toBe("committed");
    expect(settled).toBe(true);
  });

  it("reuses the opened connection and forwards readonly transactions", async () => {
    const factory = new FakeIndexedDbFactory();
    const store = createIndexedDbRecoveryRecordStore(factory.asIdbFactory());
    await store.transaction("readwrite", async (transaction) => {
      await transaction.put("record-a", { id: "record-a" });
    });

    const record = await store.transaction("readonly", (transaction) => (
      transaction.get("record-a")
    ));

    expect(record).toEqual({ id: "record-a" });
    expect(factory.openCalls).toHaveLength(1);
    expect(factory.database.createdStores).toEqual([RECOVERY_OBJECT_STORE_NAME]);
    expect(factory.database.transactions.map((transaction) => transaction.mode)).toEqual([
      "readwrite",
      "readonly"
    ]);
  });

  it("aborts the native transaction and preserves the callback failure", async () => {
    const factory = new FakeIndexedDbFactory();
    const store = createIndexedDbRecoveryRecordStore(factory.asIdbFactory());
    const failure = new Error("repository callback failed");

    const pending = store.transaction("readwrite", async () => {
      throw failure;
    });
    const nativeTransaction = await factory.database.waitForTransaction();

    await expect(pending).rejects.toBe(failure);
    expect(nativeTransaction.abortCalls).toBe(1);
  });

  it.each(["blocked", "error", "upgrade-error"] as const)(
    "rejects the raw transaction when database open ends in %s",
    async (openFailure) => {
      const factory = new FakeIndexedDbFactory({ openFailure });
      const store = createIndexedDbRecoveryRecordStore(factory.asIdbFactory());

      await expect(store.transaction("readonly", async () => "unused")).rejects.toBeInstanceOf(Error);
      expect(factory.database.transactions).toHaveLength(0);
    }
  );
});

type FakeIndexedDbOptions = Readonly<{
  autoCompleteTransactions?: boolean;
  openFailure?: "blocked" | "error" | "upgrade-error";
}>;

class FakeIndexedDbFactory {
  readonly database: FakeDatabase;
  readonly openCalls: Array<{ name: string; version?: number }> = [];
  private readonly openFailure: FakeIndexedDbOptions["openFailure"];

  constructor(options: FakeIndexedDbOptions = {}) {
    this.database = new FakeDatabase(options.autoCompleteTransactions ?? true);
    this.openFailure = options.openFailure;
  }

  asIdbFactory(): IDBFactory {
    return { open: this.open.bind(this) } as unknown as IDBFactory;
  }

  private open(name: string, version?: number): IDBOpenDBRequest {
    this.openCalls.push({ name, version });
    const request = new FakeOpenRequest(this.database);

    queueMicrotask(() => {
      if (this.openFailure === "blocked") {
        request.onblocked?.(fakeEvent());
        return;
      }
      if (this.openFailure === "error") {
        request.error = new DOMException("open failed", "UnknownError");
        request.onerror?.(fakeEvent());
        return;
      }

      request.transaction = new FakeVersionChangeTransaction();
      this.database.failCreateObjectStore = this.openFailure === "upgrade-error";
      request.onupgradeneeded?.(fakeVersionChangeEvent());
      if (request.transaction.aborted) {
        request.error = new DOMException("upgrade failed", "AbortError");
        request.onerror?.(fakeEvent());
        return;
      }
      request.onsuccess?.(fakeEvent());
    });

    return request as unknown as IDBOpenDBRequest;
  }
}

class FakeOpenRequest {
  readonly result: FakeDatabase;
  error: DOMException | null = null;
  transaction: FakeVersionChangeTransaction | null = null;
  onblocked: ((event: Event) => unknown) | null = null;
  onerror: ((event: Event) => unknown) | null = null;
  onsuccess: ((event: Event) => unknown) | null = null;
  onupgradeneeded: ((event: IDBVersionChangeEvent) => unknown) | null = null;

  constructor(database: FakeDatabase) {
    this.result = database;
  }
}

class FakeVersionChangeTransaction {
  aborted = false;

  abort(): void {
    this.aborted = true;
  }
}

class FakeDatabase {
  readonly createdStores: string[] = [];
  readonly transactions: FakeTransaction[] = [];
  readonly objectStoreNames = new FakeDomStringList();
  failCreateObjectStore = false;
  onversionchange: ((event: IDBVersionChangeEvent) => unknown) | null = null;
  private readonly autoCompleteTransactions: boolean;
  private records = new Map<IDBValidKey, unknown>();
  private readonly transactionWaiters: Array<(transaction: FakeTransaction) => void> = [];

  constructor(autoCompleteTransactions: boolean) {
    this.autoCompleteTransactions = autoCompleteTransactions;
  }

  createObjectStore(name: string): IDBObjectStore {
    if (this.failCreateObjectStore) throw new DOMException("upgrade failed", "UnknownError");
    this.createdStores.push(name);
    this.objectStoreNames.add(name);
    return {} as IDBObjectStore;
  }

  transaction(storeName: string, mode: IDBTransactionMode): IDBTransaction {
    if (!this.objectStoreNames.contains(storeName)) {
      throw new DOMException("missing object store", "NotFoundError");
    }
    const transaction = new FakeTransaction(
      mode,
      this.records,
      this.autoCompleteTransactions,
      (records) => {
        this.records = records;
      }
    );
    this.transactions.push(transaction);
    this.transactionWaiters.splice(0).forEach((resolve) => resolve(transaction));
    return transaction as unknown as IDBTransaction;
  }

  close(): void {}

  async waitForTransaction(): Promise<FakeTransaction> {
    const existing = this.transactions[0];
    if (existing) return existing;
    return new Promise((resolve) => this.transactionWaiters.push(resolve));
  }
}

class FakeTransaction {
  onabort: ((event: Event) => unknown) | null = null;
  oncomplete: ((event: Event) => unknown) | null = null;
  onerror: ((event: Event) => unknown) | null = null;
  readonly objectStoreCalls: string[] = [];
  abortCalls = 0;
  private readonly workingRecords: Map<IDBValidKey, unknown>;
  private readonly autoComplete: boolean;
  private readonly commit: (records: Map<IDBValidKey, unknown>) => void;
  private finished = false;
  private pendingRequests = 0;
  private completedRequests = 0;
  private readonly requestWaiters: Array<Readonly<{
    count: number;
    resolve: () => void;
  }>> = [];

  constructor(
    readonly mode: IDBTransactionMode,
    records: Map<IDBValidKey, unknown>,
    autoComplete: boolean,
    commit: (records: Map<IDBValidKey, unknown>) => void
  ) {
    this.workingRecords = new Map(records);
    this.autoComplete = autoComplete;
    this.commit = commit;
    this.scheduleCompletion();
  }

  objectStore(name: string): IDBObjectStore {
    this.objectStoreCalls.push(name);
    return new FakeObjectStore(this) as unknown as IDBObjectStore;
  }

  abort(): void {
    if (this.finished) throw new DOMException("transaction finished", "InvalidStateError");
    this.abortCalls += 1;
    this.finished = true;
    queueMicrotask(() => this.onabort?.(fakeEvent()));
  }

  getAll(): FakeRequest<unknown[]> {
    return this.request(() => [...this.workingRecords.values()].map(clone));
  }

  get(key: IDBValidKey): FakeRequest<unknown> {
    return this.request(() => clone(this.workingRecords.get(key)));
  }

  put(value: unknown, key: IDBValidKey): FakeRequest<IDBValidKey> {
    return this.request(() => {
      if (this.mode !== "readwrite") throw new DOMException("readonly", "ReadOnlyError");
      this.workingRecords.set(key, clone(value));
      return key;
    });
  }

  delete(key: IDBValidKey): FakeRequest<undefined> {
    return this.request(() => {
      if (this.mode !== "readwrite") throw new DOMException("readonly", "ReadOnlyError");
      this.workingRecords.delete(key);
      return undefined;
    });
  }

  completeNow(): void {
    if (this.finished || this.pendingRequests > 0) return;
    this.finished = true;
    if (this.mode === "readwrite") this.commit(new Map(this.workingRecords));
    this.oncomplete?.(fakeEvent());
  }

  async waitForRequestCount(count: number): Promise<void> {
    if (this.completedRequests >= count) return;
    return new Promise((resolve) => this.requestWaiters.push({ count, resolve }));
  }

  private request<T>(execute: () => T): FakeRequest<T> {
    if (this.finished) throw new DOMException("transaction finished", "TransactionInactiveError");
    this.pendingRequests += 1;
    const request = new FakeRequest<T>();
    queueMicrotask(() => {
      if (this.finished) return;
      try {
        request.result = execute();
        request.onsuccess?.(fakeEvent());
      } catch (error) {
        request.error = error instanceof DOMException
          ? error
          : new DOMException("request failed", "UnknownError");
        request.onerror?.(fakeEvent());
      } finally {
        this.pendingRequests -= 1;
        this.completedRequests += 1;
        for (const waiter of [...this.requestWaiters]) {
          if (this.completedRequests >= waiter.count) waiter.resolve();
        }
        this.scheduleCompletion();
      }
    });
    return request;
  }

  private scheduleCompletion(): void {
    if (!this.autoComplete) return;
    setTimeout(() => this.completeNow(), 0);
  }
}

class FakeObjectStore {
  constructor(private readonly transaction: FakeTransaction) {}

  getAll(): IDBRequest<unknown[]> {
    return this.transaction.getAll() as unknown as IDBRequest<unknown[]>;
  }

  get(key: IDBValidKey): IDBRequest<unknown> {
    return this.transaction.get(key) as unknown as IDBRequest<unknown>;
  }

  put(value: unknown, key: IDBValidKey): IDBRequest<IDBValidKey> {
    return this.transaction.put(value, key) as unknown as IDBRequest<IDBValidKey>;
  }

  delete(key: IDBValidKey): IDBRequest<undefined> {
    return this.transaction.delete(key) as unknown as IDBRequest<undefined>;
  }
}

class FakeRequest<T> {
  result!: T;
  error: DOMException | null = null;
  onsuccess: ((event: Event) => unknown) | null = null;
  onerror: ((event: Event) => unknown) | null = null;
}

class FakeDomStringList {
  private readonly values: string[] = [];

  get length(): number {
    return this.values.length;
  }

  contains(value: string): boolean {
    return this.values.includes(value);
  }

  item(index: number): string | null {
    return this.values[index] ?? null;
  }

  add(value: string): void {
    if (!this.contains(value)) this.values.push(value);
  }
}

function fakeEvent(): Event {
  return {} as Event;
}

function fakeVersionChangeEvent(): IDBVersionChangeEvent {
  return {} as IDBVersionChangeEvent;
}

function clone<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}
