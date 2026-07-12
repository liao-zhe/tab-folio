import type {
  NativeBookmarkCreateInput,
  NativeBookmarkMoveDestination,
  NativeBookmarkWriteApi
} from "../../../src/bookmarks/nativeBookmarkCommands";
import type { BookmarkNode } from "../../../src/shared/types";
import { createCallFaultControl } from "./call-fault-control";
import { createDeferred, type Deferred } from "./deferred";
import { createSequentialIds, type SequentialIds } from "./deterministic-values";

export type NativeBookmarkCall =
  | { operation: "getTree" }
  | { operation: "create"; input: NativeBookmarkCreateInput }
  | { operation: "update"; id: string; changes: { title?: string; url?: string } }
  | { operation: "move"; id: string; destination: NativeBookmarkMoveDestination }
  | { operation: "remove"; id: string };

export type NativeBookmarkCallHold = Readonly<{
  entered: Promise<void>;
  release(): void;
}>;

type PendingCallHold = {
  operation: NativeBookmarkCall["operation"];
  entered: Deferred<void>;
  released: Deferred<void>;
};

export class InMemoryNativeBookmarkAdapter implements NativeBookmarkWriteApi {
  readonly calls: NativeBookmarkCall[] = [];
  private tree: BookmarkNode[];
  private readonly ids: SequentialIds;
  private readonly faults = createCallFaultControl<NativeBookmarkCall>();
  private readonly holds: PendingCallHold[] = [];

  constructor(tree: BookmarkNode[], options: { ids?: SequentialIds } = {}) {
    this.tree = clone(tree);
    this.ids = options.ids ?? createSequentialIds("native-");
  }

  async getTree(): Promise<BookmarkNode[]> {
    await this.record({ operation: "getTree" });
    return clone(this.tree);
  }

  async create(input: NativeBookmarkCreateInput): Promise<BookmarkNode> {
    await this.record({ operation: "create", input: clone(input) });
    const parent = findNodeById(this.tree, input.parentId);
    if (!parent) throw new Error(`Native parent was not found: ${input.parentId}`);
    if (!isWritableFolder(parent)) throw new Error("Native parent is not a writable folder");

    const id = this.ids.next();
    if (findNodeById(this.tree, id)) throw new Error(`Native id already exists: ${id}`);
    const children = parent.children ?? (parent.children = []);
    const index = input.index === undefined ? children.length : Math.max(0, Math.min(input.index, children.length));
    const created: BookmarkNode = {
      id,
      parentId: parent.id,
      index,
      title: input.title,
      ...(input.url ? { url: input.url } : { children: [] })
    };
    children.splice(index, 0, created);
    reindex(children);
    return clone(created);
  }

  async update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode> {
    await this.record({ operation: "update", id, changes: clone(changes) });
    const node = findNodeById(this.tree, id);
    if (!node) throw new Error(`Native node was not found: ${id}`);
    if (changes.title !== undefined) node.title = changes.title;
    if (changes.url !== undefined) node.url = changes.url;
    return clone(node);
  }

  async move(id: string, destination: NativeBookmarkMoveDestination): Promise<BookmarkNode> {
    await this.record({ operation: "move", id, destination: clone(destination) });
    const source = findNodeLocation(this.tree, id);
    const destinationParent = findNodeById(this.tree, destination.parentId);
    if (!source?.parent) throw new Error(`Native movable node was not found: ${id}`);
    if (!destinationParent) {
      throw new Error(`Native destination was not found: ${destination.parentId}`);
    }
    if (!isWritableFolder(destinationParent)) throw new Error("Native destination is not a writable folder");
    if (destinationParent.id === id || findNodeById(source.node.children ?? [], destinationParent.id)) {
      throw new Error("Native node cannot be moved into itself");
    }

    source.siblings.splice(source.index, 1);
    reindex(source.siblings);
    const destinationChildren = destinationParent.children ?? (destinationParent.children = []);
    const index = destination.index === undefined
      ? destinationChildren.length
      : Math.max(0, Math.min(destination.index, destinationChildren.length));
    source.node.parentId = destinationParent.id;
    destinationChildren.splice(index, 0, source.node);
    reindex(destinationChildren);
    return clone(source.node);
  }

  async remove(id: string): Promise<void> {
    await this.record({ operation: "remove", id });
    const location = findNodeLocation(this.tree, id);
    if (!location?.parent) throw new Error(`Native removable node was not found: ${id}`);
    if ((location.node.children?.length ?? 0) > 0) throw new Error("Native folder is not empty");
    location.siblings.splice(location.index, 1);
    reindex(location.siblings);
  }

  snapshot(): BookmarkNode[] {
    return clone(this.tree);
  }

  replaceTree(tree: BookmarkNode[]): void {
    this.tree = clone(tree);
  }

  failNext(operation: NativeBookmarkCall["operation"], error: Error): void {
    this.faults.failNext(error, (call) => call.operation === operation);
  }

  failAt(ordinal: number, error: Error): void {
    this.faults.failAt(ordinal, error);
  }

  holdNext(operation: NativeBookmarkCall["operation"]): NativeBookmarkCallHold {
    const entered = createDeferred<void>();
    const released = createDeferred<void>();
    this.holds.push({ operation, entered, released });
    return {
      entered: entered.promise,
      release: () => released.resolve(undefined)
    };
  }

  private async record(call: NativeBookmarkCall): Promise<void> {
    this.calls.push(call);
    this.faults.beforeCall(call);
    const holdIndex = this.holds.findIndex((hold) => hold.operation === call.operation);
    if (holdIndex < 0) return;
    const [hold] = this.holds.splice(holdIndex, 1);
    hold.entered.resolve(undefined);
    await hold.released.promise;
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function findNodeById(nodes: BookmarkNode[], id: string): BookmarkNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const child = findNodeById(node.children ?? [], id);
    if (child) return child;
  }
  return undefined;
}

function findNodeLocation(
  nodes: BookmarkNode[],
  id: string,
  parent?: BookmarkNode
): { node: BookmarkNode; parent?: BookmarkNode; siblings: BookmarkNode[]; index: number } | undefined {
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node.id === id) return { node, parent, siblings: nodes, index };
    const child = findNodeLocation(node.children ?? [], id, node);
    if (child) return child;
  }
  return undefined;
}

function reindex(nodes: BookmarkNode[]) {
  nodes.forEach((node, index) => {
    node.index = index;
  });
}

function isWritableFolder(node: BookmarkNode): boolean {
  const platformType = (node as BookmarkNode & { type?: "bookmark" | "folder" | "separator" }).type;
  return !node.url && platformType !== "bookmark" && platformType !== "separator";
}
