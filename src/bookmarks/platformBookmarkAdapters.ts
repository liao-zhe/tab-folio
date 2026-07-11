import type {
  PlatformTreeProjection,
  SemanticBookmarkNode,
  SemanticNodeKind,
  SemanticRootRole
} from "./categoryHomeLocator";

export type ChromiumFolderType = "bookmarks-bar" | "other" | "mobile" | "managed";

export type ChromiumBookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  children?: ChromiumBookmarkNode[];
  folderType?: string;
  type?: SemanticNodeKind;
};

export type FirefoxBookmarkNode = {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  type: SemanticNodeKind;
  children?: FirefoxBookmarkNode[];
  folderType?: ChromiumFolderType;
};

export function adaptChromiumBookmarkTree(rawTree: readonly ChromiumBookmarkNode[]): PlatformTreeProjection {
  return {
    roots: rawTree.map(adaptChromiumNode),
    categoryHomeIdentity: rawTree.some((node) => node.id === "root________")
      ? { status: "unsupported-platform", code: "platform-signature-mismatch" }
      : {
          status: "supported",
          rootId: "0",
          expectedCategoryHomeId: "1",
          categoryHomeRole: "category-home"
        }
  };
}

export function adaptFirefoxBookmarkTree(rawTree: readonly FirefoxBookmarkNode[]): PlatformTreeProjection {
  return {
    roots: rawTree.map(adaptFirefoxNode),
    categoryHomeIdentity: rawTree.some((node) => node.id === "0")
      ? { status: "unsupported-platform", code: "platform-signature-mismatch" }
      : {
          status: "supported",
          rootId: "root________",
          expectedCategoryHomeId: "toolbar_____",
          categoryHomeRole: "category-home"
        }
  };
}

function adaptChromiumNode(node: ChromiumBookmarkNode): SemanticBookmarkNode {
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    dateAdded: node.dateAdded,
    kind: chromiumNodeKind(node),
    rootRole: chromiumRootRole(node),
    url: node.url,
    children: (node.children ?? []).map(adaptChromiumNode)
  };
}

function chromiumNodeKind(node: ChromiumBookmarkNode): SemanticNodeKind {
  return node.type ?? (node.url === undefined ? "folder" : "bookmark");
}

function chromiumRootRole(node: ChromiumBookmarkNode): SemanticRootRole | undefined {
  if (node.id === "0" && node.parentId === undefined) {
    return node.folderType === undefined ? "root" : "unknown";
  }
  switch (node.folderType) {
    case "bookmarks-bar":
      return "category-home";
    case "other":
      return "other";
    case "mobile":
      return "mobile";
    case "managed":
      return "managed";
    default:
      return node.folderType === undefined ? undefined : "unknown";
  }
}

function adaptFirefoxNode(node: FirefoxBookmarkNode): SemanticBookmarkNode {
  return {
    id: node.id,
    parentId: node.parentId,
    index: node.index,
    title: node.title,
    dateAdded: node.dateAdded,
    kind: node.type ?? (node.url === undefined ? "folder" : "bookmark"),
    rootRole: firefoxRootRole(node),
    url: node.url,
    children: (node.children ?? []).map(adaptFirefoxNode)
  };
}

function firefoxRootRole(node: FirefoxBookmarkNode): SemanticRootRole | undefined {
  if (node.id === "root________") return "root";
  if (node.id === "toolbar_____") return "category-home";
  if (node.id === "menu________") return "bookmarks-menu";
  if (node.id === "unfiled_____") return "unfiled";
  if (node.id === "mobile______") return "mobile";
  if (node.id === "tags________") return "tags";
  return undefined;
}
