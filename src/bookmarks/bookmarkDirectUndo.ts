import type { CanonicalTree } from "./canonicalTree";
import type {
  RecoveryJsonValue,
  RecoveryRecord
} from "../recovery/recoveryRepository";

export type DirectUndoConcreteEffect =
  | Readonly<{
      id: string;
      type: "move-node";
      nodeId: string;
      parent: Readonly<{ type: "native-id"; id: string }>;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "update-node";
      nodeId: string;
      title: string;
    }>
  | Readonly<{
      id: string;
      type: "remove-node";
      nodeId: string;
    }>;

export type DirectUndoPlanningResult =
  | Readonly<{
      status: "planned";
      effects: readonly DirectUndoConcreteEffect[];
      preOperationFacts: RecoveryJsonValue;
      expectedAfterState: RecoveryJsonValue;
    }>
  | Readonly<{
      status: "rejected";
      reason: "unavailable" | "drifted";
    }>;

type StepOutputReference = Readonly<{
  type: "step-output";
  stepId: string;
}>;

type NativeIdReference = Readonly<{
  type: "native-id";
  id: string;
}>;

type NodeReference = string | StepOutputReference | NativeIdReference;

type ExpectedNode = Readonly<{
  id: NodeReference;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: NodeReference;
  index?: number;
}>;

type ExpectedParent = Readonly<{
  id: NodeReference;
  childIds: readonly NodeReference[];
}>;

type ExpectedAfterState = Readonly<{
  nodes?: readonly ExpectedNode[];
  parents?: readonly ExpectedParent[];
}>;

type InverseEffect =
  | Readonly<{
      id: string;
      type: "move-node";
      nodeId: NodeReference;
      parent: NodeReference;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "update-node";
      nodeId: NodeReference;
      title: string;
    }>
  | Readonly<{
      id: string;
      type: "remove-node";
      nodeId: NodeReference;
    }>;

type InversePlan = Readonly<{
  effects: readonly InverseEffect[];
}>;

const directUndoOperations = new Set([
  "create-category-folder",
  "rename-category-folder",
  "reorder-category-folder",
  "move-bookmark",
  "reorder-bookmark",
  "save-bookmark"
]);

export function isDirectUndoCandidate(record: RecoveryRecord): boolean {
  return record.state === "completed"
    && record.undoOf === undefined
    && record.review === undefined
    && record.evidenceDisposition?.status !== "exported"
    && directUndoOperations.has(record.operation)
    && record.inversePlan !== undefined;
}

export function planDirectUndo(
  record: RecoveryRecord,
  canonical: CanonicalTree
): DirectUndoPlanningResult {
  if (!isDirectUndoCandidate(record)) {
    return unavailable();
  }

  const expected = decodeExpectedAfterState(record.expectedAfterState);
  const inverse = decodeInversePlan(record.inversePlan);
  if (!expected || !inverse || !inverseMatchesOperation(record.operation, inverse.effects)) {
    return unavailable();
  }

  const stepOutputs = decodeStepOutputs(record);
  if (!stepOutputs) return unavailable();

  const resolvedExpected = resolveExpectedAfterState(expected, stepOutputs);
  const effects = resolveInverseEffects(inverse.effects, stepOutputs);
  if (!resolvedExpected || !effects) return unavailable();
  if (!inverseMatchesExpectedScope(record.operation, resolvedExpected, effects)) {
    return unavailable();
  }

  if (!matchesExpectedAfterState(resolvedExpected, canonical)) {
    return { status: "rejected", reason: "drifted" };
  }

  const evidence = createDirectUndoEvidence(canonical, effects);
  if (!evidence) return unavailable();
  return { status: "planned", effects, ...evidence };
}

type ConcreteNodeFact = {
  id: string;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: string;
  index?: number;
};

