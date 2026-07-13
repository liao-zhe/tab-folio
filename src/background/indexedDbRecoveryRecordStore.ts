import type {
  RawRecoveryRecordStore,
  RawRecoveryRecordTransaction
} from "../recovery/recoveryRepository";

export const RECOVERY_DATABASE_NAME = "tab-folio-recovery";
export const RECOVERY_DATABASE_VERSION = 1;
export const RECOVERY_OBJECT_STORE_NAME = "recovery-records";

export function createIndexedDbRecoveryRecordStore(
  indexedDb: IDBFactory = globalThis.indexedDB
): RawRecoveryRecordStore {
  let database: IDBDatabase | undefined;
  let opening: Promise<IDBDatabase> | undefined;

  const getDatabase = (): Promise<IDBDatabase> => {
    if (database) return Promise.resolve(database);
    if (opening) return opening;

    opening = openRecoveryDatabase(indexedDb).then(
      (opened) => {
        opening = undefined;
        database = opened;
        opened.onversionchange = () => {
          opened.close();
          if (database === opened) database = undefined;
        };
        return opened;
      },
      (error: unknown) => {
        opening = undefined;
        throw error;
      }
    );
    return opening;
  };

  return {
    async transaction<T>(
      mode: "readonly" | "readwrite",
      work: (transaction: RawRecoveryRecordTransaction) => Promise<T>
    ): Promise<T> {
      const opened = await getDatabase();
      let nativeTransaction: IDBTransaction;
      try {
        nativeTransaction = opened.transaction(RECOVERY_OBJECT_STORE_NAME, mode);
      } catch (error) {
        if (database === opened) database = undefined;
        throw error;
      }

      const completed = waitForTransactionCompletion(nativeTransaction);
      void completed.catch(() => undefined);

      let objectStore: IDBObjectStore;
      try {
        objectStore = nativeTransaction.objectStore(RECOVERY_OBJECT_STORE_NAME);
      } catch (error) {
        abortIfActive(nativeTransaction);
        await completed.catch(() => undefined);
        throw error;
      }

      const transaction = bindTransaction(objectStore);
      let value: T;
      try {
        value = await work(transaction);
      } catch (error) {
        abortIfActive(nativeTransaction);
        await completed.catch(() => undefined);
        throw error;
      }

      try {
        await completed;
        return value;
      } catch (error) {
        abortIfActive(nativeTransaction);
        throw error;
      }
    }
  };
}

function openRecoveryDatabase(indexedDb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDb.open(RECOVERY_DATABASE_NAME, RECOVERY_DATABASE_VERSION);
    } catch (error) {
      reject(error);
      return;
    }

    let settled = false;
    const fail = (error: unknown): void => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    request.onupgradeneeded = () => {
      const upgrade = request.transaction;
      if (!upgrade) {
        fail(new Error("Recovery database upgrade transaction is unavailable"));
        return;
      }

      try {
        if (!request.result.objectStoreNames.contains(RECOVERY_OBJECT_STORE_NAME)) {
          request.result.createObjectStore(RECOVERY_OBJECT_STORE_NAME);
        }
        assertRecoveryDatabaseShape(request.result);
      } catch (error) {
        abortIfActive(upgrade);
        fail(error);
      }
    };

    request.onblocked = () => {
      fail(new Error("Recovery database open is blocked"));
    };
    request.onerror = () => {
      fail(request.error ?? new Error("Recovery database open failed"));
    };
    request.onsuccess = () => {
      const opened = request.result;
      if (settled) {
        opened.close();
        return;
      }
      try {
        assertRecoveryDatabaseShape(opened);
      } catch (error) {
        opened.close();
        fail(error);
        return;
      }
      settled = true;
      resolve(opened);
    };
  });
}

function assertRecoveryDatabaseShape(database: IDBDatabase): void {
  if (database.objectStoreNames.length !== 1
    || !database.objectStoreNames.contains(RECOVERY_OBJECT_STORE_NAME)) {
    throw new Error("Recovery database has an incompatible structure");
  }
}

function bindTransaction(objectStore: IDBObjectStore): RawRecoveryRecordTransaction {
  return {
    async list() {
      return requestResult(objectStore.getAll());
    },
    async get(id) {
      return requestResult(objectStore.get(id));
    },
    async put(id, value) {
      await requestResult(objectStore.put(value, id));
    },
    async delete(id) {
      await requestResult(objectStore.delete(id));
    }
  };
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Recovery database request failed"));
  });
}

function waitForTransactionCompletion(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    transaction.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const rejectTransaction = () => {
      if (settled) return;
      settled = true;
      reject(transaction.error ?? new Error("Recovery database transaction failed"));
    };
    transaction.onabort = rejectTransaction;
    transaction.onerror = rejectTransaction;
  });
}

function abortIfActive(transaction: IDBTransaction): void {
  try {
    transaction.abort();
  } catch {
    // The transaction may already have completed or aborted.
  }
}
