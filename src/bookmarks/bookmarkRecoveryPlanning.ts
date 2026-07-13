import type {
  BookmarkDeleteBatchPlan,
  BookmarkMutationPlan,
  BookmarkSavePlan,
  CanonicalTree,
  CategoryFolderPlan,
  NativeTreePlanReference,
  NativeTreeMovePlanStep
} from "./canonicalTree";
import type {
  RecoveryJsonValue,
  RecoveryRecordDraft
} from "../recovery/recoveryRepository";
import type { RestoreItemEvidence } from "./bookmarkRestorePreview";

export type RecoveryPlannedNativeEffect = Readonly<{
  id: string;
  kind: "create" | "update" | "move" | "remove";
}>;

export type BookmarkMoveBatchPlanStep =
  | Readonly<{
      id: string;
      type: "create-folder";
      forInputIndex: number;
      parent: Extract<NativeTreePlanReference, { type: "native-id" }>;
      title: string;
      bindAs: "uncategorized-folder";
    }>
  | Readonly<{
      id: string;
      type: "move-bookmark";
      inputIndex: number;
      bookmarkId: string;
      parent: NativeTreePlanReference;
    }>;

export type BookmarkMoveBatchPlanItem =
  | Readonly<{
      inputIndex: number;
      status: "planned";
      bookmarkId: string;
      stepId: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "unchanged";
      bookmarkId: string;
      parent: NativeTreePlanReference;
    }>
  | Readonly<{
      inputIndex: number;
      status: "rejected";
      bookmarkId: string;
      code: string;
    }>
  | Readonly<{
      inputIndex: number;
      status: "not-attempted";
      bookmarkId: string;
      code: "batch-stopped" | "uncategorized-folder-unavailable";
      diagnostic: string;
    }>;

export type BookmarkMoveBatchRecoveryPlan = Readonly<{
  operation: "move-bookmarks" | "apply-classification-preview-compatibility";
  mode: "manual" | "classification";
  categoryHomeId?: string;
  items: readonly BookmarkMoveBatchPlanItem[];
  steps: readonly BookmarkMoveBatchPlanStep[];
}>;

export function createBookmarkMoveBatchRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: BookmarkMoveBatchRecoveryPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.steps.length === 0) {
    throw new Error("Bookmark move batch recovery requires at least one native effect");
  }

  const nodes = new Map<string, ReturnType<typeof nativeNodeFact>>();
  const parents = new Map<string, Readonly<{
    id: string;
    title: string;
    childIds: readonly string[];
  }>>();
  const captureParent = (parentId: string) => {
    if (parents.has(parentId)) return;
    const parent = input.canonical.node(parentId);
    if (!parent || parent.kind !== "folder") {
      throw new Error("A planned bookmark move batch parent is unavailable");
    }
    parents.set(parentId, {
      id: parent.id,
      title: parent.title,
      childIds: input.canonical.childrenOf(parent.id).map((child) => child.id)
    });
  };

  for (const step of input.plan.steps) {
    if (step.type === "create-folder") {
      captureParent(step.parent.id);
      continue;
    }
    const node = input.canonical.node(step.bookmarkId);
    if (!node || node.kind !== "bookmark" || !node.parentId) {
      throw new Error("A planned bookmark move batch source is unavailable");
    }
    nodes.set(node.id, nativeNodeFact(node));
    captureParent(node.parentId);
    if (step.parent.type === "native-id") captureParent(step.parent.id);
  }

  const expectedChildren = new Map<string, Array<string | NativeTreePlanReference>>(
    [...parents.values()].map((parent) => [parent.id, [...parent.childIds]])
  );
  const logicalParent = new Map(
    [...nodes.values()].flatMap((node) => node.parentId ? [[node.id, node.parentId] as const] : [])
  );
  const expectedNodes = new Map<string, Readonly<Record<string, unknown>>>();
  const createdFolderReferences: Array<Readonly<{
    reference: Extract<NativeTreePlanReference, { type: "step-output" }>;
    parentId: string;
    title: string;
    index: number;
  }>> = [];

  for (const step of input.plan.steps) {
    if (step.type === "create-folder") {
      const reference = stepOutputReference(step.id);
      const parentChildren = expectedChildren.get(step.parent.id);
      if (!parentChildren) throw new Error("The planned folder parent facts are unavailable");
      const index = parentChildren.length;
      parentChildren.push(reference);
      expectedChildren.set(referenceKey(reference), []);
      expectedNodes.set(referenceKey(reference), {
        id: reference,
        kind: "folder",
        title: step.title,
        parentId: step.parent.id,
        index
      });
      createdFolderReferences.push({
        reference,
        parentId: step.parent.id,
        title: step.title,
        index
      });
      continue;
    }

    const source = nodes.get(step.bookmarkId);
    const currentParent = logicalParent.get(step.bookmarkId);
    if (!source || !currentParent) {
      throw new Error("The planned bookmark move batch source facts are unavailable");
    }
    const currentChildren = expectedChildren.get(currentParent);
    if (currentChildren) {
      const sourceIndex = currentChildren.findIndex((child) => child === step.bookmarkId);
      if (sourceIndex >= 0) currentChildren.splice(sourceIndex, 1);
    }
    const destinationKey = referenceKey(step.parent);
    const destinationChildren = expectedChildren.get(destinationKey);
    if (!destinationChildren) {
      throw new Error("The planned bookmark move batch destination facts are unavailable");
    }
    const index = destinationChildren.length;
    destinationChildren.push(step.bookmarkId);
    logicalParent.set(step.bookmarkId, destinationKey);
    expectedNodes.set(step.bookmarkId, {
      ...source,
      parentId: planReferenceValue(step.parent),
      index
    });
  }

  const expectedParents = [
    ...[...parents].map(([id]) => ({ id, childIds: expectedChildren.get(id) ?? [] })),
    ...createdFolderReferences.map(({ reference }) => ({
      id: reference,
      childIds: expectedChildren.get(referenceKey(reference)) ?? []
    }))
  ];
  const inverseEffects = [
    ...[...nodes.values()].map((node, index) => ({
      id: `restore-step-${index + 1}`,
      type: "move-node",
      nodeId: node.id,
      parent: { type: "native-id", id: node.parentId },
      ...(node.index === undefined ? {} : { index: node.index })
    })),
    ...createdFolderReferences.map(({ reference }, index) => ({
      id: `remove-created-folder-${index + 1}`,
      type: "remove-node",
      nodeId: reference
    }))
  ];
  const finalMoveSteps = input.plan.steps.filter(
    (step, stepIndex): step is Extract<BookmarkMoveBatchPlanStep, { type: "move-bookmark" }> => (
      step.type === "move-bookmark"
      && !input.plan.steps.slice(stepIndex + 1).some((later) => (
        later.type === "move-bookmark" && later.bookmarkId === step.bookmarkId
      ))
    )
  );
  const moveRestoreItems = finalMoveSteps.map((step) => {
    const source = nodes.get(step.bookmarkId);
    const destinationChildren = expectedChildren.get(referenceKey(step.parent));
    const expectedIndex = destinationChildren?.findIndex((child) => child === step.bookmarkId) ?? -1;
    if (!source || !source.parentId || expectedIndex < 0) {
      throw new Error("The planned bookmark move Restore evidence is unavailable");
    }
    return {
      itemId: `move-bookmark:${step.inputIndex}`,
      inputIndex: step.inputIndex,
      sourceEffectIds: input.plan.steps.flatMap((candidate) => (
        candidate.type === "move-bookmark" && candidate.bookmarkId === step.bookmarkId
          ? [candidate.id]
          : []
      )),
      dependsOnItemIds: [],
      before: { node: source, parents: [] },
      after: {
        node: {
          ...source,
          parentId: restoreEvidenceReference(step.parent),
          index: expectedIndex
        },
        parents: []
      },
      applicationEffects: [
        {
          id: `restore-move:${step.inputIndex}`,
          type: "move-node",
          node: { type: "native-id", id: source.id },
          parent: { type: "native-id", id: source.parentId },
          ...(source.index === undefined ? {} : { index: source.index })
        }
      ]
    };
  });
  const moveItemIdsByStepId = new Map(
    finalMoveSteps.map((step) => [step.id, `move-bookmark:${step.inputIndex}`] as const)
  );
  const highestInputIndex = Math.max(
    -1,
    ...input.plan.items.map((item) => item.inputIndex),
    ...input.plan.steps.map((step) => step.type === "move-bookmark"
      ? step.inputIndex
      : step.forInputIndex)
  );
  const createdFolderRestoreItems = createdFolderReferences.map((folder, index) => ({
    itemId: `${input.plan.operation}:uncategorized-folder`,
    inputIndex: highestInputIndex + index + 1,
    sourceEffectIds: [folder.reference.stepId],
    dependsOnItemIds: finalMoveSteps.flatMap((step) => (
      step.parent.type === "step-output"
      && step.parent.stepId === folder.reference.stepId
        ? [moveItemIdsByStepId.get(step.id) as string]
        : []
    )),
    before: { node: null, parents: [] },
    after: {
      node: {
        id: sourceEffectOutput(folder.reference.stepId),
        kind: "folder",
        title: folder.title,
        parentId: folder.parentId,
        index: folder.index
      },
      parents: []
    },
    applicationEffects: [{
      id: `remove-created-folder:${index}`,
      type: "remove-node",
      node: sourceEffectOutput(folder.reference.stepId)
    }]
  }));
  const restoreItems = [...moveRestoreItems, ...createdFolderRestoreItems];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [...nodes.values()],
        parents: [...parents.values()],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [...expectedNodes.values()],
        parents: expectedParents
      }),
      inversePlan: recoveryJson({ effects: inverseEffects }),
      effectIds: input.plan.steps.map((step) => step.id)
    },
    effects: input.plan.steps.map((step) => ({
      id: step.id,
      kind: step.type === "create-folder" ? "create" as const : "move" as const
    }))
  };
}

