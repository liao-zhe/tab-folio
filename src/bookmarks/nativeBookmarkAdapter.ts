import type { PlatformTreeProjection } from "./categoryHomeLocator";
import type { BookmarkNode } from "../shared/types";

export type NativeBookmarkCreateInput = {
  parentId: string;
  title: string;
  url?: string;
  index?: number;
};

export type NativeBookmarkMoveDestination = {
  parentId: string;
  index?: number;
};

export type NativeBookmarkWriteApi = {
  getTree(): Promise<BookmarkNode[]>;
  create(input: NativeBookmarkCreateInput): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
  move(id: string, destination: NativeBookmarkMoveDestination): Promise<BookmarkNode>;
  remove(id: string): Promise<void>;
};

export type NativeBookmarkTreeProjector = (tree: BookmarkNode[]) => PlatformTreeProjection;