function createDirectUndoEvidence(
  canonical: CanonicalTree,
  effects: readonly DirectUndoConcreteEffect[]
): Readonly<{
  preOperationFacts: RecoveryJsonValue;
  expectedAfterState: RecoveryJsonValue;
}> | undefined {
  const nodes = new Map<string, ConcreteNodeFact>();
  const parents = new Map<string, string[]>();

  const captureNode = (id: string): ConcreteNodeFact | undefined => {
    const captured = nodes.get(id);
    if (captured) return captured;
    const node = canonical.node(id);
    if (!node) return undefined;
    const fact: ConcreteNodeFact = {
      id: node.id,
      kind: node.kind,
      title: node.title,
      ...(node.url === undefined ? {} : { url: node.url }),
      ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
      ...(node.index === undefined ? {} : { index: node.index })
    };
    nodes.set(id, fact);
    return fact;
  };
  const captureParent = (id: string): string[] | undefined => {
    const captured = parents.get(id);
    if (captured) return captured;
    const parent = canonical.node(id);
    if (!parent || parent.kind !== "folder") return undefined;
    const childIds = canonical.childrenOf(id).map((child) => child.id);
    parents.set(id, childIds);
    return childIds;
  };

  for (const effect of effects) {
    const node = captureNode(effect.nodeId);
    if (!node) return undefined;
    if (node.parentId !== undefined && !captureParent(node.parentId)) return undefined;
    if (node.kind === "folder" && !captureParent(node.id)) return undefined;
    if (effect.type === "move-node" && !captureParent(effect.parent.id)) return undefined;
  }

  const preOperationFacts = recoveryJson({
    nodes: [...nodes.values()],
    parents: [...parents].map(([id, childIds]) => ({ id, childIds }))
  });
  const expectedNodes = new Map(
    [...nodes].map(([id, node]) => [id, { ...node }])
  );
  const expectedParents = new Map(
    [...parents].map(([id, childIds]) => [id, [...childIds]])
  );
  const removedNodeIds = new Set<string>();

  for (const effect of effects) {
    const node = expectedNodes.get(effect.nodeId);
    if (!node) return undefined;
    if (effect.type === "update-node") {
      node.title = effect.title;
      continue;
    }

    const sourceParentId = node.parentId;
    if (!sourceParentId) return undefined;
    const sourceChildren = expectedParents.get(sourceParentId);
    if (!sourceChildren) return undefined;
    const sourceIndex = sourceChildren.indexOf(node.id);
    if (sourceIndex < 0) return undefined;
    sourceChildren.splice(sourceIndex, 1);

    if (effect.type === "remove-node") {
      expectedNodes.delete(node.id);
      removedNodeIds.add(node.id);
      continue;
    }

    const destinationChildren = expectedParents.get(effect.parent.id);
    if (!destinationChildren) return undefined;
    const destinationIndex = effect.index === undefined
      ? destinationChildren.length
      : Math.max(0, Math.min(effect.index, destinationChildren.length));
    destinationChildren.splice(destinationIndex, 0, node.id);
    node.parentId = effect.parent.id;
    node.index = destinationIndex;
  }

  for (const node of expectedNodes.values()) {
    if (node.parentId === undefined) continue;
    const siblings = expectedParents.get(node.parentId);
    if (siblings) node.index = siblings.indexOf(node.id);
  }

  return {
    preOperationFacts,
    expectedAfterState: recoveryJson({
      nodes: [...expectedNodes.values()],
      parents: [...expectedParents]
        .filter(([id]) => !removedNodeIds.has(id))
        .map(([id, childIds]) => ({ id, childIds }))
    })
  };
}

function decodeExpectedAfterState(value: unknown): ExpectedAfterState | undefined {
  if (!isPlainObject(value)
    || !hasExactKeys(value, [], ["nodes", "parents"])
    || (!("nodes" in value) && !("parents" in value))) {
    return undefined;
  }

  const nodes = "nodes" in value ? decodeExpectedNodes(value.nodes) : undefined;
  const parents = "parents" in value ? decodeExpectedParents(value.parents) : undefined;
  if (("nodes" in value && !nodes) || ("parents" in value && !parents)) return undefined;
  if ((nodes?.length ?? 0) + (parents?.length ?? 0) === 0) return undefined;

  return {
    ...(nodes === undefined ? {} : { nodes }),
    ...(parents === undefined ? {} : { parents })
  };
}

