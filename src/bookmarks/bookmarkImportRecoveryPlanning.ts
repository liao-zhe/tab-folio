import {
  canonicalBookmarkUrl,
  type BookmarkSaveDestination,
  type BookmarkSavePlanStep,
  type CanonicalTree,
  type NativeTreePlanReference
} from "./canonicalTree";
import type {
  RecoveryJsonValue,
  RecoveryRecordDraft
} from "../recovery/recoveryRepository";

export type BookmarkImportRecoveryOperation =
  | "apply-import-preview"
  | "apply-import-preview-compatibility";

export type BookmarkImportRecoveryInputItem = Readonly<{
  previewId?: string;
  title: string;
  url: string;
  destination: BookmarkSaveDestination;
}>;

export type BookmarkImportRecoveryReference =
  | Readonly<{ type: "native-id"; id: string }>
  | Readonly<{ type: "source-effect-output"; effectId: string }>;

export type BookmarkImportRecoveryStep =
  | Readonly<{
      id: string;
      type: "create-folder";
      parent: NativeTreePlanReference;
      title: string;
      bindAs: "uncategorized-folder";
    }>
  | Readonly<{
      id: string;
      type: "create-bookmark";
      inputIndex: number;
      previewId?: string;
      parent: NativeTreePlanReference;
      title: string;
      url: string;
      bindAs: "bookmark";
    }>;

export type BookmarkImportRecoveryPlanItem =
  | Readonly<{
      inputIndex: number;
      previewId?: string;
      status: "planned";
      stepId: string;
    }>
  | Readonly<{
      inputIndex: number;
      previewId?: string;
      status: "unchanged";
      code: "bookmark-duplicate";
      duplicate:
        | Readonly<{ type: "native-id"; id: string }>
        | Readonly<{ type: "source-input"; inputIndex: number; previewId?: string }>;
    }>
  | Readonly<{
      inputIndex: number;
      previewId?: string;
      status: "rejected";
      code:
        | "category-home-unavailable"
        | "category-home-invalid"
        | "bookmark-url-invalid"
        | "category-folder-not-found"
        | "destination-not-category-folder"
        | "uncategorized-folder-ambiguous";
      relatedIds: readonly string[];
    }>;

export type BookmarkImportRestoreEvidenceTemplate = Readonly<{
  itemId: string;
  inputIndex: number;
  sourceEffectIds: readonly string[];
  dependsOnItemIds: readonly string[];
  before: Readonly<{
    node: null;
    parents: readonly Readonly<{
      id: BookmarkImportRecoveryReference;
      childIds: readonly BookmarkImportRecoveryReference[];
    }>[];
  }>;
  after: Readonly<{
    node: Readonly<{
      id: BookmarkImportRecoveryReference;
      kind: "bookmark" | "folder";
      title: string;
      url?: string;
      parentId: BookmarkImportRecoveryReference;
      index: number;
    }>;
    parents: readonly Readonly<{
      id: BookmarkImportRecoveryReference;
      childIds: readonly BookmarkImportRecoveryReference[];
    }>[];
  }>;
  applicationEffects: readonly Readonly<{
    id: string;
    type: "remove-node";
    node: BookmarkImportRecoveryReference;
  }>[];
}>;

export type BookmarkImportRecoveryPlan = Readonly<{
  operation: BookmarkImportRecoveryOperation;
  categoryHomeId?: string;
  items: readonly BookmarkImportRecoveryPlanItem[];
  steps: readonly BookmarkImportRecoveryStep[];
  recovery: Readonly<{
    preOperationParents: readonly Readonly<{
      id: string;
      title: string;
      childIds: readonly string[];
    }>[];
    expectedAfterParents: readonly Readonly<{
      id: BookmarkImportRecoveryReference;
      childIds: readonly BookmarkImportRecoveryReference[];
    }>[];
    restoreEvidenceTemplates: readonly BookmarkImportRestoreEvidenceTemplate[];
    inverseEffects: readonly Readonly<{
      id: string;
      type: "remove-node";
      node: BookmarkImportRecoveryReference;
    }>[];
  }>;
}>;

export type BookmarkImportRecoveryPlannedEffect = Readonly<{
  id: string;
  kind: "create";
}>;

