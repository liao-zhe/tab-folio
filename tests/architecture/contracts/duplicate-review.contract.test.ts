import { describe, expect, it, vi } from "vitest";
import {
  createDuplicateReviewModule,
  type DuplicateReviewDispatcher,
  type DuplicateReviewWorkspace
} from "../../../src/bookmarks/duplicateReview";
import {
  createBookmarkOperationDispatcher,
  type WriteThroughOutcome
} from "../../../src/background/bookmarkOperationDispatcher";
import type { PlatformTreeProjection, SemanticBookmarkNode } from "../../../src/bookmarks/categoryHomeLocator";
import { adaptChromiumBookmarkTree, type ChromiumBookmarkNode } from "../../../src/bookmarks/platformBookmarkAdapters";
import type { BookmarkNode } from "../../../src/shared/types";
import { createRecoveryRepository } from "../../../src/recovery/recoveryRepository";
import { createChromiumBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";
import { InMemoryRecoveryRecordStore } from "../support/in-memory-recovery-store";

const ROOT_ID = "root";
const HOME_ID = "home";

describe("A19 Duplicate Review Module", () => {
  it("generates potential duplicate groups with keeper recommendation, review details, revision, exclusion, and confirmation count", async () => {
    const module = createModule(tree({
      bookmarks: [
        bookmark("old-docs", "Docs", "https://docs.example/guide#old", "cat-development", 10),
        bookmark("new-docs", "Docs Copy", "https://docs.example/guide#new", "folder-reading", 20),
        bookmark("ordered-first", "No Date First", "https://tie.example/path#one", "folder-reading"),
        bookmark("ordered-second", "No Date Second", "https://tie.example/path#two", "cat-design")
      ]
    }));

    const review = await module.generate();

    expect(review.groups).toHaveLength(2);
    expect(review.groups[0]).toMatchObject({
      groupId: "duplicate:token:0",
      canonicalUrl: "https://docs.example/guide",
      status: "included",
      recommendedKeeperId: "old-docs"
    });
    expect(review.groups[0]!.keeperId).toBeUndefined();
    expect(review.selection).toMatchObject({ deletionCount: 0, deleteBookmarkIds: [] });
    expect(review.groups[0]!.members.map((member) => ({
      nativeId: member.nativeId,
      title: member.title,
      parentId: member.parentId,
      siblingIds: member.siblingIds,
      ancestorPath: member.ancestorPath
    }))).toEqual([
      {
        nativeId: "old-docs",
        title: "Docs",
        parentId: "cat-development",
        siblingIds: ["old-docs"],
        ancestorPath: ["Root", "任意本地化标题", "Development"]
      },
      {
        nativeId: "new-docs",
        title: "Docs Copy",
        parentId: "folder-reading",
        siblingIds: ["new-docs", "ordered-first"],
        ancestorPath: ["Root", "Reading"]
      }
    ]);
    expect(review.groups[1]).toMatchObject({ recommendedKeeperId: "ordered-second" });

    const revised = await module.chooseKeeper(review.groups[0]!.groupId, "new-docs");
    expect(revised.groups[0]).toMatchObject({ keeperId: "new-docs", status: "included" });
    await expect(module.chooseKeeper(review.groups[0]!.groupId, "not-a-member")).rejects.toThrow("duplicate-review-keeper-invalid");

    const excluded = await module.exclude(review.groups[1]!.groupId);
    expect(excluded.groups[1]).toMatchObject({ status: "excluded", result: { status: "excluded", code: "user-excluded" } });

    const confirmed = await module.confirm();
    expect(confirmed.confirmation).toMatchObject({
      confirmed: true,
      deletionCount: 1,
      deleteBookmarkIds: ["old-docs"],
      deleteBookmarks: [{ nativeId: "old-docs", title: "Docs", parentId: "cat-development" }]
    });
    expect(confirmed.selection.deleteBookmarkIds).toEqual(["old-docs"]);
  });

  it("requires an explicit keeper choice before confirmation", async () => {
    const module = createModule(tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://keeper-required.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://keeper-required.example/path#delete", "folder-reading", 2)
      ]
    }));
    const review = await module.generate();

    const blocked = await module.confirm();

    expect(review.groups[0]).toMatchObject({ recommendedKeeperId: "keep" });
    expect(blocked.confirmation).toBeUndefined();
    expect(blocked.selection).toMatchObject({ deletionCount: 0, deleteBookmarkIds: [] });
    expect(blocked.groups[0]).toMatchObject({
      status: "included",
      result: { status: "keeper-required", code: "duplicate-review-keeper-required" }
    });
  });

  it("invalidates a prior confirmation when the keeper choice changes", async () => {
    const dispatch = vi.fn(completedDispatcher(tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://reconfirm.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://reconfirm.example/path#delete", "folder-reading", 2)
      ]
    })).dispatch);
    const module = createModule(tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://reconfirm.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://reconfirm.example/path#delete", "folder-reading", 2)
      ]
    }), { dispatch });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, "keep");
    await module.confirm();

    const changed = await module.chooseKeeper(review.groups[0]!.groupId, "delete");
    const rejected = await module.apply();

    expect(changed.confirmation).toBeUndefined();
    expect(rejected.status).toBe("rejected");
    expect(rejected.review.lastApply).toEqual({ status: "rejected", code: "duplicate-review-confirmation-required" });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("requires explicit confirmation before dispatching one ordered delete-bookmarks operation", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://dup.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://dup.example/path#delete", "folder-reading", 2)
      ]
    });
    const dispatch = vi.fn(async (operation: Parameters<DuplicateReviewDispatcher["dispatch"]>[0]): Promise<WriteThroughOutcome> => ({
      status: "completed",
      report: {
        operation: operation.type,
        items: operation.bookmarkIds.map((bookmarkId, inputIndex) => ({
          inputIndex,
          status: "applied" as const,
          code: "bookmark-deleted" as const,
          nativeId: bookmarkId
        }))
      },
      snapshot
    })) satisfies DuplicateReviewDispatcher["dispatch"];
    const module = createModule(snapshot, { dispatch });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, "keep");

    const unconfirmed = await module.apply();
    expect(unconfirmed.status).toBe("rejected");
    expect(dispatch).not.toHaveBeenCalled();

    await module.confirm();
    const applied = await module.apply();

    expect(dispatch).toHaveBeenCalledWith({ type: "delete-bookmarks", bookmarkIds: ["delete"] });
    expect(applied.status).toBe("applied");
    expect(applied.report).toMatchObject({
      operation: "duplicate-review",
      deletionCount: 1,
      groups: [{ status: "settled", keeperId: "keep", deleteBookmarkIds: ["delete"] }]
    });
    expect(applied.review.confirmation).toBeUndefined();
  });

  it("reconciles stale title, URL, parent, and sibling basis against a fresh snapshot before deleting", async () => {
    const workspace = mutableWorkspace(tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://stale.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://stale.example/path#delete", "folder-reading", 2)
      ]
    }));
    const dispatch = vi.fn(async (): Promise<WriteThroughOutcome> => {
      throw new Error("stale review must not dispatch");
    }) satisfies DuplicateReviewDispatcher["dispatch"];
    const module = createModule(workspace, { dispatch });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, "keep");
    await module.confirm();
    workspace.current = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://stale.example/path#keep", "cat-development", 1),
        bookmark("delete", "Changed title", "https://stale.example/path#delete", "folder-reading", 2)
      ]
    });

    const applied = await module.apply();

    expect(dispatch).not.toHaveBeenCalled();
    expect(applied.status).toBe("rejected");
    expect(applied.review.groups[0]).toMatchObject({
      status: "stale",
      staleMemberIds: ["delete"],
      result: { status: "stale", code: "duplicate-review-member-stale" }
    });
  });

  it("marks indeterminate duplicate deletes outcome-unknown and does not retry from the same review", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://unknown.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://unknown.example/path#delete", "folder-reading", 2)
      ]
    });
    const dispatch = vi.fn(async (): Promise<WriteThroughOutcome> => ({
      status: "indeterminate",
      code: "recovery-checkpoint-unavailable",
      report: {
        operation: "delete-bookmarks",
        items: [{ inputIndex: 0, status: "indeterminate", code: "native-outcome-unknown", nativeId: "delete", diagnostic: "unknown" }]
      },
      snapshot
    }));
    const module = createModule(snapshot, { dispatch });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, "keep");
    await module.confirm();

    const first = await module.apply();
    const second = await module.apply();

    expect(first.status).toBe("indeterminate");
    expect(first.review.groups[0]).toMatchObject({ status: "outcome-unknown" });
    expect(second.status).toBe("rejected");
    expect(second.review.lastApply).toEqual({ status: "rejected", code: "duplicate-review-confirmation-required" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it("keeps potential duplicate facts read-only until explicit apply", async () => {
    const snapshot = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://readonly.example/path#keep", "cat-development", 1),
        bookmark("delete", "Delete", "https://readonly.example/path#delete", "folder-reading", 2)
      ]
    });
    const dispatch = vi.fn(async (): Promise<WriteThroughOutcome> => {
      throw new Error("read-only review steps must not dispatch");
    });
    const module = createModule(snapshot, { dispatch });

    const generated = await module.generate();
    const reconciled = await module.reconcile();
    module.dispose();

    expect(generated.groups).toHaveLength(1);
    expect(reconciled.groups).toHaveLength(1);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("installs a known fresh partial snapshot and does not retry from the same review", async () => {
    const initial = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://partial.example/path#keep", "cat-development", 1),
        bookmark("delete-a", "Delete A", "https://partial.example/path#a", "folder-reading", 2),
        bookmark("delete-b", "Delete B", "https://partial.example/path#b", "folder-reading", 3)
      ]
    });
    const refreshed = tree({
      bookmarks: [
        bookmark("keep", "Keep", "https://partial.example/path#keep", "cat-development", 1),
        bookmark("delete-b", "Delete B", "https://partial.example/path#b", "folder-reading", 3)
      ]
    });
    const installed: PlatformTreeProjection[] = [];
    const workspace: DuplicateReviewWorkspace = {
      readSnapshot: async () => initial,
      installSnapshot: async (snapshot) => { installed.push(snapshot); }
    };
    const dispatch = vi.fn(async (): Promise<WriteThroughOutcome> => ({
      status: "partial",
      report: {
        operation: "delete-bookmarks",
        items: [
          { inputIndex: 0, status: "applied", code: "bookmark-deleted", nativeId: "delete-a" },
          { inputIndex: 1, status: "failed", code: "native-remove-failed", nativeId: "delete-b", diagnostic: "denied" }
        ]
      },
      snapshot: refreshed
    }));
    const module = createModule(workspace, { dispatch });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, "keep");
    await module.confirm();

    const first = await module.apply();
    const second = await module.apply();

    expect(dispatch).toHaveBeenCalledWith({ type: "delete-bookmarks", bookmarkIds: ["delete-a", "delete-b"] });
    expect(installed).toEqual([refreshed]);
    expect(first.status).toBe("partial");
    expect(first.report).toMatchObject({ deletionCount: 2, groups: [{ status: "failed", deleteBookmarkIds: ["delete-a", "delete-b"] }] });
    expect(second.status).toBe("rejected");
    expect(second.review.lastApply).toEqual({ status: "rejected", code: "duplicate-review-confirmation-required" });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
  it("uses the recovery-backed delete dispatcher and performs zero native deletes when backup is unavailable", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const other = fixture.tree[0]?.children?.find((node) => node.id === "2");
    if (!other) throw new Error("Chromium fixture Other root is missing");
    other.children = [
      {
        id: "duplicate-copy",
        parentId: "2",
        title: "Intentional copy",
        url: "https://www.typescriptlang.org/docs/#copy"
      }
    ];
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const store = new InMemoryRecoveryRecordStore();
    const repository = createRecoveryRepository({ store, now: () => 1_000 });
    const dispatcher = createBookmarkOperationDispatcher({
      adapter,
      projectTree: (tree: BookmarkNode[]) => adaptChromiumBookmarkTree(tree as ChromiumBookmarkNode[]),
      recovery: { repository, nextId: () => "duplicate-review-recovery" }
    });
    const module = createDuplicateReviewModule({
      workspace: {
        readSnapshot: async () => adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
      },
      dispatcher: { dispatch: (operation) => dispatcher.dispatch(operation) },
      nextToken: () => "recovery"
    });
    const review = await module.generate();
    await module.chooseKeeper(review.groups[0]!.groupId, review.groups[0]!.recommendedKeeperId);
    await module.confirm();
    store.failNext("put", new Error("backup unavailable"));

    const applied = await module.apply();

    expect(applied.status).toBe("rejected");
    expect(applied.review.lastApply).toEqual({ status: "rejected", code: "backup-unavailable" });
    expect(adapter.calls.some((call) => call.operation === "remove")).toBe(false);
  });
});

