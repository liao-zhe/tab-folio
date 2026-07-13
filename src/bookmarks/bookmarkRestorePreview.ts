import type { CanonicalTree } from "./canonicalTree";
import type {
  RecoveryEffectCheckpoint,
  RecoveryEffectState,
  RecoveryRecord
} from "../recovery/recoveryRepository";

export type RestoreClassification =
  | "restore"
  | "already-restored"
  | "conflict"
  | "unavailable"
  | "excluded";

export type RestoreNodeFact = Readonly<{
  id: string;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: string;
  index?: number;
}>;

export type RestoreParentFact = Readonly<{
  id: string;
  childIds: readonly string[];
}>;

export type RestoreEvidenceSnapshot = Readonly<{
  node: RestoreNodeFact | null;
  parents: readonly RestoreParentFact[];
}>;

export type RestorePlanReference =
  | Readonly<{ type: "native-id"; id: string }>
  | Readonly<{ type: "restore-effect-output"; effectId: string }>;

export type RestoreEvidenceApplicationEffect =
  | Readonly<{
      id: string;
      type: "create-node";
      kind: "bookmark" | "folder";
      title: string;
      url?: string;
      parent: RestorePlanReference;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "move-node";
      node: RestorePlanReference;
      parent: RestorePlanReference;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "update-node";
      node: RestorePlanReference;
      title?: string;
      url?: string;
    }>
  | Readonly<{
      id: string;
      type: "remove-node";
      node: RestorePlanReference;
    }>;

type SourceEffectOutputReference = Readonly<{
  type: "source-effect-output";
  effectId: string;
}>;

type RestoreEvidenceReference = RestorePlanReference | SourceEffectOutputReference;

type DecodedRestoreNodeFact = Omit<RestoreNodeFact, "id" | "parentId"> & Readonly<{
  id: RestoreEvidenceReference;
  parentId?: RestoreEvidenceReference;
}>;

type DecodedRestoreParentFact = Readonly<{
  id: RestoreEvidenceReference;
  childIds: readonly RestoreEvidenceReference[];
}>;

type DecodedRestoreEvidenceSnapshot = Readonly<{
  node: DecodedRestoreNodeFact | null;
  parents: readonly DecodedRestoreParentFact[];
}>;

type DecodedRestoreEvidenceApplicationEffect =
  | Readonly<{
      id: string;
      type: "create-node";
      kind: "bookmark" | "folder";
      title: string;
      url?: string;
      parent: RestoreEvidenceReference;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "move-node";
      node: RestoreEvidenceReference;
      parent: RestoreEvidenceReference;
      index?: number;
    }>
  | Readonly<{
      id: string;
      type: "update-node";
      node: RestoreEvidenceReference;
      title?: string;
      url?: string;
    }>
  | Readonly<{
      id: string;
      type: "remove-node";
      node: RestoreEvidenceReference;
    }>;

type DecodedRestoreItemEvidence = Omit<
  RestoreItemEvidence,
  "before" | "after" | "applicationEffects"
> & Readonly<{
  before: DecodedRestoreEvidenceSnapshot;
  after: DecodedRestoreEvidenceSnapshot;
  applicationEffects: readonly DecodedRestoreEvidenceApplicationEffect[];
}>;

/**
 * Normalized, durable evidence stored at preOperationFacts.restoreItems.
 * `before` is the state Restore Apply aims to reconstruct; `after` is the
 * state expected after the source operation's effects completed.
 */
export type RestoreItemEvidence = Readonly<{
  itemId: string;
  inputIndex: number;
  sourceEffectIds: readonly string[];
  dependsOnItemIds: readonly string[];
  before: RestoreEvidenceSnapshot;
  after: RestoreEvidenceSnapshot;
  applicationEffects: readonly RestoreEvidenceApplicationEffect[];
}>;

export type RestoreChangedLocation = Readonly<{
  expectedParentId?: string;
  expectedIndex?: number;
  actualParentId?: string;
  actualIndex?: number;
}>;