type PlannedCandidate = Readonly<{
  inputIndex: number;
  previewId?: string;
  title: string;
  url: string;
  parent: NativeTreePlanReference;
}>;

export function planBookmarkImportRecoveryBatch(input: {
  canonical: CanonicalTree;
  items: readonly BookmarkImportRecoveryInputItem[];
  operation?: BookmarkImportRecoveryOperation;
}): BookmarkImportRecoveryPlan {
  const candidates = new Map<number, PlannedCandidate>();
  const preliminary: Array<BookmarkImportRecoveryPlanItem | undefined> = [];
  const sourceIdentities = new Map<string, Readonly<{ inputIndex: number; previewId?: string }>>();

  for (const [inputIndex, item] of input.items.entries()) {
    const planning = input.canonical.planBookmarkSave({
      type: "save-bookmark",
      title: item.title,
      url: item.url,
      destination: item.destination
    });
    if (planning.status === "rejected") {
      preliminary[inputIndex] = {
        inputIndex,
        ...(item.previewId === undefined ? {} : { previewId: item.previewId }),
        status: "rejected",
        code: planning.code,
        relatedIds: planning.relatedIds
      };
      continue;
    }
    if (planning.status === "no-op") {
      preliminary[inputIndex] = {
        inputIndex,
        ...(item.previewId === undefined ? {} : { previewId: item.previewId }),
        status: "unchanged",
        code: "bookmark-duplicate",
        duplicate: { type: "native-id", id: planning.bookmarkId }
      };
      continue;
    }

    const bookmarkStep = requireBookmarkCreate(planning.plan.steps);
    const identity = canonicalBookmarkUrl(bookmarkStep.url) ?? bookmarkStep.url;
    const sourceDuplicate = sourceIdentities.get(identity);
    if (sourceDuplicate) {
      preliminary[inputIndex] = {
        inputIndex,
        ...(item.previewId === undefined ? {} : { previewId: item.previewId }),
        status: "unchanged",
        code: "bookmark-duplicate",
        duplicate: {
          type: "source-input",
          inputIndex: sourceDuplicate.inputIndex,
          ...(sourceDuplicate.previewId === undefined ? {} : { previewId: sourceDuplicate.previewId })
        }
      };
      continue;
    }
    sourceIdentities.set(identity, {
      inputIndex,
      ...(item.previewId === undefined ? {} : { previewId: item.previewId })
    });
    candidates.set(inputIndex, {
      inputIndex,
      ...(item.previewId === undefined ? {} : { previewId: item.previewId }),
      title: bookmarkStep.title,
      url: bookmarkStep.url,
      parent: bookmarkStep.parent
    });
  }

  const needsUncategorizedCreate = [...candidates.values()].some(
    (candidate) => candidate.parent.type === "step-output"
  );
  const steps: BookmarkImportRecoveryStep[] = [];
  let uncategorizedReference: NativeTreePlanReference | undefined;
  if (needsUncategorizedCreate) {
    const categoryHomeId = resolvedCategoryHomeId(input.canonical);
    if (!categoryHomeId) throw new Error("A planned Uncategorized import requires Category Home");
    const id = nextStepId(steps);
    steps.push({
      id,
      type: "create-folder",
      parent: { type: "native-id", id: categoryHomeId },
      title: "\u672a\u5206\u7c7b",
      bindAs: "uncategorized-folder"
    });
    uncategorizedReference = { type: "step-output", stepId: id };
  }

  const plannedItems = new Map<number, BookmarkImportRecoveryPlanItem>();
  for (const candidate of candidates.values()) {
    const id = nextStepId(steps);
    const parent = candidate.parent.type === "step-output"
      ? requireReference(uncategorizedReference)
      : candidate.parent;
    steps.push({
      id,
      type: "create-bookmark",
      inputIndex: candidate.inputIndex,
      ...(candidate.previewId === undefined ? {} : { previewId: candidate.previewId }),
      parent,
      title: candidate.title,
      url: candidate.url,
      bindAs: "bookmark"
    });
    plannedItems.set(candidate.inputIndex, {
      inputIndex: candidate.inputIndex,
      ...(candidate.previewId === undefined ? {} : { previewId: candidate.previewId }),
      status: "planned",
      stepId: id
    });
  }

  const items = input.items.map((_, inputIndex) => {
    const item = preliminary[inputIndex] ?? plannedItems.get(inputIndex);
    if (!item) throw new Error(`Import input ${inputIndex} has no planned result`);
    return item;
  });
  const recovery = createRecoveryFacts(input.canonical, steps);
  return {
    operation: input.operation ?? "apply-import-preview-compatibility",
    ...(resolvedCategoryHomeId(input.canonical) === undefined
      ? {}
      : { categoryHomeId: resolvedCategoryHomeId(input.canonical) }),
    items,
    steps,
    recovery
  };
}

