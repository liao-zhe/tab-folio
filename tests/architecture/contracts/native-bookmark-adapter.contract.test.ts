import { describe, expect, it } from "vitest";
import { buildNativeCategoryModel } from "../../../src/bookmarks/nativeCategoryModel";
import {
  adaptChromiumBookmarkTree,
  type ChromiumBookmarkNode
} from "../../../src/bookmarks/platformBookmarkAdapters";
import {
  createChromiumBookmarkTreeFixture,
  createChromiumLegacyBookmarkTreeFixture
} from "../fixtures/bookmark-trees";
import { createFirefoxBookmarkTreeFixture } from "../fixtures/bookmark-trees";
import { createSequentialIds } from "../support/deterministic-values";
import { InMemoryNativeBookmarkAdapter } from "../support/in-memory-native-bookmark-adapter";

describe("In-memory Native Bookmark Adapter", () => {
  it("records a failed native call before mutation and uses injected ids on retry", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree, {
      ids: createSequentialIds("controlled-", 41)
    });
    const before = adapter.snapshot();
    adapter.failNext("create", new Error("native create failed"));

    await expect(adapter.create({ parentId: fixture.categoryHomeId!, title: "Design" })).rejects.toThrow(
      "native create failed"
    );
    expect(adapter.snapshot()).toEqual(before);

    await expect(adapter.create({ parentId: fixture.categoryHomeId!, title: "Design" })).resolves.toMatchObject({
      id: "controlled-41",
      parentId: fixture.categoryHomeId,
      title: "Design"
    });
    expect(adapter.calls).toEqual([
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Design" } },
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Design" } }
    ]);
  });

  it("updates, moves, and removes native nodes through the production interface", async () => {
    const fixture = createChromiumBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const folder = await adapter.create({ parentId: fixture.categoryHomeId!, title: "Design" });

    await adapter.update(folder.id, { title: "Design Library" });
    await adapter.move(fixture.readableBookmarkId, { parentId: folder.id, index: 0 });
    await adapter.remove("chromium-reference");
    const model = buildNativeCategoryModel(
      adaptChromiumBookmarkTree((await adapter.getTree()) as ChromiumBookmarkNode[])
    );

    expect(model.categories).toEqual(
      expect.arrayContaining([expect.objectContaining({ folderId: folder.id, label: "Design Library" })])
    );
    expect(model.items.find((item) => item.id === fixture.readableBookmarkId)).toMatchObject({
      parentId: folder.id,
      categoryId: folder.id
    });
    expect(adapter.calls.map((call) => call.operation)).toEqual(["create", "update", "move", "remove", "getTree"]);
  });

  it("replaces native trees and fails the selected call ordinal before mutation", async () => {
    const chromium = createChromiumBookmarkTreeFixture();
    const firefox = createFirefoxBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(chromium.tree);
    adapter.failAt(2, new Error("scripted second-call failure"));

    await adapter.getTree();
    await expect(adapter.update("chromium-development", { title: "Must not change" })).rejects.toThrow(
      "scripted second-call failure"
    );
    expect(adapter.snapshot()).toEqual(chromium.tree);

    adapter.replaceTree(firefox.tree);
    const replaced = await adapter.getTree();
    expect(replaced[0]?.id).toBe("root________");
    expect(adapter.calls.map((call) => call.operation)).toEqual(["getTree", "update", "getTree"]);
  });

  it("rejects creating or moving children under a Firefox separator", async () => {
    const fixture = createFirefoxBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree);
    const before = adapter.snapshot();

    await expect(adapter.create({ parentId: "firefox-separator", title: "Impossible child" })).rejects.toThrow(
      "Native parent is not a writable folder"
    );
    await expect(
      adapter.move(fixture.readableBookmarkId, { parentId: "firefox-separator" })
    ).rejects.toThrow("Native destination is not a writable folder");

    expect(adapter.snapshot()).toEqual(before);
    expect(adapter.calls.map((call) => call.operation)).toEqual(["create", "move"]);
  });

  it("rejects a controlled native id that already exists in the tree", async () => {
    const fixture = createChromiumLegacyBookmarkTreeFixture();
    const adapter = new InMemoryNativeBookmarkAdapter(fixture.tree, {
      ids: createSequentialIds("", 1)
    });
    const before = adapter.snapshot();

    await expect(adapter.create({ parentId: fixture.categoryHomeId!, title: "Duplicate id" })).rejects.toThrow(
      "Native id already exists: 1"
    );

    expect(adapter.snapshot()).toEqual(before);
    expect(adapter.calls).toEqual([
      { operation: "create", input: { parentId: fixture.categoryHomeId, title: "Duplicate id" } }
    ]);
  });
});