export function createBookmarkDeleteRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: BookmarkDeleteBatchPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  const planned: Extract<
    BookmarkDeleteBatchPlan["items"][number],
    { status: "planned" }
  >[] = [];
  for (const item of input.plan.items) {
    if (item.status === "rejected") break;
    planned.push(item);
  }
  if (planned.length === 0) {
    throw new Error("Bookmark deletion recovery requires at least one planned remove");
  }

  const nodes = new Map<string, ReturnType<typeof nativeNodeFact>>();
  const parents = new Map<string, Readonly<{
    id: string;
    title: string;
    childIds: readonly string[];
  }>>();
  for (const item of planned) {
    const node = input.canonical.node(item.bookmarkId);
    if (!node || node.kind !== "bookmark" || !node.parentId) {
      throw new Error("The planned bookmark deletion source is unavailable");
    }
    nodes.set(node.id, nativeNodeFact(node));
    const parent = input.canonical.node(node.parentId);
    if (!parent || parent.kind !== "folder") {
      throw new Error("The planned bookmark deletion parent is unavailable");
    }
    parents.set(parent.id, {
      id: parent.id,
      title: parent.title,
      childIds: input.canonical.childrenOf(parent.id).map((child) => child.id)
    });
  }

  const removedIds = new Set(nodes.keys());
  const effectIds = planned.map((item) => `delete-step-${item.inputIndex + 1}`);
  const restoreItems = planned.map<RestoreItemEvidence>((item) => {
    const node = nodes.get(item.bookmarkId);
    if (!node || !node.parentId) {
      throw new Error("The planned bookmark deletion Restore evidence is unavailable");
    }
    const parent = parents.get(node.parentId);
    if (!parent) {
      throw new Error("The planned bookmark deletion parent evidence is unavailable");
    }
    const sourceEffectId = `delete-step-${item.inputIndex + 1}`;
    return {
      itemId: `delete-bookmark:${item.inputIndex}`,
      inputIndex: item.inputIndex,
      sourceEffectIds: [sourceEffectId],
      dependsOnItemIds: [],
      before: {
        node,
        parents: [{ id: parent.id, childIds: parent.childIds }]
      },
      after: {
        node: null,
        parents: [{
          id: parent.id,
          childIds: parent.childIds.filter((childId) => childId !== node.id)
        }]
      },
      applicationEffects: [
        {
          id: `restore-bookmark:${item.inputIndex}`,
          type: "create-node",
          kind: "bookmark",
          title: node.title,
          ...(node.url === undefined ? {} : { url: node.url }),
          parent: { type: "native-id", id: node.parentId },
          ...(node.index === undefined ? {} : { index: node.index })
        }
      ]
    };
  });
  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [...nodes.values()],
        parents: [...parents.values()],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [],
        parents: [...parents.values()].map(({ id, childIds }) => ({
          id,
          childIds: childIds.filter((childId) => !removedIds.has(childId))
        }))
      }),
      inversePlan: recoveryJson({
        effects: [...nodes.values()].map((node, index) => ({
          id: `restore-step-${index + 1}`,
          type: "create-node",
          node
        }))
      }),
      effectIds
    },
    effects: effectIds.map((id) => ({ id, kind: "remove" as const }))
  };
}