function decodeExpectedNodes(value: unknown): readonly ExpectedNode[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const nodes: ExpectedNode[] = [];
  for (const candidate of value) {
    if (!isPlainObject(candidate)
      || !hasExactKeys(candidate, ["id", "kind", "title"], ["url", "parentId", "index"])) {
      return undefined;
    }
    const id = decodeNodeReference(candidate.id);
    const parentId = "parentId" in candidate
      ? decodeNodeReference(candidate.parentId)
      : undefined;
    if (!id
      || ("parentId" in candidate && !parentId)
      || !isNodeKind(candidate.kind)
      || typeof candidate.title !== "string"
      || ("url" in candidate && typeof candidate.url !== "string")
      || ("index" in candidate && !isIndex(candidate.index))) {
      return undefined;
    }
    nodes.push({
      id,
      kind: candidate.kind,
      title: candidate.title,
      ...("url" in candidate ? { url: candidate.url as string } : {}),
      ...(parentId === undefined ? {} : { parentId }),
      ...(candidate.index === undefined ? {} : { index: candidate.index as number })
    });
  }
  return nodes;
}

function decodeExpectedParents(value: unknown): readonly ExpectedParent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parents: ExpectedParent[] = [];
  for (const candidate of value) {
    if (!isPlainObject(candidate)
      || !hasExactKeys(candidate, ["id", "childIds"])
      || !Array.isArray(candidate.childIds)) {
      return undefined;
    }
    const id = decodeNodeReference(candidate.id);
    const childIds = candidate.childIds.map(decodeNodeReference);
    if (!id || childIds.some((childId) => childId === undefined)) return undefined;
    parents.push({ id, childIds: childIds as NodeReference[] });
  }
  return parents;
}

function decodeInversePlan(value: unknown): InversePlan | undefined {
  if (!isPlainObject(value)
    || !hasExactKeys(value, ["effects"])
    || !Array.isArray(value.effects)
    || value.effects.length === 0) {
    return undefined;
  }

  const effects: InverseEffect[] = [];
  const effectIds = new Set<string>();
  for (const candidate of value.effects) {
    const effect = decodeInverseEffect(candidate);
    if (!effect || effectIds.has(effect.id)) return undefined;
    effectIds.add(effect.id);
    effects.push(effect);
  }
  return { effects };
}

function decodeInverseEffect(value: unknown): InverseEffect | undefined {
  if (!isPlainObject(value) || !isNonEmptyString(value.id)) return undefined;
  if (value.type === "move-node") {
    if (!hasExactKeys(value, ["id", "type", "nodeId", "parent"], ["index"])) return undefined;
    const nodeId = decodeNodeReference(value.nodeId);
    const parent = decodeNodeReference(value.parent);
    if (!nodeId || !parent || ("index" in value && !isIndex(value.index))) return undefined;
    return {
      id: value.id,
      type: "move-node",
      nodeId,
      parent,
      ...(value.index === undefined ? {} : { index: value.index as number })
    };
  }
  if (value.type === "update-node") {
    if (!hasExactKeys(value, ["id", "type", "nodeId", "title"])) return undefined;
    const nodeId = decodeNodeReference(value.nodeId);
    if (!nodeId || typeof value.title !== "string") return undefined;
    return { id: value.id, type: "update-node", nodeId, title: value.title };
  }
  if (value.type === "remove-node") {
    if (!hasExactKeys(value, ["id", "type", "nodeId"])) return undefined;
    const nodeId = decodeNodeReference(value.nodeId);
    if (!nodeId) return undefined;
    return { id: value.id, type: "remove-node", nodeId };
  }
  return undefined;
}

