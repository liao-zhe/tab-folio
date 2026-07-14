import { describe, expect, it, vi } from "vitest";
import {
  createMemoryOriginatingPageContextRepository,
  type OriginatingPageContextRepository,
  readOriginatingPageContextView,
  resolveOriginatingPageSaveOperation
} from "../../../src/background/originatingPageContext";
import {
  createMemoryOriginatingPageWorkspaceWindowRepository,
  installOriginatingPageActionController
} from "../../../src/background/originatingPageActionController";

describe("Originating Page Context", () => {
  it("captures explicit HTTP(S) action clicks and reuses one extension workspace window", async () => {
    const repository = createMemoryOriginatingPageContextRepository();
    const action = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const windows = createWindows();
    installOriginatingPageActionController({
      action: { onClicked: action },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs: createTabs(),
      windows,
      repository,
      nextContextId: sequentialIds("context")
    });

    action.emit({ id: 1, windowId: 10, url: "https://example.com/a", title: "Example A" });
    await flushAsync();
    action.emit({ id: 2, windowId: 11, url: "https://developer.mozilla.org/", title: "MDN" });
    await flushAsync();

    expect(repository.records()).toEqual([
      { contextId: "context-1", generation: 1, tabId: 1, windowId: 10, url: "https://example.com/a" },
      { contextId: "context-2", generation: 2, tabId: 2, windowId: 11, url: "https://developer.mozilla.org/" }
    ]);
    expect(windows.created).toEqual([{ url: "chrome-extension://tabfolio/floating.html", type: "popup", focused: true }]);
    expect(windows.updated).toEqual([{ windowId: 100, input: { focused: true } }]);
  });

  it("clears the source for unsupported pages while still opening bookmark management", async () => {
    const repository = createMemoryOriginatingPageContextRepository({
      contextId: "previous",
      generation: 1,
      tabId: 1,
      windowId: 10,
      url: "https://example.com/"
    });
    const action = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const windows = createWindows();
    installOriginatingPageActionController({
      action: { onClicked: action },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs: createTabs(),
      windows,
      repository,
      nextContextId: sequentialIds("context")
    });

    action.emit({ id: 3, windowId: 10, url: "file:///notes.html", title: "Notes" });
    await flushAsync();

    await expect(repository.read()).resolves.toEqual({ status: "missing" });
    expect(windows.created).toHaveLength(1);
  });


  it("rejects otherwise supported action clicks from non-normal source windows", async () => {
    const repository = createMemoryOriginatingPageContextRepository({
      contextId: "previous",
      generation: 1,
      tabId: 1,
      windowId: 10,
      url: "https://example.com/"
    });
    const action = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const windows = createWindows({ sourceWindowType: "popup" });
    installOriginatingPageActionController({
      action: { onClicked: action },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs: createTabs(),
      windows,
      repository,
      nextContextId: sequentialIds("context")
    });

    action.emit({ id: 4, windowId: 44, url: "https://example.com/page", title: "Example" });
    await flushAsync();

    await expect(repository.read()).resolves.toEqual({ status: "missing" });
    expect(windows.created).toHaveLength(1);
  });
  it("invalidates the captured context on navigation, tab removal, replacement, and workspace close", async () => {
    const repository = createMemoryOriginatingPageContextRepository();
    const action = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const tabs = createTabs();
    const windows = createWindows();
    installOriginatingPageActionController({
      action: { onClicked: action },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs,
      windows,
      repository,
      nextContextId: sequentialIds("context")
    });

    action.emit({ id: 7, windowId: 70, url: "https://example.com/", title: "Example" });
    await flushAsync();
    tabs.onUpdated.emit(7, { url: "https://example.com/changed" }, {});
    await flushAsync();
    await expect(repository.read()).resolves.toEqual({ status: "missing" });

    action.emit({ id: 8, windowId: 70, url: "https://example.org/", title: "Example" });
    await flushAsync();
    tabs.onRemoved.emit(8);
    await flushAsync();
    await expect(repository.read()).resolves.toEqual({ status: "missing" });

    action.emit({ id: 9, windowId: 70, url: "https://example.net/", title: "Example" });
    await flushAsync();
    tabs.onReplaced.emit(99, 9);
    await flushAsync();
    await expect(repository.read()).resolves.toEqual({ status: "missing" });

    action.emit({ id: 10, windowId: 70, url: "https://example.edu/", title: "Example" });
    await flushAsync();
    windows.onRemoved.emit(100);
    await flushAsync();
    await expect(repository.read()).resolves.toEqual({ status: "missing" });
  });

  it("revalidates the exact tab URL before producing an immutable save intent", async () => {
    const repository = createMemoryOriginatingPageContextRepository({
      contextId: "context-1",
      generation: 1,
      tabId: 5,
      windowId: 50,
      url: "https://example.com/article"
    });
    const tabs = createTabs({
      5: { id: 5, windowId: 50, url: "https://example.com/article", title: "Current Browser Title" }
    });

    await expect(readOriginatingPageContextView({ repository, tabs })).resolves.toEqual({
      status: "available",
      contextId: "context-1",
      title: "Current Browser Title",
      domain: "example.com"
    });
    await expect(resolveOriginatingPageSaveOperation({
      repository,
      tabs,
      command: {
        type: "save-originating-page",
        contextId: "context-1",
        destination: { type: "category-folder", folderId: "category-1" }
      }
    })).resolves.toEqual({
      ok: true,
      operation: {
        type: "save-bookmark",
        title: "Current Browser Title",
        url: "https://example.com/article",
        destination: { type: "category-folder", folderId: "category-1" }
      }
    });

    tabs.records[5] = { id: 5, windowId: 50, url: "https://example.com/changed", title: "Changed" };
    await expect(resolveOriginatingPageSaveOperation({
      repository,
      tabs,
      command: {
        type: "save-originating-page",
        contextId: "context-1",
        destination: { type: "category-folder", folderId: "category-1" }
      }
    })).resolves.toEqual({ ok: false, code: "source-tab-changed" });
  });
  it("focuses the stored singleton workspace window after a service-worker restart", async () => {
    const workspaceWindowRepository = createMemoryOriginatingPageWorkspaceWindowRepository();
    const repository = createMemoryOriginatingPageContextRepository();
    const firstAction = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const secondAction = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const windows = createWindows();
    const firstController = installOriginatingPageActionController({
      action: { onClicked: firstAction },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs: createTabs(),
      windows,
      repository,
      workspaceWindowRepository,
      nextContextId: sequentialIds("context")
    });

    firstAction.emit({ id: 1, windowId: 10, url: "https://example.com/a", title: "Example A" });
    await flushAsync();
    firstController.dispose();
    installOriginatingPageActionController({
      action: { onClicked: secondAction },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs: createTabs(),
      windows,
      repository,
      workspaceWindowRepository,
      nextContextId: sequentialIds("context")
    });

    secondAction.emit({ id: 2, windowId: 20, url: "https://example.org/b", title: "Example B" });
    await flushAsync();

    expect(workspaceWindowRepository.current()).toBe(100);
    expect(windows.created).toEqual([{ url: "chrome-extension://tabfolio/floating.html", type: "popup", focused: true }]);
    expect(windows.updated).toEqual([{ windowId: 100, input: { focused: true } }]);
  });

  it("publishes context invalidation hints for rebinds and clears while ignoring ordinary tab switches", async () => {
    const repository = createMemoryOriginatingPageContextRepository();
    const action = new MemoryEvent<[Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ;
    const tabs = createTabs();
    const windows = createWindows();
    const onContextChanged = vi.fn();
    installOriginatingPageActionController({
      action: { onClicked: action },
      runtime: { getURL: (path) => `chrome-extension://tabfolio/${path}` },
      tabs,
      windows,
      repository,
      nextContextId: sequentialIds("context"),
      onContextChanged
    });

    action.emit({ id: 7, windowId: 70, url: "https://example.com/", title: "Example" });
    await flushAsync();
    tabs.onUpdated.emit(999, { url: "https://other.example/" }, {});
    await flushAsync();
    await expect(repository.read()).resolves.toEqual({
      status: "available",
      payload: { contextId: "context-1", generation: 1, tabId: 7, windowId: 70, url: "https://example.com/" }
    });

    action.emit({ id: 8, windowId: 71, url: "https://example.org/", title: "Example Org" });
    await flushAsync();
    tabs.onUpdated.emit(8, { url: "https://example.org/changed" }, {});
    await flushAsync();

    expect(onContextChanged).toHaveBeenCalledTimes(3);
    await expect(repository.read()).resolves.toEqual({ status: "missing" });
  });

  it("disables Save for missing, corrupt, incompatible, unavailable, and activeTab-lost context storage", async () => {
    const tabs = createTabs({
      5: { id: 5, windowId: 50, title: "Hidden URL" }
    });
    const activeTabLost = createMemoryOriginatingPageContextRepository({
      contextId: "context-1",
      generation: 1,
      tabId: 5,
      windowId: 50,
      url: "https://example.com/article"
    });

    await expect(readOriginatingPageContextView({ repository: activeTabLost, tabs })).resolves.toEqual({
      status: "unavailable",
      code: "active-tab-grant-lost"
    });
    await expect(activeTabLost.read()).resolves.toEqual({ status: "missing" });

    await expect(readOriginatingPageContextView({
      repository: repositoryReadResult({ status: "missing" }),
      tabs
    })).resolves.toEqual({ status: "unavailable", code: "source-context-required" });
    await expect(readOriginatingPageContextView({
      repository: repositoryReadResult({ status: "corrupt" }),
      tabs
    })).resolves.toEqual({ status: "unavailable", code: "source-context-required" });
    await expect(readOriginatingPageContextView({
      repository: repositoryReadResult({ status: "incompatible" }),
      tabs
    })).resolves.toEqual({ status: "unavailable", code: "source-context-required" });
    await expect(readOriginatingPageContextView({
      repository: repositoryReadResult({ status: "unavailable" }),
      tabs
    })).resolves.toEqual({ status: "unavailable", code: "context-storage-unavailable" });
  });
});

function repositoryReadResult(
  result: Awaited<ReturnType<OriginatingPageContextRepository["read"]>>
): OriginatingPageContextRepository {
  return {
    async read() {
      return result;
    },
    async write() {
      throw new Error("Unexpected context write");
    },
    async clear() {
      // Corrupt or incompatible context may be cleared best-effort by validation.
    }
  };
}
function sequentialIds(prefix: string): () => string {
  let next = 0;
  return () => `${prefix}-${++next}`;
}

async function flushAsync(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createTabs(initial: Record<number, Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>> = {}) {
  const records = { ...initial };
  return {
    records,
    onUpdated: new MemoryEvent<[number, Readonly<{ url?: string }>, Readonly<{ id?: number; windowId?: number; url?: string; title?: string }>]>() ,
    onRemoved: new MemoryEvent<[number]>(),
    onReplaced: new MemoryEvent<[number, number]>(),
    async get(tabId: number) {
      const tab = records[tabId];
      if (!tab) throw new Error("missing tab");
      return tab;
    }
  };
}

function createWindows(input: Readonly<{ sourceWindowType?: string }> = {}) {
  const created: Readonly<{ url: string; type: "popup"; focused: true }>[] = [];
  const updated: Readonly<{ windowId: number; input: Readonly<{ focused: true }> }>[] = [];
  return {
    created,
    updated,
    onRemoved: new MemoryEvent<[number]>(),
    async create(input: Readonly<{ url: string; type: "popup"; focused: true }>) {
      created.push(input);
      return { id: 100 };
    },
    async get(windowId: number) {
      return { id: windowId, type: input.sourceWindowType ?? "normal" };
    },
    async update(windowId: number, input: Readonly<{ focused: true }>) {
      updated.push({ windowId, input });
      return { id: windowId };
    }
  };
}

class MemoryEvent<TArgs extends unknown[]> {
  private readonly listeners = new Set<(...args: TArgs) => void>();

  addListener(listener: (...args: TArgs) => void): void {
    this.listeners.add(listener);
  }

  removeListener(listener: (...args: TArgs) => void): void {
    this.listeners.delete(listener);
  }

  emit(...args: TArgs): void {
    [...this.listeners].forEach((listener) => listener(...args));
  }
}