export type RestorePreviewReason =
  | "user-excluded"
  | "uncertain-effect"
  | "target-parent-missing"
  | "target-parent-invalid"
  | "current-state-drifted"
  | "dependency-unavailable"
  | "unsupported-node-kind";

export type RestorePreviewItem = Readonly<{
  itemId: string;
  inputIndex: number;
  status: RestoreClassification;
  target: RestoreEvidenceSnapshot;
  current?: RestoreEvidenceSnapshot;
  changedLocation?: RestoreChangedLocation;
  reason?: RestorePreviewReason;
}>;

export type RestorePreview = Readonly<{
  sourceRecoveryId: string;
  sourceRevision: number;
  token: string;
  items: readonly RestorePreviewItem[];
}>;

export type RestoreApplicationEffect = RestoreEvidenceApplicationEffect & Readonly<{
  itemId: string;
}>;

export type RestoreApplicationPlan = Readonly<{
  operation: "restore-apply";
  sourceRecoveryId: string;
  sourceRevision: number;
  previewToken: string;
  effects: readonly RestoreApplicationEffect[];
}>;

export type RestorePlanningResult =
  | Readonly<{
      status: "planned";
      preview: RestorePreview;
      application: RestoreApplicationPlan;
    }>
  | Readonly<{
      status: "rejected";
      reason: "ineligible" | "evidence-unavailable";
    }>;

export type BookmarkRestorePlanningInput = Readonly<{
  record: RecoveryRecord;
  canonical: CanonicalTree;
  excludedItemIds?: readonly string[];
}>;

const eligibleStates = new Set<RecoveryRecord["state"]>([
  "completed",
  "failed",
  "partial",
  "indeterminate",
  "interrupted-before-effects",
  "interrupted-with-effects",
  "active-preview"
]);

export function planBookmarkRestore(
  input: BookmarkRestorePlanningInput
): RestorePlanningResult {
  if (!eligibleStates.has(input.record.state)) {
    return { status: "rejected", reason: "ineligible" };
  }
  const evidence = decodeRestoreItems(input.record.preOperationFacts);
  if (!evidence) return { status: "rejected", reason: "evidence-unavailable" };

  const effectsById = new Map(input.record.effects.map((effect) => [effect.id, effect]));
  const excluded = new Set(input.excludedItemIds ?? []);
  const ordered = evidence
    .map((item, evidenceIndex) => ({ item, evidenceIndex }))
    .sort((left, right) => left.item.inputIndex - right.item.inputIndex || left.evidenceIndex - right.evidenceIndex);
  const itemIds = new Set(ordered.map(({ item }) => item.itemId));
  if (itemIds.size !== ordered.length
    || ordered.some(({ item }) => item.sourceEffectIds.some((id) => !effectsById.has(id)))
    || ordered.some(({ item }) => item.dependsOnItemIds.some((id) => !itemIds.has(id)))) {
    return { status: "rejected", reason: "evidence-unavailable" };
  }

  const resolved = ordered.map(({ item }) => resolveEvidence(item, effectsById));
  if (resolved.some((item) => item === undefined)) {
    return { status: "rejected", reason: "evidence-unavailable" };
  }

  const resolvedEvidence = resolved as RestoreItemEvidence[];
  const items = resolvedEvidence.map((item) => classifyItem(
    item,
    input.canonical,
    item.sourceEffectIds.map((id) => (effectsById.get(id) as RecoveryEffectCheckpoint).state),
    excluded.has(item.itemId)
  ));
  const statusById = new Map(items.map((item) => [item.itemId, item.status]));
  const dependencyChecked = items.map((item, index) => {
    const dependencies = ordered[index].item.dependsOnItemIds;
    if (item.status !== "restore" || dependencies.every((id) => {
      const status = statusById.get(id);
      return status === "restore" || status === "already-restored";
    })) {
      return item;
    }
    return {
      ...item,
      status: "unavailable" as const,
      reason: "dependency-unavailable" as const
    };
  });
  const applicationEffects = resolvedEvidence.flatMap((item, index) =>
    dependencyChecked[index].status === "restore"
      ? item.applicationEffects.map((effect) => ({ ...effect, itemId: item.itemId }))
      : []
  );
  if (new Set(applicationEffects.map((effect) => effect.id)).size !== applicationEffects.length) {
    return { status: "rejected", reason: "evidence-unavailable" };
  }

  const sourceRevision = input.record.review?.status === "active-preview"
    ? input.record.review.basedOnRevision
    : input.record.revision;
  const token = stableToken({
    sourceRecoveryId: input.record.id,
    sourceRevision,
    items: dependencyChecked,
    effects: applicationEffects
  });
  return {
    status: "planned",
    preview: {
      sourceRecoveryId: input.record.id,
      sourceRevision,
      token,
      items: dependencyChecked
    },
    application: {
      operation: "restore-apply",
      sourceRecoveryId: input.record.id,
      sourceRevision,
      previewToken: token,
      effects: applicationEffects
    }
  };
}