function decodeNodeReference(value: unknown): NodeReference | undefined {
  if (isNonEmptyString(value)) return value;
  if (!isPlainObject(value)) return undefined;
  if (value.type === "step-output"
    && hasExactKeys(value, ["type", "stepId"])
    && isNonEmptyString(value.stepId)) {
    return { type: "step-output", stepId: value.stepId };
  }
  if (value.type === "native-id"
    && hasExactKeys(value, ["type", "id"])
    && isNonEmptyString(value.id)) {
    return { type: "native-id", id: value.id };
  }
  return undefined;
}

function decodeStepOutputs(record: RecoveryRecord): ReadonlyMap<string, string> | undefined {
  const outputs = new Map<string, string>();
  for (const effect of record.effects) {
    if (effect.state !== "succeeded") return undefined;
    if (isPlainObject(effect.output) && isNonEmptyString(effect.output.nativeId)) {
      outputs.set(effect.id, effect.output.nativeId);
    }
  }
  return outputs;
}

type ResolvedExpectedAfterState = Readonly<{
  nodes: readonly Readonly<{
    id: string;
    kind: ExpectedNode["kind"];
    title: string;
    url?: string;
    parentId?: string;
    index?: number;
  }>[];
  parents: readonly Readonly<{
    id: string;
    childIds: readonly string[];
  }>[];
}>;

function resolveExpectedAfterState(
  expected: ExpectedAfterState,
  stepOutputs: ReadonlyMap<string, string>
): ResolvedExpectedAfterState | undefined {
  const nodes: ResolvedExpectedAfterState["nodes"][number][] = [];
  const nodeIds = new Set<string>();
  for (const node of expected.nodes ?? []) {
    const id = resolveNodeReference(node.id, stepOutputs);
    const parentId = node.parentId === undefined
      ? undefined
      : resolveNodeReference(node.parentId, stepOutputs);
    if (!id || (node.parentId !== undefined && !parentId) || nodeIds.has(id)) return undefined;
    nodeIds.add(id);
    nodes.push({
      id,
      kind: node.kind,
      title: node.title,
      ...(node.url === undefined ? {} : { url: node.url }),
      ...(parentId === undefined ? {} : { parentId }),
      ...(node.index === undefined ? {} : { index: node.index })
    });
  }

  const parents: ResolvedExpectedAfterState["parents"][number][] = [];
  const parentIds = new Set<string>();
  for (const parent of expected.parents ?? []) {
    const id = resolveNodeReference(parent.id, stepOutputs);
    const childIds = parent.childIds.map((childId) => resolveNodeReference(childId, stepOutputs));
    if (!id
      || parentIds.has(id)
      || childIds.some((childId) => childId === undefined)
      || new Set(childIds).size !== childIds.length) {
      return undefined;
    }
    parentIds.add(id);
    parents.push({ id, childIds: childIds as string[] });
  }
  return { nodes, parents };
}

function resolveInverseEffects(
  effects: readonly InverseEffect[],
  stepOutputs: ReadonlyMap<string, string>
): readonly DirectUndoConcreteEffect[] | undefined {
  const resolved: DirectUndoConcreteEffect[] = [];
  for (const effect of effects) {
    const nodeId = resolveNodeReference(effect.nodeId, stepOutputs);
    if (!nodeId) return undefined;
    if (effect.type === "move-node") {
      const parentId = resolveNodeReference(effect.parent, stepOutputs);
      if (!parentId) return undefined;
      resolved.push({
        id: effect.id,
        type: "move-node",
        nodeId,
        parent: { type: "native-id", id: parentId },
        ...(effect.index === undefined ? {} : { index: effect.index })
      });
    } else if (effect.type === "update-node") {
      resolved.push({ id: effect.id, type: "update-node", nodeId, title: effect.title });
    } else {
      resolved.push({ id: effect.id, type: "remove-node", nodeId });
    }
  }
  return resolved;
}