export function createBookmarkMoveRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: BookmarkMutationPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "move-bookmark" || input.plan.steps.length !== 1) {
    throw new Error("Direct bookmark move recovery requires one canonical move step");
  }
  const step = input.plan.steps[0];
  const source = input.canonical.node(step.nodeId);
  if (!source || source.kind !== "bookmark" || !source.parentId) {
    throw new Error("The planned bookmark move source is unavailable");
  }
  if (step.parent.type !== "native-id") {
    throw new Error("The planned bookmark move destination must have a native id");
  }

  const sourceParentId = source.parentId;
  const destinationParentId = step.parent.id;
  const sourceSiblingIds = input.canonical.childrenOf(sourceParentId).map((node) => node.id);
  const destinationSiblingIds = input.canonical.childrenOf(destinationParentId).map((node) => node.id);
  const expectedSourceSiblingIds = sourceSiblingIds.filter((id) => id !== source.id);
  const expectedDestinationSiblingIds = [...destinationSiblingIds];
  const expectedIndex = insertionIndex(step, expectedDestinationSiblingIds.length);
  expectedDestinationSiblingIds.splice(expectedIndex, 0, source.id);

  const nodeFact = {
    id: source.id,
    kind: source.kind,
    title: source.title,
    ...(source.url === undefined ? {} : { url: source.url }),
    parentId: sourceParentId,
    ...(source.index === undefined ? {} : { index: source.index })
  } as const;
  const expectedNodeFact = {
    ...nodeFact,
    parentId: destinationParentId,
    index: expectedIndex
  } as const;
  const inversePlan = {
    effects: [
      {
        id: "undo-step-1",
        type: "move-node",
        nodeId: source.id,
        parent: { type: "native-id", id: sourceParentId },
        ...(source.index === undefined ? {} : { index: source.index })
      }
    ]
  } as const;
  const restoreItems: RestoreItemEvidence[] = [
    {
      itemId: "move-bookmark:0",
      inputIndex: 0,
      sourceEffectIds: [step.id],
      dependsOnItemIds: [],
      before: { node: nodeFact, parents: [] },
      after: { node: expectedNodeFact, parents: [] },
      applicationEffects: [
        {
          id: "restore-move:0",
          type: "move-node",
          node: { type: "native-id", id: source.id },
          parent: { type: "native-id", id: sourceParentId },
          ...(source.index === undefined ? {} : { index: source.index })
        }
      ]
    }
  ];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [nodeFact],
        parents: [
          { id: sourceParentId, childIds: sourceSiblingIds },
          { id: destinationParentId, childIds: destinationSiblingIds }
        ],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [expectedNodeFact],
        parents: [
          { id: sourceParentId, childIds: expectedSourceSiblingIds },
          { id: destinationParentId, childIds: expectedDestinationSiblingIds }
        ]
      }),
      inversePlan: recoveryJson(inversePlan),
      effectIds: input.plan.steps.map((planStep) => planStep.id)
    },
    effects: input.plan.steps.map((planStep) => ({ id: planStep.id, kind: "move" as const }))
  };
}

export function createCategoryFolderRenameRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: CategoryFolderPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "rename-category-folder" || input.plan.steps.length !== 1) {
    throw new Error("Category Folder rename recovery requires one canonical update step");
  }
  const step = input.plan.steps[0];
  if (step.type !== "update-folder-title") {
    throw new Error("Category Folder rename recovery requires an update-folder-title step");
  }
  const folder = input.canonical.node(step.folderId);
  if (!folder || folder.kind !== "folder" || !folder.parentId) {
    throw new Error("The planned Category Folder rename source is unavailable");
  }
  const nodeFact = {
    id: folder.id,
    kind: folder.kind,
    title: folder.title,
    parentId: folder.parentId,
    ...(folder.index === undefined ? {} : { index: folder.index })
  } as const;
  const expectedNodeFact = { ...nodeFact, title: step.title } as const;
  const restoreItems: RestoreItemEvidence[] = [
    {
      itemId: "rename-category-folder:0",
      inputIndex: 0,
      sourceEffectIds: [step.id],
      dependsOnItemIds: [],
      before: { node: nodeFact, parents: [] },
      after: { node: expectedNodeFact, parents: [] },
      applicationEffects: [
        {
          id: "restore-title:0",
          type: "update-node",
          node: { type: "native-id", id: folder.id },
          title: folder.title
        }
      ]
    }
  ];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({ nodes: [nodeFact], restoreItems }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [expectedNodeFact]
      }),
      inversePlan: recoveryJson({
        effects: [
          {
            id: "undo-step-1",
            type: "update-node",
            nodeId: folder.id,
            title: folder.title
          }
        ]
      }),
      effectIds: [step.id]
    },
    effects: [{ id: step.id, kind: "update" }]
  };
}

export function createCategoryFolderCreateRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: CategoryFolderPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "create-category-folder" || input.plan.steps.length !== 1) {
    throw new Error("Category Folder create recovery requires one canonical create step");
  }
  const step = input.plan.steps[0];
  if (step.type !== "create-folder" || step.parent.type !== "native-id") {
    throw new Error("Category Folder create recovery requires a native-parent create-folder step");
  }

  const parent = input.canonical.node(step.parent.id);
  if (!parent || parent.kind !== "folder") {
    throw new Error("The planned Category Folder create parent is unavailable");
  }
  const reference = stepOutputReference(step.id);
  const siblingIds = input.canonical.childrenOf(parent.id).map((node) => node.id);
  const expectedNode = {
    id: reference,
    kind: "folder",
    title: step.title,
    parentId: parent.id,
    index: siblingIds.length
  } as const;
  const restoreItems = [{
    itemId: "create-category-folder:0",
    inputIndex: 0,
    sourceEffectIds: [step.id],
    dependsOnItemIds: [],
    before: { node: null, parents: [] },
    after: {
      node: {
        ...expectedNode,
        id: sourceEffectOutput(step.id)
      },
      parents: []
    },
    applicationEffects: [{
      id: "remove-created-category-folder",
      type: "remove-node",
      node: sourceEffectOutput(step.id)
    }]
  }];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        parents: [{ id: parent.id, childIds: siblingIds }],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [expectedNode],
        parents: [
          { id: parent.id, childIds: [...siblingIds, reference] },
          { id: reference, childIds: [] }
        ]
      }),
      inversePlan: recoveryJson({
        effects: [
          {
            id: "undo-step-1",
            type: "remove-node",
            nodeId: reference
          }
        ]
      }),
      effectIds: [step.id]
    },
    effects: [{ id: step.id, kind: "create" }]
  };
}

export function createCategoryFolderDeleteRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: CategoryFolderPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (
    input.plan.operation !== "delete-category-folder"
    || input.plan.completion.type !== "category-folder-delete"
    || input.plan.steps.length === 0
  ) {
    throw new Error("Category Folder deletion recovery requires a canonical delete Plan");
  }

  const source = input.canonical.node(input.plan.completion.folderId);
  if (!source || source.kind !== "folder" || !source.parentId) {
    throw new Error("The planned Category Folder deletion source is unavailable");
  }
  const nodes = new Map<string, ReturnType<typeof nativeNodeFact>>([
    [source.id, nativeNodeFact(source)]
  ]);
  const parents = new Map<string, Readonly<{
    id: string;
    title: string;
    childIds: readonly string[];
  }>>();
  const captureParent = (id: string) => {
    if (parents.has(id)) return;
    const parent = input.canonical.node(id);
    if (!parent || parent.kind !== "folder") {
      throw new Error("A planned Category Folder deletion parent is unavailable");
    }
    parents.set(id, {
      id,
      title: parent.title,
      childIds: input.canonical.childrenOf(id).map((child) => child.id)
    });
  };
  captureParent(source.parentId);
  captureParent(source.id);

  for (const step of input.plan.steps) {
    if (step.type === "move-node") {
      const moved = input.canonical.node(step.nodeId);
      if (!moved || !moved.parentId) {
        throw new Error("A planned Category Folder child is unavailable");
      }
      nodes.set(moved.id, nativeNodeFact(moved));
      captureParent(moved.parentId);
      if (step.parent.type === "native-id") captureParent(step.parent.id);
    } else if (step.type === "create-folder" && step.parent.type === "native-id") {
      captureParent(step.parent.id);
    }
  }

  const effects = input.plan.steps.map<RecoveryPlannedNativeEffect>((step) => ({
    id: step.id,
    kind: step.type === "create-folder"
      ? "create"
      : step.type === "update-folder-title"
        ? "update"
        : step.type === "move-node"
          ? "move"
          : "remove"
  }));

  const movedSteps = input.plan.steps.filter((step) => step.type === "move-node");
  const removeStep = input.plan.steps.find((step) => step.type === "remove-empty-folder");
  if (!removeStep) {
    throw new Error("Category Folder deletion recovery requires a remove step");
  }
  const sourceNode = nativeNodeFact(source);
  const sourceRestoreItem = {
    itemId: "delete-category-folder:folder",
    inputIndex: 0,
    sourceEffectIds: [...movedSteps.map((step) => step.id), removeStep.id],
    dependsOnItemIds: [],
    before: {
      node: sourceNode,
      parents: [{
        id: source.id,
        childIds: input.canonical.childrenOf(source.id).map((child) => child.id)
      }]
    },
    after: { node: null, parents: [] },
    applicationEffects: [{
      id: "restore-category-folder",
      type: "create-node",
      kind: "folder",
      title: source.title,
      parent: { type: "native-id", id: source.parentId },
      ...(source.index === undefined ? {} : { index: source.index })
    }]
  };
  const childRestoreItems = movedSteps.map((step, index) => {
    const child = nodes.get(step.nodeId);
    if (!child || !child.parentId) {
      throw new Error("A planned Category Folder child Restore fact is unavailable");
    }
    const destinationBaseIndex = step.parent.type === "native-id"
      ? input.canonical.childrenOf(step.parent.id).length
      : 0;
    const earlierMovesToDestination = movedSteps.slice(0, index).filter(
      (earlier) => referenceKey(earlier.parent) === referenceKey(step.parent)
    ).length;
    return {
      itemId: `delete-category-folder:child:${index}`,
      inputIndex: index + 1,
      sourceEffectIds: [step.id],
      dependsOnItemIds: [sourceRestoreItem.itemId],
      before: { node: child, parents: [] },
      after: {
        node: {
          ...child,
          parentId: restoreEvidenceReference(step.parent),
          index: destinationBaseIndex + earlierMovesToDestination
        },
        parents: []
      },
      applicationEffects: [{
        id: `restore-category-child:${index}`,
        type: "move-node",
        node: { type: "native-id", id: child.id },
        parent: restoreEffectOutput("restore-category-folder"),
        ...(child.index === undefined ? {} : { index: child.index })
      }]
    };
  });
  const createTransferStep = input.plan.steps.find(
    (step): step is Extract<CategoryFolderPlan["steps"][number], { type: "create-folder" }> => (
      step.type === "create-folder" && step.bindAs === "uncategorized-folder"
    )
  );
  const transferRestoreItems = createTransferStep ? [{
    itemId: "delete-category-folder:transfer-folder",
    inputIndex: childRestoreItems.length + 1,
    sourceEffectIds: [createTransferStep.id],
    dependsOnItemIds: childRestoreItems.map((item) => item.itemId),
    before: { node: null, parents: [] },
    after: {
      node: {
        id: sourceEffectOutput(createTransferStep.id),
        kind: "folder",
        title: createTransferStep.title,
        parentId: createTransferStep.parent.type === "native-id"
          ? createTransferStep.parent.id
          : sourceEffectOutput(createTransferStep.parent.stepId),
        index: Math.max(
          0,
          input.canonical.childrenOf(input.plan.categoryHomeId).length - 1
        )
      },
      parents: []
    },
    applicationEffects: [{
      id: "remove-transfer-folder",
      type: "remove-node",
      node: sourceEffectOutput(createTransferStep.id)
    }]
  }] : [];
  const restoreItems = [sourceRestoreItem, ...childRestoreItems, ...transferRestoreItems];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [...nodes.values()],
        parents: [...parents.values()],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        removedNodeIds: [source.id],
        movedNodeIds: input.plan.steps
          .filter((step) => step.type === "move-node")
          .map((step) => step.nodeId)
      }),
      inversePlan: recoveryJson({
        effects: [
          {
            id: "restore-folder",
            type: "create-node",
            node: nativeNodeFact(source)
          },
          ...input.plan.steps
            .filter((step) => step.type === "move-node")
            .map((step, index) => ({
              id: `restore-child-${index + 1}`,
              type: "move-node",
              nodeId: step.nodeId,
              parent: { type: "step-output", stepId: "restore-folder" }
            }))
        ]
      }),
      effectIds: effects.map((effect) => effect.id)
    },
    effects
  };
}