function classifyItem(
  evidence: RestoreItemEvidence,
  canonical: CanonicalTree,
  effectStates: readonly RecoveryEffectState[],
  excluded: boolean
): RestorePreviewItem {
  const base = classifyBaseItem(evidence, canonical, effectStates);
  if (!excluded || base.status !== "restore") return base;
  return {
    itemId: evidence.itemId,
    inputIndex: evidence.inputIndex,
    status: "excluded",
    target: evidence.before,
    reason: "user-excluded"
  };
}

function classifyBaseItem(
  evidence: RestoreItemEvidence,
  canonical: CanonicalTree,
  effectStates: readonly RecoveryEffectState[]
): RestorePreviewItem {
  const target = evidence.before;
  if (effectStates.includes("attempting")) {
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "unavailable",
      target,
      reason: "uncertain-effect"
    };
  }
  if (effectStates.every((state) => state === "pending" || state === "failed")
    && matchesUnchangedTarget(evidence.before, trackedNodeId(evidence), canonical)) {
    const current = readCurrentSnapshot(evidence.before, canonical);
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "already-restored",
      target,
      ...(current === undefined ? {} : { current })
    };
  }
  if (matchesSnapshot(evidence.before, trackedNodeId(evidence), canonical)) {
    const current = readCurrentSnapshot(evidence.before, canonical);
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "already-restored",
      target,
      ...(current === undefined ? {} : { current })
    };
  }
  const recreated = findExactRecreation(evidence, canonical);
  if (recreated) {
    const current = readCurrentSnapshotForNode(recreated, evidence.before.parents, canonical);
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "already-restored",
      target,
      ...(current === undefined ? {} : { current })
    };
  }
  const parentUnavailable = targetParentUnavailable(evidence.applicationEffects, canonical);
  if (parentUnavailable) {
    const current = readCurrentSnapshot(evidence.before, canonical);
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "unavailable",
      target,
      ...(current === undefined ? {} : { current }),
      reason: parentUnavailable
    };
  }
  if (matchesSnapshot(evidence.after, trackedNodeId(evidence), canonical)) {
    if (!effectStates.every((state) => state === "succeeded")) {
      return {
        itemId: evidence.itemId,
        inputIndex: evidence.inputIndex,
        status: "conflict",
        target,
        reason: "current-state-drifted"
      };
    }
    return {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      status: "restore",
      target
    };
  }
  const current = readCurrentSnapshot(evidence.before, canonical);
  const changedLocation = locationChange(evidence.before.node, current?.node);
  return {
    itemId: evidence.itemId,
    inputIndex: evidence.inputIndex,
    status: "conflict",
    target,
    ...(current === undefined ? {} : { current }),
    ...(changedLocation ? { changedLocation } : {}),
    reason: "current-state-drifted"
  };
}

function matchesUnchangedTarget(
  snapshot: RestoreEvidenceSnapshot,
  trackedId: string | undefined,
  canonical: CanonicalTree
): boolean {
  if (snapshot.node === null) {
    return trackedId === undefined || canonical.node(trackedId) === undefined;
  }
  const actual = canonical.node(snapshot.node.id);
  return actual !== undefined
    && actual.id === snapshot.node.id
    && actual.kind === snapshot.node.kind
    && actual.title === snapshot.node.title
    && actual.url === snapshot.node.url
    && actual.parentId === snapshot.node.parentId;
}

