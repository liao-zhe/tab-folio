import {
  createOriginatingPageContextPayload,
  type OriginatingPageContextRepository,
  type OriginatingPageSessionStorageArea,
  type OriginatingPageTabSnapshot
} from "./originatingPageContext";

export const ORIGINATING_PAGE_WORKSPACE_WINDOW_STORAGE_KEY = "tabfolio.originatingPageWorkspaceWindow";
export const ORIGINATING_PAGE_WORKSPACE_WINDOW_SCHEMA_VERSION = 1;

export type OriginatingPageBrowserEvent<TArgs extends unknown[]> = Readonly<{
  addListener(listener: (...args: TArgs) => void): void;
  removeListener(listener: (...args: TArgs) => void): void;
}>;

export type OriginatingPageActionRuntime = Readonly<{
  getURL(path: string): string;
}>;

export type OriginatingPageActionWindows = Readonly<{
  create(input: Readonly<{ url: string; type: "popup"; focused: true }>): Promise<Readonly<{ id?: number }>>;
  get(windowId: number): Promise<Readonly<{ id?: number; type?: string }>>;
  update(windowId: number, input: Readonly<{ focused: true }>): Promise<unknown>;
  onRemoved?: OriginatingPageBrowserEvent<[number]>;
}>;

export type OriginatingPageActionTabs = Readonly<{
  get(tabId: number): Promise<OriginatingPageTabSnapshot>;
  onUpdated?: OriginatingPageBrowserEvent<[number, Readonly<{ url?: string }>, OriginatingPageTabSnapshot]>;
  onRemoved?: OriginatingPageBrowserEvent<[number]>;
  onReplaced?: OriginatingPageBrowserEvent<[number, number]>;
}>;

export type OriginatingPageActionApi = Readonly<{
  onClicked: OriginatingPageBrowserEvent<[OriginatingPageTabSnapshot]>;
}>;

export type OriginatingPageWorkspaceWindowRepository = Readonly<{
  read(): Promise<number | undefined>;
  write(windowId: number): Promise<void>;
  clear(): Promise<void>;
}>;

export type OriginatingPageActionController = Readonly<{
  dispose(): void;
}>;

export function createSessionOriginatingPageWorkspaceWindowRepository(
  storage: OriginatingPageSessionStorageArea
): OriginatingPageWorkspaceWindowRepository {
  return {
    async read() {
      let values: Record<string, unknown>;
      try {
        values = await storage.get(ORIGINATING_PAGE_WORKSPACE_WINDOW_STORAGE_KEY);
      } catch {
        return undefined;
      }
      return decodeStoredWorkspaceWindowId(values[ORIGINATING_PAGE_WORKSPACE_WINDOW_STORAGE_KEY]);
    },
    async write(windowId) {
      await storage.set({
        [ORIGINATING_PAGE_WORKSPACE_WINDOW_STORAGE_KEY]: {
          schemaVersion: ORIGINATING_PAGE_WORKSPACE_WINDOW_SCHEMA_VERSION,
          windowId
        }
      });
    },
    async clear() {
      await storage.remove(ORIGINATING_PAGE_WORKSPACE_WINDOW_STORAGE_KEY);
    }
  };
}

export function createMemoryOriginatingPageWorkspaceWindowRepository(
  initial?: number
): OriginatingPageWorkspaceWindowRepository & Readonly<{ current(): number | undefined }> {
  let current = initial;
  return {
    async read() {
      return current;
    },
    async write(windowId) {
      current = windowId;
    },
    async clear() {
      current = undefined;
    },
    current: () => current
  };
}

