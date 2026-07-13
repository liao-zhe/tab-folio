import type { CanonicalTree } from "./canonicalTree";
import type {
  RestoreApplicationEffect,
  RestoreApplicationPlan,
  RestorePlanReference
} from "./bookmarkRestorePreview";
import type {
  RecoveryJsonValue,
  RecoveryRecordDraft
} from "../recovery/recoveryRepository";

export type BookmarkRestoreProtectedNativeEffect = Readonly<{
  id: string;
  kind: "create" | "update" | "move" | "remove";
}>;

type RecoveryReference =
  | Readonly<{ type: "native-id"; id: string }>
  | Readonly<{ type: "source-effect-output"; effectId: string }>;

type NodeFact = Readonly<{
  id: RecoveryReference;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: RecoveryReference;
  index?: number;
}>;

type ParentFact = Readonly<{
  id: RecoveryReference;
  childIds: readonly RecoveryReference[];
}>;

type InverseEffect = Readonly<Record<string, unknown>>;

type EvidenceWork = Readonly<{
  effect: RestoreApplicationEffect;
  tracked: RecoveryReference;
  beforeNode: NodeFact | null;
  beforeParents: readonly ParentFact[];
  afterParentReferences: readonly RecoveryReference[];
  inverse: InverseEffect;
}>;

type MutableNode = {
  id: RecoveryReference;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: RecoveryReference;
  index?: number;
};

export function createBookmarkRestoreRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: RestoreApplicationPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly BookmarkRestoreProtectedNativeEffect[];
}> {
  if (input.plan.effects.length === 0) {
    throw new Error("Restore Apply Recovery requires at least one native effect");
  }
  const effectIds = input.plan.effects.map((effect) => effect.id);
  if (new Set(effectIds).size !== effectIds.length) {
    throw new Error("Restore Apply Recovery requires unique effect ids");
  }

  const state = createPlanningState(input.canonical);
  const evidence: EvidenceWork[] = [];
  const createdEffectIds = new Set<string>();

  for (const effect of input.plan.effects) {
    validateReferences(effect, createdEffectIds);
    const work = planEffect(effect, state);
    evidence.push(work);
    if (effect.type === "create-node") createdEffectIds.add(effect.id);
  }

  const itemIdByEffectId = new Map(input.plan.effects.map((effect) => [
    effect.id,
    `restore-apply:${effect.id}`
  ]));
  const consumers = collectOutputConsumers(input.plan.effects, itemIdByEffectId);
  const restoreItems = [...evidence].reverse().map((work, inputIndex) => ({
    itemId: itemIdByEffectId.get(work.effect.id) as string,
    inputIndex,
    sourceEffectIds: [work.effect.id],
    dependsOnItemIds: consumers.get(work.effect.id) ?? [],
    before: {
      node: work.beforeNode,
      parents: work.beforeParents
    },
    after: {
      node: state.finalNodeFact(work.tracked),
      parents: work.afterParentReferences.map(state.finalParentFact)
    },
    applicationEffects: [work.inverse]
  }));
  const inverseEffects = [...evidence].reverse().map((work) => work.inverse);

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      undoOf: input.plan.sourceRecoveryId,
      preOperationFacts: recoveryJson({
        nodes: state.initialNodes(),
        parents: state.initialParents(),
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: state.finalNodes(),
        parents: state.finalParents()
      }),
      inversePlan: recoveryJson({ effects: inverseEffects }),
      effectIds
    },
    effects: input.plan.effects.map((effect) => ({
      id: effect.id,
      kind: nativeKind(effect)
    }))
  };
}