export function createCategoryFolderReorderRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: CategoryFolderPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "reorder-category-folder" || input.plan.steps.length !== 1) {
    throw new Error("Category Folder reorder recovery requires one canonical move step");
  }
  const step = input.plan.steps[0];
  if (step.type !== "move-node" || step.parent.type !== "native-id") {
    throw new Error("Category Folder reorder recovery requires a native-parent move-node step");
  }
  return createSiblingReorderRecoveryDraft({
    id: input.id,
    canonical: input.canonical,
    plan: input.plan,
    step,
    expectedKind: "folder",
    unavailableMessage: "The planned Category Folder reorder source is unavailable"
  });
}

export function createBookmarkReorderRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: BookmarkMutationPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "reorder-bookmark" || input.plan.steps.length !== 1) {
    throw new Error("Bookmark reorder recovery requires one canonical move step");
  }
  const step = input.plan.steps[0];
  if (step.parent.type !== "native-id") {
    throw new Error("Bookmark reorder recovery requires a native-parent move-node step");
  }
  return createSiblingReorderRecoveryDraft({
    id: input.id,
    canonical: input.canonical,
    plan: input.plan,
    step,
    expectedKind: "bookmark",
    unavailableMessage: "The planned bookmark reorder source is unavailable"
  });
}

export function createBookmarkSaveRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: BookmarkSavePlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.plan.operation !== "save-bookmark") {
    throw new Error("Bookmark save recovery requires a canonical save Plan");
  }
  if (input.plan.steps.length < 1 || input.plan.steps.length > 2) {
    throw new Error("Bookmark save recovery requires one or two canonical create steps");
  }

  const bookmarkStep = input.plan.steps[input.plan.steps.length - 1];
  if (bookmarkStep.type !== "create-bookmark") {
    throw new Error("Bookmark save recovery must end with a create-bookmark step");
  }
  const bookmarkReference = stepOutputReference(bookmarkStep.id);
  const inverseEffects: Array<Readonly<{
    id: string;
    type: "remove-node";
    nodeId: NativeTreePlanReference;
  }>> = [
    {
      id: "undo-step-1",
      type: "remove-node",
      nodeId: bookmarkReference
    }
  ];

  let preOperationParents: readonly Readonly<{ id: string; childIds: readonly string[] }>[];
  let expectedNodes: readonly Readonly<Record<string, unknown>>[];
  let expectedParents: readonly Readonly<Record<string, unknown>>[];
  let restoreItems: readonly Readonly<Record<string, unknown>>[];
  if (input.plan.steps.length === 1) {
    if (bookmarkStep.parent.type !== "native-id") {
      throw new Error("A one-step bookmark save requires a native parent");
    }
    const parent = input.canonical.node(bookmarkStep.parent.id);
    if (!parent || parent.kind !== "folder") {
      throw new Error("The planned bookmark save parent is unavailable");
    }
    const siblingIds = input.canonical.childrenOf(parent.id).map((node) => node.id);
    preOperationParents = [{ id: parent.id, childIds: siblingIds }];
    expectedNodes = [
      {
        id: bookmarkReference,
        kind: "bookmark",
        title: bookmarkStep.title,
        url: bookmarkStep.url,
        parentId: parent.id,
        index: siblingIds.length
      }
    ];
    expectedParents = [
      { id: parent.id, childIds: [...siblingIds, bookmarkReference] }
    ];
    restoreItems = [createdBookmarkRestoreItem({
      stepId: bookmarkStep.id,
      title: bookmarkStep.title,
      url: bookmarkStep.url,
      parent: bookmarkStep.parent,
      index: siblingIds.length,
      itemId: "save-bookmark:bookmark",
      inputIndex: 0
    })];
  } else {
    const folderStep = input.plan.steps[0];
    if (
      folderStep.type !== "create-folder"
      || folderStep.parent.type !== "native-id"
      || bookmarkStep.parent.type !== "step-output"
      || bookmarkStep.parent.stepId !== folderStep.id
    ) {
      throw new Error("A two-step bookmark save requires a folder followed by its bookmark");
    }
    const categoryHome = input.canonical.node(folderStep.parent.id);
    if (!categoryHome || categoryHome.kind !== "folder") {
      throw new Error("The planned Uncategorized Folder parent is unavailable");
    }
    const categorySiblingIds = input.canonical.childrenOf(categoryHome.id).map((node) => node.id);
    const folderReference = stepOutputReference(folderStep.id);
    preOperationParents = [{ id: categoryHome.id, childIds: categorySiblingIds }];
    expectedNodes = [
      {
        id: folderReference,
        kind: "folder",
        title: folderStep.title,
        parentId: categoryHome.id,
        index: categorySiblingIds.length
      },
      {
        id: bookmarkReference,
        kind: "bookmark",
        title: bookmarkStep.title,
        url: bookmarkStep.url,
        parentId: folderReference,
        index: 0
      }
    ];
    expectedParents = [
      { id: categoryHome.id, childIds: [...categorySiblingIds, folderReference] },
      { id: folderReference, childIds: [bookmarkReference] }
    ];
    inverseEffects.push({
      id: "undo-step-2",
      type: "remove-node",
      nodeId: folderReference
    });
    restoreItems = [
      createdBookmarkRestoreItem({
        stepId: bookmarkStep.id,
        title: bookmarkStep.title,
        url: bookmarkStep.url,
        parent: bookmarkStep.parent,
        index: 0,
        itemId: "save-bookmark:bookmark",
        inputIndex: 0
      }),
      {
        itemId: "save-bookmark:uncategorized-folder",
        inputIndex: 1,
        sourceEffectIds: [folderStep.id],
        dependsOnItemIds: ["save-bookmark:bookmark"],
        before: { node: null, parents: [] },
        after: {
          node: {
            id: sourceEffectOutput(folderStep.id),
            kind: "folder",
            title: folderStep.title,
            parentId: folderStep.parent.id,
            index: categorySiblingIds.length
          },
          parents: []
        },
        applicationEffects: [{
          id: "remove-saved-uncategorized-folder",
          type: "remove-node",
          node: sourceEffectOutput(folderStep.id)
        }]
      }
    ];
  }

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({ parents: preOperationParents, restoreItems }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: expectedNodes,
        parents: expectedParents
      }),
      inversePlan: recoveryJson({ effects: inverseEffects }),
      effectIds: input.plan.steps.map((step) => step.id)
    },
    effects: input.plan.steps.map((step) => ({ id: step.id, kind: "create" as const }))
  };
}

