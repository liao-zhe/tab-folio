import { describe, expect, it } from "vitest";
import {
  createChromiumNativeBookmarkAdapter,
  type ChromiumBookmarkChangeEvent,
  type ChromiumBookmarksDependency
} from "../../../src/background/chromiumNativeBookmarkAdapter";

describe("Production Native Bookmark Adapter seam", () => {
  it("implements native reads and writes through its injected Chromium dependency", async () => {
    const calls: string[] = [];
    const dependency = memoryBookmarksDependency(calls);
    const adapter = createChromiumNativeBookmarkAdapter(dependency);

    await expect(adapter.getTree()).resolves.toEqual([
      {
        id: "root",
        title: "",
        children: [{ id: "existing", parentId: "root", title: "Existing", url: "https://example.com" }]
      }
    ]);
    await expect(
      adapter.create({ parentId: "root", title: "Created", url: "https://created.example" })
    ).resolves.toMatchObject({ id: "created", parentId: "root", title: "Created" });
    await expect(adapter.update("existing", { title: "Updated" })).resolves.toMatchObject({
      id: "existing",
      title: "Updated"
    });
    await expect(adapter.move("existing", { parentId: "target", index: 2 })).resolves.toMatchObject({
      id: "existing",
      parentId: "target",
      index: 2
    });
    await adapter.remove("existing");

    expect(calls).toEqual([
      "getTree",
      "create:root:Created",
      "update:existing:Updated",
      "move:existing:target:2",
      "remove:existing"
    ]);
  });

  it("translates and unsubscribes Chromium change events through the adapter interface", () => {
    const dependency = memoryBookmarksDependency([]);
    const adapter = createChromiumNativeBookmarkAdapter(dependency);
    const reasons: string[] = [];
    const unsubscribe = adapter.subscribeToChanges((reason) => reasons.push(reason));

    dependency.onCreated.emit();
    dependency.onRemoved.emit();
    dependency.onChanged.emit();
    dependency.onMoved.emit();
    dependency.onChildrenReordered.emit();

    expect(reasons).toEqual([
      "created",
      "removed",
      "changed",
      "moved",
      "children-reordered"
    ]);

    unsubscribe();
    dependency.onCreated.emit();
    expect(reasons).toHaveLength(5);
  });
});

function memoryBookmarksDependency(calls: string[]) {
  const dependency: ChromiumBookmarksDependency & {
    onCreated: MemoryChangeEvent;
    onRemoved: MemoryChangeEvent;
    onChanged: MemoryChangeEvent;
    onMoved: MemoryChangeEvent;
    onChildrenReordered: MemoryChangeEvent;
  } = {
    async getTree() {
      calls.push("getTree");
      return [
        {
          id: "root",
          title: "",
          children: [
            {
              id: "existing",
              parentId: "root",
              title: "Existing",
              url: "https://example.com"
            }
          ]
        }
      ];
    },
    async create(input) {
      calls.push(`create:${input.parentId}:${input.title}`);
      return { id: "created", ...input };
    },
    async update(id, changes) {
      calls.push(`update:${id}:${changes.title ?? ""}`);
      return { id, title: changes.title ?? "", url: changes.url };
    },
    async move(id, destination) {
      calls.push(`move:${id}:${destination.parentId}:${destination.index ?? ""}`);
      return { id, title: "Moved", ...destination };
    },
    async remove(id) {
      calls.push(`remove:${id}`);
    },
    onCreated: memoryChangeEvent(),
    onRemoved: memoryChangeEvent(),
    onChanged: memoryChangeEvent(),
    onMoved: memoryChangeEvent(),
    onChildrenReordered: memoryChangeEvent()
  };
  return dependency;
}

type MemoryChangeEvent = ChromiumBookmarkChangeEvent & Readonly<{ emit(): void }>;

function memoryChangeEvent(): MemoryChangeEvent {
  const listeners = new Set<() => void>();
  return {
    addListener(listener) {
      listeners.add(listener);
    },
    removeListener(listener) {
      listeners.delete(listener);
    },
    emit() {
      for (const listener of listeners) listener();
    }
  };
}
