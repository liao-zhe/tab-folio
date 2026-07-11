export type SemanticNodeKind = "bookmark" | "folder" | "separator";

export type SemanticRootRole =
  | "root"
  | "category-home"
  | "other"
  | "bookmarks-menu"
  | "unfiled"
  | "mobile"
  | "managed"
  | "tags"
  | "unknown";

export type SemanticBookmarkNode = Readonly<{
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  dateAdded?: number;
  kind: SemanticNodeKind;
  rootRole?: SemanticRootRole;
  url?: string;
  children: readonly SemanticBookmarkNode[];
}>;

export type CategoryHomeIdentity =
  | Readonly<{
      status: "supported";
      rootId: string;
      expectedCategoryHomeId: string;
      categoryHomeRole: "category-home";
    }>
  | Readonly<{
      status: "unsupported-platform";
      code: "platform-signature-mismatch";
    }>;

export type PlatformTreeProjection = Readonly<{
  roots: readonly SemanticBookmarkNode[];
  categoryHomeIdentity: CategoryHomeIdentity;
}>;

export type CategoryHomeMalformedCode =
  | "platform-root-missing"
  | "platform-root-invalid"
  | "empty-node-id"
  | "duplicate-node-id"
  | "parent-child-mismatch"
  | "platform-root-role-invalid"
  | "category-home-role-id-conflict"
  | "category-home-invalid";

export type CategoryHomeResolution =
  | Readonly<{ status: "resolved"; rootId: string; folderId: string }>
  | Readonly<{ status: "missing"; code: "category-home-not-found" }>
  | Readonly<{
      status: "ambiguous";
      code: "multiple-category-home-candidates";
      candidateIds: readonly string[];
    }>
  | Readonly<{
      status: "malformed";
      code: CategoryHomeMalformedCode;
      relatedIds: readonly string[];
    }>
  | Readonly<{ status: "unsupported-platform"; code: "platform-signature-mismatch" }>;

export function locateCategoryHome(input: PlatformTreeProjection): CategoryHomeResolution {
  if (input.categoryHomeIdentity.status === "unsupported-platform") return input.categoryHomeIdentity;

  const identity = input.categoryHomeIdentity;
  const nodes = flattenNodes(input.roots);
  const parentMismatches = findParentMismatches(input.roots);
  if (parentMismatches.length > 0) {
    return { status: "malformed", code: "parent-child-mismatch", relatedIds: parentMismatches };
  }
  if (nodes.some((node) => node.id.length === 0)) {
    return { status: "malformed", code: "empty-node-id", relatedIds: [""] };
  }
  const nodeIdCounts = new Map<string, number>();
  for (const node of nodes) nodeIdCounts.set(node.id, (nodeIdCounts.get(node.id) ?? 0) + 1);
  const duplicateIds = [...nodeIdCounts].filter(([, count]) => count > 1).map(([id]) => id);
  if (duplicateIds.length > 0) {
    return { status: "malformed", code: "duplicate-node-id", relatedIds: duplicateIds };
  }

  const root = nodes.find((node) => node.id === identity.rootId);
  if (!root) {
    return { status: "malformed", code: "platform-root-missing", relatedIds: [] };
  }
  if (root.kind !== "folder" || root.parentId !== undefined) {
    return { status: "malformed", code: "platform-root-invalid", relatedIds: [root.id] };
  }

  const invalidPlatformRoleIds = nodes
    .filter((node) => {
      if (node.rootRole === undefined || node.rootRole === identity.categoryHomeRole) return false;
      if (node.rootRole === "root") {
        return node.id !== root.id || node.kind !== "folder" || node.parentId !== undefined;
      }
      return node.rootRole === "unknown" || node.kind !== "folder" || node.parentId !== root.id;
    })
    .map((node) => node.id);
  if (invalidPlatformRoleIds.length > 0) {
    return {
      status: "malformed",
      code: "platform-root-role-invalid",
      relatedIds: invalidPlatformRoleIds
    };
  }

  const roleCandidates = nodes.filter((node) => node.rootRole === identity.categoryHomeRole);
  const invalidRoleCandidate = roleCandidates.find((node) => node.kind !== "folder" || node.parentId !== root.id);
  if (invalidRoleCandidate) {
    return { status: "malformed", code: "category-home-invalid", relatedIds: [invalidRoleCandidate.id] };
  }
  const knownIdCandidate = nodes.find((node) => node.id === identity.expectedCategoryHomeId);
  if (knownIdCandidate && (knownIdCandidate.kind !== "folder" || knownIdCandidate.parentId !== root.id)) {
    return { status: "malformed", code: "category-home-invalid", relatedIds: [knownIdCandidate.id] };
  }
  if (
    knownIdCandidate &&
    knownIdCandidate.rootRole !== undefined &&
    knownIdCandidate.rootRole !== identity.categoryHomeRole
  ) {
    return {
      status: "malformed",
      code: "category-home-role-id-conflict",
      relatedIds: [knownIdCandidate.id]
    };
  }
  if (knownIdCandidate && roleCandidates.length > 0 && !roleCandidates.some((node) => node.id === knownIdCandidate.id)) {
    return {
      status: "malformed",
      code: "category-home-role-id-conflict",
      relatedIds: [knownIdCandidate.id, ...roleCandidates.map((node) => node.id)]
    };
  }
  if (roleCandidates.length > 1) {
    return {
      status: "ambiguous",
      code: "multiple-category-home-candidates",
      candidateIds: roleCandidates.map((node) => node.id)
    };
  }

  const roleCandidate = roleCandidates[0];
  const candidate = roleCandidate ?? knownIdCandidate;
  if (!candidate) return { status: "missing", code: "category-home-not-found" };
  if (candidate.kind !== "folder" || candidate.parentId !== root.id) {
    return { status: "malformed", code: "category-home-invalid", relatedIds: [candidate.id] };
  }

  return { status: "resolved", rootId: root.id, folderId: candidate.id };
}

function flattenNodes(roots: readonly SemanticBookmarkNode[]): SemanticBookmarkNode[] {
  return roots.flatMap((node) => [node, ...flattenNodes(node.children)]);
}

function findParentMismatches(
  nodes: readonly SemanticBookmarkNode[],
  structuralParentId?: string
): string[] {
  const mismatches: string[] = [];
  for (const node of nodes) {
    if (node.parentId !== structuralParentId) mismatches.push(node.id);
    mismatches.push(...findParentMismatches(node.children, node.id));
  }
  return mismatches;
}
