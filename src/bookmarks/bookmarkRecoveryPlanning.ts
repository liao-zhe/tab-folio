import type {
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

export type RecoveryPlannedNativeEffect = Readonly<{
  id: string;
  kind: "create" | "update" | "move" | "remove";
}>;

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

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [nodeFact],
        parents: [
          { id: sourceParentId, childIds: sourceSiblingIds },
          { id: destinationParentId, childIds: destinationSiblingIds }
        ]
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

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({ nodes: [nodeFact] }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [{ ...nodeFact, title: step.title }]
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

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        parents: [{ id: parent.id, childIds: siblingIds }]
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
  }

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({ parents: preOperationParents }),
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

  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        nodes: [nodeFact],
        parents: [{ id: source.parentId, childIds: siblingIds }]
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: [{ ...nodeFact, index: expectedIndex }],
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

function insertionIndex(step: NativeTreeMovePlanStep, siblingCount: number): number {
  if (step.index === undefined) return siblingCount;
  return Math.max(0, Math.min(step.index, siblingCount));
}

function recoveryJson(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