function resolveNodeReference(
  reference: NodeReference,
  stepOutputs: ReadonlyMap<string, string>
): string | undefined {
  if (typeof reference === "string") return reference;
  if (reference.type === "native-id") return reference.id;
  return stepOutputs.get(reference.stepId);
}

function matchesExpectedAfterState(
  expected: ResolvedExpectedAfterState,
  canonical: CanonicalTree
): boolean {
  for (const expectedNode of expected.nodes) {
    const actual = canonical.node(expectedNode.id);
    if (!actual
      || actual.kind !== expectedNode.kind
      || actual.title !== expectedNode.title
      || actual.url !== expectedNode.url
      || actual.parentId !== expectedNode.parentId
      || actual.index !== expectedNode.index) {
      return false;
    }
  }

  for (const expectedParent of expected.parents) {
    const actual = canonical.node(expectedParent.id);
    if (!actual || actual.kind !== "folder") return false;
    const actualChildIds = canonical.childrenOf(expectedParent.id).map((child) => child.id);
    if (actualChildIds.length !== expectedParent.childIds.length
      || actualChildIds.some((id, index) => id !== expectedParent.childIds[index])) {
      return false;
    }
  }
  return true;
}

function inverseMatchesOperation(
  operation: string,
  effects: readonly InverseEffect[]
): boolean {
  if (operation === "create-category-folder") {
    return effects.length === 1 && effects[0].type === "remove-node";
  }
  if (operation === "rename-category-folder") {
    return effects.length === 1 && effects[0].type === "update-node";
  }
  if (operation === "reorder-category-folder"
    || operation === "move-bookmark"
    || operation === "reorder-bookmark") {
    return effects.length === 1 && effects[0].type === "move-node";
  }
  return operation === "save-bookmark"
    && effects.length >= 1
    && effects.length <= 2
    && effects.every((effect) => effect.type === "remove-node");
}

function inverseMatchesExpectedScope(
  operation: string,
  expected: ResolvedExpectedAfterState,
  effects: readonly DirectUndoConcreteEffect[]
): boolean {
  if (operation === "save-bookmark") {
    if (expected.nodes.length !== effects.length) return false;
    const expectedById = new Map(expected.nodes.map((node) => [node.id, node]));
    if (expectedById.size !== expected.nodes.length
      || new Set(effects.map((effect) => effect.nodeId)).size !== effects.length
      || effects.some((effect) => !expectedById.has(effect.nodeId))) {
      return false;
    }
    const first = expectedById.get(effects[0].nodeId);
    const second = effects[1] ? expectedById.get(effects[1].nodeId) : undefined;
    return first?.kind === "bookmark"
      && (effects.length === 1 || second?.kind === "folder");
  }

  if (expected.nodes.length !== 1 || effects.length !== 1) return false;
  const node = expected.nodes[0];
  const effect = effects[0];
  if (effect.nodeId !== node.id) return false;
  if (operation === "create-category-folder" || operation === "rename-category-folder") {
    return node.kind === "folder";
  }
  if (operation === "reorder-category-folder") {
    return node.kind === "folder" && moveParentIsExpected(effect, expected);
  }
  return node.kind === "bookmark" && moveParentIsExpected(effect, expected);
}

function moveParentIsExpected(
  effect: DirectUndoConcreteEffect,
  expected: ResolvedExpectedAfterState
): boolean {
  return effect.type === "move-node"
    && expected.parents.some((parent) => parent.id === effect.parent.id);
}

function unavailable(): DirectUndoPlanningResult {
  return { status: "rejected", reason: "unavailable" };
}

function hasExactKeys(
  value: Readonly<Record<string, unknown>>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean {
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && keys.every((key) => allowed.has(key));
}

function isPlainObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object"
    && value !== null
    && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isNodeKind(value: unknown): value is ExpectedNode["kind"] {
  return value === "bookmark" || value === "folder" || value === "separator";
}

function isIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function recoveryJson(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