export function createBookmarkImportRecoveryDraft(input: {
  id: string;
  plan: BookmarkImportRecoveryPlan;
}): Readonly<{
  draft: RecoveryRecordDraft;
  effects: readonly BookmarkImportRecoveryPlannedEffect[];
}> {
  if (input.plan.steps.length === 0) {
    throw new Error("Bookmark import recovery requires at least one native effect");
  }
  const restoreItems = input.plan.recovery.restoreEvidenceTemplates;
  return {
    draft: {
      id: input.id,
      operation: input.plan.operation,
      preOperationFacts: recoveryJson({
        parents: input.plan.recovery.preOperationParents,
        restoreItems
      }),
      plan: recoveryJson(input.plan),
      expectedAfterState: recoveryJson({
        nodes: restoreItems.map((item) => item.after.node),
        parents: input.plan.recovery.expectedAfterParents
      }),
      inversePlan: recoveryJson({ effects: input.plan.recovery.inverseEffects }),
      effectIds: input.plan.steps.map((step) => step.id)
    },
    effects: input.plan.steps.map((step) => ({ id: step.id, kind: "create" as const }))
  };
}

function createRecoveryFacts(
  canonical: CanonicalTree,
  steps: readonly BookmarkImportRecoveryStep[]
): BookmarkImportRecoveryPlan["recovery"] {
  const touchedParents = new Map<string, {
    id: string;
    title: string;
    childIds: readonly string[];
  }>();
  const captureParent = (id: string) => {
    if (touchedParents.has(id)) return;
    const parent = canonical.node(id);
    if (!parent || parent.kind !== "folder") {
      throw new Error(`Import Recovery parent is unavailable: ${id}`);
    }
    touchedParents.set(id, {
      id,
      title: parent.title,
      childIds: canonical.childrenOf(id).map((child) => child.id)
    });
  };
  for (const step of steps) {
    if (step.parent.type === "native-id") captureParent(step.parent.id);
  }

  const createdChildren = new Map<string, BookmarkImportRecoveryReference[]>();
  const appendChild = (parentKey: string, child: BookmarkImportRecoveryReference) => {
    createdChildren.set(parentKey, [...(createdChildren.get(parentKey) ?? []), child]);
  };
  for (const step of steps) {
    appendChild(referenceKey(step.parent), sourceOutput(step.id));
  }

  const expectedAfterParents: BookmarkImportRecoveryPlan["recovery"]["expectedAfterParents"] = [
    ...[...touchedParents.values()].map((parent) => ({
      id: nativeReference(parent.id),
      childIds: [
        ...parent.childIds.map(nativeReference),
        ...(createdChildren.get(referenceKey({ type: "native-id", id: parent.id })) ?? [])
      ]
    })),
    ...steps
      .filter((step) => step.type === "create-folder")
      .map((step) => ({
        id: sourceOutput(step.id),
        childIds: createdChildren.get(referenceKey({ type: "step-output", stepId: step.id })) ?? []
      }))
  ];

  const bookmarkTemplates: BookmarkImportRestoreEvidenceTemplate[] = steps
    .filter((step): step is Extract<BookmarkImportRecoveryStep, { type: "create-bookmark" }> =>
      step.type === "create-bookmark"
    )
    .map((step) => createRestoreTemplate(step, [], expectedAfterParents));
  const folderTemplates = steps
    .filter((step): step is Extract<BookmarkImportRecoveryStep, { type: "create-folder" }> =>
      step.type === "create-folder"
    )
    .map((step) => {
      const dependentIds = steps
        .filter((candidate) =>
          candidate.type === "create-bookmark"
          && candidate.parent.type === "step-output"
          && candidate.parent.stepId === step.id
        )
        .map((candidate) => `import-create:${candidate.id}`);
      const firstDependent = steps.find((candidate) =>
        candidate.type === "create-bookmark"
        && candidate.parent.type === "step-output"
        && candidate.parent.stepId === step.id
      );
      return createRestoreTemplate(
        {
          ...step,
          inputIndex: firstDependent?.type === "create-bookmark" ? firstDependent.inputIndex : 0
        },
        dependentIds,
        expectedAfterParents
      );
    });
  const restoreEvidenceTemplates = [...bookmarkTemplates, ...folderTemplates];
  return {
    preOperationParents: [...touchedParents.values()],
    expectedAfterParents,
    restoreEvidenceTemplates,
    inverseEffects: [...steps].reverse().map((step, index) => ({
      id: `inverse-${index + 1}`,
      type: "remove-node",
      node: sourceOutput(step.id)
    }))
  };
}