function planEffect(
  effect: RestoreApplicationEffect,
  state: ReturnType<typeof createPlanningState>
): EvidenceWork {
  if (effect.type === "create-node") {
    const parent = recoveryReference(effect.parent);
    state.requireFolder(parent);
    state.captureInitialParent(parent);
    const created = sourceOutput(effect.id);
    state.createNode(created, {
      kind: effect.kind,
      title: effect.title,
      ...(effect.url === undefined ? {} : { url: effect.url }),
      parentId: parent,
      ...(effect.index === undefined ? {} : { index: effect.index })
    });
    return {
      effect,
      tracked: created,
      beforeNode: null,
      beforeParents: [],
      afterParentReferences: [parent],
      inverse: {
        id: inverseId(effect.id),
        type: "remove-node",
        node: created
      }
    };
  }

  const node = recoveryReference(effect.node);
  const current = state.requireNativeTarget(node);
  const beforeNode = state.initialNodeFact(node);
  if (!beforeNode) {
    throw new Error(`Restore Apply native node is unavailable: ${referenceLabel(node)}`);
  }

  if (effect.type === "update-node") {
    state.updateNode(node, effect);
    return {
      effect,
      tracked: node,
      beforeNode,
      beforeParents: [],
      afterParentReferences: [],
      inverse: {
        id: inverseId(effect.id),
        type: "update-node",
        node,
        ...(effect.title === undefined ? {} : { title: current.title }),
        ...(effect.url === undefined ? {} : { url: current.url })
      }
    };
  }

  if (!current.parentId || current.index === undefined) {
    throw new Error(`Restore Apply native node has no restorable location: ${referenceLabel(node)}`);
  }
  const sourceParent = current.parentId;
  state.captureInitialParent(sourceParent);
  const beforeParents = [state.initialParentFact(sourceParent) as ParentFact];

  if (effect.type === "move-node") {
    const destination = recoveryReference(effect.parent);
    state.requireFolder(destination);
    state.captureInitialParent(destination);
    if (referenceKey(destination) !== referenceKey(sourceParent)) {
      beforeParents.push(state.initialParentFact(destination) as ParentFact);
    }
    state.moveNode(node, destination, effect.index);
    return {
      effect,
      tracked: node,
      beforeNode,
      beforeParents,
      afterParentReferences: uniqueReferences([sourceParent, destination]),
      inverse: {
        id: inverseId(effect.id),
        type: "move-node",
        node,
        parent: sourceParent,
        index: current.index
      }
    };
  }

  if (current.kind === "separator") {
    throw new Error("Restore Apply Recovery cannot recreate a separator");
  }
  state.removeNode(node);
  return {
    effect,
    tracked: node,
    beforeNode,
    beforeParents,
    afterParentReferences: [sourceParent],
    inverse: {
      id: inverseId(effect.id),
      type: "create-node",
      kind: current.kind,
      title: current.title,
      ...(current.url === undefined ? {} : { url: current.url }),
      parent: sourceParent,
      index: current.index
    }
  };
}