function targetParentUnavailable(
  effects: readonly RestoreEvidenceApplicationEffect[],
  canonical: CanonicalTree
): "target-parent-missing" | "target-parent-invalid" | undefined {
  const parentIds = effects.flatMap((effect) => {
    if ((effect.type !== "create-node" && effect.type !== "move-node")
      || effect.parent.type !== "native-id") {
      return [];
    }
    return [effect.parent.id];
  });
  for (const parentId of parentIds) {
    const parent = canonical.node(parentId);
    if (!parent) return "target-parent-missing";
    if (parent.kind !== "folder") return "target-parent-invalid";
  }
  return undefined;
}

function locationChange(
  target: RestoreNodeFact | null,
  current: RestoreNodeFact | null | undefined
): RestoreChangedLocation | undefined {
  if (!target || !current
    || (target.parentId === current.parentId && target.index === current.index)) {
    return undefined;
  }
  return {
    ...(target.parentId === undefined ? {} : { expectedParentId: target.parentId }),
    ...(target.index === undefined ? {} : { expectedIndex: target.index }),
    ...(current.parentId === undefined ? {} : { actualParentId: current.parentId }),
    ...(current.index === undefined ? {} : { actualIndex: current.index })
  };
}

function findExactRecreation(
  evidence: RestoreItemEvidence,
  canonical: CanonicalTree
): NonNullable<ReturnType<CanonicalTree["node"]>> | undefined {
  const target = evidence.before.node;
  if (!target
    || target.kind !== "bookmark"
    || evidence.after.node !== null
    || !target.parentId
    || target.index === undefined
    || canonical.node(target.id) !== undefined) {
    return undefined;
  }
  const candidate = canonical.childrenOf(target.parentId)[target.index];
  if (!candidate
    || candidate.id === target.id
    || candidate.kind !== target.kind
    || candidate.title !== target.title
    || candidate.url !== target.url
    || candidate.parentId !== target.parentId
    || candidate.index !== target.index) {
    return undefined;
  }
  const parentsMatch = evidence.before.parents.every((parent) => {
    const actual = canonical.node(parent.id);
    if (!actual || actual.kind !== "folder") return false;
    const expectedIds = parent.childIds.map((id) => id === target.id ? candidate.id : id);
    return equalStrings(canonical.childrenOf(parent.id).map((child) => child.id), expectedIds);
  });
  return parentsMatch ? candidate : undefined;
}

function trackedNodeId(evidence: RestoreItemEvidence): string | undefined {
  return evidence.before.node?.id ?? evidence.after.node?.id;
}

function matchesSnapshot(
  snapshot: RestoreEvidenceSnapshot,
  trackedId: string | undefined,
  canonical: CanonicalTree
): boolean {
  if (snapshot.node === null) {
    if (trackedId !== undefined && canonical.node(trackedId) !== undefined) return false;
  } else if (!matchesNode(snapshot.node, canonical.node(snapshot.node.id))) {
    return false;
  }
  return snapshot.parents.every((parent) => {
    const actual = canonical.node(parent.id);
    if (!actual || actual.kind !== "folder") return false;
    const childIds = canonical.childrenOf(parent.id).map((child) => child.id);
    return equalStrings(childIds, parent.childIds);
  });
}

function matchesNode(
  expected: RestoreNodeFact,
  actual: ReturnType<CanonicalTree["node"]>
): boolean {
  return actual !== undefined
    && actual.id === expected.id
    && actual.kind === expected.kind
    && actual.title === expected.title
    && actual.url === expected.url
    && actual.parentId === expected.parentId
    && actual.index === expected.index;
}

function readCurrentSnapshot(
  target: RestoreEvidenceSnapshot,
  canonical: CanonicalTree
): RestoreEvidenceSnapshot | undefined {
  if (!target.node) return undefined;
  const actual = canonical.node(target.node.id);
  if (!actual) return undefined;
  return readCurrentSnapshotForNode(actual, target.parents, canonical);
}