function createRestoreTemplate(
  step: BookmarkImportRecoveryStep & Readonly<{ inputIndex: number }>,
  dependsOnItemIds: readonly string[],
  expectedAfterParents: BookmarkImportRecoveryPlan["recovery"]["expectedAfterParents"]
): BookmarkImportRestoreEvidenceTemplate {
  const parent = recoveryReference(step.parent);
  const parentFacts = expectedAfterParents.filter((candidate) => referenceKey(candidate.id) === referenceKey(step.parent));
  const expectedParent = parentFacts[0];
  const id = sourceOutput(step.id);
  const index = expectedParent ? expectedParent.childIds.findIndex((candidate) => sameReference(candidate, id)) : 0;
  return {
    itemId: `import-create:${step.id}`,
    inputIndex: step.inputIndex,
    sourceEffectIds: [step.id],
    dependsOnItemIds,
    before: { node: null, parents: [] },
    after: {
      node: {
        id,
        kind: step.type === "create-folder" ? "folder" : "bookmark",
        title: step.title,
        ...(step.type === "create-bookmark" ? { url: step.url } : {}),
        parentId: parent,
        index: Math.max(0, index)
      },
      parents: parentFacts
    },
    applicationEffects: [
      {
        id: `restore-remove:${step.id}`,
        type: "remove-node",
        node: id
      }
    ]
  };
}

function requireBookmarkCreate(
  steps: readonly BookmarkSavePlanStep[]
): Extract<BookmarkSavePlanStep, { type: "create-bookmark" }> {
  const step = steps.find(
    (candidate): candidate is Extract<BookmarkSavePlanStep, { type: "create-bookmark" }> =>
      candidate.type === "create-bookmark"
  );
  if (!step) throw new Error("Import Bookmark Save Plan is missing its create step");
  return step;
}

function resolvedCategoryHomeId(canonical: CanonicalTree): string | undefined {
  return canonical.categoryHome.status === "resolved" ? canonical.categoryHome.folderId : undefined;
}

function nextStepId(steps: readonly BookmarkImportRecoveryStep[]): string {
  return `step-${steps.length + 1}`;
}

function requireReference(reference: NativeTreePlanReference | undefined): NativeTreePlanReference {
  if (!reference) throw new Error("Import shared parent reference is unavailable");
  return reference;
}

function nativeReference(id: string): BookmarkImportRecoveryReference {
  return { type: "native-id", id };
}

function sourceOutput(effectId: string): BookmarkImportRecoveryReference {
  return { type: "source-effect-output", effectId };
}

function recoveryReference(reference: NativeTreePlanReference): BookmarkImportRecoveryReference {
  return reference.type === "native-id"
    ? nativeReference(reference.id)
    : sourceOutput(reference.stepId);
}

function referenceKey(reference: NativeTreePlanReference | BookmarkImportRecoveryReference): string {
  if (reference.type === "native-id") return `native:${reference.id}`;
  return "stepId" in reference
    ? `output:${reference.stepId}`
    : `output:${reference.effectId}`;
}

function sameReference(
  left: BookmarkImportRecoveryReference,
  right: BookmarkImportRecoveryReference
): boolean {
  return referenceKey(left) === referenceKey(right);
}

function recoveryJson(value: unknown): RecoveryJsonValue {
  return JSON.parse(JSON.stringify(value)) as RecoveryJsonValue;
}