export function installOriginatingPageActionController(input: Readonly<{
  action: OriginatingPageActionApi;
  runtime: OriginatingPageActionRuntime;
  tabs: OriginatingPageActionTabs;
  windows: OriginatingPageActionWindows;
  repository: OriginatingPageContextRepository;
  workspaceWindowRepository?: OriginatingPageWorkspaceWindowRepository;
  nextContextId?: () => string;
  onContextChanged?: () => void;
}>): OriginatingPageActionController {
  const nextContextId = input.nextContextId ?? randomId;
  const workspaceWindowRepository = input.workspaceWindowRepository
    ?? createMemoryOriginatingPageWorkspaceWindowRepository();
  let generation = 0;
  let workspaceWindowId: number | undefined;
  let disposed = false;
  let actionQueue: Promise<void> = Promise.resolve();

  const notifyContextChanged = () => {
    try {
      input.onContextChanged?.();
    } catch {
      // Invalidation hints are best-effort and cannot poison action handling.
    }
  };

  const readKnownWorkspaceWindowId = async () => workspaceWindowId ?? await workspaceWindowRepository.read();

  const rememberWorkspaceWindowId = async (windowId: number | undefined) => {
    workspaceWindowId = windowId;
    try {
      if (windowId === undefined) await workspaceWindowRepository.clear();
      else await workspaceWindowRepository.write(windowId);
    } catch {
      // A lost stored window id only affects restart focusing; the current click still opens/focuses below.
    }
  };

  const openOrFocusWorkspace = async () => {
    const knownWindowId = await readKnownWorkspaceWindowId();
    if (knownWindowId !== undefined) {
      try {
        await input.windows.update(knownWindowId, { focused: true });
        workspaceWindowId = knownWindowId;
        return;
      } catch {
        await rememberWorkspaceWindowId(undefined);
      }
    }
    const created = await input.windows.create({
      url: input.runtime.getURL("floating.html"),
      type: "popup",
      focused: true
    });
    await rememberWorkspaceWindowId(Number.isInteger(created.id) ? created.id : undefined);
  };

  const onClicked = (tab: OriginatingPageTabSnapshot) => {
    actionQueue = actionQueue.catch(() => undefined).then(async () => {
      if (disposed) return;
      generation += 1;
      const payload = await createActionClickContextPayload({
        tab,
        windows: input.windows,
        contextId: nextContextId(),
        generation
      });
      try {
        if (payload === undefined) await input.repository.clear();
        else await input.repository.write(payload);
      } catch {
        try {
          await input.repository.clear();
        } catch {
          // If context storage is unavailable, the Workspace will read Save as disabled.
        }
      }
      notifyContextChanged();
      await openOrFocusWorkspace();
    });
    void actionQueue.catch(() => undefined);
  };

  const clearIfCurrentTab = (tabId: number) => {
    void (async () => {
      try {
        const stored = await input.repository.read();
        if (stored.status === "available" && stored.payload.tabId === tabId) {
          await input.repository.clear();
          notifyContextChanged();
        }
      } catch {
        notifyContextChanged();
      }
    })();
  };

  const onTabUpdated = (tabId: number, changeInfo: Readonly<{ url?: string }>) => {
    if (changeInfo.url !== undefined) clearIfCurrentTab(tabId);
  };
  const onTabRemoved = (tabId: number) => clearIfCurrentTab(tabId);
  const onTabReplaced = (_addedTabId: number, removedTabId: number) => clearIfCurrentTab(removedTabId);
  const onWindowRemoved = (windowId: number) => {
    void (async () => {
      const knownWindowId = await readKnownWorkspaceWindowId();
      if (knownWindowId !== windowId) return;
      await rememberWorkspaceWindowId(undefined);
      try {
        await input.repository.clear();
      } catch {
        // A failing clear is observed as Save disabled by later validation.
      }
      notifyContextChanged();
    })();
  };

  input.action.onClicked.addListener(onClicked);
  input.tabs.onUpdated?.addListener(onTabUpdated);
  input.tabs.onRemoved?.addListener(onTabRemoved);
  input.tabs.onReplaced?.addListener(onTabReplaced);
  input.windows.onRemoved?.addListener(onWindowRemoved);

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      input.action.onClicked.removeListener(onClicked);
      input.tabs.onUpdated?.removeListener(onTabUpdated);
      input.tabs.onRemoved?.removeListener(onTabRemoved);
      input.tabs.onReplaced?.removeListener(onTabReplaced);
      input.windows.onRemoved?.removeListener(onWindowRemoved);
    }
  };
}

async function createActionClickContextPayload(input: Readonly<{
  tab: OriginatingPageTabSnapshot;
  windows: OriginatingPageActionWindows;
  contextId: string;
  generation: number;
}>): Promise<ReturnType<typeof createOriginatingPageContextPayload>> {
  const payload = createOriginatingPageContextPayload(input);
  if (payload === undefined) return undefined;
  let sourceWindow: Readonly<{ id?: number; type?: string }>;
  try {
    sourceWindow = await input.windows.get(payload.windowId);
  } catch {
    return undefined;
  }
  return sourceWindow.id === payload.windowId && sourceWindow.type === "normal"
    ? payload
    : undefined;
}

function decodeStoredWorkspaceWindowId(input: unknown): number | undefined {
  if (!isRecord(input) || !hasExactKeys(input, ["schemaVersion", "windowId"])) return undefined;
  return input.schemaVersion === ORIGINATING_PAGE_WORKSPACE_WINDOW_SCHEMA_VERSION
    && typeof input.windowId === "number"
    && Number.isInteger(input.windowId)
    ? input.windowId
    : undefined;
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input);
}

function hasExactKeys(input: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(input).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function randomId(): string {
  return globalThis.crypto.randomUUID();
}