function readCurrentSnapshotForNode(
  actual: NonNullable<ReturnType<CanonicalTree["node"]>>,
  targetParents: readonly RestoreParentFact[],
  canonical: CanonicalTree
): RestoreEvidenceSnapshot {
  return {
    node: {
      id: actual.id,
      kind: actual.kind,
      title: actual.title,
      ...(actual.url === undefined ? {} : { url: actual.url }),
      ...(actual.parentId === undefined ? {} : { parentId: actual.parentId }),
      ...(actual.index === undefined ? {} : { index: actual.index })
    },
    parents: targetParents.flatMap((parent) => {
      const actualParent = canonical.node(parent.id);
      return actualParent?.kind === "folder"
        ? [{ id: parent.id, childIds: canonical.childrenOf(parent.id).map((child) => child.id) }]
        : [];
    })
  };
}

function resolveEvidence(
  evidence: DecodedRestoreItemEvidence,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestoreItemEvidence | undefined {
  const sourceStates = evidence.sourceEffectIds.map((id) => effectsById.get(id)?.state);
  if (sourceStates.includes("attempting")
    || (isCreatedNodeTemplate(evidence)
      && sourceStates.every((state) => state === "pending" || state === "failed"))) {
    const before = resolveSnapshot(evidence.before, effectsById);
    return before ? {
      itemId: evidence.itemId,
      inputIndex: evidence.inputIndex,
      sourceEffectIds: evidence.sourceEffectIds,
      dependsOnItemIds: evidence.dependsOnItemIds,
      before,
      after: before,
      applicationEffects: []
    } : undefined;
  }
  const before = resolveSnapshot(evidence.before, effectsById);
  const after = resolveSnapshot(evidence.after, effectsById);
  const applicationEffects = evidence.applicationEffects.map((effect) =>
    resolveApplicationEffect(effect, effectsById)
  );
  if (!before || !after || applicationEffects.some((effect) => effect === undefined)) {
    return undefined;
  }
  return {
    itemId: evidence.itemId,
    inputIndex: evidence.inputIndex,
    sourceEffectIds: evidence.sourceEffectIds,
    dependsOnItemIds: evidence.dependsOnItemIds,
    before,
    after,
    applicationEffects: applicationEffects as RestoreEvidenceApplicationEffect[]
  };
}

function isCreatedNodeTemplate(evidence: DecodedRestoreItemEvidence): boolean {
  const createdId = evidence.after.node?.id;
  return evidence.before.node === null
    && createdId?.type === "source-effect-output"
    && evidence.sourceEffectIds.includes(createdId.effectId);
}

function resolveSnapshot(
  snapshot: DecodedRestoreEvidenceSnapshot,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestoreEvidenceSnapshot | undefined {
  const node = snapshot.node === null
    ? null
    : resolveNodeFact(snapshot.node, effectsById);
  const parents = snapshot.parents.map((parent) => resolveParentFact(parent, effectsById));
  if (node === undefined || parents.some((parent) => parent === undefined)) return undefined;
  return { node, parents: parents as RestoreParentFact[] };
}

function resolveNodeFact(
  node: DecodedRestoreNodeFact,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestoreNodeFact | undefined {
  const id = resolveNativeReference(node.id, effectsById);
  const parentId = node.parentId === undefined
    ? undefined
    : resolveNativeReference(node.parentId, effectsById);
  if (!id || (node.parentId !== undefined && !parentId)) return undefined;
  return {
    id,
    kind: node.kind,
    title: node.title,
    ...(node.url === undefined ? {} : { url: node.url }),
    ...(parentId === undefined ? {} : { parentId }),
    ...(node.index === undefined ? {} : { index: node.index })
  };
}

function resolveParentFact(
  parent: DecodedRestoreParentFact,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestoreParentFact | undefined {
  const id = resolveNativeReference(parent.id, effectsById);
  if (!id) return undefined;
  const childIds: string[] = [];
  for (const reference of parent.childIds) {
    const childId = resolveNativeReference(reference, effectsById);
    if (childId !== undefined) {
      childIds.push(childId);
      continue;
    }
    if (isUnresolvedSourceEffectOutput(reference, effectsById)) continue;
    return undefined;
  }
  return { id, childIds };
}

function isUnresolvedSourceEffectOutput(
  reference: RestoreEvidenceReference,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): boolean {
  if (reference.type !== "source-effect-output") return false;
  const effect = effectsById.get(reference.effectId);
  return effect !== undefined && effect.state !== "succeeded";
}

function resolveApplicationEffect(
  effect: DecodedRestoreEvidenceApplicationEffect,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestoreEvidenceApplicationEffect | undefined {
  if (effect.type === "create-node") {
    const parent = resolvePlanReference(effect.parent, effectsById);
    return parent ? { ...effect, parent } : undefined;
  }
  if (effect.type === "move-node") {
    const node = resolvePlanReference(effect.node, effectsById);
    const parent = resolvePlanReference(effect.parent, effectsById);
    return node && parent ? { ...effect, node, parent } : undefined;
  }
  const node = resolvePlanReference(effect.node, effectsById);
  return node ? { ...effect, node } : undefined;
}

function resolvePlanReference(
  reference: RestoreEvidenceReference,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): RestorePlanReference | undefined {
  if (reference.type !== "source-effect-output") return reference;
  const nativeId = resolveNativeReference(reference, effectsById);
  return nativeId ? { type: "native-id", id: nativeId } : undefined;
}

function resolveNativeReference(
  reference: RestoreEvidenceReference,
  effectsById: ReadonlyMap<string, RecoveryEffectCheckpoint>
): string | undefined {
  if (reference.type === "native-id") return reference.id;
  if (reference.type === "restore-effect-output") return undefined;
  const effect = effectsById.get(reference.effectId);
  return effect?.state === "succeeded"
    && isObject(effect.output)
    && isNonEmptyString(effect.output.nativeId)
    ? effect.output.nativeId
    : undefined;
}

function decodeRestoreItems(value: unknown): readonly DecodedRestoreItemEvidence[] | undefined {
  if (!isObject(value) || !Array.isArray(value.restoreItems) || value.restoreItems.length === 0) {
    return undefined;
  }
  const decoded = value.restoreItems.map(decodeRestoreItem);
  return decoded.some((item) => item === undefined)
    ? undefined
    : decoded as DecodedRestoreItemEvidence[];
}

function decodeRestoreItem(value: unknown): DecodedRestoreItemEvidence | undefined {
  if (!isObject(value)
    || !isNonEmptyString(value.itemId)
    || !isIndex(value.inputIndex)
    || !isStringArray(value.sourceEffectIds)
    || value.sourceEffectIds.length === 0
    || !isStringArray(value.dependsOnItemIds)
    || !Array.isArray(value.applicationEffects)) {
    return undefined;
  }
  const before = decodeSnapshot(value.before);
  const after = decodeSnapshot(value.after);
  const applicationEffects = value.applicationEffects.map(decodeApplicationEffect);
  if (!before || !after || applicationEffects.length === 0
    || applicationEffects.some((effect) => effect === undefined)) {
    return undefined;
  }
  return {
    itemId: value.itemId,
    inputIndex: value.inputIndex,
    sourceEffectIds: value.sourceEffectIds,
    dependsOnItemIds: value.dependsOnItemIds,
    before,
    after,
    applicationEffects: applicationEffects as DecodedRestoreEvidenceApplicationEffect[]
  };
}

function decodeSnapshot(value: unknown): DecodedRestoreEvidenceSnapshot | undefined {
  if (!isObject(value) || !("node" in value) || !Array.isArray(value.parents)) return undefined;
  const node = value.node === null ? null : decodeNode(value.node);
  const parents = value.parents.map(decodeParent);
  if (node === undefined || parents.some((parent) => parent === undefined)) return undefined;
  return { node, parents: parents as DecodedRestoreParentFact[] };
}

function decodeNode(value: unknown): DecodedRestoreNodeFact | undefined {
  if (!isObject(value)
    || !isNodeKind(value.kind)
    || typeof value.title !== "string"
    || ("url" in value && typeof value.url !== "string")
    || ("index" in value && !isIndex(value.index))) {
    return undefined;
  }
  const id = decodeEvidenceReference(value.id);
  const parentId = value.parentId === undefined ? undefined : decodeEvidenceReference(value.parentId);
  if (!id || (value.parentId !== undefined && !parentId)) return undefined;
  return {
    id,
    kind: value.kind,
    title: value.title,
    ...(value.url === undefined ? {} : { url: value.url as string }),
    ...(parentId === undefined ? {} : { parentId }),
    ...(value.index === undefined ? {} : { index: value.index as number })
  };
}

function decodeParent(value: unknown): DecodedRestoreParentFact | undefined {
  if (!isObject(value) || !Array.isArray(value.childIds)) return undefined;
  const id = decodeEvidenceReference(value.id);
  const childIds = value.childIds.map(decodeEvidenceReference);
  return id && childIds.every((childId) => childId !== undefined)
    ? { id, childIds: childIds as RestoreEvidenceReference[] }
    : undefined;
}

function decodeApplicationEffect(value: unknown): DecodedRestoreEvidenceApplicationEffect | undefined {
  if (!isObject(value) || !isNonEmptyString(value.id)) return undefined;
  if (value.type === "create-node") {
    const parent = decodeEvidenceReference(value.parent);
    if (!parent
      || (value.kind !== "bookmark" && value.kind !== "folder")
      || typeof value.title !== "string"
      || ("url" in value && typeof value.url !== "string")
      || ("index" in value && !isIndex(value.index))) {
      return undefined;
    }
    return {
      id: value.id,
      type: "create-node",
      kind: value.kind,
      title: value.title,
      ...(value.url === undefined ? {} : { url: value.url as string }),
      parent,
      ...(value.index === undefined ? {} : { index: value.index as number })
    };
  }
  if (value.type === "move-node") {
    const node = decodeEvidenceReference(value.node);
    const parent = decodeEvidenceReference(value.parent);
    if (!node || !parent || ("index" in value && !isIndex(value.index))) return undefined;
    return {
      id: value.id,
      type: "move-node",
      node,
      parent,
      ...(value.index === undefined ? {} : { index: value.index as number })
    };
  }
  if (value.type === "update-node") {
    const node = decodeEvidenceReference(value.node);
    if (!node
      || ("title" in value && typeof value.title !== "string")
      || ("url" in value && typeof value.url !== "string")
      || (value.title === undefined && value.url === undefined)) {
      return undefined;
    }
    return {
      id: value.id,
      type: "update-node",
      node,
      ...(value.title === undefined ? {} : { title: value.title as string }),
      ...(value.url === undefined ? {} : { url: value.url as string })
    };
  }
  if (value.type === "remove-node") {
    const node = decodeEvidenceReference(value.node);
    return node ? { id: value.id, type: "remove-node", node } : undefined;
  }
  return undefined;
}

function decodeEvidenceReference(value: unknown): RestoreEvidenceReference | undefined {
  if (isNonEmptyString(value)) return { type: "native-id", id: value };
  if (isObject(value)
    && value.type === "source-effect-output"
    && isNonEmptyString(value.effectId)) {
    return { type: "source-effect-output", effectId: value.effectId };
  }
  return decodeReference(value);
}

function decodeReference(value: unknown): RestorePlanReference | undefined {
  if (!isObject(value)) return undefined;
  if (value.type === "native-id" && isNonEmptyString(value.id)) {
    return { type: "native-id", id: value.id };
  }
  if (value.type === "restore-effect-output" && isNonEmptyString(value.effectId)) {
    return { type: "restore-effect-output", effectId: value.effectId };
  }
  return undefined;
}

function stableToken(value: unknown): string {
  const canonical = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= BigInt(canonical.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return `restore-v1-${hash.toString(16).padStart(16, "0")}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const object = value as Readonly<Record<string, unknown>>;
  return `{${Object.keys(object).sort().map((key) => (
    `${JSON.stringify(key)}:${stableStringify(object[key])}`
  )).join(",")}}`;
}

function equalStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}

function isIndex(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isNodeKind(value: unknown): value is RestoreNodeFact["kind"] {
  return value === "bookmark" || value === "folder" || value === "separator";
}