function createSiblingReorderRecoveryDraft(input: {
  id: string;
  canonical: CanonicalTree;
  plan: CategoryFolderPlan | BookmarkMutationPlan;
  step: NativeTreeMovePlanStep;
  expectedKind: "bookmark" | "folder";
  unavailableMessage: string;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly RecoveryPlannedNativeEffect[];
}> {
  if (input.step.parent.type !== "native-id") {
    throw new Error("Sibling reorder recovery requires a native parent");
  }
  const source = input.canonical.node(input.step.nodeId);
  if (
    !source
    || source.kind !== input.expectedKind
    || source.parentId !== input.step.parent.id
  ) {
    throw new Error(input.unavailableMessage);
  }

  const siblingIds = input.canonical.childrenOf(source.parentId).map((node) => node.id);
  const originalIndex = siblingIds.indexOf(source.id);
  if (originalIndex < 0) throw new Error(input.unavailableMessage);
  const expectedSiblingIds = siblingIds.filter((id) => id !== source.id);
  const expectedIndex = insertionIndex(input.step, expectedSiblingIds.length);
  expectedSiblingIds.splice(expectedIndex, 0, source.id);
  const nodeFact = nativeNodeFact(source);
  const expectedNodeFact = { ...nodeFact, index: expectedIndex };
  const restoreItems: RestoreItemEvidence[] = [
    {
      itemId: `${input.plan.operation}:0`,
      inputIndex: 0,
      sourceEffectIds: [input.step.id],
      dependsOnItemIds: [],
      before: { node: nodeFact, parents: [] },
      after: { node: expectedNodeFact, parents: [] },
      applicationEffects: [
        {
          id: "restore-order:0",
          type: "move-node",
          node: { type: "native-id", id: source.id },
          parent: { type: "native-id", id: source.parentId },
          index: originalIndex
        }
      ]
    }
  ];

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [nodeFact],
        parents: [{ id: source.parentId, childIds: siblingIds }],
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [expectedNodeFact],
        parents: [{ id: source.parentId, childIds: expectedSiblingIds }]
      }),
      inversePlan: recoveryJson({
        effects: [
          {
            id: "undo-step-1",
            type: "move-node",
            nodeId: source.id,
            parent: { type: "native-id", id: source.parentId },
            index: originalIndex
          }
        ]
      }),
      effectIds: [input.step.id]
    },
    effects: [{ id: input.step.id, kind: "move" }]
  };
}

