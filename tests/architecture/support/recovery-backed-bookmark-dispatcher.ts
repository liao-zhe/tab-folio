import {
  createBookmarkOperationDispatcher,
  type BookmarkOperationDispatcher
} from "../../../src/background/bookmarkOperationDispatcher";
import type {
  NativeBookmarkTreeProjector,
  NativeBookmarkWriteApi
} from "../../../src/bookmarks/nativeBookmarkAdapter";
import {
  createRecoveryRepository,
  type RecoveryRepository
} from "../../../src/recovery/recoveryRepository";
import { InMemoryRecoveryRecordStore } from "./in-memory-recovery-store";

export type RecoveryBackedBookmarkDispatcher = Readonly<{
  dispatcher: BookmarkOperationDispatcher;
  repository: RecoveryRepository;
}>;

export function createRecoveryBackedBookmarkDispatcher(
  adapter: NativeBookmarkWriteApi,
  projectTree: NativeBookmarkTreeProjector,
  idPrefix = "contract-recovery"
): RecoveryBackedBookmarkDispatcher {
  const repository = createRecoveryRepository({
    store: new InMemoryRecoveryRecordStore(),
    now: () => 1_000
  });
  let nextId = 0;

  return {
    dispatcher: createBookmarkOperationDispatcher({
      adapter,
      projectTree,
      recovery: {
        repository,
        nextId: () => `${idPrefix}-${++nextId}`
      }
    }),
    repository
  };
}