function createModule(
  input: PlatformTreeProjection | DuplicateReviewWorkspace,
  dispatcher: DuplicateReviewDispatcher = completedDispatcher(input)
) {
  const workspace = "readSnapshot" in input ? input : { readSnapshot: async () => input };
  return createDuplicateReviewModule({ workspace, dispatcher, nextToken: () => "token" });
}

function completedDispatcher(input: PlatformTreeProjection | DuplicateReviewWorkspace): DuplicateReviewDispatcher {
  return {
    async dispatch(operation) {
      const snapshot = "readSnapshot" in input ? await input.readSnapshot() : input;
      return {
        status: "completed",
        report: {
          operation: operation.type,
          items: operation.bookmarkIds.map((bookmarkId, inputIndex) => ({
            inputIndex,
            status: "applied" as const,
            code: "bookmark-deleted" as const,
            nativeId: bookmarkId
          }))
        },
        snapshot
      };
    }
  };
}

function mutableWorkspace(current: PlatformTreeProjection): DuplicateReviewWorkspace & { current: PlatformTreeProjection } {
  return {
    current,
    async readSnapshot() { return this.current; }
  };
}

function tree(input: Readonly<{
  bookmarks?: readonly SemanticBookmarkNode[];
}> = {}): PlatformTreeProjection {
  const inputBookmarks = input.bookmarks ?? [];
  const development = folder("cat-development", "Development", inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === "cat-development"));
  const design = folder("cat-design", "Design", inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === "cat-design"));
  const reading = folder("folder-reading", "Reading", inputBookmarks.filter((bookmarkNode) => bookmarkNode.parentId === "folder-reading"));
  const home = folder(HOME_ID, "任意本地化标题", [development, design], { rootRole: "category-home" });
  const root = folder(ROOT_ID, "Root", [home, reading], { rootRole: "root", parentId: undefined });
  return {
    roots: [root],
    categoryHomeIdentity: {
      status: "supported",
      rootId: ROOT_ID,
      expectedCategoryHomeId: HOME_ID,
      categoryHomeRole: "category-home"
    }
  };
}

function folder(
  id: string,
  title: string,
  children: readonly SemanticBookmarkNode[] = [],
  overrides: Partial<SemanticBookmarkNode> = {}
): SemanticBookmarkNode {
  const parentId = overrides.parentId ?? (id === ROOT_ID ? undefined : id.startsWith("cat-") ? HOME_ID : ROOT_ID);
  return {
    id,
    ...(parentId === undefined ? {} : { parentId }),
    title,
    kind: "folder",
    children: children.map((child, index) => ({ ...child, parentId: id, index })),
    ...overrides
  };
}

function bookmark(id: string, title: string, url: string, parentId: string, dateAdded?: number): SemanticBookmarkNode {
  return {
    id,
    parentId,
    title,
    url,
    kind: "bookmark",
    children: [],
    ...(dateAdded === undefined ? {} : { dateAdded })
  };
}