function createPlanningState(canonical: CanonicalTree) {
  const nodes = new Map<string, MutableNode>();
  const parents = new Map<string, RecoveryReference[]>();
  const initialNodeFacts = new Map<string, NodeFact>();
  const initialParentFacts = new Map<string, ParentFact>();
  const affectedNodeKeys: string[] = [];
  const affectedParentKeys: string[] = [];

  const readNode = (reference: RecoveryReference): MutableNode | undefined => {
    const key = referenceKey(reference);
    const cached = nodes.get(key);
    if (cached) return cached;
    if (reference.type !== "native-id") return undefined;
    const native = canonical.node(reference.id);
    if (!native) return undefined;
    const loaded: MutableNode = {
      id: reference,
      kind: native.kind,
      title: native.title,
      ...(native.url === undefined ? {} : { url: native.url }),
      ...(native.parentId === undefined ? {} : { parentId: nativeReference(native.parentId) }),
      ...(native.index === undefined ? {} : { index: native.index })
    };
    nodes.set(key, loaded);
    return loaded;
  };

  const readParentChildren = (reference: RecoveryReference): RecoveryReference[] => {
    const key = referenceKey(reference);
    const cached = parents.get(key);
    if (cached) return cached;
    const parent = readNode(reference);
    if (!parent || parent.kind !== "folder") {
      throw new Error(`Restore Apply parent is unavailable: ${referenceLabel(reference)}`);
    }
    const childIds = reference.type === "native-id"
      ? canonical.childrenOf(reference.id).map((child) => nativeReference(child.id))
      : [];
    parents.set(key, childIds);
    return childIds;
  };

  const captureInitialNode = (reference: RecoveryReference): NodeFact | undefined => {
    if (reference.type !== "native-id") return undefined;
    const key = referenceKey(reference);
    const existing = initialNodeFacts.get(key);
    if (existing) return existing;
    const native = canonical.node(reference.id);
    if (!native) return undefined;
    const fact: NodeFact = {
      id: reference,
      kind: native.kind,
      title: native.title,
      ...(native.url === undefined ? {} : { url: native.url }),
      ...(native.parentId === undefined ? {} : { parentId: nativeReference(native.parentId) }),
      ...(native.index === undefined ? {} : { index: native.index })
    };
    initialNodeFacts.set(key, fact);
    return fact;
  };

  const captureInitialParent = (reference: RecoveryReference): void => {
    if (reference.type !== "native-id") return;
    const key = referenceKey(reference);
    if (initialParentFacts.has(key)) return;
    const parent = canonical.node(reference.id);
    if (!parent || parent.kind !== "folder") {
      throw new Error(`Restore Apply parent is unavailable: ${reference.id}`);
    }
    initialParentFacts.set(key, {
      id: reference,
      childIds: canonical.childrenOf(reference.id).map((child) => nativeReference(child.id))
    });
  };

  const markNode = (reference: RecoveryReference): void => {
    const key = referenceKey(reference);
    if (!affectedNodeKeys.includes(key)) affectedNodeKeys.push(key);
  };
  const markParent = (reference: RecoveryReference): void => {
    const key = referenceKey(reference);
    if (!affectedParentKeys.includes(key)) affectedParentKeys.push(key);
  };
  const finalNodeFact = (reference: RecoveryReference): NodeFact | null => {
    const node = nodes.get(referenceKey(reference));
    return node ? cloneNodeFact(node) : null;
  };
  const finalParentFact = (reference: RecoveryReference): ParentFact => ({
    id: reference,
    childIds: [...readParentChildren(reference)]
  });

  return {
    requireFolder(reference: RecoveryReference): MutableNode {
      const node = readNode(reference);
      if (!node || node.kind !== "folder") {
        throw new Error(`Restore Apply parent is unavailable: ${referenceLabel(reference)}`);
      }
      return node;
    },
    requireNativeTarget(reference: RecoveryReference): MutableNode {
      if (reference.type !== "native-id") {
        throw new Error(`Restore Apply native node is unavailable: ${referenceLabel(reference)}`);
      }
      const node = readNode(reference);
      if (!node) {
        throw new Error(`Restore Apply native node is unavailable: ${reference.id}`);
      }
      captureInitialNode(reference);
      markNode(reference);
      return { ...node };
    },
    captureInitialParent,
    initialNodeFact: captureInitialNode,
    initialParentFact(reference: RecoveryReference): ParentFact | undefined {
      captureInitialParent(reference);
      return initialParentFacts.get(referenceKey(reference));
    },
    createNode(reference: RecoveryReference, value: Omit<MutableNode, "id">): void {
      const parent = value.parentId as RecoveryReference;
      const children = readParentChildren(parent);
      const index = insertionIndex(value.index, children.length);
      children.splice(index, 0, reference);
      nodes.set(referenceKey(reference), { ...value, id: reference, index });
      parents.set(referenceKey(reference), []);
      markNode(reference);
      markParent(parent);
    },
    updateNode(reference: RecoveryReference, effect: Extract<RestoreApplicationEffect, { type: "update-node" }>): void {
      const node = readNode(reference) as MutableNode;
      nodes.set(referenceKey(reference), {
        ...node,
        ...(effect.title === undefined ? {} : { title: effect.title }),
        ...(effect.url === undefined ? {} : { url: effect.url })
      });
    },
    moveNode(reference: RecoveryReference, destination: RecoveryReference, requestedIndex?: number): void {
      const node = readNode(reference) as MutableNode;
      const source = node.parentId as RecoveryReference;
      const sourceChildren = readParentChildren(source);
      const sourceIndex = sourceChildren.findIndex((child) => referenceKey(child) === referenceKey(reference));
      if (sourceIndex < 0) throw new Error(`Restore Apply source location is unavailable: ${referenceLabel(reference)}`);
      sourceChildren.splice(sourceIndex, 1);
      const destinationChildren = readParentChildren(destination);
      const index = insertionIndex(requestedIndex, destinationChildren.length);
      destinationChildren.splice(index, 0, reference);
      nodes.set(referenceKey(reference), { ...node, parentId: destination, index });
      markParent(source);
      markParent(destination);
    },
    removeNode(reference: RecoveryReference): void {
      const node = readNode(reference) as MutableNode;
      if (node.kind === "folder" && readParentChildren(reference).length > 0) {
        throw new Error(`Restore Apply folder is not empty: ${referenceLabel(reference)}`);
      }
      const parent = node.parentId as RecoveryReference;
      const children = readParentChildren(parent);
      const index = children.findIndex((child) => referenceKey(child) === referenceKey(reference));
      if (index < 0) throw new Error(`Restore Apply source location is unavailable: ${referenceLabel(reference)}`);
      children.splice(index, 1);
      nodes.delete(referenceKey(reference));
      markParent(parent);
    },
    initialNodes: (): readonly NodeFact[] => [...initialNodeFacts.values()],
    initialParents: (): readonly ParentFact[] => [...initialParentFacts.values()],
    finalNodeFact,
    finalParentFact,
    finalNodes: (): readonly NodeFact[] => affectedNodeKeys.flatMap((key) => {
      const node = nodes.get(key);
      return node ? [cloneNodeFact(node)] : [];
    }),
    finalParents: (): readonly ParentFact[] => affectedParentKeys.map((key) => {
      const node = nodes.get(key);
      const reference = node?.id ?? initialParentFacts.get(key)?.id;
      if (!reference) throw new Error(`Restore Apply parent evidence is unavailable: ${key}`);
      return finalParentFact(reference);
    })
  };
}