function nativeNodeFact(node: NonNullable<ReturnType<CanonicalTree["node"]>>): Readonly<{
  id: string;
  kind: "bookmark" | "folder" | "separator";
  title: string;
  url?: string;
  parentId?: string;
  index?: number;
}> {
  return {
    id: node.id,
    kind: node.kind,
    title: node.title,
    ...(node.url === undefined ? {} : { url: node.url }),
    ...(node.parentId === undefined ? {} : { parentId: node.parentId }),
    ...(node.index === undefined ? {} : { index: node.index })
  };
}

function stepOutputReference(stepId: string): Readonly<{
  type: "step-output";
  stepId: string;
}> {
  return { type: "step-output", stepId };
}

function sourceEffectOutput(effectId: string): Readonly<{
  type: "source-effect-output";
  effectId: string;
}> {
  return { type: "source-effect-output", effectId };
}

function restoreEffectOutput(effectId: string): Readonly<{
  type: "restore-effect-output";
  effectId: string;
}> {
  return { type: "restore-effect-output", effectId };
}

function restoreEvidenceReference(
  reference: NativeTreePlanReference
): string | ReturnType<typeof sourceEffectOutput> {
  return reference.type === "native-id"
    ? reference.id
    : sourceEffectOutput(reference.stepId);
}

function createdBookmarkRestoreItem(input: {
  stepId: string;
  title: string;
  url: string;
  parent: NativeTreePlanReference;
  index: number;
  itemId: string;
  inputIndex: number;
}): Readonly<Record<string, unknown>> {
  return {
    itemId: input.itemId,
    inputIndex: input.inputIndex,
    sourceEffectIds: [input.stepId],
    dependsOnItemIds: [],
    before: { node: null, parents: [] },
    after: {
      node: {
        id: sourceEffectOutput(input.stepId),
        kind: "bookmark",
        title: input.title,
        url: input.url,
        parentId: restoreEvidenceReference(input.parent),
        index: input.index
      },
      parents: []
    },
    applicationEffects: [{
      id: `remove-created-bookmark:${input.inputIndex}`,
      type: "remove-node",
      node: sourceEffectOutput(input.stepId)
    }]
  };
}

function referenceKey(reference: NativeTreePlanReference): string {
  return reference.type === "native-id"
    ? reference.id
    : `step-output:${reference.stepId}`;
}

function planReferenceValue(
  reference: NativeTreePlanReference
): string | Extract<NativeTreePlanReference, { type: "step-output" }> {
  return reference.type === "native-id" ? reference.id : reference;
}

function insertionIndex(step: NativeTreeMovePlanStep, siblingCount: number): number {
  if (step.index === undefined) return siblingCount;
  return Math.max(0, Math.min(step.index, siblingCount));
}

function recoveryJson(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