function validateReferences(
  effect: RestoreApplicationEffect,
  createdEffectIds: ReadonlySet<string>
): void {
  for (const reference of effectReferences(effect)) {
    if (reference.type === "restore-effect-output" && !createdEffectIds.has(reference.effectId)) {
      throw new Error(`Restore Apply effect output is unavailable: ${reference.effectId}`);
    }
  }
}

function effectReferences(effect: RestoreApplicationEffect): readonly RestorePlanReference[] {
  if (effect.type === "create-node") return [effect.parent];
  if (effect.type === "move-node") return [effect.node, effect.parent];
  return [effect.node];
}

function collectOutputConsumers(
  effects: readonly RestoreApplicationEffect[],
  itemIdByEffectId: ReadonlyMap<string, string>
): ReadonlyMap<string, readonly string[]> {
  const consumers = new Map<string, string[]>();
  for (const effect of effects) {
    for (const reference of effectReferences(effect)) {
      if (reference.type !== "restore-effect-output") continue;
      const itemId = itemIdByEffectId.get(effect.id) as string;
      const existing = consumers.get(reference.effectId) ?? [];
      if (!existing.includes(itemId)) existing.push(itemId);
      consumers.set(reference.effectId, existing);
    }
  }
  return consumers;
}

function nativeKind(effect: RestoreApplicationEffect): BookmarkRestoreProtectedNativeEffect["kind"] {
  if (effect.type === "create-node") return "create";
  if (effect.type === "update-node") return "update";
  if (effect.type === "move-node") return "move";
  return "remove";
}

function recoveryReference(reference: RestorePlanReference): RecoveryReference {
  return reference.type === "native-id"
    ? nativeReference(reference.id)
    : sourceOutput(reference.effectId);
}

function nativeReference(id: string): RecoveryReference {
  return { type: "native-id", id };
}

function sourceOutput(effectId: string): RecoveryReference {
  return { type: "source-effect-output", effectId };
}

function referenceKey(reference: RecoveryReference): string {
  return reference.type === "native-id"
    ? `native:${reference.id}`
    : `output:${reference.effectId}`;
}

function referenceLabel(reference: RecoveryReference): string {
  return reference.type === "native-id" ? reference.id : reference.effectId;
}

function uniqueReferences(references: readonly RecoveryReference[]): readonly RecoveryReference[] {
  const keys = new Set<string>();
  return references.filter((reference) => {
    const key = referenceKey(reference);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

function insertionIndex(index: number | undefined, length: number): number {
  return index === undefined ? length : Math.max(0, Math.min(index, length));
}

function cloneNodeFact(node: MutableNode): NodeFact {
  return {
    id: node.id,
    kind: node.kind,
    title: node.title,
    ...(node.url === undefined ? {} : { url: node.url }),
    ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
    ...(node.index === undefined ? {} : { index: node.index })
  };
}

function inverseId(effectId: string): string {
  return `restore-inverse:${effectId}`;
}

function recoveryJson(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
